/**
 * Firebase Authentication (Google Sign-In) & Cloud Firestore real-time sync for TickerVault.
 * Strictly conforms to firestore.rules schema and immutability constraints.
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
import {
  GoogleAuthProvider,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  serverTimestamp,
  writeBatch,
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

import { FLAG_COLORS, normalizeChartBaseUrl, sanitizeState } from './store.js';
import { formatCount } from './quotes.js';

/**
 * Load Firebase web configuration dynamically from Firebase Hosting's reserved `/__/firebase/init.json`
 * (works automatically on *.web.app, *.firebaseapp.com, and `firebase emulators:start --only hosting`).
 */
async function loadFirebaseConfig() {
  try {
    const res = await fetch('/__/firebase/init.json', { cache: 'no-store' });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const cfg = await res.json();
        if (cfg && cfg.apiKey && cfg.projectId) {
          if (location.hostname === `${cfg.projectId}.web.app`) {
            cfg.authDomain = location.hostname;
          }
          return cfg;
        }
      }
    }
  } catch {
    // Offline or not served from Firebase Hosting — continue in local browser mode.
  }
  return null;
}

const VALID_FLAGS = new Set(FLAG_COLORS.map(f => f.id));
const VALID_TAB = new Set(['reuse', 'new']);
const VALID_MODE = new Set(['direct', 'preview']);
const VALID_THEME = new Set(['dark', 'light']);
const VALID_SORT = new Set(['manual', 'symbol', 'exchange', 'flag', 'recent']);

