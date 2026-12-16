/**
 * State management, TradingView URL builder, localStorage fallback + /api/state JSON persistence.
 */

export const STORAGE_KEY = 'tickervault_state_v1';

export const FLAG_COLORS = [
  { id: 'red', label: 'Red', hex: '#f23645', key: '1' },
  { id: 'blue', label: 'Blue', hex: '#2962ff', key: '2' },
  { id: 'green', label: 'Green', hex: '#089981', key: '3' },
  { id: 'orange', label: 'Orange', hex: '#ff9800', key: '4' },
  { id: 'purple', label: 'Purple', hex: '#ab47bc', key: '5' },
  { id: 'cyan', label: 'Cyan', hex: '#00bcd4', key: '6' },
  { id: 'pink', label: 'Pink', hex: '#f06292', key: '7' },
];

export const DEFAULT_SETTINGS = {
  chartBaseUrl: 'https://www.tradingview.com/chart/',
  defaultInterval: '',
  tabBehavior: 'reuse', // 'reuse' | 'new'
  mode: 'direct',       // 'direct' | 'preview'
  theme: 'dark',        // 'dark' | 'light'
  sortBy: 'manual',     // 'manual' | 'symbol' | 'exchange' | 'flag' | 'recent'
  bannerDismissed: false,
};

export function createId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 10)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeSymbol(rawInput) {
  let raw = String(rawInput || '').trim();
  if (!raw) return null;

  // Support pasting a TradingView chart URL: https://www.tradingview.com/chart/.../?symbol=NASDAQ%3AAAPL
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      const symParam = url.searchParams.get('symbol');
      if (symParam) {
        raw = symParam.trim();
      } else {
        // Support https://www.tradingview.com/symbols/NASDAQ-AAPL/
        const m = url.pathname.match(/\/symbols\/([^/]+)/i);
        if (m) {
          raw = decodeURIComponent(m[1]).replace('-', ':');
        }
      }
    } catch {
      return null;
    }
  }

  // Strip surrounding quotes, UTF-8 BOM, or trailing punctuation
  raw = raw.replace(/^\uFEFF/, '').replace(/^["'`\s]+|["'`\s;]+$/g, '');
  if (!raw || raw.startsWith('#')) return null;

  const upper = raw.toUpperCase();
  if (!/^[A-Z0-9._!:/\-+=^$()*&%]+$/.test(upper)) return null;

  if (upper.includes(':')) {
    const idx = upper.indexOf(':');
    const exchange = upper.slice(0, idx).trim();
    const symbol = upper.slice(idx + 1).trim();
    if (!symbol) return null;
    return {
      fullSymbol: exchange ? `${exchange}:${symbol}` : symbol,
      exchange,
      symbol,
    };
  }

  return {
    fullSymbol: upper,
    exchange: '',
    symbol: upper,
  };
}

export function normalizeChartBaseUrl(urlStr) {
  const fallback = DEFAULT_SETTINGS.chartBaseUrl;
  const raw = String(urlStr || '').trim();
  if (!raw) return fallback;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return fallback;
    // Strip query/hash so we cleanly append ?symbol=...
    let path = u.pathname || '/chart/';
    if (!path.endsWith('/')) path += '/';
    return `${u.origin}${path}`;
  } catch {
    return fallback;
  }
}

export function buildTradingViewUrl(fullSymbol, settings = DEFAULT_SETTINGS) {
  const base = normalizeChartBaseUrl(settings.chartBaseUrl);
  const url = new URL(base);
  url.searchParams.set('symbol', fullSymbol);
  if (settings.defaultInterval) {
    url.searchParams.set('interval', settings.defaultInterval);
  }
  return url.toString();
}

export function createStarterState() {
  const listId = createId('wl');
  const secStocks = createId('sec');
  const secIndices = createId('sec');
  const secCrypto = createId('sec');

  const mkItem = (fullSymbol, description, sectionId, flag = null, tags = [], notes = '') => {
    const norm = normalizeSymbol(fullSymbol);
    return {
      id: createId('tk'),
      fullSymbol: norm.fullSymbol,
      exchange: norm.exchange,
      symbol: norm.symbol,
      description,
      sectionId,
      flag,
      tags,
      notes,
      createdAt: new Date().toISOString(),
      lastOpenedAt: null,
    };
  };

  return {
    version: 1,
    activeView: listId, // watchlistId or 'all'
    hasImportedFromTV: false,
    settings: { ...DEFAULT_SETTINGS },
    watchlists: [
      {
        id: listId,
        name: 'Starter Watchlist',
        createdAt: new Date().toISOString(),
        sections: [
          { id: secIndices, name: 'Indices', collapsed: false },
          { id: secStocks, name: 'Stocks', collapsed: false },
          { id: secCrypto, name: 'Crypto', collapsed: false },
        ],
        items: [
          mkItem('SP:SPX', 'S&P 500 Index', secIndices, 'blue', ['index']),
          mkItem('NASDAQ:NDX', 'Nasdaq 100 Index', secIndices, null, ['index']),
          mkItem('NASDAQ:AAPL', 'Apple Inc', secStocks, 'green', ['tech']),
          mkItem('NASDAQ:NVDA', 'NVIDIA Corporation', secStocks, 'orange', ['ai', 'semis']),
          mkItem('NASDAQ:MSFT', 'Microsoft Corporation', secStocks, null, ['tech']),
          mkItem('BINANCE:BTCUSDT', 'Bitcoin / TetherUS', secCrypto, 'red', ['crypto']),
          mkItem('BINANCE:ETHUSDT', 'Ethereum / TetherUS', secCrypto, null, ['crypto']),
        ],
      },
    ],
  };
}

