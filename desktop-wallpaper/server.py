"""Lightweight local HTTP server for serving web-core/dist to the native WebView2 host."""

import functools
import http.server
import logging
import mimetypes
import socketserver
import threading
from pathlib import Path

logger = logging.getLogger("system_wallpaper.server")

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 47821

# Ensure modern web MIME types on Windows
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")


class _NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, must-revalidate")
        super().end_headers()

    def log_message(self, format, *args):
        logger.debug("HTTP %s - %s", self.address_string(), format % args)


class _ReusableThreadingTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


class LocalAssetServer:
    def __init__(self, root_dir: Path, host: str = DEFAULT_HOST, port: int = DEFAULT_PORT):
        self.root_dir = Path(root_dir).resolve()
        self.host = host
        self.port = port
        self._httpd = None
        self._thread = None

    @property
    def url(self) -> str:
        return f"http://{self.host}:{self.port}/index.html"

    def start(self) -> str:
        if not self.root_dir.exists():
            raise FileNotFoundError(f"Built web-core directory not found: {self.root_dir}")

        handler_cls = functools.partial(_NoCacheHandler, directory=str(self.root_dir))
        self._httpd = _ReusableThreadingTCPServer((self.host, self.port), handler_cls)
        self._thread = threading.Thread(
            target=self._httpd.serve_forever,
            name="SystemWallpaperHTTP",
            daemon=True,
        )
        self._thread.start()
        logger.info("Local asset server listening at %s (root=%s)", self.url, self.root_dir)
        return self.url

    def stop(self):
        if self._httpd:
            try:
                self._httpd.shutdown()
                self._httpd.server_close()
            except Exception:
                pass
            self._httpd = None
