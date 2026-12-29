/**
 * TickerVault — Main Application Controller
 * Unlimited TradingView watchlists, collapsible sections, direct TradingView launcher,
 * external browser watchlist importer, drag-and-drop, keyboard navigation, and optional live chart preview.
 */

import {
  FLAG_COLORS,
  StatePersistence,
  buildTradingViewUrl,
  createId,
  exportWatchlistToTradingViewTxt,
  normalizeChartBaseUrl,
  normalizeSymbol,
  sanitizeState,
} from './store.js';
import { TRADINGVIEW_EXTRACTOR_SCRIPT, parseImportText } from './extractor.js';
import { TradingViewChartPreview, TradingViewQuotesTable } from './chart-widget.js';
import { CloudSync } from './cloud.js';
import {
  QuoteManager,
  formatCount,
  formatPercent,
  formatPrice,
  formatVolume,
  loadQuoteApiKeys,
  saveQuoteApiKeys,
} from './quotes.js';
import { TV_SEARCH_CATEGORIES, TradingViewSearchClient } from './tv-search.js';

const SIDEBAR_COLLAPSED_KEY = 'tickervault_sidebar_collapsed_v1';
const SPLIT_WIDTH_KEY = 'tickervault_split_width_v1';
const SPLIT_HEIGHT_KEY = 'tickervault_split_height_v1';
const ADD_SECTION_MAP_KEY = 'tickervault_add_section_v1';

const FLAG_ORDER = Object.fromEntries(FLAG_COLORS.map((f, idx) => [f.id, idx]));

// ============================================================================
// App State & Runtime Refs
// ============================================================================

let state = null;
let searchQuery = '';
let activeFlagFilter = null; // null | 'red' | 'blue' | ...
let selectedTickerId = null;
let flagPopoverTarget = null;    // { watchlistId, tickerId, anchorEl }
let sectionMenuTarget = null;    // { watchlistId, sectionId, anchorEl }
let inlineAddSectionId = null;   // sectionId currently showing inline quick-add input
let editingContext = null;       // { watchlistId, tickerId, flag }
let lastParsedImport = null;
let activeImportTab = 'extractor';
let dragPayload = null;          // { watchlistId, tickerId }
let sectionDragPayload = null;   // { watchlistId, sectionId }
let quickAddSectionByWatchlist = {}; // watchlistId -> sectionId (sticky target group)
let confirmResolver = null;
let quotesTableMode = false;
let sidebarCollapsed = false;
let quoteRefreshIntervalId = null;
let deferredInstallPrompt = null;
const tvSearchClient = new TradingViewSearchClient();
const tvSearchState = {
  query: '',
  searchType: '',
  loading: false,
  loadingMore: false,
  error: null,
  items: [],
  remaining: 0,
  visibleLimit: 15,
  nextStart: 0,
  requestSeq: 0,
};
let tvSearchDebounceId = null;
let previewExternalItem = null;
let quotesTvCollapsed = false;

// DOM cache
const el = {
  appShell: document.getElementById('appShell'),
  themeColorMeta: document.getElementById('themeColorMeta'),
  sidebar: document.getElementById('sidebar'),
  sidebarBackdrop: document.getElementById('sidebarBackdrop'),
  toggleSidebarBtn: document.getElementById('toggleSidebarBtn'),
  closeSidebarBtn: document.getElementById('closeSidebarBtn'),
  totalTickerBadge: document.getElementById('totalTickerBadge'),
  sidebarImportBtn: document.getElementById('sidebarImportBtn'),
  googleSignInBtn: document.getElementById('googleSignInBtn'),
  accountCard: document.getElementById('accountCard'),
  accountAvatar: document.getElementById('accountAvatar'),
  accountAvatarFallback: document.getElementById('accountAvatarFallback'),
  accountName: document.getElementById('accountName'),
  accountEmail: document.getElementById('accountEmail'),
  signOutBtn: document.getElementById('signOutBtn'),
  allTickersNav: document.getElementById('allTickersNav'),
  allTickersCount: document.getElementById('allTickersCount'),
  watchlistNav: document.getElementById('watchlistNav'),
  newWatchlistBtn: document.getElementById('newWatchlistBtn'),
  flagFilterGrid: document.getElementById('flagFilterGrid'),
  clearFlagFilterBtn: document.getElementById('clearFlagFilterBtn'),
  syncStatus: document.getElementById('syncStatus'),
  installAppBtn: document.getElementById('installAppBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  shortcutsBtn: document.getElementById('shortcutsBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
  installSettingsStatus: document.getElementById('installSettingsStatus'),
  settingsInstallBtn: document.getElementById('settingsInstallBtn'),
  installGuideDialog: document.getElementById('installGuideDialog'),
  installGuideBody: document.getElementById('installGuideBody'),

  activeListTitle: document.getElementById('activeListTitle'),
  activeListMeta: document.getElementById('activeListMeta'),
  listHeaderActions: document.getElementById('listHeaderActions'),
  renameListBtn: document.getElementById('renameListBtn'),
  exportTxtBtn: document.getElementById('exportTxtBtn'),
  searchInput: document.getElementById('searchInput'),
  searchClearBtn: document.getElementById('searchClearBtn'),
  searchKbdHint: document.getElementById('searchKbdHint'),
  modeDirectBtn: document.getElementById('modeDirectBtn'),
  modePreviewBtn: document.getElementById('modePreviewBtn'),
  modeQuotesBtn: document.getElementById('modeQuotesBtn'),
  quotesTablePane: document.getElementById('quotesTablePane'),
  quotesTvSearchHost: document.getElementById('quotesTvSearchHost'),
  quotesTableMount: document.getElementById('quotesTableMount'),
  backToListBtn: document.getElementById('backToListBtn'),
  refreshQuotesBtn: document.getElementById('refreshQuotesBtn'),
  quotesStatusLabel: document.getElementById('quotesStatusLabel'),
  previewLiveQuote: document.getElementById('previewLiveQuote'),

  importBanner: document.getElementById('importBanner'),
  bannerImportBtn: document.getElementById('bannerImportBtn'),
  dismissBannerBtn: document.getElementById('dismissBannerBtn'),

  contentSplit: document.getElementById('contentSplit'),
  quickAddForm: document.getElementById('quickAddForm'),
  quickAddInput: document.getElementById('quickAddInput'),
  quickAddSectionSelect: document.getElementById('quickAddSectionSelect'),
  quickAddError: document.getElementById('quickAddError'),
  addSectionBtn: document.getElementById('addSectionBtn'),
  activeFiltersChips: document.getElementById('activeFiltersChips'),
  reuseTabToggle: document.getElementById('reuseTabToggle'),
  sortSelect: document.getElementById('sortSelect'),
  tickerListScroll: document.getElementById('tickerListScroll'),
  tickerListContainer: document.getElementById('tickerListContainer'),
  tvSearchResultsHost: document.getElementById('tvSearchResultsHost'),
  tvSearchLiveStatus: document.getElementById('tvSearchLiveStatus'),

  previewPane: document.getElementById('previewPane'),
  splitResizer: document.getElementById('splitResizer'),
  previewFlagBtn: document.getElementById('previewFlagBtn'),
  previewSymbol: document.getElementById('previewSymbol'),
  previewExchange: document.getElementById('previewExchange'),
  previewDesc: document.getElementById('previewDesc'),
  previewAddBtn: document.getElementById('previewAddBtn'),
  previewLaunchLink: document.getElementById('previewLaunchLink'),
  previewEditBtn: document.getElementById('previewEditBtn'),
  closePreviewBtn: document.getElementById('closePreviewBtn'),
  previewChartWrap: document.getElementById('previewChartWrap'),

  flagPopover: document.getElementById('flagPopover'),
  sectionMenuPopover: document.getElementById('sectionMenuPopover'),
  toastRegion: document.getElementById('toastRegion'),

  importDialog: document.getElementById('importDialog'),
  copyExtractorBtn: document.getElementById('copyExtractorBtn'),
  toggleScriptPreviewBtn: document.getElementById('toggleScriptPreviewBtn'),
  extractorScriptPreview: document.getElementById('extractorScriptPreview'),
  importFileInput: document.getElementById('importFileInput'),
  importFileName: document.getElementById('importFileName'),
  backupFileInput: document.getElementById('backupFileInput'),
  pasteClipboardBtn: document.getElementById('pasteClipboardBtn'),
  importTextArea: document.getElementById('importTextArea'),
  importParsePreview: document.getElementById('importParsePreview'),
  importOptionsRow: document.getElementById('importOptionsRow'),
  importModeSelect: document.getElementById('importModeSelect'),
  importNameGroup: document.getElementById('importNameGroup'),
  importListNameInput: document.getElementById('importListNameInput'),
  importUpdateBaseUrlWrap: document.getElementById('importUpdateBaseUrlWrap'),
  importUpdateBaseUrlCheck: document.getElementById('importUpdateBaseUrlCheck'),
  detectedChartUrlLabel: document.getElementById('detectedChartUrlLabel'),
  confirmImportBtn: document.getElementById('confirmImportBtn'),

  editTickerDialog: document.getElementById('editTickerDialog'),
  editTickerForm: document.getElementById('editTickerForm'),
  editSymbolInput: document.getElementById('editSymbolInput'),
  editSymbolError: document.getElementById('editSymbolError'),
  editSectionSelect: document.getElementById('editSectionSelect'),
  editDescInput: document.getElementById('editDescInput'),
  editTagsInput: document.getElementById('editTagsInput'),
  editWatchlistSelect: document.getElementById('editWatchlistSelect'),
  editFlagGroup: document.getElementById('editFlagGroup'),
  editNotesInput: document.getElementById('editNotesInput'),
  editDeleteTickerBtn: document.getElementById('editDeleteTickerBtn'),

  settingsDialog: document.getElementById('settingsDialog'),
  settingsForm: document.getElementById('settingsForm'),
  settingsBaseUrl: document.getElementById('settingsBaseUrl'),
  settingsBaseUrlError: document.getElementById('settingsBaseUrlError'),
  settingsInterval: document.getElementById('settingsInterval'),
  settingsTabBehavior: document.getElementById('settingsTabBehavior'),
  settingsFinnhubKey: document.getElementById('settingsFinnhubKey'),
  settingsTwelveDataKey: document.getElementById('settingsTwelveDataKey'),
  storagePathNote: document.getElementById('storagePathNote'),
  exportJsonBackupBtn: document.getElementById('exportJsonBackupBtn'),
  openImportFromSettingsBtn: document.getElementById('openImportFromSettingsBtn'),

  shortcutsDialog: document.getElementById('shortcutsDialog'),

  confirmDialog: document.getElementById('confirmDialog'),
  confirmForm: document.getElementById('confirmForm'),
  confirmTitle: document.getElementById('confirmTitle'),
  confirmMessage: document.getElementById('confirmMessage'),
  confirmInputGroup: document.getElementById('confirmInputGroup'),
  confirmInputLabel: document.getElementById('confirmInputLabel'),
  confirmInput: document.getElementById('confirmInput'),
  confirmInputError: document.getElementById('confirmInputError'),
  confirmSubmitBtn: document.getElementById('confirmSubmitBtn'),
};

const persistence = new StatePersistence((syncState, label) => {
  if (cloudSync.user) return; // Cloud sync drives status indicator when signed in
  el.syncStatus.dataset.state = syncState;
  el.syncStatus.querySelector('.sync-label').textContent = label;
});

const cloudSync = new CloudSync({
  onUserChange: (user) => {
    renderAccountCard(user);
    if (!user) {
      el.syncStatus.dataset.state = 'saved';
      el.syncStatus.querySelector('.sync-label').textContent = 'Local browser only';
    }
  },
  onRemoteState: (remoteState) => {
    state = remoteState;
    persistence.scheduleSave(state);
    renderAll();
  },
  onStatusChange: (syncState, label) => {
    el.syncStatus.dataset.state = syncState;
    el.syncStatus.querySelector('.sync-label').textContent = label;
  },
  onToast: (msg, opts) => showToast(msg, opts),
});

const chartPreview = new TradingViewChartPreview(el.previewChartWrap);
const quotesTable = new TradingViewQuotesTable(el.quotesTableMount);

const quoteManager = new QuoteManager(({ loading }) => {
  const isBusy = Boolean(loading);
  el.refreshQuotesBtn.classList.toggle('loading', isBusy);
  el.refreshQuotesBtn.setAttribute('aria-busy', String(isBusy));
  updateQuotesStatusBadge();
  if (!document.activeElement?.closest('.section-inline-add')) {
    renderTickerList();
  }
  renderPreviewPane();
});

function prefersReducedMotion() {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

// ============================================================================
// Helpers
// ============================================================================

function save() {
  persistence.scheduleSave(state);
  if (cloudSync.user) {
    cloudSync.scheduleSave(state);
  }
}

function renderAccountCard(user) {
  if (!user) {
    el.googleSignInBtn.classList.remove('hidden');
    el.accountCard.classList.add('hidden');
    return;
  }
  el.googleSignInBtn.classList.add('hidden');
  el.accountCard.classList.remove('hidden');
  const displayName = user.displayName || user.email || 'Google Account';
  el.accountName.textContent = displayName;
  el.accountEmail.textContent = user.email || '';

  if (user.photoURL) {
    el.accountAvatar.src = user.photoURL;
    el.accountAvatar.classList.remove('hidden');
    el.accountAvatarFallback.classList.add('hidden');
    el.accountAvatar.onerror = () => {
      el.accountAvatar.classList.add('hidden');
      el.accountAvatarFallback.textContent = displayName.slice(0, 1).toUpperCase();
      el.accountAvatarFallback.classList.remove('hidden');
    };
  } else {
    el.accountAvatar.classList.add('hidden');
    el.accountAvatarFallback.textContent = displayName.slice(0, 1).toUpperCase();
    el.accountAvatarFallback.classList.remove('hidden');
  }
}

function getActiveWatchlist() {
  if (state.activeView === 'all') return null;
  return state.watchlists.find(w => w.id === state.activeView) || state.watchlists[0];
}

function findTicker(tickerId, preferredWatchlistId = null) {
  if (!tickerId) return null;
  if (preferredWatchlistId) {
    const wl = state.watchlists.find(w => w.id === preferredWatchlistId);
    const found = wl?.items.find(i => i.id === tickerId);
    if (found) return { watchlist: wl, item: found };
  }
  for (const wl of state.watchlists) {
    const found = wl.items.find(i => i.id === tickerId);
    if (found) return { watchlist: wl, item: found };
  }
  return null;
}

function getTotalTickerCount() {
  return state.watchlists.reduce((sum, w) => sum + w.items.length, 0);
}

function createSvgIcon(paths, size = 14) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

function createFlagSvg(size = 13) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'flag-svg');
  svg.setAttribute('viewBox', '0 0 14 12');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(Math.round(size * 0.86)));
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M14 12L10 6l4-6H0v12z');
  svg.appendChild(path);
  return svg;
}

function showToast(message, { tone = 'default', actionLabel = null, onAction = null, duration = 4200 } = {}) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  if (tone !== 'default') toast.dataset.tone = tone;

  const span = document.createElement('span');
  span.textContent = message;
  toast.appendChild(span);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.remove();
  };

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      onAction();
      dismiss();
    });
    toast.appendChild(btn);
  }

  el.toastRegion.appendChild(toast);
  setTimeout(dismiss, duration);
}

function openConfirmModal({ title, message, submitLabel = 'Confirm', danger = false, inputLabel = null, inputValue = '', placeholder = '' }) {
  return new Promise(resolve => {
    confirmResolver = resolve;
    setFieldError(el.confirmInputError, el.confirmInput, '');
    el.confirmTitle.textContent = title;
    el.confirmMessage.textContent = message || '';
    el.confirmMessage.classList.toggle('hidden', !message);
    el.confirmSubmitBtn.textContent = submitLabel;
    el.confirmSubmitBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';

    if (inputLabel !== null) {
      el.confirmInputGroup.classList.remove('hidden');
      el.confirmInputLabel.textContent = inputLabel;
      el.confirmInput.value = inputValue;
      el.confirmInput.placeholder = placeholder;
      el.confirmInput.required = true;
    } else {
      el.confirmInputGroup.classList.add('hidden');
      el.confirmInput.required = false;
      el.confirmInput.value = '';
    }

    el.confirmDialog.showModal();
    if (inputLabel !== null) {
      requestAnimationFrame(() => {
        el.confirmInput.focus();
        el.confirmInput.select();
      });
    }
  });
}

function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function launchTradingView(item, watchlistId = null) {
  if (!item) return;
  const url = buildTradingViewUrl(item.fullSymbol, state.settings);
  const useNewTab = isStandalonePwa() || state.settings.tabBehavior !== 'reuse';
  const target = useNewTab ? '_blank' : 'tv_tracker_chart';
  const features = useNewTab ? 'noopener,noreferrer' : '';
  const win = window.open(url, target, features);
  if (win && !useNewTab) {
    try { win.focus(); } catch { /* cross-origin focus optional */ }
  }
  markTickerOpened(item.id, watchlistId);
}

function markTickerOpened(tickerId, watchlistId = null) {
  const found = findTicker(tickerId, watchlistId);
  if (found) {
    found.item.lastOpenedAt = new Date().toISOString();
    save();
  }
}

// ============================================================================
// Filtering & Sorting
// ============================================================================

function matchesFilters(item, watchlistName = '') {
  if (activeFlagFilter && item.flag !== activeFlagFilter) return false;
  if (!searchQuery) return true;
  const q = searchQuery.toLowerCase();
  return (
    item.fullSymbol.toLowerCase().includes(q) ||
    item.symbol.toLowerCase().includes(q) ||
    item.exchange.toLowerCase().includes(q) ||
    item.description.toLowerCase().includes(q) ||
    item.notes.toLowerCase().includes(q) ||
    item.tags.some(t => t.toLowerCase().includes(q)) ||
    watchlistName.toLowerCase().includes(q)
  );
}

function sortItems(items) {
  const mode = state.settings.sortBy || 'manual';
  if (mode === 'manual') return items;
  const copy = [...items];
  if (mode === 'symbol') {
    copy.sort((a, b) => a.symbol.localeCompare(b.symbol) || a.fullSymbol.localeCompare(b.fullSymbol));
  } else if (mode === 'exchange') {
    copy.sort((a, b) => (a.exchange || 'ZZZ').localeCompare(b.exchange || 'ZZZ') || a.symbol.localeCompare(b.symbol));
  } else if (mode === 'flag') {
    copy.sort((a, b) => {
      const fa = a.flag ? FLAG_ORDER[a.flag] : 99;
      const fb = b.flag ? FLAG_ORDER[b.flag] : 99;
      return fa - fb || a.symbol.localeCompare(b.symbol);
    });
  } else if (mode === 'recent') {
    copy.sort((a, b) => {
      const ta = a.lastOpenedAt ? Date.parse(a.lastOpenedAt) : 0;
      const tb = b.lastOpenedAt ? Date.parse(b.lastOpenedAt) : 0;
      return tb - ta || a.symbol.localeCompare(b.symbol);
    });
  }
  return copy;
}

function getVisibleFlatRows() {
  const rows = [];
  if (state.activeView === 'all') {
    for (const wl of state.watchlists) {
      const matched = sortItems(wl.items.filter(it => matchesFilters(it, wl.name)));
      for (const item of matched) {
        rows.push({ watchlist: wl, item });
      }
    }
    return rows;
  }

  const wl = getActiveWatchlist();
  if (!wl) return rows;
  for (const sec of wl.sections) {
    if (sec.collapsed && !searchQuery && !activeFlagFilter) continue;
    const secItems = sortItems(wl.items.filter(it => it.sectionId === sec.id && matchesFilters(it, wl.name)));
    for (const item of secItems) {
      rows.push({ watchlist: wl, item });
    }
  }
  return rows;
}

