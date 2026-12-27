# TickerVault — Unlimited TradingView Watchlists

A fast, free cloud-synced web app for tracking unlimited tickers across unlimited watchlists and collapsible sections, launching directly into your TradingView chart (`https://www.tradingview.com/chart/?symbol=...`) with zero symbol limits.

- **Live Web App:** https://tickervault-yawn0.web.app/
- **GitHub Repo:** https://github.com/Yawn0/tickervault

## Quick Start

1. Open https://tickervault-yawn0.web.app/ from any computer or phone.
2. Click **Sign in to Cloud Sync** with your Google account so all watchlists sync in real time across devices via Firebase Cloud Firestore (free Spark plan).
3. Click **Import from TradingView** to bring over your existing watchlist from your TradingView tab.

## Importing Your Existing TradingView Watchlist

Works on both **Free** and **Paid** TradingView plans (even when TradingView's Export button is locked):

> **Important:** Make sure **all sections (groups) in your TradingView watchlist are expanded (open)** before running the extractor script. TradingView unmounts ticker rows inside collapsed sections from the DOM — collapsed sections will import empty unless expanded first. *(The script also attempts to auto-expand collapsed sections and warns you if any remained collapsed.)*

1. In TickerVault, click **Import from TradingView → Copy Extractor Script**.
2. Open your watchlist on `https://www.tradingview.com/chart/` and **expand every section**.
3. Press **F12** → **Console**, paste (**Ctrl+V**), and press **Enter** *(type `allow pasting` first if Chrome/Edge prompts you)*.
4. Switch back to TickerVault, paste (**Ctrl+V**) into the import box, check the live per-section breakdown, and click **Import**.

You can also import TradingView `.txt` exports (`###Section,NASDAQ:AAPL,BINANCE:BTCUSDT`), plain ticker lists, or TradingView chart URLs under the **Paste Tickers / .txt** tab.

## Features

- **Unlimited tickers, watchlists, and sections** — synced in real time across desktop and mobile via Firebase Auth (Google Sign-In) + Cloud Firestore (`eur3`, owner-only security rules in `firestore.rules`), with automatic `localStorage` caching.
- **Live ticker info on every row** — automatic free quotes (Last Price, color-coded Daily % Change, Day Low–High range bar, hover breakdown, and 60s auto-refresh / `R` shortcut) from Binance, Biquote, and Frankfurter, plus optional free Finnhub / Twelve Data API keys in Settings (stored locally in your browser only) for full US & European inline coverage.
- **3 view modes + closable sidebar (`[`)** — **Direct Launch** (1-click open on TradingView), **Split Chart** (`P`, live TradingView chart + notes), and **Live Quotes** (official TradingView Market Quotes table with live Price, Chg, Chg%, Open, High, Low across 100% of global exchanges including Milan & Euronext).
- **Direct TradingView launch** — click any ticker (or press `Enter`) to open `https://www.tradingview.com/chart/?symbol=EXCHANGE%3ASYMBOL` (supports custom saved chart layout URLs, optional default timeframe, and reusing a single TradingView tab vs. opening new tabs).
- **TradingView-compatible organization** — 7 color flags (`1`–`7`, `0` to clear), collapsible sections, drag-and-drop reordering across sections and watchlists, notes, tags, instant search (`/`), and TradingView `.txt` / JSON backup export.
- **Installable mobile & desktop PWA** — add TickerVault to your home screen on Android (Chrome **Install app**) or iPhone/iPad (Safari **Share → Add to Home Screen**) for full-screen standalone launch, app shortcuts (**All Tickers**, **Live Quotes**), and offline app-shell caching.

## Deployment (Firebase Hosting)

TickerVault runs on Firebase's free **Spark plan** with zero backend server:

```bash
npx -y firebase-tools@latest deploy --only hosting
```

To test locally using the Firebase Hosting emulator:

```bash
npx -y firebase-tools@latest emulators:start --only hosting
```
