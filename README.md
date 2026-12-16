# TickerVault — Unlimited TradingView Watchlists

A fast web app for tracking unlimited tickers across unlimited watchlists and collapsible sections, launching directly into your TradingView chart (`https://www.tradingview.com/chart/?symbol=...`) with zero symbol limits and real-time Google Cloud sync across all devices.

- **Live Web App:** https://tickervault-yawn0.web.app/
- **GitHub Repo:** https://github.com/Yawn0/tickervault

## Quick Start

### Use Online (Any Device)
1. Open https://tickervault-yawn0.web.app/ on any computer or phone.
2. Click **Sign in to Cloud Sync** with your Google account so all watchlists sync in real time via Firebase Cloud Firestore.
3. Click **Import from TradingView** to pull in your existing watchlist (with exact exchanges, sections, descriptions, flags, and layout URL) from your TradingView tab — works on both Free and Paid TradingView plans.

### Run Locally (Optional)
1. Double-click `start.bat` (or run `python server.py --open`).
2. Opens at `http://localhost:8765/` and also mirrors watchlists to `data/watchlists.json`.

## Features

- **Unlimited tickers, watchlists, and sections** — synced in real time across desktop & mobile via Firebase Auth (Google Sign-In) + Cloud Firestore (`eur3`), with automatic `localStorage` fallback.
- **Direct TradingView launch** — click any ticker (or press `Enter`) to open `https://www.tradingview.com/chart/?symbol=EXCHANGE%3ASYMBOL` (supports custom saved chart layout URLs, optional default timeframe, and reusing a single TradingView tab vs. opening new tabs).
- **Optional Split Chart Preview** — toggle **Split Chart** to inspect live TradingView charts inside the app while stepping through symbols with `↑`/`↓`.
- **TradingView-compatible organization** — 7 color flags, collapsible sections, drag-and-drop reordering across sections and watchlists, notes, tags, instant search, and `.txt` export/import compatible with TradingView's format.