export function sanitizeState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.watchlists)) {
    return createStarterState();
  }

  const settings = {
    ...DEFAULT_SETTINGS,
    ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
  };
  settings.chartBaseUrl = normalizeChartBaseUrl(settings.chartBaseUrl);

  const watchlists = raw.watchlists
    .filter(w => w && typeof w === 'object')
    .map(w => {
      const id = String(w.id || createId('wl'));
      const name = String(w.name || 'Untitled Watchlist').trim() || 'Untitled Watchlist';
      let sections = Array.isArray(w.sections)
        ? w.sections
            .filter(s => s && typeof s === 'object')
            .map(s => ({
              id: String(s.id || createId('sec')),
              name: String(s.name || 'General').trim() || 'General',
              collapsed: Boolean(s.collapsed),
            }))
        : [];
      if (sections.length === 0) {
        sections = [{ id: createId('sec'), name: 'General', collapsed: false }];
      }
      const sectionIds = new Set(sections.map(s => s.id));
      const fallbackSectionId = sections[0].id;

      const items = Array.isArray(w.items)
        ? w.items
            .map(it => {
              if (!it || typeof it !== 'object') return null;
              const norm = normalizeSymbol(it.fullSymbol || it.symbol);
              if (!norm) return null;
              const validFlag = FLAG_COLORS.some(f => f.id === it.flag) ? it.flag : null;
              return {
                id: String(it.id || createId('tk')),
                fullSymbol: norm.fullSymbol,
                exchange: norm.exchange,
                symbol: norm.symbol,
                description: String(it.description || '').trim(),
                sectionId: sectionIds.has(it.sectionId) ? it.sectionId : fallbackSectionId,
                flag: validFlag,
                tags: Array.isArray(it.tags)
                  ? it.tags.map(t => String(t).trim()).filter(Boolean)
                  : [],
                notes: String(it.notes || ''),
                createdAt: it.createdAt || new Date().toISOString(),
                lastOpenedAt: it.lastOpenedAt || null,
              };
            })
            .filter(Boolean)
        : [];

      return {
        id,
        name,
        createdAt: w.createdAt || new Date().toISOString(),
        sections,
        items,
      };
    });

  if (watchlists.length === 0) {
    return createStarterState();
  }

  let activeView = raw.activeView || watchlists[0].id;
  if (activeView !== 'all' && !watchlists.some(w => w.id === activeView)) {
    activeView = watchlists[0].id;
  }

  return {
    version: 1,
    activeView,
    hasImportedFromTV: Boolean(raw.hasImportedFromTV),
    settings,
    watchlists,
  };
}

export function exportWatchlistToTradingViewTxt(watchlist) {
  const parts = [];
  for (const sec of watchlist.sections) {
    const secItems = watchlist.items.filter(it => it.sectionId === sec.id);
    if (secItems.length === 0 && watchlist.sections.length === 1) continue;
    parts.push(`###${sec.name}`);
    for (const item of secItems) {
      parts.push(item.fullSymbol);
    }
  }
  return parts.join(',');
}

/**
 * Persistence coordinator:
 * - Tries /api/state (backed by data/watchlists.json on disk via server.py).
 * - Mirrors to localStorage so state is always instant and resilient even offline/file://.
 */
export class StatePersistence {
  constructor(onStatusChange) {
    this.onStatusChange = onStatusChange;
    this.serverAvailable = false;
    this.storagePath = null;
    this._saveTimer = null;
  }

  async load() {
    // 1. Check local Python server only on localhost/127.0.0.1
    const isLocalHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (isLocalHost && (location.protocol === 'http:' || location.protocol === 'https:')) {
      try {
        const healthRes = await fetch('/api/health', { cache: 'no-store' });
        if (healthRes.ok) {
          const health = await healthRes.json();
          if (health && health.ok) {
            this.serverAvailable = true;
            this.storagePath = health.storage || 'data/watchlists.json';
          }
        }
      } catch {
        this.serverAvailable = false;
      }
    }

    if (this.serverAvailable) {
      try {
        const res = await fetch('/api/state', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data.exists && data.state) {
            const clean = sanitizeState(data.state);
            this._writeLocal(clean);
            this._emit('saved', 'Saved to disk');
            return clean;
          }
        }
      } catch {
        // Fall through to localStorage
      }
    }

    // 2. Fallback to localStorage or starter state
    const localRaw = this._readLocal();
    const state = localRaw ? sanitizeState(localRaw) : createStarterState();

    // Seed disk file if server is up and file didn't exist yet
    if (this.serverAvailable) {
      this.saveNow(state);
    } else {
      this._writeLocal(state);
      this._emit('saved', 'Saved in browser');
    }
    return state;
  }

  scheduleSave(state) {
    this._writeLocal(state);
    if (!this.serverAvailable) {
      this._emit('saved', 'Saved in browser');
      return;
    }
    this._emit('saving', 'Saving...');
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.saveNow(state), 260);
  }

  async saveNow(state) {
    this._writeLocal(state);
    if (!this.serverAvailable) return;
    try {
      const res = await fetch('/api/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this._emit('saved', 'Saved to disk');
    } catch {
      this._emit('error', 'Disk save failed (cached locally)');
    }
  }

  _readLocal() {
    try {
      const str = localStorage.getItem(STORAGE_KEY);
      return str ? JSON.parse(str) : null;
    } catch {
      return null;
    }
  }

  _writeLocal(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }

  _emit(state, label) {
    if (typeof this.onStatusChange === 'function') {
      this.onStatusChange(state, label);
    }
  }
}
