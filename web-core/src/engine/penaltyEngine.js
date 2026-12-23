import { getRankForLevel, getRankIndex } from '../config/ranks.js';

function roundTo10(n) {
  return Math.max(10, Math.round(n / 10) * 10);
}

function roundToWholeMinuteSeconds(seconds) {
  return Math.max(60, Math.round(seconds / 60) * 60);
}

/**
 * Pillar 1 — Physical Penalty Zone Engine (Tier & Level Scaled Endurance)
 * Strict Exclusions: No walk/run, no social/Discord alerts, no monetary fines.
 * Targets are rounded to exact multiples of 10 reps and whole minutes.
 */
export function generatePenaltyQuest(level, rankKey, difficulty = 'standard') {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  const resolvedRankKey = rankKey || getRankForLevel(safeLevel).key;
  const tier = getRankIndex(resolvedRankKey);
  const diffMult = difficulty === 'hard' ? 1.5 : 1.0;

  const pushups = roundTo10((15 + tier * 10 + Math.floor(safeLevel * 0.25)) * diffMult);
  const squats = roundTo10((20 + tier * 12 + Math.floor(safeLevel * 0.3)) * diffMult);
  const situps = roundTo10((15 + tier * 10 + Math.floor(safeLevel * 0.25)) * diffMult);
  const plankSeconds = roundToWholeMinuteSeconds((60 + tier * 30 + Math.floor(safeLevel * 0.5)) * diffMult);

  const exercises = [
    {
      id: 'pushups',
      name: 'Push-ups',
      target: pushups,
      unit: 'reps',
      completed: false
    },
    {
      id: 'squats',
      name: 'Squats',
      target: squats,
      unit: 'reps',
      completed: false
    },
    {
      id: 'situps',
      name: 'Sit-ups',
      target: situps,
      unit: 'reps',
      completed: false
    }
  ];

  // Burpees unlock at C-Rank (tier >= 2) and above
  if (tier >= 2) {
    const burpees = roundTo10((10 + (tier - 1) * 6 + Math.floor(safeLevel * 0.15)) * diffMult);
    exercises.push({
      id: 'burpees',
      name: 'Burpees',
      target: burpees,
      unit: 'reps',
      completed: false
    });
  }

  return {
    active: true,
    difficulty,
    rankKey: resolvedRankKey,
    levelAtTrigger: safeLevel,
    triggeredAt: Date.now(),
    exercises,
    plankSecondsTotal: plankSeconds,
    plankSecondsRemaining: plankSeconds,
    plankRunning: false,
    digitalLockdownUntil: difficulty === 'hard' ? Date.now() + 24 * 60 * 60 * 1000 : null
  };
}

export function togglePenaltyExercise(penaltyState, exerciseId) {
  if (!penaltyState || !penaltyState.active) return penaltyState;
  return {
    ...penaltyState,
    exercises: penaltyState.exercises.map((ex) =>
      ex.id === exerciseId ? { ...ex, completed: !ex.completed } : ex
    )
  };
}

/**
 * Unskippable Plank Timer tick — decrements strictly by elapsedSeconds (capped to 1..5s per tick).
 */
export function tickPlankTimer(penaltyState, elapsedSeconds = 1) {
  if (!penaltyState || !penaltyState.active) return penaltyState;
  const safeElapsed = Math.max(0, Math.min(5, Number(elapsedSeconds) || 0));
  const nextRemaining = Math.max(0, penaltyState.plankSecondsRemaining - safeElapsed);
  return {
    ...penaltyState,
    plankSecondsRemaining: nextRemaining,
    plankRunning: nextRemaining > 0 ? penaltyState.plankRunning : false
  };
}

export function setPlankRunning(penaltyState, isRunning) {
  if (!penaltyState || !penaltyState.active) return penaltyState;
  if (penaltyState.plankSecondsRemaining <= 0) {
    return { ...penaltyState, plankRunning: false };
  }
  return { ...penaltyState, plankRunning: Boolean(isRunning) };
}

export function canClearPenalty(penaltyState) {
  if (!penaltyState || !penaltyState.active) return false;
  const allExercisesDone =
    Array.isArray(penaltyState.exercises) &&
    penaltyState.exercises.length > 0 &&
    penaltyState.exercises.every((ex) => ex.completed === true);
  const plankComplete = Number(penaltyState.plankSecondsRemaining) <= 0;
  return allExercisesDone && plankComplete;
}

export function formatSecondsMMSS(totalSeconds) {
  const s = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