// ============================================================================
// Rendering
// ============================================================================

let mobileSidebarAnimTimer = null;

function applySidebarState() {
  const isMobile = window.innerWidth <= 780;
  if (isMobile) {
    el.appShell.classList.remove('sidebar-collapsed');
    el.toggleSidebarBtn.setAttribute('aria-expanded', String(el.sidebar.classList.contains('open')));
    return;
  }
  if (el.sidebar.classList.contains('open')) {
    el.sidebar.classList.remove('open', 'is-animating');
    el.sidebarBackdrop.classList.add('hidden');
  }
  el.appShell.classList.toggle('sidebar-collapsed', sidebarCollapsed);
  el.toggleSidebarBtn.setAttribute('aria-expanded', String(!sidebarCollapsed));
}

function setMobileSidebarOpen(open) {
  clearTimeout(mobileSidebarAnimTimer);
  el.sidebar.classList.add('is-animating');
  el.sidebar.classList.toggle('open', open);
  el.sidebarBackdrop.classList.toggle('hidden', !open);
  el.toggleSidebarBtn.setAttribute('aria-expanded', String(open));
  mobileSidebarAnimTimer = setTimeout(() => {
    el.sidebar.classList.remove('is-animating');
  }, 220);
}

function toggleSidebar() {
  if (window.innerWidth <= 780) {
    setMobileSidebarOpen(!el.sidebar.classList.contains('open'));
    return;
  }
  sidebarCollapsed = !sidebarCollapsed;
  try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? '1' : '0'); } catch {}
  applySidebarState();
}

function loadSavedAddSectionMap() {
  try {
    const raw = localStorage.getItem(ADD_SECTION_MAP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') quickAddSectionByWatchlist = parsed;
    }
  } catch {
    quickAddSectionByWatchlist = {};
  }
}

function setPreferredAddSection(watchlistId, sectionId) {
  if (!watchlistId || !sectionId) return;
  quickAddSectionByWatchlist[watchlistId] = sectionId;
  try { localStorage.setItem(ADD_SECTION_MAP_KEY, JSON.stringify(quickAddSectionByWatchlist)); } catch {}
}

function updateQuickAddPlaceholder() {
  if (state.activeView === 'all') {
    const wlId = (el.quickAddSectionSelect.value || '').replace(/^wl::/, '');
    const wl = state.watchlists.find(w => w.id === wlId) || state.watchlists[0];
    el.quickAddInput.placeholder = wl
      ? `Add ticker(s) to “${wl.name}”…`
      : 'Add NASDAQ:NVDA, BTCUSDT, or a TradingView URL…';
    return;
  }
  const wl = getActiveWatchlist();
  const sec = wl?.sections.find(s => s.id === el.quickAddSectionSelect.value);
  el.quickAddInput.placeholder = sec
    ? `Add ticker(s) to “${sec.name}”…`
    : 'Add NASDAQ:NVDA, BTCUSDT, or a TradingView URL…';
}

function syncStateToUrl() {
  if (!state) return;
  try {
    const url = new URL(window.location.href);
    const params = url.searchParams;

    if (state.activeView) params.set('view', state.activeView);
    else params.delete('view');

    const activeMode = quotesTableMode ? 'quotes' : state.settings.mode;
    if (activeMode && activeMode !== 'direct') params.set('mode', activeMode);
    else params.delete('mode');

    if (searchQuery) params.set('q', searchQuery);
    else params.delete('q');

    if (activeFlagFilter) params.set('flag', activeFlagFilter);
    else params.delete('flag');

    if (state.settings.sortBy && state.settings.sortBy !== 'manual') params.set('sort', state.settings.sortBy);
    else params.delete('sort');

    const selectedFound = findTicker(selectedTickerId);
    if (!quotesTableMode && state.settings.mode === 'preview') {
      if (selectedFound) {
        params.set('symbol', selectedFound.item.fullSymbol);
      } else if (previewExternalItem) {
        params.set('symbol', previewExternalItem.fullSymbol);
      } else {
        params.delete('symbol');
      }
    } else {
      params.delete('symbol');
    }

    const next = `${url.pathname}${params.toString() ? `?${params.toString()}` : ''}${url.hash}`;
    if (next !== `${location.pathname}${location.search}${location.hash}`) {
      history.replaceState(null, '', next);
    }
  } catch {
    // Ignore history API errors in restricted contexts
  }
}

function applyInitialUrlParams() {
  try {
    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view');
    if (viewParam === 'all' || (viewParam && state.watchlists.some(w => w.id === viewParam))) {
      state.activeView = viewParam;
    }
    const modeParam = params.get('mode');
    if (modeParam === 'quotes') {
      quotesTableMode = true;
    } else if (modeParam === 'preview' || modeParam === 'direct') {
      quotesTableMode = false;
      state.settings.mode = modeParam;
    }
    const qParam = params.get('q');
    if (qParam) {
      searchQuery = qParam.trim();
      el.searchInput.value = searchQuery;
    }
    const flagParam = params.get('flag');
    if (flagParam && FLAG_COLORS.some(f => f.id === flagParam)) {
      activeFlagFilter = flagParam;
    }
    const sortParam = params.get('sort');
    if (['manual', 'symbol', 'exchange', 'flag', 'recent'].includes(sortParam)) {
      state.settings.sortBy = sortParam;
    }
    const symParam = params.get('symbol');
    if (symParam) {
      const upper = symParam.toUpperCase();
      for (const wl of state.watchlists) {
        const hit = wl.items.find(i => i.fullSymbol.toUpperCase() === upper || i.symbol.toUpperCase() === upper);
        if (hit) {
          selectedTickerId = hit.id;
          break;
        }
      }
    }
  } catch {
    // Ignore malformed query strings
  }
}

function getScopedItems() {
  if (state.activeView === 'all') {
    return state.watchlists.flatMap(w => w.items);
  }
  const wl = getActiveWatchlist();
  return wl ? wl.items : [];
}

function updateQuotesStatusBadge() {
  const items = getScopedItems();
  const resolvedCount = items.filter(it => quoteManager.get(it.fullSymbol)).length;
  if (quoteManager.loading && resolvedCount === 0) {
    el.quotesStatusLabel.textContent = 'Loading…';
  } else if (items.length === 0) {
    el.quotesStatusLabel.textContent = 'Live Data';
  } else {
    el.quotesStatusLabel.textContent = `${formatCount(resolvedCount)}/${formatCount(items.length)} live`;
  }
}

function triggerQuotesRefresh(force = false) {
  const items = getScopedItems();
  if (items.length === 0) return;
  quoteManager.refreshForItems(items, { force });
}

function renderQuotesTableView() {
  if (!quotesTableMode) return;
  let groups = [];
  if (state.activeView === 'all') {
    groups = state.watchlists.map(wl => ({
      name: wl.name,
      items: wl.items.filter(it => matchesFilters(it, wl.name)),
    }));
  } else {
    const wl = getActiveWatchlist();
    if (wl) {
      groups = wl.sections.map(sec => ({
        name: sec.name,
        items: wl.items.filter(it => it.sectionId === sec.id && matchesFilters(it, wl.name)),
      }));
    }
  }
  quotesTable.render(groups, { theme: state.settings.theme });
}

function renderAll() {
  applyTheme();
  applySidebarState();
  syncSearchInputChrome();
  renderSidebar();
  renderTopbar();
  renderQuickAddControls();
  renderSubbar();
  updateQuotesStatusBadge();
  if (quotesTableMode) {
    renderQuotesTableView();
  } else {
    renderTickerList();
    renderPreviewPane();
    triggerQuotesRefresh(false);
  }
  renderTvSearchResults();
  syncStateToUrl();
}

function applyTheme() {
  const isLight = state.settings.theme === 'light';
  document.documentElement.dataset.theme = isLight ? 'light' : 'dark';
  if (el.themeColorMeta) {
    el.themeColorMeta.setAttribute('content', isLight ? '#ffffff' : '#000000');
  }
  const toggleLabel = isLight ? 'Switch to Dark Theme' : 'Switch to Light Theme';
  el.themeToggleBtn.setAttribute('aria-label', toggleLabel);
  el.themeToggleBtn.title = toggleLabel;
}

function renderSidebar() {
  const total = getTotalTickerCount();
  el.totalTickerBadge.textContent = `${formatCount(total)} ${total === 1 ? 'ticker' : 'tickers'} · Unlimited`;
  el.allTickersCount.textContent = formatCount(total);
  const isAllActive = state.activeView === 'all';
  el.allTickersNav.classList.toggle('active', isAllActive);
  if (isAllActive) el.allTickersNav.setAttribute('aria-current', 'page');
  else el.allTickersNav.removeAttribute('aria-current');

  // Semantic <ul><li><button> watchlist nav list batched via DocumentFragment
  const navFrag = document.createDocumentFragment();
  for (const wl of state.watchlists) {
    const li = document.createElement('li');
    li.className = 'watchlist-nav-li';
    if (state.activeView === wl.id) li.classList.add('active');

    const navBtn = document.createElement('button');
    navBtn.type = 'button';
    navBtn.className = 'nav-item';
    if (state.activeView === wl.id) navBtn.setAttribute('aria-current', 'page');

    const left = document.createElement('span');
    left.className = 'nav-item-left';
    left.appendChild(createSvgIcon(['M4 6h16', 'M4 12h16', 'M4 18h10'], 14));
    const nameSpan = document.createElement('span');
    nameSpan.className = 'nav-item-name';
    nameSpan.textContent = wl.name;
    left.appendChild(nameSpan);

    const countSpan = document.createElement('span');
    countSpan.className = 'nav-count';
    countSpan.textContent = formatCount(wl.items.length);

    navBtn.append(left, countSpan);
    navBtn.addEventListener('click', () => {
      state.activeView = wl.id;
      closeMobileSidebar();
      save();
      renderAll();
    });

    const actions = document.createElement('span');
    actions.className = 'nav-item-actions';

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'icon-btn icon-btn-xs';
    dupBtn.title = 'Duplicate Watchlist';
    dupBtn.setAttribute('aria-label', `Duplicate ${wl.name}`);
    dupBtn.appendChild(createSvgIcon(['M9 9h10v10H9z', 'M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1'], 12));
    dupBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      duplicateWatchlist(wl.id);
    });
    actions.appendChild(dupBtn);

    if (state.watchlists.length > 1) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'icon-btn icon-btn-xs icon-btn-danger';
      delBtn.title = 'Delete Watchlist';
      delBtn.setAttribute('aria-label', `Delete ${wl.name}`);
      delBtn.appendChild(createSvgIcon(['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'], 12));
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteWatchlist(wl.id);
      });
      actions.appendChild(delBtn);
    }

    li.append(navBtn, actions);

    // Drop target: drag a ticker onto a watchlist to move it there
    li.addEventListener('dragover', (e) => {
      if (!dragPayload || dragPayload.watchlistId === wl.id) return;
      e.preventDefault();
      li.classList.add('drag-over');
    });
    li.addEventListener('dragleave', () => li.classList.remove('drag-over'));
    li.addEventListener('drop', (e) => {
      li.classList.remove('drag-over');
      if (!dragPayload || dragPayload.watchlistId === wl.id) return;
      e.preventDefault();
      moveTickerToWatchlist(dragPayload.watchlistId, dragPayload.tickerId, wl.id);
      dragPayload = null;
    });

    navFrag.appendChild(li);
  }
  el.watchlistNav.textContent = '';
  el.watchlistNav.appendChild(navFrag);

  // Flag filter chips
  const flagCounts = Object.fromEntries(FLAG_COLORS.map(f => [f.id, 0]));
  const scopeWatchlists = state.activeView === 'all' ? state.watchlists : [getActiveWatchlist()].filter(Boolean);
  for (const wl of scopeWatchlists) {
    for (const it of wl.items) {
      if (it.flag && flagCounts[it.flag] !== undefined) {
        flagCounts[it.flag]++;
      }
    }
  }

  el.clearFlagFilterBtn.classList.toggle('hidden', !activeFlagFilter);
  const flagFrag = document.createDocumentFragment();
  for (const flag of FLAG_COLORS) {
    const isActive = activeFlagFilter === flag.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'flag-filter-btn';
    if (isActive) btn.classList.add('active');
    btn.setAttribute('aria-pressed', String(isActive));
    btn.title = `Filter ${flag.label} flagged tickers`;

    const sw = document.createElement('span');
    sw.className = 'flag-swatch';
    sw.setAttribute('aria-hidden', 'true');
    sw.style.background = flag.hex;
    btn.appendChild(sw);

    const lbl = document.createElement('span');
    lbl.textContent = flagCounts[flag.id] > 0 ? `${flag.label} (${formatCount(flagCounts[flag.id])})` : flag.label;
    btn.appendChild(lbl);

    btn.addEventListener('click', () => {
      activeFlagFilter = activeFlagFilter === flag.id ? null : flag.id;
      renderAll();
    });
    flagFrag.appendChild(btn);
  }
  el.flagFilterGrid.textContent = '';
  el.flagFilterGrid.appendChild(flagFrag);
}

function renderTopbar() {
  const isAll = state.activeView === 'all';
  const wl = getActiveWatchlist();

  if (isAll) {
    const total = getTotalTickerCount();
    const listCount = state.watchlists.length;
    el.activeListTitle.textContent = 'All Tickers';
    el.activeListMeta.textContent = `${formatCount(total)} across ${formatCount(listCount)} ${listCount === 1 ? 'list' : 'lists'}`;
    el.listHeaderActions.classList.add('hidden');
  } else if (wl) {
    const itemCount = wl.items.length;
    const groupCount = wl.sections.length;
    el.activeListTitle.textContent = wl.name;
    el.activeListMeta.textContent = `${formatCount(itemCount)} ${itemCount === 1 ? 'ticker' : 'tickers'} · ${formatCount(groupCount)} ${groupCount === 1 ? 'group' : 'groups'}`;
    el.listHeaderActions.classList.remove('hidden');
  }

  const isPreview = !quotesTableMode && state.settings.mode === 'preview';
  const isDirect = !quotesTableMode && !isPreview;
  el.modeDirectBtn.classList.toggle('active', isDirect);
  el.modeDirectBtn.setAttribute('aria-pressed', String(isDirect));
  el.modePreviewBtn.classList.toggle('active', isPreview);
  el.modePreviewBtn.setAttribute('aria-pressed', String(isPreview));
  el.modeQuotesBtn.classList.toggle('active', quotesTableMode);
  el.modeQuotesBtn.setAttribute('aria-pressed', String(quotesTableMode));
  el.contentSplit.classList.toggle('hidden', quotesTableMode);
  el.contentSplit.classList.toggle('with-preview', isPreview);
  el.splitResizer.classList.toggle('hidden', !isPreview);
  el.previewPane.classList.toggle('hidden', !isPreview);
  el.quotesTablePane.classList.toggle('hidden', !quotesTableMode);
  if (isPreview) syncResizerAria();

  const showBanner = !state.hasImportedFromTV && !state.settings.bannerDismissed;
  el.importBanner.classList.toggle('hidden', !showBanner);
}

function renderQuickAddControls() {
  const isAll = state.activeView === 'all';
  const wl = isAll ? state.watchlists[0] : getActiveWatchlist();
  const prevValue = el.quickAddSectionSelect.value;

  el.addSectionBtn.classList.toggle('hidden', isAll);
  el.quickAddSectionSelect.textContent = '';

  if (isAll) {
    for (const w of state.watchlists) {
      const opt = document.createElement('option');
      opt.value = `wl::${w.id}`;
      opt.textContent = w.name;
      el.quickAddSectionSelect.appendChild(opt);
    }
    if (prevValue && state.watchlists.some(w => `wl::${w.id}` === prevValue)) {
      el.quickAddSectionSelect.value = prevValue;
    }
  } else if (wl) {
    for (const sec of wl.sections) {
      const opt = document.createElement('option');
      opt.value = sec.id;
      opt.textContent = sec.name;
      el.quickAddSectionSelect.appendChild(opt);
    }
    const remembered = quickAddSectionByWatchlist[wl.id];
    if (remembered && wl.sections.some(s => s.id === remembered)) {
      el.quickAddSectionSelect.value = remembered;
    } else if (prevValue && wl.sections.some(s => s.id === prevValue)) {
      el.quickAddSectionSelect.value = prevValue;
      setPreferredAddSection(wl.id, prevValue);
    } else if (wl.sections.length > 0) {
      el.quickAddSectionSelect.value = wl.sections[0].id;
    }
  }

  updateQuickAddPlaceholder();
}

function renderSubbar() {
  el.reuseTabToggle.checked = state.settings.tabBehavior === 'reuse';
  el.sortSelect.value = state.settings.sortBy || 'manual';

  el.activeFiltersChips.textContent = '';
  const hasFilters = Boolean(searchQuery || activeFlagFilter);

  if (activeFlagFilter) {
    const fObj = FLAG_COLORS.find(f => f.id === activeFlagFilter);
    const chip = document.createElement('span');
    chip.className = 'filter-chip';
    const sw = document.createElement('span');
    sw.className = 'flag-swatch';
    sw.setAttribute('aria-hidden', 'true');
    sw.style.background = fObj?.hex || '#3291ff';
    chip.appendChild(sw);
    chip.appendChild(document.createTextNode(`Flag: ${fObj?.label || activeFlagFilter}`));
    const x = document.createElement('button');
    x.type = 'button';
    x.setAttribute('aria-label', 'Clear flag filter');
    x.textContent = '×';
    x.addEventListener('click', () => {
      activeFlagFilter = null;
      renderAll();
    });
    chip.appendChild(x);
    el.activeFiltersChips.appendChild(chip);
  }

  if (searchQuery) {
    const chip = document.createElement('span');
    chip.className = 'filter-chip';
    chip.appendChild(document.createTextNode(`Search: “${searchQuery}”`));
    const x = document.createElement('button');
    x.type = 'button';
    x.setAttribute('aria-label', 'Clear search');
    x.textContent = '×';
    x.addEventListener('click', () => {
      clearSearch();
    });
    chip.appendChild(x);
    el.activeFiltersChips.appendChild(chip);

    if (!quotesTableMode) {
      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'filter-chip tv-jump-chip';
      if (tvSearchState.loading && tvSearchState.items.length === 0) {
        jumpBtn.textContent = 'TradingView: Searching…';
      } else if (tvSearchState.error) {
        jumpBtn.textContent = 'TradingView: Retry ↓';
      } else {
        const countStr = tvSearchState.remaining > 0
          ? `${formatCount(tvSearchState.items.length)}+`
          : formatCount(tvSearchState.items.length);
        jumpBtn.textContent = `TradingView (${countStr}) ↓`;
      }
      jumpBtn.addEventListener('click', () => {
        const sec = document.getElementById('tvSearchSection');
        if (sec) {
          sec.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        }
      });
      el.activeFiltersChips.appendChild(jumpBtn);
    }
  }

  if (!hasFilters) {
    const hint = document.createElement('span');
    hint.className = 'hint-text';
    const modeMsg = state.settings.mode === 'preview'
      ? 'Click to preview chart · Double-click or Enter opens TradingView'
      : 'Click any ticker to open in TradingView';
    const tabMsg = state.settings.tabBehavior === 'reuse' ? 'Reusing 1 tab' : 'New tab per click';
    hint.textContent = `${modeMsg} · ${tabMsg}`;
    el.activeFiltersChips.appendChild(hint);
  }
}

