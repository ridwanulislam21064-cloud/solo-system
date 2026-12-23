import {
  CORE_EXERCISES,
  REP_COOLDOWN_MS,
  getCoreQuestTargetsForLevel
} from '../config/coreQuestConfig.js';
import { getPreviousRank, getRankForLevel, getRankIndex } from '../config/ranks.js';
import { canClearPenalty, generatePenaltyQuest } from './penaltyEngine.js';

export const CURSE_OF_SLOTH_MS = 48 * 60 * 60 * 1000;
export const DIGITAL_LOCKDOWN_MS = 24 * 60 * 60 * 1000;
export const MIN_PROOF_NOTE_CHARS = 12;
export const EXERCISE_QUEST_FATIGUE = 7;
export const OTHER_TASK_MP_COST = 5;

export function normalizeCategory(cat, fallback = 'other') {
  if (cat === 'exercise') return 'exercise';
  if (cat === 'other') return 'other';
  return fallback === 'exercise' ? 'exercise' : 'other';
}

export function normalizeUserCoreQuest(q) {
  if (!q || typeof q !== 'object') return null;
  const name = String(q.name || '').trim();
  if (!name) return null;
  const mode = q.mode === 'timer' || q.mode === 'verify' ? q.mode : 'reps';
  const category = normalizeCategory(q.category, 'exercise');
  const rawTarget = Math.floor(Number(q.target) || 0);
  const target =
    mode === 'verify'
      ? 1
      : mode === 'timer'
        ? Math.max(1, Math.min(240, rawTarget || 15))
        : Math.max(1, Math.min(999, rawTarget || 20));
  const xpReward = Number(q.xpReward) > 0 ? Number(q.xpReward) : mode === 'verify' ? 25 : 30;
  let pendingUpdate = null;
  if (q.pendingUpdate && typeof q.pendingUpdate === 'object') {
    const puName = String(q.pendingUpdate.name || name).trim() || name;
    const puMode =
      q.pendingUpdate.mode === 'timer' || q.pendingUpdate.mode === 'verify'
        ? q.pendingUpdate.mode
        : q.pendingUpdate.mode === 'reps'
          ? 'reps'
          : mode;
    const puCat = normalizeCategory(q.pendingUpdate.category, category);
    const puRawTarget = Math.floor(Number(q.pendingUpdate.target) || 0);
    const puTarget =
      puMode === 'verify'
        ? 1
        : puMode === 'timer'
          ? Math.max(1, Math.min(240, puRawTarget || 15))
          : Math.max(1, Math.min(999, puRawTarget || 20));
    pendingUpdate = {
      name: puName,
      category: puCat,
      mode: puMode,
      target: puTarget
    };
  }
  return {
    id: String(q.id || `ucq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    name,
    category,
    mode,
    target,
    xpReward,
    createdAt: typeof q.createdAt === 'number' ? q.createdAt : Date.now(),
    pendingDelete: Boolean(q.pendingDelete),
    pendingUpdate
  };
}

export function migrateState(base, incoming) {
  if (!incoming || typeof incoming !== 'object') return base;
  const incomingTasks = Array.isArray(incoming.dailyTasks) ? incoming.dailyTasks : base.dailyTasks;
  const migratedTasks = incomingTasks.map((t) =>
    t && typeof t === 'object'
      ? {
          ...t,
          category: normalizeCategory(t.category, 'other')
        }
      : t
  );
  const incomingUserCore = Array.isArray(incoming.userCoreQuests)
    ? incoming.userCoreQuests.map(normalizeUserCoreQuest).filter(Boolean)
    : base.userCoreQuests || [];

  return {
    ...base,
    ...incoming,
    stats: { ...base.stats, ...(incoming.stats || {}) },
    debuffs: { ...base.debuffs, ...(incoming.debuffs || {}) },
    gracePeriod: { ...base.gracePeriod, ...(incoming.gracePeriod || {}) },
    coreQuests: {
      ...base.coreQuests,
      ...(incoming.coreQuests || {}),
      reps: { ...base.coreQuests.reps, ...(incoming.coreQuests?.reps || {}) },
      xpAwardedIds: Array.isArray(incoming.coreQuests?.xpAwardedIds)
        ? incoming.coreQuests.xpAwardedIds
        : base.coreQuests.xpAwardedIds,
      userProgress: {
        ...(base.coreQuests.userProgress || {}),
        ...(incoming.coreQuests?.userProgress && typeof incoming.coreQuests.userProgress === 'object'
          ? incoming.coreQuests.userProgress
          : {})
      }
    },
    userCoreQuests: incomingUserCore,
    lockInStatus: { ...base.lockInStatus, ...(incoming.lockInStatus || {}) },
    penaltyState: { ...base.penaltyState, ...(incoming.penaltyState || {}) },
    settings: { ...base.settings, ...(incoming.settings || {}) },
    dailyTasks: migratedTasks
  };
}

export function computeProportionalExerciseFatigue(prevValue, nextValue, target) {
  const safeTarget = Math.max(1, Number(target) || 1);
  const prevCapped = Math.max(0, Math.min(safeTarget, Number(prevValue) || 0));
  const nextCapped = Math.max(0, Math.min(safeTarget, Number(nextValue) || 0));
  const prevBucket = Math.round((prevCapped / safeTarget) * EXERCISE_QUEST_FATIGUE);
  const nextBucket = Math.round((nextCapped / safeTarget) * EXERCISE_QUEST_FATIGUE);
  return Math.max(0, nextBucket - prevBucket);
}

export function computeOtherTaskFatigue(durationMinutes = 0) {
  return Number(durationMinutes) >= 30 ? 2 : 1;
}

export function getRepStepAmounts(target, remaining, isBuiltIn = false) {
  const rem = Math.max(0, Math.floor(Number(remaining) || 0));
  if (rem <= 0) return [];
  if (isBuiltIn) {
    const steps = [];
    if (rem >= 10) steps.push(10);
    if (rem >= 20) steps.push(20);
    return steps;
  }
  if (rem < 10) return [rem];
  if (rem === 10) return [10];
  if (rem < 20) return [10, rem];
  return [10, 20];
}

export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function xpRequiredForLevel(level) {
  const lv = Math.max(1, Math.floor(Number(level) || 1));
  return Math.round(100 + (lv - 1) * 45 + Math.pow(lv, 1.35) * 12);
}

export function createFreshCoreQuests(dateKey) {
  return {
    dateKey,
    reps: {
      pushups: 0,
      squats: 0,
      situps: 0,
      burpees: 0
    },
    plankElapsedSeconds: 0,
    plankRunning: false,
    plankLastTickAt: null,
    lastRepSetAt: null,
    xpAwardedIds: [],
    userProgress: {}
  };
}

export function createInitialState(now = new Date(), { name } = {}) {
  const today = getLocalDateKey(now);
  const cleanName = typeof name === 'string' && name.trim() ? name.trim().toUpperCase() : 'SUNG JINWOO';
  return {
    schemaVersion: 2,
    name: cleanName,
    customTitle: null,
    level: 1,
    xp: 0,
    hp: 100,
    maxHp: 100,
    mp: 100,
    maxMp: 100,
    fatigue: 0,
    stats: {
      STR: 10,
      AGI: 10,
      PER: 10,
      VIT: 10,
      INT: 10
    },
    availablePoints: 5,
    streak: 0,
    consecutiveMisses: 0,
    hudAlertState: 'normal', // 'normal' | 'warning' | 'penalty' | 'dead'
    lastEventMessage: 'Day 1 initialized. Grace Period active today — complete your Core Quests and set up your schedule.',
    debuffs: {
      curseOfSlothUntil: null
    },
    gracePeriod: {
      graceDateKey: today,
      enforcedEarly: false
    },
    coreQuests: createFreshCoreQuests(today),
    userCoreQuests: [],
    dailyTasks: [],
    lockInStatus: {
      dateKey: today,
      deadlineTime: '10:00', // HH:MM (24h)
      deadlineMode: 'same_day', // 'same_day' (default 10:00 AM) | 'prior_night' (23:59 prior night)
      lockedIn: false,
      missedDeadline: false,
      forcedInjected: false
    },
    penaltyState: {
      active: false,
      difficulty: 'standard',
      rankKey: 'e',
      levelAtTrigger: 1,
      triggeredAt: null,
      exercises: [],
      plankSecondsTotal: 0,
      plankSecondsRemaining: 0,
      plankRunning: false,
      digitalLockdownUntil: null
    },
    settings: {
      previewRankKey: null,
      dockHidden: false,
      maintenanceMode: false,
      lockdownEnabled: false,
      allowProductivityAndPdf: true,
      allowUpgradeTools: true,
      allowGmailAndClassroom: false,
      allowGitHub: false,
      allowAndroidBuildTools: false,
      blockerEnabled: false,
      blockedProcesses: ['Valorant.exe', 'LeagueClient.exe', 'steam.exe'],
      blockedDomains: ['reddit.com', 'twitch.tv', 'youtube.com'],
      firebaseConfig: null,
      syncPlayerId: 'hunter-primary-001'
    },
    updatedAtClient: now.getTime()
  };
}

export function isGraceDayActive(state, now = new Date()) {
  if (!state?.gracePeriod?.graceDateKey) return false;
  if (state.gracePeriod.enforcedEarly) return false;
  return state.gracePeriod.graceDateKey === getLocalDateKey(now);
}

export function isEnforcementPaused(state, now = new Date()) {
  return Boolean(state?.settings?.maintenanceMode) || isGraceDayActive(state, now);
}

export function activateEnforcementNow(state, now = new Date()) {
  return {
    ...state,
    gracePeriod: {
      ...(state.gracePeriod || {}),
      enforcedEarly: true
    },
    lastEventMessage: 'Automatic Lock-in & Midnight enforcement activated immediately.',
    updatedAtClient: now.getTime()
  };
}

export function factoryResetState(state, now = new Date()) {
  const fresh = createInitialState(now, { name: state?.name });
  return {
    ...fresh,
    settings: {
      ...fresh.settings,
      firebaseConfig: state?.settings?.firebaseConfig || null,
      syncPlayerId: state?.settings?.syncPlayerId || 'hunter-primary-001',
      lockdownEnabled: Boolean(state?.settings?.lockdownEnabled),
      allowProductivityAndPdf: state?.settings?.allowProductivityAndPdf !== false,
      allowUpgradeTools: state?.settings?.allowUpgradeTools !== false,
      allowGmailAndClassroom: Boolean(state?.settings?.allowGmailAndClassroom),
      allowGitHub: Boolean(state?.settings?.allowGitHub),
      allowAndroidBuildTools: Boolean(state?.settings?.allowAndroidBuildTools),
      blockerEnabled: Boolean(state?.settings?.blockerEnabled),
      blockedProcesses: state?.settings?.blockedProcesses || fresh.settings.blockedProcesses,
      blockedDomains: state?.settings?.blockedDomains || fresh.settings.blockedDomains,
      maintenanceMode: false,
      previewRankKey: null
    },
    lockInStatus: {
      ...fresh.lockInStatus,
      deadlineTime: state?.lockInStatus?.deadlineTime || '10:00',
      deadlineMode: state?.lockInStatus?.deadlineMode || 'same_day'
    },
    lastEventMessage: '[SYSTEM RESET] Clean Day 1 initialized. Grace Period active today.'
  };
}

export function applyIntegrityPenalty(state, reason, nowMs = Date.now()) {
  const nextHp = Math.max(0, (Number(state.hp) || 0) - 5);
  return {
    ...state,
    hp: nextHp,
    hudAlertState: nextHp <= 0 ? 'dead' : state.hudAlertState,
    lastEventMessage: `[SYSTEM INTEGRITY WARNING] -5 HP: ${reason || 'Manual state tampering detected.'}`,
    updatedAtClient: nowMs
  };
}

export function isCurseOfSlothActive(state, nowMs = Date.now()) {
  return Boolean(state?.debuffs?.curseOfSlothUntil && state.debuffs.curseOfSlothUntil > nowMs);
}

export function isDigitalLockdownActive(state, nowMs = Date.now()) {
  if (state?.penaltyState?.active) return true;
  return Boolean(
    state?.penaltyState?.digitalLockdownUntil && state.penaltyState.digitalLockdownUntil > nowMs
  );
}

export function getXpMultiplier(state, nowMs = Date.now()) {
  return isCurseOfSlothActive(state, nowMs) ? 0.5 : 1.0;
}

export function getStatBonuses(state, nowMs = Date.now()) {
  if (isCurseOfSlothActive(state, nowMs)) {
    // Curse of Sloth locks bonus rewards
    return { STR: 0, AGI: 0, PER: 0, VIT: 0, INT: 0 };
  }
  const rank = getRankForLevel(state.level);
  const streakBonus = Math.min(15, Math.floor((state.streak || 0) / 2));
  const base = rank.statBonusBase;
  return {
    STR: base + streakBonus,
    AGI: base + Math.floor(streakBonus * 0.8),
    PER: Math.floor(base * 0.85) + Math.floor(streakBonus * 0.6),
    VIT: base + streakBonus,
    INT: Math.floor(base * 0.9) + Math.floor(streakBonus * 0.8)
  };
}

export function awardXp(state, rawXp, nowMs = Date.now()) {
  const mult = getXpMultiplier(state, nowMs);
  const gained = Math.max(0, Math.round(rawXp * mult));
  let level = state.level;
  let xp = state.xp + gained;
  let availablePoints = state.availablePoints;
  let maxHp = state.maxHp;
  let maxMp = state.maxMp;
  let hp = state.hp;
  let mp = state.mp;
  let leveledUp = false;

  while (xp >= xpRequiredForLevel(level)) {
    xp -= xpRequiredForLevel(level);
    level += 1;
    availablePoints += 5;
    maxHp += 10;
    maxMp += 10;
    hp = maxHp;
    mp = maxMp;
    leveledUp = true;
  }

  return {
    ...state,
    level,
    xp,
    availablePoints,
    maxHp,
    maxMp,
    hp,
    mp,
    lastEventMessage: leveledUp
      ? `[LEVEL UP!] Reached Level ${level} (${getRankForLevel(level).label})! +5 Ability Points.`
      : state.lastEventMessage,
    updatedAtClient: nowMs
  };
}

export function spendAbilityPoint(state, statKey) {
  const validKeys = ['STR', 'AGI', 'PER', 'VIT', 'INT'];
  if (!validKeys.includes(statKey) || state.availablePoints <= 0) return state;

  const nextStats = {
    ...state.stats,
    [statKey]: (state.stats[statKey] || 10) + 1
  };
  const maxHp = statKey === 'VIT' ? state.maxHp + 5 : state.maxHp;
  const hp = statKey === 'VIT' ? Math.min(maxHp, state.hp + 5) : state.hp;
  const maxMp = statKey === 'INT' ? state.maxMp + 5 : state.maxMp;
  const mp = statKey === 'INT' ? Math.min(maxMp, state.mp + 5) : state.mp;

  return {
    ...state,
    stats: nextStats,
    availablePoints: state.availablePoints - 1,
    maxHp,
    hp,
    maxMp,
    mp,
    updatedAtClient: Date.now()
  };
}

/**
 * Computes active Core Daily Quest progress based strictly on the player's LIVE level,
 * plus any permanent user-added Core Daily Quests.
 * Mid-day rank-ups automatically preserve logged reps/seconds toward higher targets.
 */
export function getCoreQuestProgress(state) {
  const targets = getCoreQuestTargetsForLevel(state?.level || 1);
  const cq = state?.coreQuests || createFreshCoreQuests(getLocalDateKey());
  const reps = cq.reps || {};
  const userProgress = cq.userProgress || {};

  const builtIns = CORE_EXERCISES.map((ex) => {
    const target = Number(targets[ex.id]) || 0;
    if (target <= 0) return null;

    const rawCurrent =
      ex.type === 'timer'
        ? Math.max(0, Number(cq.plankElapsedSeconds) || 0)
        : Math.max(0, Number(reps[ex.id]) || 0);
    const current = Math.min(target, rawCurrent);
    const remaining = Math.max(0, target - current);

    return {
      ...ex,
      category: 'exercise',
      mode: ex.type,
      isUserAdded: false,
      target,
      current,
      remaining,
      completed: remaining <= 0
    };
  }).filter(Boolean);

  const userQuests = (Array.isArray(state?.userCoreQuests) ? state.userCoreQuests : [])
    .map((q) => {
      if (!q || !q.id) return null;
      const mode = q.mode === 'timer' || q.mode === 'verify' ? q.mode : 'reps';
      const category = normalizeCategory(q.category, 'exercise');
      const prog = userProgress[q.id] || {};

      if (mode === 'timer') {
        const targetMinutes = Math.max(1, Math.floor(Number(q.target) || 1));
        const target = targetMinutes * 60;
        const current = Math.min(target, Math.max(0, Number(prog.elapsedSeconds) || 0));
        const remaining = Math.max(0, target - current);
        return {
          id: q.id,
          name: q.name,
          type: 'timer',
          mode: 'timer',
          category,
          xpReward: Number(q.xpReward) || 30,
          isUserAdded: true,
          pendingDelete: Boolean(q.pendingDelete),
          pendingUpdate: q.pendingUpdate || null,
          targetMinutes,
          target,
          current,
          remaining,
          running: Boolean(prog.running) && remaining > 0,
          completed: remaining <= 0
        };
      }

      if (mode === 'verify') {
        const completed = Boolean(prog.completed);
        return {
          id: q.id,
          name: q.name,
          type: 'verify',
          mode: 'verify',
          category,
          xpReward: Number(q.xpReward) || 25,
          isUserAdded: true,
          pendingDelete: Boolean(q.pendingDelete),
          pendingUpdate: q.pendingUpdate || null,
          target: 1,
          current: completed ? 1 : 0,
          remaining: completed ? 0 : 1,
          completed,
          completedAt: prog.completedAt || null,
          proof: prog.proof || null
        };
      }

      const target = Math.max(1, Math.floor(Number(q.target) || 10));
      const current = Math.min(target, Math.max(0, Number(prog.reps) || 0));
      const remaining = Math.max(0, target - current);
      return {
        id: q.id,
        name: q.name,
        type: 'reps',
        mode: 'reps',
        category,
        xpReward: Number(q.xpReward) || 30,
        isUserAdded: true,
        pendingDelete: Boolean(q.pendingDelete),
        pendingUpdate: q.pendingUpdate || null,
        target,
        current,
        remaining,
        completed: remaining <= 0
      };
    })
    .filter(Boolean);

  return [...builtIns, ...userQuests];
}

export function areAllCoreQuestsComplete(state) {
  const active = getCoreQuestProgress(state);
  return active.length > 0 && active.every((q) => q.completed);
}

export function getRepCooldownRemainingMs(state, nowMs = Date.now()) {
  const lastAt = state?.coreQuests?.lastRepSetAt;
  if (!lastAt || typeof lastAt !== 'number') return 0;
  return Math.max(0, REP_COOLDOWN_MS - (nowMs - lastAt));
}

export function logCoreReps(state, exerciseId, amount, nowMs = Date.now()) {
  if (getRepCooldownRemainingMs(state, nowMs) > 0) return state;

  const progress = getCoreQuestProgress(state);
  const entry = progress.find((q) => q.id === exerciseId && q.type === 'reps');
  if (!entry || entry.completed) return state;

  const allowedSteps = getRepStepAmounts(entry.target, entry.remaining, !entry.isUserAdded);
  if (!allowedSteps.includes(amount) || entry.remaining < amount) return state;

  const cq = state.coreQuests || createFreshCoreQuests(getLocalDateKey(new Date(nowMs)));
  const userProgress = cq.userProgress || {};
  const prevReps = entry.isUserAdded
    ? Math.max(0, Number(userProgress[exerciseId]?.reps) || 0)
    : Math.max(0, Number(cq.reps?.[exerciseId]) || 0);
  const nextReps = Math.min(entry.target, prevReps + amount);
  const newlyCompleted = nextReps >= entry.target;
  const awardedIds = Array.isArray(cq.xpAwardedIds) ? cq.xpAwardedIds : [];
  const shouldAwardXp = newlyCompleted && !awardedIds.includes(exerciseId);

  let fatigueGain = 0;
  let mpDelta = 0;
  if (entry.category === 'exercise') {
    fatigueGain = computeProportionalExerciseFatigue(prevReps, nextReps, entry.target);
  } else if (shouldAwardXp) {
    fatigueGain = computeOtherTaskFatigue(0);
    mpDelta = -OTHER_TASK_MP_COST;
  }

  const nextCoreQuests = entry.isUserAdded
    ? {
        ...cq,
        userProgress: {
          ...userProgress,
          [exerciseId]: {
            ...(userProgress[exerciseId] || {}),
            reps: nextReps,
            completed: newlyCompleted
          }
        },
        lastRepSetAt: nowMs,
        xpAwardedIds: shouldAwardXp ? [...awardedIds, exerciseId] : awardedIds
      }
    : {
        ...cq,
        reps: {
          ...(cq.reps || {}),
          [exerciseId]: nextReps
        },
        lastRepSetAt: nowMs,
        xpAwardedIds: shouldAwardXp ? [...awardedIds, exerciseId] : awardedIds
      };

  let nextState = {
    ...state,
    coreQuests: nextCoreQuests,
    fatigue: Math.max(0, Math.min(100, (state.fatigue || 0) + fatigueGain)),
    mp: Math.max(0, Math.min(state.maxMp, (state.mp || 0) + mpDelta)),
    lastEventMessage: newlyCompleted
      ? `[CORE QUEST COMPLETE] ${entry.name} (${entry.target} / ${entry.target}) finished!`
      : `Logged +${amount} ${entry.name} (${nextReps} / ${entry.target}). 25s set cooldown active.`,
    updatedAtClient: nowMs
  };

  if (shouldAwardXp) {
    nextState = awardXp(nextState, entry.xpReward, nowMs);
  }
  return nextState;
}

export function toggleCorePlankTimer(state, nowMs = Date.now()) {
  const targets = getCoreQuestTargetsForLevel(state.level);
  const targetSec = Number(targets.plank) || 60;
  const cq = state.coreQuests || createFreshCoreQuests(getLocalDateKey(new Date(nowMs)));
  const elapsed = Math.max(0, Number(cq.plankElapsedSeconds) || 0);

  if (elapsed >= targetSec) {
    return {
      ...state,
      coreQuests: {
        ...cq,
        plankRunning: false,
        plankLastTickAt: null
      },
      updatedAtClient: nowMs
    };
  }

  const nextRunning = !cq.plankRunning;
  return {
    ...state,
    coreQuests: {
      ...cq,
      plankRunning: nextRunning,
      plankLastTickAt: nextRunning ? nowMs : null
    },
    updatedAtClient: nowMs
  };
}

export function tickCorePlankTimer(state, nowMs = Date.now()) {
  const cq = state?.coreQuests;
  if (!cq || !cq.plankRunning) return state;

  const targets = getCoreQuestTargetsForLevel(state.level);
  const targetSec = Number(targets.plank) || 60;
  const prevElapsed = Math.max(0, Number(cq.plankElapsedSeconds) || 0);

  if (prevElapsed >= targetSec) {
    return {
      ...state,
      coreQuests: {
        ...cq,
        plankRunning: false,
        plankLastTickAt: null
      },
      updatedAtClient: nowMs
    };
  }

  const rawDelta = cq.plankLastTickAt ? Math.floor((nowMs - cq.plankLastTickAt) / 1000) : 1;
  const deltaSec = Math.max(0, Math.min(5, rawDelta));
  if (deltaSec <= 0) return state;

  const nextElapsed = Math.min(targetSec, prevElapsed + deltaSec);
  const done = nextElapsed >= targetSec;
  const awardedIds = Array.isArray(cq.xpAwardedIds) ? cq.xpAwardedIds : [];
  const shouldAwardXp = done && !awardedIds.includes('plank');
  const plankDef = CORE_EXERCISES.find((e) => e.id === 'plank');

  const totalMins = Math.max(1, Math.ceil(targetSec / 60));
  const prevMins = Math.floor(prevElapsed / 60);
  const nextMins = done ? totalMins : Math.floor(nextElapsed / 60);
  const fatigueGain =
    nextMins > prevMins ? computeProportionalExerciseFatigue(prevMins, nextMins, totalMins) : 0;

  let nextState = {
    ...state,
    coreQuests: {
      ...cq,
      plankElapsedSeconds: nextElapsed,
      plankRunning: done ? false : true,
      plankLastTickAt: done ? null : nowMs,
      xpAwardedIds: shouldAwardXp ? [...awardedIds, 'plank'] : awardedIds
    },
    fatigue: Math.max(0, Math.min(100, (state.fatigue || 0) + fatigueGain)),
    lastEventMessage: done
      ? `[CORE QUEST COMPLETE] Plank (${Math.round(targetSec / 60)} min) held to 00:00!`
      : state.lastEventMessage,
    updatedAtClient: nowMs
  };

  if (shouldAwardXp) {
    nextState = awardXp(nextState, plankDef?.xpReward || 35, nowMs);
  }
  return nextState;
}

export function toggleUserCoreTimer(state, questId, nowMs = Date.now()) {
  const quest = (state.userCoreQuests || []).find((q) => q.id === questId && q.mode === 'timer');
  if (!quest) return state;

  const targetSec = Math.max(1, Math.floor(Number(quest.target) || 1)) * 60;
  const cq = state.coreQuests || createFreshCoreQuests(getLocalDateKey(new Date(nowMs)));
  const userProgress = cq.userProgress || {};
  const prog = userProgress[questId] || {};
  const elapsed = Math.max(0, Number(prog.elapsedSeconds) || 0);

  if (elapsed >= targetSec) {
    return {
      ...state,
      coreQuests: {
        ...cq,
        userProgress: {
          ...userProgress,
          [questId]: {
            ...prog,
            running: false,
            lastTickAt: null
          }
        }
      },
      updatedAtClient: nowMs
    };
  }

  const nextRunning = !prog.running;
  return {
    ...state,
    coreQuests: {
      ...cq,
      userProgress: {
        ...userProgress,
        [questId]: {
          ...prog,
          elapsedSeconds: elapsed,
          running: nextRunning,
          lastTickAt: nextRunning ? nowMs : null
        }
      }
    },
    updatedAtClient: nowMs
  };
}

export function tickUserCoreTimers(state, nowMs = Date.now()) {
  const quests = (state.userCoreQuests || []).filter((q) => q.mode === 'timer');
  if (quests.length === 0) return state;

  const cq = state.coreQuests || createFreshCoreQuests(getLocalDateKey(new Date(nowMs)));
  const userProgress = cq.userProgress || {};
  let changed = false;
  let nextUserProgress = { ...userProgress };
  let awardedIds = Array.isArray(cq.xpAwardedIds) ? [...cq.xpAwardedIds] : [];
  let fatigueGainTotal = 0;
  let mpDeltaTotal = 0;
  let xpToAwardTotal = 0;
  let lastMessage = state.lastEventMessage;

  for (const quest of quests) {
    const prog = nextUserProgress[quest.id];
    if (!prog || !prog.running) continue;

    const targetMins = Math.max(1, Math.floor(Number(quest.target) || 1));
    const targetSec = targetMins * 60;
    const prevElapsed = Math.max(0, Number(prog.elapsedSeconds) || 0);

    if (prevElapsed >= targetSec) {
      changed = true;
      nextUserProgress[quest.id] = {
        ...prog,
        running: false,
        lastTickAt: null
      };
      continue;
    }

    const rawDelta = prog.lastTickAt ? Math.floor((nowMs - prog.lastTickAt) / 1000) : 1;
    const deltaSec = Math.max(0, Math.min(5, rawDelta));
    if (deltaSec <= 0) continue;

    changed = true;
    const nextElapsed = Math.min(targetSec, prevElapsed + deltaSec);
    const done = nextElapsed >= targetSec;
    const shouldAwardXp = done && !awardedIds.includes(quest.id);
    if (shouldAwardXp) {
      awardedIds.push(quest.id);
      xpToAwardTotal += Number(quest.xpReward) || 30;
    }

    const cat = normalizeCategory(quest.category, 'exercise');
    if (cat === 'exercise') {
      const prevMins = Math.floor(prevElapsed / 60);
      const nextMins = done ? targetMins : Math.floor(nextElapsed / 60);
      if (nextMins > prevMins) {
        fatigueGainTotal += computeProportionalExerciseFatigue(prevMins, nextMins, targetMins);
      }
    } else if (shouldAwardXp) {
      fatigueGainTotal += computeOtherTaskFatigue(targetMins);
      mpDeltaTotal -= OTHER_TASK_MP_COST;
    }

    if (done) {
      lastMessage = `[CORE QUEST COMPLETE] ${quest.name} (${targetMins} min) finished!`;
    }

    nextUserProgress[quest.id] = {
      ...prog,
      elapsedSeconds: nextElapsed,
      running: done ? false : true,
      lastTickAt: done ? null : nowMs,
      completed: done
    };
  }

  if (!changed) return state;

  let nextState = {
    ...state,
    coreQuests: {
      ...cq,
      userProgress: nextUserProgress,
      xpAwardedIds: awardedIds
    },
    fatigue: Math.max(0, Math.min(100, (state.fatigue || 0) + fatigueGainTotal)),
    mp: Math.max(0, Math.min(state.maxMp, (state.mp || 0) + mpDeltaTotal)),
    lastEventMessage: lastMessage,
    updatedAtClient: nowMs
  };

  if (xpToAwardTotal > 0) {
    nextState = awardXp(nextState, xpToAwardTotal, nowMs);
  }
  return nextState;
}

export function completeUserCoreHabitVerified(state, questId, proof = {}, nowMs = Date.now()) {
  const quest = (state.userCoreQuests || []).find((q) => q.id === questId && q.mode === 'verify');
  if (!quest) return state;

  const cq = state.coreQuests || createFreshCoreQuests(getLocalDateKey(new Date(nowMs)));
  const userProgress = cq.userProgress || {};
  const prog = userProgress[questId] || {};
  if (prog.completed) return state;

  const cleanNote = String(proof.note || '').trim();
  const fileName = proof.fileName ? String(proof.fileName).trim() : null;
  const fileSize = typeof proof.fileSize === 'number' ? proof.fileSize : null;
  if (cleanNote.length < MIN_PROOF_NOTE_CHARS && !fileName) {
    return state;
  }

  const awardedIds = Array.isArray(cq.xpAwardedIds) ? cq.xpAwardedIds : [];
  const shouldAwardXp = !awardedIds.includes(questId);
  const cat = normalizeCategory(quest.category, 'exercise');
  const fatigueGain = cat === 'exercise' ? EXERCISE_QUEST_FATIGUE : computeOtherTaskFatigue(0);
  const mpDelta = cat === 'exercise' ? 0 : -OTHER_TASK_MP_COST;

  let nextState = {
    ...state,
    coreQuests: {
      ...cq,
      userProgress: {
        ...userProgress,
        [questId]: {
          ...prog,
          completed: true,
          completedAt: nowMs,
          proof: {
            note: cleanNote,
            fileName,
            fileSize,
            verifiedAt: nowMs
          }
        }
      },
      xpAwardedIds: shouldAwardXp ? [...awardedIds, questId] : awardedIds
    },
    fatigue: Math.max(0, Math.min(100, (state.fatigue || 0) + fatigueGain)),
    mp: Math.max(0, Math.min(state.maxMp, (state.mp || 0) + mpDelta)),
    lastEventMessage: `[CORE HABIT VERIFIED] "${quest.name}" locked & rewarded.`,
    updatedAtClient: nowMs
  };

  if (shouldAwardXp) {
    nextState = awardXp(nextState, Number(quest.xpReward) || 25, nowMs);
  }
  return nextState;
}

export function addUserCoreQuest(state, { name, category, mode, target } = {}, nowMs = Date.now()) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return state;

  const normalized = normalizeUserCoreQuest({
    id: `ucq_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    category: normalizeCategory(category, 'exercise'),
    mode: mode === 'timer' || mode === 'verify' ? mode : 'reps',
    target,
    createdAt: nowMs,
    pendingDelete: false,
    pendingUpdate: null
  });
  if (!normalized) return state;

  const existing = Array.isArray(state.userCoreQuests) ? state.userCoreQuests : [];
  return {
    ...state,
    userCoreQuests: [...existing, normalized],
    lastEventMessage: `[CORE QUEST ADDED] "${normalized.name}" added permanently to Daily Core Quests.`,
    updatedAtClient: nowMs
  };
}

