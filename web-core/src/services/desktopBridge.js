/**
 * Desktop Host & Lively Wallpaper Bridge
 * Safely integrates with:
 *  - Native Windows host (`window.pywebview.api`)
 *  - Lively Wallpaper (`window.livelyPropertyListener`)
 */
export class DesktopBridge {
  constructor() {
    this.mode = 'interactive'; // 'wallpaper' | 'interactive'
    this.onModeChange = null;
    this.onLivelyProperty = null;
    this._bindGlobalHooks();
  }

  isDesktopHost() {
    return typeof window !== 'undefined' && Boolean(window.pywebview && window.pywebview.api);
  }

  _bindGlobalHooks() {
    if (typeof window === 'undefined') return;

    // Invoked by desktop-wallpaper/main.py on Ctrl+Alt+S mode toggle
    window.__SYSTEM_SET_MODE__ = (mode) => {
      this.mode = mode === 'wallpaper' ? 'wallpaper' : 'interactive';
      document.body.dataset.hostMode = this.mode;
      if (typeof this.onModeChange === 'function') {
        this.onModeChange(this.mode);
      }
    };

    // Invoked by Lively Wallpaper when user adjusts LivelyProperties.json sliders/dropdowns
    window.livelyPropertyListener = (name, val) => {
      if (typeof this.onLivelyProperty === 'function') {
        this.onLivelyProperty(name, val);
      }
    };
  }

  async syncPenaltyAndBlocker(penaltyActive, settings) {
    if (!this.isDesktopHost()) return { ok: false, host: false };
    try {
      return await window.pywebview.api.sync_penalty_state(Boolean(penaltyActive), {
        enabled: Boolean(settings?.blockerEnabled),
        blockedProcesses: Array.isArray(settings?.blockedProcesses) ? settings.blockedProcesses : [],
        blockedDomains: Array.isArray(settings?.blockedDomains) ? settings.blockedDomains : []
      });
    } catch {
      return { ok: false, host: true };
    }
  }

  async getHostStatus() {
    if (!this.isDesktopHost()) {
      return { host: false, startupEnabled: false, mode: 'browser', hostsPermission: false };
    }
    try {
      const res = await window.pywebview.api.get_status();
      return { host: true, ...res };
    } catch {
      return { host: true, startupEnabled: false, mode: this.mode, hostsPermission: false };
    }
  }

  async setStartupEnabled(enabled) {
    if (!this.isDesktopHost()) return { ok: false };
    try {
      return await window.pywebview.api.set_startup(Boolean(enabled));
    } catch {
      return { ok: false };
    }
  }

  async toggleMode() {
    if (!this.isDesktopHost()) return { ok: false };
    try {
      return await window.pywebview.api.toggle_mode();
    } catch {
      return { ok: false };
    }
  }

  async restoreDistractionsNow() {
    if (!this.isDesktopHost()) return { ok: false };
    try {
      return await window.pywebview.api.restore_distractions();
    } catch {
      return { ok: false };
    }
  }
}