function renderLocalNoMatchesBar() {
  const scopeLabel = state.activeView === 'all'
    ? 'All Tickers'
    : (getActiveWatchlist()?.name || 'this watchlist');

  const bar = document.createElement('div');
  bar.className = 'local-no-matches-bar';

  const msg = document.createElement('span');
  msg.textContent = activeFlagFilter
    ? `No matching tickers in “${scopeLabel}” with the active flag filter.`
    : `No matches in “${scopeLabel}” for “${searchQuery}”.`;
  bar.appendChild(msg);

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'text-link';
  clearBtn.textContent = activeFlagFilter ? 'Clear filters' : 'Clear filter';
  clearBtn.addEventListener('click', () => {
    activeFlagFilter = null;
    clearSearch();
  });
  bar.appendChild(clearBtn);

  el.tickerListContainer.appendChild(bar);
}

function renderTickerList() {
  const frag = document.createDocumentFragment();

  if (state.activeView === 'all') {
    let anyRendered = false;
    for (const wl of state.watchlists) {
      const items = sortItems(wl.items.filter(it => matchesFilters(it, wl.name)));
      if (items.length === 0) continue;
      anyRendered = true;
      const block = createSectionBlock({
        watchlist: wl,
        section: { id: `all_${wl.id}`, name: wl.name, collapsed: false },
        items,
        isAllView: true,
      });
      frag.appendChild(block);
    }

    el.tickerListContainer.textContent = '';
    if (!anyRendered) {
      if (searchQuery) {
        renderLocalNoMatchesBar();
      } else {
        renderEmptyState(Boolean(activeFlagFilter));
      }
    } else {
      el.tickerListContainer.appendChild(frag);
    }
    return;
  }

  const wl = getActiveWatchlist();
  if (!wl) {
    el.tickerListContainer.textContent = '';
    return;
  }

  const isFiltering = Boolean(searchQuery || activeFlagFilter);
  let visibleMatches = 0;

  for (let secIdx = 0; secIdx < wl.sections.length; secIdx++) {
    const sec = wl.sections[secIdx];
    const items = sortItems(wl.items.filter(it => it.sectionId === sec.id && matchesFilters(it, wl.name)));
    if (isFiltering && items.length === 0) continue;
    visibleMatches += items.length;
    const block = createSectionBlock({
      watchlist: wl,
      section: sec,
      sectionIndex: secIdx,
      items,
      isAllView: false,
      forceExpanded: isFiltering,
    });
    frag.appendChild(block);
  }

  el.tickerListContainer.textContent = '';
  if (isFiltering && visibleMatches === 0) {
    if (searchQuery) {
      renderLocalNoMatchesBar();
    } else {
      renderEmptyState(true);
    }
  } else if (!isFiltering && wl.items.length === 0 && wl.sections.length === 0) {
    renderEmptyState(false);
  } else {
    el.tickerListContainer.appendChild(frag);
  }
}

function renderEmptyState(isFilterEmpty = false) {
  const box = document.createElement('div');
  box.className = 'empty-state';

  const h2 = document.createElement('h2');
  h2.textContent = isFilterEmpty ? 'No Matching Tickers' : 'Empty Watchlist';
  box.appendChild(h2);

  const p = document.createElement('p');
  p.textContent = isFilterEmpty
    ? 'Try clearing your search or color flag filter.'
    : 'Add symbols using the bar above, or import your existing watchlist from TradingView.';
  box.appendChild(p);

  const actions = document.createElement('div');
  actions.className = 'empty-state-actions';

  if (isFilterEmpty) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn btn-ghost btn-sm';
    clearBtn.textContent = 'Clear Filters';
    clearBtn.addEventListener('click', () => {
      searchQuery = '';
      el.searchInput.value = '';
      activeFlagFilter = null;
      renderAll();
    });
    actions.appendChild(clearBtn);
  } else {
    const impBtn = document.createElement('button');
    impBtn.type = 'button';
    impBtn.className = 'btn btn-primary btn-sm';
    impBtn.textContent = 'Import from TradingView';
    impBtn.addEventListener('click', () => openImportDialog('extractor'));
    actions.appendChild(impBtn);
  }

  box.appendChild(actions);
  el.tickerListContainer.appendChild(box);
}

function createSectionBlock({ watchlist, section, sectionIndex = 0, items, isAllView, forceExpanded = false }) {
  const block = document.createElement('section');
  block.className = 'section-block';
  block.dataset.sectionId = section.id;
  if (section.collapsed && !forceExpanded) block.classList.add('collapsed');

  // Header
  const header = document.createElement('div');
  header.className = 'section-header';

  if (!isAllView && watchlist.sections.length > 1) {
    header.draggable = true;
    const secHandle = document.createElement('span');
    secHandle.className = 'section-drag-handle';
    secHandle.title = 'Drag to reorder group';
    secHandle.setAttribute('aria-hidden', 'true');
    secHandle.appendChild(createSvgIcon(['M9 5h.01', 'M9 12h.01', 'M9 19h.01', 'M15 5h.01', 'M15 12h.01', 'M15 19h.01'], 12));
    header.appendChild(secHandle);

    header.addEventListener('dragstart', (e) => {
      if (e.target.closest('button, input, select')) {
        e.preventDefault();
        return;
      }
      sectionDragPayload = { watchlistId: watchlist.id, sectionId: section.id };
      block.classList.add('section-dragging');
      document.body.classList.add('is-dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', `section:${section.id}`);
    });

    header.addEventListener('dragend', () => {
      block.classList.remove('section-dragging');
      document.body.classList.remove('is-dragging');
      document.querySelectorAll('.section-drop-before, .section-drop-after').forEach(n => {
        n.classList.remove('section-drop-before', 'section-drop-after');
      });
      sectionDragPayload = null;
    });
  }

  const heading = document.createElement('h2');
  heading.className = 'section-heading';

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'section-toggle';
  if (!isAllView) {
    toggleBtn.setAttribute('aria-expanded', String(!(section.collapsed && !forceExpanded)));
  }
  const chevron = createSvgIcon(['M6 9l6 6 6-6'], 14);
  chevron.classList.add('section-chevron');
  toggleBtn.appendChild(chevron);

  const title = document.createElement('span');
  title.className = 'section-title';
  title.textContent = section.name;
  toggleBtn.appendChild(title);

  const count = document.createElement('span');
  count.className = 'section-count';
  count.textContent = formatCount(items.length);
  toggleBtn.appendChild(count);

  toggleBtn.addEventListener('click', () => {
    if (isAllView) {
      state.activeView = watchlist.id;
      save();
      renderAll();
      return;
    }
    section.collapsed = !section.collapsed;
    save();
    block.classList.toggle('collapsed', section.collapsed);
    toggleBtn.setAttribute('aria-expanded', String(!section.collapsed));
  });
  heading.appendChild(toggleBtn);
  header.appendChild(heading);

  // Clean compact section actions: direct "+" add + "⋯" menu (keeps group titles readable on every screen size!)
  const actions = document.createElement('div');
  actions.className = 'section-actions';

  if (!isAllView) {
    const addHereBtn = document.createElement('button');
    addHereBtn.type = 'button';
    addHereBtn.className = 'icon-btn icon-btn-xs';
    addHereBtn.title = `Add Ticker to ${section.name}`;
    addHereBtn.setAttribute('aria-label', `Add ticker to ${section.name}`);
    addHereBtn.appendChild(createSvgIcon(['M12 5v14', 'M5 12h14'], 13));
    addHereBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setPreferredAddSection(watchlist.id, section.id);
      if (section.collapsed) {
        section.collapsed = false;
        save();
      }
      inlineAddSectionId = inlineAddSectionId === section.id ? null : section.id;
      renderQuickAddControls();
      renderTickerList();
      if (inlineAddSectionId === section.id) {
        const inlineInput = document.querySelector(`.section-block[data-section-id="${CSS.escape(section.id)}"] .section-inline-add input`);
        if (inlineInput) inlineInput.focus();
      }
    });
    actions.appendChild(addHereBtn);

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'icon-btn icon-btn-xs';
    menuBtn.title = `Group Options (${section.name})`;
    menuBtn.setAttribute('aria-label', `Group options for ${section.name}`);
    menuBtn.setAttribute('aria-haspopup', 'menu');
    menuBtn.setAttribute('aria-expanded', 'false');
    menuBtn.appendChild(createSvgIcon(['M12 12h.01', 'M19 12h.01', 'M5 12h.01'], 14));
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openSectionMenu(watchlist, section, sectionIndex, items, menuBtn);
    });
    actions.appendChild(menuBtn);
  } else if (items.length > 0) {
    const openAllBtn = document.createElement('button');
    openAllBtn.type = 'button';
    openAllBtn.className = 'icon-btn icon-btn-xs';
    openAllBtn.title = `Open all ${formatCount(items.length)} ${items.length === 1 ? 'ticker' : 'tickers'} in TradingView tabs`;
    openAllBtn.setAttribute('aria-label', `Open all in ${section.name}`);
    openAllBtn.appendChild(createSvgIcon(['M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6', 'M15 3h6v6', 'M10 14L21 3'], 13));
    openAllBtn.addEventListener('click', () => openAllSectionItems(section.name, items));
    actions.appendChild(openAllBtn);
  }

  header.appendChild(actions);
  block.appendChild(header);

  // Drop zone for BOTH section reordering AND dragging tickers into a section
  if (!isAllView) {
    block.addEventListener('dragover', (e) => {
      if (sectionDragPayload && sectionDragPayload.watchlistId === watchlist.id && sectionDragPayload.sectionId !== section.id) {
        e.preventDefault();
        const rect = block.getBoundingClientRect();
        const isBefore = e.clientY < rect.top + rect.height / 2;
        block.classList.toggle('section-drop-before', isBefore);
        block.classList.toggle('section-drop-after', !isBefore);
        return;
      }
      if (!dragPayload || dragPayload.watchlistId !== watchlist.id) return;
      e.preventDefault();
      block.classList.add('drag-over-section');
    });

    block.addEventListener('dragleave', (e) => {
      if (!block.contains(e.relatedTarget)) {
        block.classList.remove('drag-over-section', 'section-drop-before', 'section-drop-after');
      }
    });

    block.addEventListener('drop', (e) => {
      const wasBefore = block.classList.contains('section-drop-before');
      block.classList.remove('drag-over-section', 'section-drop-before', 'section-drop-after');

      if (sectionDragPayload && sectionDragPayload.watchlistId === watchlist.id && sectionDragPayload.sectionId !== section.id) {
        e.preventDefault();
        reorderSection(watchlist, sectionDragPayload.sectionId, section.id, wasBefore ? 'before' : 'after');
        sectionDragPayload = null;
        return;
      }

      if (!dragPayload || dragPayload.watchlistId !== watchlist.id) return;
      if (e.target.closest('.ticker-row')) return;
      e.preventDefault();
      moveTickerWithinWatchlist(watchlist, dragPayload.tickerId, section.id, null);
      dragPayload = null;
    });
  }

  // Optional inline add bar right inside this group
  if (!isAllView && inlineAddSectionId === section.id) {
    const inlineForm = document.createElement('form');
    inlineForm.className = 'section-inline-add';
    inlineForm.noValidate = true;

    const errId = `inlineAddErr_${section.id}`;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.name = 'inlineTickerSymbol';
    inp.setAttribute('aria-label', `Add ticker to ${section.name}`);
    inp.setAttribute('aria-describedby', errId);
    inp.placeholder = `Add ticker(s) to “${section.name}”…`;
    inp.autocomplete = 'off';
    inp.spellcheck = false;

    const inlineErr = document.createElement('p');
    inlineErr.id = errId;
    inlineErr.className = 'inline-field-error hidden';
    inlineErr.setAttribute('role', 'alert');

    inp.addEventListener('input', () => setFieldError(inlineErr, inp, ''));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        inlineAddSectionId = null;
        renderTickerList();
      }
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'submit';
    addBtn.className = 'btn btn-primary btn-sm';
    addBtn.textContent = 'Add';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn icon-btn-xs';
    closeBtn.title = 'Close';
    closeBtn.setAttribute('aria-label', 'Close inline add');
    closeBtn.appendChild(createSvgIcon(['M18 6L6 18', 'M6 6l12 12'], 13));
    closeBtn.addEventListener('click', () => {
      inlineAddSectionId = null;
      renderTickerList();
    });

    inlineForm.addEventListener('submit', (e) => {
      e.preventDefault();
      setFieldError(inlineErr, inp, '');
      const val = inp.value.trim();
      if (!val) {
        setFieldError(inlineErr, inp, 'Enter a ticker symbol (such as NASDAQ:NVDA or AAPL) or paste a TradingView URL.');
        return;
      }
      const { addedCount, invalid } = addTickersToTarget(val, watchlist, section.id);
      if (addedCount > 0) {
        inp.value = '';
        inlineAddSectionId = null;
        renderAll();
        scrollRowIntoView(selectedTickerId);
      } else if (invalid.length > 0) {
        setFieldError(inlineErr, inp, `Couldn’t parse “${invalid[0]}”. Enter symbols like NASDAQ:NVDA, BTCUSDT, or a TradingView URL.`);
      }
    });

    inlineForm.append(inp, addBtn, closeBtn, inlineErr);
    block.appendChild(inlineForm);
  }

  // Rows
  const rowsWrap = document.createElement('div');
  rowsWrap.className = 'section-rows';

  if (items.length === 0) {
    const emptyRow = document.createElement('div');
    emptyRow.className = 'section-empty-drop';
    emptyRow.textContent = 'No tickers yet. Click + above or drag tickers here.';
    rowsWrap.appendChild(emptyRow);
  } else {
    for (const item of items) {
      rowsWrap.appendChild(createTickerRow(watchlist, item, isAllView));
    }
  }

  block.appendChild(rowsWrap);
  return block;
}

function createTickerRow(watchlist, item, isAllView) {
  const row = document.createElement('div');
  row.className = 'ticker-row';
  row.dataset.tickerId = item.id;
  row.dataset.watchlistId = watchlist.id;
  if (selectedTickerId === item.id) row.classList.add('selected');

  const canReorder = !isAllView && state.settings.sortBy === 'manual';
  row.draggable = true;

  // 1. Drag handle
  const handle = document.createElement('span');
  handle.className = 'drag-handle';
  handle.title = canReorder ? 'Drag to reorder or drop onto another watchlist' : 'Drag onto a watchlist in the sidebar';
  handle.setAttribute('aria-hidden', 'true');
  handle.appendChild(createSvgIcon(['M9 5h.01', 'M9 12h.01', 'M9 19h.01', 'M15 5h.01', 'M15 12h.01', 'M15 19h.01'], 13));
  row.appendChild(handle);

  // 2. Color Flag Button
  const flagBtn = document.createElement('button');
  flagBtn.type = 'button';
  flagBtn.className = 'flag-dot-btn';
  if (item.flag) flagBtn.dataset.flag = item.flag;
  flagBtn.title = item.flag ? `Flag: ${item.flag} (click to change)` : 'Add color flag';
  flagBtn.setAttribute('aria-label', `Flag ${item.fullSymbol}`);
  flagBtn.setAttribute('aria-haspopup', 'menu');
  flagBtn.setAttribute('aria-expanded', 'false');
  flagBtn.appendChild(createFlagSvg(13));
  flagBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openFlagPopover(watchlist.id, item.id, flagBtn);
  });
  row.appendChild(flagBtn);

  // 3. Main Clickable Ticker Link
  const tvUrl = buildTradingViewUrl(item.fullSymbol, state.settings);
  const link = document.createElement('a');
  link.className = 'ticker-main-link';
  link.href = tvUrl;
  if (state.settings.tabBehavior === 'reuse') {
    link.target = 'tv_tracker_chart';
  } else {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }

  const ident = document.createElement('span');
  ident.className = 'ticker-identity';

  const symSpan = document.createElement('span');
  symSpan.className = 'ticker-symbol';
  symSpan.setAttribute('translate', 'no');
  symSpan.textContent = item.symbol;
  ident.appendChild(symSpan);

  if (item.exchange) {
    const exSpan = document.createElement('span');
    exSpan.className = 'exchange-pill';
    exSpan.setAttribute('translate', 'no');
    exSpan.textContent = item.exchange;
    ident.appendChild(exSpan);
  }
  link.appendChild(ident);

  const details = document.createElement('span');
  details.className = 'ticker-details';

  if (item.description) {
    const descSpan = document.createElement('span');
    descSpan.className = 'ticker-desc';
    descSpan.textContent = item.description;
    details.appendChild(descSpan);
  }

  if (isAllView) {
    const wlPill = document.createElement('span');
    wlPill.className = 'watchlist-source-pill';
    wlPill.textContent = watchlist.name;
    details.appendChild(wlPill);
  }

  if (item.tags.length > 0) {
    const tagsWrap = document.createElement('span');
    tagsWrap.className = 'ticker-tags';
    for (const t of item.tags.slice(0, 3)) {
      const pill = document.createElement('span');
      pill.className = 'tag-pill';
      pill.textContent = t;
      tagsWrap.appendChild(pill);
    }
    details.appendChild(tagsWrap);
  }

  if (item.notes.trim()) {
    const noteIcon = document.createElement('span');
    noteIcon.className = 'note-indicator';
    noteIcon.setAttribute('role', 'img');
    noteIcon.setAttribute('aria-label', 'Has notes');
    noteIcon.title = item.notes.slice(0, 140);
    noteIcon.appendChild(createSvgIcon(['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h5'], 13));
    details.appendChild(noteIcon);
  }

  link.appendChild(details);

  link.addEventListener('click', (e) => {
    const isModifiedClick = e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1;
    selectTicker(item.id, watchlist.id);
    if (state.settings.mode === 'preview' && !isModifiedClick) {
      e.preventDefault();
      return;
    }
    markTickerOpened(item.id, watchlist.id);
  });

  link.addEventListener('dblclick', (e) => {
    if (state.settings.mode === 'preview') {
      e.preventDefault();
      launchTradingView(item, watchlist.id);
    }
  });

  row.appendChild(link);

  // 4. Inline Live Quote Metrics (Last Price, Day % Change, Day Range)
  const metrics = document.createElement('div');
  metrics.className = 'ticker-metrics';
  const q = quoteManager.get(item.fullSymbol);

  if (q && q.price !== null && q.price !== undefined) {
    const tooltipParts = [`Last: ${formatPrice(q.price, item)}`];
    const pctStr = formatPercent(q.changePct);
    if (pctStr) tooltipParts.push(`Chg: ${pctStr}`);
    if (q.low !== null && q.high !== null && q.high > 0) {
      tooltipParts.push(`Day Range: ${formatPrice(q.low, item)} – ${formatPrice(q.high, item)}`);
    }
    const volStr = formatVolume(q.volume);
    if (volStr) tooltipParts.push(`Vol: ${volStr}`);
    if (q.source) tooltipParts.push(`Source: ${q.source}`);
    metrics.title = tooltipParts.join(' · ');

    // Compact Day Low–High range indicator when high & low are available
    if (q.low !== null && q.high !== null && q.high > q.low) {
      const rangeWrap = document.createElement('span');
      rangeWrap.className = 'metric-range';
      const lowSpan = document.createElement('span');
      lowSpan.textContent = formatPrice(q.low, item);
      const track = document.createElement('span');
      track.className = 'range-track';
      const dot = document.createElement('span');
      dot.className = 'range-dot';
      const posPct = Math.max(0, Math.min(100, ((q.price - q.low) / (q.high - q.low)) * 100));
      dot.style.left = `${posPct}%`;
      track.appendChild(dot);
      const highSpan = document.createElement('span');
      highSpan.textContent = formatPrice(q.high, item);
      rangeWrap.append(lowSpan, track, highSpan);
      metrics.appendChild(rangeWrap);
    }

    const priceSpan = document.createElement('span');
    priceSpan.className = 'metric-price';
    priceSpan.textContent = formatPrice(q.price, item);
    metrics.appendChild(priceSpan);

    const chgSpan = document.createElement('span');
    chgSpan.className = 'metric-chg';
    if (pctStr) {
      chgSpan.textContent = pctStr;
      if (q.changePct > 0) chgSpan.classList.add('pos');
      else if (q.changePct < 0) chgSpan.classList.add('neg');
    } else {
      chgSpan.textContent = q.marketState === 'ecb' ? 'ECB' : '—';
    }
    metrics.appendChild(chgSpan);
  } else if (quoteManager.loading) {
    const priceSpan = document.createElement('span');
    priceSpan.className = 'metric-price';
    priceSpan.style.color = 'var(--text-muted)';
    priceSpan.textContent = '…';
    metrics.appendChild(priceSpan);
  } else {
    const fallbackBtn = document.createElement('button');
    fallbackBtn.type = 'button';
    fallbackBtn.className = 'metric-empty-btn';
    fallbackBtn.textContent = '—';
    fallbackBtn.setAttribute('aria-label', `View live quotes for ${item.fullSymbol}`);
    fallbackBtn.title = `No zero-key REST quote for ${item.fullSymbol}. Click to view Live Quotes table, or add a free Finnhub or Twelve Data key in Settings.`;
    fallbackBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      quotesTableMode = true;
      renderAll();
    });
    metrics.appendChild(fallbackBtn);
  }

  row.appendChild(metrics);

  // 5. Right-hand Row Actions
  const actions = document.createElement('div');
  actions.className = 'row-actions';

  const previewBtn = document.createElement('button');
  previewBtn.type = 'button';
  previewBtn.className = 'icon-btn icon-btn-sm row-secondary-action';
  previewBtn.title = 'Preview live chart';
  previewBtn.setAttribute('aria-label', `Preview chart for ${item.fullSymbol}`);
  previewBtn.appendChild(createSvgIcon(['M3 3v18h18', 'M7 15l4-4 3 3 5-6'], 14));
  previewBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    selectedTickerId = item.id;
    state.settings.mode = 'preview';
    save();
    renderAll();
  });
  actions.appendChild(previewBtn);

  const editBtn = document.createElement('button');
  editBtn.type = 'button';
  editBtn.className = 'icon-btn icon-btn-sm row-secondary-action';
  editBtn.title = 'Edit details & notes (E)';
  editBtn.setAttribute('aria-label', `Edit ${item.fullSymbol}`);
  editBtn.appendChild(createSvgIcon(['M12 20h9', 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z'], 13));
  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openEditTickerDialog(watchlist.id, item.id);
  });
  actions.appendChild(editBtn);

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'icon-btn icon-btn-sm icon-btn-danger row-secondary-action';
  delBtn.title = 'Remove ticker';
  delBtn.setAttribute('aria-label', `Remove ${item.fullSymbol}`);
  delBtn.appendChild(createSvgIcon(['M18 6L6 18', 'M6 6l12 12'], 13));
  delBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    deleteTickerWithUndo(watchlist.id, item.id);
  });
  actions.appendChild(delBtn);

  const openLink = document.createElement('a');
  openLink.className = 'launch-pill';
  openLink.href = tvUrl;
  if (state.settings.tabBehavior === 'reuse') {
    openLink.target = 'tv_tracker_chart';
  } else {
    openLink.target = '_blank';
    openLink.rel = 'noopener noreferrer';
  }
  openLink.title = `Open ${item.fullSymbol} on TradingView`;
  openLink.setAttribute('aria-label', `Open ${item.fullSymbol} on TradingView`);
  const lbl = document.createElement('span');
  lbl.textContent = 'Chart';
  openLink.appendChild(lbl);
  openLink.appendChild(createSvgIcon(['M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6', 'M15 3h6v6', 'M10 14L21 3'], 12));
  openLink.addEventListener('click', () => {
    selectTicker(item.id, watchlist.id);
    markTickerOpened(item.id, watchlist.id);
  });
  actions.appendChild(openLink);

  row.appendChild(actions);

  // Drag-and-drop handlers
  row.addEventListener('dragstart', (e) => {
    dragPayload = { watchlistId: watchlist.id, tickerId: item.id };
    row.classList.add('dragging');
    document.body.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.fullSymbol);
  });

  row.addEventListener('dragend', () => {
    row.classList.remove('dragging');
    document.body.classList.remove('is-dragging');
    document.querySelectorAll('.drop-before, .drop-after, .drag-over-section, .drag-over').forEach(n => {
      n.classList.remove('drop-before', 'drop-after', 'drag-over-section', 'drag-over');
    });
    dragPayload = null;
  });

  if (canReorder) {
    row.addEventListener('dragover', (e) => {
      if (!dragPayload || dragPayload.watchlistId !== watchlist.id || dragPayload.tickerId === item.id) return;
      e.preventDefault();
      const rect = row.getBoundingClientRect();
      const isBefore = e.clientY < rect.top + rect.height / 2;
      row.classList.toggle('drop-before', isBefore);
      row.classList.toggle('drop-after', !isBefore);
    });

    row.addEventListener('dragleave', () => {
      row.classList.remove('drop-before', 'drop-after');
    });

    row.addEventListener('drop', (e) => {
      const wasBefore = row.classList.contains('drop-before');
      row.classList.remove('drop-before', 'drop-after');
      if (!dragPayload || dragPayload.watchlistId !== watchlist.id || dragPayload.tickerId === item.id) return;
      e.preventDefault();
      moveTickerWithinWatchlist(watchlist, dragPayload.tickerId, item.sectionId, {
        targetTickerId: item.id,
        position: wasBefore ? 'before' : 'after',
      });
      dragPayload = null;
    });
  }

  return row;
}

