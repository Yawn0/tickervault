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
  formatPercent,
  formatPrice,
  formatVolume,
  loadQuoteApiKeys,
  saveQuoteApiKeys,
} from './quotes.js';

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

// DOM cache
const el = {
  appShell: document.getElementById('appShell'),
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
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  shortcutsBtn: document.getElementById('shortcutsBtn'),
  settingsBtn: document.getElementById('settingsBtn'),

  activeListTitle: document.getElementById('activeListTitle'),
  activeListMeta: document.getElementById('activeListMeta'),
  listHeaderActions: document.getElementById('listHeaderActions'),
  renameListBtn: document.getElementById('renameListBtn'),
  exportTxtBtn: document.getElementById('exportTxtBtn'),
  searchInput: document.getElementById('searchInput'),
  modeDirectBtn: document.getElementById('modeDirectBtn'),
  modePreviewBtn: document.getElementById('modePreviewBtn'),
  modeQuotesBtn: document.getElementById('modeQuotesBtn'),
  quotesTablePane: document.getElementById('quotesTablePane'),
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
  addSectionBtn: document.getElementById('addSectionBtn'),
  activeFiltersChips: document.getElementById('activeFiltersChips'),
  reuseTabToggle: document.getElementById('reuseTabToggle'),
  sortSelect: document.getElementById('sortSelect'),
  tickerListScroll: document.getElementById('tickerListScroll'),
  tickerListContainer: document.getElementById('tickerListContainer'),

  previewPane: document.getElementById('previewPane'),
  splitResizer: document.getElementById('splitResizer'),
  previewFlagBtn: document.getElementById('previewFlagBtn'),
  previewSymbol: document.getElementById('previewSymbol'),
  previewExchange: document.getElementById('previewExchange'),
  previewDesc: document.getElementById('previewDesc'),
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
  el.refreshQuotesBtn.classList.toggle('loading', Boolean(loading));
  updateQuotesStatusBadge();
  if (!document.activeElement?.closest('.section-inline-add')) {
    renderTickerList();
  }
  renderPreviewPane();
});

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
  const target = state.settings.tabBehavior === 'reuse' ? 'tv_tracker_chart' : '_blank';
  const features = state.settings.tabBehavior === 'reuse' ? '' : 'noopener,noreferrer';
  const win = window.open(url, target, features);
  if (win && state.settings.tabBehavior === 'reuse') {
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

function applySidebarState() {
  el.appShell.classList.toggle('sidebar-collapsed', sidebarCollapsed);
  el.toggleSidebarBtn.setAttribute('aria-expanded', String(!sidebarCollapsed));
}

function toggleSidebar() {
  if (window.innerWidth <= 780) {
    const opened = el.sidebar.classList.toggle('open');
    el.sidebarBackdrop.classList.toggle('hidden', !opened);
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
      ? `Add ticker(s) to "${wl.name}"... (A)`
      : 'Add ticker(s): NASDAQ:NVDA, BTCUSDT, or URL (A)';
    return;
  }
  const wl = getActiveWatchlist();
  const sec = wl?.sections.find(s => s.id === el.quickAddSectionSelect.value);
  el.quickAddInput.placeholder = sec
    ? `Add ticker(s) to "${sec.name}"... (A)`
    : 'Add ticker(s): NASDAQ:NVDA, BTCUSDT, or URL (A)';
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
    el.quotesStatusLabel.textContent = 'Loading...';
  } else if (items.length === 0) {
    el.quotesStatusLabel.textContent = 'Live data';
  } else {
    el.quotesStatusLabel.textContent = `${resolvedCount}/${items.length} live`;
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
}

function applyTheme() {
  document.documentElement.dataset.theme = state.settings.theme === 'light' ? 'light' : 'dark';
}

function renderSidebar() {
  const total = getTotalTickerCount();
  el.totalTickerBadge.textContent = `${total} ${total === 1 ? 'ticker' : 'tickers'} · Unlimited`;
  el.allTickersCount.textContent = String(total);
  el.allTickersNav.classList.toggle('active', state.activeView === 'all');

  // Watchlist nav list
  el.watchlistNav.textContent = '';
  for (const wl of state.watchlists) {
    const itemWrap = document.createElement('div');
    itemWrap.className = 'nav-item';
    itemWrap.setAttribute('role', 'listitem');
    itemWrap.tabIndex = 0;
    if (state.activeView === wl.id) itemWrap.classList.add('active');

    const left = document.createElement('span');
    left.className = 'nav-item-left';
    left.appendChild(createSvgIcon(['M4 6h16', 'M4 12h16', 'M4 18h10'], 14));
    const nameSpan = document.createElement('span');
    nameSpan.className = 'nav-item-name';
    nameSpan.textContent = wl.name;
    left.appendChild(nameSpan);

    const right = document.createElement('span');
    right.className = 'nav-item-right';

    const countSpan = document.createElement('span');
    countSpan.className = 'nav-count';
    countSpan.textContent = String(wl.items.length);
    right.appendChild(countSpan);

    const actions = document.createElement('span');
    actions.className = 'nav-item-actions';

    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'icon-btn icon-btn-xs';
    dupBtn.title = 'Duplicate watchlist';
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
      delBtn.title = 'Delete watchlist';
      delBtn.setAttribute('aria-label', `Delete ${wl.name}`);
      delBtn.appendChild(createSvgIcon(['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'], 12));
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteWatchlist(wl.id);
      });
      actions.appendChild(delBtn);
    }

    right.appendChild(actions);
    itemWrap.appendChild(left);
    itemWrap.appendChild(right);

    const activate = () => {
      state.activeView = wl.id;
      closeMobileSidebar();
      save();
      renderAll();
    };
    itemWrap.addEventListener('click', activate);
    itemWrap.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });

    // Drop target: drag a ticker onto a watchlist to move it there
    itemWrap.addEventListener('dragover', (e) => {
      if (!dragPayload || dragPayload.watchlistId === wl.id) return;
      e.preventDefault();
      itemWrap.classList.add('drag-over');
    });
    itemWrap.addEventListener('dragleave', () => itemWrap.classList.remove('drag-over'));
    itemWrap.addEventListener('drop', (e) => {
      itemWrap.classList.remove('drag-over');
      if (!dragPayload || dragPayload.watchlistId === wl.id) return;
      e.preventDefault();
      moveTickerToWatchlist(dragPayload.watchlistId, dragPayload.tickerId, wl.id);
      dragPayload = null;
    });

    el.watchlistNav.appendChild(itemWrap);
  }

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
  el.flagFilterGrid.textContent = '';
  for (const flag of FLAG_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'flag-filter-btn';
    if (activeFlagFilter === flag.id) btn.classList.add('active');
    btn.title = `Filter ${flag.label} flagged tickers`;

    const sw = document.createElement('span');
    sw.className = 'flag-swatch';
    sw.style.background = flag.hex;
    btn.appendChild(sw);

    const lbl = document.createElement('span');
    lbl.textContent = flagCounts[flag.id] > 0 ? `${flag.label} (${flagCounts[flag.id]})` : flag.label;
    btn.appendChild(lbl);

    btn.addEventListener('click', () => {
      activeFlagFilter = activeFlagFilter === flag.id ? null : flag.id;
      renderAll();
    });
    el.flagFilterGrid.appendChild(btn);
  }
}

