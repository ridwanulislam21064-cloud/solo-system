"""
THE SYSTEM — PC Total Lockdown Daemon (http://127.0.0.1:47821)
Loopback-only HTTP API + Allowlist Proxy (127.0.0.1:8899) + Low-CPU GUI Process Guard.
Pure Python 3 standard library.
"""
from __future__ import annotations

import atexit
import collections
import ctypes
import datetime
import http.server
import json
import os
import signal
import socketserver
import sys
import threading
import time
from pathlib import Path
from typing import Deque, Dict, Optional, Set

from process_guard import ProcessGuard, build_allowed_processes
from proxy_manager import (
    PROXY_ADDRESS,
    AllowlistProxyServer,
    WindowsProxyManager,
    build_allowed_domains,
)

SERVICE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = SERVICE_DIR / "lockdown-config.json"
BACKUP_PATH = SERVICE_DIR / "proxy_backup.json"
RECENT_LOG_PATH = SERVICE_DIR / "blocked_recent.log"
OVERRIDE_FLAG_PATH = SERVICE_DIR / "emergency_override.json"

API_HOST = "127.0.0.1"
API_PORT = 47821
MAX_RECENT_ENTRIES = 50


def _iso_now() -> str:
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


class LockdownController:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.proxy_mgr = WindowsProxyManager(BACKUP_PATH)
        self.config: dict = self._load_config()
        self.flags: dict = dict(self.config.get("flags") or {})

        self.lockdown_enabled: bool = False
        self.penalty_active: bool = False
        self.dry_run_until: float = 0.0

        self._recent_log: Deque[str] = collections.deque(maxlen=MAX_RECENT_ENTRIES)
        self._recent_apps: Deque[dict] = collections.deque(maxlen=25)
        self._recent_domains: Deque[dict] = collections.deque(maxlen=25)
        self._upgrade_activity: Deque[dict] = collections.deque(maxlen=20)
        self._watched_mtimes: Dict[str, float] = self._snapshot_watched_files()
        self._ignore_config_mtime_until: float = 0.0

        self.proxy_server = AllowlistProxyServer(
            get_allowed_domains=self.get_allowed_domains,
            on_domain_blocked=self._record_blocked_domain,
        )
        self.process_guard = ProcessGuard(
            get_allowed_processes=self.get_allowed_processes,
            on_app_blocked=self._record_blocked_app,
            poll_interval_sec=1.75,
        )

        self._shutdown_event = threading.Event()
        self._monitor_thread = threading.Thread(target=self._background_monitor, name="LockdownMonitor", daemon=True)

        # Startup crash recovery check: restore leftover proxy backup if inactive
        if self.proxy_mgr.startup_recovery_check(PROXY_ADDRESS):
            self._append_log("RECOVERY", "Restored leftover Windows proxy backup on startup.")

    def start_background_tasks(self) -> None:
        self._monitor_thread.start()

    def _load_config(self) -> dict:
        try:
            return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {"flags": {}, "processes": {}, "domains": {}}

    def _snapshot_watched_files(self) -> Dict[str, float]:
        snap: Dict[str, float] = {}
        for path in [CONFIG_PATH, *SERVICE_DIR.glob("*.py")]:
            try:
                snap[path.name] = path.stat().st_mtime
            except OSError:
                pass
        return snap

    def _append_log(self, kind: str, detail: str) -> None:
        entry = f"[{_iso_now()}] [{kind}] {detail}"
        with self._lock:
            self._recent_log.append(entry)
            try:
                RECENT_LOG_PATH.write_text("\n".join(self._recent_log) + "\n", encoding="utf-8")
            except OSError:
                pass

    def _record_blocked_app(self, app_name: str, action: str) -> None:
        now_str = _iso_now()
        with self._lock:
            self._recent_apps.appendleft({"name": app_name, "action": action, "time": now_str})
        self._append_log("BLOCKED_APP", f"{app_name} ({action})")

    def _record_blocked_domain(self, domain: str) -> None:
        now_str = _iso_now()
        with self._lock:
            if self._recent_domains and self._recent_domains[0]["domain"] == domain:
                self._recent_domains[0]["time"] = now_str
                self._recent_domains[0]["count"] = self._recent_domains[0].get("count", 1) + 1
            else:
                self._recent_domains.appendleft({"domain": domain, "time": now_str, "count": 1})
        self._append_log("BLOCKED_DOMAIN", domain)

    def get_allowed_domains(self) -> Set[str]:
        with self._lock:
            return build_allowed_domains(self.config, self.flags)

    def get_allowed_processes(self) -> Set[str]:
        with self._lock:
            return build_allowed_processes(self.config, self.flags)

    def is_dry_run_active(self) -> bool:
        return time.time() < self.dry_run_until

    def dry_run_remaining(self) -> int:
        return max(0, int(round(self.dry_run_until - time.time())))

    def is_effective_active(self) -> bool:
        return (self.lockdown_enabled and self.penalty_active) or self.is_dry_run_active()

    def _apply_enforcement_state(self) -> None:
        with self._lock:
            should_engage = self.is_effective_active()
            if should_engage:
                if not self.proxy_server.is_running:
                    self.proxy_server.start()
                self.proxy_mgr.backup_and_enable(PROXY_ADDRESS)
                if not self.process_guard.is_running:
                    self.process_guard.start()
            else:
                if self.process_guard.is_running:
                    self.process_guard.stop()
                self.proxy_mgr.restore_from_backup(PROXY_ADDRESS)
                if self.proxy_server.is_running:
                    self.proxy_server.stop()

    def sync_from_client(self, payload: dict) -> dict:
        with self._lock:
            incoming_penalty = bool(payload.get("penaltyActive", self.penalty_active))
            incoming_enabled = bool(payload.get("lockdownEnabled", self.lockdown_enabled))

            # Anti-bypass lock: cannot toggle Total Lockdown OFF via UI while a real Penalty Zone is active
            if self.penalty_active and self.lockdown_enabled and incoming_penalty and not incoming_enabled:
                incoming_enabled = True

            self.penalty_active = incoming_penalty
            self.lockdown_enabled = incoming_enabled

            incoming_flags = payload.get("flags")
            if isinstance(incoming_flags, dict):
                changed = False
                for key in (
                    "allowProductivityAndPdf",
                    "allowUpgradeTools",
                    "allowGmailAndClassroom",
                    "allowGitHub",
                    "allowAndroidBuildTools",
                    "allowAndroidBuildDomains",
                ):
                    if key in incoming_flags:
                        val = bool(incoming_flags[key])
                        if self.flags.get(key) != val:
                            self.flags[key] = val
                            changed = True
                if "allowAndroidBuildTools" in incoming_flags and "allowAndroidBuildDomains" not in incoming_flags:
                    self.flags["allowAndroidBuildDomains"] = bool(incoming_flags["allowAndroidBuildTools"])
                    changed = True

                if changed:
                    self.config["flags"] = dict(self.flags)
                    try:
                        self._ignore_config_mtime_until = time.time() + 2.5
                        CONFIG_PATH.write_text(json.dumps(self.config, indent=2), encoding="utf-8")
                        self._watched_mtimes[CONFIG_PATH.name] = CONFIG_PATH.stat().st_mtime
                    except OSError:
                        pass

            self._apply_enforcement_state()
            return self.get_status()

    def start_dry_run(self, seconds: int = 10) -> dict:
        clamped = max(5, min(30, int(seconds or 10)))
        with self._lock:
            self.dry_run_until = time.time() + clamped
            self._append_log("DRY_RUN", f"Started {clamped}s Total Lockdown dry-run test.")
            self._apply_enforcement_state()
            return self.get_status()

    def read_emergency_override(self) -> Optional[dict]:
        if not OVERRIDE_FLAG_PATH.exists():
            return None
        try:
            data = json.loads(OVERRIDE_FLAG_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict) and not data.get("acknowledged", False):
                return data
        except Exception:
            return None
        return None

    def ack_emergency_override(self) -> dict:
        if OVERRIDE_FLAG_PATH.exists():
            try:
                data = json.loads(OVERRIDE_FLAG_PATH.read_text(encoding="utf-8"))
                data["acknowledged"] = True
                OVERRIDE_FLAG_PATH.write_text(json.dumps(data, indent=2), encoding="utf-8")
            except Exception:
                try:
                    OVERRIDE_FLAG_PATH.unlink(missing_ok=True)
                except OSError:
                    pass
        return {"ok": True}

    def get_status(self) -> dict:
        with self._lock:
            dry_active = self.is_dry_run_active()
            eff_active = self.is_effective_active()
            return {
                "online": True,
                "pid": os.getpid(),
                "lockdownEnabled": self.lockdown_enabled,
                "penaltyActive": self.penalty_active,
                "dryRunActive": dry_active,
                "dryRunRemainingSeconds": self.dry_run_remaining(),
                "effectiveActive": eff_active,
                "proxyRunning": self.proxy_server.is_running,
                "proxyAddress": PROXY_ADDRESS,
                "flags": dict(self.flags),
                "recentBlockedApps": list(self._recent_apps),
                "recentBlockedDomains": list(self._recent_domains),
                "emergencyOverride": self.read_emergency_override(),
                "upgradeActivity": list(self._upgrade_activity),
            }

    def _background_monitor(self) -> None:
        while not self._shutdown_event.is_set():
            try:
                with self._lock:
                    # 1. Auto-expire dry-run timer & restore proxy immediately
                    if self.dry_run_until > 0 and time.time() >= self.dry_run_until:
                        self.dry_run_until = 0.0
                        self._append_log("DRY_RUN", "Dry-run completed. Restoring original proxy & apps.")
                        self._apply_enforcement_state()

                    # 2. Reload config & detect [UPGRADE ACTIVITY DETECTED] during active Penalty Zone
                    now_snap = self._snapshot_watched_files()
                    for fname, mtime in now_snap.items():
                        prev = self._watched_mtimes.get(fname)
                        if prev is not None and mtime != prev:
                            if fname == CONFIG_PATH.name:
                                self.config = self._load_config()
                                if time.time() <= self._ignore_config_mtime_until:
                                    self._watched_mtimes[fname] = mtime
                                    continue
                                self.flags.update(self.config.get("flags") or {})
                            if self.is_effective_active():
                                entry = {
                                    "tag": "[UPGRADE ACTIVITY DETECTED]",
                                    "file": fname,
                                    "time": _iso_now(),
                                }
                                self._upgrade_activity.appendleft(entry)
                                self._append_log("UPGRADE_ACTIVITY", f"[UPGRADE ACTIVITY DETECTED] {fname} modified.")
                            self._watched_mtimes[fname] = mtime
            except Exception:
                pass
            self._shutdown_event.wait(1.0)

    def cleanup(self) -> None:
        self._shutdown_event.set()
        with self._lock:
            self.dry_run_until = 0.0
            self.penalty_active = False
            self.process_guard.stop()
            self.proxy_mgr.restore_from_backup(PROXY_ADDRESS)
            self.proxy_server.stop()