function selectTicker(tickerId, watchlistId = null) {
  previewExternalItem = null;
  selectedTickerId = tickerId;
  document.querySelectorAll('.ticker-row.selected, .tv-result-row.selected').forEach(n => n.classList.remove('selected'));
  const activeRow = document.querySelector(`.ticker-row[data-ticker-id="${CSS.escape(tickerId)}"]`);
  if (activeRow) activeRow.classList.add('selected');
  if (state.settings.mode === 'preview') {
    renderPreviewPane(watchlistId);
    syncStateToUrl();
  }
}

function findItemByFullSymbol(fullSymbol, preferredWatchlistId = null) {
  const upper = String(fullSymbol || '').toUpperCase();
  if (!upper) return null;
  if (preferredWatchlistId) {
    const wl = state.watchlists.find(w => w.id === preferredWatchlistId);
    const hit = wl?.items.find(i => i.fullSymbol.toUpperCase() === upper);
    if (hit) return { watchlist: wl, item: hit };
  }
  for (const wl of state.watchlists) {
    const hit = wl.items.find(i => i.fullSymbol.toUpperCase() === upper);
    if (hit) return { watchlist: wl, item: hit };
  }
  return null;
}

function renderPreviewPane(preferredWatchlistId = null) {
  if (state.settings.mode !== 'preview') return;

  let found = findTicker(selectedTickerId, preferredWatchlistId);
  if (found) {
    previewExternalItem = null;
  } else if (previewExternalItem) {
    const activeWlId = state.activeView === 'all' ? null : getActiveWatchlist()?.id;
    const promoted = findItemByFullSymbol(previewExternalItem.fullSymbol, activeWlId);
    if (promoted) {
      found = promoted;
      selectedTickerId = promoted.item.id;
      previewExternalItem = null;
    } else {
      const ext = previewExternalItem;
      el.previewSymbol.textContent = ext.symbol;
      if (ext.exchange) {
        el.previewExchange.textContent = ext.exchange;
        el.previewExchange.title = ext.exchangeLabel || ext.exchange;
        el.previewExchange.classList.remove('hidden');
      } else {
        el.previewExchange.classList.add('hidden');
      }
      const descParts = [ext.description || ext.fullSymbol];
      if (ext.typeLabel) descParts.push(ext.typeLabel);
      if (ext.currency) descParts.push(ext.currency);
      el.previewDesc.textContent = descParts.join(' · ');

      el.previewFlagBtn.classList.add('hidden');
      el.previewEditBtn.classList.add('hidden');
      el.previewLiveQuote.classList.add('hidden');
      const { targetName } = getQuickAddTarget();
      el.previewAddBtn.classList.remove('hidden');
      el.previewAddBtn.title = `Add ${ext.fullSymbol} to “${targetName}”`;
      el.previewAddBtn.setAttribute('aria-label', `Add ${ext.fullSymbol} to ${targetName}`);

      el.previewLaunchLink.href = buildTradingViewUrl(ext.fullSymbol, state.settings);
      el.previewLaunchLink.title = `Open ${ext.fullSymbol} in TradingView`;
      el.previewLaunchLink.setAttribute('aria-label', `Open ${ext.fullSymbol} in TradingView`);
      if (state.settings.tabBehavior === 'reuse') {
        el.previewLaunchLink.target = 'tv_tracker_chart';
        el.previewLaunchLink.removeAttribute('rel');
      } else {
        el.previewLaunchLink.target = '_blank';
        el.previewLaunchLink.rel = 'noopener noreferrer';
      }

      chartPreview.render(ext.fullSymbol, {
        theme: state.settings.theme,
        interval: state.settings.defaultInterval || 'D',
      });
      return;
    }
  }

  if (!found) {
    const visible = getVisibleFlatRows();
    if (visible.length > 0) {
      found = visible[0];
      selectedTickerId = found.item.id;
      const rowEl = document.querySelector(`.ticker-row[data-ticker-id="${CSS.escape(selectedTickerId)}"]`);
      if (rowEl) rowEl.classList.add('selected');
    }
  }

  if (!found) {
    el.previewSymbol.textContent = '—';
    el.previewExchange.textContent = '';
    el.previewExchange.classList.add('hidden');
    el.previewDesc.textContent = 'Select a ticker to preview its chart';
    el.previewFlagBtn.classList.remove('hidden');
    el.previewFlagBtn.removeAttribute('data-flag');
    el.previewFlagBtn.textContent = '';
    el.previewFlagBtn.appendChild(createFlagSvg(14));
    el.previewEditBtn.classList.remove('hidden');
    el.previewAddBtn.classList.add('hidden');
    el.previewLiveQuote.classList.add('hidden');
    el.previewLaunchLink.href = normalizeChartBaseUrl(state.settings.chartBaseUrl);
    el.previewLaunchLink.title = 'Open in TradingView';
    el.previewLaunchLink.setAttribute('aria-label', 'Open in TradingView');
    chartPreview.clear();
    return;
  }

  const { watchlist, item } = found;
  el.previewFlagBtn.classList.remove('hidden');
  el.previewEditBtn.classList.remove('hidden');
  el.previewAddBtn.classList.add('hidden');
  el.previewSymbol.textContent = item.symbol;
  if (item.exchange) {
    el.previewExchange.textContent = item.exchange;
    el.previewExchange.removeAttribute('title');
    el.previewExchange.classList.remove('hidden');
  } else {
    el.previewExchange.classList.add('hidden');
  }
  el.previewDesc.textContent = item.description || `${item.fullSymbol} · ${watchlist.name}`;

  const pq = quoteManager.get(item.fullSymbol);
  if (pq && pq.price !== null && pq.price !== undefined) {
    el.previewLiveQuote.textContent = '';
    el.previewLiveQuote.appendChild(document.createTextNode(`${formatPrice(pq.price, item)} `));
    const pctStr = formatPercent(pq.changePct);
    if (pctStr) {
      const chg = document.createElement('span');
      chg.textContent = pctStr;
      if (pq.changePct > 0) chg.className = 'pos';
      else if (pq.changePct < 0) chg.className = 'neg';
      el.previewLiveQuote.appendChild(chg);
    }
    el.previewLiveQuote.classList.remove('hidden');
  } else {
    el.previewLiveQuote.classList.add('hidden');
  }

  if (item.flag) {
    el.previewFlagBtn.dataset.flag = item.flag;
  } else {
    el.previewFlagBtn.removeAttribute('data-flag');
  }
  el.previewFlagBtn.textContent = '';
  el.previewFlagBtn.appendChild(createFlagSvg(14));

  el.previewLaunchLink.href = buildTradingViewUrl(item.fullSymbol, state.settings);
  el.previewLaunchLink.title = `Open ${item.fullSymbol} in TradingView`;
  el.previewLaunchLink.setAttribute('aria-label', `Open ${item.fullSymbol} in TradingView`);
  if (state.settings.tabBehavior === 'reuse') {
    el.previewLaunchLink.target = 'tv_tracker_chart';
    el.previewLaunchLink.removeAttribute('rel');
  } else {
    el.previewLaunchLink.target = '_blank';
    el.previewLaunchLink.rel = 'noopener noreferrer';
  }

  chartPreview.render(item.fullSymbol, {
    theme: state.settings.theme,
    interval: state.settings.defaultInterval || 'D',
  });
}

// ============================================================================
// Mutations (Watchlists, Sections, Tickers)
// ============================================================================

async function createNewWatchlist() {
  const name = await openConfirmModal({
    title: 'New Watchlist',
    inputLabel: 'Watchlist Name',
    placeholder: 'e.g. Swing Setups, Semis, Crypto Watch…',
    submitLabel: 'Create Watchlist',
  });
  if (typeof name !== 'string' || !name.trim()) return;

  const wl = {
    id: createId('wl'),
    name: name.trim(),
    createdAt: new Date().toISOString(),
    sections: [{ id: createId('sec'), name: 'General', collapsed: false }],
    items: [],
  };
  state.watchlists.push(wl);
  state.activeView = wl.id;
  save();
  renderAll();
  showToast(`Created watchlist “${wl.name}”`, { tone: 'success' });
}

function duplicateWatchlist(watchlistId) {
  const src = state.watchlists.find(w => w.id === watchlistId);
  if (!src) return;
  const secIdMap = new Map();
  const sections = src.sections.map(s => {
    const newId = createId('sec');
    secIdMap.set(s.id, newId);
    return { ...s, id: newId };
  });
  const items = src.items.map(it => ({
    ...it,
    id: createId('tk'),
    sectionId: secIdMap.get(it.sectionId) || sections[0].id,
    tags: [...it.tags],
  }));
  const copy = {
    id: createId('wl'),
    name: `${src.name} (Copy)`,
    createdAt: new Date().toISOString(),
    sections,
    items,
  };
  state.watchlists.push(copy);
  state.activeView = copy.id;
  save();
  renderAll();
  showToast(`Duplicated “${src.name}”`, { tone: 'success' });
}

async function renameActiveWatchlist() {
  const wl = getActiveWatchlist();
  if (!wl) return;
  const name = await openConfirmModal({
    title: 'Rename Watchlist',
    inputLabel: 'Watchlist Name',
    inputValue: wl.name,
    submitLabel: 'Save Name',
  });
  if (typeof name === 'string' && name.trim()) {
    wl.name = name.trim();
    save();
    renderAll();
  }
}

async function deleteWatchlist(watchlistId) {
  if (state.watchlists.length <= 1) return;
  const wl = state.watchlists.find(w => w.id === watchlistId);
  if (!wl) return;
  const ok = await openConfirmModal({
    title: `Delete “${wl.name}”?`,
    message: `This removes “${wl.name}” and its ${formatCount(wl.items.length)} ${wl.items.length === 1 ? 'ticker' : 'tickers'}.`,
    submitLabel: 'Delete Watchlist',
    danger: true,
  });
  if (!ok) return;

  const idx = state.watchlists.findIndex(w => w.id === watchlistId);
  const removed = state.watchlists.splice(idx, 1)[0];
  if (state.activeView === watchlistId) {
    state.activeView = state.watchlists[0].id;
  }
  save();
  renderAll();
  showToast(`Deleted “${removed.name}”`, {
    actionLabel: 'Undo',
    onAction: () => {
      state.watchlists.splice(idx, 0, removed);
      state.activeView = removed.id;
      save();
      renderAll();
    },
  });
}

async function createNewSection() {
  const wl = getActiveWatchlist();
  if (!wl) return;
  const name = await openConfirmModal({
    title: 'New Group',
    inputLabel: 'Group Name',
    placeholder: 'e.g. Tech, AI, Forex, Breakouts…',
    submitLabel: 'Add Group',
  });
  if (typeof name !== 'string' || !name.trim()) return;

  const sec = { id: createId('sec'), name: name.trim(), collapsed: false };
  wl.sections.push(sec);
  setPreferredAddSection(wl.id, sec.id);
  save();
  renderAll();
  showToast(`Added group “${sec.name}”`, { tone: 'success' });
}

function reorderSection(watchlist, fromSectionId, toSectionId, position = 'before') {
  const fromIdx = watchlist.sections.findIndex(s => s.id === fromSectionId);
  if (fromIdx === -1) return;
  const [moved] = watchlist.sections.splice(fromIdx, 1);
  let targetIdx = watchlist.sections.findIndex(s => s.id === toSectionId);
  if (targetIdx === -1) {
    watchlist.sections.push(moved);
  } else {
    if (position === 'after') targetIdx += 1;
    watchlist.sections.splice(targetIdx, 0, moved);
  }
  save();
  renderAll();
}

function moveSectionByIndex(watchlist, fromIdx, toIdx) {
  if (fromIdx < 0 || fromIdx >= watchlist.sections.length) return;
  const clamped = Math.max(0, Math.min(watchlist.sections.length - 1, toIdx));
  if (fromIdx === clamped) return;
  const [moved] = watchlist.sections.splice(fromIdx, 1);
  watchlist.sections.splice(clamped, 0, moved);
  save();
  renderAll();
}

async function openAllSectionItems(sectionName, items) {
  if (items.length === 0) return;
  if (items.length > 5) {
    const countText = formatCount(items.length);
    const ok = await openConfirmModal({
      title: `Open ${countText} TradingView Tabs?`,
      message: `This opens ${countText} browser tabs for “${sectionName}”. Allow pop-ups if your browser blocks multiple tabs.`,
      submitLabel: `Open ${countText} Tabs`,
    });
    if (!ok) return;
  }
  for (const it of items) {
    const url = buildTradingViewUrl(it.fullSymbol, state.settings);
    window.open(url, '_blank', 'noopener,noreferrer');
    it.lastOpenedAt = new Date().toISOString();
  }
  save();
}

