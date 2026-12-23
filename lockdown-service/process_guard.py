"""
Low-CPU Windows GUI Process Guard (pure Python 3 standard library via Win32 ctypes).
Enumerates visible user-space top-level GUI windows every ~1.5-2s while lockdown is active,
attempting graceful WM_CLOSE first and minimizing/warning if an unsaved prompt blocks closure.
"""
from __future__ import annotations

import ctypes
import os
import threading
import time
from ctypes import wintypes
from pathlib import Path
from typing import Callable, Dict, Iterable, Optional, Set, Tuple

WM_CLOSE = 0x0010
SW_MINIMIZE = 6
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000


def normalize_proc_name(name: str) -> str:
    base = Path(str(name or "").strip()).name.lower()
    if base.endswith(".exe"):
        base = base[:-4]
    return base


def build_allowed_processes(config: dict, flags: Optional[dict] = None) -> Set[str]:
    cfg_flags = dict(config.get("flags") or {})
    if flags:
        cfg_flags.update(flags)

    procs_cfg = config.get("processes") or {}
    allowed: Set[str] = set()

    def _add(items: Iterable[str]) -> None:
        for item in items or []:
            cleaned = normalize_proc_name(item)
            if cleaned:
                allowed.add(cleaned)

    # 1. coreProtected (ALWAYS protected — cannot be toggled off)
    _add(procs_cfg.get("coreProtected", []))

    # 2. geminiAllowed (ALWAYS allowed during Penalty Zone)
    gemini_cfg = procs_cfg.get("geminiAllowed") or {}
    _add(gemini_cfg.get("browsers", []))
    _add(gemini_cfg.get("geminiApps", []))

    # 3. productivityAndPdfAllowed (enabled by default)
    if cfg_flags.get("allowProductivityAndPdf", True):
        prod_cfg = procs_cfg.get("productivityAndPdfAllowed") or {}
        _add(prod_cfg.get("pdfReaders", []))
        _add(prod_cfg.get("customOfficeApps", []))

    # 4. systemUpgradeAllowed (enabled by default)
    if cfg_flags.get("allowUpgradeTools", True):
        upg_cfg = procs_cfg.get("systemUpgradeAllowed") or {}
        _add(upg_cfg.get("antigravity", []))
        _add(upg_cfg.get("buildTools", []))
        if cfg_flags.get("allowAndroidBuildTools", False):
            _add(upg_cfg.get("androidBuildTools", []))

    return allowed


def _get_process_basename(pid: int) -> Optional[str]:
    try:
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
        if not handle:
            return None
        try:
            buf_size = wintypes.DWORD(1024)
            buf = ctypes.create_unicode_buffer(1024)
            ok = kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(buf_size))
            if ok and buf.value:
                return Path(buf.value).name
        finally:
            kernel32.CloseHandle(handle)
    except Exception:
        return None
    return None


def enumerate_visible_gui_windows() -> list[Tuple[int, int, str, str]]:
    """Returns list of (hwnd, pid, process_basename, window_title) for visible top-level windows."""
    results: list[Tuple[int, int, str, str]] = []
    if os.name != "nt":
        return results

    user32 = ctypes.windll.user32
    WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def _callback(hwnd, _lparam):
        try:
            if not user32.IsWindowVisible(hwnd):
                return True
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return True
            title_buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, title_buf, length + 1)
            title = title_buf.value.strip()
            if not title:
                return True

            pid = wintypes.DWORD(0)
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            if pid.value <= 4:
                return True

            proc_name = _get_process_basename(pid.value)
            if proc_name:
                results.append((int(hwnd), int(pid.value), proc_name, title))
        except Exception:
            pass
        return True

    try:
        user32.EnumWindows(WNDENUMPROC(_callback), 0)
    except Exception:
        pass
    return results


class ProcessGuard:
    def __init__(
        self,
        get_allowed_processes: Callable[[], Set[str]],
        on_app_blocked: Callable[[str, str], None],
        poll_interval_sec: float = 1.75,
    ):
        self.get_allowed_processes = get_allowed_processes
        self.on_app_blocked = on_app_blocked
        self.poll_interval_sec = poll_interval_sec
        self._stop_event = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self._lock = threading.Lock()
        self._protected_pids: Set[int] = {os.getpid()}
        try:
            self._protected_pids.add(os.getppid())
        except Exception:
            pass
        self._close_attempts: Dict[int, float] = {}

    @property
    def is_running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def start(self) -> None:
        with self._lock:
            if self.is_running:
                return
            self._stop_event.clear()
            self._close_attempts.clear()
            self._thread = threading.Thread(target=self._run_loop, name="ProcessGuard", daemon=True)
            self._thread.start()

    def stop(self) -> None:
        with self._lock:
            self._stop_event.set()
            self._close_attempts.clear()
            self._thread = None

    def _run_loop(self) -> None:
        user32 = ctypes.windll.user32 if os.name == "nt" else None
        while not self._stop_event.is_set():
            try:
                allowed = self.get_allowed_processes()
                windows = enumerate_visible_gui_windows()
                now = time.time()
                active_hwnds = set()

                for hwnd, pid, proc_name, _title in windows:
                    active_hwnds.add(hwnd)
                    if pid in self._protected_pids:
                        continue
                    norm = normalize_proc_name(proc_name)
                    if not norm or norm in allowed:
                        continue

                    first_attempt = self._close_attempts.get(hwnd)
                    if user32 is not None:
                        if first_attempt is None:
                            # Attempt graceful window close first
                            user32.PostMessageW(hwnd, WM_CLOSE, 0, 0)
                            self._close_attempts[hwnd] = now
                            self.on_app_blocked(proc_name, "close_requested")
                        elif now - first_attempt >= 3.0:
                            # If unsaved prompt or stubborn window stays open, minimize & warn
                            user32.ShowWindow(hwnd, SW_MINIMIZE)
                            self._close_attempts[hwnd] = now
                            self.on_app_blocked(proc_name, "minimized_unsaved_or_busy")

                # Prune closed window handles
                for old_hwnd in list(self._close_attempts.keys()):
                    if old_hwnd not in active_hwnds:
                        self._close_attempts.pop(old_hwnd, None)
            except Exception:
                pass
            self._stop_event.wait(self.poll_interval_sec)
