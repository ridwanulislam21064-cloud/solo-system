"""Solo Leveling — THE SYSTEM Native Windows Interactive Desktop Wallpaper Host.

Features:
- Serves web-core/dist over local HTTP (127.0.0.1:47821) inside lightweight native WebView2 (EdgeChromium).
- Attaches behind Windows desktop icons via Win32 WorkerW / Progman 0x052C.
- Global Hotkey Ctrl+Alt+S seamlessly toggles Wallpaper Background Mode <-> Interactive Focus Mode.
- System Tray icon with mode toggle, browser preview, Windows startup toggle, distraction restore, and clean exit.
- Pillar 2 optional Windows Distraction Blocker with guaranteed cleanup on penalty clear or app exit.
"""

import atexit
import logging
import signal
import sys
import threading
import time
import webbrowser
from pathlib import Path

import pystray
import webview
from PIL import Image, ImageDraw

from distraction_blocker import DistractionBlocker
from server import DEFAULT_PORT, LocalAssetServer
from win32_wallpaper import (
    GlobalHotkeyListener,
    attach_to_wallpaper,
    detach_to_interactive,
    find_window_by_title,
    get_primary_screen_size,
    get_startup_enabled,
    set_startup_enabled,
)

BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent
LOG_PATH = BASE_DIR / "system_wallpaper.log"
WINDOW_TITLE = "Solo Leveling — THE SYSTEM"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.FileHandler(LOG_PATH, encoding="utf-8"),
        logging.StreamHandler(sys.stdout),
    ],
)
logger = logging.getLogger("system_wallpaper.main")


def create_tray_icon_image() -> Image.Image:
    size = 64
    img = Image.new("RGBA", (size, size), (5, 12, 24, 255))
    draw = ImageDraw.Draw(img)
    # Outer cyan holographic border
    draw.rectangle([3, 3, size - 4, size - 4], outline=(0, 229, 255, 255), width=3)
    # Inner violet accent
    draw.rectangle([9, 9, size - 10, size - 10], outline=(168, 85, 247, 220), width=2)
    # Stylized 'S' emblem
    draw.line([(20, 20), (44, 20), (20, 32), (44, 32), (44, 44), (20, 44)], fill=(0, 229, 255, 255), width=4)
    return img


class JsBridgeApi:
    """Clean JS API object exposed to window.pywebview.api (no public refs to native windows)."""

    def __init__(self, app: "WallpaperHostApp"):
        self._app = app

    def sync_penalty_state(self, penalty_active: bool, config: dict | None = None):
        return self._app.sync_penalty_state(penalty_active, config)

    def get_status(self):
        return self._app.get_status()

    def set_startup(self, enabled: bool):
        return self._app.set_startup(enabled)

    def toggle_mode(self):
        return self._app.toggle_mode()

    def restore_distractions(self):
        return self._app.restore_distractions()


