"""
Automated self-test for THE SYSTEM PC Total Lockdown Service:
1. Domain allowlist matcher (all required PASS & BLOCK domains + optional flags).
2. Process whitelist builder (coreProtected, Brave, PDF readers, Antigravity, build tools).
3. proxy_backup.json save & exact restore round-trip (isolated backend so host registry stays untouched).
"""
from __future__ import annotations

import json
import tempfile
from pathlib import Path

from process_guard import build_allowed_processes
from proxy_manager import (
    PROXY_ADDRESS,
    PROXY_OVERRIDE,
    RegistryBackend,
    WindowsProxyManager,
    build_allowed_domains,
    is_domain_allowed,
)

SERVICE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = SERVICE_DIR / "lockdown-config.json"


class MockRegistryBackend(RegistryBackend):
    def __init__(self, initial: dict):
        self.state = {
            "ProxyEnable": initial["ProxyEnable"],
            "ProxyServer": initial["ProxyServer"],
            "ProxyOverride": initial["ProxyOverride"],
            "existed": dict(initial["existed"]),
        }

    def read_proxy_settings(self) -> dict:
        return {
            "ProxyEnable": self.state["ProxyEnable"],
            "ProxyServer": self.state["ProxyServer"],
            "ProxyOverride": self.state["ProxyOverride"],
            "existed": dict(self.state["existed"]),
        }

    def write_proxy_settings(self, settings: dict) -> None:
        existed = dict(settings.get("existed") or {})
        self.state = {
            "ProxyEnable": int(settings.get("ProxyEnable", 0)) if existed.get("ProxyEnable", True) else 0,
            "ProxyServer": str(settings.get("ProxyServer", "")) if existed.get("ProxyServer", True) else "",
            "ProxyOverride": str(settings.get("ProxyOverride", "")) if existed.get("ProxyOverride", True) else "",
            "existed": {
                "ProxyEnable": bool(existed.get("ProxyEnable", True)),
                "ProxyServer": bool(existed.get("ProxyServer", True)),
                "ProxyOverride": bool(existed.get("ProxyOverride", True)),
            },
        }


def run_tests() -> None:
    print("=== THE SYSTEM — PC Total Lockdown Self-Test ===")
    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    allowed_default = build_allowed_domains(config)

    # 1. Required PASS domains
    must_pass = [
        "gemini.google.com",
        "docs.google.com",
        "sheets.google.com",
        "slides.google.com",
        "drive.google.com",
        "drive.usercontent.google.com",
        "keep.google.com",
        "calendar.google.com",
        "clients6.google.com",
        "accounts.google.com",
        "aistudio.google.com",
        "registry.npmjs.org",
        "firestore.googleapis.com",
        # Subdomains & ports
        "lh3.googleusercontent.com:443",
        "fonts.gstatic.com",
    ]
    for domain in must_pass:
        assert is_domain_allowed(domain, allowed_default), f"Expected PASS but got BLOCK: {domain}"
    print(f"[PASS] All {len(must_pass)} required allowlisted domains permitted.")

    # 2. Required BLOCK domains (default flags)
    must_block = [
        "youtube.com",
        "www.youtube.com",
        "facebook.com",
        "instagram.com",
        "google.com",
        "www.google.com",
        "discord.com",
        "mail.google.com",
        "classroom.google.com",
        "github.com",
        "reddit.com",
        "tiktok.com",
        "evilgstatic.com",
    ]
    for domain in must_block:
        assert not is_domain_allowed(domain, allowed_default), f"Expected BLOCK but got PASS: {domain}"
    print(f"[PASS] All {len(must_block)} blocked domains denied (including root google.com & default-off mail.google.com).")

    # 3. Optional flags check
    with_gmail = build_allowed_domains(config, {"allowGmailAndClassroom": True, "allowGitHub": True})
    assert is_domain_allowed("mail.google.com", with_gmail), "mail.google.com must pass when allowGmailAndClassroom=True"
    assert is_domain_allowed("classroom.google.com", with_gmail), "classroom.google.com must pass when enabled"
    assert is_domain_allowed("github.com", with_gmail), "github.com must pass when allowGitHub=True"
    assert not is_domain_allowed("youtube.com", with_gmail), "youtube.com must remain blocked"
    print("[PASS] Optional domain flags verified.")

    # 4. Process whitelist check
    allowed_procs = build_allowed_processes(config)
    for must_have in ("explorer", "lively", "msedgewebview2", "brave", "sumatrapdf", "antigravity", "python", "node"):
        assert must_have in allowed_procs, f"Process '{must_have}' must be whitelisted by default"
    for must_exclude in ("discord", "steam", "valorant", "chrome", "msedge", "studio64"):
        assert must_exclude not in allowed_procs, f"Process '{must_exclude}' must NOT be whitelisted by default"
    with_android = build_allowed_processes(config, {"allowAndroidBuildTools": True})
    assert "studio64" in with_android and "adb" in with_android, "Android build tools must enable when flagged"
    print("[PASS] Centralized 4-group process whitelist verified.")

    # 5. proxy_backup.json save & exact restore round-trip (Case A: custom original proxy; Case B: no prior proxy)
    with tempfile.TemporaryDirectory() as tmpdir:
        backup_file = Path(tmpdir) / "proxy_backup.json"

        # Case A: User previously had a custom corporate/local proxy
        orig_custom = {
            "ProxyEnable": 1,
            "ProxyServer": "10.0.0.5:3128",
            "ProxyOverride": "*.corp.local;<local>",
            "existed": {"ProxyEnable": True, "ProxyServer": True, "ProxyOverride": True},
        }
        mock_a = MockRegistryBackend(orig_custom)
        mgr_a = WindowsProxyManager(backup_file, backend=mock_a)
        mgr_a.backup_and_enable(PROXY_ADDRESS)

        assert backup_file.exists(), "proxy_backup.json must be written"
        active_state = mock_a.read_proxy_settings()
        assert active_state["ProxyEnable"] == 1
        assert active_state["ProxyServer"] == PROXY_ADDRESS
        assert active_state["ProxyOverride"] == PROXY_OVERRIDE

        assert mgr_a.restore_from_backup(PROXY_ADDRESS) is True
        assert not backup_file.exists(), "proxy_backup.json must be removed after clean restore"
        assert mock_a.read_proxy_settings() == orig_custom, "Exact original proxy settings must be restored"

        # Case B: User had no ProxyServer/ProxyOverride keys originally
        orig_clean = {
            "ProxyEnable": 0,
            "ProxyServer": "",
            "ProxyOverride": "",
            "existed": {"ProxyEnable": True, "ProxyServer": False, "ProxyOverride": False},
        }
        mock_b = MockRegistryBackend(orig_clean)
        mgr_b = WindowsProxyManager(backup_file, backend=mock_b)
        mgr_b.backup_and_enable(PROXY_ADDRESS)
        assert mgr_b.startup_recovery_check(PROXY_ADDRESS) is True
        assert mock_b.read_proxy_settings() == orig_clean, "Clean non-existent keys must be restored identically"

    print("[PASS] proxy_backup.json exact backup, restore, and crash recovery verified.")
    print("ALL LOCKDOWN SELF-TESTS PASSED (0 failures).")


if __name__ == "__main__":
    run_tests()
