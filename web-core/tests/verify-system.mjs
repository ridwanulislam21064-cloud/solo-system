import assert from 'node:assert/strict';
import {
  CORE_QUEST_TABLE,
  REP_COOLDOWN_MS,
  getCoreQuestTargetsForRankKey
} from '../src/config/coreQuestConfig.js';
import { RANKS, getRankForLevel } from '../src/config/ranks.js';
import {
  activateEnforcementNow,
  addDailyTask,
  addUserCoreQuest,
  applyIntegrityPenalty,
  applyMissedDayEscalation,
  areAllCoreQuestsComplete,
  awardXp,
  checkLockInDeadline,
  completeCustomTaskVerified,
  completePenaltyQuest,
  completeUserCoreHabitVerified,
  confirmRespawn,
  createInitialState,
  deleteDailyTask,
  deleteUserCoreQuest,
  editUserCoreQuest,
  evaluateMidnightRollover,
  factoryResetState,
  getCoreQuestProgress,
  getRepCooldownRemainingMs,
  getRepStepAmounts,
  getStatBonuses,
  isCurseOfSlothActive,
  isGraceDayActive,
  logCoreReps,
  migrateState,
  spendAbilityPoint,
  tickCorePlankTimer,
  tickTaskFocusTimers,
  tickUserCoreTimers,
  toggleCorePlankTimer,
  toggleTaskFocusTimer,
  toggleUserCoreTimer
} from '../src/engine/gameEngine.js';
import { signState, verifyStateIntegrity } from '../src/engine/integrity.js';
import {
  canClearPenalty,
  generatePenaltyQuest,
  tickPlankTimer,
  togglePenaltyExercise
} from '../src/engine/penaltyEngine.js';
import {
  STORAGE_KEY,
  exportBackupPayload,
  parseBackupPayload
} from '../src/services/storageService.js';

console.log('=== Solo Leveling THE SYSTEM — Automated Verification Suite ===');

// 1. Verify all 10 Rank Tiers & Thresholds
assert.equal(RANKS.length, 10, 'Must define exactly 10 rank tiers');
const levelChecks = [
  [1, 'e'],
  [9, 'e'],
  [10, 'd'],
  [19, 'd'],
  [20, 'c'],
  [34, 'c'],
  [35, 'b'],
  [49, 'b'],
  [50, 'a'],
  [69, 'a'],
  [70, 's'],
  [99, 's'],
  [100, '7star'],
  [129, '7star'],
  [130, 'monarch'],
  [169, 'monarch'],
  [170, 'ruler'],
  [209, 'ruler'],
  [210, 'oaa'],
  [250, 'oaa']
];
for (const [lv, expectedKey] of levelChecks) {
  assert.equal(getRankForLevel(lv).key, expectedKey, `Level ${lv} must map to rank '${expectedKey}'`);
}
console.log('[PASS] All 10 Rank tiers and level boundaries verified.');