export function editUserCoreQuest(state, questId, updates = {}, now = new Date()) {
  const nowMs = now.getTime();
  if (state.penaltyState?.active) {
    return {
      ...state,
      lastEventMessage: '[LOCKED] Cannot edit Core Quests while Penalty Zone is active.',
      updatedAtClient: nowMs
    };
  }

  const list = Array.isArray(state.userCoreQuests) ? state.userCoreQuests : [];
  const existing = list.find((q) => q.id === questId);
  if (!existing) return state;

  const cleanName = String(updates.name ?? existing.name).trim() || existing.name;
  const nextCategory = normalizeCategory(updates.category, existing.category);
  const nextMode =
    updates.mode === 'reps' || updates.mode === 'timer' || updates.mode === 'verify'
      ? updates.mode
      : existing.mode;
  const rawTarget = Math.floor(Number(updates.target ?? existing.target) || 0);
  const nextTarget =
    nextMode === 'verify'
      ? 1
      : nextMode === 'timer'
        ? Math.max(1, Math.min(240, rawTarget || 15))
        : Math.max(1, Math.min(999, rawTarget || 20));

  const immediateAllowed = isEnforcementPaused(state, now);
  const modeChanged = nextMode !== existing.mode;
  const targetLowered = nextMode !== 'verify' && !modeChanged && nextTarget < existing.target;
  const mustDefer = !immediateAllowed && (modeChanged || targetLowered);

  if (mustDefer) {
    return {
      ...state,
      userCoreQuests: list.map((q) =>
        q.id === questId
          ? {
              ...q,
              pendingUpdate: {
                name: cleanName,
                category: nextCategory,
                mode: nextMode,
                target: nextTarget
              }
            }
          : q
      ),
      lastEventMessage: `[PENDING FOR TOMORROW] "${existing.name}" target/mode change scheduled for midnight reset.`,
      updatedAtClient: nowMs
    };
  }

  const nextUserQuests = list.map((q) =>
    q.id === questId
      ? {
          ...q,
          name: cleanName,
          category: nextCategory,
          mode: nextMode,
          target: nextTarget,
          pendingUpdate: null
        }
      : q
  );

  // If mode changed during grace/maintenance, reset today's progress slot for that quest cleanly
  let nextCoreQuests = state.coreQuests;
  if (modeChanged && state.coreQuests?.userProgress?.[questId]) {
    const nextUp = { ...state.coreQuests.userProgress };
    delete nextUp[questId];
    nextCoreQuests = { ...state.coreQuests, userProgress: nextUp };
  }

  return {
    ...state,
    coreQuests: nextCoreQuests,
    userCoreQuests: nextUserQuests,
    lastEventMessage: `[CORE QUEST UPDATED] "${cleanName}" updated immediately.`,
    updatedAtClient: nowMs
  };
}

