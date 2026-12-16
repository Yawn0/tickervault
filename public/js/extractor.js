/**
 * Verified TradingView Watchlist Extractor script (for external browser DevTools Console)
 * + Multi-format importer (Extractor JSON, TradingView .txt, plain ticker lists, URLs, Backup JSON).
 */

import { FLAG_COLORS, createId, normalizeChartBaseUrl, normalizeSymbol } from './store.js';

export const TRADINGVIEW_EXTRACTOR_SCRIPT = `(async () => {
  const devtoolsCopy = typeof copy === 'function' ? copy : null;
  const wrap = document.querySelector('[data-name="symbol-list-wrap"]');
  if (!wrap) {
    alert('Open the Watchlist panel on the right sidebar of TradingView first, then run this script again.');
    return;
  }

  const scroller =
    [...wrap.querySelectorAll('div')].find(el => {
      const s = getComputedStyle(el);
      return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 2;
    }) ||
    wrap.querySelector('[class*="listContainer-"]') ||
    wrap;

  const listBtn = document.querySelector('[data-name="watchlists-button"], [data-name="watchlists-dialog-button"]');
  const watchlistName = ((listBtn && listBtn.textContent) || '').trim() || 'TradingView Watchlist';
  const chartBaseUrl = location.origin + (location.pathname.endsWith('/') ? location.pathname : location.pathname + '/');

  const savedScrollTop = scroller.scrollTop;
  const itemsByKey = new Map();
  const collapsedSections = [];

  const colorMap = [
    ['red', [242, 54, 69]],
    ['red', [247, 82, 95]],
    ['blue', [41, 98, 255]],
    ['blue', [49, 121, 245]],
    ['green', [8, 153, 129]],
    ['green', [34, 171, 148]],
    ['orange', [255, 152, 0]],
    ['orange', [245, 124, 0]],
    ['purple', [156, 39, 176]],
    ['purple', [171, 71, 188]],
    ['cyan', [0, 188, 212]],
    ['pink', [233, 30, 99]]
  ];

  const classifyFlag = (row) => {
    const marker = row.querySelector('[class*="indicators-"] [class*="uiMarker-"], [class*="indicators-"] [class*="flag-"]');
    if (!marker) return null;
    const rgb = getComputedStyle(marker).color.match(/\\d+/g);
    if (!rgb || rgb.length < 3) return null;
    const [r, g, b] = rgb.map(Number);
    if (Math.max(r, g, b) - Math.min(r, g, b) < 28) return null;
    let best = null;
    let bestDist = Infinity;
    for (const [name, [cr, cg, cb]] of colorMap) {
      const d = (r - cr) ** 2 + (g - cg) ** 2 + (b - cb) ** 2;
      if (d < bestDist) { bestDist = d; best = name; }
    }
    return best;
  };

  const parseDescription = (row) => {
    const raw = row.getAttribute('data-tooltip');
    if (!raw) return '';
    try {
      const doc = new DOMParser().parseFromString(raw, 'text/html');
      const desc = doc.querySelector('[class*="description-"]');
      return desc ? desc.textContent.trim() : '';
    } catch { return ''; }
  };

  const getSlotTop = (el) => {
    let cur = el;
    while (cur && cur !== scroller && cur !== wrap) {
      if (cur.style && cur.style.position === 'absolute' && cur.style.top !== '') {
        const y = parseFloat(cur.style.top);
        if (!Number.isNaN(y)) return y;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const collectVisible = () => {
    wrap.querySelectorAll('[class*="separator-"]:not([class*="stuck-"])').forEach(sep => {
      if (sep.closest('[class*="sticky-"]')) return;
      const top = getSlotTop(sep);
      if (top === null) return;
      const labelEl = sep.querySelector('[class*="label-"]');
      const title = ((labelEl ? labelEl.textContent : sep.textContent) || '').trim();
      if (!title) return;
      if (sep.getAttribute('data-collapsed') === 'true' && !collapsedSections.includes(title)) {
        collapsedSections.push(title);
      }
      const key = 'sec::' + Math.round(top) + '::' + title;
      if (!itemsByKey.has(key)) {
        itemsByKey.set(key, { type: 'section', title, top });
      }
    });

    wrap.querySelectorAll('[data-symbol-full]').forEach(row => {
      const top = getSlotTop(row);
      if (top === null) return;
      const fullSymbol = (row.getAttribute('data-symbol-full') || '').trim();
      if (!fullSymbol) return;
      const shortSymbol = (row.getAttribute('data-symbol-short') || fullSymbol.split(':').pop() || '').trim();
      const key = 'sym::' + fullSymbol;
      if (!itemsByKey.has(key)) {
        itemsByKey.set(key, {
          type: 'symbol',
          fullSymbol,
          symbol: shortSymbol,
          description: parseDescription(row),
          flag: classifyFlag(row),
          top
        });
      }
    });
  };

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const step = Math.max(120, Math.floor((scroller.clientHeight || 300) * 0.65));

  scroller.scrollTop = 0;
  await sleep(160);
  collectVisible();

  let safety = 0;
  while (scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 2 && safety < 300) {
    const prevTop = scroller.scrollTop;
    scroller.scrollTop = Math.min(scroller.scrollHeight, prevTop + step);
    await sleep(140);
    collectVisible();
    if (scroller.scrollTop === prevTop) break;
    safety++;
  }
  scroller.scrollTop = scroller.scrollHeight;
  await sleep(140);
  collectVisible();
  scroller.scrollTop = savedScrollTop;

  const sorted = [...itemsByKey.values()].sort((a, b) => a.top - b.top);
  const payload = {
    source: 'tradingview-extractor',
    version: 1,
    watchlistName,
    chartBaseUrl,
    extractedAt: new Date().toISOString(),
    collapsedSections,
    items: sorted.map(({ top, ...rest }) => rest)
  };
  const json = JSON.stringify(payload, null, 2);

  let copied = false;
  try { if (devtoolsCopy) { devtoolsCopy(json); copied = true; } } catch {}
  if (!copied) {
    try { await navigator.clipboard.writeText(json); copied = true; } catch {}
  }

  const symbolCount = payload.items.filter(i => i.type === 'symbol').length;
  const secCount = payload.items.filter(i => i.type === 'section').length;
  console.log('%c[TickerVault] Extracted ' + symbolCount + ' tickers across ' + secCount + ' sections from "' + watchlistName + '".', 'color:#2962ff;font-weight:bold;font-size:13px');
  if (collapsedSections.length) {
    console.warn('[TickerVault] Note: Collapsed sections may hide rows:', collapsedSections.join(', '));
  }

  if (copied) {
    console.log('%cCopied to clipboard! Switch to TickerVault and paste (Ctrl+V).', 'color:#089981;font-weight:bold');
  } else {
    const btn = document.createElement('button');
    btn.textContent = 'Copy ' + symbolCount + ' Tickers for TickerVault';
    Object.assign(btn.style, {
      position: 'fixed', right: '20px', bottom: '20px', zIndex: '999999',
      padding: '12px 18px', borderRadius: '10px', border: 'none',
      background: '#089981', color: '#fff', fontWeight: '700', fontSize: '14px',
      cursor: 'pointer', boxShadow: '0 10px 30px rgba(0,0,0,0.4)'
    });
    btn.onclick = async () => {
      await navigator.clipboard.writeText(json);
      btn.textContent = 'Copied! Paste into TickerVault';
      setTimeout(() => btn.remove(), 1800);
    };
    document.body.appendChild(btn);
    console.log('Click the green button on the page (bottom-right) to copy, or copy the JSON below:');
    console.log(json);
  }
  return payload;
})();`;

