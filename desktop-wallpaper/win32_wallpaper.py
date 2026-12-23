"""Win32 desktop wallpaper attachment (WorkerW / Progman 0x052C),
Interactive Focus Mode toggling, Global Hotkey (Ctrl+Alt+S), and Windows Startup registry helper.
"""

import ctypes
import ctypes.wintypes as wintypes
import logging
import sys
import threading
import winreg
from pathlib import Path

logger = logging.getLogger("system_wallpaper.win32")

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

# Win32 Constants
SMTO_NORMAL = 0x0000
GWL_STYLE = -16
GWL_EXSTYLE = -20
WS_CHILD = 0x40000000
WS_POPUP = 0x80000000
WS_VISIBLE = 0x10000000
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_APPWINDOW = 0x00040000
WS_EX_NOACTIVATE = 0x08000000

HWND_TOP = 0
HWND_BOTTOM = 1
HWND_TOPMOST = -1
HWND_NOTOPMOST = -2

SWP_NOSIZE = 0x0001
SWP_NOMOVE = 0x0002
SWP_NOZORDER = 0x0004
SWP_NOACTIVATE = 0x0010
SWP_FRAMECHANGED = 0x0020
SWP_SHOWWINDOW = 0x0040

MOD_ALT = 0x0001
MOD_CONTROL = 0x0002
MOD_NOREPEAT = 0x4000
VK_S = 0x53
WM_HOTKEY = 0x0312
WM_QUIT = 0x0012

RUN_REG_PATH = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_REG_NAME = "SoloLevelingSystemWallpaper"

# Set 64-bit safe pointer prototypes
if ctypes.sizeof(ctypes.c_void_p) == 8:
    GetWindowLongPtr = user32.GetWindowLongPtrW
    SetWindowLongPtr = user32.SetWindowLongPtrW
else:
    GetWindowLongPtr = user32.GetWindowLongW
    SetWindowLongPtr = user32.SetWindowLongW

GetWindowLongPtr.argtypes = [wintypes.HWND, ctypes.c_int]
GetWindowLongPtr.restype = ctypes.c_ssize_t
SetWindowLongPtr.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_ssize_t]
SetWindowLongPtr.restype = ctypes.c_ssize_t

user32.SendMessageTimeoutW.argtypes = [
    wintypes.HWND,
    wintypes.UINT,
    wintypes.WPARAM,
    wintypes.LPARAM,
    wintypes.UINT,
    wintypes.UINT,
    ctypes.POINTER(ctypes.c_size_t),
]
user32.SendMessageTimeoutW.restype = ctypes.c_ssize_t

user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
user32.FindWindowW.restype = wintypes.HWND

user32.FindWindowExW.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]
user32.FindWindowExW.restype = wintypes.HWND

user32.SetParent.argtypes = [wintypes.HWND, wintypes.HWND]
user32.SetParent.restype = wintypes.HWND

user32.SetWindowPos.argtypes = [
    wintypes.HWND,
    wintypes.HWND,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    ctypes.c_int,
    wintypes.UINT,
]
user32.SetWindowPos.restype = wintypes.BOOL

user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.SetForegroundWindow.restype = wintypes.BOOL

user32.BringWindowToTop.argtypes = [wintypes.HWND]
user32.BringWindowToTop.restype = wintypes.BOOL

user32.RegisterHotKey.argtypes = [wintypes.HWND, ctypes.c_int, wintypes.UINT, wintypes.UINT]
user32.RegisterHotKey.restype = wintypes.BOOL

user32.UnregisterHotKey.argtypes = [wintypes.HWND, ctypes.c_int]
user32.UnregisterHotKey.restype = wintypes.BOOL

user32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
user32.GetMessageW.restype = ctypes.c_int

