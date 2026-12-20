/**
 * Multi-source, 100%-free, CORS-native Live Market Quotes Engine for TickerVault.
 *
 * Zero-key automatic feeds (work out of the box):
 *  1. Binance Public REST API (Crypto — real-time 24h price, change, % change, high, low, volume)
 *  2. Biquote Public API (Major US stocks, Forex, Metals, Indices, Crypto — price, day %, high, low, state)
 *  3. Frankfurter ECB API (Forex fallback)
 *
 * Optional free user API keys (stored locally in localStorage only, never synced or committed):
 *  4. Finnhub (60 req/min free — full US stocks & ETFs)
 *  5. Twelve Data (800 req/day free — global & European exchanges: MIL, EURONEXT, LSE, XETRA, etc.)
 */

const KEYS_STORAGE_KEY = 'tickervault_quote_keys_v1';
const CACHE_TTL_MS = 45_000;

const CRYPTO_EXCHANGES = new Set([
  'BINANCE', 'COINBASE', 'BITSTAMP', 'KRAKEN', 'BYBIT', 'OKX', 'KUCOIN',
  'BITFINEX', 'GEMINI', 'CRYPTO', 'HTX', 'GATEIO', 'MEXC',
]);

const FOREX_EXCHANGES = new Set(['FX', 'FX_IDC', 'OANDA', 'FOREXCOM', 'PEPPERSTONE', 'SAXO', 'ICMARKETS']);

const FIAT_CODES = new Set([
  'USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD', 'SEK', 'NOK',
  'DKK', 'PLN', 'CZK', 'HUF', 'TRY', 'ZAR', 'MXN', 'BRL', 'CNY', 'CNH',
  'HKD', 'SGD', 'INR', 'KRW', 'ILS',
]);

// Map TradingView index/commodity symbols to Biquote symbols
const BIQUOTE_ALIASES = {
  'SP:SPX': 'US500',
  'SPX': 'US500',
  'TVC:SPX': 'US500',
  'NASDAQ:NDX': 'US100',
  'TVC:NDQ': 'US100',
  'NDX': 'US100',
  'NDQ': 'US100',
  'DJ:DJI': 'US30',
  'TVC:DJI': 'US30',
  'DJI': 'US30',
  'TVC:DXY': 'DXY',
  'ICE:DXY': 'DXY',
  'DXY': 'DXY',
  'TVC:GOLD': 'XAUUSD',
  'OANDA:XAUUSD': 'XAUUSD',
  'GOLD': 'XAUUSD',
  'TVC:SILVER': 'XAGUSD',
  'OANDA:XAGUSD': 'XAGUSD',
  'SILVER': 'XAGUSD',
  'TVC:USOIL': 'WTI',
  'USOIL': 'WTI',
  'TVC:UKOIL': 'BRENT',
  'UKOIL': 'BRENT',
  'TVC:DE40': 'GER40',
  'XETR:DAX': 'GER40',
};

// Map TradingView exchange codes to Twelve Data exchange / MIC codes
const TWELVEDATA_EXCHANGE_MAP = {
  NASDAQ: 'NASDAQ',
  NYSE: 'NYSE',
  AMEX: 'AMEX',
  ARCA: 'NYSE',
  BATS: 'CBOE',
  MIL: 'XMIL',
  EURONEXT: 'XPAR',
  XETR: 'XETR',
  LSE: 'LSE',
  TSX: 'TSX',
  SWB: 'XSTU',
  SIX: 'XSWX',
  BME: 'XMAD',
  TSE: 'XTKS',
  HKEX: 'XHKG',
  ASX: 'XASX',
};

export function loadQuoteApiKeys() {
  try {
    const raw = localStorage.getItem(KEYS_STORAGE_KEY);
    if (!raw) return { finnhubKey: '', twelveDataKey: '' };
    const parsed = JSON.parse(raw);
    return {
      finnhubKey: String(parsed.finnhubKey || '').trim(),
      twelveDataKey: String(parsed.twelveDataKey || '').trim(),
    };
  } catch {
    return { finnhubKey: '', twelveDataKey: '' };
  }
}

