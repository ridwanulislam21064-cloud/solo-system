import { Capacitor, registerPlugin } from '@capacitor/core';

const NativeLockdownPlugin = registerPlugin('LockdownPlugin');

/**
 * Returns true only when running inside the native Capacitor Android app.
 * On PC Lively Wallpaper, desktop WebView2, browser, or Node tests this returns false.
 */
export function isNativeAndroid() {
  try {
    return (
      typeof Capacitor !== 'undefined' &&
      typeof Capacitor.isNativePlatform === 'function' &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}

/**
 * Pushes penaltyActive, lockdownEnabled, and whitelist flags into Android SharedPreferences
 * so PenaltyBlockerService arms/triggers/releases immediately.
 * Fails silently with zero errors on PC/Lively/browser.
 */
export async function syncAndroidLockdownState(payload) {
  if (!isNativeAndroid()) {
    return { ok: false, native: false };
  }
  try {
    const res = await NativeLockdownPlugin.syncLockdownState(payload);
    return { ok: Boolean(res?.ok), effectiveActive: Boolean(res?.effectiveActive), native: true };
  } catch {
    return { ok: false, native: true };
  }
}

export async function setAndroidCustomAllowedPackages(packages) {
  if (!isNativeAndroid()) {
    return { ok: false, native: false };
  }
  try {
    const res = await NativeLockdownPlugin.setCustomAllowedPackages({
      packages: Array.isArray(packages) ? packages : []
    });
    return { ok: Boolean(res?.ok), native: true };
  } catch {
    return { ok: false, native: true };
  }
}

/**
 * Opens the native Android Emergency Recovery confirmation dialog (triggered by 5s long-press).
 * Fails silently outside Android.
 */
export async function triggerAndroidEmergencyRecovery() {
  if (!isNativeAndroid()) {
    return { unlocked: false, native: false };
  }
  try {
    const res = await NativeLockdownPlugin.triggerEmergencyRecovery();
    return { unlocked: Boolean(res?.unlocked), native: true };
  } catch {
    return { unlocked: false, native: true };
  }
}
