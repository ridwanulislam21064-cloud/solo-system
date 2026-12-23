import { syncAndroidLockdownState } from './androidLockdownPlugin.js';

/**
 * Bridge to the local PC Total Lockdown Daemon (http://127.0.0.1:47821)
 * and the native Android Capacitor LockdownPlugin.
 * Loopback-only on PC; fails silently when daemon or native runtime is unavailable.
 */
const DEFAULT_BASE_URL = 'http://127.0.0.1:47821';

export class LockdownBridge {
  constructor(baseUrl = DEFAULT_BASE_URL) {
    this.baseUrl = baseUrl;
    this.lastStatus = {
      online: false,
      lockdownEnabled: false,
      penaltyActive: false,
      dryRunActive: false,
      dryRunRemainingSeconds: 0,
      effectiveActive: false,
      proxyRunning: false,
      recentBlockedApps: [],
      recentBlockedDomains: [],
      emergencyOverride: null,
      upgradeActivity: []
    };
  }

  async _fetchJson(path, options = {}, timeoutMs = 1500) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(`${this.baseUrl}${path}`, {
        ...options,
        signal: controller ? controller.signal : undefined,
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {})
        }
      });
      if (!resp.ok) return null;
      return await resp.json();
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async getStatus() {
    const data = await this._fetchJson('/status', { method: 'GET' });
    if (!data || !data.online) {
      this.lastStatus = {
        ...this.lastStatus,
        online: false,
        dryRunActive: false,
        dryRunRemainingSeconds: 0,
        effectiveActive: false,
        proxyRunning: false
      };
      return this.lastStatus;
    }
    this.lastStatus = { ...this.lastStatus, ...data, online: true };
    return this.lastStatus;
  }

  async syncState({ penaltyActive, settings }) {
    const payload = {
      penaltyActive: Boolean(penaltyActive),
      lockdownEnabled: Boolean(settings?.lockdownEnabled),
      flags: {
        allowProductivityAndPdf: settings?.allowProductivityAndPdf !== false,
        allowUpgradeTools: settings?.allowUpgradeTools !== false,
        allowGmailAndClassroom: Boolean(settings?.allowGmailAndClassroom),
        allowGitHub: Boolean(settings?.allowGitHub),
        allowAndroidBuildTools: Boolean(settings?.allowAndroidBuildTools),
        allowAndroidBuildDomains: Boolean(settings?.allowAndroidBuildTools)
      }
    };

    // Sync immediately to native Android Capacitor LockdownPlugin when running in APK (silent no-op on PC/Lively)
    syncAndroidLockdownState(payload);

    const data = await this._fetchJson('/sync', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (data && data.online) {
      this.lastStatus = { ...this.lastStatus, ...data, online: true };
      return this.lastStatus;
    }
    return { ...this.lastStatus, online: false };
  }

  async startDryRun(seconds = 10) {
    const data = await this._fetchJson('/dry-run', {
      method: 'POST',
      body: JSON.stringify({ seconds })
    });
    if (data && data.online) {
      this.lastStatus = { ...this.lastStatus, ...data, online: true };
      return { ok: true, status: this.lastStatus };
    }
    return { ok: false, status: { ...this.lastStatus, online: false } };
  }

  async ackEmergencyOverride() {
    return this._fetchJson('/ack-override', { method: 'POST', body: '{}' });
  }
}
