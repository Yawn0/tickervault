/**
 * Official TradingView Advanced Real-Time Chart embed helper.
 * Mounted lazily only when Split Chart preview mode is active.
 */

const TV_LOCALE_MAP = {
  en: 'en',
  de: 'de_DE',
  fr: 'fr',
  es: 'es',
  it: 'it',
  pt: 'pt',
  ja: 'ja',
  ko: 'ko',
  ru: 'ru',
  tr: 'tr',
  pl: 'pl',
  nl: 'nl',
  sv: 'sv_SE',
  he: 'he_IL',
  ar: 'ar_AE',
  th: 'th_TH',
  vi: 'vi_VN',
  id: 'id',
  ms: 'ms_MY',
  uk: 'uk',
  hu: 'hu_HU',
  cs: 'cs',
  el: 'el',
  ro: 'ro',
  da: 'da_DK',
  fa: 'fa_IR',
  zh: 'zh_CN',
};

function getTradingViewLocale() {
  if (typeof navigator === 'undefined') return 'en';
  const raw = (navigator.languages?.[0] || navigator.language || 'en').toLowerCase();
  if (raw === 'pt-br') return 'br';
  if (raw === 'zh-tw' || raw === 'zh-hk' || raw === 'zh-hant') return 'zh_TW';
  if (raw.startsWith('zh')) return 'zh_CN';
  const base = raw.split('-')[0];
  return TV_LOCALE_MAP[base] || 'en';
}

function getUserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Etc/UTC';
  } catch {
    return 'Etc/UTC';
  }
}

export class TradingViewChartPreview {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this._currentKey = null;
    this._debounceTimer = null;
  }

  render(fullSymbol, { theme = 'dark', interval = 'D' } = {}) {
    if (!fullSymbol) {
      this.clear();
      return;
    }
    const cleanInterval = interval || 'D';
    const key = `${fullSymbol}__${theme}__${cleanInterval}`;
    if (key === this._currentKey) return;

    clearTimeout(this._debounceTimer);
    this._debounceTimer = setTimeout(() => {
      this._mount(fullSymbol, theme, cleanInterval, key);
    }, 140);
  }

  _mount(fullSymbol, theme, interval, key) {
    this._currentKey = key;
    this.containerEl.textContent = '';

    const wrapper = document.createElement('div');
    wrapper.className = 'tradingview-widget-container tv-widget-mount';
    wrapper.style.position = 'absolute';
    wrapper.style.inset = '0';
    wrapper.style.width = '100%';
    wrapper.style.height = '100%';

    const inner = document.createElement('div');
    inner.className = 'tradingview-widget-container__widget';
    inner.style.width = '100%';
    inner.style.height = '100%';
    wrapper.appendChild(inner);

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.async = true;
    script.textContent = JSON.stringify({
      autosize: true,
      symbol: fullSymbol,
      interval,
      timezone: getUserTimeZone(),
      theme: theme === 'light' ? 'light' : 'dark',
      style: '1',
      locale: getTradingViewLocale(),
      allow_symbol_change: true,
      calendar: false,
      hide_side_toolbar: false,
      support_host: 'https://www.tradingview.com',
    });

    wrapper.appendChild(script);
    this.containerEl.appendChild(wrapper);
  }

  clear() {
    clearTimeout(this._debounceTimer);
    this._currentKey = null;
    this.containerEl.textContent = '';
    const empty = document.createElement('div');
    empty.className = 'preview-empty-state';
    const p = document.createElement('p');
    p.textContent = 'Select any ticker from your watchlist to load a live TradingView chart here.';
    empty.appendChild(p);
    this.containerEl.appendChild(empty);
  }
}

/**
 * Official TradingView Market Quotes Table widget (`embed-widget-market-quotes.js`).
 * Displays live Price, Change, Change %, Open, High, Low grouped by exact watchlist sections
 * with 100% coverage of all TradingView exchanges (US, Milan, Euronext, Forex, Crypto, Indices).
 */
export class TradingViewQuotesTable {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this._currentKey = null;
  }

  render(groups, { theme = 'dark' } = {}) {
    const symbolsGroups = (groups || [])
      .filter(g => g.items && g.items.length > 0)
      .map(g => ({
        name: g.name,
        symbols: g.items.map(it => ({
          name: it.fullSymbol,
          displayName: it.description ? `${it.symbol} · ${it.description}` : it.symbol,
        })),
      }));

    if (symbolsGroups.length === 0) {
      this.clear('No matching tickers to display in Live Quotes. Clear your filters or add tickers to this watchlist.');
      return;
    }

    const key = `${theme}::${JSON.stringify(symbolsGroups)}`;
    if (key === this._currentKey) return;
    this._currentKey = key;

    this.containerEl.textContent = '';

    const wrapper = document.createElement('div');
    wrapper.className = 'tradingview-widget-container tv-widget-mount';
    wrapper.style.position = 'absolute';
    wrapper.style.inset = '0';
    wrapper.style.width = '100%';
    wrapper.style.height = '100%';

    const inner = document.createElement('div');
    inner.className = 'tradingview-widget-container__widget';
    inner.style.width = '100%';
    inner.style.height = '100%';
    wrapper.appendChild(inner);

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-market-quotes.js';
    script.async = true;
    script.textContent = JSON.stringify({
      width: '100%',
      height: '100%',
      symbolsGroups,
      showSymbolLogo: true,
      isTransparent: false,
      colorTheme: theme === 'light' ? 'light' : 'dark',
      locale: getTradingViewLocale(),
    });

    wrapper.appendChild(script);
    this.containerEl.appendChild(wrapper);
  }

  clear(message = 'No matching tickers to display in Live Quotes.') {
    this._currentKey = null;
    this.containerEl.textContent = '';
    const empty = document.createElement('div');
    empty.className = 'preview-empty-state';
    const p = document.createElement('p');
    p.textContent = message;
    empty.appendChild(p);
    this.containerEl.appendChild(empty);
  }
}
