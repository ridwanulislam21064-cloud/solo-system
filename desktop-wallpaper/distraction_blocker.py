"""Pillar 2: Optional User-Configurable Windows Distraction Blocker.
- Disabled by default until toggled ON in Settings.
- While Penalty Zone is active AND enabled:
  - Terminates user-listed distracting .exe processes (never system-critical processes).
  - Blocks user-listed domains via delimited markers in Windows hosts file (when permitted).
- Cleanly restores everything automatically when Penalty Zone finishes, toggle is OFF, or app exits.
"""

import logging
import os
import re
import threading
import time
from pathlib import Path

import psutil

logger = logging.getLogger("system_wallpaper.blocker")

HOSTS_PATH = Path(r"C:\Windows\System32\drivers\etc\hosts")
MARKER_BEGIN = "# BEGIN SOLO_LEVELING_SYSTEM_BLOCK"
MARKER_END = "# END SOLO_LEVELING_SYSTEM_BLOCK"

PROTECTED_PROCESSES = {
    "system",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "services.exe",
    "lsass.exe",
    "winlogon.exe",
    "svchost.exe",
    "dwm.exe",
    "explorer.exe",
    "taskmgr.exe",
    "python.exe",
    "pythonw.exe",
    "msedgewebview2.exe",
    "conhost.exe",
    "cmd.exe",
    "powershell.exe",
}


class DistractionBlocker:
    def __init__(self):
        self._lock = threading.Lock()
        self._enabled = False
        self._penalty_active = False
        self._blocked_processes: set[str] = set()
        self._blocked_domains: list[str] = []
        self._hosts_written = False
        self._stop_event = threading.Event()
        self._thread = None

    def has_hosts_permission(self) -> bool:
        try:
            return os.access(str(HOSTS_PATH), os.W_OK)
        except Exception:
            return False

    def update(self, penalty_active: bool, config: dict | None = None):
        with self._lock:
            self._penalty_active = bool(penalty_active)
            if isinstance(config, dict):
                self._enabled = bool(config.get("enabled", False))
                raw_procs = config.get("blockedProcesses") or []
                self._blocked_processes = {
                    str(p).strip().lower()
                    for p in raw_procs
                    if str(p).strip() and str(p).strip().lower() not in PROTECTED_PROCESSES
                }
                raw_domains = config.get("blockedDomains") or []
                clean_domains = []
                for d in raw_domains:
                    dom = re.sub(r"^https?://", "", str(d).strip().lower()).split("/")[0]
                    if dom and re.match(r"^[a-z0-9.-]+\.[a-z]{2,}$", dom):
                        clean_domains.append(dom)
                self._blocked_domains = sorted(set(clean_domains))

            should_block = self._penalty_active and self._enabled

        if should_block:
            self._engage_blocking()
        else:
            self.restore_all()

    def _engage_blocking(self):
        self._apply_hosts_block()
        if not self._thread or not self._thread.is_alive():
            self._stop_event.clear()
            self._thread = threading.Thread(
                target=self._process_watch_loop,
                name="SystemDistractionBlocker",
                daemon=True,
            )
            self._thread.start()
            logger.info("Distraction blocker engaged (procs=%s, domains=%s)", self._blocked_processes, self._blocked_domains)

    def _process_watch_loop(self):
        while not self._stop_event.is_set():
            with self._lock:
                active = self._penalty_active and self._enabled
                targets = set(self._blocked_processes)
            if not active:
                break
            if targets:
                for proc in psutil.process_iter(["pid", "name"]):
                    try:
                        pname = (proc.info.get("name") or "").lower()
                        if pname in targets and pname not in PROTECTED_PROCESSES:
                            proc.terminate()
                            logger.info("Terminated distracted process during Penalty Zone: %s", pname)
                    except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
                        pass
            self._stop_event.wait(3.0)

    def _strip_our_hosts_section(self, content: str) -> str:
        pattern = re.compile(
            rf"\r?\n?{re.escape(MARKER_BEGIN)}.*?{re.escape(MARKER_END)}\r?\n?",
            re.DOTALL,
        )
        return re.sub(pattern, "\n", content).rstrip() + "\n"

    def _apply_hosts_block(self):
        with self._lock:
            domains = list(self._blocked_domains)
        if not domains:
            return
        try:
            existing = HOSTS_PATH.read_text(encoding="utf-8", errors="ignore")
            cleaned = self._strip_our_hosts_section(existing)
            lines = [MARKER_BEGIN]
            for dom in domains:
                lines.append(f"127.0.0.1 {dom}")
                if not dom.startswith("www."):
                    lines.append(f"127.0.0.1 www.{dom}")
            lines.append(MARKER_END)
            updated = cleaned + "\n" + "\n".join(lines) + "\n"
            HOSTS_PATH.write_text(updated, encoding="utf-8")
            self._hosts_written = True
            logger.info("Applied hosts file block for %d domain(s).", len(domains))
        except PermissionError:
            logger.info(
                "Hosts file write skipped (standard user permissions). Process blocking remains active; run as Admin to enable hosts blocking."
            )
        except OSError as exc:
            logger.warning("Could not update hosts file: %s", exc)

    def restore_all(self):
        self._stop_event.set()
        try:
            if HOSTS_PATH.exists():
                existing = HOSTS_PATH.read_text(encoding="utf-8", errors="ignore")
                if MARKER_BEGIN in existing:
                    cleaned = self._strip_our_hosts_section(existing)
                    HOSTS_PATH.write_text(cleaned, encoding="utf-8")
                    logger.info("Cleanly restored hosts file entries.")
        except PermissionError:
            if self._hosts_written:
                logger.warning("Permission denied while restoring hosts file.")
        except OSError as exc:
            logger.warning("Error restoring hosts file: %s", exc)
        finally:
            self._hosts_written = False