export function deleteUserCoreQuest(state, questId, now = new Date()) {
  const nowMs = now.getTime();
  if (state.penaltyState?.active) {
    return {
      ...state,
      lastEventMessage: '[LOCKED] Cannot delete Core Quests while Penalty Zone is active.',
      updatedAtClient: nowMs
    };
  }

  const list = Array.isArray(state.userCoreQuests) ? state.userCoreQuests : [];
  const existing = list.find((q) => q.id === questId);
  if (!existing) return state;

  if (isEnforcementPaused(state, now)) {
    const nextUp = { ...(state.coreQuests?.userProgress || {}) };
    delete nextUp[questId];
    return {
      ...state,
      coreQuests: {
        ...(state.coreQuests || createFreshCoreQuests(getLocalDateKey(now))),
        userProgress: nextUp
      },
      userCoreQuests: list.filter((q) => q.id !== questId),
      lastEventMessage: `[CORE QUEST REMOVED] "${existing.name}" removed.`,
      updatedAtClient: nowMs
    };
  }

  const nextPendingDelete = !existing.pendingDelete;
  return {
    ...state,
    userCoreQuests: list.map((q) =>
      q.id === questId ? { ...q, pendingDelete: nextPendingDelete } : q
    ),
    lastEventMessage: nextPendingDelete
      ? `[PENDING FOR TOMORROW] "${existing.name}" scheduled for removal at midnight.`
      : `[CANCELED] "${existing.name}" removal canceled.`,
    updatedAtClient: nowMs
  };
}