const VALID_FLAGS = new Set(FLAG_COLORS.map(f => f.id));

/**
 * Parse arbitrary user input into either a full TickerVault backup or a structured watchlist import.
 */
export function parseImportText(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste extracted JSON, a TradingView .txt export, or a list of tickers.' };
  }

  // 1. Try JSON first (Extractor JSON or full TickerVault Backup JSON)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        // Full TickerVault backup
        if (Array.isArray(parsed.watchlists)) {
          const totalTickers = parsed.watchlists.reduce(
            (sum, w) => sum + (Array.isArray(w.items) ? w.items.length : 0),
            0
          );
          return {
            ok: true,
            kind: 'backup',
            state: parsed,
            watchlistCount: parsed.watchlists.length,
            totalTickers,
          };
        }

        // TradingView Extractor payload
        if (parsed.source === 'tradingview-extractor' && Array.isArray(parsed.items)) {
          return buildWatchlistFromExtractor(parsed);
        }
      }

      // Plain JSON array of ticker strings or objects
      if (Array.isArray(parsed)) {
        const defaultSection = { id: createId('sec'), name: 'General', collapsed: false };
        const items = [];
        const seen = new Set();
        for (const entry of parsed) {
          const rawSym = typeof entry === 'string' ? entry : (entry?.fullSymbol || entry?.symbol || '');
          const norm = normalizeSymbol(rawSym);
          if (!norm || seen.has(norm.fullSymbol)) continue;
          seen.add(norm.fullSymbol);
          items.push({
            id: createId('tk'),
            fullSymbol: norm.fullSymbol,
            exchange: norm.exchange,
            symbol: norm.symbol,
            description: typeof entry === 'object' && entry ? String(entry.description || '').trim() : '',
            sectionId: defaultSection.id,
            flag: typeof entry === 'object' && entry && VALID_FLAGS.has(entry.flag) ? entry.flag : null,
            tags: typeof entry === 'object' && Array.isArray(entry?.tags) ? entry.tags : [],
            notes: typeof entry === 'object' && entry ? String(entry.notes || '') : '',
            createdAt: new Date().toISOString(),
            lastOpenedAt: null,
          });
        }
        if (items.length === 0) {
          return { ok: false, error: 'JSON array contained no recognizable ticker symbols.' };
        }
        return {
          ok: true,
          kind: 'watchlist',
          watchlistName: 'Imported Watchlist',
          chartBaseUrl: '',
          collapsedSections: [],
          sections: [defaultSection],
          items,
        };
      }
    } catch {
      // Not valid JSON — fall through to TradingView .txt / plain text parser
    }
  }

  // 2. TradingView .txt export format (###Section,NASDAQ:AAPL,BINANCE:BTCUSDT) OR plain lines/CSV
  return parsePlainOrTradingViewTxt(trimmed);
}