function openSectionMenu(watchlist, section, sectionIndex, items, anchorEl) {
  closeFlagPopover();
  if (sectionMenuTarget?.anchorEl) {
    sectionMenuTarget.anchorEl.setAttribute('aria-expanded', 'false');
  }
  sectionMenuTarget = { watchlistId: watchlist.id, sectionId: section.id, anchorEl };
  anchorEl.setAttribute('aria-expanded', 'true');
  el.sectionMenuPopover.textContent = '';

  const addMenuItem = (label, iconPaths, onClick, { danger = false } = {}) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = danger ? 'menu-item-btn danger' : 'menu-item-btn';
    btn.setAttribute('role', 'menuitem');
    btn.tabIndex = -1;
    btn.appendChild(createSvgIcon(iconPaths, 14));
    const span = document.createElement('span');
    span.textContent = label;
    btn.appendChild(span);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeSectionMenu();
      onClick();
    });
    el.sectionMenuPopover.appendChild(btn);
  };

  const addDivider = () => {
    const d = document.createElement('div');
    d.className = 'menu-divider';
    d.setAttribute('role', 'separator');
    el.sectionMenuPopover.appendChild(d);
  };

  addMenuItem('Add Ticker Here', ['M12 5v14', 'M5 12h14'], () => {
    setPreferredAddSection(watchlist.id, section.id);
    if (section.collapsed) {
      section.collapsed = false;
      save();
    }
    inlineAddSectionId = section.id;
    renderQuickAddControls();
    renderTickerList();
    const inlineInput = document.querySelector(`.section-block[data-section-id="${CSS.escape(section.id)}"] .section-inline-add input`);
    if (inlineInput) inlineInput.focus();
  });

  if (items.length > 0) {
    addMenuItem(`Open All (${formatCount(items.length)}) in TradingView`, ['M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6', 'M15 3h6v6', 'M10 14L21 3'], () => {
      openAllSectionItems(section.name, items);
    });
  }

  if (watchlist.sections.length > 1) {
    addDivider();
    if (sectionIndex > 0) {
      addMenuItem('Move Group Up', ['M18 15l-6-6-6 6'], () => moveSectionByIndex(watchlist, sectionIndex, sectionIndex - 1));
      if (sectionIndex > 1) {
        addMenuItem('Move to Top', ['M17 11l-5-5-5 5', 'M17 18l-5-5-5 5'], () => moveSectionByIndex(watchlist, sectionIndex, 0));
      }
    }
    if (sectionIndex < watchlist.sections.length - 1) {
      addMenuItem('Move Group Down', ['M6 9l6 6 6-6'], () => moveSectionByIndex(watchlist, sectionIndex, sectionIndex + 1));
      if (sectionIndex < watchlist.sections.length - 2) {
        addMenuItem('Move to Bottom', ['M7 13l5 5 5-5', 'M7 6l5 5 5-5'], () => moveSectionByIndex(watchlist, sectionIndex, watchlist.sections.length - 1));
      }
    }
  }

  addDivider();
  addMenuItem('Rename Group', ['M12 20h9', 'M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z'], async () => {
    const nextName = await openConfirmModal({
      title: 'Rename Group',
      inputLabel: 'Group Name',
      inputValue: section.name,
      submitLabel: 'Rename Group',
    });
    if (typeof nextName === 'string' && nextName.trim()) {
      section.name = nextName.trim();
      save();
      renderAll();
    }
  });

  if (watchlist.sections.length > 1) {
    addMenuItem('Delete Group', ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'], () => {
      deleteSection(watchlist, section);
    }, { danger: true });
  }

  el.sectionMenuPopover.classList.remove('hidden');
  const rect = anchorEl.getBoundingClientRect();
  const popRect = el.sectionMenuPopover.getBoundingClientRect();
  const left = Math.min(window.innerWidth - popRect.width - 10, Math.max(10, rect.right - popRect.width));
  const top = rect.bottom + popRect.height + 10 > window.innerHeight
    ? Math.max(10, rect.top - popRect.height - 6)
    : rect.bottom + 6;
  el.sectionMenuPopover.style.left = `${left}px`;
  el.sectionMenuPopover.style.top = `${top}px`;

  const firstItem = el.sectionMenuPopover.querySelector('[role="menuitem"]');
  if (firstItem) firstItem.focus();
}

function closeSectionMenu({ restoreFocus = false } = {}) {
  const anchor = sectionMenuTarget?.anchorEl || null;
  if (anchor) anchor.setAttribute('aria-expanded', 'false');
  el.sectionMenuPopover.classList.add('hidden');
  sectionMenuTarget = null;
  if (restoreFocus && anchor && anchor.isConnected) anchor.focus();
}

async function deleteSection(watchlist, section) {
  const secItems = watchlist.items.filter(i => i.sectionId === section.id);
  const fallbackSec = watchlist.sections.find(s => s.id !== section.id);
  if (!fallbackSec) return;

  const msg = secItems.length > 0
    ? `Moves its ${formatCount(secItems.length)} ${secItems.length === 1 ? 'ticker' : 'tickers'} into “${fallbackSec.name}”.`
    : `Removes empty group “${section.name}”.`;

  const ok = await openConfirmModal({
    title: `Delete Group “${section.name}”?`,
    message: msg,
    submitLabel: 'Delete Group',
    danger: true,
  });
  if (!ok) return;

  const secIdx = watchlist.sections.findIndex(s => s.id === section.id);
  const movedIds = secItems.map(i => i.id);
  for (const it of secItems) it.sectionId = fallbackSec.id;
  watchlist.sections.splice(secIdx, 1);
  save();
  renderAll();

  showToast(`Deleted group “${section.name}”`, {
    actionLabel: 'Undo',
    onAction: () => {
      watchlist.sections.splice(secIdx, 0, section);
      for (const it of watchlist.items) {
        if (movedIds.includes(it.id)) it.sectionId = section.id;
      }
      save();
      renderAll();
    },
  });
}

function addTickersToTarget(raw, targetWl, targetSectionId) {
  let entries;
  if (!raw.includes(',') && !raw.includes(';') && /\s+(?:-|\|)\s+/.test(raw)) {
    const [symPart, ...descParts] = raw.split(/\s+(?:-|\|)\s+/);
    entries = [{ rawSym: symPart, description: descParts.join(' - ').trim() }];
  } else {
    entries = raw
      .split(/[,;\n\s]+/)
      .map(tok => tok.trim())
      .filter(Boolean)
      .map(tok => ({ rawSym: tok, description: '' }));
  }

  const added = [];
  const duplicates = [];
  const invalid = [];

  for (const entry of entries) {
    const norm = normalizeSymbol(entry.rawSym);
    if (!norm) {
      invalid.push(entry.rawSym);
      continue;
    }
    const existing = targetWl.items.find(i => i.fullSymbol.toUpperCase() === norm.fullSymbol.toUpperCase());
    if (existing) {
      duplicates.push(existing);
      continue;
    }
    const item = {
      id: createId('tk'),
      fullSymbol: norm.fullSymbol,
      exchange: norm.exchange,
      symbol: norm.symbol,
      description: entry.description,
      sectionId: targetSectionId,
      flag: null,
      tags: [],
      notes: '',
      createdAt: new Date().toISOString(),
      lastOpenedAt: null,
    };
    targetWl.items.push(item);
    added.push(item);
  }

  const sec = targetWl.sections.find(s => s.id === targetSectionId);
  if (added.length > 0) {
    if (sec) sec.collapsed = false;
    setPreferredAddSection(targetWl.id, targetSectionId);
    selectedTickerId = added[added.length - 1].id;
    save();
    const label = added.length === 1 ? added[0].fullSymbol : `${formatCount(added.length)} tickers`;
    showToast(`Added ${label} to ${sec ? sec.name : targetWl.name}`, { tone: 'success' });
    return { addedCount: added.length, duplicates, invalid };
  }
  if (duplicates.length > 0) {
    selectedTickerId = duplicates[0].id;
    renderAll();
    scrollRowIntoView(selectedTickerId);
    showToast(`${duplicates[0].fullSymbol} is already in ${targetWl.name}`);
  }
  return { addedCount: 0, duplicates, invalid };
}

function setFieldError(errEl, inputEl, msg) {
  if (!errEl) return;
  if (msg) {
    errEl.textContent = msg;
    errEl.classList.remove('hidden');
    if (inputEl) {
      inputEl.setAttribute('aria-invalid', 'true');
      if (errEl.id) inputEl.setAttribute('aria-describedby', errEl.id);
      inputEl.focus();
    }
  } else {
    errEl.textContent = '';
    errEl.classList.add('hidden');
    if (inputEl) {
      inputEl.removeAttribute('aria-invalid');
      if (errEl.id && inputEl.getAttribute('aria-describedby') === errEl.id) {
        inputEl.removeAttribute('aria-describedby');
      }
    }
  }
}

function getQuickAddTarget() {
  if (state.activeView === 'all') {
    const wlId = (el.quickAddSectionSelect.value || '').replace(/^wl::/, '');
    const targetWl = state.watchlists.find(w => w.id === wlId) || state.watchlists[0];
    const preferred = quickAddSectionByWatchlist[targetWl.id];
    const targetSectionId = (preferred && targetWl.sections.some(s => s.id === preferred))
      ? preferred
      : targetWl.sections[0].id;
    return { targetWl, targetSectionId, targetName: targetWl.name };
  }

  const targetWl = getActiveWatchlist();
  let targetSectionId = el.quickAddSectionSelect.value;
  if (!targetWl.sections.some(s => s.id === targetSectionId)) {
    targetSectionId = targetWl.sections[0].id;
  }
  const sec = targetWl.sections.find(s => s.id === targetSectionId);
  return {
    targetWl,
    targetSectionId,
    targetName: sec ? sec.name : targetWl.name,
  };
}

function handleQuickAddSubmit(e) {
  e.preventDefault();
  setFieldError(el.quickAddError, el.quickAddInput, '');
  const raw = el.quickAddInput.value.trim();
  if (!raw) {
    setFieldError(el.quickAddError, el.quickAddInput, 'Enter a ticker symbol (such as NASDAQ:NVDA or AAPL) or paste a TradingView URL.');
    return;
  }

  const { targetWl, targetSectionId } = getQuickAddTarget();
  const { addedCount, invalid } = addTickersToTarget(raw, targetWl, targetSectionId);
  if (addedCount > 0) {
    el.quickAddInput.value = '';
    renderAll();
    scrollRowIntoView(selectedTickerId);
  } else if (invalid.length > 0) {
    setFieldError(
      el.quickAddError,
      el.quickAddInput,
      `Couldn’t parse “${invalid[0]}”. Enter symbols like NASDAQ:NVDA, BTCUSDT, or a TradingView URL.`
    );
  }
}

// ============================================================================
// Live TradingView Symbol Search
// ============================================================================

function syncSearchInputChrome() {
  const hasValue = Boolean(el.searchInput.value);
  if (el.searchClearBtn) el.searchClearBtn.classList.toggle('hidden', !hasValue);
  if (el.searchKbdHint) el.searchKbdHint.classList.toggle('hidden', hasValue);
}

function resetTvSearchState() {
  tvSearchState.requestSeq += 1;
  tvSearchState.query = '';
  tvSearchState.searchType = '';
  tvSearchState.loading = false;
  tvSearchState.loadingMore = false;
  tvSearchState.error = null;
  tvSearchState.items = [];
  tvSearchState.remaining = 0;
  tvSearchState.visibleLimit = 15;
  tvSearchState.nextStart = 0;
  if (el.tvSearchLiveStatus) el.tvSearchLiveStatus.textContent = '';
}

function clearSearch({ focus = false } = {}) {
  clearTimeout(tvSearchDebounceId);
  tvSearchDebounceId = null;
  tvSearchClient.abort();
  searchQuery = '';
  el.searchInput.value = '';
  resetTvSearchState();
  syncSearchInputChrome();
  renderAll();
  if (focus) el.searchInput.focus();
}

function scheduleTvSearch(rawQuery, { immediate = false, searchType = tvSearchState.searchType } = {}) {
  clearTimeout(tvSearchDebounceId);
  tvSearchDebounceId = null;
  const q = String(rawQuery || '').trim();

  if (!q) {
    tvSearchClient.abort();
    resetTvSearchState();
    renderTvSearchResults();
    renderSubbar();
    return;
  }

  tvSearchState.requestSeq += 1;
  tvSearchClient.abort();
  tvSearchState.query = q;
  tvSearchState.searchType = searchType;
  tvSearchState.loading = true;
  tvSearchState.loadingMore = false;
  tvSearchState.error = null;
  tvSearchState.items = [];
  tvSearchState.remaining = 0;
  tvSearchState.visibleLimit = 15;
  tvSearchState.nextStart = 0;

  renderTvSearchResults();
  renderSubbar();

  const run = () => {
    tvSearchDebounceId = null;
    executeTvSearch(q, searchType, 0, false);
  };

  if (immediate) {
    run();
  } else {
    tvSearchDebounceId = setTimeout(run, 220);
  }
}