export function saveQuoteApiKeys({ finnhubKey = '', twelveDataKey = '' }) {
  try {
    localStorage.setItem(
      KEYS_STORAGE_KEY,
      JSON.stringify({
        finnhubKey: String(finnhubKey || '').trim(),
        twelveDataKey: String(twelveDataKey || '').trim(),
      })
    );
  } catch {
    // Ignore quota errors
  }
}

function isCryptoItem(item) {
  if (CRYPTO_EXCHANGES.has(item.exchange)) return true;
  return /^(BTC|ETH|SOL|BNB|XRP|ADA|DOGE|AVAX|DOT|LINK|MATIC|POL|LTC|UNI|ATOM|NEAR|SUI|ARB|OP|APT|PEPE|SHIB|TON)(USD|USDT|USDC|EUR|BTC)$/.test(
    item.symbol
  );
}

function toBinanceSymbol(item) {
  const sym = item.symbol.replace(/\.P$/i, '').replace(/[^A-Z0-9]/g, '');
  if (sym.endsWith('USDT') || sym.endsWith('USDC') || sym.endsWith('BUSD') || sym.endsWith('EUR')) {
    return sym;
  }
  if (sym.endsWith('USD') && sym.length > 3) {
    return `${sym.slice(0, -3)}USDT`;
  }
  return null;
}

function isForexItem(item) {
  if (FOREX_EXCHANGES.has(item.exchange)) return true;
  if (item.symbol.length === 6) {
    const base = item.symbol.slice(0, 3);
    const quote = item.symbol.slice(3, 6);
    return FIAT_CODES.has(base) && FIAT_CODES.has(quote);
  }
  return false;
}

function isUsEquity(item) {
  return ['NASDAQ', 'NYSE', 'AMEX', 'ARCA', 'BATS', ''].includes(item.exchange) &&
    !isCryptoItem(item) &&
    !isForexItem(item) &&
    !/[/:*()]/.test(item.symbol);
}

function toBiquoteSymbol(item) {
  if (BIQUOTE_ALIASES[item.fullSymbol]) return BIQUOTE_ALIASES[item.fullSymbol];
  if (BIQUOTE_ALIASES[item.symbol]) return BIQUOTE_ALIASES[item.symbol];
  if (isCryptoItem(item)) {
    return item.symbol.replace(/\.P$/i, '');
  }
  if (isForexItem(item)) return item.symbol.slice(0, 6);
  if (isUsEquity(item)) return item.symbol;
  return null;
}

function getUserLocale() {
  return (typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || 'en-US';
}

const numberFormatCache = new Map();

function getNumberFormatter(key, options) {
  const locale = getUserLocale();
  const cacheKey = `${locale}::${key}`;
  let fmt = numberFormatCache.get(cacheKey);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, options);
    numberFormatCache.set(cacheKey, fmt);
  }
  return fmt;
}

export function formatCount(value) {
  const n = Number(value);
  if (Number.isNaN(n)) return '0';
  return getNumberFormatter('count', { maximumFractionDigits: 0 }).format(n);
}