function buildWatchlistFromExtractor(payload) {
  const sections = [];
  const items = [];
  const seen = new Set();
  let currentSection = null;

  const ensureSection = (name) => {
    const cleanName = String(name || 'General').trim() || 'General';
    const existing = sections.find(s => s.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) return existing;
    const sec = { id: createId('sec'), name: cleanName, collapsed: false };
    sections.push(sec);
    return sec;
  };

  for (const entry of payload.items) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.type === 'section') {
      currentSection = ensureSection(entry.title);
    } else if (entry.type === 'symbol') {
      const norm = normalizeSymbol(entry.fullSymbol || entry.symbol);
      if (!norm || seen.has(norm.fullSymbol)) continue;
      seen.add(norm.fullSymbol);
      if (!currentSection) {
        currentSection = ensureSection('General');
      }
      items.push({
        id: createId('tk'),
        fullSymbol: norm.fullSymbol,
        exchange: norm.exchange,
        symbol: norm.symbol,
        description: String(entry.description || '').trim(),
        sectionId: currentSection.id,
        flag: VALID_FLAGS.has(entry.flag) ? entry.flag : null,
        tags: [],
        notes: '',
        createdAt: new Date().toISOString(),
        lastOpenedAt: null,
      });
    }
  }

  if (items.length === 0) {
    return {
      ok: false,
      error: 'The extracted JSON had 0 symbols. Make sure the Watchlist panel is open and sections are expanded in TradingView.',
    };
  }

  const chartBaseUrl = payload.chartBaseUrl
    ? normalizeChartBaseUrl(payload.chartBaseUrl)
    : '';

  return {
    ok: true,
    kind: 'watchlist',
    watchlistName: String(payload.watchlistName || 'TradingView Watchlist').trim() || 'TradingView Watchlist',
    chartBaseUrl,
    collapsedSections: Array.isArray(payload.collapsedSections) ? payload.collapsedSections : [],
    sections,
    items,
  };
}

