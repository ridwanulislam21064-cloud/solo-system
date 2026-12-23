import { createInitialState, migrateState } from '../engine/gameEngine.js';
import { signState, verifyStateIntegrity } from '../engine/integrity.js';

export const STORAGE_KEY = 'solo_leveling_system_state_v2_fresh';
const LEGACY_STORAGE_KEY = 'solo_leveling_system_state_v1';

// Optional local firebase-config.js discovery without breaking Vite build when absent
const optionalConfigModules =
  typeof import.meta !== 'undefined' && typeof import.meta.glob === 'function'
    ? import.meta.glob('../config/firebase-config.js')
    : {};

export function deepMergeState(base, incoming) {
  return migrateState(base, incoming);
}

export function exportBackupPayload(state) {
  const payload = {
    format: 'solo-leveling-system-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    state: signState(state)
  };
  return JSON.stringify(payload, null, 2);
}

export function parseBackupPayload(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('Backup file is empty.');
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Backup JSON must be an object.');
  }
  const candidate =
    parsed.state && typeof parsed.state === 'object' && !Array.isArray(parsed.state)
      ? parsed.state
      : parsed;

  const hasKnownKey =
    'level' in candidate ||
    'stats' in candidate ||
    'coreQuests' in candidate ||
    'dailyTasks' in candidate;
  if (!hasKnownKey) {
    throw new Error('Backup file does not contain valid SYSTEM player data.');
  }

  return migrateState(createInitialState(), candidate);
}

export class StorageService {
  constructor() {
    this.firestoreDb = null;
    this.firestoreDocRef = null;
    this.unsubscribe = null;
    this.syncStatus = 'offline'; // 'offline' | 'connecting' | 'synced' | 'error'
    this.syncMessage = 'Offline mode (localStorage)';
    this.onRemoteUpdate = null;
    this.onSyncStatusChange = null;
    this._applyingRemote = false;
    this._firestoreApi = null;
    this.lastIntegrityCheck = { valid: true, reason: null };
  }