export function addDailyTask(state, title, options = {}) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) return state;

  const nowMs = options.nowMs || Date.now();
  const focusMinutes = Math.max(0, Math.min(240, Math.floor(Number(options.focusMinutes) || 0)));

  const task = {
    id: options.id || `task_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    category: normalizeCategory(options.category, 'other'),
    completed: false,
    completedAt: null,
    forced: Boolean(options.forced),
    xpReward: options.xpReward || (options.forced ? 45 : 35),
    createdAt: nowMs,
    focusMinutes,
    focusSecondsTotal: focusMinutes * 60,
    focusElapsedSeconds: 0,
    focusRunning: false,
    focusStartedAt: null,
    focusEndAt: null,
    proof: null
  };

  return {
    ...state,
    dailyTasks: [...state.dailyTasks, task],
    lockInStatus: {
      ...state.lockInStatus,
      lockedIn: true
    },
    updatedAtClient: nowMs
  };
}

export function toggleTaskFocusTimer(state, taskId, nowMs = Date.now()) {
  const target = (state.dailyTasks || []).find((t) => t.id === taskId);
  if (!target || target.completed) return state;
  const total = Number(target.focusSecondsTotal) || 0;
  const elapsed = Number(target.focusElapsedSeconds) || 0;
  if (total <= 0 || elapsed >= total) return state;

  const nextRunning = !target.focusRunning;
  const remainingSec = Math.max(0, total - elapsed);

  return {
    ...state,
    dailyTasks: state.dailyTasks.map((t) =>
      t.id === taskId
        ? {
            ...t,
            focusRunning: nextRunning,
            focusStartedAt: nextRunning ? nowMs : null,
            focusEndAt: nextRunning ? nowMs + remainingSec * 1000 : null
          }
        : t
    ),
    updatedAtClient: nowMs
  };
}

export function tickTaskFocusTimers(state, nowMs = Date.now()) {
  const tasks = state.dailyTasks || [];
  let changed = false;

  const nextTasks = tasks.map((t) => {
    if (t.completed || !t.focusRunning) return t;
    const total = Number(t.focusSecondsTotal) || 0;
    const elapsed = Number(t.focusElapsedSeconds) || 0;
    if (total <= 0 || elapsed >= total) {
      changed = true;
      return { ...t, focusRunning: false, focusStartedAt: null, focusEndAt: null };
    }

    const rawDelta = t.focusStartedAt ? Math.floor((nowMs - t.focusStartedAt) / 1000) : 1;
    const deltaSec = Math.max(0, Math.min(5, rawDelta));
    if (deltaSec <= 0) return t;

    changed = true;
    const nextElapsed = Math.min(total, elapsed + deltaSec);
    const done = nextElapsed >= total;
    return {
      ...t,
      focusElapsedSeconds: nextElapsed,
      focusRunning: done ? false : true,
      focusStartedAt: done ? null : nowMs,
      focusEndAt: done ? null : nowMs + Math.max(0, total - nextElapsed) * 1000
    };
  });

  if (!changed) return state;
  return {
    ...state,
    dailyTasks: nextTasks,
    updatedAtClient: nowMs
  };
}

export function completeCustomTaskVerified(state, taskId, proof = {}, nowMs = Date.now()) {
  const target = (state.dailyTasks || []).find((t) => t.id === taskId);
  if (!target || target.completed) return state; // Locked against re-completion / XP farming

  const focusTotal = Number(target.focusSecondsTotal) || 0;
  const focusElapsed = Number(target.focusElapsedSeconds) || 0;
  if (focusTotal > 0 && focusElapsed < focusTotal) {
    return state; // Minimum Focus Timer not yet finished
  }

  const cleanNote = String(proof.note || '').trim();
  const fileName = proof.fileName ? String(proof.fileName).trim() : null;
  const fileSize = typeof proof.fileSize === 'number' ? proof.fileSize : null;
  if (cleanNote.length < MIN_PROOF_NOTE_CHARS && !fileName) {
    return state; // Insufficient proof
  }

  const nextTasks = state.dailyTasks.map((t) =>
    t.id === taskId
      ? {
          ...t,
          completed: true,
          completedAt: nowMs,
          focusRunning: false,
          focusStartedAt: null,
          focusEndAt: null,
          proof: {
            note: cleanNote,
            fileName,
            fileSize,
            verifiedAt: nowMs
          }
        }
      : t
  );

  const taskCategory = normalizeCategory(target.category, 'other');
  const fatigueGain =
    taskCategory === 'exercise'
      ? EXERCISE_QUEST_FATIGUE
      : computeOtherTaskFatigue(target.focusMinutes || 0);
  const nextMp =
    taskCategory === 'exercise'
      ? state.mp
      : Math.max(0, (state.mp || 0) - OTHER_TASK_MP_COST);

  let nextState = {
    ...state,
    dailyTasks: nextTasks,
    fatigue: Math.max(0, Math.min(100, (state.fatigue || 0) + fatigueGain)),
    mp: nextMp,
    lastEventMessage: `[TASK VERIFIED] "${target.title}" locked & rewarded.`,
    updatedAtClient: nowMs
  };

  nextState = awardXp(nextState, target.xpReward || 35, nowMs);
  return nextState;
}

/**
 * Legacy helper retained for backward compatibility; rejects unchecking completed tasks.
 */
export function toggleDailyTask(state, taskId, nowMs = Date.now()) {
  const target = state.dailyTasks.find((t) => t.id === taskId);
  if (!target || target.completed) return state;
  return completeCustomTaskVerified(
    state,
    taskId,
    { note: 'Verified via automated check.' },
    nowMs
  );
}

export function deleteDailyTask(state, taskId) {
  const target = state.dailyTasks.find((t) => t.id === taskId);
  if (!target || target.forced || target.completed) return state; // Forced & verified tasks cannot be deleted
  const nextTasks = state.dailyTasks.filter((t) => t.id !== taskId);
  return {
    ...state,
    dailyTasks: nextTasks,
    lockInStatus: {
      ...state.lockInStatus,
      lockedIn: nextTasks.length > 0
    },
    updatedAtClient: Date.now()
  };
}

/**
 * Computes the Date object for today's Lock-in Deadline.
 */
export function getLockInDeadlineDate(lockInStatus, now = new Date()) {
  const [hhStr, mmStr] = String(lockInStatus?.deadlineTime || '10:00').split(':');
  const hh = Math.max(0, Math.min(23, parseInt(hhStr, 10) || 10));
  const mm = Math.max(0, Math.min(59, parseInt(mmStr, 10) || 0));

  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
  if (lockInStatus?.deadlineMode === 'prior_night') {
    // 23:59 of the prior night (effectively already passed at 00:00 of the current day)
    target.setDate(target.getDate() - 1);
    target.setHours(23, 59, 0, 0);
  }
  return target;
}

function generateForcedQuestsForLevel(level) {
  const rank = getRankForLevel(level);
  const focusMins = 45 + rank.tier * 10;
  const nowMs = Date.now();
  const baseFields = {
    category: 'other',
    completed: false,
    completedAt: null,
    forced: true,
    createdAt: nowMs,
    focusMinutes: 0,
    focusSecondsTotal: 0,
    focusElapsedSeconds: 0,
    focusRunning: false,
    focusStartedAt: null,
    focusEndAt: null,
    proof: null
  };
  return [
    {
      ...baseFields,
      id: `forced_focus_${nowMs}_1`,
      title: `[FORCED] Deep Focus Session (${focusMins} min, zero distractions)`,
      xpReward: 40
    },
    {
      ...baseFields,
      id: `forced_train_${nowMs}_2`,
      title: `[FORCED] Complete 1 Core Priority Milestone Before Midnight`,
      xpReward: 45
    },
    {
      ...baseFields,
      id: `forced_review_${nowMs}_3`,
      title: `[FORCED] System Audit: Plan Tomorrow's Tasks Before Lock-in`,
      xpReward: 35
    }
  ];
}

