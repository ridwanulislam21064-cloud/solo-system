# SOLO SYSTEM — Gamified Productivity OS (PC Wallpaper + Android)

> *"Arise your discipline."* — A cross-platform, Solo Leveling–inspired interactive productivity engine running natively as a **Windows Live Desktop Wallpaper (Lively Wallpaper)** and a **Capacitor Android App**, complete with real-time Firebase sync, anti-cheat task verification, and an automated **Total Lockdown Penalty Zone**.

![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20Android-00d4ff?style=flat-square)
![Frontend](https://img.shields.io/badge/Frontend-Vite%20%2F%20Capacitor-646cff?style=flat-square)
![Backend](https://img.shields.io/badge/Sync-Firebase%20Firestore-ffca28?style=flat-square)
![Daemon](https://img.shields.io/badge/Lockdown-Python%203%20%2B%20Kotlin-3776ab?style=flat-square)
![CI](https://img.shields.io/badge/APK%20Build-GitHub%20Actions-2088ff?style=flat-square)

<!-- Drag and drop your desktop HUD screenshot here in GitHub's editor to replace this line -->

---

## Core Features

### 1. 10-Tier Rank Evolution & RPG Stats
- Progress through **10 distinct rank themes**: `E-Rank` → `D-Rank` → `C-Rank` → `B-Rank` → `A-Rank` → `S-Rank` → `7-Star` → `Monarch` → `Ruler` → `One Above All`.
- Dynamic **XP, Leveling, HP, MP, Fatigue, Streak**, and allocatable stats (`STR`, `AGI`, `PER`, `VIT`, `INT`).
- **Balanced Fatigue & MP Engine:** Physical workouts drive high Fatigue, while study/coding/general tasks incur minimal physical Fatigue (`+1–2%`) and a small mental `MP` cost.

### 2. Rank-Scaled Core Daily Quests & Anti-Cheat Friction
- **Whole-Day Cumulative Core Quests:** Permanent daily fitness targets (Push-ups, Squats, Sit-ups, Plank, Burpees) scaled to clean round figures per rank, resetting at midnight.
- **1-Click `+ ADD CORE`:** Add custom permanent daily quests directly from the HUD without touching code.
- **Anti-Cheat Safeguards:**
  - Set-by-set rep logger (`+10` / `+20` reps) with a **25-second persisted cooldown** between sets.
  - Cumulative **Live Plank Timer** (Start / Pause / Resume — no manual checkbox bypass).
  - **Custom Daily Tasks** require a **Proof Note** (or optional local image tag), optional Focus Timer, and a **3-second Hold-to-Verify** confirmation modal.
- **Zero-Loss State Management:** Non-destructive in-place migrations plus JSON Export/Import backup.

### 3. Total Lockdown Penalty Zone (PC + Android)
Missing daily quests or lock-in deadlines triggers the **Penalty Zone**, blocking distracting apps and websites until the Penalty Quest reaches 100% completion:
- **PC Lockdown Daemon (`lockdown-service/`):**
  - Lightweight Python 3 local **HTTP/HTTPS `CONNECT` allowlist proxy (`127.0.0.1:8899`)** + Win32 process monitor.
  - Blocks non-whitelisted apps and websites while keeping **Google Gemini**, **Google Docs / Sheets / Slides / Drive / Keep / Calendar**, local/Drive **PDFs**, OS core processes, and System upgrade tools (`Antigravity`, `Node`, `Python`, `Git`, Terminal) accessible.
  - **Crash-Safe Failsafes:** Automatic Windows proxy registry backup/restore (`proxy_backup.json`), 10-second Dry-Run test mode, and a one-click `EMERGENCY_UNLOCK.bat`.
- **Android Penalty Blocker (`web-core/android/` & `android-app/`):**
  - Native Kotlin `AccessibilityService` + Foreground Service + Blood-Red overlay blocker synchronized via Capacitor plugin & Firebase.
  - Whitelists the System app, official **Gemini**, Google Productivity/PDF apps, Emergency Dialer, System UI, and active Keyboard (IME).

### 4. Real-Time Cloud Sync & Automated APK Builds
- **In-App Firebase Config:** Paste your own `firebaseConfig` and Sync ID inside Settings to sync XP, quests, and Penalty Lockdown state across PC and Android in real time (no private credentials stored in this repo).
- **Cloud APK Pipeline:** GitHub Actions (`.github/workflows/build-android-apk.yml`) compiles `web-core`, syncs Capacitor, and builds a downloadable `app-debug.apk` automatically on every push.

---

## Project Structure

```text
solo-system/
├── web-core/                 # Main interactive HUD app (Vite) + Capacitor Android project
├── lively-pack/              # Production build bundle ready for Lively Wallpaper
├── lockdown-service/         # Windows Python allowlist proxy, process guard & daemon scripts
├── android-app/              # Native Kotlin AccessibilityService blocker & One UI setup docs
├── desktop-wallpaper/        # Desktop wallpaper utilities & integration assets
├── .github/workflows/        # Automated GitHub Actions workflow for Android APK builds
├── EMERGENCY_UNLOCK.bat      # Failsafe script to immediately restore Windows proxy & stop lockdown
└── PHONE_APK_BUILD_STEPS.md  # Quick guide for cloud APK generation and phone deployment