function renderTopbar() {
  const isAll = state.activeView === 'all';
  const wl = getActiveWatchlist();

  if (isAll) {
    el.activeListTitle.textContent = 'All Tickers';
    el.activeListMeta.textContent = `${getTotalTickerCount()} across ${state.watchlists.length} lists`;
    el.listHeaderActions.classList.add('hidden');
  } else if (wl) {
    el.activeListTitle.textContent = wl.name;
    el.activeListMeta.textContent = `${wl.items.length} ${wl.items.length === 1 ? 'ticker' : 'tickers'} · ${wl.sections.length} ${wl.sections.length === 1 ? 'section' : 'sections'}`;
    el.listHeaderActions.classList.remove('hidden');
  }

  const isPreview = !quotesTableMode && state.settings.mode === 'preview';
  el.modeDirectBtn.classList.toggle('active', !quotesTableMode && !isPreview);
  el.modePreviewBtn.classList.toggle('active', isPreview);
  el.modeQuotesBtn.classList.toggle('active', quotesTableMode);
  el.contentSplit.classList.toggle('hidden', quotesTableMode);
  el.contentSplit.classList.toggle('with-preview', isPreview);
  el.splitResizer.classList.toggle('hidden', !isPreview);
  el.previewPane.classList.toggle('hidden', !isPreview);
  el.quotesTablePane.classList.toggle('hidden', !quotesTableMode);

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
    sw.style.background = fObj?.hex || '#2962ff';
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
    chip.appendChild(document.createTextNode(`Search: "${searchQuery}"`));
    const x = document.createElement('button');
    x.type = 'button';
    x.setAttribute('aria-label', 'Clear search');
    x.textContent = '×';
    x.addEventListener('click', () => {
      searchQuery = '';
      el.searchInput.value = '';
      renderAll();
    });
    chip.appendChild(x);
    el.activeFiltersChips.appendChild(chip);
  }

  if (!hasFilters) {
    const hint = document.createElement('span');
    hint.className = 'hint-text';
    const modeMsg = state.settings.mode === 'preview'
      ? 'Click to preview chart · Double-click or Enter opens TradingView'
      : 'Click any ticker to open in TradingView';
    const tabMsg = state.settings.tabBehavior === 'reuse' ? 'Reusing 1 TV tab' : 'New tab per click';
    hint.textContent = `${modeMsg} · ${tabMsg}`;
    el.activeFiltersChips.appendChild(hint);
  }
}