/**
 * Checks whether the Daily Lock-in Deadline was missed with 0 custom tasks added.
 * Respects Day-1 Grace Period and Setup / Maintenance Mode unless forceTrigger is true.
 */
export function checkLockInDeadline(state, now = new Date(), { forceTrigger = false } = {}) {
  if (state.hudAlertState === 'dead') return state;
  if (!forceTrigger && isEnforcementPaused(state, now)) return state;
  if (state.lockInStatus.missedDeadline || state.lockInStatus.forcedInjected) return state;
  if (!forceTrigger && state.dailyTasks.length > 0) return state;

  const deadline = getLockInDeadlineDate(state.lockInStatus, now);
  if (!forceTrigger && now.getTime() < deadline.getTime()) return state;

  const nextHp = Math.max(0, state.hp - 20);
  const forcedTasks = generateForcedQuestsForLevel(state.level);
  const isDead = nextHp <= 0;

  return {
    ...state,
    hp: nextHp,
    fatigue: Math.min(100, state.fatigue + 15),
    dailyTasks: [...state.dailyTasks, ...forcedTasks],
    hudAlertState: isDead ? 'dead' : state.hudAlertState === 'normal' ? 'warning' : state.hudAlertState,
    lockInStatus: {
      ...state.lockInStatus,
      dateKey: getLocalDateKey(now),
      lockedIn: true,
      missedDeadline: true,
      forcedInjected: true
    },
    lastEventMessage: isDead
      ? '[PLAYER DEAD] HP dropped to 0 after missing the Daily Lock-in Deadline!'
      : '[LOCK-IN MISSED] -20 HP deducted! System Forced Quests have been injected.',
    updatedAtClient: now.getTime()
  };
}