async function executeTvSearch(q, searchType, start = 0, append = false) {
  const seq = ++tvSearchState.requestSeq;
  try {
    const res = await tvSearchClient.search(q, { searchType, start });
    if (seq !== tvSearchState.requestSeq || q !== searchQuery) return;

    if (append) {
      const existingKeys = new Set(tvSearchState.items.map(it => it.fullSymbol.toUpperCase()));
      const fresh = res.items.filter(it => !existingKeys.has(it.fullSymbol.toUpperCase()));
      tvSearchState.items = tvSearchState.items.concat(fresh);
      tvSearchState.visibleLimit = Math.min(tvSearchState.items.length, tvSearchState.visibleLimit + 15);
    } else {
      tvSearchState.items = res.items;
    }

    tvSearchState.remaining = res.remaining;
    tvSearchState.nextStart = res.nextStart;
    tvSearchState.loading = false;
    tvSearchState.loadingMore = false;
    tvSearchState.error = null;

    if (el.tvSearchLiveStatus) {
      const count = tvSearchState.items.length;
      if (count === 0) {
        el.tvSearchLiveStatus.textContent = `No TradingView symbols found for ${q}.`;
      } else {
        const suffix = tvSearchState.remaining > 0 ? ' or more' : '';
        el.tvSearchLiveStatus.textContent = `${formatCount(count)}${suffix} TradingView results for ${q}.`;
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
    if (seq !== tvSearchState.requestSeq || q !== searchQuery) return;

    tvSearchState.loading = false;
    tvSearchState.loadingMore = false;
    tvSearchState.error = err?.message || 'Unable to reach TradingView search right now.';

    if (el.tvSearchLiveStatus) {
      el.tvSearchLiveStatus.textContent = `TradingView search failed for ${q}.`;
    }
  }

  renderTvSearchResults();
  renderSubbar();
}

function handleShowMoreTvResults() {
  if (tvSearchState.visibleLimit < tvSearchState.items.length) {
    tvSearchState.visibleLimit += 15;
    renderTvSearchResults();
    return;
  }
  if (tvSearchState.remaining > 0 && !tvSearchState.loadingMore) {
    tvSearchState.loadingMore = true;
    renderTvSearchResults();
    executeTvSearch(tvSearchState.query, tvSearchState.searchType, tvSearchState.nextStart, true);
  }
}

function launchExternalTradingView(fullSymbol) {
  if (!fullSymbol) return;
  const url = buildTradingViewUrl(fullSymbol, state.settings);
  const useNewTab = isStandalonePwa() || state.settings.tabBehavior !== 'reuse';
  const target = useNewTab ? '_blank' : 'tv_tracker_chart';
  const features = useNewTab ? 'noopener,noreferrer' : '';
  const win = window.open(url, target, features);
  if (win && !useNewTab) {
    try { win.focus(); } catch { /* cross-origin focus optional */ }
  }
}

function openTradingViewResultPreview(result) {
  if (!result) return;
  const activeWlId = state.activeView === 'all' ? null : getActiveWatchlist()?.id;
  const existing = findItemByFullSymbol(result.fullSymbol, activeWlId);
  if (existing) {
    previewExternalItem = null;
    selectedTickerId = existing.item.id;
  } else {
    previewExternalItem = result;
    selectedTickerId = null;
  }
  quotesTableMode = false;
  state.settings.mode = 'preview';
  save();
  renderAll();
}

function addTradingViewResult(result) {
  if (!result) return;
  const { targetWl, targetSectionId } = getQuickAddTarget();
  const norm = normalizeSymbol(result.fullSymbol);
  if (!norm) return;

  const existing = targetWl.items.find(i => i.fullSymbol.toUpperCase() === norm.fullSymbol.toUpperCase());
  if (existing) {
    previewExternalItem = null;
    selectedTickerId = existing.id;
    renderAll();
    scrollRowIntoView(existing.id);
    showToast(`${existing.fullSymbol} is already in ${targetWl.name}`);
    return;
  }

  // Strictly emit only the exact 11 keys permitted by firestore.rules isValidTickerItem.
  const item = {
    id: createId('tk'),
    fullSymbol: norm.fullSymbol.slice(0, 120),
    exchange: norm.exchange.slice(0, 60),
    symbol: norm.symbol.slice(0, 100),
    description: String(result.description || '').trim().slice(0, 500),
    sectionId: targetSectionId,
    flag: null,
    tags: [],
    notes: '',
    createdAt: new Date().toISOString(),
    lastOpenedAt: null,
  };

  targetWl.items.push(item);
  const sec = targetWl.sections.find(s => s.id === targetSectionId);
  if (sec) sec.collapsed = false;
  setPreferredAddSection(targetWl.id, targetSectionId);
  previewExternalItem = null;
  selectedTickerId = item.id;
  save();
  renderAll();
  quoteManager.refreshForItems([item], { force: false });

  showToast(`Added ${item.fullSymbol} to ${sec ? sec.name : targetWl.name}`, {
    tone: 'success',
    actionLabel: 'Undo',
    onAction: () => {
      const idx = targetWl.items.findIndex(i => i.id === item.id);
      if (idx !== -1) {
        targetWl.items.splice(idx, 1);
        if (selectedTickerId === item.id) selectedTickerId = null;
        save();
        renderAll();
      }
    },
  });
}

function renderTvSearchResults() {
  if (!el.tvSearchResultsHost || !el.quotesTvSearchHost) return;

  if (!searchQuery) {
    el.tvSearchResultsHost.textContent = '';
    el.quotesTvSearchHost.textContent = '';
    el.quotesTvSearchHost.classList.add('hidden');
    return;
  }

  const host = quotesTableMode ? el.quotesTvSearchHost : el.tvSearchResultsHost;
  const otherHost = quotesTableMode ? el.tvSearchResultsHost : el.quotesTvSearchHost;
  otherHost.textContent = '';
  if (quotesTableMode) {
    el.quotesTvSearchHost.classList.remove('hidden');
  } else {
    el.quotesTvSearchHost.classList.add('hidden');
  }

  const { targetWl, targetName } = getQuickAddTarget();
  const isCollapsed = quotesTableMode && quotesTvCollapsed;

  const section = document.createElement('section');
  section.className = isCollapsed ? 'section-block tv-search-section collapsed' : 'section-block tv-search-section';
  section.id = 'tvSearchSection';
  section.setAttribute('aria-label', 'TradingView symbol search results');

  // Header
  const header = document.createElement('div');
  header.className = 'section-header tv-search-header';

  const heading = document.createElement('h2');
  heading.className = 'section-heading tv-search-heading';
  heading.appendChild(createSvgIcon(['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.35-4.35'], 13));

  const title = document.createElement('span');
  title.className = 'section-title';
  title.setAttribute('translate', 'no');
  title.textContent = 'TradingView';
  heading.appendChild(title);

  const count = document.createElement('span');
  count.className = 'section-count';
  if (tvSearchState.loading && tvSearchState.items.length === 0) {
    count.textContent = 'Searching…';
  } else if (tvSearchState.error) {
    count.textContent = 'Offline';
  } else if (tvSearchState.remaining > 0) {
    count.textContent = `${formatCount(tvSearchState.items.length)}+`;
  } else {
    count.textContent = formatCount(tvSearchState.items.length);
  }
  heading.appendChild(count);
  header.appendChild(heading);

  if (quotesTableMode) {
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'btn btn-ghost btn-sm tv-collapse-btn';
    toggleBtn.setAttribute('aria-expanded', String(!quotesTvCollapsed));
    toggleBtn.textContent = quotesTvCollapsed ? 'Show Results' : 'Hide';
    toggleBtn.addEventListener('click', () => {
      quotesTvCollapsed = !quotesTvCollapsed;
      renderTvSearchResults();
    });
    header.appendChild(toggleBtn);
  }
  section.appendChild(header);

  if (!isCollapsed) {
    // Category filter bar
    const catBar = document.createElement('div');
    catBar.className = 'tv-category-bar';
    catBar.setAttribute('role', 'group');
    catBar.setAttribute('aria-label', 'Filter TradingView results by asset class');

    for (const cat of TV_SEARCH_CATEGORIES) {
      const isActive = tvSearchState.searchType === cat.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isActive ? 'tv-cat-btn active' : 'tv-cat-btn';
      btn.setAttribute('aria-pressed', String(isActive));
      btn.textContent = cat.label;
      btn.addEventListener('click', () => {
        if (tvSearchState.searchType === cat.id) return;
        scheduleTvSearch(searchQuery, { immediate: true, searchType: cat.id });
      });
      catBar.appendChild(btn);
    }
    section.appendChild(catBar);

    // Body
    const body = document.createElement('div');
    body.className = 'tv-search-body';

    if (tvSearchState.loading && tvSearchState.items.length === 0) {
      for (let i = 0; i < 4; i++) {
        const sk = document.createElement('div');
        sk.className = 'tv-skeleton-row';
        sk.setAttribute('aria-hidden', 'true');
        body.appendChild(sk);
      }
    } else if (tvSearchState.error) {
      const errWrap = document.createElement('div');
      errWrap.className = 'tv-search-error';
      const errMsg = document.createElement('span');
      errMsg.textContent = 'Couldn’t load TradingView results right now.';
      errWrap.appendChild(errMsg);

      const errActions = document.createElement('div');
      errActions.className = 'tv-search-error-actions';

      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'btn btn-ghost btn-sm';
      retryBtn.textContent = 'Retry';
      retryBtn.addEventListener('click', () => {
        scheduleTvSearch(searchQuery, { immediate: true, searchType: tvSearchState.searchType });
      });
      errActions.appendChild(retryBtn);

      const directNorm = normalizeSymbol(searchQuery);
      if (directNorm) {
        const directLink = document.createElement('a');
        directLink.className = 'btn btn-primary btn-sm';
        directLink.href = buildTradingViewUrl(directNorm.fullSymbol, state.settings);
        if (state.settings.tabBehavior === 'reuse') {
          directLink.target = 'tv_tracker_chart';
        } else {
          directLink.target = '_blank';
          directLink.rel = 'noopener noreferrer';
        }
        directLink.textContent = `Open ${directNorm.fullSymbol} on TradingView ↗`;
        errActions.appendChild(directLink);
      }

      errWrap.appendChild(errActions);
      body.appendChild(errWrap);
    } else if (tvSearchState.items.length === 0) {
      const emptyWrap = document.createElement('div');
      emptyWrap.className = 'tv-search-empty';
      const emptyMsg = document.createElement('span');
      emptyMsg.textContent = `No TradingView symbols found for “${searchQuery}”.`;
      emptyWrap.appendChild(emptyMsg);

      if (tvSearchState.searchType) {
        const resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.className = 'btn btn-ghost btn-sm';
        resetBtn.textContent = 'Search all categories';
        resetBtn.addEventListener('click', () => {
          scheduleTvSearch(searchQuery, { immediate: true, searchType: '' });
        });
        emptyWrap.appendChild(resetBtn);
      }
      body.appendChild(emptyWrap);
    } else {
      const visibleItems = tvSearchState.items.slice(0, tvSearchState.visibleLimit);
      for (const res of visibleItems) {
        const row = document.createElement('div');
        row.className = 'tv-result-row';
        if (
          !quotesTableMode &&
          state.settings.mode === 'preview' &&
          previewExternalItem &&
          previewExternalItem.fullSymbol.toUpperCase() === res.fullSymbol.toUpperCase()
        ) {
          row.classList.add('selected');
        }

        const tvUrl = buildTradingViewUrl(res.fullSymbol, state.settings);
        const link = document.createElement('a');
        link.className = 'ticker-main-link';
        link.href = tvUrl;
        if (state.settings.tabBehavior === 'reuse') {
          link.target = 'tv_tracker_chart';
        } else {
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        }

        const ident = document.createElement('span');
        ident.className = 'ticker-identity';

        const symSpan = document.createElement('span');
        symSpan.className = 'ticker-symbol';
        symSpan.setAttribute('translate', 'no');
        symSpan.textContent = res.symbol;
        ident.appendChild(symSpan);

        if (res.exchange) {
          const exSpan = document.createElement('span');
          exSpan.className = 'exchange-pill';
          exSpan.setAttribute('translate', 'no');
          exSpan.title = res.exchangeLabel || res.exchange;
          exSpan.textContent = res.exchange;
          ident.appendChild(exSpan);
        }
        link.appendChild(ident);

        const details = document.createElement('span');
        details.className = 'ticker-details';

        if (res.description) {
          const descSpan = document.createElement('span');
          descSpan.className = 'ticker-desc';
          descSpan.textContent = res.description;
          details.appendChild(descSpan);
        }

        if (res.typeLabel || res.currency || res.contractNote) {
          const metaPills = document.createElement('span');
          metaPills.className = 'tv-meta-pills';
          if (res.typeLabel) {
            const typePill = document.createElement('span');
            typePill.className = 'tv-type-pill';
            typePill.textContent = res.typeLabel;
            metaPills.appendChild(typePill);
          }
          if (res.currency) {
            const ccyPill = document.createElement('span');
            ccyPill.className = 'tv-type-pill';
            ccyPill.setAttribute('translate', 'no');
            ccyPill.textContent = res.currency;
            metaPills.appendChild(ccyPill);
          }
          if (res.contractNote) {
            const notePill = document.createElement('span');
            notePill.className = 'tv-type-pill';
            notePill.textContent = res.contractNote;
            metaPills.appendChild(notePill);
          }
          details.appendChild(metaPills);
        }

        link.appendChild(details);

        link.addEventListener('click', (e) => {
          const isModifiedClick = e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1;
          if (!quotesTableMode && state.settings.mode === 'preview' && !isModifiedClick) {
            e.preventDefault();
            openTradingViewResultPreview(res);
          }
        });
        link.addEventListener('dblclick', (e) => {
          if (!quotesTableMode && state.settings.mode === 'preview') {
            e.preventDefault();
            launchExternalTradingView(res.fullSymbol);
          }
        });

        row.appendChild(link);

        // Actions
        const actions = document.createElement('div');
        actions.className = 'row-actions';

        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'icon-btn icon-btn-sm row-secondary-action';
        previewBtn.title = `Preview ${res.fullSymbol} chart`;
        previewBtn.setAttribute('aria-label', `Preview chart for ${res.fullSymbol}`);
        previewBtn.appendChild(createSvgIcon(['M3 3v18h18', 'M7 15l4-4 3 3 5-6'], 14));
        previewBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          openTradingViewResultPreview(res);
        });
        actions.appendChild(previewBtn);

        const existingInTarget = targetWl?.items.find(
          i => i.fullSymbol.toUpperCase() === res.fullSymbol.toUpperCase()
        );
        if (existingInTarget) {
          const inListBtn = document.createElement('button');
          inListBtn.type = 'button';
          inListBtn.className = 'tv-in-list-btn';
          inListBtn.title = `Already in “${targetWl.name}” — click to jump to row`;
          inListBtn.setAttribute('aria-label', `${res.fullSymbol} is already in ${targetWl.name}. Jump to row`);
          inListBtn.textContent = 'In list';
          inListBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (quotesTableMode) {
              quotesTableMode = false;
              renderAll();
            }
            selectTicker(existingInTarget.id, targetWl.id);
            scrollRowIntoView(existingInTarget.id);
          });
          actions.appendChild(inListBtn);
        } else {
          const addBtn = document.createElement('button');
          addBtn.type = 'button';
          addBtn.className = 'tv-add-btn';
          addBtn.title = `Add ${res.fullSymbol} to “${targetName}”`;
          addBtn.setAttribute('aria-label', `Add ${res.fullSymbol} to ${targetName}`);
          addBtn.appendChild(createSvgIcon(['M12 5v14', 'M5 12h14'], 12));
          const addLbl = document.createElement('span');
          addLbl.className = 'tv-add-label';
          addLbl.textContent = 'Add';
          addBtn.appendChild(addLbl);
          addBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            addTradingViewResult(res);
          });
          actions.appendChild(addBtn);
        }

        const openLink = document.createElement('a');
        openLink.className = 'launch-pill';
        openLink.href = tvUrl;
        if (state.settings.tabBehavior === 'reuse') {
          openLink.target = 'tv_tracker_chart';
        } else {
          openLink.target = '_blank';
          openLink.rel = 'noopener noreferrer';
        }
        openLink.title = `Open ${res.fullSymbol} on TradingView`;
        openLink.setAttribute('aria-label', `Open ${res.fullSymbol} on TradingView`);
        const openLbl = document.createElement('span');
        openLbl.textContent = 'Chart';
        openLink.appendChild(openLbl);
        openLink.appendChild(createSvgIcon(['M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6', 'M15 3h6v6', 'M10 14L21 3'], 12));
        actions.appendChild(openLink);

        row.appendChild(actions);
        body.appendChild(row);
      }
    }

    section.appendChild(body);

    const hasMore = tvSearchState.visibleLimit < tvSearchState.items.length || tvSearchState.remaining > 0;
    if (!tvSearchState.error && tvSearchState.items.length > 0 && hasMore) {
      const footer = document.createElement('div');
      footer.className = 'tv-search-footer';
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'tv-load-more-btn';
      moreBtn.disabled = tvSearchState.loadingMore;
      moreBtn.textContent = tvSearchState.loadingMore ? 'Loading more…' : 'Show more results';
      moreBtn.addEventListener('click', handleShowMoreTvResults);
      footer.appendChild(moreBtn);
      section.appendChild(footer);
    }
  }

  host.textContent = '';
  host.appendChild(section);
}

function deleteTickerWithUndo(watchlistId, tickerId) {
  const wl = state.watchlists.find(w => w.id === watchlistId);
  if (!wl) return;
  const idx = wl.items.findIndex(i => i.id === tickerId);
  if (idx === -1) return;
  const removed = wl.items.splice(idx, 1)[0];
  if (selectedTickerId === tickerId) selectedTickerId = null;
  save();
  renderAll();

  showToast(`Removed ${removed.fullSymbol}`, {
    actionLabel: 'Undo',
    onAction: () => {
      wl.items.splice(idx, 0, removed);
      selectedTickerId = removed.id;
      save();
      renderAll();
    },
  });
}

function setTickerFlag(watchlistId, tickerId, flagId) {
  const found = findTicker(tickerId, watchlistId);
  if (!found) return;
  found.item.flag = flagId || null;
  save();
  renderAll();
}

function moveTickerWithinWatchlist(watchlist, tickerId, targetSectionId, insertRef) {
  const fromIdx = watchlist.items.findIndex(i => i.id === tickerId);
  if (fromIdx === -1) return;
  const [moved] = watchlist.items.splice(fromIdx, 1);
  moved.sectionId = targetSectionId;

  if (insertRef && insertRef.targetTickerId) {
    let targetIdx = watchlist.items.findIndex(i => i.id === insertRef.targetTickerId);
    if (targetIdx === -1) {
      watchlist.items.push(moved);
    } else {
      if (insertRef.position === 'after') targetIdx += 1;
      watchlist.items.splice(targetIdx, 0, moved);
    }
  } else {
    watchlist.items.push(moved);
  }

  const sec = watchlist.sections.find(s => s.id === targetSectionId);
  if (sec) sec.collapsed = false;
  save();
  renderAll();
}

function reorderTickerByKeyboard(watchlist, item, direction) {
  const secItems = watchlist.items.filter(i => i.sectionId === item.sectionId);
  const pos = secItems.findIndex(i => i.id === item.id);
  const nextPos = pos + direction;
  if (pos === -1 || nextPos < 0 || nextPos >= secItems.length) return;
  const neighbor = secItems[nextPos];
  moveTickerWithinWatchlist(watchlist, item.id, item.sectionId, {
    targetTickerId: neighbor.id,
    position: direction < 0 ? 'before' : 'after',
  });
  scrollRowIntoView(item.id);
}

function moveTickerToWatchlist(fromWatchlistId, tickerId, toWatchlistId) {
  const srcWl = state.watchlists.find(w => w.id === fromWatchlistId);
  const dstWl = state.watchlists.find(w => w.id === toWatchlistId);
  if (!srcWl || !dstWl || srcWl.id === dstWl.id) return;

  const idx = srcWl.items.findIndex(i => i.id === tickerId);
  if (idx === -1) return;
  const item = srcWl.items[idx];

  if (dstWl.items.some(i => i.fullSymbol === item.fullSymbol)) {
    showToast(`${item.fullSymbol} already exists in “${dstWl.name}”`);
    return;
  }

  srcWl.items.splice(idx, 1);
  item.sectionId = dstWl.sections[0].id;
  dstWl.items.push(item);
  save();
  renderAll();
  showToast(`Moved ${item.fullSymbol} to “${dstWl.name}”`, { tone: 'success' });
}

// ============================================================================
// Floating Flag Color Picker Popover
// ============================================================================

function openFlagPopover(watchlistId, tickerId, anchorEl) {
  closeSectionMenu();
  const found = findTicker(tickerId, watchlistId);
  if (!found) return;

  if (flagPopoverTarget?.anchorEl) {
    flagPopoverTarget.anchorEl.setAttribute('aria-expanded', 'false');
  }
  flagPopoverTarget = { watchlistId, tickerId, anchorEl };
  anchorEl.setAttribute('aria-expanded', 'true');
  el.flagPopover.textContent = '';

  let activeBtn = null;
  for (const flag of FLAG_COLORS) {
    const isChecked = found.item.flag === flag.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'flag-choice-btn';
    btn.setAttribute('role', 'menuitemradio');
    btn.setAttribute('aria-checked', String(isChecked));
    btn.setAttribute('aria-label', `${flag.label} flag (shortcut ${flag.key})`);
    btn.tabIndex = -1;
    if (isChecked) {
      btn.classList.add('active');
      activeBtn = btn;
    }
    btn.title = `${flag.label} (${flag.key})`;
    btn.style.color = flag.hex;
    btn.appendChild(createFlagSvg(13));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      setTickerFlag(watchlistId, tickerId, found.item.flag === flag.id ? null : flag.id);
      closeFlagPopover({ restoreFocus: true });
    });
    el.flagPopover.appendChild(btn);
  }

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'flag-choice-btn';
  clearBtn.setAttribute('role', 'menuitemradio');
  clearBtn.setAttribute('aria-checked', String(!found.item.flag));
  clearBtn.setAttribute('aria-label', 'Clear flag (shortcut 0)');
  clearBtn.tabIndex = -1;
  clearBtn.title = 'Clear Flag (0)';
  clearBtn.appendChild(createSvgIcon(['M18 6L6 18', 'M6 6l12 12'], 13));
  clearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setTickerFlag(watchlistId, tickerId, null);
    closeFlagPopover({ restoreFocus: true });
  });
  el.flagPopover.appendChild(clearBtn);

  el.flagPopover.classList.remove('hidden');
  const rect = anchorEl.getBoundingClientRect();
  const popRect = el.flagPopover.getBoundingClientRect();
  const left = Math.min(window.innerWidth - popRect.width - 10, Math.max(10, rect.left));
  const top = rect.bottom + popRect.height + 10 > window.innerHeight
    ? Math.max(10, rect.top - popRect.height - 6)
    : rect.bottom + 6;
  el.flagPopover.style.left = `${left}px`;
  el.flagPopover.style.top = `${top}px`;

  (activeBtn || el.flagPopover.querySelector('[role="menuitemradio"]'))?.focus();
}

function closeFlagPopover({ restoreFocus = false } = {}) {
  const anchor = flagPopoverTarget?.anchorEl || null;
  if (anchor) anchor.setAttribute('aria-expanded', 'false');
  el.flagPopover.classList.add('hidden');
  flagPopoverTarget = null;
  if (restoreFocus && anchor && anchor.isConnected) anchor.focus();
}

// ============================================================================
// Import Modal
// ============================================================================

function openImportDialog(tab = 'extractor') {
  lastParsedImport = null;
  el.importTextArea.value = '';
  el.importTextArea.removeAttribute('aria-invalid');
  el.importFileName.textContent = '';
  el.importParsePreview.classList.add('hidden');
  el.importUpdateBaseUrlWrap.classList.add('hidden');
  el.confirmImportBtn.textContent = 'Import Tickers';
  el.importModeSelect.value = state.hasImportedFromTV ? 'new' : 'replace';
  el.importListNameInput.value = '';
  el.extractorScriptPreview.textContent = TRADINGVIEW_EXTRACTOR_SCRIPT;
  el.extractorScriptPreview.classList.add('hidden');
  el.toggleScriptPreviewBtn.textContent = 'Inspect Script';

  setImportTab(tab);
  updateImportDestinationVisibility();
  el.importDialog.showModal();
}

function setImportTab(tab, { focusTab = false } = {}) {
  activeImportTab = tab;
  document.querySelectorAll('[data-import-tab]').forEach(btn => {
    const active = btn.dataset.importTab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    btn.tabIndex = active ? 0 : -1;
    if (active && focusTab) btn.focus();
  });
  document.getElementById('importTabExtractor').classList.toggle('hidden', tab !== 'extractor');
  document.getElementById('importTabPaste').classList.toggle('hidden', tab !== 'paste');
  document.getElementById('importTabBackup').classList.toggle('hidden', tab !== 'backup');
}

function updateImportDestinationVisibility() {
  const isBackup = lastParsedImport?.ok && lastParsedImport.kind === 'backup';
  el.importOptionsRow.classList.toggle('hidden', isBackup);
  el.importNameGroup.classList.toggle('hidden', isBackup || el.importModeSelect.value !== 'new');
}

function evaluateImportInput() {
  const raw = el.importTextArea.value.trim();
  el.importTextArea.removeAttribute('aria-invalid');
  if (!raw) {
    lastParsedImport = null;
    el.importParsePreview.classList.add('hidden');
    el.importUpdateBaseUrlWrap.classList.add('hidden');
    el.confirmImportBtn.textContent = 'Import Tickers';
    updateImportDestinationVisibility();
    return;
  }

  const parsed = parseImportText(raw);
  lastParsedImport = parsed;
  el.importParsePreview.classList.remove('hidden', 'error', 'warning');

  if (!parsed.ok) {
    el.importParsePreview.classList.add('error');
    el.importParsePreview.textContent = parsed.error;
    el.importTextArea.setAttribute('aria-invalid', 'true');
    el.importUpdateBaseUrlWrap.classList.add('hidden');
    el.confirmImportBtn.textContent = 'Import Tickers';
    updateImportDestinationVisibility();
    return;
  }

  if (parsed.kind === 'backup') {
    const wlWord = parsed.watchlistCount === 1 ? 'watchlist' : 'watchlists';
    const tkWord = parsed.totalTickers === 1 ? 'ticker' : 'tickers';
    el.importParsePreview.textContent = `Ready to restore backup: ${formatCount(parsed.watchlistCount)} ${wlWord} (${formatCount(parsed.totalTickers)} ${tkWord}).`;
    el.importUpdateBaseUrlWrap.classList.add('hidden');
    el.confirmImportBtn.textContent = 'Restore Backup';
    updateImportDestinationVisibility();
    return;
  }

  const grpWord = parsed.sections.length === 1 ? 'group' : 'groups';
  const tkWord = parsed.items.length === 1 ? 'ticker' : 'tickers';
  const breakdown = parsed.sections
    .map(sec => {
      const cnt = parsed.items.filter(i => i.sectionId === sec.id).length;
      return `${sec.name} (${formatCount(cnt)})`;
    })
    .join(', ');
  const hasCollapsed = Array.isArray(parsed.collapsedSections) && parsed.collapsedSections.length > 0;
  if (hasCollapsed) {
    el.importParsePreview.classList.add('warning');
  }
  const warn = hasCollapsed
    ? ` Collapsed in TradingView: ${parsed.collapsedSections.join(', ')}. Expand all groups in TradingView and run the script again to include their tickers.`
    : '';
  el.importParsePreview.textContent = `Detected ${formatCount(parsed.items.length)} ${tkWord} across ${formatCount(parsed.sections.length)} ${grpWord}${parsed.watchlistName ? ` from “${parsed.watchlistName}”` : ''}: ${breakdown}.${warn}`;

  if (parsed.watchlistName && !el.importListNameInput.value.trim()) {
    el.importListNameInput.value = parsed.watchlistName;
  }

  if (parsed.chartBaseUrl && parsed.chartBaseUrl !== state.settings.chartBaseUrl) {
    el.detectedChartUrlLabel.textContent = parsed.chartBaseUrl;
    el.importUpdateBaseUrlWrap.classList.remove('hidden');
  } else {
    el.importUpdateBaseUrlWrap.classList.add('hidden');
  }

  el.confirmImportBtn.textContent = `Import ${formatCount(parsed.items.length)} ${parsed.items.length === 1 ? 'Ticker' : 'Tickers'}`;
  updateImportDestinationVisibility();
}