export function formatPrice(price, item = null) {
  if (price === null || price === undefined || Number.isNaN(Number(price))) return '—';
  const n = Number(price);
  const abs = Math.abs(n);
  if (item && isForexItem(item)) {
    return abs >= 50
      ? getNumberFormatter('fx_hi', { minimumFractionDigits: 2, maximumFractionDigits: 3 }).format(n)
      : getNumberFormatter('fx_lo', { minimumFractionDigits: 4, maximumFractionDigits: 5 }).format(n);
  }
  if (abs === 0) {
    return getNumberFormatter('std_2', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(0);
  }
  if (abs < 0.01) {
    return getNumberFormatter('micro', { minimumFractionDigits: 5, maximumFractionDigits: 6 }).format(n);
  }
  if (abs < 1) {
    return getNumberFormatter('sub_1', { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(n);
  }
  return getNumberFormatter('std_2', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

export function formatPercent(pct) {
  if (pct === null || pct === undefined || Number.isNaN(Number(pct))) return null;
  const n = Number(pct);
  return getNumberFormatter('pct', {
    style: 'percent',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: 'exceptZero',
  }).format(n / 100);
}

export function formatVolume(vol) {
  if (vol === null || vol === undefined || Number.isNaN(Number(vol)) || Number(vol) <= 0) return null;
  return getNumberFormatter('vol', {
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(Number(vol));
}

export class QuoteManager {
  constructor(onQuotesUpdated) {
    this.onQuotesUpdated = onQuotesUpdated;
    this.quotes = new Map(); // fullSymbol -> QuoteRecord
    this.loading = false;
    this.lastRefreshedAt = null;
    this._inFlight = false;
  }

  get(fullSymbol) {
    return this.quotes.get(fullSymbol) || null;
  }

  clearCache() {
    this.quotes.clear();
  }

  async refreshForItems(items, { force = false } = {}) {
    if (!Array.isArray(items) || items.length === 0) return;
    if (this._inFlight && !force) return;

    const now = Date.now();
    const staleItems = force
      ? items
      : items.filter(it => {
          const existing = this.quotes.get(it.fullSymbol);
          return !existing || now - existing.fetchedAt > CACHE_TTL_MS;
        });

    if (staleItems.length === 0) return;

    this._inFlight = true;
    this.loading = true;
    this.onQuotesUpdated?.({ loading: true });

    try {
      // Deduplicate by fullSymbol
      const uniqueMap = new Map();
      for (const it of staleItems) {
        if (!uniqueMap.has(it.fullSymbol)) uniqueMap.set(it.fullSymbol, it);
      }
      const targets = [...uniqueMap.values()];
      const resolved = new Set();

      // 1. Binance batch for Crypto (fastest & richest: price, change, %, high, low, volume)
      const cryptoItems = targets.filter(isCryptoItem);
      if (cryptoItems.length > 0) {
        await this._fetchBinance(cryptoItems, resolved);
      }

      // 2. Biquote batch for remaining US stocks, Forex, Indices, Metals, Crypto
      const forBiquote = targets.filter(it => !resolved.has(it.fullSymbol) && toBiquoteSymbol(it));
      if (forBiquote.length > 0) {
        await this._fetchBiquote(forBiquote, resolved);
      }

      // Emit progressive update immediately so rows populate fast!
      this.onQuotesUpdated?.({ loading: true, progressive: true });

      // 3. Frankfurter ECB fallback for any unresolved Forex pairs
      const unresolvedFx = targets.filter(it => !resolved.has(it.fullSymbol) && isForexItem(it));
      if (unresolvedFx.length > 0) {
        await this._fetchFrankfurter(unresolvedFx, resolved);
      }

      // 4. Optional free user API keys (Finnhub & Twelve Data) for complete US & European coverage
      const { finnhubKey, twelveDataKey } = loadQuoteApiKeys();

      if (finnhubKey) {
        const forFinnhub = targets.filter(it => !resolved.has(it.fullSymbol) && isUsEquity(it));
        if (forFinnhub.length > 0) {
          await this._fetchFinnhub(forFinnhub, finnhubKey, resolved);
        }
      }

      if (twelveDataKey) {
        const forTwelve = targets.filter(it => !resolved.has(it.fullSymbol));
        if (forTwelve.length > 0) {
          await this._fetchTwelveData(forTwelve, twelveDataKey, resolved);
        }
      }

      this.lastRefreshedAt = new Date();
    } finally {
      this._inFlight = false;
      this.loading = false;
      this.onQuotesUpdated?.({ loading: false });
    }
  }

  async _fetchBinance(items, resolved) {
    const pairToItems = new Map();
    for (const it of items) {
      const pair = toBinanceSymbol(it);
      if (!pair) continue;
      if (!pairToItems.has(pair)) pairToItems.set(pair, []);
      pairToItems.get(pair).push(it);
    }
    const pairs = [...pairToItems.keys()];
    if (pairs.length === 0) return;

    // Fetch in small parallel chunks (or single batch; note Binance rejects the entire batch if 1 symbol is invalid,
    // so fetch per-symbol in parallel with Promise.allSettled up to 25 crypto pairs)
    const slice = pairs.slice(0, 30);
    await Promise.allSettled(
      slice.map(async (pair) => {
        try {
          const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(pair)}`);
          if (!res.ok) return;
          const d = await res.json();
          const price = parseFloat(d.lastPrice);
          if (Number.isNaN(price)) return;
          const record = {
            price,
            change: parseFloat(d.priceChange),
            changePct: parseFloat(d.priceChangePercent),
            high: parseFloat(d.highPrice),
            low: parseFloat(d.lowPrice),
            volume: parseFloat(d.quoteVolume),
            marketState: 'open',
            source: 'Binance',
            fetchedAt: Date.now(),
          };
          for (const it of pairToItems.get(pair)) {
            this.quotes.set(it.fullSymbol, record);
            resolved.add(it.fullSymbol);
          }
        } catch {
          // Ignore individual crypto lookup failure
        }
      })
    );
  }

  async _fetchBiquote(items, resolved) {
    const symToItems = new Map();
    for (const it of items) {
      const bq = toBiquoteSymbol(it);
      if (!bq) continue;
      if (!symToItems.has(bq)) symToItems.set(bq, []);
      symToItems.get(bq).push(it);
    }
    const allSyms = [...symToItems.keys()];
    const chunkSize = 35;

    for (let i = 0; i < allSyms.length; i += chunkSize) {
      const chunk = allSyms.slice(i, i + chunkSize);
      const qs = chunk.map(s => `symbols=${encodeURIComponent(s)}`).join('&');
      try {
        const res = await fetch(`https://biquote.io/api/latest?${qs}`);
        if (!res.ok) continue;
        const data = await res.json();
        if (!data || typeof data !== 'object') continue;
        for (const [sym, q] of Object.entries(data)) {
          if (!q || typeof q !== 'object') continue;
          const price = Number(q.last) > 0 ? Number(q.last) : Number(q.mid || q.bid || 0);
          if (!price || Number.isNaN(price)) continue;
          const pct = q.dayDiffPercent !== undefined && q.dayDiffPercent !== null ? Number(q.dayDiffPercent) : null;
          const high = Number(q.high) > 0 ? Number(q.high) : null;
          const low = Number(q.low) > 0 ? Number(q.low) : null;
          const record = {
            price,
            change: pct !== null ? (price * pct) / (100 + pct) : null,
            changePct: pct,
            high,
            low,
            volume: Number(q.volume) > 0 ? Number(q.volume) : null,
            marketState: q.marketState || null,
            source: 'Biquote',
            fetchedAt: Date.now(),
          };
          const matchedItems = symToItems.get(sym) || [];
          for (const it of matchedItems) {
            this.quotes.set(it.fullSymbol, record);
            resolved.add(it.fullSymbol);
          }
        }
      } catch {
        // Biquote unreachable — continue gracefully
      }
    }
  }

  async _fetchFrankfurter(items, resolved) {
    // Group by base currency
    const byBase = new Map();
    for (const it of items) {
      const pair = it.symbol.slice(0, 6);
      const base = pair.slice(0, 3);
      const quote = pair.slice(3, 6);
      if (!FIAT_CODES.has(base) || !FIAT_CODES.has(quote)) continue;
      if (!byBase.has(base)) byBase.set(base, []);
      byBase.get(base).push({ item: it, quote });
    }

    await Promise.allSettled(
      [...byBase.entries()].map(async ([base, list]) => {
        const quotes = [...new Set(list.map(x => x.quote))].join(',');
        try {
          const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=${base}&symbols=${quotes}`);
          if (!res.ok) return;
          const data = await res.json();
          if (!data?.rates) return;
          for (const { item, quote } of list) {
            const rate = Number(data.rates[quote]);
            if (!rate || Number.isNaN(rate)) continue;
            this.quotes.set(item.fullSymbol, {
              price: rate,
              change: null,
              changePct: null,
              high: null,
              low: null,
              volume: null,
              marketState: 'ecb',
              source: 'ECB (Frankfurter)',
              fetchedAt: Date.now(),
            });
            resolved.add(item.fullSymbol);
          }
        } catch {
          // Ignore
        }
      })
    );
  }

  async _fetchFinnhub(items, apiKey, resolved) {
    // Finnhub free tier allows 60 req/min; fetch up to 50 unresolved US equities in batched waves
    const slice = items.slice(0, 50);
    const waveSize = 8;
    for (let i = 0; i < slice.length; i += waveSize) {
      const wave = slice.slice(i, i + waveSize);
      await Promise.allSettled(
        wave.map(async (it) => {
          try {
            const res = await fetch(
              `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(it.symbol)}&token=${encodeURIComponent(apiKey)}`
            );
            if (!res.ok) return;
            const d = await res.json();
            const price = Number(d.c);
            if (!price || Number.isNaN(price)) return;
            this.quotes.set(it.fullSymbol, {
              price,
              change: d.d !== null && d.d !== undefined ? Number(d.d) : null,
              changePct: d.dp !== null && d.dp !== undefined ? Number(d.dp) : null,
              high: Number(d.h) > 0 ? Number(d.h) : null,
              low: Number(d.l) > 0 ? Number(d.l) : null,
              volume: null,
              marketState: null,
              source: 'Finnhub',
              fetchedAt: Date.now(),
            });
            resolved.add(it.fullSymbol);
          } catch {
            // Ignore
          }
        })
      );
      this.onQuotesUpdated?.({ loading: true, progressive: true });
    }
  }

  async _fetchTwelveData(items, apiKey, resolved) {
    // Twelve Data supports batch comma-separated /quote calls (counts per symbol, 8/min free tier)
    const slice = items.slice(0, 8);
    const tdMap = new Map();
    for (const it of slice) {
      const ex = TWELVEDATA_EXCHANGE_MAP[it.exchange];
      const tdSym = ex ? `${it.symbol}:${ex}` : it.symbol;
      tdMap.set(tdSym, it);
    }
    const syms = [...tdMap.keys()];
    if (syms.length === 0) return;

    try {
      const res = await fetch(
        `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(syms.join(','))}&apikey=${encodeURIComponent(apiKey)}`
      );
      if (!res.ok) return;
      const data = await res.json();
      const entries = syms.length === 1 ? [[syms[0], data]] : Object.entries(data || {});
      for (const [key, d] of entries) {
        if (!d || d.status === 'error' || !d.close) continue;
        const price = parseFloat(d.close);
        if (Number.isNaN(price)) continue;
        const it = tdMap.get(key);
        if (!it) continue;
        this.quotes.set(it.fullSymbol, {
          price,
          change: d.change ? parseFloat(d.change) : null,
          changePct: d.percent_change ? parseFloat(d.percent_change) : null,
          high: d.high ? parseFloat(d.high) : null,
          low: d.low ? parseFloat(d.low) : null,
          volume: d.volume ? parseFloat(d.volume) : null,
          currency: d.currency || null,
          marketState: d.is_market_open ? 'open' : 'closed',
          source: 'Twelve Data',
          fetchedAt: Date.now(),
        });
        resolved.add(it.fullSymbol);
      }
    } catch {
      // Ignore
    }
  }
}
