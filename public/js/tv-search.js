/**
 * TradingView Symbol Search client & normalizer.
 * Uses TradingView's CORS-native `local_search/v3` endpoint with simple GET requests
 * (no custom headers) so browser clients can query symbols directly without a proxy.
 */

import { normalizeSymbol } from './store.js';

const TV_SEARCH_ENDPOINT = 'https://symbol-search.tradingview.com/local_search/v3/';
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 80;

export const TV_SEARCH_CATEGORIES = [
  { id: '', label: 'All' },
  { id: 'stocks', label: 'Stocks' },
  { id: 'funds', label: 'Funds' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'forex', label: 'Forex' },
  { id: 'index', label: 'Indices' },
  { id: 'futures', label: 'Futures' },
  { id: 'bond', label: 'Bonds' },
];

const TYPE_LABELS = {
  stock: 'Stock',
  fund: 'Fund',
  forex: 'Forex',
  index: 'Index',
  futures: 'Futures',
  bond: 'Bond',
  commodity: 'Commodity',
  dr: 'DR',
  economic: 'Economic',
  structured: 'Structured',
  spot: 'Spot',
  swap: 'Swap',
};

function stripEm(value) {
  return String(value ?? '').replace(/<\/?em>/gi, '');
}

/**
 * Split optional `EXCHANGE:SYMBOL` queries because TradingView's `local_search/v3`
 * expects `exchange` and `text` as separate query parameters.
 */
export function parseSearchQuery(rawQuery) {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return { exchange: '', text: '' };

  const colonIdx = trimmed.indexOf(':');
  if (colonIdx > 0) {
    const prefix = trimmed.slice(0, colonIdx).trim();
    const rest = trimmed.slice(colonIdx + 1).trim();
    if (/^[A-Za-z0-9_.\-]+$/.test(prefix)) {
      return { exchange: prefix.toUpperCase(), text: rest };
    }
  }

  return { exchange: '', text: trimmed };
}

function getTypeLabel(raw) {
  const type = String(raw?.type || '').toLowerCase();
  const specs = Array.isArray(raw?.typespecs)
    ? raw.typespecs.map((s) => String(s).toLowerCase())
    : [];

  if (specs.includes('etf')) return 'ETF';
  if (specs.includes('crypto') || ((type === 'spot' || type === 'swap') && specs.includes('defi'))) {
    return 'Crypto';
  }
  if (TYPE_LABELS[type]) return TYPE_LABELS[type];
  if (!type) return '';
  return type.charAt(0).toUpperCase() + type.slice(1);
}

/**
 * Normalize a single TradingView `local_search/v3` item into TickerVault's schema-safe shape.
 * Resolves futures contracts to the front/continuous contract so TradingView charts load cleanly,
 * and enforces firestore.rules length limits (`fullSymbol <= 120`, `symbol <= 100`, `exchange <= 60`,
 * `description <= 500`).
 */
export function normalizeTvSearchItem(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const hasContracts = Array.isArray(raw.contracts) && raw.contracts.length > 0;
  const firstContract = hasContracts ? raw.contracts[0] : null;
  const contractSpecs = Array.isArray(firstContract?.typespecs)
    ? firstContract.typespecs.map((s) => String(s).toLowerCase())
    : [];

  const symbolText = stripEm(firstContract?.symbol || raw.symbol || '').trim();
  if (!symbolText) return null;

  const exchangeCode = stripEm(
    firstContract?.prefix || raw.prefix || raw.source_id || raw.exchange || ''
  )
    .trim()
    .toUpperCase();

  const rawFull = exchangeCode ? `${exchangeCode}:${symbolText}` : symbolText;
  const norm = normalizeSymbol(rawFull);
  if (!norm) return null;

  if (
    norm.fullSymbol.length > 120 ||
    norm.symbol.length > 100 ||
    norm.exchange.length > 60
  ) {
    return null;
  }

  const description = stripEm(raw.description || '').trim().slice(0, 500);
  const exchangeLabel = stripEm(raw.exchange || norm.exchange).trim();
  const contractNote = firstContract
    ? stripEm(
        firstContract.description ||
          (contractSpecs.includes('continuous') ? 'Continuous' : '')
      ).trim()
    : '';

  return {
    fullSymbol: norm.fullSymbol,
    symbol: norm.symbol,
    exchange: norm.exchange,
    exchangeLabel,
    description,
    type: String(raw.type || ''),
    typeLabel: getTypeLabel(raw),
    currency: String(raw.currency_code || '').trim(),
    country: String(raw.country || '').trim(),
    contractNote,
  };
}

export class TradingViewSearchClient {
  constructor() {
    this._cache = new Map();
    this._controller = null;
  }

  abort() {
    if (this._controller) {
      this._controller.abort();
      this._controller = null;
    }
  }

  async search(rawQuery, { searchType = '', start = 0 } = {}) {
    const { exchange, text } = parseSearchQuery(rawQuery);
    if (!exchange && !text) {
      return { items: [], remaining: 0, rawCount: 0, nextStart: 0 };
    }

    const cleanType = String(searchType || '').trim();
    const safeStart = Math.max(0, Number(start) || 0);
    const cacheKey = `${exchange}::${text.toLowerCase()}::${cleanType}::${safeStart}`;

    const cached = this._cache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return cached.result;
    }

    this.abort();
    const controller = new AbortController();
    this._controller = controller;

    const params = new URLSearchParams({
      text,
      hl: '0',
      lang: 'en',
      domain: 'production',
    });
    if (exchange) params.set('exchange', exchange);
    if (cleanType) params.set('search_type', cleanType);
    if (safeStart > 0) params.set('start', String(safeStart));

    try {
      // Keep this a CORS simple GET request (no custom headers) to avoid preflight failures.
      const res = await fetch(`${TV_SEARCH_ENDPOINT}?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`TradingView search returned HTTP ${res.status}`);
      }

      const data = await res.json();
      const rawSymbols = Array.isArray(data?.symbols) ? data.symbols : [];
      const seen = new Set();
      const items = [];

      for (const entry of rawSymbols) {
        const normalized = normalizeTvSearchItem(entry);
        if (!normalized) continue;
        const key = normalized.fullSymbol.toUpperCase();
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(normalized);
      }

      const remaining = Math.max(0, Number(data?.symbols_remaining) || 0);
      const result = {
        items,
        remaining,
        rawCount: rawSymbols.length,
        nextStart: safeStart + rawSymbols.length,
      };

      if (this._cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this._cache.keys().next().value;
        if (oldestKey !== undefined) this._cache.delete(oldestKey);
      }
      this._cache.set(cacheKey, { fetchedAt: Date.now(), result });

      return result;
    } finally {
      if (this._controller === controller) {
        this._controller = null;
      }
    }
  }
}