function renderTickerList() {
  el.tickerListContainer.textContent = '';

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
      el.tickerListContainer.appendChild(block);
    }

    if (!anyRendered) {
      renderEmptyState();
    }
    return;
  }

  const wl = getActiveWatchlist();
  if (!wl) return;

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
    el.tickerListContainer.appendChild(block);
  }

  if (isFiltering && visibleMatches === 0) {
    renderEmptyState(true);
  } else if (!isFiltering && wl.items.length === 0 && wl.sections.length === 0) {
    renderEmptyState(false);
  }
}

function renderEmptyState(isFilterEmpty = false) {
  const box = document.createElement('div');
  box.className = 'empty-state';

  const h3 = document.createElement('h3');
  h3.textContent = isFilterEmpty ? 'No matching tickers' : 'This watchlist is empty';
  box.appendChild(h3);

  const p = document.createElement('p');
  p.textContent = isFilterEmpty
    ? 'Try clearing your search or color flag filter.'
    : 'Add symbols using the quick-add box above, or import your existing watchlist straight from TradingView.';
  box.appendChild(p);

  const actions = document.createElement('div');
  actions.className = 'empty-state-actions';

  if (isFilterEmpty) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn btn-ghost btn-sm';
    clearBtn.textContent = 'Clear filters';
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
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', `section:${section.id}`);
    });

    header.addEventListener('dragend', () => {
      block.classList.remove('section-dragging');
      document.querySelectorAll('.section-drop-before, .section-drop-after').forEach(n => {
        n.classList.remove('section-drop-before', 'section-drop-after');
      });
      sectionDragPayload = null;
    });
  }

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'section-toggle';
  const chevron = createSvgIcon(['M6 9l6 6 6-6'], 14);
  chevron.classList.add('section-chevron');
  toggleBtn.appendChild(chevron);

  const title = document.createElement('span');
  title.className = 'section-title';
  title.textContent = section.name;
  toggleBtn.appendChild(title);

  const count = document.createElement('span');
  count.className = 'section-count';
  count.textContent = String(items.length);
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
  });
  header.appendChild(toggleBtn);

  // Clean compact section actions: direct "+" add + "⋯" menu (keeps group titles readable on every screen size!)
  const actions = document.createElement('div');
  actions.className = 'section-actions';

  if (!isAllView) {
    const addHereBtn = document.createElement('button');
    addHereBtn.type = 'button';
    addHereBtn.className = 'icon-btn icon-btn-xs';
    addHereBtn.title = `Add ticker to ${section.name}`;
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
    menuBtn.title = `Group options (${section.name})`;
    menuBtn.setAttribute('aria-label', `Group options for ${section.name}`);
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
    openAllBtn.title = `Open all ${items.length} tickers in TradingView tabs`;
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

  // Optional inline quick-add bar right inside this section
  if (!isAllView && inlineAddSectionId === section.id) {
    const inlineForm = document.createElement('form');
    inlineForm.className = 'section-inline-add';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.placeholder = `Add ticker(s) to ${section.name}... (Enter)`;
    inp.autocomplete = 'off';
    inp.spellcheck = false;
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
    addBtn.style.height = '30px';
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
      const val = inp.value.trim();
      if (!val) return;
      const addedCount = addTickersToTarget(val, watchlist, section.id);
      if (addedCount > 0) {
        inp.value = '';
        inlineAddSectionId = null;
        renderAll();
        scrollRowIntoView(selectedTickerId);
      }
    });

    inlineForm.append(inp, addBtn, closeBtn);
    block.appendChild(inlineForm);
  }

  // Rows
  const rowsWrap = document.createElement('div');
  rowsWrap.className = 'section-rows';

  if (items.length === 0) {
    const emptyRow = document.createElement('div');
    emptyRow.className = 'section-empty-drop';
    emptyRow.textContent = 'No tickers yet — click + above or drag tickers here.';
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
  symSpan.textContent = item.symbol;
  ident.appendChild(symSpan);

  if (item.exchange) {
    const exSpan = document.createElement('span');
    exSpan.className = 'exchange-pill';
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
    priceSpan.textContent = '...';
    metrics.appendChild(priceSpan);
  } else {
    const fallbackBtn = document.createElement('button');
    fallbackBtn.type = 'button';
    fallbackBtn.className = 'metric-empty-btn';
    fallbackBtn.textContent = '—';
    fallbackBtn.title = `No zero-key REST quote for ${item.fullSymbol}. Click to view Live Quotes table, or add a free Finnhub / Twelve Data key in Settings.`;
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
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', item.fullSymbol);
  });

  row.addEventListener('dragend', () => {
    row.classList.remove('dragging');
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
  selectedTickerId = tickerId;
  document.querySelectorAll('.ticker-row.selected').forEach(n => n.classList.remove('selected'));
  const activeRow = document.querySelector(`.ticker-row[data-ticker-id="${CSS.escape(tickerId)}"]`);
  if (activeRow) activeRow.classList.add('selected');
  if (state.settings.mode === 'preview') {
    renderPreviewPane(watchlistId);
  }
}

function renderPreviewPane(preferredWatchlistId = null) {
  if (state.settings.mode !== 'preview') return;

  let found = findTicker(selectedTickerId, preferredWatchlistId);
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
    el.previewFlagBtn.removeAttribute('data-flag');
    el.previewFlagBtn.textContent = '';
    el.previewFlagBtn.appendChild(createFlagSvg(14));
    el.previewLiveQuote.classList.add('hidden');
    el.previewLaunchLink.href = normalizeChartBaseUrl(state.settings.chartBaseUrl);
    chartPreview.clear();
    return;
  }

  const { watchlist, item } = found;
  el.previewSymbol.textContent = item.symbol;
  if (item.exchange) {
    el.previewExchange.textContent = item.exchange;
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
    inputLabel: 'Watchlist name',
    placeholder: 'e.g. Swing Setups, Semis, Crypto Watch...',
    submitLabel: 'Create',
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
  showToast(`Created watchlist "${wl.name}"`, { tone: 'success' });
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
  showToast(`Duplicated "${src.name}"`, { tone: 'success' });
}

async function renameActiveWatchlist() {
  const wl = getActiveWatchlist();
  if (!wl) return;
  const name = await openConfirmModal({
    title: 'Rename Watchlist',
    inputLabel: 'Watchlist name',
    inputValue: wl.name,
    submitLabel: 'Save',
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
    title: `Delete "${wl.name}"?`,
    message: `This will remove "${wl.name}" and its ${wl.items.length} tickers.`,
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
  showToast(`Deleted "${removed.name}"`, {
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
    title: 'New Section',
    inputLabel: 'Section name',
    placeholder: 'e.g. Tech, AI, Forex, Breakouts...',
    submitLabel: 'Add Section',
  });
  if (typeof name !== 'string' || !name.trim()) return;

  const sec = { id: createId('sec'), name: name.trim(), collapsed: false };
  wl.sections.push(sec);
  setPreferredAddSection(wl.id, sec.id);
  save();
  renderAll();
  showToast(`Added section "${sec.name}"`, { tone: 'success' });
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
    const ok = await openConfirmModal({
      title: `Open ${items.length} TradingView tabs?`,
      message: `This will open ${items.length} browser tabs for "${sectionName}". Make sure pop-ups are allowed if your browser blocks multiple tabs.`,
      submitLabel: `Open ${items.length} tabs`,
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
  sectionMenuTarget = { watchlistId: watchlist.id, sectionId: section.id, anchorEl };
  el.sectionMenuPopover.textContent = '';

  const addMenuItem = (label, iconPaths, onClick, { danger = false } = {}) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = danger ? 'menu-item-btn danger' : 'menu-item-btn';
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
    el.sectionMenuPopover.appendChild(d);
  };

  addMenuItem('Add ticker here', ['M12 5v14', 'M5 12h14'], () => {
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
    addMenuItem(`Open all (${items.length}) in TV`, ['M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6', 'M15 3h6v6', 'M10 14L21 3'], () => {
      openAllSectionItems(section.name, items);
    });
  }

  if (watchlist.sections.length > 1) {
    addDivider();
    if (sectionIndex > 0) {
      addMenuItem('Move group up', ['M18 15l-6-6-6 6'], () => moveSectionByIndex(watchlist, sectionIndex, sectionIndex - 1));
      if (sectionIndex > 1) {
        addMenuItem('Move to top', ['M17 11l-5-5-5 5', 'M17 18l-5-5-5 5'], () => moveSectionByIndex(watchlist, sectionIndex, 0));
      }
    }
    if (sectionIndex < watchlist.sections.length - 1) {
      addMenuItem('Move group down', ['M6 9l6 6 6-6'], () => moveSectionByIndex(watchlist, sectionIndex, sectionIndex + 1));
      if (sectionIndex < watchlist.sections.length - 2) {
        addMenuItem('Move to bottom', ['M7 13l5 5 5-5', 'M7 6l5 5 5-5'], () => moveSectionByIndex(watchlist, sectionIndex, watchlist.sections.length - 1));
      }
    }
  }

  addDivider();
  addMenuItem('Rename group', ['M12 20h9', 'M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z'], async () => {
    const nextName = await openConfirmModal({
      title: 'Rename Section',
      inputLabel: 'Section name',
      inputValue: section.name,
      submitLabel: 'Rename',
    });
    if (typeof nextName === 'string' && nextName.trim()) {
      section.name = nextName.trim();
      save();
      renderAll();
    }
  });

  if (watchlist.sections.length > 1) {
    addMenuItem('Delete group', ['M3 6h18', 'M8 6V4h8v2', 'M19 6l-1 14H6L5 6'], () => {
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
}

function closeSectionMenu() {
  el.sectionMenuPopover.classList.add('hidden');
  sectionMenuTarget = null;
}

async function deleteSection(watchlist, section) {
  const secItems = watchlist.items.filter(i => i.sectionId === section.id);
  const fallbackSec = watchlist.sections.find(s => s.id !== section.id);
  if (!fallbackSec) return;

  const msg = secItems.length > 0
    ? `Its ${secItems.length} ${secItems.length === 1 ? 'ticker' : 'tickers'} will be moved into "${fallbackSec.name}".`
    : `Remove empty section "${section.name}"?`;

  const ok = await openConfirmModal({
    title: `Delete section "${section.name}"?`,
    message: msg,
    submitLabel: 'Delete Section',
    danger: true,
  });
  if (!ok) return;

  const secIdx = watchlist.sections.findIndex(s => s.id === section.id);
  const movedIds = secItems.map(i => i.id);
  for (const it of secItems) it.sectionId = fallbackSec.id;
  watchlist.sections.splice(secIdx, 1);
  save();
  renderAll();

  showToast(`Deleted section "${section.name}"`, {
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
    const label = added.length === 1 ? added[0].fullSymbol : `${added.length} tickers`;
    showToast(`Added ${label} to ${sec ? sec.name : targetWl.name}`, { tone: 'success' });
    return added.length;
  }
  if (duplicates.length > 0) {
    selectedTickerId = duplicates[0].id;
    renderAll();
    scrollRowIntoView(selectedTickerId);
    showToast(`${duplicates[0].fullSymbol} is already in ${targetWl.name}`);
  } else if (invalid.length > 0) {
    showToast(`Couldn't parse "${invalid[0]}" as a ticker symbol`, { tone: 'error' });
  }
  return 0;
}

function handleQuickAddSubmit(e) {
  e.preventDefault();
  const raw = el.quickAddInput.value.trim();
  if (!raw) return;

  let targetWl = getActiveWatchlist();
  let targetSectionId = el.quickAddSectionSelect.value;

  if (state.activeView === 'all') {
    const wlId = targetSectionId.replace(/^wl::/, '');
    targetWl = state.watchlists.find(w => w.id === wlId) || state.watchlists[0];
    const preferred = quickAddSectionByWatchlist[targetWl.id];
    targetSectionId = (preferred && targetWl.sections.some(s => s.id === preferred))
      ? preferred
      : targetWl.sections[0].id;
  } else if (!targetWl.sections.some(s => s.id === targetSectionId)) {
    targetSectionId = targetWl.sections[0].id;
  }

  const addedCount = addTickersToTarget(raw, targetWl, targetSectionId);
  if (addedCount > 0) {
    el.quickAddInput.value = '';
    renderAll();
    scrollRowIntoView(selectedTickerId);
  }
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

function moveTickerToWatchlist(fromWatchlistId, tickerId, toWatchlistId) {
  const srcWl = state.watchlists.find(w => w.id === fromWatchlistId);
  const dstWl = state.watchlists.find(w => w.id === toWatchlistId);
  if (!srcWl || !dstWl || srcWl.id === dstWl.id) return;

  const idx = srcWl.items.findIndex(i => i.id === tickerId);
  if (idx === -1) return;
  const item = srcWl.items[idx];

  if (dstWl.items.some(i => i.fullSymbol === item.fullSymbol)) {
    showToast(`${item.fullSymbol} already exists in "${dstWl.name}"`);
    return;
  }

  srcWl.items.splice(idx, 1);
  item.sectionId = dstWl.sections[0].id;
  dstWl.items.push(item);
  save();
  renderAll();
  showToast(`Moved ${item.fullSymbol} to "${dstWl.name}"`, { tone: 'success' });
}

// ============================================================================
// Floating Flag Color Picker Popover
// ============================================================================

function openFlagPopover(watchlistId, tickerId, anchorEl) {
  const found = findTicker(tickerId, watchlistId);
  if (!found) return;

  flagPopoverTarget = { watchlistId, tickerId, anchorEl };
  el.flagPopover.textContent = '';

  for (const flag of FLAG_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'flag-choice-btn';
    if (found.item.flag === flag.id) btn.classList.add('active');
    btn.title = `${flag.label} (${flag.key})`;
    btn.style.color = flag.hex;
    btn.appendChild(createFlagSvg(13));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      setTickerFlag(watchlistId, tickerId, found.item.flag === flag.id ? null : flag.id);
      closeFlagPopover();
    });
    el.flagPopover.appendChild(btn);
  }

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'flag-choice-btn';
  clearBtn.title = 'Clear flag (0)';
  clearBtn.setAttribute('aria-label', 'Clear flag');
  clearBtn.appendChild(createSvgIcon(['M18 6L6 18', 'M6 6l12 12'], 13));
  clearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setTickerFlag(watchlistId, tickerId, null);
    closeFlagPopover();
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
}

function closeFlagPopover() {
  el.flagPopover.classList.add('hidden');
  flagPopoverTarget = null;
}

// ============================================================================
// Import Modal
// ============================================================================

function openImportDialog(tab = 'extractor') {
  lastParsedImport = null;
  el.importTextArea.value = '';
  el.importFileName.textContent = '';
  el.importParsePreview.classList.add('hidden');
  el.importUpdateBaseUrlWrap.classList.add('hidden');
  el.confirmImportBtn.disabled = true;
  el.importModeSelect.value = state.hasImportedFromTV ? 'new' : 'replace';
  el.importListNameInput.value = '';
  el.extractorScriptPreview.textContent = TRADINGVIEW_EXTRACTOR_SCRIPT;
  el.extractorScriptPreview.classList.add('hidden');
  el.toggleScriptPreviewBtn.textContent = 'Inspect script';

  setImportTab(tab);
  updateImportDestinationVisibility();
  el.importDialog.showModal();
}

function setImportTab(tab) {
  activeImportTab = tab;
  document.querySelectorAll('[data-import-tab]').forEach(btn => {
    const active = btn.dataset.importTab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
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
  if (!raw) {
    lastParsedImport = null;
    el.importParsePreview.classList.add('hidden');
    el.importUpdateBaseUrlWrap.classList.add('hidden');
    el.confirmImportBtn.disabled = true;
    updateImportDestinationVisibility();
    return;
  }

  const parsed = parseImportText(raw);
  lastParsedImport = parsed;
  el.importParsePreview.classList.remove('hidden', 'error', 'warning');

  if (!parsed.ok) {
    el.importParsePreview.classList.add('error');
    el.importParsePreview.textContent = parsed.error;
    el.importUpdateBaseUrlWrap.classList.add('hidden');
    el.confirmImportBtn.disabled = true;
    updateImportDestinationVisibility();
    return;
  }

  el.confirmImportBtn.disabled = false;

  if (parsed.kind === 'backup') {
    el.importParsePreview.textContent = `Ready to restore backup: ${parsed.watchlistCount} watchlists (${parsed.totalTickers} tickers).`;
    el.importUpdateBaseUrlWrap.classList.add('hidden');
    el.confirmImportBtn.textContent = 'Restore Backup';
    updateImportDestinationVisibility();
    return;
  }

  const secWord = parsed.sections.length === 1 ? 'section' : 'sections';
  const breakdown = parsed.sections
    .map(sec => {
      const cnt = parsed.items.filter(i => i.sectionId === sec.id).length;
      return `${sec.name} (${cnt})`;
    })
    .join(', ');
  const hasCollapsed = Array.isArray(parsed.collapsedSections) && parsed.collapsedSections.length > 0;
  if (hasCollapsed) {
    el.importParsePreview.classList.add('warning');
  }
  const warn = hasCollapsed
    ? ` — Collapsed in TradingView: ${parsed.collapsedSections.join(', ')}. Expand all sections in TradingView and re-run the script to include their tickers.`
    : '';
  el.importParsePreview.textContent = `Detected ${parsed.items.length} tickers across ${parsed.sections.length} ${secWord}${parsed.watchlistName ? ` from "${parsed.watchlistName}"` : ''}: ${breakdown}.${warn}`;

  if (parsed.watchlistName && !el.importListNameInput.value.trim()) {
    el.importListNameInput.value = parsed.watchlistName;
  }

  if (parsed.chartBaseUrl && parsed.chartBaseUrl !== state.settings.chartBaseUrl) {
    el.detectedChartUrlLabel.textContent = parsed.chartBaseUrl;
    el.importUpdateBaseUrlWrap.classList.remove('hidden');
  } else {
    el.importUpdateBaseUrlWrap.classList.add('hidden');
  }

  el.confirmImportBtn.textContent = `Import ${parsed.items.length} Tickers`;
  updateImportDestinationVisibility();
}

function executeImport() {
  if (!lastParsedImport || !lastParsedImport.ok) return;

  if (lastParsedImport.kind === 'backup') {
    state = sanitizeState(lastParsedImport.state);
    save();
    el.importDialog.close();
    renderAll();
    showToast(`Restored ${state.watchlists.length} watchlists`, { tone: 'success' });
    return;
  }

  const { sections, items, watchlistName, chartBaseUrl } = lastParsedImport;
  const mode = el.importModeSelect.value;

  if (chartBaseUrl && !el.importUpdateBaseUrlWrap.classList.contains('hidden') && el.importUpdateBaseUrlCheck.checked) {
    state.settings.chartBaseUrl = chartBaseUrl;
  }

  if (mode === 'new') {
    const newName = el.importListNameInput.value.trim() || watchlistName || `Imported (${new Date().toLocaleDateString()})`;
    const wl = {
      id: createId('wl'),
      name: newName,
      createdAt: new Date().toISOString(),
      sections,
      items,
    };
    state.watchlists.push(wl);
    state.activeView = wl.id;
    showToast(`Created "${wl.name}" with ${items.length} tickers`, { tone: 'success' });
  } else if (mode === 'replace') {
    const targetWl = getActiveWatchlist() || state.watchlists[0];
    if (watchlistName && targetWl.name === 'Starter Watchlist') {
      targetWl.name = watchlistName;
    }
    targetWl.sections = sections;
    targetWl.items = items;
    state.activeView = targetWl.id;
    showToast(`Replaced "${targetWl.name}" with ${items.length} tickers`, { tone: 'success' });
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
    showToast(`Merged ${addedCount} new tickers into "${targetWl.name}"`, { tone: 'success' });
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
  if (!editingContext.flag) noneBtn.classList.add('active');
  noneBtn.textContent = 'None';
  noneBtn.addEventListener('click', () => {
    editingContext.flag = null;
    renderEditFlagPicker();
  });
  el.editFlagGroup.appendChild(noneBtn);

  for (const f of FLAG_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'flag-filter-btn';
    if (editingContext.flag === f.id) btn.classList.add('active');
    const sw = document.createElement('span');
    sw.className = 'flag-swatch';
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

  const norm = normalizeSymbol(el.editSymbolInput.value);
  if (!norm) {
    showToast('Please enter a valid symbol (e.g. NASDAQ:AAPL)', { tone: 'error' });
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

function openSettingsDialog() {
  el.settingsBaseUrl.value = state.settings.chartBaseUrl;
  el.settingsInterval.value = state.settings.defaultInterval || '';
  el.settingsTabBehavior.value = state.settings.tabBehavior || 'reuse';
  const keys = loadQuoteApiKeys();
  el.settingsFinnhubKey.value = keys.finnhubKey;
  el.settingsTwelveDataKey.value = keys.twelveDataKey;
  if (cloudSync.user) {
    el.storagePathNote.textContent = `Signed in as ${cloudSync.user.email || cloudSync.user.displayName} — watchlists sync in real time via Firebase Cloud Firestore across all your devices.`;
  } else {
    el.storagePathNote.textContent = 'Watchlists are saved in this browser. Click "Sign in to Cloud Sync" in the sidebar to sync across all your devices.';
  }
  el.settingsDialog.showModal();
}

// ============================================================================
// Keyboard Navigation
// ============================================================================

function scrollRowIntoView(tickerId) {
  const rowEl = document.querySelector(`.ticker-row[data-ticker-id="${CSS.escape(tickerId)}"]`);
  if (rowEl) rowEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function handleGlobalKeydown(e) {
  // Ignore shortcuts if a modal is open
  if (document.querySelector('dialog[open]')) return;

  const tag = (e.target.tagName || '').toLowerCase();
  const inInput = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;

  if (e.key === 'Escape') {
    closeFlagPopover();
    closeSectionMenu();
    if (inInput) {
      e.target.blur();
    } else if (searchQuery || activeFlagFilter) {
      searchQuery = '';
      el.searchInput.value = '';
      activeFlagFilter = null;
      renderAll();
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
  el.sidebar.classList.remove('open');
  el.sidebarBackdrop.classList.add('hidden');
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

  // Confirm modal resolution
  el.confirmForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const isInput = !el.confirmInputGroup.classList.contains('hidden');
    const result = isInput ? el.confirmInput.value : true;
    const resolve = confirmResolver;
    confirmResolver = null;
    el.confirmDialog.close();
    if (resolve) resolve(result);
  });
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

  // Theme / Shortcuts / Settings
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
    showToast(`Exported "${wl.name}" as TradingView .txt`, { tone: 'success' });
  });

  el.searchInput.addEventListener('input', () => {
    searchQuery = el.searchInput.value.trim();
    renderSubbar();
    if (quotesTableMode) {
      renderQuotesTableView();
    } else {
      renderTickerList();
    }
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
  });
  el.addSectionBtn.addEventListener('click', createNewSection);
  el.reuseTabToggle.addEventListener('change', () => {
    state.settings.tabBehavior = el.reuseTabToggle.checked ? 'reuse' : 'new';
    save();
    renderSubbar();
    renderTickerList();
    renderPreviewPane();
  });
  el.sortSelect.addEventListener('change', () => {
    state.settings.sortBy = el.sortSelect.value;
    save();
    renderTickerList();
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
  el.previewLaunchLink.addEventListener('click', () => {
    const found = findTicker(selectedTickerId);
    if (found) markTickerOpened(found.item.id, found.watchlist.id);
  });

  // Adjustable Split Chart Resizer (pointer drag + double-click reset + keyboard arrows)
  wireSplitResizer();

  // Import Dialog interactions
  document.querySelectorAll('[data-import-tab]').forEach(btn => {
    btn.addEventListener('click', () => setImportTab(btn.dataset.importTab));
  });
  el.copyExtractorBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(TRADINGVIEW_EXTRACTOR_SCRIPT);
      showToast('Extractor script copied! Paste it into TradingView DevTools Console (F12).', { tone: 'success' });
    } catch {
      el.extractorScriptPreview.classList.remove('hidden');
      showToast('Clipboard blocked — copy the script shown below.', { tone: 'error' });
    }
  });
  el.toggleScriptPreviewBtn.addEventListener('click', () => {
    const hidden = el.extractorScriptPreview.classList.toggle('hidden');
    el.toggleScriptPreviewBtn.textContent = hidden ? 'Inspect script' : 'Hide script';
  });
  el.pasteClipboardBtn.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      el.importTextArea.value = text;
      evaluateImportInput();
    } catch {
      showToast('Press Ctrl+V inside the text area to paste.', { tone: 'default' });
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
    state.settings.chartBaseUrl = normalizeChartBaseUrl(el.settingsBaseUrl.value);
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

function wireSplitResizer() {
  const resizer = el.splitResizer;
  if (!resizer) return;

  const isVerticalStack = () => window.innerWidth <= 960;

  const setWidth = (px) => {
    const rect = el.contentSplit.getBoundingClientRect();
    const minW = 250;
    const maxW = Math.max(minW, Math.floor(rect.width - 320));
    const clamped = Math.round(Math.max(minW, Math.min(maxW, px)));
    el.contentSplit.style.setProperty('--split-list-width', `${clamped}px`);
    try { localStorage.setItem(SPLIT_WIDTH_KEY, String(clamped)); } catch {}
  };

  const setHeight = (px) => {
    const rect = el.contentSplit.getBoundingClientRect();
    const minH = 160;
    const maxH = Math.max(minH, Math.floor(rect.height - 220));
    const clamped = Math.round(Math.max(minH, Math.min(maxH, px)));
    el.contentSplit.style.setProperty('--split-list-height', `${clamped}px`);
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
      setHeight(e.clientY - rect.top);
    } else {
      setWidth(e.clientX - rect.left);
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
  renderAll();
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
