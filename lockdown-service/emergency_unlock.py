"""
Emergency Failsafe Unlock Script (invoked by Desktop\\EMERGENCY_UNLOCK.bat).
1. Stops the running lockdown daemon cleanly (via /shutdown).
2. Restores original Windows proxy registry settings from proxy_backup.json
   (or clears 127.0.0.1:8899 safely if backup matches daemon proxy).
3. Writes emergency_override.json so web-core logs [SYSTEM INTEGRITY OVERRIDE].
"""
from __future__ import annotations

import datetime
import json
import time
import urllib.error
import urllib.request
from pathlib import Path

from proxy_manager import PROXY_ADDRESS, WindowsProxyManager

SERVICE_DIR = Path(__file__).resolve().parent
BACKUP_PATH = SERVICE_DIR / "proxy_backup.json"
OVERRIDE_FLAG_PATH = SERVICE_DIR / "emergency_override.json"
DAEMON_SHUTDOWN_URL = "http://127.0.0.1:47821/shutdown"


def main() -> None:
    print("=== THE SYSTEM — EMERGENCY UNLOCK ===")

    # 1. Ask daemon to shut down cleanly
    try:
        req = urllib.request.Request(DAEMON_SHUTDOWN_URL, data=b"{}", method="POST")
        req.add_header("Content-Type", "application/json")
        with urllib.request.urlopen(req, timeout=2.0) as resp:
            print(f"[OK] Lockdown daemon acknowledged shutdown (HTTP {resp.status}).")
        time.sleep(0.5)
    except Exception:
        print("[INFO] Lockdown daemon was not responding or already stopped.")

    # 2. Restore Windows proxy registry settings
    proxy_mgr = WindowsProxyManager(BACKUP_PATH)
    restored = proxy_mgr.restore_from_backup(PROXY_ADDRESS)
    if restored:
        print("[OK] Windows proxy settings restored to original values.")
    else:
        print("[OK] Windows proxy settings were already clean.")

    # 3. Record timestamped emergencyOverride flag for web-core audit log
    now = time.time()
    payload = {
        "timestamp": int(now * 1000),
        "iso": datetime.datetime.now().isoformat(timespec="seconds"),
        "acknowledged": False,
        "source": "EMERGENCY_UNLOCK.bat",
    }
    OVERRIDE_FLAG_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"[OK] Recorded [SYSTEM INTEGRITY OVERRIDE] flag at {payload['iso']}.")
    print("System unlocked. Internet & desktop apps are restored.")


if __name__ == "__main__":
    main()