// 2. Verify Core Daily Quest Scaling Table across all 10 ranks
const expectedCoreTable = {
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
for (const [rankKey, expected] of Object.entries(expectedCoreTable)) {
  assert.deepEqual(getCoreQuestTargetsForRankKey(rankKey), expected, `Core targets mismatch for ${rankKey}`);
  assert.deepEqual(CORE_QUEST_TABLE[rankKey], expected);
}
console.log('[PASS] Rank-scaled Core Daily Quest config table verified for all 10 ranks.');

// 3. Verify Core Rep Logger (+10/+20 multiples of 10, 25s cooldown), Mid-day Rank-up, and Core Plank Timer
const baseTime = new Date('2026-12-23T08:00:00');
let cqState = createInitialState(baseTime);
let tMs = baseTime.getTime();

// Burpees hidden at E-Rank
let eProgress = getCoreQuestProgress(cqState);
assert.equal(eProgress.some((q) => q.id === 'burpees'), false, 'Burpees must be hidden at E-Rank');

// Log +10 pushups
cqState = logCoreReps(cqState, 'pushups', 10, tMs);
assert.equal(cqState.coreQuests.reps.pushups, 10);
assert.ok(getRepCooldownRemainingMs(cqState, tMs + 10000) > 0, '25s cooldown must be active at +10s');

// Attempting to log during cooldown must be rejected
const rejectedDuringCooldown = logCoreReps(cqState, 'pushups', 10, tMs + 10000);
assert.equal(rejectedDuringCooldown.coreQuests.reps.pushups, 10, 'Cooldown must block rep logging');

// Attempting +20 when only 10 remain must be rejected
tMs += REP_COOLDOWN_MS + 1000;
const rejectedOver = logCoreReps(cqState, 'pushups', 20, tMs);
assert.equal(rejectedOver.coreQuests.reps.pushups, 10, 'Cannot log +20 when remaining < 20');

// Log final +10 pushups
cqState = logCoreReps(cqState, 'pushups', 10, tMs);
assert.equal(cqState.coreQuests.reps.pushups, 20, 'Pushups should hit 20/20');

// Core Plank Timer (cumulative countdown, no instant skip, completes only at 00:00)
cqState = toggleCorePlankTimer(cqState, tMs);
assert.equal(cqState.coreQuests.plankRunning, true);
for (let i = 1; i <= 60; i++) {
  tMs += 1000;
  cqState = tickCorePlankTimer(cqState, tMs);
}
assert.equal(cqState.coreQuests.plankElapsedSeconds, 60, 'Plank reaches 60s');
assert.equal(cqState.coreQuests.plankRunning, false, 'Plank stops automatically at 00:00');

// Mid-day rank-up (E-Rank -> D-Rank Lv 10) keeps already-logged reps (20/30) and plank seconds (60/120)
const midDayUp = { ...cqState, level: 10, settings: { ...cqState.settings, previewRankKey: 'oaa' } };
const dProgress = getCoreQuestProgress(midDayUp);
const dPushups = dProgress.find((q) => q.id === 'pushups');
const dPlank = dProgress.find((q) => q.id === 'plank');
assert.equal(dPushups.target, 30, 'Live D-Rank target used even when Preview Rank is OAA');
assert.equal(dPushups.current, 20, 'Mid-day rank-up preserves logged reps');
assert.equal(dPushups.remaining, 10);
assert.equal(dPlank.target, 120, 'Live D-Rank plank target is 120s');
assert.equal(dPlank.current, 60, 'Mid-day rank-up preserves logged plank seconds');
assert.equal(dPlank.remaining, 60);
console.log('[PASS] Core Rep Logger, 25s cooldown, Plank Timer, and mid-day rank-up preservation verified.');

// 4. Verify Day-1 Grace Period, Maintenance Mode, and Factory Reset
const graceStart = new Date('2026-12-23T14:00:00'); // Already past 10:00 AM Lock-in Deadline!
let graceState = createInitialState(graceStart, { name: 'JINWOO' });
assert.equal(graceState.schemaVersion, 2);
assert.equal(isGraceDayActive(graceState, graceStart), true);

// Grace day must NOT trigger Lock-in penalty even past 10:00 AM
const afterGraceLockCheck = checkLockInDeadline(graceState, new Date('2026-12-23T15:00:00'));
assert.equal(afterGraceLockCheck.hp, 100, 'Grace Day must block Lock-in penalty');
assert.equal(afterGraceLockCheck.lockInStatus.forcedInjected, false);

// Grace day midnight transition must NOT escalate penalty
const nextDay = evaluateMidnightRollover(graceState, new Date('2026-12-24T00:05:00'));
assert.equal(nextDay.hp, 100, 'Grace Day midnight rollover must not deduct HP');
assert.equal(nextDay.consecutiveMisses, 0);
assert.equal(isGraceDayActive(nextDay, new Date('2026-12-24T08:00:00')), false, 'Grace period ends on next calendar day');

// Next calendar day past deadline MUST trigger Lock-in penalty (-20 HP + 3 Forced Quests)
const nextDayMissedLock = checkLockInDeadline(nextDay, new Date('2026-12-24T10:05:00'));
assert.equal(nextDayMissedLock.hp, 80, 'Next day past lock-in must deduct -20 HP');
assert.equal(nextDayMissedLock.dailyTasks.length, 3, 'Must inject 3 Forced Quests');
assert.ok(nextDayMissedLock.dailyTasks.every((t) => t.forced));
const afterDeleteForced = deleteDailyTask(nextDayMissedLock, nextDayMissedLock.dailyTasks[0].id);
assert.equal(afterDeleteForced.dailyTasks.length, 3, 'Forced quests must not be deletable');

// Activate Enforcement Now overrides Grace Day immediately
let earlyEnforced = activateEnforcementNow(graceState, graceStart);
assert.equal(isGraceDayActive(earlyEnforced, graceStart), false);
earlyEnforced = checkLockInDeadline(earlyEnforced, new Date('2026-12-23T14:05:00'));
assert.equal(earlyEnforced.hp, 80, 'Activate Enforcement Now enables Lock-in enforcement immediately');

// Setup / Maintenance Mode pauses Lock-in and Midnight penalties
let maintState = { ...nextDay, settings: { ...nextDay.settings, maintenanceMode: true } };
maintState = checkLockInDeadline(maintState, new Date('2026-12-24T15:00:00'));
assert.equal(maintState.hp, 100, 'Maintenance Mode must pause Lock-in penalty');
const maintRollover = evaluateMidnightRollover(maintState, new Date('2026-12-25T00:05:00'));
assert.equal(maintRollover.hp, 100, 'Maintenance Mode must pause Midnight penalty');

// Factory Reset restores Day 1 E-Rank Lv 1 & preserves Hunter Name
const resetResult = factoryResetState(
  { ...nextDayMissedLock, level: 42, streak: 9, fatigue: 70, name: 'SHADOW MONARCH' },
  new Date('2026-12-25T16:00:00')
);
assert.equal(resetResult.level, 1);
assert.equal(resetResult.hp, 100);
assert.equal(resetResult.xp, 0);
assert.equal(resetResult.fatigue, 0);
assert.equal(resetResult.streak, 0);
assert.equal(resetResult.consecutiveMisses, 0);
assert.equal(resetResult.name, 'SHADOW MONARCH', 'Factory reset must preserve Hunter Name');
assert.equal(isGraceDayActive(resetResult, new Date('2026-12-25T16:00:00')), true);
console.log('[PASS] Day-1 Grace Period, Maintenance Mode, Lock-in Enforcement, and Factory Reset verified.');

// 5. Verify Custom Daily Task Focus Timer, Anti-Cheat Verification, and Tamper Integrity (-5 HP)
let s = createInitialState(new Date('2026-12-23T08:00:00'));
s = spendAbilityPoint(s, 'STR');
assert.equal(s.stats.STR, 11);
assert.equal(s.availablePoints, 4);

let taskNow = new Date('2026-12-23T08:10:00').getTime();
s = addDailyTask(s, 'Deep Architecture Work', { focusMinutes: 1, nowMs: taskNow });
assert.equal(s.dailyTasks.length, 1);
assert.equal(s.lockInStatus.lockedIn, true);
const tid = s.dailyTasks[0].id;

// Cannot verify before Focus Timer finishes
const blockedEarly = completeCustomTaskVerified(s, tid, { note: 'Finished this task completely!' }, taskNow);
assert.equal(blockedEarly.dailyTasks[0].completed, false, 'Focus timer must block early verification');

// Run focus timer to 00:00 (60 seconds)
s = toggleTaskFocusTimer(s, tid, taskNow);
assert.equal(s.dailyTasks[0].focusRunning, true);
for (let i = 1; i <= 60; i++) {
  taskNow += 1000;
  s = tickTaskFocusTimers(s, taskNow);
}
assert.equal(s.dailyTasks[0].focusElapsedSeconds, 60);
assert.equal(s.dailyTasks[0].focusRunning, false);

// Reject proof note < 12 chars without attachment
const blockedShortNote = completeCustomTaskVerified(s, tid, { note: 'too short' }, taskNow);
assert.equal(blockedShortNote.dailyTasks[0].completed, false, 'Proof note < 12 chars without file must be rejected');

// Verify with valid 12+ char note
s = completeCustomTaskVerified(s, tid, { note: 'Completed architecture spec and tests.' }, taskNow);
assert.equal(s.dailyTasks[0].completed, true);
assert.equal(s.dailyTasks[0].completedAt, taskNow);
assert.ok(s.xp > 0, 'Verified task must grant XP');

// Completed task is locked against re-completion / deletion
const xpAfterComplete = s.xp;
const attemptReverify = completeCustomTaskVerified(s, tid, { note: 'Trying to farm XP again!' }, taskNow + 5000);
assert.equal(attemptReverify.xp, xpAfterComplete, 'Completed task must be locked against XP farming');
const attemptDeleteCompleted = deleteDailyTask(s, tid);
assert.equal(attemptDeleteCompleted.dailyTasks.length, 1, 'Completed task cannot be deleted');

// Verify attachment-only proof metadata works
s = addDailyTask(s, 'Screenshot Task', { focusMinutes: 0, nowMs: taskNow });
const tid2 = s.dailyTasks[1].id;
s = completeCustomTaskVerified(s, tid2, { note: '', fileName: 'proof.png', fileSize: 20480 }, taskNow);
assert.equal(s.dailyTasks[1].completed, true);
assert.equal(s.dailyTasks[1].proof.fileName, 'proof.png');

// Integrity signature & tamper penalty (-5 HP)
const signed = signState(s);
assert.equal(verifyStateIntegrity(signed, taskNow).valid, true, 'Signed state must pass integrity check');
const tampered = { ...signed, xp: signed.xp + 9999 };
const checkTampered = verifyStateIntegrity(tampered, taskNow);
assert.equal(checkTampered.valid, false, 'Manual XP edit must fail integrity check');
const penalized = applyIntegrityPenalty(tampered, checkTampered.reason, taskNow);
assert.equal(penalized.hp, tampered.hp - 5, 'Tamper integrity warning must deduct -5 HP');
console.log('[PASS] Focus Timer, Anti-Cheat Verification modal rules, locking, and Integrity Tamper guard verified.');

// 6. Verify Endurance Penalty Scaling (Multiples of 10 reps & Whole Minutes, Burpees locked at E/D, unlocked at C+)
const pE = generatePenaltyQuest(5, 'e', 'standard');
const pD = generatePenaltyQuest(15, 'd', 'standard');
const pC = generatePenaltyQuest(25, 'c', 'standard');
const pS = generatePenaltyQuest(80, 's', 'hard');

for (const p of [pE, pD, pC, pS]) {
  assert.equal(p.plankSecondsTotal % 60, 0, `Penalty plank ${p.plankSecondsTotal}s must be a whole minute`);
  for (const ex of p.exercises) {
    assert.equal(ex.target % 10, 0, `Penalty exercise ${ex.id} (${ex.target}) must be a multiple of 10`);
  }
}
assert.equal(pE.exercises.some((e) => e.id === 'burpees'), false, 'Burpees must be locked at E-Rank');
assert.equal(pD.exercises.some((e) => e.id === 'burpees'), false, 'Burpees must be locked at D-Rank');
assert.equal(pC.exercises.some((e) => e.id === 'burpees'), true, 'Burpees must unlock at C-Rank');
assert.ok(pS.exercises[0].target > pC.exercises[0].target, 'Hard S-Rank reps must scale higher than standard C-Rank');
assert.ok(pS.plankSecondsTotal > pE.plankSecondsTotal, 'Plank duration must scale with rank/level');

let pTest = generatePenaltyQuest(1, 'e', 'standard');
for (const ex of pTest.exercises) {
  pTest = togglePenaltyExercise(pTest, ex.id);
}
assert.equal(canClearPenalty(pTest), false, 'Cannot clear penalty while plank seconds remain');
const afterCheatTick = tickPlankTimer(pTest, 9999);
assert.equal(afterCheatTick.plankSecondsRemaining, pTest.plankSecondsRemaining - 5, 'Plank timer must cap ticks');
let pCleared = pTest;
while (pCleared.plankSecondsRemaining > 0) {
  pCleared = tickPlankTimer(pCleared, 1);
}
assert.equal(pCleared.plankSecondsRemaining, 0);
assert.equal(canClearPenalty(pCleared), true, 'Penalty clears once all reps checked and plank hits 00:00');
console.log('[PASS] Penalty Zone multiples-of-10 reps, whole-minute Plank, and Burpees unlock verified.');

// 7. Verify Midnight Rollover with Core Quests + 3-Tier Escalation, Curse of Sloth (0.5x XP), Rank Demotion & Permadeath
// Missing Core Quests on a non-grace day triggers escalation
let esc = createInitialState(new Date('2026-12-23T12:00:00'));
esc = activateEnforcementNow(esc, new Date('2026-12-23T12:00:00'));
esc = { ...esc, level: 25, xp: 100, hp: 100, maxHp: 200 }; // C-Rank Lv 25
assert.equal(areAllCoreQuestsComplete(esc), false);

const day1Time = new Date('2026-12-24T00:01:00');
esc = evaluateMidnightRollover(esc, day1Time); // Day 1 Miss (Core Quests incomplete)
assert.equal(esc.consecutiveMisses, 1);
assert.equal(esc.hp, 80, 'Day 1 Miss must deduct -20 HP');
assert.equal(esc.xp, 85, 'Day 1 Miss must drain 15% XP');
assert.equal(esc.hudAlertState, 'warning', 'Day 1 Miss sets Warning State (Yellow HUD)');
assert.equal(esc.penaltyState.active, true);
assert.equal(isCurseOfSlothActive(esc, day1Time.getTime()), true, 'Curse of Sloth must activate for 48h');
assert.deepEqual(
  getStatBonuses(esc, day1Time.getTime()),
  { STR: 0, AGI: 0, PER: 0, VIT: 0, INT: 0 },
  'Curse of Sloth locks bonus stat rewards'
);

const beforeXp = esc.xp;
const afterCursedXp = awardXp(esc, 100, day1Time.getTime());
assert.equal(afterCursedXp.xp - beforeXp, 50, 'Curse of Sloth must halve earned XP');

// Clear Day 1 penalty, then fail Day 2
let clearedDay1Penalty = esc.penaltyState;
for (const ex of clearedDay1Penalty.exercises) {
  clearedDay1Penalty = togglePenaltyExercise(clearedDay1Penalty, ex.id);
}
while (clearedDay1Penalty.plankSecondsRemaining > 0) {
  clearedDay1Penalty = tickPlankTimer(clearedDay1Penalty, 1);
}
esc = completePenaltyQuest({ ...esc, penaltyState: clearedDay1Penalty }, day1Time.getTime() + 60000);
assert.equal(esc.penaltyState.active, false);

// Day 2 Consecutive Miss -> -40 HP, Rank Demotion (C-Rank -> D-Rank), Hard Penalty + 24h Digital Lockdown
const day2Time = new Date('2026-12-25T00:01:00');
esc = evaluateMidnightRollover(esc, day2Time);
assert.equal(esc.consecutiveMisses, 2);
assert.equal(esc.hp, 40, 'Day 2 Miss must deduct -40 HP');
assert.equal(getRankForLevel(esc.level).key, 'd', 'Day 2 Consecutive Miss must demote 1 rank tier (C -> D)');
assert.equal(esc.hudAlertState, 'penalty', 'Day 2 Miss activates Blood-Red Penalty Zone');
assert.equal(esc.penaltyState.difficulty, 'hard');
assert.ok(esc.penaltyState.digitalLockdownUntil > day2Time.getTime(), '24-hour Digital Lockdown must engage');

// Day 3 Consecutive Miss -> [PLAYER DEAD] -> Respawn resets to E-Rank Lv 1
const day3Time = new Date('2026-12-26T00:01:00');
esc = applyMissedDayEscalation(esc, day3Time);
assert.equal(esc.hudAlertState, 'dead', 'Day 3+ Miss triggers [PLAYER DEAD]');
const respawned = confirmRespawn(esc, day3Time);
assert.equal(respawned.level, 1);
assert.equal(getRankForLevel(respawned.level).key, 'e');
assert.equal(respawned.streak, 0);
assert.equal(respawned.hp, 100);
console.log('[PASS] Core Quest Midnight Rollover, 3-Tier Escalation, Curse of Sloth, Rank Demotion & Permadeath verified.');

// 8. Verify ZERO Progress Loss: STORAGE_KEY unchanged, non-destructive in-place schema migration, and Backup Export/Import
assert.equal(STORAGE_KEY, 'solo_leveling_system_state_v2_fresh', 'STORAGE_KEY must remain unchanged');

const preUpgradeBase = createInitialState(new Date('2026-12-23T09:00:00'), { name: 'RIDWAN' });
// Simulate an existing pre-upgrade v2 saved object (no userCoreQuests, no coreQuests.userProgress, no task.category)
const legacyV2Saved = {
  ...preUpgradeBase,
  level: 14,
  xp: 220,
  hp: 95,
  maxHp: 230,
  mp: 85,
  maxMp: 230,
  fatigue: 14,
  availablePoints: 7,
  streak: 5,
  stats: { STR: 18, AGI: 15, PER: 12, VIT: 14, INT: 16 },
  coreQuests: {
    dateKey: '2026-12-23',
    reps: { pushups: 20, squats: 10, situps: 0, burpees: 0 },
    plankElapsedSeconds: 60,
    plankRunning: false,
    plankLastTickAt: null,
    lastRepSetAt: null,
    xpAwardedIds: []
  },
  dailyTasks: [
    {
      id: 'task_math_1',
      title: 'Do HSC Math',
      completed: false,
      completedAt: null,
      forced: false,
      xpReward: 35,
      createdAt: new Date('2026-12-23T08:30:00').getTime(),
      focusMinutes: 30,
      focusSecondsTotal: 1800,
      focusElapsedSeconds: 0,
      focusRunning: false,
      focusStartedAt: null,
      focusEndAt: null,
      proof: null
    }
  ]
};
delete legacyV2Saved.userCoreQuests;
const signedLegacyV2 = signState(legacyV2Saved);
assert.equal(
  verifyStateIntegrity(signedLegacyV2, new Date('2026-12-23T09:05:00').getTime()).valid,
  true,
  'Existing pre-upgrade v2 saved state must pass integrity check with zero false tamper warning'
);
const migrated = migrateState(createInitialState(new Date('2026-12-23T09:05:00')), signedLegacyV2);
assert.equal(migrated.name, 'RIDWAN');
assert.equal(migrated.level, 14);
assert.equal(migrated.xp, 220);
assert.equal(migrated.hp, 95);
assert.equal(migrated.mp, 85);
assert.equal(migrated.fatigue, 14);
assert.equal(migrated.availablePoints, 7);
assert.equal(migrated.streak, 5);
assert.equal(migrated.stats.STR, 18);
assert.equal(migrated.coreQuests.reps.pushups, 20);
assert.equal(migrated.coreQuests.plankElapsedSeconds, 60);
assert.deepEqual(migrated.userCoreQuests, []);
assert.equal(migrated.dailyTasks[0].title, 'Do HSC Math');
assert.equal(migrated.dailyTasks[0].category, 'other', 'Existing custom tasks must migrate to category other');

// Export / Import Backup round-trip & invalid JSON rejection
const exportedJson = exportBackupPayload(migrated);
const importedState = parseBackupPayload(exportedJson);
assert.equal(importedState.name, 'RIDWAN');
assert.equal(importedState.level, 14);
assert.equal(importedState.streak, 5);
assert.equal(importedState.dailyTasks[0].category, 'other');
assert.throws(() => parseBackupPayload('{not valid json'), /Invalid JSON/);
assert.throws(() => parseBackupPayload('{"hello":"world"}'), /valid SYSTEM player data/);
console.log('[PASS] ZERO Progress Loss migration, legacy integrity compatibility, and Backup Export/Import verified.');

// 9. Verify User-Added Core Daily Quests (Reps smart steps, Timer, Verify Habit) & Anti-Cheat Edit/Delete
const ucqStart = new Date('2026-12-23T08:00:00');
let ucqState = createInitialState(ucqStart);
ucqState = activateEnforcementNow(ucqState, ucqStart); // Active non-grace day
let uMs = ucqStart.getTime();

// Add 3 permanent user Core Quests (Reps non-multiple of 10, Timer 30m Other, Verify Habit Other)
ucqState = addUserCoreQuest(ucqState, { name: 'Dumbbell Curls', category: 'exercise', mode: 'reps', target: 15 }, uMs);
ucqState = addUserCoreQuest(ucqState, { name: 'Deep Math Study', category: 'other', mode: 'timer', target: 30 }, uMs + 1);
ucqState = addUserCoreQuest(ucqState, { name: 'Read 20 Pages', category: 'other', mode: 'verify', target: 1 }, uMs + 2);
assert.equal(ucqState.userCoreQuests.length, 3);

const curlsId = ucqState.userCoreQuests[0].id;
const studyTimerId = ucqState.userCoreQuests[1].id;
const readVerifyId = ucqState.userCoreQuests[2].id;

// Smart step amounts for target=15: [10, 15], then after +10 -> [5]
assert.deepEqual(getRepStepAmounts(15, 15, false), [10, 15]);
ucqState = logCoreReps(ucqState, curlsId, 10, uMs);
assert.equal(ucqState.coreQuests.userProgress[curlsId].reps, 10);
assert.deepEqual(getRepStepAmounts(15, 5, false), [5]);
// Cooldown still enforced on user-added rep quests
const blockedUserRep = logCoreReps(ucqState, curlsId, 5, uMs + 5000);
assert.equal(blockedUserRep.coreQuests.userProgress[curlsId].reps, 10, '25s cooldown must guard user-added rep quests');
uMs += REP_COOLDOWN_MS + 1000;
const fatBeforeCurls = ucqState.fatigue;
ucqState = logCoreReps(ucqState, curlsId, 5, uMs);
assert.equal(ucqState.coreQuests.userProgress[curlsId].reps, 15);
assert.equal(ucqState.fatigue, 7, 'Completing exercise user Core Quest must total +7% Fatigue');
assert.ok(ucqState.fatigue > fatBeforeCurls);

// User-added 30-min Other/Study Timer Core Quest -> +2% Fatigue and -5 MP
const mpBeforeStudy = ucqState.mp;
const fatBeforeStudy = ucqState.fatigue;
ucqState = toggleUserCoreTimer(ucqState, studyTimerId, uMs);
for (let i = 0; i < 360; i++) {
  uMs += 5000;
  ucqState = tickUserCoreTimers(ucqState, uMs);
}
const studyProg = getCoreQuestProgress(ucqState).find((q) => q.id === studyTimerId);
assert.equal(studyProg.completed, true, '30-min user timer Core Quest must complete at 00:00');
assert.equal(ucqState.fatigue - fatBeforeStudy, 2, '30+ min Other timer must add +2% Fatigue');
assert.equal(mpBeforeStudy - ucqState.mp, 5, 'Other timer completion must deduct -5 MP');

// User-added Verify Habit Core Quest -> requires >=12 char proof note, +1% Fatigue, -5 MP
const blockedShortHabit = completeUserCoreHabitVerified(ucqState, readVerifyId, { note: 'too short' }, uMs);
assert.equal(getCoreQuestProgress(blockedShortHabit).find((q) => q.id === readVerifyId).completed, false);
const fatBeforeHabit = ucqState.fatigue;
const mpBeforeHabit = ucqState.mp;
ucqState = completeUserCoreHabitVerified(ucqState, readVerifyId, { note: 'Read chapter 4 and took concise notes.' }, uMs);
assert.equal(getCoreQuestProgress(ucqState).find((q) => q.id === readVerifyId).completed, true);
assert.equal(ucqState.fatigue - fatBeforeHabit, 1, 'Other verify habit must add +1% Fatigue');
assert.equal(mpBeforeHabit - ucqState.mp, 5, 'Other verify habit must deduct -5 MP');

// Anti-cheat Edit / Delete on active non-grace day:
// Increasing target applies immediately
ucqState = editUserCoreQuest(ucqState, curlsId, { name: 'Dumbbell Curls', category: 'exercise', mode: 'reps', target: 25 }, new Date(uMs));
assert.equal(ucqState.userCoreQuests.find((q) => q.id === curlsId).target, 25, 'Increasing target must apply immediately');
assert.equal(ucqState.userCoreQuests.find((q) => q.id === curlsId).pendingUpdate, null);

// Lowering target schedules Pending for Tomorrow
ucqState = editUserCoreQuest(ucqState, curlsId, { name: 'Dumbbell Curls', category: 'exercise', mode: 'reps', target: 10 }, new Date(uMs));
assert.equal(ucqState.userCoreQuests.find((q) => q.id === curlsId).target, 25, 'Lowering target must keep today target active');
assert.equal(ucqState.userCoreQuests.find((q) => q.id === curlsId).pendingUpdate.target, 10, 'Lowered target must schedule pendingUpdate');

// Deleting on active non-grace day schedules pendingDelete
ucqState = deleteUserCoreQuest(ucqState, readVerifyId, new Date(uMs));
assert.equal(ucqState.userCoreQuests.find((q) => q.id === readVerifyId).pendingDelete, true, 'Delete during normal day must schedule pendingDelete');

// Penalty Zone locks edit & delete
const inPenalty = { ...ucqState, penaltyState: { ...ucqState.penaltyState, active: true } };
const blockedEditPenalty = editUserCoreQuest(inPenalty, curlsId, { name: 'Cheated', target: 5 }, new Date(uMs));
assert.equal(blockedEditPenalty.userCoreQuests.find((q) => q.id === curlsId).name, 'Dumbbell Curls', 'Penalty Zone must lock edit');
const blockedDelPenalty = deleteUserCoreQuest(inPenalty, studyTimerId, new Date(uMs));
assert.equal(blockedDelPenalty.userCoreQuests.find((q) => q.id === studyTimerId).pendingDelete, false, 'Penalty Zone must lock delete');

// Midnight Rollover applies pendingDelete & pendingUpdate, resets progress to 0, resets Fatigue to 0% & MP to maxMp
const afterUserMidnight = evaluateMidnightRollover(
  { ...ucqState, settings: { ...ucqState.settings, maintenanceMode: true } },
  new Date('2026-12-24T00:05:00')
);
assert.equal(afterUserMidnight.userCoreQuests.some((q) => q.id === readVerifyId), false, 'pendingDelete quest must be removed at midnight');
assert.equal(afterUserMidnight.userCoreQuests.find((q) => q.id === curlsId).target, 10, 'pendingUpdate target must apply at midnight');
assert.equal(afterUserMidnight.userCoreQuests.find((q) => q.id === curlsId).pendingUpdate, null);
assert.deepEqual(afterUserMidnight.coreQuests.userProgress, {}, 'User Core Quest progress must reset to 0 at midnight');
assert.equal(afterUserMidnight.fatigue, 0, 'Fatigue must reset cleanly to 0% at Midnight Reset');
assert.equal(afterUserMidnight.mp, afterUserMidnight.maxMp, 'MP must reset cleanly to full at Midnight Reset');

// Grace Day allows immediate edit & delete
let graceEditState = createInitialState(new Date('2026-12-25T10:00:00'));
graceEditState = addUserCoreQuest(graceEditState, { name: 'Hand Gripper', category: 'exercise', mode: 'reps', target: 30 }, Date.now());
const gripId = graceEditState.userCoreQuests[0].id;
graceEditState = editUserCoreQuest(graceEditState, gripId, { name: 'Hand Gripper', category: 'exercise', mode: 'reps', target: 15 }, new Date('2026-12-25T10:01:00'));
assert.equal(graceEditState.userCoreQuests[0].target, 15, 'Grace Day allows immediate target lowering');
graceEditState = deleteUserCoreQuest(graceEditState, gripId, new Date('2026-12-25T10:02:00'));
assert.equal(graceEditState.userCoreQuests.length, 0, 'Grace Day allows immediate delete');
console.log('[PASS] User-added Core Quests, smart step buttons, anti-cheat Pending for Tomorrow, and Penalty Zone lock verified.');

// 10. Verify Balanced Fatigue & MP System across Built-in Core Quests & Custom Daily Tasks
let balState = createInitialState(new Date('2026-12-23T08:00:00'));
balState = { ...balState, level: 25, mp: 8 }; // C-Rank (3 min plank = 180s) & low MP to test 0 clamp
let bMs = new Date('2026-12-23T08:00:00').getTime();

// Built-in Push-ups (C-Rank = 50 reps: +20, +20, +10) -> total +7% Fatigue
balState = logCoreReps(balState, 'pushups', 20, bMs);
bMs += REP_COOLDOWN_MS + 1000;
balState = logCoreReps(balState, 'pushups', 20, bMs);
bMs += REP_COOLDOWN_MS + 1000;
balState = logCoreReps(balState, 'pushups', 10, bMs);
assert.equal(balState.fatigue, 7, 'Built-in exercise quest must add +7% total Fatigue proportionally');

// Built-in Plank (3 min = 180s) -> total +7% Fatigue distributed per minute
const fatBeforePlank = balState.fatigue;
balState = toggleCorePlankTimer(balState, bMs);
for (let i = 0; i < 36; i++) {
  bMs += 5000;
  balState = tickCorePlankTimer(balState, bMs);
}
assert.equal(balState.fatigue - fatBeforePlank, 7, 'Built-in Plank must add +7% total Fatigue across minutes');

// Custom Task (default category 'other', short) -> +1% Fatigue, -5 MP (8 -> 3)
balState = addDailyTask(balState, 'Revise Physics Formulas', { focusMinutes: 0, nowMs: bMs });
const shortTaskId = balState.dailyTasks[0].id;
assert.equal(balState.dailyTasks[0].category, 'other', 'Custom Daily Task must default to category other');
const fatBeforeOther = balState.fatigue;
balState = completeCustomTaskVerified(balState, shortTaskId, { note: 'Reviewed chapters 1 to 3 completely.' }, bMs);
assert.equal(balState.fatigue - fatBeforeOther, 1, 'Normal Study/Other task must add +1% Fatigue');
assert.equal(balState.mp, 3, 'Study/Other task must deduct -5 MP');

// Custom Task (category 'other', 30m focus) -> +2% Fatigue, -5 MP clamped at 0 (3 -> 0)
balState = addDailyTask(balState, 'Solve HSC Calculus Set', { focusMinutes: 30, category: 'other', nowMs: bMs });
const longTaskId = balState.dailyTasks[1].id;
balState = toggleTaskFocusTimer(balState, longTaskId, bMs);
for (let i = 0; i < 360; i++) {
  bMs += 5000;
  balState = tickTaskFocusTimers(balState, bMs);
}
const fatBeforeLongOther = balState.fatigue;
balState = completeCustomTaskVerified(balState, longTaskId, { note: 'Solved 20 integration problems.' }, bMs);
assert.equal(balState.fatigue - fatBeforeLongOther, 2, 'Timed >=30m Study/Other task must add +2% Fatigue');
assert.equal(balState.mp, 0, 'MP deduction must clamp cleanly at 0');

// Custom Task (category 'exercise') -> +7% Fatigue, MP unchanged
balState = addDailyTask(balState, '100 Jump Ropes', { focusMinutes: 0, category: 'exercise', nowMs: bMs });
const exTaskId = balState.dailyTasks[2].id;
assert.equal(balState.dailyTasks[2].category, 'exercise');
const fatBeforeExTask = balState.fatigue;
balState = completeCustomTaskVerified(balState, exTaskId, { note: 'Completed 100 jump ropes nonstop.' }, bMs);
assert.equal(balState.fatigue - fatBeforeExTask, 7, 'Exercise custom task must add +7% Fatigue');
assert.equal(balState.mp, 0, 'Exercise custom task must not deduct MP');
console.log('[PASS] Balanced Fatigue (+7% exercise vs +1-2% other) & MP (-5 clamped at 0, reset at midnight) verified.');

console.log('ALL VERIFICATION CHECKS PASSED (0 failures).');