/**
 * Drops the player 1 rank tier (if above E-Rank), adjusting level to top of the previous tier.
 */
export function demoteRankOneTier(state) {
  const currentRank = getRankForLevel(state.level);
  if (currentRank.tier <= 0) {
    return { ...state, level: 1, xp: 0 };
  }
  const prevRank = getPreviousRank(currentRank.key);
  const demotedLevel = Number.isFinite(prevRank.maxLevel) ? prevRank.maxLevel : prevRank.minLevel;
  return {
    ...state,
    level: demotedLevel,
    xp: 0
  };
}

/**
 * Triggers a missed-day escalation (used at Midnight Rollover or via Penalty Simulator).
 * - Day 1 Miss: Warning State (Yellow HUD), -20 HP, 15% XP drain, 48h Curse of Sloth, Standard Penalty Quest
 * - Day 2 Miss: Penalty Zone (Blood Red HUD), -40 HP, 30% XP drain, Rank Demotion, 48h Curse of Sloth, Hard Penalty Quest + 24h Digital Lockdown
 * - Day 3+ Miss OR 0 HP: [PLAYER DEAD] Critical Reset / Permadeath
 */
export function applyMissedDayEscalation(state, now = new Date(), overrideMissDay = null) {
  const nowMs = now.getTime();
  const nextMisses = overrideMissDay !== null ? overrideMissDay : (state.consecutiveMisses || 0) + 1;

  // Day 3+ miss triggers immediate Permadeath
  if (nextMisses >= 3) {
    return {
      ...state,
      hp: 0,
      streak: 0,
      consecutiveMisses: nextMisses,
      hudAlertState: 'dead',
      penaltyState: { ...state.penaltyState, active: false },
      lastEventMessage: '[PLAYER DEAD] 3+ consecutive days failed. Permadeath protocol initiated.',
      updatedAtClient: nowMs
    };
  }

  let nextState = {
    ...state,
    streak: 0,
    consecutiveMisses: nextMisses,
    debuffs: {
      ...state.debuffs,
      curseOfSlothUntil: nowMs + CURSE_OF_SLOTH_MS
    },
    updatedAtClient: nowMs
  };

  if (nextMisses === 1) {
    const hpAfter = Math.max(0, state.hp - 20);
    const xpDrain = Math.round(state.xp * 0.15);
    const rank = getRankForLevel(state.level);
    nextState = {
      ...nextState,
      hp: hpAfter,
      xp: Math.max(0, state.xp - xpDrain),
      fatigue: Math.min(100, state.fatigue + 20),
      hudAlertState: hpAfter <= 0 ? 'dead' : 'warning',
      penaltyState:
        hpAfter <= 0
          ? { ...state.penaltyState, active: false }
          : generatePenaltyQuest(state.level, rank.key, 'standard'),
      lastEventMessage:
        hpAfter <= 0
          ? '[PLAYER DEAD] HP reached 0 on Day 1 Miss!'
          : '[WARNING STATE — DAY 1 MISS] -20 HP, XP drained, Curse of Sloth (48h) & Standard Penalty Quest activated.'
    };
  } else {
    // Day 2 consecutive miss: -40 HP, 30% XP drain, Rank Demotion, Hard Penalty Quest + 24h Digital Lockdown
    const hpAfter = Math.max(0, state.hp - 40);
    const xpDrain = Math.round(state.xp * 0.3);
    const beforeRank = getRankForLevel(state.level);
    nextState = {
      ...nextState,
      hp: hpAfter,
      xp: Math.max(0, state.xp - xpDrain),
      fatigue: Math.min(100, state.fatigue + 35)
    };
    if (getRankIndex(beforeRank.key) > 0) {
      nextState = demoteRankOneTier(nextState);
    }
    const afterRank = getRankForLevel(nextState.level);
    nextState = {
      ...nextState,
      hudAlertState: hpAfter <= 0 ? 'dead' : 'penalty',
      penaltyState:
        hpAfter <= 0
          ? { ...state.penaltyState, active: false }
          : {
              ...generatePenaltyQuest(nextState.level, afterRank.key, 'hard'),
              digitalLockdownUntil: nowMs + DIGITAL_LOCKDOWN_MS
            },
      lastEventMessage:
        hpAfter <= 0
          ? '[PLAYER DEAD] HP reached 0 on Day 2 Consecutive Miss!'
          : `[PENALTY ZONE — DAY 2 MISS] -40 HP, Rank Demoted (${beforeRank.label} -> ${afterRank.label}), Hard Penalty Quest & 24h Digital Lockdown active!`
    };
  }

  return nextState;
}

