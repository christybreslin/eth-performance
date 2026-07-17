#!/usr/bin/env python3
"""Static file server with caching disabled — plain `python3 -m http.server`
leaves caching up to the browser's heuristics, which can serve a stale
app.js/index.html/CSVs indefinitely after a deploy. This sends
Cache-Control: no-store on every response so reloads always fetch fresh.

Usage: python3 serve.py [port]   (default port 8000)
"""
import http.server
import sys

class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    http.server.test(HandlerClass=NoCacheHandler, port=port)