class WallpaperHostApp:
    def __init__(self, start_interactive: bool = False):
        self.start_interactive = start_interactive
        self.mode = "interactive" if start_interactive else "wallpaper"
        self.hwnd = 0
        self.window = None
        self.tray = None
        self.hotkey = None
        self._closing = False
        self._mode_lock = threading.Lock()

        dist_dir = PROJECT_ROOT / "web-core" / "dist"
        if not dist_dir.exists():
            dist_dir = PROJECT_ROOT / "lively-pack"
        self.server = LocalAssetServer(dist_dir, port=DEFAULT_PORT)
        self.blocker = DistractionBlocker()

    # ----- JS Bridge API exposed as window.pywebview.api -----
    def sync_penalty_state(self, penalty_active: bool, config: dict | None = None):
        self.blocker.update(penalty_active, config)
        # If Penalty Zone activates while in wallpaper mode, switch to Interactive Focus so user can complete it
        if penalty_active and self.mode == "wallpaper":
            threading.Thread(target=self.set_mode, args=("interactive",), daemon=True).start()
        return {
            "ok": True,
            "hostsPermission": self.blocker.has_hosts_permission(),
        }

    def get_status(self):
        return {
            "mode": self.mode,
            "startupEnabled": get_startup_enabled(),
            "hostsPermission": self.blocker.has_hosts_permission(),
        }

    def set_startup(self, enabled: bool):
        ok = set_startup_enabled(bool(enabled))
        return {"ok": ok, "startupEnabled": get_startup_enabled()}

    def toggle_mode(self):
        target = "interactive" if self.mode == "wallpaper" else "wallpaper"
        self.set_mode(target)
        return {"ok": True, "mode": self.mode}

    def restore_distractions(self):
        self.blocker.restore_all()
        return {"ok": True}

    # ----- Window Mode Management -----
    def _resolve_hwnd(self, retries: int = 25) -> int:
        for _ in range(retries):
            hwnd = find_window_by_title(WINDOW_TITLE)
            if hwnd:
                return hwnd
            time.sleep(0.15)
        return 0

    def set_mode(self, target_mode: str):
        with self._mode_lock:
            if not self.hwnd:
                self.hwnd = self._resolve_hwnd(retries=10)
            if not self.hwnd:
                logger.warning("Cannot switch mode: window HWND not resolved yet.")
                return

            if target_mode == "wallpaper":
                attach_to_wallpaper(self.hwnd)
                self.mode = "wallpaper"
            else:
                detach_to_interactive(self.hwnd)
                self.mode = "interactive"

            if self.window:
                try:
                    self.window.evaluate_js(
                        f"window.__SYSTEM_SET_MODE__ && window.__SYSTEM_SET_MODE__('{self.mode}');"
                    )
                except Exception:
                    pass
            logger.info("Switched mode -> %s", self.mode)

    def _on_loaded(self):
        def _init_attach():
            time.sleep(0.4)
            self.hwnd = self._resolve_hwnd()
            if self.hwnd:
                self.set_mode("interactive" if self.start_interactive else "wallpaper")
            else:
                logger.warning("Window loaded but HWND could not be found by title.")

        threading.Thread(target=_init_attach, daemon=True).start()

    # ----- System Tray -----
    def _start_tray(self):
        def on_toggle(icon, item):
            self.toggle_mode()

        def on_open_browser(icon, item):
            webbrowser.open(self.server.url)

        def on_toggle_startup(icon, item):
            set_startup_enabled(not get_startup_enabled())

        def on_restore(icon, item):
            self.blocker.restore_all()

        def on_exit(icon, item):
            self.shutdown()

        menu = pystray.Menu(
            pystray.MenuItem("Toggle Interactive / Wallpaper Mode (Ctrl+Alt+S)", on_toggle, default=True),
            pystray.MenuItem("Open Preview in Default Browser", on_open_browser),
            pystray.MenuItem(
                "Start with Windows",
                on_toggle_startup,
                checked=lambda item: get_startup_enabled(),
            ),
            pystray.MenuItem("Restore Blocked Distractions Now", on_restore),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Exit THE SYSTEM", on_exit),
        )

        self.tray = pystray.Icon(
            "SoloLevelingSystemWallpaper",
            create_tray_icon_image(),
            "Solo Leveling — THE SYSTEM (Ctrl+Alt+S)",
            menu,
        )
        threading.Thread(target=self.tray.run, name="SystemTrayThread", daemon=True).start()

    def shutdown(self):
        if self._closing:
            return
        self._closing = True
        logger.info("Shutting down Solo Leveling — THE SYSTEM wallpaper host...")
        try:
            self.blocker.restore_all()
        except Exception:
            pass
        if self.hotkey:
            self.hotkey.stop()
        if self.tray:
            try:
                self.tray.stop()
            except Exception:
                pass
        if self.window:
            try:
                self.window.destroy()
            except Exception:
                pass
        self.server.stop()

    def run(self):
        url = self.server.start()
        screen_w, screen_h = get_primary_screen_size()

        atexit.register(self.blocker.restore_all)
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                signal.signal(sig, lambda *_: self.shutdown())
            except Exception:
                pass

        self.hotkey = GlobalHotkeyListener(on_trigger=self.toggle_mode)
        self.hotkey.start()
        self._start_tray()

        self.window = webview.create_window(
            WINDOW_TITLE,
            url=url,
            js_api=JsBridgeApi(self),
            width=screen_w,
            height=screen_h,
            x=0,
            y=0,
            frameless=True,
            easy_drag=False,
            on_top=self.start_interactive,
            background_color="#050811",
        )
        self.window.events.loaded += self._on_loaded
        self.window.events.closed += lambda: self.shutdown()

        logger.info("Starting pywebview (EdgeChromium / WebView2) at %s", url)
        webview.start(gui="edgechromium", debug=False)
        self.shutdown()


if __name__ == "__main__":
    interactive_flag = "--interactive" in sys.argv
    app = WallpaperHostApp(start_interactive=interactive_flag)
    app.run()