function executeImport() {
  const raw = el.importTextArea.value.trim();
  if (!raw) {
    el.importParsePreview.classList.remove('hidden', 'warning');
    el.importParsePreview.classList.add('error');
    el.importParsePreview.textContent = 'Paste extracted JSON, a TradingView .txt export, or ticker symbols before importing.';
    el.importTextArea.setAttribute('aria-invalid', 'true');
    el.importTextArea.focus();
    return;
  }
  if (!lastParsedImport) {
    evaluateImportInput();
  }
  if (!lastParsedImport || !lastParsedImport.ok) {
    el.importTextArea.setAttribute('aria-invalid', 'true');
    el.importTextArea.focus();
    return;
  }

  if (lastParsedImport.kind === 'backup') {
    state = sanitizeState(lastParsedImport.state);
    save();
    el.importDialog.close();
    renderAll();
    const cnt = state.watchlists.length;
    showToast(`Restored ${formatCount(cnt)} ${cnt === 1 ? 'watchlist' : 'watchlists'}`, { tone: 'success' });
    return;
  }

  const { sections, items, watchlistName, chartBaseUrl } = lastParsedImport;
  const mode = el.importModeSelect.value;

  if (chartBaseUrl && !el.importUpdateBaseUrlWrap.classList.contains('hidden') && el.importUpdateBaseUrlCheck.checked) {
    state.settings.chartBaseUrl = chartBaseUrl;
  }

  if (mode === 'new') {
    const dateLabel = new Intl.DateTimeFormat(navigator.languages || ['en-US']).format(new Date());
    const newName = el.importListNameInput.value.trim() || watchlistName || `Imported (${dateLabel})`;
    const wl = {
      id: createId('wl'),
      name: newName,
      createdAt: new Date().toISOString(),
      sections,
      items,
    };
    state.watchlists.push(wl);
    state.activeView = wl.id;
    showToast(`Created “${wl.name}” with ${formatCount(items.length)} ${items.length === 1 ? 'ticker' : 'tickers'}`, { tone: 'success' });
  } else if (mode === 'replace') {
    const targetWl = getActiveWatchlist() || state.watchlists[0];
    if (watchlistName && targetWl.name === 'Starter Watchlist') {
      targetWl.name = watchlistName;
    }
    targetWl.sections = sections;
    targetWl.items = items;
    state.activeView = targetWl.id;
    showToast(`Replaced “${targetWl.name}” with ${formatCount(items.length)} ${items.length === 1 ? 'ticker' : 'tickers'}`, { tone: 'success' });
  } else {
    // merge
    const targetWl = getActiveWatchlist() || state.watchlists[0];
    const secMap = new Map();
    for (const sec of sections) {
      const existing = targetWl.sections.find(s => s.name.toLowerCase() === sec.name.toLowerCase());
      if (existing) {
        secMap.set(sec.id, existing.id);
      } else {
        targetWl.sections.push(sec);
        secMap.set(sec.id, sec.id);
      }
    }
    const existingSymbols = new Set(targetWl.items.map(i => i.fullSymbol.toUpperCase()));
    let addedCount = 0;
    for (const it of items) {
      if (existingSymbols.has(it.fullSymbol.toUpperCase())) continue;
      existingSymbols.add(it.fullSymbol.toUpperCase());
      targetWl.items.push({
        ...it,
        sectionId: secMap.get(it.sectionId) || targetWl.sections[0].id,
      });
      addedCount++;
    }
    state.activeView = targetWl.id;
    showToast(`Merged ${formatCount(addedCount)} new ${addedCount === 1 ? 'ticker' : 'tickers'} into “${targetWl.name}”`, { tone: 'success' });
  }

  state.hasImportedFromTV = true;
  selectedTickerId = null;
  save();
  el.importDialog.close();
  renderAll();
}

// ============================================================================
// Edit Ticker Dialog & Settings Dialog
// ============================================================================

function openEditTickerDialog(watchlistId, tickerId) {
  const found = findTicker(tickerId, watchlistId);
  if (!found) return;
  const { watchlist, item } = found;

  setFieldError(el.editSymbolError, el.editSymbolInput, '');
  editingContext = { watchlistId: watchlist.id, tickerId: item.id, flag: item.flag };
  el.editSymbolInput.value = item.fullSymbol;
  el.editDescInput.value = item.description || '';
  el.editTagsInput.value = item.tags.join(', ');
  el.editNotesInput.value = item.notes || '';

  // Populate watchlists select
  el.editWatchlistSelect.textContent = '';
  for (const wl of state.watchlists) {
    const opt = document.createElement('option');
    opt.value = wl.id;
    opt.textContent = wl.name;
    el.editWatchlistSelect.appendChild(opt);
  }
  el.editWatchlistSelect.value = watchlist.id;

  populateEditSections(watchlist.id, item.sectionId);
  renderEditFlagPicker();
  el.editTickerDialog.showModal();
}

function populateEditSections(watchlistId, selectedSectionId = null) {
  const wl = state.watchlists.find(w => w.id === watchlistId);
  if (!wl) return;
  el.editSectionSelect.textContent = '';
  for (const sec of wl.sections) {
    const opt = document.createElement('option');
    opt.value = sec.id;
    opt.textContent = sec.name;
    el.editSectionSelect.appendChild(opt);
  }
  if (selectedSectionId && wl.sections.some(s => s.id === selectedSectionId)) {
    el.editSectionSelect.value = selectedSectionId;
  }
}

function renderEditFlagPicker() {
  el.editFlagGroup.textContent = '';

  const noneBtn = document.createElement('button');
  noneBtn.type = 'button';
  noneBtn.className = 'flag-filter-btn';
  const noneActive = !editingContext.flag;
  if (noneActive) noneBtn.classList.add('active');
  noneBtn.setAttribute('aria-pressed', String(noneActive));
  noneBtn.textContent = 'None';
  noneBtn.addEventListener('click', () => {
    editingContext.flag = null;
    renderEditFlagPicker();
  });
  el.editFlagGroup.appendChild(noneBtn);

  for (const f of FLAG_COLORS) {
    const isActive = editingContext.flag === f.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'flag-filter-btn';
    if (isActive) btn.classList.add('active');
    btn.setAttribute('aria-pressed', String(isActive));
    const sw = document.createElement('span');
    sw.className = 'flag-swatch';
    sw.setAttribute('aria-hidden', 'true');
    sw.style.background = f.hex;
    btn.appendChild(sw);
    btn.appendChild(document.createTextNode(f.label));
    btn.addEventListener('click', () => {
      editingContext.flag = f.id;
      renderEditFlagPicker();
    });
    el.editFlagGroup.appendChild(btn);
  }
}

function handleEditTickerSubmit(e) {
  e.preventDefault();
  if (!editingContext) return;
  setFieldError(el.editSymbolError, el.editSymbolInput, '');

  const norm = normalizeSymbol(el.editSymbolInput.value);
  if (!norm) {
    setFieldError(el.editSymbolError, el.editSymbolInput, 'Enter a valid symbol such as NASDAQ:AAPL or BINANCE:BTCUSDT.');
    return;
  }

  const srcWl = state.watchlists.find(w => w.id === editingContext.watchlistId);
  const dstWl = state.watchlists.find(w => w.id === el.editWatchlistSelect.value);
  if (!srcWl || !dstWl) return;

  const idx = srcWl.items.findIndex(i => i.id === editingContext.tickerId);
  if (idx === -1) return;
  const item = srcWl.items[idx];

  item.fullSymbol = norm.fullSymbol;
  item.exchange = norm.exchange;
  item.symbol = norm.symbol;
  item.description = el.editDescInput.value.trim();
  item.tags = el.editTagsInput.value.split(',').map(t => t.trim()).filter(Boolean);
  item.notes = el.editNotesInput.value;
  item.flag = editingContext.flag;
  item.sectionId = el.editSectionSelect.value || dstWl.sections[0].id;

  if (srcWl.id !== dstWl.id) {
    srcWl.items.splice(idx, 1);
    dstWl.items.push(item);
  }

  save();
  el.editTickerDialog.close();
  renderAll();
  showToast(`Updated ${item.fullSymbol}`, { tone: 'success' });
}

// ============================================================================
// PWA Install & Service Worker
// ============================================================================

function isStandalonePwa() {
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIosBrowser() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isIosSafari() {
  const ua = navigator.userAgent || '';
  return isIosBrowser() && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
}

function updateInstallUi() {
  if (!el.installAppBtn || !el.installSettingsStatus || !el.settingsInstallBtn) return;

  if (isStandalonePwa()) {
    el.installAppBtn.classList.add('hidden');
    el.installSettingsStatus.textContent = 'Installed — TickerVault is running as a standalone app on this device.';
    el.settingsInstallBtn.classList.add('hidden');
    return;
  }

  el.settingsInstallBtn.classList.remove('hidden');

  if (deferredInstallPrompt) {
    el.installAppBtn.classList.remove('hidden');
    el.installAppBtn.title = 'Install TickerVault App';
    el.installAppBtn.setAttribute('aria-label', 'Install TickerVault app');
    el.installSettingsStatus.textContent = 'Install TickerVault on your phone or computer for full-screen launch and offline watchlist access.';
    el.settingsInstallBtn.textContent = 'Install TickerVault';
    return;
  }

  if (isIosBrowser()) {
    el.installAppBtn.classList.remove('hidden');
    el.installAppBtn.title = 'Add to Home Screen';
    el.installAppBtn.setAttribute('aria-label', 'Add TickerVault to Home Screen');
    el.installSettingsStatus.textContent = 'Install TickerVault on your Home Screen in Safari for full-screen launch and quick access.';
    el.settingsInstallBtn.textContent = 'How to Install on iPhone / iPad';
    return;
  }

  el.installAppBtn.classList.add('hidden');
  el.installSettingsStatus.textContent = 'Install TickerVault from your browser menu (Install app or Add to Home Screen) for full-screen launch.';
  el.settingsInstallBtn.textContent = 'Install Instructions';
}

function makeInstallStep(parts) {
  const li = document.createElement('li');
  const span = document.createElement('span');
  parts.forEach((part) => {
    if (typeof part === 'string') {
      span.appendChild(document.createTextNode(part));
    } else if (part && part.bold) {
      const strong = document.createElement('strong');
      strong.textContent = part.bold;
      span.appendChild(strong);
    } else if (part && part.code) {
      const code = document.createElement('code');
      code.textContent = part.code;
      span.appendChild(code);
    }
  });
  li.appendChild(span);
  return li;
}

function openInstallGuideDialog() {
  if (!el.installGuideDialog || !el.installGuideBody) return;
  if (el.settingsDialog?.open) {
    el.settingsDialog.close();
  }
  el.installGuideBody.textContent = '';

  const lead = document.createElement('p');
  lead.className = 'install-guide-lead';

  const steps = document.createElement('ol');
  steps.className = 'install-steps';

  const note = document.createElement('p');
  note.className = 'install-guide-note';

  if (isIosSafari()) {
    lead.textContent = 'Add TickerVault to your iPhone or iPad Home Screen from Safari:';
    steps.append(
      makeInstallStep(['Tap the ', { bold: 'Share' }, ' button in the Safari toolbar.']),
      makeInstallStep(['Scroll down and tap ', { bold: 'Add to Home Screen' }, '.']),
      makeInstallStep(['Tap ', { bold: 'Add' }, ' in the top-right corner to launch it like a native app.'])
    );
    note.textContent = 'Your Google Sign-In and watchlists sync normally in the installed app.';
  } else if (isIosBrowser()) {
    lead.textContent = 'On iPhone and iPad, Home Screen installation works best through Safari:';
    steps.append(
      makeInstallStep(['Open ', { code: location.host || 'tickervault-yawn0.web.app' }, ' in ', { bold: 'Safari' }, '.']),
      makeInstallStep(['Tap ', { bold: 'Share' }, ' → ', { bold: 'Add to Home Screen' }, '.']),
      makeInstallStep(['Tap ', { bold: 'Add' }, ' to place TickerVault on your Home Screen.'])
    );
    note.textContent = 'Once added, TickerVault opens full screen without Safari toolbars.';
  } else {
    lead.textContent = 'Install TickerVault directly from your browser menu:';
    steps.append(
      makeInstallStep(['Open your browser menu (', { bold: '⋮' }, ' in Chrome/Android or ', { bold: '⋯' }, ' in Edge).']),
      makeInstallStep(['Choose ', { bold: 'Install app' }, ' or ', { bold: 'Add to Home screen' }, '.']),
      makeInstallStep(['Confirm ', { bold: 'Install' }, ' to add the TickerVault icon to your device.'])
    );
    note.textContent = 'Long-press the installed icon on Android for quick shortcuts to All Tickers and Live Quotes.';
  }

  el.installGuideBody.append(lead, steps, note);
  el.installGuideDialog.showModal();
}

async function triggerInstallFlow() {
  if (deferredInstallPrompt) {
    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;
    updateInstallUi();
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === 'accepted') {
        showToast('TickerVault installed on your device', { tone: 'success' });
      }
    } catch {
      openInstallGuideDialog();
    }
    return;
  }
  openInstallGuideDialog();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (location.protocol !== 'https:' && !isLocal) return;

  const register = () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
      console.warn('[TickerVault] Service worker registration failed:', err);
    });
  };

  if (document.readyState === 'complete') {
    register();
  } else {
    window.addEventListener('load', register, { once: true });
  }
}

function openSettingsDialog() {
  setFieldError(el.settingsBaseUrlError, el.settingsBaseUrl, '');
  el.settingsBaseUrl.value = state.settings.chartBaseUrl;
  el.settingsInterval.value = state.settings.defaultInterval || '';
  el.settingsTabBehavior.value = state.settings.tabBehavior || 'reuse';
  const keys = loadQuoteApiKeys();
  el.settingsFinnhubKey.value = keys.finnhubKey;
  el.settingsTwelveDataKey.value = keys.twelveDataKey;
  if (cloudSync.user) {
    el.storagePathNote.textContent = `Signed in as ${cloudSync.user.email || cloudSync.user.displayName}. Watchlists sync in real time via Firebase Cloud Firestore across your devices.`;
  } else {
    el.storagePathNote.textContent = 'TickerVault saves watchlists in this browser. Click “Sign In to Cloud Sync” in the sidebar to sync across your devices.';
  }
  updateInstallUi();
  el.settingsDialog.showModal();
}

// ============================================================================
// Keyboard Navigation
// ============================================================================

function scrollRowIntoView(tickerId) {
  const rowEl = document.querySelector(`.ticker-row[data-ticker-id="${CSS.escape(tickerId)}"]`);
  if (rowEl) rowEl.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

function handleGlobalKeydown(e) {
  // Ignore shortcuts if a modal is open
  if (document.querySelector('dialog[open]')) return;

  const tag = (e.target.tagName || '').toLowerCase();
  const inInput = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;

  if (e.key === 'Escape') {
    if (flagPopoverTarget) {
      e.preventDefault();
      closeFlagPopover({ restoreFocus: true });
      return;
    }
    if (sectionMenuTarget) {
      e.preventDefault();
      closeSectionMenu({ restoreFocus: true });
      return;
    }
    if (inInput) {
      e.target.blur();
    } else if (searchQuery || activeFlagFilter) {
      activeFlagFilter = null;
      clearSearch();
    }
    return;
  }

  if (inInput) return;

  if (e.key === '/') {
    e.preventDefault();
    el.searchInput.focus();
    el.searchInput.select();
    return;
  }

  if (e.key === 'a' || e.key === 'A') {
    e.preventDefault();
    el.quickAddInput.focus();
    return;
  }

  if (e.key === 'i' || e.key === 'I') {
    e.preventDefault();
    openImportDialog('extractor');
    return;
  }

  if (e.key === '?') {
    e.preventDefault();
    el.shortcutsDialog.showModal();
    return;
  }

  if (e.key === '[') {
    e.preventDefault();
    toggleSidebar();
    return;
  }

  if (e.key === 'r' || e.key === 'R') {
    e.preventDefault();
    triggerQuotesRefresh(true);
    return;
  }

  if (e.key === 'p' || e.key === 'P') {
    e.preventDefault();
    quotesTableMode = false;
    state.settings.mode = state.settings.mode === 'preview' ? 'direct' : 'preview';
    save();
    renderAll();
    return;
  }

  const visible = getVisibleFlatRows();
  if (visible.length === 0) return;

  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const selectedFound = findTicker(selectedTickerId);
    if (selectedFound && state.activeView !== 'all' && state.settings.sortBy === 'manual') {
      e.preventDefault();
      reorderTickerByKeyboard(selectedFound.watchlist, selectedFound.item, e.key === 'ArrowUp' ? -1 : 1);
    }
    return;
  }

  if (e.key === 'ArrowDown' || e.key === 'j') {
    e.preventDefault();
    const curIdx = visible.findIndex(r => r.item.id === selectedTickerId);
    const next = visible[curIdx === -1 ? 0 : Math.min(visible.length - 1, curIdx + 1)];
    selectTicker(next.item.id, next.watchlist.id);
    scrollRowIntoView(next.item.id);
    return;
  }

  if (e.key === 'ArrowUp' || e.key === 'k') {
    e.preventDefault();
    const curIdx = visible.findIndex(r => r.item.id === selectedTickerId);
    const prev = visible[curIdx <= 0 ? 0 : curIdx - 1];
    selectTicker(prev.item.id, prev.watchlist.id);
    scrollRowIntoView(prev.item.id);
    return;
  }

  const selectedFound = findTicker(selectedTickerId);
  if (!selectedFound) return;

  if (e.key === 'Enter') {
    e.preventDefault();
    launchTradingView(selectedFound.item, selectedFound.watchlist.id);
    return;
  }

  if (e.key === 'e' || e.key === 'E') {
    e.preventDefault();
    openEditTickerDialog(selectedFound.watchlist.id, selectedFound.item.id);
    return;
  }

  if (e.key >= '1' && e.key <= '7') {
    const flag = FLAG_COLORS[Number(e.key) - 1];
    if (flag) {
      e.preventDefault();
      setTickerFlag(selectedFound.watchlist.id, selectedFound.item.id, selectedFound.item.flag === flag.id ? null : flag.id);
    }
    return;
  }

  if (e.key === '0') {
    e.preventDefault();
    setTickerFlag(selectedFound.watchlist.id, selectedFound.item.id, null);
  }
}

function closeMobileSidebar() {
  if (el.sidebar.classList.contains('open')) {
    setMobileSidebarOpen(false);
  } else {
    el.sidebarBackdrop.classList.add('hidden');
    if (window.innerWidth <= 780) {
      el.toggleSidebarBtn.setAttribute('aria-expanded', 'false');
    }
  }
}