/**
 * Evaluates midnight rollover when the calendar date advances.
 * Resets Core Daily Quest progress & Custom Daily Tasks to 0 for the new day.
 * Missing any active Core Daily Quest (or custom task) outside Grace Day / Maintenance Mode triggers Penalty Zone escalation.
 */
export function evaluateMidnightRollover(state, now = new Date()) {
  const todayKey = getLocalDateKey(now);
  if (state.lockInStatus.dateKey === todayKey) {
    return state;
  }

  const prevDateKey = state.lockInStatus.dateKey;
  const wasGraceDay = Boolean(
    state.gracePeriod?.graceDateKey === prevDateKey && !state.gracePeriod?.enforcedEarly
  );
  const wasMaintenance = Boolean(state.settings?.maintenanceMode);

  const coreAllDone = areAllCoreQuestsComplete(state);
  const tasks = state.dailyTasks || [];
  const customAllDone = tasks.every((t) => t.completed);

  const nextUserCoreQuests = (Array.isArray(state.userCoreQuests) ? state.userCoreQuests : [])
    .filter((q) => !q.pendingDelete)
    .map((q) => {
      if (q.pendingUpdate && typeof q.pendingUpdate === 'object') {
        return normalizeUserCoreQuest({
          ...q,
          ...q.pendingUpdate,
          pendingDelete: false,
          pendingUpdate: null
        });
      }
      return { ...q, pendingDelete: false, pendingUpdate: null };
    })
    .filter(Boolean);

  let nextState = {
    ...state,
    coreQuests: createFreshCoreQuests(todayKey),
    userCoreQuests: nextUserCoreQuests,
    dailyTasks: [],
    fatigue: 0,
    mp: state.maxMp,
    lockInStatus: {
      ...state.lockInStatus,
      dateKey: todayKey,
      lockedIn: false,
      missedDeadline: false,
      forcedInjected: false
    },
    updatedAtClient: now.getTime()
  };

  if (coreAllDone && customAllDone) {
    const newStreak = (state.streak || 0) + 1;
    nextState = {
      ...nextState,
      streak: newStreak,
      consecutiveMisses: 0,
      hp: Math.min(nextState.maxHp, nextState.hp + 15),
      mp: nextState.maxMp,
      hudAlertState: 'normal',
      lastEventMessage: `[DAILY QUEST CLEARED] Streak: ${newStreak} day(s). HP & MP restored.`
    };
    // Grant daily completion bonus XP unless Curse of Sloth blocks bonus rewards
    if (!isCurseOfSlothActive(nextState, now.getTime())) {
      nextState = awardXp(nextState, 60 + Math.min(100, newStreak * 10), now.getTime());
    }
    return nextState;
  }

  if (wasGraceDay || wasMaintenance) {
    return {
      ...nextState,
      hudAlertState: state.hudAlertState === 'dead' ? 'dead' : 'normal',
      lastEventMessage: wasMaintenance
        ? 'New day started (Setup / Maintenance Mode active — penalties paused).'
        : 'Day-1 Grace Period ended cleanly. Automatic Lock-in & Midnight enforcement is now active.'
    };
  }

  return applyMissedDayEscalation(nextState, now);
}

