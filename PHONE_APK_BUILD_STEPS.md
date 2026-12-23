# Solo System — Cloud Android APK Build Steps (Zero Android Studio)

Follow these steps to build and download `app-debug.apk` directly on GitHub Actions.

---

## 1. Create a Private GitHub Repository
1. Go to https://github.com/new
2. Name it (e.g., `Solo-System`), select **Private**, and click **Create repository** (leave it empty — no README/gitignore).
3. Copy your repo URL (e.g., `https://github.com/<YOUR_USERNAME>/Solo-System.git`).

---

## 2. Push This Folder to GitHub (4 Commands)
Open **Git Bash** or **PowerShell** inside `C:\Users\ridwa\Desktop\System_Wallpaper` and run:

```bash
git init
git add .
git commit -m "Set up Solo System Capacitor Android + GitHub Actions APK pipeline"
git branch -M main && git remote add origin https://github.com/<YOUR_USERNAME>/Solo-System.git && git push -u origin main
```

> Pushing to `main` automatically starts the **Build Solo System Android APK** workflow. You can also re-run it anytime manually from GitHub → **Actions** → **Build Solo System Android APK** → **Run workflow**.

---

## 3. Download the APK from GitHub Actions
1. Open your GitHub repository → click the **Actions** tab.
2. Click the latest **Build Solo System Android APK** workflow run (wait ~2–4 minutes until it turns green).
3. Scroll down to **Artifacts** and click **`Solo-System-Android-APK`** to download the zip containing `app-debug.apk`.
4. Transfer `app-debug.apk` to your Android phone and install it (allow "Install unknown apps" if prompted).

---

## 4. First-Time Phone Setup (Total Lockdown + Real-Time Sync)
1. **Cloud Sync (PC ↔ Phone):**
   - Open **Solo System** on both PC (Lively Wallpaper) and your Android phone.
   - Open **SETTINGS → Cloud Sync (PC ↔ Phone — Firebase Firestore)**.
   - Enter the exact same **Sync Code / User ID** on both devices and paste your `firebaseConfig` JSON from Firebase Console, then click **SAVE & APPLY**.
2. **Android Penalty Blocker Permissions:**
   - **Accessibility Service:** Android Settings → Accessibility → Installed Apps → **Solo System — Penalty Zone Blocker** → Turn **ON**.
   - **Display Over Other Apps:** Android Settings → Apps → **Solo System** → Appear on top / Display over other apps → Turn **ON**.
   - **Notifications (Android 13+):** Allow notifications for **Solo System** so the lockdown guard stays active in the background.
   - *(Optional Samsung/One UI tip)* Set Solo System Battery usage to **Unrestricted** so Android does not sleep the blocker.
3. **Emergency Unlock on Phone:**
   - Inside **Solo System → SETTINGS → Total Lockdown**, press and hold **`THE SYSTEM v2.1`** for **5 seconds** to open the Emergency Recovery unlock dialog.
