# THE SYSTEM — Android Total Lockdown Setup (Samsung Galaxy A50 / One UI)

This folder (`android-app/`) contains the Capacitor-ready native Kotlin Total Lockdown module (`PenaltyBlockerService`, `LockdownConfig`, `LockdownPlugin`, and optional `PenaltyVpnService`) designed for **Samsung Galaxy A50 (One UI)** with low battery overhead.

---

## 1. What Stays Allowed During an Active Penalty Zone

- **THE SYSTEM** (`com.sololeveling.system`)
- **Google Gemini** (`com.google.android.apps.bard`)
- **Google Productivity & PDF Apps** (enabled by default):
  - Google Drive (`com.google.android.apps.docs`)
  - Google Docs (`com.google.android.apps.docs.editors.docs`)
  - Google Sheets (`com.google.android.apps.docs.editors.sheets`)
  - Google Slides (`com.google.android.apps.docs.editors.slides`)
  - Google Keep (`com.google.android.keep`)
  - Google Calendar (`com.google.android.calendar`)
  - Files by Google (`com.google.android.apps.nbu.files`)
  - Adobe Acrobat Reader (`com.adobe.reader`)
- **Dynamic OS Essentials**: Default Phone / Dialer & Emergency Calling, System UI, and your active Keyboard (IME).
- **Blocked**: All other apps, **all installed web browsers** (Default Mode), and **Android Settings** (prevents force-stopping the blocker).

> **Upgrading the Phone App:** Code upgrades and APK rebuilds run via **PC USB Debugging / ADB** (or outside an active Penalty Zone).

---

## 2. Samsung Galaxy A50 (One UI) Setup Checklist

After copying these files into your Capacitor `android/` project (`npx cap add android && npx cap sync android`) and installing the APK:

1. **Sideloaded Restricted Settings Note (Android 13+ / One UI):**
   - If Android grays out Accessibility with *"Restricted setting"*:
     - Open **Settings → Apps → THE SYSTEM → ⋮ (top-right menu) → Allow restricted settings**, authenticate with PIN/fingerprint, then return to Accessibility.
2. **Enable Accessibility Service:**
   - Open **Settings → Accessibility → Installed apps → THE SYSTEM — Penalty Zone Blocker → ON**.
   - Grant permission so `PenaltyBlockerService` can detect foreground package switches (`TYPE_WINDOW_STATE_CHANGED`).
3. **Allow Display Over Other Apps:**
   - Open **Settings → Apps → THE SYSTEM → Appear on top → ON**.
   - Required to display the Blood-Red `[PENALTY ZONE: APP BLOCKED]` overlay with quick-launch buttons for **Gemini** and **Google Drive**.
4. **Prevent Samsung One UI from Sleeping the Guard (Critical on Galaxy A50):**
   - **Settings → Apps → THE SYSTEM → Battery → Unrestricted**.
   - **Settings → Battery and device care → Battery → Background usage limits → Never sleeping apps → `+` → Add THE SYSTEM**.
   - *(Optional)* Lock **THE SYSTEM** in the Recents switcher (tap the app icon in Recents → **Keep open**).
5. **Connect PC ↔ Phone Real-Time Sync:**
   - Paste your Firebase Web Config JSON in **Settings → Real-Time PC + Android Sync** on both PC and Phone with the same **Player Sync ID**.
   - Enable **Total Lockdown** in Settings when ready.

---

## 3. Adding Extra Installed PDF Viewers

If you use another PDF viewer (e.g., Samsung Notes, Microsoft 365, Xodo, ReadEra, MuPDF):
1. Find its package name (via `adb shell pm list packages | findstr pdf` or an App Inspector app).
2. Add the package name to `PRODUCTIVITY_AND_PDF_PACKAGES` in `LockdownConfig.kt` (or call `LockdownPlugin.setCustomAllowedPackages({ packages: ['com.xodo.pdf.reader'] })`).

---

## 4. Website Blocking Modes

- **Default Mode (Recommended for Galaxy A50 battery life):** `PenaltyBlockerService` dynamically detects all installed browsers via `Intent.ACTION_VIEW` (`https://`) and blocks them during a Penalty Zone. Native **Gemini**, **Docs/Sheets/Slides/Drive**, and **PDF viewers** continue working smoothly.
- **Optional Local DNS Allowlist VPN (`PenaltyVpnService.kt`):** Routes only virtual DNS (`10.66.0.1`) locally, permitting exact Gemini + Google Auth + Docs/Sheets/Drive + Firebase/Sync domains and returning `NXDOMAIN` for everything else.

---

## 5. Emergency Recovery Gesture (Android)

Because **Android Settings** is blocked during an active Penalty Zone, an emergency recovery gesture is built directly into **THE SYSTEM**:
1. Open **Settings** inside **THE SYSTEM** app.
2. **Long-press the `THE SYSTEM v2.1` version badge for 5 seconds**.
3. Confirm the `[SYSTEM INTEGRITY OVERRIDE]` dialog to release Android Total Lockdown immediately.