  loadLocal() {
    this.lastIntegrityCheck = { valid: true, reason: null };
    try {
      if (typeof localStorage === 'undefined') return createInitialState();
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        // Clean one-time Day-1 reset on upgrade: preserve previously customized player name if present
        let preservedName = null;
        try {
          const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
          if (legacyRaw) {
            const legacy = JSON.parse(legacyRaw);
            if (typeof legacy?.name === 'string' && legacy.name.trim()) {
              preservedName = legacy.name.trim();
            }
          }
        } catch {
          // Ignore malformed legacy data
        }
        const fresh = createInitialState(new Date(), { name: preservedName });
        this.saveLocal(fresh);
        return fresh;
      }
      const parsed = JSON.parse(raw);
      this.lastIntegrityCheck = verifyStateIntegrity(parsed);
      return deepMergeState(createInitialState(), parsed);
    } catch {
      return createInitialState();
    }
  }

  saveLocal(state) {
    try {
      if (typeof localStorage === 'undefined') return;
      const signed = signState(state);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(signed));
    } catch {
      // Ignore storage quota / private mode failures
    }
  }

  _setStatus(status, message) {
    this.syncStatus = status;
    this.syncMessage = message;
    if (typeof this.onSyncStatusChange === 'function') {
      this.onSyncStatusChange({ status, message });
    }
  }

  async resolveFirebaseConfig(stateSettings) {
    // 1. Check config saved inside Settings modal
    if (stateSettings?.firebaseConfig && stateSettings.firebaseConfig.apiKey && stateSettings.firebaseConfig.projectId) {
      return {
        config: stateSettings.firebaseConfig,
        playerId: stateSettings.syncPlayerId || 'hunter-primary-001'
      };
    }

    // 2. Check optional src/config/firebase-config.js if user created it
    const keys = Object.keys(optionalConfigModules);
    if (keys.length > 0) {
      try {
        const mod = await optionalConfigModules[keys[0]]();
        if (
          mod?.firebaseConfig?.apiKey &&
          !String(mod.firebaseConfig.apiKey).startsWith('YOUR_') &&
          mod?.firebaseConfig?.projectId
        ) {
          return {
            config: mod.firebaseConfig,
            playerId: mod.syncPlayerId || stateSettings?.syncPlayerId || 'hunter-primary-001'
          };
        }
      } catch {
        // Ignore if file malformed
      }
    }

    return null;
  }

  async initCloudSync(state, { onRemoteUpdate, onSyncStatusChange } = {}) {
    this.onRemoteUpdate = onRemoteUpdate || this.onRemoteUpdate;
    this.onSyncStatusChange = onSyncStatusChange || this.onSyncStatusChange;
    this.disconnectCloud();

    const resolved = await this.resolveFirebaseConfig(state?.settings);
    if (!resolved) {
      this._setStatus('offline', 'Offline mode (localStorage active — paste Firebase config in Settings to sync)');
      return false;
    }

    this._setStatus('connecting', 'Connecting to Firebase Firestore...');

    try {
      const [{ initializeApp, getApps, deleteApp }, firestoreMod, authMod] = await Promise.all([
        import('firebase/app'),
        import('firebase/firestore'),
        import('firebase/auth')
      ]);

      // Tear down previous dynamic app if reconfiguring
      const existing = getApps().find((a) => a.name === 'solo-leveling-system');
      if (existing) {
        await deleteApp(existing);
      }

      const app = initializeApp(resolved.config, 'solo-leveling-system');
      const db = firestoreMod.getFirestore(app);
      let uid = resolved.playerId;

      // Attempt anonymous auth if enabled in Firebase project; fall back gracefully to configured playerId
      try {
        const auth = authMod.getAuth(app);
        const cred = await authMod.signInAnonymously(auth);
        if (!uid && cred?.user?.uid) {
          uid = cred.user.uid;
        }
      } catch {
        // Anonymous auth optional if Firestore rules allow syncPlayerId
      }

      const docRef = firestoreMod.doc(db, 'players', uid || 'hunter-primary-001');
      this.firestoreDb = db;
      this.firestoreDocRef = docRef;
      this._firestoreApi = firestoreMod;

      // Real-time snapshot listener (<1s PC <-> Android sync)
      this.unsubscribe = firestoreMod.onSnapshot(
        docRef,
        (snapshot) => {
          if (!snapshot.exists()) {
            // Seed remote document with local state on first connect
            this.pushToCloud(state);
            this._setStatus('synced', `Cloud Sync active (players/${uid})`);
            return;
          }
          const remote = snapshot.data();
          const remoteTs = remote?.updatedAt?.toMillis?.() || remote?.updatedAtClient || 0;
          const localNow = this.loadLocal();
          if (remoteTs > (localNow.updatedAtClient || 0) && !snapshot.metadata.hasPendingWrites) {
            this._applyingRemote = true;
            const merged = deepMergeState(createInitialState(), {
              ...remote,
              updatedAtClient: remoteTs,
              settings: {
                ...localNow.settings,
                ...(remote.settings || {}),
                lockdownEnabled:
                  typeof remote.lockdownEnabled === 'boolean'
                    ? remote.lockdownEnabled
                    : localNow.settings.lockdownEnabled,
                ...(remote.lockdownFlags || {}),
                // Preserve device-local desktop blocker toggle/settings
                blockerEnabled: localNow.settings.blockerEnabled,
                blockedProcesses: localNow.settings.blockedProcesses,
                blockedDomains: localNow.settings.blockedDomains,
                firebaseConfig: localNow.settings.firebaseConfig
              }
            });
            this.saveLocal(merged);
            if (typeof this.onRemoteUpdate === 'function') {
              this.onRemoteUpdate(merged);
            }
            this._applyingRemote = false;
          }
          this._setStatus('synced', `Cloud Sync active (players/${uid})`);
        },
        (err) => {
          this._setStatus('error', `Sync error: ${err?.message || 'Firestore unavailable'}`);
        }
      );

      return true;
    } catch (err) {
      this._setStatus('error', `Firebase init failed: ${err?.message || 'Check config'}`);
      return false;
    }
  }

  disconnectCloud() {
    if (typeof this.unsubscribe === 'function') {
      try {
        this.unsubscribe();
      } catch {
        // ignore
      }
    }
    this.unsubscribe = null;
    this.firestoreDb = null;
    this.firestoreDocRef = null;
  }

  async pushToCloud(state) {
    if (!this.firestoreDocRef || !this._firestoreApi || this._applyingRemote) return;
    try {
      const { setDoc, serverTimestamp } = this._firestoreApi;
      const payload = {
        schemaVersion: state.schemaVersion,
        name: state.name,
        customTitle: state.customTitle,
        level: state.level,
        xp: state.xp,
        hp: state.hp,
        maxHp: state.maxHp,
        mp: state.mp,
        maxMp: state.maxMp,
        fatigue: state.fatigue,
        stats: state.stats,
        availablePoints: state.availablePoints,
        streak: state.streak,
        consecutiveMisses: state.consecutiveMisses,
        hudAlertState: state.hudAlertState,
        debuffs: state.debuffs,
        gracePeriod: state.gracePeriod,
        coreQuests: state.coreQuests,
        userCoreQuests: Array.isArray(state.userCoreQuests) ? state.userCoreQuests : [],
        dailyTasks: state.dailyTasks,
        lockInStatus: state.lockInStatus,
        penaltyState: state.penaltyState,
        penaltyActive: Boolean(state.penaltyState?.active),
        lockdownEnabled: Boolean(state.settings?.lockdownEnabled),
        lockdownFlags: {
          allowProductivityAndPdf: state.settings?.allowProductivityAndPdf !== false,
          allowUpgradeTools: state.settings?.allowUpgradeTools !== false,
          allowGmailAndClassroom: Boolean(state.settings?.allowGmailAndClassroom),
          allowGitHub: Boolean(state.settings?.allowGitHub),
          allowAndroidBuildTools: Boolean(state.settings?.allowAndroidBuildTools)
        },
        updatedAtClient: state.updatedAtClient || Date.now(),
        updatedAt: serverTimestamp()
      };
      await setDoc(this.firestoreDocRef, payload, { merge: true });
    } catch (err) {
      this._setStatus('error', `Cloud write failed: ${err?.message || 'offline'}`);
    }
  }

  save(state) {
    this.saveLocal(state);
    this.pushToCloud(state);
  }
}
