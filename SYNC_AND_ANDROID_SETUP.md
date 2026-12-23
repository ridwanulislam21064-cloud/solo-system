# Real-Time PC + Android Sync & APK Setup Guide

Your **Solo Leveling "THE SYSTEM"** app works 100% offline immediately using `localStorage`, and is pre-wired for real-time (<1 second) Firebase Firestore sync across your Windows Desktop wallpaper and your Android phone.

---

## 1. Enable Real-Time Cloud Sync (Firebase Firestore)

1. Go to the [Firebase Console](https://console.firebase.google.com/) and create a free Spark project.
2. In **Build → Firestore Database**, click **Create database** (start in test mode, or restrict to your authenticated UID).
3. In **Build → Authentication**, optionally enable **Anonymous** sign-in.
4. Go to **Project Settings → General → Your apps → Add Web App (`</>`)** and copy the `firebaseConfig` object.
5. Connect your app using **either** method:
   - **Option A (No rebuild required):** Open `[SETTINGS]` on the bottom dock → scroll to **Real-Time PC + Android Sync** → set a shared **Player Sync ID** (e.g. `hunter-primary-001`) and paste your Firebase Web Config JSON → click **SAVE & APPLY**.
   - **Option B (Baked into build for Android APK):** Copy `web-core/src/config/firebase-config.example.js` to `web-core/src/config/firebase-config.js`, paste your credentials, and run `npm run build`.

Both PC and Android will listen to `players/{syncPlayerId}` via Firestore `onSnapshot` using server timestamps (`serverTimestamp()`), keeping Level, XP, HP, MP, Fatigue, Stats, Rank, Streak, Debuffs, DailyTasks, LockInStatus, and PenaltyState synced in real time.

---

## 2. Package `web-core/` into an Android APK with Capacitor

`web-core/` already includes `capacitor.config.json` (`webDir: "dist"`). When you are ready to build the Android app:

```powershell
cd "$env:USERPROFILE\Desktop\System_Wallpaper\web-core"

# 1. Install Capacitor core, CLI, and Android platform
npm install @capacitor/core @capacitor/cli @capacitor/android

# 2. Build the latest web bundle
npm run build

# 3. Add the native Android project
npx cap add android

# 4. Sync web assets into Android whenever you make edits
npx cap sync android

# 5. Open in Android Studio to build/install your signed APK
npx cap open android
```

---

## 3. Lively Wallpaper Drag-and-Drop

Any time you update `web-core/`, rebuild the Lively Wallpaper package with:

```powershell
cd "$env:USERPROFILE\Desktop\System_Wallpaper\web-core"
npm run build:lively
```

Then drag and drop `%USERPROFILE%\Desktop\System_Wallpaper\lively-pack` directly into **Lively Wallpaper**.
