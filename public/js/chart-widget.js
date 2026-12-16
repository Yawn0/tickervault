/**
 * Official TradingView Advanced Real-Time Chart embed helper.
 * Mounted lazily only when Split Chart preview mode is active.
 */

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
      timezone: 'Etc/UTC',
      theme: theme === 'light' ? 'light' : 'dark',
      style: '1',
      locale: 'en',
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
