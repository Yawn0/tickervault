@echo off
title TickerVault - Unlimited TradingView Watchlists
cd /d "%~dp0"
where python >nul 2>&1
if %errorlevel%==0 (
  python server.py --open
) else (
  py server.py --open
)
pause