// ============================================================================
// Event Wiring & Initialization
// ============================================================================

function wireEvents() {
  // Dialog backdrop close & [data-close-dialog] buttons
  document.querySelectorAll('dialog.modal').forEach(dlg => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
    dlg.querySelectorAll('[data-close-dialog]').forEach(btn => {
      btn.addEventListener('click', () => dlg.close());
    });
  });

  // Confirm modal resolution with inline validation
  el.confirmForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const isInput = !el.confirmInputGroup.classList.contains('hidden');
    if (isInput && !el.confirmInput.value.trim()) {
      setFieldError(el.confirmInputError, el.confirmInput, 'Enter a name to continue.');
      return;
    }
    setFieldError(el.confirmInputError, el.confirmInput, '');
    const result = isInput ? el.confirmInput.value : true;
    const resolve = confirmResolver;
    confirmResolver = null;
    el.confirmDialog.close();
    if (resolve) resolve(result);
  });
  el.confirmInput.addEventListener('input', () => setFieldError(el.confirmInputError, el.confirmInput, ''));
  el.quickAddInput.addEventListener('input', () => setFieldError(el.quickAddError, el.quickAddInput, ''));
  el.editSymbolInput.addEventListener('input', () => setFieldError(el.editSymbolError, el.editSymbolInput, ''));
  el.settingsBaseUrl.addEventListener('input', () => setFieldError(el.settingsBaseUrlError, el.settingsBaseUrl, ''));
  el.confirmDialog.addEventListener('close', () => {
    if (confirmResolver) {
      const resolve = confirmResolver;
      confirmResolver = null;
      resolve(false);
    }
  });

  // Sidebar toggle (desktop collapse + mobile drawer)
  el.toggleSidebarBtn.addEventListener('click', toggleSidebar);
  el.closeSidebarBtn.addEventListener('click', toggleSidebar);
  el.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

  // Sidebar navigation
  el.allTickersNav.addEventListener('click', () => {
    state.activeView = 'all';
    closeMobileSidebar();
    save();
    renderAll();
  });
  el.newWatchlistBtn.addEventListener('click', createNewWatchlist);
  el.clearFlagFilterBtn.addEventListener('click', () => {
    activeFlagFilter = null;
    renderAll();
  });

  // Theme / Shortcuts / Settings / Install
  el.installAppBtn?.addEventListener('click', triggerInstallFlow);
  el.settingsInstallBtn?.addEventListener('click', () => {
    if (!deferredInstallPrompt && el.settingsDialog.open) {
      el.settingsDialog.close();
    }
    triggerInstallFlow();
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallUi();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallUi();
    showToast('TickerVault installed on your device', { tone: 'success' });
  });
  window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', updateInstallUi);
  el.themeToggleBtn.addEventListener('click', () => {
    state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light';
    save();
    renderAll();
  });
  el.shortcutsBtn.addEventListener('click', () => el.shortcutsDialog.showModal());
  el.settingsBtn.addEventListener('click', openSettingsDialog);

  // Topbar actions
  el.renameListBtn.addEventListener('click', renameActiveWatchlist);
  el.activeListTitle.addEventListener('dblclick', () => {
    if (state.activeView !== 'all') renameActiveWatchlist();
  });
  el.exportTxtBtn.addEventListener('click', () => {
    const wl = getActiveWatchlist();
    if (!wl) return;
    const txt = exportWatchlistToTradingViewTxt(wl);
    const safeName = wl.name.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase() || 'watchlist';
    downloadTextFile(`${safeName}_tradingview.txt`, txt);
    showToast(`Exported “${wl.name}” as TradingView .txt`, { tone: 'success' });
  });

  el.searchInput.addEventListener('input', () => {
    searchQuery = el.searchInput.value.trim();
    syncSearchInputChrome();
    renderSubbar();
    if (quotesTableMode) {
      renderQuotesTableView();
    } else {
      renderTickerList();
    }
    syncStateToUrl();
    scheduleTvSearch(searchQuery);
  });

  el.searchInput.addEventListener('search', () => {
    if (!el.searchInput.value.trim() && searchQuery) {
      clearSearch({ focus: document.activeElement === el.searchInput });
    }
  });

  el.searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (e.isComposing || e.keyCode === 229) return;
      if (searchQuery || el.searchInput.value) {
        e.preventDefault();
        e.stopPropagation();
        clearSearch({ focus: true });
      }
      return;
    }

    if (e.key === 'Enter') {
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      if (searchQuery && tvSearchDebounceId) {
        scheduleTvSearch(searchQuery, { immediate: true, searchType: tvSearchState.searchType });
      }
      const firstResult = document.querySelector(
        quotesTableMode
          ? '#quotesTvSearchHost .tv-result-row .ticker-main-link'
          : '#tickerListContainer .ticker-row .ticker-main-link, #tvSearchResultsHost .tv-result-row .ticker-main-link'
      );
      if (firstResult) firstResult.focus();
      return;
    }

    if (e.key === 'ArrowDown' && searchQuery) {
      const firstResult = document.querySelector(
        quotesTableMode
          ? '#quotesTvSearchHost .tv-result-row .ticker-main-link'
          : '#tickerListContainer .ticker-row .ticker-main-link, #tvSearchResultsHost .tv-result-row .ticker-main-link'
      );
      if (firstResult) {
        e.preventDefault();
        firstResult.focus();
      }
    }
  });

  el.searchClearBtn?.addEventListener('click', () => {
    clearSearch({ focus: true });
  });

  el.modeDirectBtn.addEventListener('click', () => {
    quotesTableMode = false;
    state.settings.mode = 'direct';
    save();
    renderAll();
  });
  el.modePreviewBtn.addEventListener('click', () => {
    quotesTableMode = false;
    state.settings.mode = 'preview';
    save();
    renderAll();
  });
  el.modeQuotesBtn.addEventListener('click', () => {
    quotesTableMode = true;
    renderAll();
  });
  el.backToListBtn.addEventListener('click', () => {
    quotesTableMode = false;
    renderAll();
  });
  el.refreshQuotesBtn.addEventListener('click', () => triggerQuotesRefresh(true));

  // Banner & Import triggers
  el.googleSignInBtn.addEventListener('click', () => cloudSync.signInWithGoogle());
  el.signOutBtn.addEventListener('click', () => cloudSync.signOutUser());
  el.sidebarImportBtn.addEventListener('click', () => openImportDialog('extractor'));
  el.bannerImportBtn.addEventListener('click', () => openImportDialog('extractor'));
  el.dismissBannerBtn.addEventListener('click', () => {
    state.settings.bannerDismissed = true;
    save();
    renderTopbar();
  });

  // Quick Add & Subbar
  el.quickAddForm.addEventListener('submit', handleQuickAddSubmit);
  el.quickAddSectionSelect.addEventListener('change', () => {
    const wl = getActiveWatchlist();
    if (wl && state.activeView !== 'all') {
      setPreferredAddSection(wl.id, el.quickAddSectionSelect.value);
    }
    updateQuickAddPlaceholder();
    if (searchQuery) renderTvSearchResults();
  });
  el.addSectionBtn.addEventListener('click', createNewSection);
  el.reuseTabToggle.addEventListener('change', () => {
    state.settings.tabBehavior = el.reuseTabToggle.checked ? 'reuse' : 'new';
    save();
    renderSubbar();
    renderTickerList();
    renderPreviewPane();
    if (searchQuery) renderTvSearchResults();
  });
  el.sortSelect.addEventListener('change', () => {
    state.settings.sortBy = el.sortSelect.value;
    save();
    renderTickerList();
    syncStateToUrl();
  });

  // Split Preview Pane controls
  el.closePreviewBtn.addEventListener('click', () => {
    state.settings.mode = 'direct';
    save();
    renderAll();
  });
  el.previewFlagBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const found = findTicker(selectedTickerId);
    if (found) openFlagPopover(found.watchlist.id, found.item.id, el.previewFlagBtn);
  });
  el.previewEditBtn.addEventListener('click', () => {
    const found = findTicker(selectedTickerId);
    if (found) openEditTickerDialog(found.watchlist.id, found.item.id);
  });
  el.previewAddBtn?.addEventListener('click', () => {
    if (previewExternalItem) addTradingViewResult(previewExternalItem);
  });
  el.previewLaunchLink.addEventListener('click', () => {
    const found = findTicker(selectedTickerId);
    if (found) markTickerOpened(found.item.id, found.watchlist.id);
  });

  // Adjustable Split Chart Resizer (pointer drag + double-click reset + keyboard arrows)
  wireSplitResizer();

  // Import Dialog interactions & roving-tabindex keyboard nav
  const importTabs = [...document.querySelectorAll('[data-import-tab]')];
  importTabs.forEach((btn, idx) => {
    btn.addEventListener('click', () => setImportTab(btn.dataset.importTab));
    btn.addEventListener('keydown', (e) => {
      let nextIdx = null;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % importTabs.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + importTabs.length) % importTabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = importTabs.length - 1;
      if (nextIdx !== null) {
        e.preventDefault();
        setImportTab(importTabs[nextIdx].dataset.importTab, { focusTab: true });
      }
    });
  });

  // Popover menu keyboard navigation (Arrow keys, Home, End, Escape, Tab)
  el.sectionMenuPopover.addEventListener('keydown', (e) => {
    const items = [...el.sectionMenuPopover.querySelectorAll('[role="menuitem"]')];
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(idx + 1) % items.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1].focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      closeSectionMenu({ restoreFocus: true });
    }
  });

  el.flagPopover.addEventListener('keydown', (e) => {
    const items = [...el.flagPopover.querySelectorAll('[role="menuitemradio"]')];
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      items[(idx + 1) % items.length].focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0].focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1].focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      closeFlagPopover({ restoreFocus: true });
    }
  });

  el.copyExtractorBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(TRADINGVIEW_EXTRACTOR_SCRIPT);
      showToast('Extractor script copied. Paste it into TradingView DevTools Console (F12).', { tone: 'success' });
    } catch {
      el.extractorScriptPreview.classList.remove('hidden');
      showToast('Clipboard access is blocked. Copy the script shown below.', { tone: 'error' });
    }
  });
  el.toggleScriptPreviewBtn.addEventListener('click', () => {
    const hidden = el.extractorScriptPreview.classList.toggle('hidden');
    el.toggleScriptPreviewBtn.textContent = hidden ? 'Inspect Script' : 'Hide Script';
  });
  el.pasteClipboardBtn.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      el.importTextArea.value = text;
      evaluateImportInput();
    } catch {
      showToast('Press Ctrl\u00A0+\u00A0V inside the text area to paste.', { tone: 'default' });
      el.importTextArea.focus();
    }
  });
  el.importTextArea.addEventListener('input', evaluateImportInput);
  el.importModeSelect.addEventListener('change', updateImportDestinationVisibility);
  el.confirmImportBtn.addEventListener('click', executeImport);

  const handleFileLoad = (fileInput) => {
    const file = fileInput.files?.[0];
    if (!file) return;
    el.importFileName.textContent = file.name;
    const reader = new FileReader();
    reader.onload = () => {
      el.importTextArea.value = String(reader.result || '');
      evaluateImportInput();
    };
    reader.readAsText(file);
    fileInput.value = '';
  };
  el.importFileInput.addEventListener('change', () => handleFileLoad(el.importFileInput));
  el.backupFileInput.addEventListener('change', () => handleFileLoad(el.backupFileInput));

  // Edit Ticker Dialog
  el.editWatchlistSelect.addEventListener('change', () => {
    populateEditSections(el.editWatchlistSelect.value);
  });
  el.editTickerForm.addEventListener('submit', handleEditTickerSubmit);
  el.editDeleteTickerBtn.addEventListener('click', () => {
    if (!editingContext) return;
    const { watchlistId, tickerId } = editingContext;
    el.editTickerDialog.close();
    deleteTickerWithUndo(watchlistId, tickerId);
  });

  // Settings Dialog
  el.settingsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    setFieldError(el.settingsBaseUrlError, el.settingsBaseUrl, '');
    const rawUrl = el.settingsBaseUrl.value.trim();
    try {
      const parsedUrl = new URL(rawUrl);
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') throw new Error('bad protocol');
    } catch {
      setFieldError(el.settingsBaseUrlError, el.settingsBaseUrl, 'Enter a valid https:// URL, such as https://www.tradingview.com/chart/.');
      return;
    }
    state.settings.chartBaseUrl = normalizeChartBaseUrl(rawUrl);
    state.settings.defaultInterval = el.settingsInterval.value;
    state.settings.tabBehavior = el.settingsTabBehavior.value;
    saveQuoteApiKeys({
      finnhubKey: el.settingsFinnhubKey.value,
      twelveDataKey: el.settingsTwelveDataKey.value,
    });
    save();
    el.settingsDialog.close();
    quoteManager.clearCache();
    renderAll();
    triggerQuotesRefresh(true);
    showToast('Settings saved', { tone: 'success' });
  });
  el.exportJsonBackupBtn.addEventListener('click', () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`tickervault-backup-${dateStamp}.json`, JSON.stringify(state, null, 2), 'application/json;charset=utf-8');
    showToast('Downloaded JSON backup', { tone: 'success' });
  });
  el.openImportFromSettingsBtn.addEventListener('click', () => {
    el.settingsDialog.close();
    openImportDialog('backup');
  });

  // Close floating popovers on outside click / scroll
  document.addEventListener('click', (e) => {
    if (flagPopoverTarget && !el.flagPopover.contains(e.target) && !flagPopoverTarget.anchorEl.contains(e.target)) {
      closeFlagPopover();
    }
    if (sectionMenuTarget && !el.sectionMenuPopover.contains(e.target) && !sectionMenuTarget.anchorEl.contains(e.target)) {
      closeSectionMenu();
    }
  });
  el.tickerListScroll.addEventListener('scroll', () => {
    closeFlagPopover();
    closeSectionMenu();
  }, { passive: true });
  window.addEventListener('resize', () => {
    closeFlagPopover();
    closeSectionMenu();
    applySidebarState();
    syncResizerAria();
  });
  window.addEventListener('beforeunload', (e) => {
    if (cloudSync.hasPendingWrite) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  document.addEventListener('keydown', handleGlobalKeydown);
}

function applySavedSplitDimensions() {
  try {
    const savedW = parseInt(localStorage.getItem(SPLIT_WIDTH_KEY) || '', 10);
    if (!Number.isNaN(savedW) && savedW >= 240) {
      el.contentSplit.style.setProperty('--split-list-width', `${savedW}px`);
    }
    const savedH = parseInt(localStorage.getItem(SPLIT_HEIGHT_KEY) || '', 10);
    if (!Number.isNaN(savedH) && savedH >= 160) {
      el.contentSplit.style.setProperty('--split-list-height', `${savedH}px`);
    }
  } catch {
    // Ignore storage access errors
  }
}

function syncResizerAria(knownRect = null, knownValue = null) {
  const resizer = el.splitResizer;
  if (!resizer || resizer.classList.contains('hidden')) return;
  const isStacked = window.innerWidth <= 960;
  resizer.setAttribute('aria-orientation', isStacked ? 'horizontal' : 'vertical');

  const rect = knownRect || el.contentSplit.getBoundingClientRect();
  if (isStacked) {
    const minH = 160;
    const maxH = Math.max(minH, Math.floor(rect.height - 220));
    const cur = knownValue !== null
      ? knownValue
      : Math.round(el.contentSplit.querySelector('.list-pane')?.getBoundingClientRect().height || minH);
    resizer.setAttribute('aria-valuemin', String(minH));
    resizer.setAttribute('aria-valuemax', String(maxH));
    resizer.setAttribute('aria-valuenow', String(Math.max(minH, Math.min(maxH, cur))));
  } else {
    const minW = 250;
    const maxW = Math.max(minW, Math.floor(rect.width - 320));
    const cur = knownValue !== null
      ? knownValue
      : Math.round(el.contentSplit.querySelector('.list-pane')?.getBoundingClientRect().width || 400);
    resizer.setAttribute('aria-valuemin', String(minW));
    resizer.setAttribute('aria-valuemax', String(maxW));
    resizer.setAttribute('aria-valuenow', String(Math.max(minW, Math.min(maxW, cur))));
  }
}

function wireSplitResizer() {
  const resizer = el.splitResizer;
  if (!resizer) return;

  const isVerticalStack = () => window.innerWidth <= 960;

  const setWidth = (px, rect = null) => {
    const box = rect || el.contentSplit.getBoundingClientRect();
    const minW = 250;
    const maxW = Math.max(minW, Math.floor(box.width - 320));
    const clamped = Math.round(Math.max(minW, Math.min(maxW, px)));
    el.contentSplit.style.setProperty('--split-list-width', `${clamped}px`);
    syncResizerAria(box, clamped);
    try { localStorage.setItem(SPLIT_WIDTH_KEY, String(clamped)); } catch {}
  };

  const setHeight = (px, rect = null) => {
    const box = rect || el.contentSplit.getBoundingClientRect();
    const minH = 160;
    const maxH = Math.max(minH, Math.floor(box.height - 220));
    const clamped = Math.round(Math.max(minH, Math.min(maxH, px)));
    el.contentSplit.style.setProperty('--split-list-height', `${clamped}px`);
    syncResizerAria(box, clamped);
    try { localStorage.setItem(SPLIT_HEIGHT_KEY, String(clamped)); } catch {}
  };

  let dragging = false;

  resizer.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    resizer.classList.add('active');
    document.body.classList.add('is-resizing');
    resizer.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  resizer.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const rect = el.contentSplit.getBoundingClientRect();
    if (isVerticalStack()) {
      setHeight(e.clientY - rect.top, rect);
    } else {
      setWidth(e.clientX - rect.left, rect);
    }
  });

  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    resizer.classList.remove('active');
    document.body.classList.remove('is-resizing');
    try { resizer.releasePointerCapture(e.pointerId); } catch {}
  };

  resizer.addEventListener('pointerup', endDrag);
  resizer.addEventListener('pointercancel', endDrag);

  resizer.addEventListener('dblclick', () => {
    el.contentSplit.style.removeProperty('--split-list-width');
    el.contentSplit.style.removeProperty('--split-list-height');
    try {
      localStorage.removeItem(SPLIT_WIDTH_KEY);
      localStorage.removeItem(SPLIT_HEIGHT_KEY);
    } catch {}
    requestAnimationFrame(() => syncResizerAria());
  });

  resizer.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 60 : 24;
    if (!isVerticalStack() && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const cur = el.contentSplit.querySelector('.list-pane').getBoundingClientRect().width;
      setWidth(cur + (e.key === 'ArrowRight' ? step : -step));
    } else if (isVerticalStack() && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const cur = el.contentSplit.querySelector('.list-pane').getBoundingClientRect().height;
      setHeight(cur + (e.key === 'ArrowDown' ? step : -step));
    }
  });
}

async function init() {
  try {
    sidebarCollapsed = localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    sidebarCollapsed = false;
  }
  loadSavedAddSectionMap();
  applySavedSplitDimensions();
  wireEvents();
  state = await persistence.load();
  applyInitialUrlParams();
  renderAll();
  if (searchQuery) {
    scheduleTvSearch(searchQuery, { immediate: true });
  }
  updateInstallUi();
  registerServiceWorker();
  await cloudSync.init(() => state);

  // Auto-refresh live quotes every 60 seconds while the tab is visible
  clearInterval(quoteRefreshIntervalId);
  quoteRefreshIntervalId = setInterval(() => {
    if (!document.hidden && !quotesTableMode) {
      triggerQuotesRefresh(true);
    }
  }, 60_000);
}

init();