/**
 * Clears active Penalty Zone once all exercises & Plank timer (00:00) are complete.
 */
export function completePenaltyQuest(state, nowMs = Date.now()) {
  if (!canClearPenalty(state.penaltyState)) return state;
  return {
    ...state,
    hudAlertState: state.consecutiveMisses === 1 ? 'warning' : 'normal',
    fatigue: Math.min(100, state.fatigue + 15),
    penaltyState: {
      ...state.penaltyState,
      active: false,
      plankRunning: false,
      digitalLockdownUntil: null
    },
    lastEventMessage: '[PENALTY QUEST CLEARED] Digital Lockdown lifted. Do not fail again, Player.',
    updatedAtClient: nowMs
  };
}

/**
 * Confirms [PLAYER DEAD] respawn: resets streak, titles, bonus stats, and rank back to E-Rank Lv 1.
 */
export function confirmRespawn(state, now = new Date()) {
  const fresh = createInitialState(now, { name: state?.name });
  return {
    ...fresh,
    settings: {
      ...fresh.settings,
      ...state.settings,
      previewRankKey: null,
      maintenanceMode: false
    },
    lockInStatus: {
      ...fresh.lockInStatus,
      deadlineTime: state.lockInStatus.deadlineTime,
      deadlineMode: state.lockInStatus.deadlineMode
    },
    lastEventMessage: '[REAWAKENED] All progress, streak, and titles were lost. Returned to E-Rank Lv. 1.'
  };
}
