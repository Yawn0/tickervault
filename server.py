#!/usr/bin/env python3
"""
TickerVault — Local server with atomic JSON persistence for unlimited TradingView watchlists.
Zero external dependencies (Python 3.9+ standard library only).
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import shutil
import sys
import threading
import webbrowser
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT_DIR / "public"
DATA_DIR = ROOT_DIR / "data"
STATE_FILE = DATA_DIR / "watchlists.json"
BACKUP_FILE = DATA_DIR / "watchlists.backup.json"
MAX_BODY_BYTES = 20 * 1024 * 1024  # 20 MB

_STATE_LOCK = threading.Lock()


def ensure_data_dir() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)


def read_state() -> dict | None:
    with _STATE_LOCK:
        if not STATE_FILE.exists():
            return None
        try:
            with STATE_FILE.open("r", encoding="utf-8") as fh:
                return json.load(fh)
        except (OSError, json.JSONDecodeError):
            if BACKUP_FILE.exists():
                with BACKUP_FILE.open("r", encoding="utf-8") as fh:
                    return json.load(fh)
            raise


def write_state(payload: dict) -> None:
    ensure_data_dir()
    serialized = json.dumps(payload, indent=2, ensure_ascii=False)
    with _STATE_LOCK:
        if STATE_FILE.exists():
            try:
                shutil.copy2(STATE_FILE, BACKUP_FILE)
            except OSError:
                pass
        tmp_file = STATE_FILE.with_suffix(".json.tmp")
        with tmp_file.open("w", encoding="utf-8", newline="\n") as fh:
            fh.write(serialized)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_file, STATE_FILE)


class TickerVaultHandler(SimpleHTTPRequestHandler):
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".svg": "image/svg+xml",
        ".json": "application/json; charset=utf-8",
        ".ico": "image/x-icon",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:
        # Keep console output clean; only log errors or startup info.
        if args and len(args) >= 2 and str(args[1]).startswith(("4", "5")):
            super().log_message(format, *args)

    def _send_json(self, status: int, data: dict) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "storage": str(STATE_FILE),
                    "hasData": STATE_FILE.exists(),
                },
            )
            return

        if parsed.path == "/api/state":
            try:
                state = read_state()
                if state is None:
                    self._send_json(HTTPStatus.OK, {"exists": False, "state": None})
                else:
                    self._send_json(HTTPStatus.OK, {"exists": True, "state": state})
            except Exception as exc:
                self._send_json(
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                    {"error": f"Failed to read watchlists: {exc}"},
                )
            return

        if parsed.path == "/":
            self.path = "/index.html"
        super().do_GET()

    def do_PUT(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path != "/api/state":
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid Content-Length"})
            return

        if length <= 0 or length > MAX_BODY_BYTES:
            self._send_json(
                HTTPStatus.REQUEST_ENTITY_TOO_LARGE if length > MAX_BODY_BYTES else HTTPStatus.BAD_REQUEST,
                {"error": "Invalid payload size"},
            )
            return

        try:
            raw = self.rfile.read(length)
            payload = json.loads(raw.decode("utf-8"))
            if not isinstance(payload, dict) or not isinstance(payload.get("watchlists"), list):
                self._send_json(
                    HTTPStatus.BAD_REQUEST,
                    {"error": "State payload must be an object containing a watchlists list"},
                )
                return
            write_state(payload)
            self._send_json(HTTPStatus.OK, {"ok": True, "savedTo": str(STATE_FILE)})
        except json.JSONDecodeError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": f"Invalid JSON: {exc}"})
        except Exception as exc:
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": f"Failed to save watchlists: {exc}"},
            )


def main() -> int:
    parser = argparse.ArgumentParser(description="Run the TickerVault local web app server.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8765")), help="Port (default: 8765)")
    parser.add_argument("--open", action="store_true", help="Open the app in the default web browser")
    args = parser.parse_args()

    if not PUBLIC_DIR.is_dir():
        print(f"Error: public directory not found at {PUBLIC_DIR}", file=sys.stderr)
        return 1

    mimetypes.init()
    ensure_data_dir()

    try:
        server = ThreadingHTTPServer((args.host, args.port), TickerVaultHandler)
    except OSError as exc:
        print(f"Error: could not bind to http://{args.host}:{args.port} ({exc})", file=sys.stderr)
        return 1

    display_host = "localhost" if args.host in ("127.0.0.1", "0.0.0.0") else args.host
    url = f"http://{display_host}:{args.port}/"
    print(f"TickerVault running at {url}")
    print(f"Watchlists saved to: {STATE_FILE}")
    print("Press Ctrl+C to stop.")

    if args.open:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down TickerVault.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
