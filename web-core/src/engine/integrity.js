/**
 * Lightweight deterministic state integrity guard (FNV-1a 32-bit).
 * Detects manual localStorage tampering of progression or timer timestamps.
 */
const INTEGRITY_SALT = 'SL_SYSTEM_INTEGRITY_V2::9f4c2a7e';
const FUTURE_DRIFT_TOLERANCE_MS = 60 * 1000;

function fnv1aHex(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function canonicalPayload(state) {
  const cq = state?.coreQuests || {};
  const reps = cq.reps || {};
  const tasks = Array.isArray(state?.dailyTasks)
    ? state.dailyTasks.map((t) => ({
        id: t.id || '',
        completed: Boolean(t.completed),
        completedAt: t.completedAt ?? null,
        focusSecondsTotal: Number(t.focusSecondsTotal) || 0,
        focusElapsedSeconds: Number(t.focusElapsedSeconds) || 0,
        focusEndAt: t.focusEndAt ?? null,
        proof: t.proof
          ? {
              note: String(t.proof.note || ''),
              fileName: t.proof.fileName || null,
              fileSize: t.proof.fileSize ?? null,
              verifiedAt: t.proof.verifiedAt ?? null
            }
          : null
      }))
    : [];

  const basePayload = {
    salt: INTEGRITY_SALT,
    level: Number(state?.level) || 1,
    xp: Number(state?.xp) || 0,
    hp: Number(state?.hp) || 0,
    streak: Number(state?.streak) || 0,
    consecutiveMisses: Number(state?.consecutiveMisses) || 0,
    coreQuests: {
      dateKey: cq.dateKey || '',
      reps: {
        pushups: Number(reps.pushups) || 0,
        squats: Number(reps.squats) || 0,
        situps: Number(reps.situps) || 0,
        burpees: Number(reps.burpees) || 0
      },
      plankElapsedSeconds: Number(cq.plankElapsedSeconds) || 0,
      lastRepSetAt: cq.lastRepSetAt ?? null
    },
    dailyTasks: tasks
  };

  const userCoreQuests = Array.isArray(state?.userCoreQuests) ? state.userCoreQuests : [];
  const rawUserProgress =
    cq.userProgress && typeof cq.userProgress === 'object' ? cq.userProgress : {};
  const userProgressKeys = Object.keys(rawUserProgress).sort();

  // Preserve byte-for-byte legacy v2 canonical payload when no userCoreQuests/userProgress exist
  if (userCoreQuests.length > 0 || userProgressKeys.length > 0) {
    basePayload.userCoreQuests = userCoreQuests.map((q) => ({
      id: q.id || '',
      mode: q.mode || 'reps',
      target: Number(q.target) || 0,
      pendingDelete: Boolean(q.pendingDelete)
    }));
    const normalizedUp = {};
    for (const key of userProgressKeys) {
      const p = rawUserProgress[key] || {};
      normalizedUp[key] = {
        reps: Number(p.reps) || 0,
        elapsedSeconds: Number(p.elapsedSeconds) || 0,
        completed: Boolean(p.completed),
        completedAt: p.completedAt ?? null
      };
    }
    basePayload.coreQuests.userProgress = normalizedUp;
  }

  return JSON.stringify(basePayload);
}

export function computeStateSignature(state) {
  return fnv1aHex(canonicalPayload(state));
}

export function signState(state) {
  if (!state || typeof state !== 'object') return state;
  return {
    ...state,
    _integritySig: computeStateSignature(state)
  };
}

export function verifyStateIntegrity(state, nowMs = Date.now()) {
  if (!state || typeof state !== 'object') {
    return { valid: false, reason: 'Corrupted state object detected.' };
  }

  const expected = computeStateSignature(state);
  if (!state._integritySig || state._integritySig !== expected) {
    return { valid: false, reason: 'Manual localStorage modification detected.' };
  }

  const cq = state.coreQuests || {};
  if (typeof cq.lastRepSetAt === 'number' && cq.lastRepSetAt > nowMs + FUTURE_DRIFT_TOLERANCE_MS) {
    return { valid: false, reason: 'Rep cooldown timestamp tampered into the future.' };
  }
  if (typeof cq.plankLastTickAt === 'number' && cq.plankLastTickAt > nowMs + FUTURE_DRIFT_TOLERANCE_MS) {
    return { valid: false, reason: 'Plank timer timestamp tampered into the future.' };
  }

  const userProgress =
    cq.userProgress && typeof cq.userProgress === 'object' ? cq.userProgress : {};
  for (const prog of Object.values(userProgress)) {
    if (!prog || typeof prog !== 'object') continue;
    if (typeof prog.lastTickAt === 'number' && prog.lastTickAt > nowMs + FUTURE_DRIFT_TOLERANCE_MS) {
      return { valid: false, reason: 'Core quest timer timestamp tampered into the future.' };
    }
    if (typeof prog.completedAt === 'number' && prog.completedAt > nowMs + FUTURE_DRIFT_TOLERANCE_MS) {
      return { valid: false, reason: 'Core quest completion timestamp tampered into the future.' };
    }
  }

  const tasks = Array.isArray(state.dailyTasks) ? state.dailyTasks : [];
  for (const t of tasks) {
    if (typeof t.completedAt === 'number' && t.completedAt > nowMs + FUTURE_DRIFT_TOLERANCE_MS) {
      return { valid: false, reason: 'Task completion timestamp tampered into the future.' };
    }
    const total = Number(t.focusSecondsTotal) || 0;
    const elapsed = Number(t.focusElapsedSeconds) || 0;
    if (total > 0 && elapsed > total + 5) {
      return { valid: false, reason: 'Focus timer elapsed duration exceeded target.' };
    }
  }

  return { valid: true, reason: null };
}