class _ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def create_api_server(controller: LockdownController, shutdown_cb) -> _ThreadedHTTPServer:
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format, *args):  # noqa: A002
            return  # Keep console clean & low overhead

        def _send_cors_headers(self) -> None:
            origin = self.headers.get("Origin", "*")
            allowed_origin = (
                origin
                if origin in ("null", "*")
                or origin.startswith("http://127.0.0.1")
                or origin.startswith("http://localhost")
                or origin.startswith("file://")
                else "*"
            )
            self.send_header("Access-Control-Allow-Origin", allowed_origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")

        def _send_json(self, code: int, data: dict) -> None:
            body = json.dumps(data).encode("utf-8")
            self.send_response(code)
            self._send_cors_headers()
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _read_json(self) -> dict:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if length <= 0:
                return {}
            raw = self.rfile.read(min(length, 262144))
            try:
                data = json.loads(raw.decode("utf-8"))
                return data if isinstance(data, dict) else {}
            except Exception:
                return {}

        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(204)
            self._send_cors_headers()
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            if self.path.split("?", 1)[0] == "/status":
                self._send_json(200, controller.get_status())
            else:
                self._send_json(404, {"error": "Not found"})

        def do_POST(self) -> None:  # noqa: N802
            route = self.path.split("?", 1)[0]
            payload = self._read_json()
            if route == "/sync":
                self._send_json(200, controller.sync_from_client(payload))
            elif route == "/dry-run":
                seconds = payload.get("seconds", 10)
                self._send_json(200, controller.start_dry_run(seconds))
            elif route == "/ack-override":
                self._send_json(200, controller.ack_emergency_override())
            elif route == "/shutdown":
                self._send_json(200, {"ok": True, "stopping": True})
                threading.Thread(target=shutdown_cb, daemon=True).start()
            else:
                self._send_json(404, {"error": "Not found"})

    return _ThreadedHTTPServer((API_HOST, API_PORT), Handler)


def main() -> None:
    controller = LockdownController()
    controller.start_background_tasks()

    server_ref: list[Optional[_ThreadedHTTPServer]] = [None]
    cleaned_up = threading.Event()

    def _graceful_shutdown(*_args) -> None:
        if cleaned_up.is_set():
            return
        cleaned_up.set()
        controller.cleanup()
        srv = server_ref[0]
        if srv is not None:
            try:
                srv.shutdown()
                srv.server_close()
            except Exception:
                pass

    atexit.register(_graceful_shutdown)
    signal.signal(signal.SIGINT, lambda *_: _graceful_shutdown())
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, lambda *_: _graceful_shutdown())

    # Windows console close / logoff handler to guarantee proxy restoration
    ctrl_handler_ref = None
    if os.name == "nt":
        try:
            CTRL_HANDLER_TYPE = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_uint)

            def _win_ctrl_handler(_ctrl_type: int) -> bool:
                _graceful_shutdown()
                return False

            ctrl_handler_ref = CTRL_HANDLER_TYPE(_win_ctrl_handler)
            ctypes.windll.kernel32.SetConsoleCtrlHandler(ctrl_handler_ref, True)
        except Exception:
            pass

    server = create_api_server(controller, _graceful_shutdown)
    server_ref[0] = server
    print(f"THE SYSTEM — PC Total Lockdown Daemon listening on http://{API_HOST}:{API_PORT}")
    print(f"Allowlist Proxy endpoint (engaged on Penalty / Dry-Run): {PROXY_ADDRESS}")
    print("Press Ctrl+C or run Desktop\\EMERGENCY_UNLOCK.bat to stop cleanly.")
    try:
        server.serve_forever()
    finally:
        _graceful_shutdown()
        _ = ctrl_handler_ref  # keep reference alive until exit


if __name__ == "__main__":
    main()