function clip(str, maxLen, fallback = '') {
  const s = String(str ?? fallback);
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function buildVaultDocPayload(state) {
  const s = state.settings || {};
  const order = state.watchlists.slice(0, 200).map(w => clip(w.id, 100)).filter(Boolean);
  return {
    version: 1,
    activeView: clip(state.activeView || order[0] || 'all', 100, 'all'),
    hasImportedFromTV: Boolean(state.hasImportedFromTV),
    watchlistOrder: order,
    settings: {
      chartBaseUrl: clip(normalizeChartBaseUrl(s.chartBaseUrl), 500, 'https://www.tradingview.com/chart/'),
      defaultInterval: clip(s.defaultInterval || '', 10),
      tabBehavior: VALID_TAB.has(s.tabBehavior) ? s.tabBehavior : 'reuse',
      mode: VALID_MODE.has(s.mode) ? s.mode : 'direct',
      theme: VALID_THEME.has(s.theme) ? s.theme : 'dark',
      sortBy: VALID_SORT.has(s.sortBy) ? s.sortBy : 'manual',
      bannerDismissed: Boolean(s.bannerDismissed),
    },
  };
}

function buildWatchlistDocPayload(wl, preservedCreatedAt = null) {
  const sections = (wl.sections || []).slice(0, 200).map(sec => ({
    id: clip(sec.id, 100, 'sec_default'),
    name: clip((sec.name || 'General').trim() || 'General', 200, 'General'),
    collapsed: Boolean(sec.collapsed),
  }));
  if (sections.length === 0) {
    sections.push({ id: 'sec_default', name: 'General', collapsed: false });
  }
  const fallbackSecId = sections[0].id;
  const secIds = new Set(sections.map(s => s.id));

  const items = (wl.items || []).slice(0, 3000).map(it => ({
    id: clip(it.id, 100, 'tk_item'),
    fullSymbol: clip(it.fullSymbol || it.symbol || 'UNKNOWN', 120, 'UNKNOWN'),
    exchange: clip(it.exchange || '', 60),
    symbol: clip(it.symbol || it.fullSymbol || 'UNKNOWN', 100, 'UNKNOWN'),
    description: clip(it.description || '', 500),
    sectionId: secIds.has(it.sectionId) ? it.sectionId : fallbackSecId,
    flag: VALID_FLAGS.has(it.flag) ? it.flag : null,
    tags: (Array.isArray(it.tags) ? it.tags : []).slice(0, 50).map(t => clip(t, 100)),
    notes: clip(it.notes || '', 20000),
    createdAt: clip(it.createdAt || new Date().toISOString(), 64),
    lastOpenedAt: it.lastOpenedAt ? clip(it.lastOpenedAt, 64) : null,
  }));

  return {
    id: clip(wl.id, 100),
    name: clip((wl.name || 'Untitled Watchlist').trim() || 'Untitled Watchlist', 120, 'Untitled Watchlist'),
    createdAt: clip(preservedCreatedAt || wl.createdAt || new Date().toISOString(), 64),
    sections,
    items,
  };
}

function isUntouchedStarterState(state) {
  if (!state || state.hasImportedFromTV) return false;
  if (!Array.isArray(state.watchlists) || state.watchlists.length !== 1) return false;
  const wl = state.watchlists[0];
  return wl.name === 'Starter Watchlist' && wl.items.length <= 7;
}

export class CloudSync {
  constructor({ onUserChange, onRemoteState, onStatusChange, onToast }) {
    this.onUserChange = onUserChange;
    this.onRemoteState = onRemoteState;
    this.onStatusChange = onStatusChange;
    this.onToast = onToast;

    this.available = false;
    this.app = null;
    this.auth = null;
    this.db = null;
    this.user = null;

    this._unsubVault = null;
    this._unsubLists = null;
    this._saveTimer = null;
    this._syncingOut = false;
    this.hasPendingWrite = false;

    this._remoteVault = null;
    this._remoteLists = new Map();       // watchlistId -> watchlist doc data
    this._knownCreatedAt = new Map();    // watchlistId -> immutable createdAt in Firestore
    this._lastPushedVaultJson = null;
    this._lastPushedListJson = new Map(); // watchlistId -> JSON string
  }

  async init(getLocalState) {
    this._getLocalState = getLocalState;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') {
      return false;
    }
    try {
      const config = await loadFirebaseConfig();
      if (!config) {
        this.available = false;
        return false;
      }
      this.app = initializeApp(config);
      this.auth = getAuth(this.app);
      this.db = getFirestore(this.app);
      this.available = true;

      // Complete redirect login if returning from mobile/popup-blocked redirect
      getRedirectResult(this.auth).catch((err) => {
        if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
          return;
        }
        console.warn('[TickerVault] Redirect sign-in failed:', err);
        if (err?.code === 'auth/unauthorized-domain') {
          this.onToast?.(`Domain “${location.hostname}” isn’t authorized. Add it to Firebase Auth authorized domains.`, { tone: 'error' });
        } else if (err?.code) {
          this.onToast?.(`Google Sign-In failed: ${err?.message || 'Unknown error'}. Check your connection and try again.`, { tone: 'error' });
        }
      });

      onAuthStateChanged(this.auth, async (user) => {
        const prevUid = this.user?.uid || null;
        const nextUid = user?.uid || null;
        this.user = user || null;
        this.onUserChange?.(this.user);

        if (prevUid !== nextUid) {
          this._detachListeners();
          this._resetTracking();
          if (this.user) {
            await this._bootstrapUserSync(this.user);
          }
        }
      });

      return true;
    } catch (err) {
      console.warn('[TickerVault] Firebase SDK unavailable, continuing in local mode:', err);
      this.available = false;
      return false;
    }
  }

  async signInWithGoogle() {
    if (!this.available || !this.auth) {
      this.onToast?.('Open TickerVault over HTTPS (such as the hosted web app) to enable cloud sync.', { tone: 'error' });
      return;
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await signInWithPopup(this.auth, provider);
    } catch (err) {
      if (err?.code === 'auth/popup-blocked' || err?.code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(this.auth, provider);
      } else if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
        // User closed popup intentionally
      } else if (err?.code === 'auth/unauthorized-domain') {
        this.onToast?.(`Domain “${location.hostname}” isn’t authorized. Add it to Firebase Auth authorized domains.`, { tone: 'error' });
      } else {
        console.error('[TickerVault] Google Sign-In failed:', err);
        this.onToast?.(`Google Sign-In failed: ${err?.message || 'Unknown error'}. Check your connection and try again.`, { tone: 'error' });
      }
    }
  }

  async signOutUser() {
    if (!this.auth) return;
    clearTimeout(this._saveTimer);
    this._detachListeners();
    this._resetTracking();
    await signOut(this.auth);
    this.onToast?.('Signed out. Local copy kept on this device.');
  }

  scheduleSave(state) {
    if (!this.user || !this.db) return;
    this.hasPendingWrite = true;
    this.onStatusChange?.('saving', 'Syncing cloud…');
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this.pushStateNow(state).catch((err) => {
        console.error('[TickerVault] Cloud sync error:', err);
        this.hasPendingWrite = false;
        this.onStatusChange?.('error', 'Cloud sync error');
      });
    }, 350);
  }

  async pushStateNow(state) {
    if (!this.user || !this.db) return;
    const uid = this.user.uid;
    const vaultPayload = buildVaultDocPayload(state);
    const vaultJson = JSON.stringify(vaultPayload);

    const batch = writeBatch(this.db);
    let opCount = 0;

    if (vaultJson !== this._lastPushedVaultJson) {
      batch.set(doc(this.db, 'users', uid), {
        ...vaultPayload,
        updatedAt: serverTimestamp(),
      });
      opCount++;
    }

    const currentIds = new Set();
    const pendingListHashes = new Map();

    for (const wl of state.watchlists) {
      const preservedCreatedAt = this._knownCreatedAt.get(wl.id) || wl.createdAt;
      const wlPayload = buildWatchlistDocPayload(wl, preservedCreatedAt);
      const wlJson = JSON.stringify(wlPayload);
      currentIds.add(wlPayload.id);
      pendingListHashes.set(wlPayload.id, { wlJson, createdAt: wlPayload.createdAt });

      if (wlJson !== this._lastPushedListJson.get(wlPayload.id)) {
        batch.set(doc(this.db, 'users', uid, 'watchlists', wlPayload.id), {
          ...wlPayload,
          updatedAt: serverTimestamp(),
        });
        opCount++;
      }
    }

    // Delete any watchlist removed locally that previously existed in Firestore
    const deletedIds = [];
    for (const existingId of this._lastPushedListJson.keys()) {
      if (!currentIds.has(existingId)) {
        batch.delete(doc(this.db, 'users', uid, 'watchlists', existingId));
        deletedIds.push(existingId);
        opCount++;
      }
    }

    if (opCount === 0) {
      this.hasPendingWrite = false;
      this.onStatusChange?.('saved', 'Cloud synced');
      return;
    }

    this._syncingOut = true;
    try {
      await batch.commit();
      this._lastPushedVaultJson = vaultJson;
      for (const [id, info] of pendingListHashes.entries()) {
        this._lastPushedListJson.set(id, info.wlJson);
        this._knownCreatedAt.set(id, info.createdAt);
      }
      for (const id of deletedIds) {
        this._lastPushedListJson.delete(id);
        this._knownCreatedAt.delete(id);
      }
      this.hasPendingWrite = false;
      this.onStatusChange?.('saved', 'Cloud synced');
    } finally {
      this._syncingOut = false;
    }
  }

  async _bootstrapUserSync(user) {
    const uid = user.uid;
    this.onStatusChange?.('saving', 'Connecting cloud…');

    try {
      const [vaultSnap, listsSnap] = await Promise.all([
        getDoc(doc(this.db, 'users', uid)),
        getDocs(collection(this.db, 'users', uid, 'watchlists')),
      ]);

      const localState = this._getLocalState?.();

      if (listsSnap.empty && !vaultSnap.exists()) {
        // Brand-new cloud account: upload local watchlists immediately!
        if (localState) {
          await this.pushStateNow(localState);
          const count = localState.watchlists.reduce((s, w) => s + w.items.length, 0);
          this.onToast?.(
            `Signed in. Synced ${formatCount(count)} ${count === 1 ? 'ticker' : 'tickers'} to your Google account.`,
            { tone: 'success' }
          );
        }
      } else {
        // Cloud already has data: hydrate local state and merge any un-synced local non-starter lists
        this._remoteVault = vaultSnap.exists() ? vaultSnap.data() : null;
        this._remoteLists.clear();
        listsSnap.forEach(d => {
          const data = d.data();
          this._remoteLists.set(d.id, data);
          if (data.createdAt) this._knownCreatedAt.set(d.id, data.createdAt);
        });

        // If local has custom imported watchlists not yet in cloud, merge them up without data loss
        let mergedLocalCount = 0;
        if (localState && !isUntouchedStarterState(localState)) {
          const existingFingerprints = new Set(
            [...this._remoteLists.values()].map(w => `${w.name}::${(w.items || []).map(i => i.fullSymbol).join(',')}`)
          );
          for (const localWl of localState.watchlists) {
            if (this._remoteLists.has(localWl.id)) continue;
            if (localWl.name === 'Starter Watchlist' && localWl.items.length <= 7) continue;
            const fp = `${localWl.name}::${localWl.items.map(i => i.fullSymbol).join(',')}`;
            if (existingFingerprints.has(fp)) continue;
            this._remoteLists.set(localWl.id, localWl);
            mergedLocalCount++;
          }
        }

        const mergedState = this._assembleRemoteState();
        if (mergedState) {
          this._recordSyncedBaseline(mergedState);
          this.onRemoteState?.(mergedState);
          if (mergedLocalCount > 0) {
            await this.pushStateNow(mergedState);
            this.onToast?.(
              `Signed in and merged ${formatCount(mergedLocalCount)} local ${mergedLocalCount === 1 ? 'watchlist' : 'watchlists'} into Cloud.`,
              { tone: 'success' }
            );
          } else {
            const listCount = mergedState.watchlists.length;
            this.onToast?.(
              `Synced ${formatCount(listCount)} ${listCount === 1 ? 'watchlist' : 'watchlists'} from Google Cloud.`,
              { tone: 'success' }
            );
          }
        }
        this.onStatusChange?.('saved', 'Cloud synced');
      }

      this._attachRealtimeListeners(uid);
    } catch (err) {
      console.error('[TickerVault] Failed initial cloud sync:', err);
      this.onStatusChange?.('error', 'Cloud sync error');
      this.onToast?.(
        `Couldn’t sync with cloud (${err?.message || 'permission error'}). Check your connection or sign in again.`,
        { tone: 'error' }
      );
    }
  }

  _attachRealtimeListeners(uid) {
    this._detachListeners();

    this._unsubVault = onSnapshot(
      doc(this.db, 'users', uid),
      (snap) => {
        if (snap.metadata.hasPendingWrites || this._syncingOut) return;
        if (!snap.exists()) return;
        this._remoteVault = snap.data();
        this._emitAssembledIfChanged();
      },
      (err) => console.warn('[TickerVault] Vault listener warning:', err)
    );

    this._unsubLists = onSnapshot(
      collection(this.db, 'users', uid, 'watchlists'),
      (querySnap) => {
        if (querySnap.metadata.hasPendingWrites || this._syncingOut) return;
        if (querySnap.empty && !this._remoteVault) return;
        this._remoteLists.clear();
        querySnap.forEach(d => {
          const data = d.data();
          this._remoteLists.set(d.id, data);
          if (data.createdAt) this._knownCreatedAt.set(d.id, data.createdAt);
        });
        this._emitAssembledIfChanged();
      },
      (err) => console.warn('[TickerVault] Watchlists listener warning:', err)
    );
  }

  _assembleRemoteState() {
    if (this._remoteLists.size === 0) return null;
    const order = Array.isArray(this._remoteVault?.watchlistOrder)
      ? this._remoteVault.watchlistOrder
      : [];

    const ordered = [];
    const seen = new Set();
    for (const id of order) {
      if (this._remoteLists.has(id) && !seen.has(id)) {
        ordered.push(this._remoteLists.get(id));
        seen.add(id);
      }
    }
    for (const [id, data] of this._remoteLists.entries()) {
      if (!seen.has(id)) {
        ordered.push(data);
        seen.add(id);
      }
    }

    return sanitizeState({
      version: 1,
      activeView: this._remoteVault?.activeView || ordered[0]?.id,
      hasImportedFromTV: Boolean(this._remoteVault?.hasImportedFromTV),
      settings: this._remoteVault?.settings || {},
      watchlists: ordered,
    });
  }

  _recordSyncedBaseline(state) {
    this._lastPushedVaultJson = JSON.stringify(buildVaultDocPayload(state));
    this._lastPushedListJson.clear();
    for (const wl of state.watchlists) {
      const preserved = this._knownCreatedAt.get(wl.id) || wl.createdAt;
      const payload = buildWatchlistDocPayload(wl, preserved);
      this._lastPushedListJson.set(payload.id, JSON.stringify(payload));
      this._knownCreatedAt.set(payload.id, payload.createdAt);
    }
  }

  _emitAssembledIfChanged() {
    const assembled = this._assembleRemoteState();
    if (!assembled) return;

    const nextVaultJson = JSON.stringify(buildVaultDocPayload(assembled));
    let changed = nextVaultJson !== this._lastPushedVaultJson;
    if (!changed && assembled.watchlists.length !== this._lastPushedListJson.size) {
      changed = true;
    }
    if (!changed) {
      for (const wl of assembled.watchlists) {
        const preserved = this._knownCreatedAt.get(wl.id) || wl.createdAt;
        const json = JSON.stringify(buildWatchlistDocPayload(wl, preserved));
        if (json !== this._lastPushedListJson.get(wl.id)) {
          changed = true;
          break;
        }
      }
    }

    if (changed) {
      this._recordSyncedBaseline(assembled);
      this.onRemoteState?.(assembled);
      this.onStatusChange?.('saved', 'Cloud synced');
    }
  }

  _detachListeners() {
    if (this._unsubVault) { this._unsubVault(); this._unsubVault = null; }
    if (this._unsubLists) { this._unsubLists(); this._unsubLists = null; }
  }

  _resetTracking() {
    this._remoteVault = null;
    this._remoteLists.clear();
    this._knownCreatedAt.clear();
    this._lastPushedVaultJson = null;
    this._lastPushedListJson.clear();
  }
}
