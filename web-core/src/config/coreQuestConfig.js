import { getRankForLevel } from './ranks.js';

export const REP_COOLDOWN_MS = 25 * 1000;

export const CORE_EXERCISES = [
  { id: 'pushups', name: 'Push-ups', type: 'reps', category: 'exercise', xpReward: 30 },
  { id: 'squats', name: 'Squats', type: 'reps', category: 'exercise', xpReward: 30 },
  { id: 'situps', name: 'Sit-ups', type: 'reps', category: 'exercise', xpReward: 25 },
  { id: 'plank', name: 'Plank', type: 'timer', category: 'exercise', xpReward: 35 },
  { id: 'burpees', name: 'Burpees', type: 'reps', category: 'exercise', xpReward: 40 }
];

/**
 * Config-driven Rank-Scaled Core Daily Quest Targets.
 * Rep targets are exact multiples of 10; Plank targets are in whole-minute seconds (60s-900s).
 */
export const CORE_QUEST_TABLE = {
  e: { pushups: 20, squats: 20, situps: 20, plank: 60, burpees: 0 },
  d: { pushups: 30, squats: 30, situps: 30, plank: 120, burpees: 0 },
  c: { pushups: 50, squats: 50, situps: 40, plank: 180, burpees: 10 },
  b: { pushups: 70, squats: 70, situps: 60, plank: 240, burpees: 20 },
  a: { pushups: 100, squats: 100, situps: 80, plank: 300, burpees: 30 },
  s: { pushups: 120, squats: 120, situps: 100, plank: 360, burpees: 40 },
  '7star': { pushups: 150, squats: 150, situps: 120, plank: 480, burpees: 50 },
  monarch: { pushups: 200, squats: 200, situps: 150, plank: 600, burpees: 60 },
  ruler: { pushups: 250, squats: 250, situps: 200, plank: 720, burpees: 80 },
  oaa: { pushups: 300, squats: 300, situps: 250, plank: 900, burpees: 100 }
};

export function getCoreQuestTargetsForRankKey(rankKey) {
  return CORE_QUEST_TABLE[rankKey] || CORE_QUEST_TABLE.e;
}

export function getCoreQuestTargetsForLevel(level) {
  const rank = getRankForLevel(level);
  return getCoreQuestTargetsForRankKey(rank.key);
}
