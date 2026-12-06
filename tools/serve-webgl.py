#!/usr/bin/env python3
"""Serve the game locally with WebAssembly MIME types. No third-party packages."""
import argparse
import importlib.util
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

ROOT = Path(__file__).resolve().parents[1] / "Builds" / "WebGL"

class GameHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".wasm": "application/wasm", ".data": "application/octet-stream",
                      ".js": "text/javascript; charset=utf-8"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404, "Not found")
        return None

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--host", default="127.0.0.1", help="Default: this computer only")
    parser.add_argument("--open", action="store_true", help="Open the game in the default browser")
    args = parser.parse_args()
    if not (ROOT / "index.html").is_file():
        parser.error("Builds/WebGL/index.html is missing. Restore the supplied build or rebuild in Unity.")
    try:
        spec = importlib.util.spec_from_file_location("prepare_webgl", Path(__file__).with_name("prepare-webgl.py"))
        preparation = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(preparation)
        preparation.prepare(ROOT)
    except (OSError, ValueError, KeyError) as error:
        parser.error(f"Cannot prepare the supplied WebAssembly player: {error}")
    try:
        server = ThreadingHTTPServer((args.host, args.port), partial(GameHandler, directory=str(ROOT)))
    except OSError as error:
        parser.error(f"Cannot start the local server: {error}. Try --port 8001.")
    host = "127.0.0.1" if args.host == "0.0.0.0" else args.host
    url = f"http://{host}:{server.server_port}/"
    print(f"Open {url}\nPress Ctrl+C to stop. Keep this window open while playing.", flush=True)
    if args.open:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()

if __name__ == "__main__":
    main()