function parsePlainOrTradingViewTxt(text) {
  const sections = [];
  const items = [];
  const seen = new Set();
  let currentSection = null;

  const ensureSection = (name) => {
    const cleanName = String(name || 'General').trim() || 'General';
    const existing = sections.find(s => s.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) return existing;
    const sec = { id: createId('sec'), name: cleanName, collapsed: false };
    sections.push(sec);
    return sec;
  };

  // TradingView .txt exports can be a single comma-separated line containing ###Section tokens
  // OR multi-line text where lines may be "NASDAQ:AAPL - Apple Inc" or "AAPL, NVDA, MSFT"
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Pure section header line: ###Stocks, ## Stocks, or # Stocks
    if (/^#{1,3}\s*[^,]+$/.test(line)) {
      currentSection = ensureSection(line.replace(/^#+\s*/, ''));
      continue;
    }

    // Line with explicit description separator ("NASDAQ:AAPL - Apple Inc" or "AAPL | Apple" or tab-separated)
    if (!line.includes(',') && /\s+(?:-|\|)\s+|\t/.test(line)) {
      const [symPart, ...descParts] = line.split(/\s+(?:-|\|)\s+|\t/);
      const norm = normalizeSymbol(symPart);
      if (norm && !seen.has(norm.fullSymbol)) {
        seen.add(norm.fullSymbol);
        if (!currentSection) currentSection = ensureSection('General');
        items.push({
          id: createId('tk'),
          fullSymbol: norm.fullSymbol,
          exchange: norm.exchange,
          symbol: norm.symbol,
          description: descParts.join(' - ').trim(),
          sectionId: currentSection.id,
          flag: null,
          tags: [],
          notes: '',
          createdAt: new Date().toISOString(),
          lastOpenedAt: null,
        });
      }
      continue;
    }

    // Tokenize by comma or semicolon (or whitespace if no commas/hashes)
    const tokens = line.includes(',') || line.includes(';')
      ? line.split(/[,;]+/)
      : line.split(/\s+/);

    for (const rawToken of tokens) {
      const tok = rawToken.trim();
      if (!tok) continue;
      if (tok.startsWith('###')) {
        currentSection = ensureSection(tok.replace(/^#+\s*/, ''));
        continue;
      }
      const norm = normalizeSymbol(tok);
      if (!norm || seen.has(norm.fullSymbol)) continue;
      seen.add(norm.fullSymbol);
      if (!currentSection) currentSection = ensureSection('General');
      items.push({
        id: createId('tk'),
        fullSymbol: norm.fullSymbol,
        exchange: norm.exchange,
        symbol: norm.symbol,
        description: '',
        sectionId: currentSection.id,
        flag: null,
        tags: [],
        notes: '',
        createdAt: new Date().toISOString(),
        lastOpenedAt: null,
      });
    }
  }

  if (items.length === 0) {
    return {
      ok: false,
      error: 'No valid tickers recognized. Examples: NASDAQ:AAPL, BINANCE:BTCUSDT, NVDA, or TradingView ###Section export.',
    };
  }

  return {
    ok: true,
    kind: 'watchlist',
    watchlistName: '',
    chartBaseUrl: '',
    collapsedSections: [],
    sections,
    items,
  };
}
