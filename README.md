# TickerVault — Unlimited TradingView Watchlists

A fast local web app for tracking unlimited tickers across unlimited watchlists and collapsible sections, launching directly into your TradingView chart (`https://www.tradingview.com/chart/?symbol=...`) with zero symbol limits.

## Quick Start

1. Double-click `start.bat` (or run `python server.py --open` in this folder).
2. The app opens in your default browser at `http://127.0.0.1:8765/` — using the same browser where you're already signed into TradingView.
3. Click **Import from TradingView** to copy your existing watchlist from your open TradingView tab in one step (works on both Free and Paid TradingView plans).

## Features

- **Unlimited tickers, watchlists, and sections** — saved locally to `data/watchlists.json` (with rolling backups in `data/watchlists.backup.json` and `localStorage` fallback).
- **Direct TradingView launch** — click any ticker (or press `Enter`) to open `https://www.tradingview.com/chart/?symbol=EXCHANGE%3ASYMBOL` (supports custom saved chart layout URLs, optional default timeframe, and reusing a single TradingView tab vs. opening new tabs).
- **Optional Split Chart Preview** — toggle **Split Preview** to inspect live TradingView charts inside the app while flipping through symbols with `↑`/`↓`, then jump to full TradingView with one click.
- **TradingView-compatible organization** — 7 color flags, collapsible sections, drag-and-drop reordering, notes, tags, instant search, and `.txt` export/import compatible with TradingView's watchlist format.
