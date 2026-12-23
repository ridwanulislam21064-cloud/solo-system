"""
Website Lockdown Proxy (127.0.0.1:8899) & Windows Registry Proxy Backup/Restore.
Pure Python 3 standard library. Does NOT modify Windows hosts file.
"""
from __future__ import annotations

import ctypes
import json
import select
import socket
import socketserver
import threading
import time
from pathlib import Path
from typing import Callable, Iterable, Optional, Set, Tuple
from urllib.parse import urlsplit

try:
    import winreg
except ImportError:  # pragma: no cover
    winreg = None

INTERNET_SETTINGS_SUBKEY = r"Software\Microsoft\Windows\CurrentVersion\Internet Settings"
PROXY_HOST = "127.0.0.1"
PROXY_PORT = 8899
PROXY_ADDRESS = f"{PROXY_HOST}:{PROXY_PORT}"
PROXY_OVERRIDE = "localhost;127.0.0.1;<local>"

INTERNET_OPTION_SETTINGS_CHANGED = 39
INTERNET_OPTION_REFRESH = 37

BLOCKED_HTML = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>[SYSTEM PENALTY ZONE] Access Blocked</title>
<style>
  body {
    margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
    background: radial-gradient(circle at center, #4a040b 0%, #090103 78%);
    color: #fee2e2; font-family: 'Segoe UI', system-ui, sans-serif; padding: 24px;
  }
  .box {
    max-width: 600px; width: 100%; border: 2px solid #ef4444; background: rgba(18, 3, 6, 0.94);
    box-shadow: 0 0 50px rgba(239, 68, 68, 0.55); padding: 28px 30px; text-align: center;
  }
  .tag { font-size: 11px; letter-spacing: 0.28em; color: #fca5a5; font-weight: 800; margin-bottom: 10px; }
  h1 { margin: 0 0 12px; font-size: 22px; letter-spacing: 0.14em; color: #fff; text-shadow: 0 0 14px #ef4444; }
  p { margin: 0 0 14px; font-size: 14px; line-height: 1.55; color: #fecaca; }
  .host { display: inline-block; padding: 4px 10px; border: 1px solid rgba(239,68,68,0.6); background: rgba(80,10,14,0.6); font-family: Consolas, monospace; font-size: 13px; color: #fca5a5; }
</style>
</head>
<body>
  <div class="box">
    <div class="tag">! TOTAL LOCKDOWN ENGAGED !</div>
    <h1>[SYSTEM PENALTY ZONE]</h1>
    <p>Access blocked until Penalty Quest is complete. Only Gemini, Google Docs/Sheets/Drive, PDFs, and System Upgrade endpoints are permitted.</p>
    <div class="host">BLOCKED: {host}</div>
  </div>
</body>
</html>
"""


def normalize_host(raw_host: str) -> str:
    host = (raw_host or "").strip().lower()
    if not host:
        return ""
    if host.startswith("["):
        end = host.find("]")
        if end != -1:
            host = host[1:end]
    elif ":" in host:
        host = host.split(":", 1)[0]
    return host.rstrip(".")


def build_allowed_domains(config: dict, flags: Optional[dict] = None) -> Set[str]:
    cfg_flags = dict(config.get("flags") or {})
    if flags:
        cfg_flags.update(flags)

    domains_cfg = config.get("domains") or {}
    allowed: Set[str] = set()

    def _add(items: Iterable[str]) -> None:
        for item in items or []:
            cleaned = normalize_host(str(item))
            if cleaned:
                allowed.add(cleaned)

    # Always active: Gemini & Core Google Auth/CDN Assets
    _add(domains_cfg.get("geminiCore", []))

    if cfg_flags.get("allowProductivityAndPdf", True):
        _add(domains_cfg.get("productivityAndPdf", []))

    if cfg_flags.get("allowUpgradeTools", True):
        _add(domains_cfg.get("systemUpgrade", []))

    optional = domains_cfg.get("optional") or {}
    if cfg_flags.get("allowGmailAndClassroom", False):
        _add(optional.get("gmailAndClassroom", []))

    if cfg_flags.get("allowGitHub", False):
        _add(optional.get("github", []))

    if cfg_flags.get("allowAndroidBuildDomains", False) or cfg_flags.get("allowAndroidBuildTools", False):
        _add(optional.get("androidBuild", []))

    # Never allow root google.com wildcard search
    allowed.discard("google.com")
    return allowed


def is_domain_allowed(raw_host: str, allowed_domains: Set[str]) -> bool:
    host = normalize_host(raw_host)
    if not host:
        return False
    if host in ("localhost", "127.0.0.1", "::1"):
        return True
    if host == "google.com":
        return False
    for domain in allowed_domains:
        if host == domain or host.endswith("." + domain):
            return True
    return False


class RegistryBackend:
    """Thin abstraction over HKCU Internet Settings for real registry use & isolated testing."""

    def read_proxy_settings(self) -> dict:
        if winreg is None:
            return {
                "ProxyEnable": 0,
                "ProxyServer": "",
                "ProxyOverride": "",
                "existed": {"ProxyEnable": False, "ProxyServer": False, "ProxyOverride": False},
            }

        result = {
            "ProxyEnable": 0,
            "ProxyServer": "",
            "ProxyOverride": "",
            "existed": {"ProxyEnable": False, "ProxyServer": False, "ProxyOverride": False},
        }
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, INTERNET_SETTINGS_SUBKEY, 0, winreg.KEY_READ) as key:
            for name in ("ProxyEnable", "ProxyServer", "ProxyOverride"):
                try:
                    val, _ = winreg.QueryValueEx(key, name)
                    result[name] = val
                    result["existed"][name] = True
                except FileNotFoundError:
                    result["existed"][name] = False
        return result

    def write_proxy_settings(self, settings: dict) -> None:
        if winreg is None:
            return
        existed = settings.get("existed") or {}
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, INTERNET_SETTINGS_SUBKEY, 0, winreg.KEY_SET_VALUE) as key:
            if existed.get("ProxyEnable", True):
                winreg.SetValueEx(key, "ProxyEnable", 0, winreg.REG_DWORD, int(settings.get("ProxyEnable", 0)))
            else:
                self._delete_value_safe(key, "ProxyEnable")

            if existed.get("ProxyServer", True) and settings.get("ProxyServer") is not None:
                winreg.SetValueEx(key, "ProxyServer", 0, winreg.REG_SZ, str(settings.get("ProxyServer", "")))
            else:
                self._delete_value_safe(key, "ProxyServer")

            if existed.get("ProxyOverride", True) and settings.get("ProxyOverride") is not None:
                winreg.SetValueEx(key, "ProxyOverride", 0, winreg.REG_SZ, str(settings.get("ProxyOverride", "")))
            else:
                self._delete_value_safe(key, "ProxyOverride")
        self.notify_wininet()

    @staticmethod
    def _delete_value_safe(key, name: str) -> None:
        try:
            winreg.DeleteValue(key, name)
        except FileNotFoundError:
            pass

    @staticmethod
    def notify_wininet() -> None:
        try:
            wininet = ctypes.windll.wininet
            wininet.InternetSetOptionW(0, INTERNET_OPTION_SETTINGS_CHANGED, 0, 0)
            wininet.InternetSetOptionW(0, INTERNET_OPTION_REFRESH, 0, 0)
        except Exception:
            pass


class WindowsProxyManager:
    def __init__(self, backup_path: Path, backend: Optional[RegistryBackend] = None):
        self.backup_path = Path(backup_path)
        self.backend = backend or RegistryBackend()
        self._lock = threading.Lock()

    def backup_and_enable(self, proxy_addr: str = PROXY_ADDRESS) -> dict:
        with self._lock:
            current = self.backend.read_proxy_settings()
            if not self.backup_path.exists():
                if str(current.get("ProxyServer", "")).strip() == proxy_addr:
                    # Avoid backing up our own proxy address
                    backup_payload = {
                        "ProxyEnable": 0,
                        "ProxyServer": "",
                        "ProxyOverride": "",
                        "existed": {"ProxyEnable": True, "ProxyServer": False, "ProxyOverride": False},
                        "backedUpAt": time.time(),
                    }
                else:
                    backup_payload = {
                        "ProxyEnable": int(current.get("ProxyEnable", 0)),
                        "ProxyServer": str(current.get("ProxyServer", "")),
                        "ProxyOverride": str(current.get("ProxyOverride", "")),
                        "existed": dict(current.get("existed") or {}),
                        "backedUpAt": time.time(),
                    }
                self.backup_path.parent.mkdir(parents=True, exist_ok=True)
                self.backup_path.write_text(json.dumps(backup_payload, indent=2), encoding="utf-8")

            self.backend.write_proxy_settings(
                {
                    "ProxyEnable": 1,
                    "ProxyServer": proxy_addr,
                    "ProxyOverride": PROXY_OVERRIDE,
                    "existed": {"ProxyEnable": True, "ProxyServer": True, "ProxyOverride": True},
                }
            )
            return self.backend.read_proxy_settings()

    def restore_from_backup(self, proxy_addr: str = PROXY_ADDRESS) -> bool:
        with self._lock:
            restored = False
            if self.backup_path.exists():
                try:
                    data = json.loads(self.backup_path.read_text(encoding="utf-8"))
                    if str(data.get("ProxyServer", "")).strip() == proxy_addr:
                        # Failsafe: backup itself matched daemon proxy -> clear safely
                        data = {
                            "ProxyEnable": 0,
                            "ProxyServer": "",
                            "ProxyOverride": "",
                            "existed": {"ProxyEnable": True, "ProxyServer": False, "ProxyOverride": False},
                        }
                    self.backend.write_proxy_settings(data)
                    restored = True
                finally:
                    try:
                        self.backup_path.unlink(missing_ok=True)
                    except OSError:
                        pass
            else:
                current = self.backend.read_proxy_settings()
                if str(current.get("ProxyServer", "")).strip() == proxy_addr:
                    self.backend.write_proxy_settings(
                        {
                            "ProxyEnable": 0,
                            "ProxyServer": "",
                            "ProxyOverride": "",
                            "existed": {"ProxyEnable": True, "ProxyServer": False, "ProxyOverride": False},
                        }
                    )
                    restored = True
            return restored

    def startup_recovery_check(self, proxy_addr: str = PROXY_ADDRESS) -> bool:
        current = self.backend.read_proxy_settings()
        if self.backup_path.exists() or str(current.get("ProxyServer", "")).strip() == proxy_addr:
            return self.restore_from_backup(proxy_addr)
        return False


class _ThreadedProxyTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


class AllowlistProxyServer:
    """Lightweight local HTTP/HTTPS CONNECT allowlist proxy on 127.0.0.1:8899."""

    def __init__(
        self,
        get_allowed_domains: Callable[[], Set[str]],
        on_domain_blocked: Callable[[str], None],
        host: str = PROXY_HOST,
        port: int = PROXY_PORT,
    ):
        self.host = host
        self.port = port
        self.get_allowed_domains = get_allowed_domains
        self.on_domain_blocked = on_domain_blocked
        self._server: Optional[_ThreadedProxyTCPServer] = None
        self._thread: Optional[threading.Thread] = None
        self._lock = threading.Lock()

    @property
    def is_running(self) -> bool:
        return self._server is not None

    def start(self) -> None:
        with self._lock:
            if self._server is not None:
                return
            parent = self

            class ProxyHandler(socketserver.StreamRequestHandler):
                def handle(self) -> None:
                    self.connection.settimeout(15.0)
                    try:
                        raw_line = self.rfile.readline(65536)
                        if not raw_line:
                            return
                        request_line = raw_line.decode("iso-8859-1", errors="replace").strip()
                        parts = request_line.split()
                        if len(parts) < 2:
                            return
                        method, target = parts[0].upper(), parts[1]
                        version = parts[2] if len(parts) >= 3 else "HTTP/1.1"

                        headers = []
                        host_header = ""
                        content_length = 0
                        while True:
                            line = self.rfile.readline(65536)
                            if not line or line in (b"\r\n", b"\n"):
                                break
                            decoded = line.decode("iso-8859-1", errors="replace")
                            headers.append(decoded)
                            low = decoded.lower()
                            if low.startswith("host:"):
                                host_header = decoded.split(":", 1)[1].strip()
                            elif low.startswith("content-length:"):
                                try:
                                    content_length = max(0, int(decoded.split(":", 1)[1].strip()))
                                except ValueError:
                                    content_length = 0

                        if method == "CONNECT":
                            self._handle_connect(target, parent)
                        else:
                            self._handle_http(method, target, version, headers, host_header, content_length, parent)
                    except (OSError, ConnectionError, TimeoutError):
                        pass

                def _handle_connect(self, target: str, owner: AllowlistProxyServer) -> None:
                    host, port = self._split_host_port(target, 443)
                    allowed = owner.get_allowed_domains()
                    if not is_domain_allowed(host, allowed):
                        owner.on_domain_blocked(normalize_host(host) or target)
                        resp = (
                            "HTTP/1.1 403 Forbidden\r\n"
                            "Content-Type: text/plain; charset=utf-8\r\n"
                            "Connection: close\r\n\r\n"
                            "[SYSTEM PENALTY ZONE] Access blocked until Penalty Quest is complete.\r\n"
                        )
                        self.wfile.write(resp.encode("utf-8"))
                        self.wfile.flush()
                        return

                    upstream = None
                    try:
                        upstream = socket.create_connection((host, port), timeout=10.0)
                        self.wfile.write(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                        self.wfile.flush()
                        self._tunnel(self.connection, upstream)
                    except OSError:
                        try:
                            self.wfile.write(b"HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n")
                            self.wfile.flush()
                        except OSError:
                            pass
                    finally:
                        if upstream is not None:
                            try:
                                upstream.close()
                            except OSError:
                                pass

                def _handle_http(
                    self,
                    method: str,
                    target: str,
                    version: str,
                    headers: list[str],
                    host_header: str,
                    content_length: int,
                    owner: AllowlistProxyServer,
                ) -> None:
                    parsed = urlsplit(target)
                    raw_host = parsed.netloc or host_header
                    host, port = self._split_host_port(raw_host, 80)
                    allowed = owner.get_allowed_domains()

                    if not is_domain_allowed(host, allowed):
                        clean_host = normalize_host(host) or raw_host
                        owner.on_domain_blocked(clean_host)
                        body = BLOCKED_HTML.format(host=clean_host).encode("utf-8")
                        resp = (
                            "HTTP/1.1 403 Forbidden\r\n"
                            "Content-Type: text/html; charset=utf-8\r\n"
                            f"Content-Length: {len(body)}\r\n"
                            "Connection: close\r\n\r\n"
                        ).encode("ascii") + body
                        self.wfile.write(resp)
                        self.wfile.flush()
                        return

                    path = parsed.path or "/"
                    if parsed.query:
                        path = f"{path}?{parsed.query}"

                    body = self.rfile.read(content_length) if content_length > 0 else b""
                    filtered_headers = []
                    for h in headers:
                        low = h.lower()
                        if low.startswith("proxy-connection:") or low.startswith("connection:"):
                            continue
                        filtered_headers.append(h.rstrip("\r\n"))
                    filtered_headers.append("Connection: close")

                    outgoing = f"{method} {path} {version}\r\n" + "\r\n".join(filtered_headers) + "\r\n\r\n"
                    upstream = None
                    try:
                        upstream = socket.create_connection((host, port), timeout=10.0)
                        upstream.sendall(outgoing.encode("iso-8859-1", errors="replace") + body)
                        while True:
                            chunk = upstream.recv(16384)
                            if not chunk:
                                break
                            self.wfile.write(chunk)
                        self.wfile.flush()
                    except OSError:
                        try:
                            self.wfile.write(b"HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n")
                            self.wfile.flush()
                        except OSError:
                            pass
                    finally:
                        if upstream is not None:
                            try:
                                upstream.close()
                            except OSError:
                                pass

                @staticmethod
                def _split_host_port(raw: str, default_port: int) -> Tuple[str, int]:
                    s = (raw or "").strip()
                    if s.startswith("["):
                        end = s.find("]")
                        if end != -1:
                            h = s[1:end]
                            rest = s[end + 1 :]
                            if rest.startswith(":"):
                                try:
                                    return h, int(rest[1:])
                                except ValueError:
                                    return h, default_port
                            return h, default_port
                    if ":" in s:
                        h, p = s.rsplit(":", 1)
                        try:
                            return h, int(p)
                        except ValueError:
                            return h, default_port
                    return s, default_port

                @staticmethod
                def _tunnel(client_sock: socket.socket, upstream_sock: socket.socket) -> None:
                    sockets = [client_sock, upstream_sock]
                    client_sock.setblocking(False)
                    upstream_sock.setblocking(False)
                    while True:
                        readable, _, exceptional = select.select(sockets, [], sockets, 30.0)
                        if exceptional or not readable:
                            break
                        for sock in readable:
                            other = upstream_sock if sock is client_sock else client_sock
                            try:
                                data = sock.recv(32768)
                                if not data:
                                    return
                                other.sendall(data)
                            except OSError:
                                return

            self._server = _ThreadedProxyTCPServer((self.host, self.port), ProxyHandler)
            self._thread = threading.Thread(target=self._server.serve_forever, name="AllowlistProxy", daemon=True)
            self._thread.start()

    def stop(self) -> None:
        with self._lock:
            if self._server is not None:
                try:
                    self._server.shutdown()
                    self._server.server_close()
                except OSError:
                    pass
                self._server = None
                self._thread = None