user32.PostThreadMessageW.argtypes = [wintypes.DWORD, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.PostThreadMessageW.restype = wintypes.BOOL


def get_primary_screen_size() -> tuple[int, int]:
    try:
        user32.SetProcessDPIAware()
    except Exception:
        pass
    return int(user32.GetSystemMetrics(0)), int(user32.GetSystemMetrics(1))


def find_window_by_title(title: str) -> int:
    return int(user32.FindWindowW(None, title) or 0)


def find_workerw() -> int:
    """Spawns and locates the WorkerW desktop layer behind Windows desktop icons.
    Supports both Windows 10/11 classic WorkerW sibling and Windows 11 24H2+ child WorkerW.
    """
    progman = user32.FindWindowW("Progman", None)
    if not progman:
        logger.warning("Progman window not found.")
        return 0

    result = ctypes.c_size_t(0)
    # Trigger WorkerW creation behind desktop icons
    user32.SendMessageTimeoutW(progman, 0x052C, 0x0000000D, 0x00000001, SMTO_NORMAL, 1000, ctypes.byref(result))
    user32.SendMessageTimeoutW(progman, 0x052C, 0, 0, SMTO_NORMAL, 1000, ctypes.byref(result))

    workerw_found = ctypes.c_void_p(0)

    WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def _enum_cb(top_hwnd, _lparam):
        def_view = user32.FindWindowExW(top_hwnd, 0, "SHELLDLL_DefView", None)
        if def_view:
            # Classic Windows 10/11: sibling WorkerW immediately after top_hwnd
            sibling = user32.FindWindowExW(0, top_hwnd, "WorkerW", None)
            if sibling:
                workerw_found.value = sibling
                return False
        return True

    user32.EnumWindows(WNDENUMPROC(_enum_cb), 0)

    if workerw_found.value:
        logger.info("Located classic sibling WorkerW handle: 0x%X", workerw_found.value)
        return int(workerw_found.value)

    # Windows 11 24H2+: WorkerW may reside as a direct child of Progman
    child_workerw = user32.FindWindowExW(progman, 0, "WorkerW", None)
    if child_workerw:
        logger.info("Located Progman child WorkerW handle (Win11 24H2+): 0x%X", child_workerw)
        return int(child_workerw)

    logger.warning("WorkerW not found; will fall back to HWND_BOTTOM desktop layering.")
    return 0


def attach_to_wallpaper(hwnd: int) -> bool:
    """Attaches hwnd behind desktop icons via WorkerW (or HWND_BOTTOM fallback)."""
    if not hwnd:
        return False
    screen_w, screen_h = get_primary_screen_size()
    workerw = find_workerw()

    # Hide from taskbar and Alt+Tab while in wallpaper mode
    ex_style = GetWindowLongPtr(hwnd, GWL_EXSTYLE)
    ex_style = (ex_style | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE) & ~WS_EX_APPWINDOW
    SetWindowLongPtr(hwnd, GWL_EXSTYLE, ex_style)

    if workerw:
        user32.SetParent(hwnd, workerw)
        user32.SetWindowPos(
            hwnd,
            HWND_TOP,
            0,
            0,
            screen_w,
            screen_h,
            SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
        )
        logger.info("Attached HWND 0x%X to WorkerW 0x%X (%dx%d)", hwnd, workerw, screen_w, screen_h)
        return True

    # Graceful fallback if WorkerW is unavailable
    user32.SetParent(hwnd, 0)
    user32.SetWindowPos(
        hwnd,
        HWND_BOTTOM,
        0,
        0,
        screen_w,
        screen_h,
        SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
    )
    return False


def detach_to_interactive(hwnd: int) -> bool:
    """Detaches hwnd from WorkerW and brings it to Interactive Focus Mode."""
    if not hwnd:
        return False
    screen_w, screen_h = get_primary_screen_size()

    user32.SetParent(hwnd, 0)

    ex_style = GetWindowLongPtr(hwnd, GWL_EXSTYLE)
    ex_style = (ex_style & ~WS_EX_NOACTIVATE) | WS_EX_TOOLWINDOW
    SetWindowLongPtr(hwnd, GWL_EXSTYLE, ex_style)

    style = GetWindowLongPtr(hwnd, GWL_STYLE)
    style = (style & ~WS_CHILD) | WS_POPUP | WS_VISIBLE
    SetWindowLongPtr(hwnd, GWL_STYLE, style)

    user32.SetWindowPos(
        hwnd,
        HWND_TOPMOST,
        0,
        0,
        screen_w,
        screen_h,
        SWP_FRAMECHANGED | SWP_SHOWWINDOW,
    )
    user32.SetForegroundWindow(hwnd)
    user32.BringWindowToTop(hwnd)
    logger.info("Detached HWND 0x%X to Interactive Focus Mode (%dx%d)", hwnd, screen_w, screen_h)
    return True


class GlobalHotkeyListener:
    """Registers global Ctrl+Alt+S hotkey using Win32 RegisterHotKey (zero admin required)."""

    def __init__(self, on_trigger):
        self.on_trigger = on_trigger
        self._thread = None
        self._thread_id = None
        self._stop_event = threading.Event()
        self._hotkey_id = 101

    def start(self):
        if self._thread and self._thread.is_alive():
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run, name="SystemHotkeyThread", daemon=True)
        self._thread.start()

    def _run(self):
        self._thread_id = kernel32.GetCurrentThreadId()
        ok = user32.RegisterHotKey(None, self._hotkey_id, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_S)
        if not ok:
            logger.warning("Failed to register global hotkey Ctrl+Alt+S (may already be in use).")
            return
        logger.info("Registered global hotkey Ctrl+Alt+S.")
        msg = wintypes.MSG()
        try:
            while not self._stop_event.is_set():
                ret = user32.GetMessageW(ctypes.byref(msg), None, 0, 0)
                if ret <= 0:
                    break
                if msg.message == WM_HOTKEY and msg.wParam == self._hotkey_id:
                    try:
                        self.on_trigger()
                    except Exception as exc:
                        logger.exception("Error inside hotkey callback: %s", exc)
        finally:
            user32.UnregisterHotKey(None, self._hotkey_id)
            logger.info("Unregistered global hotkey Ctrl+Alt+S.")

    def stop(self):
        self._stop_event.set()
        if self._thread_id:
            try:
                user32.PostThreadMessageW(self._thread_id, WM_QUIT, 0, 0)
            except Exception:
                pass


def get_startup_command() -> str:
    main_py = (Path(__file__).resolve().parent / "main.py").resolve()
    python_exe = Path(sys.executable)
    pythonw = python_exe.with_name("pythonw.exe")
    runner = pythonw if pythonw.exists() else python_exe
    return f'"{runner}" "{main_py}"'


def get_startup_enabled() -> bool:
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_REG_PATH, 0, winreg.KEY_READ) as key:
            winreg.QueryValueEx(key, RUN_REG_NAME)
            return True
    except FileNotFoundError:
        return False
    except OSError:
        return False


def set_startup_enabled(enabled: bool) -> bool:
    try:
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            RUN_REG_PATH,
            0,
            winreg.KEY_SET_VALUE | winreg.KEY_READ,
        ) as key:
            if enabled:
                winreg.SetValueEx(key, RUN_REG_NAME, 0, winreg.REG_SZ, get_startup_command())
                logger.info("Windows startup enabled.")
            else:
                try:
                    winreg.DeleteValue(key, RUN_REG_NAME)
                    logger.info("Windows startup disabled.")
                except FileNotFoundError:
                    pass
        return True
    except OSError as exc:
        logger.warning("Failed to update startup registry entry: %s", exc)
        return False
