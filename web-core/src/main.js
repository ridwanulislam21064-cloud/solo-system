import './styles/base.css';
import './styles/ranks.css';
import './styles/penalty.css';

import { RANKS } from './config/ranks.js';
import {
  MIN_PROOF_NOTE_CHARS,
  activateEnforcementNow,
  addDailyTask,
  addUserCoreQuest,
  applyIntegrityPenalty,
  applyMissedDayEscalation,
  awardXp,
  checkLockInDeadline,
  completeCustomTaskVerified,
  completePenaltyQuest,
  completeUserCoreHabitVerified,
  confirmRespawn,
  deleteDailyTask,
  deleteUserCoreQuest,
  editUserCoreQuest,
  evaluateMidnightRollover,
  factoryResetState,
  getCoreQuestProgress,
  getLocalDateKey,
  isCurseOfSlothActive,
  logCoreReps,
  spendAbilityPoint,
  tickCorePlankTimer,
  tickTaskFocusTimers,
  tickUserCoreTimers,
  toggleCorePlankTimer,
  toggleTaskFocusTimer,
  toggleUserCoreTimer
} from './engine/gameEngine.js';
import { setPlankRunning, tickPlankTimer, togglePenaltyExercise } from './engine/penaltyEngine.js';
import { isNativeAndroid, triggerAndroidEmergencyRecovery } from './services/androidLockdownPlugin.js';
import { DesktopBridge } from './services/desktopBridge.js';
import { LockdownBridge } from './services/lockdownBridge.js';
import { StorageService, exportBackupPayload, parseBackupPayload } from './services/storageService.js';
import { CanvasFX } from './ui/canvasFX.js';
import { SystemRenderer } from './ui/renderer.js';

const storage = new StorageService();
const bridge = new DesktopBridge();
const lockdownBridge = new LockdownBridge();
const canvasFX = new CanvasFX(document.getElementById('bg-canvas'));
const renderer = new SystemRenderer(canvasFX);

let state = storage.loadLocal();
let lastSyncedPenaltyFlag = null;
let lastDaemonStatus = lockdownBridge.lastStatus;

function commitState(nextState, { syncHost = false } = {}) {
  state = nextState;
  storage.save(state);
  renderer.render(state, new Date());
  renderer.renderLockdownStatus(lastDaemonStatus, state);

  const penaltyActive = Boolean(state.penaltyState?.active);
  if (syncHost || penaltyActive !== lastSyncedPenaltyFlag) {
    lastSyncedPenaltyFlag = penaltyActive;
    bridge.syncPenaltyAndBlocker(penaltyActive, state.settings);
    lockdownBridge.syncState({ penaltyActive, settings: state.settings }).then((status) => {
      lastDaemonStatus = status;
      renderer.renderLockdownStatus(lastDaemonStatus, state);
    });
  }
}

async function pollLockdownDaemon() {
  const status = await lockdownBridge.getStatus();
  const wasOffline = !lastDaemonStatus.online;
  lastDaemonStatus = status;

  if (status.online) {
    if (wasOffline) {
      // Push current state as soon as daemon comes online
      lastDaemonStatus = await lockdownBridge.syncState({
        penaltyActive: Boolean(state.penaltyState?.active),
        settings: state.settings
      });
    }
    if (status.emergencyOverride && !status.emergencyOverride.acknowledged) {
      const ts = status.emergencyOverride.iso || new Date().toLocaleTimeString();
      await lockdownBridge.ackEmergencyOverride();
      renderer.showIntegrityToast(`[SYSTEM INTEGRITY OVERRIDE] Emergency unlock executed at ${ts}.`);
      commitState({
        ...state,
        lastEventMessage: `[SYSTEM INTEGRITY OVERRIDE] Desktop EMERGENCY_UNLOCK.bat used at ${ts}.`,
        updatedAtClient: Date.now()
      });
      return;
    }
  }
  renderer.renderLockdownStatus(lastDaemonStatus, state);
}

function runPeriodicChecks() {
  const now = new Date();
  const nowMs = now.getTime();
  let updated = state;

  // 1. Midnight Rollover check (respects Grace Day & Maintenance Mode)
  const afterMidnight = evaluateMidnightRollover(updated, now);
  if (afterMidnight !== updated) {
    updated = afterMidnight;
  }

  // 2. Daily Lock-in Deadline check (respects Grace Day & Maintenance Mode)
  const afterLockIn = checkLockInDeadline(updated, now);
  if (afterLockIn !== updated) {
    updated = afterLockIn;
  }

  // 3. Core Daily Quest cumulative Plank & user-added timer ticks (persisted continuously)
  const afterCorePlank = tickCorePlankTimer(updated, nowMs);
  if (afterCorePlank !== updated) {
    updated = afterCorePlank;
  }

  const afterUserCoreTimers = tickUserCoreTimers(updated, nowMs);
  if (afterUserCoreTimers !== updated) {
    updated = afterUserCoreTimers;
  }

  // 4. Custom Daily Task Minimum Focus timers tick
  const afterFocus = tickTaskFocusTimers(updated, nowMs);
  if (afterFocus !== updated) {
    updated = afterFocus;
  }

  // 5. Penalty Zone live unskippable Plank countdown tick
  if (updated.penaltyState?.active && updated.penaltyState.plankRunning) {
    const tickedPenalty = tickPlankTimer(updated.penaltyState, 1);
    updated = {
      ...updated,
      penaltyState: tickedPenalty,
      updatedAtClient: nowMs
    };
  }

  if (updated !== state) {
    commitState(updated);
  } else {
    renderer.renderTimers(state, now);
  }
}

function bindEvents() {
  // Click-to-edit Hunter Name inline (no native prompt, works smoothly in WebView2 & Lively)
  const nameEl = document.getElementById('player-name');
  const startNameEdit = () => {
    if (nameEl.querySelector('input')) return;
    const current = state.name || 'SUNG JINWOO';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'sys-input';
    input.value = current;
    input.maxLength = 28;
    input.style.padding = '2px 6px';
    input.style.fontSize = '13px';
    nameEl.textContent = '';
    nameEl.appendChild(input);
    input.focus();
    input.select();

    const finish = () => {
      const nextName = input.value.trim().toUpperCase() || current;
      commitState({ ...state, name: nextName, updatedAtClient: Date.now() });
    };
    input.addEventListener('blur', finish, { once: true });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') {
        input.value = current;
        input.blur();
      }
    });
  };
  nameEl.addEventListener('click', startNameEdit);
  nameEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') startNameEdit();
  });

  // Optional Day-1 Grace Period Early Enforcement Activation
  const activateBtn = document.getElementById('btn-activate-enforcement');
  if (activateBtn) {
    activateBtn.addEventListener('click', () => {
      commitState(activateEnforcementNow(state, new Date()));
    });
  }

  // Spend Ability Points
  document.getElementById('stats-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('.stat-plus-btn');
    if (!btn) return;
    const statKey = btn.dataset.stat;
    commitState(spendAbilityPoint(state, statKey));
  });

  // Quick-Add / Edit Permanent Core Daily Quests (Inline Form inside [ DAILY QUEST ])
  const btnToggleAddCore = document.getElementById('btn-toggle-add-core');
  const addCoreForm = document.getElementById('add-core-form');
  const coreAddName = document.getElementById('core-add-name');
  const coreAddTarget = document.getElementById('core-add-target');
  const coreCatExerciseBtn = document.getElementById('core-cat-exercise');
  const coreCatOtherBtn = document.getElementById('core-cat-other');
  const coreAddMode = document.getElementById('core-add-mode');
  const btnCoreAddSubmit = document.getElementById('btn-core-add-submit');
  const btnCoreAddCancel = document.getElementById('btn-core-add-cancel');

  let selectedCoreCategory = 'exercise';
  let editingCoreId = null;

  const setCoreFormCategory = (cat) => {
    selectedCoreCategory = cat === 'other' ? 'other' : 'exercise';
    coreCatExerciseBtn?.classList.toggle('active', selectedCoreCategory === 'exercise');
    coreCatOtherBtn?.classList.toggle('active', selectedCoreCategory === 'other');
  };

  const syncCoreFormModeUI = () => {
    if (!coreAddMode || !coreAddTarget) return;
    const mode = coreAddMode.value;
    if (mode === 'verify') {
      coreAddTarget.classList.add('hidden');
    } else {
      coreAddTarget.classList.remove('hidden');
      if (mode === 'timer') {
        coreAddTarget.placeholder = 'Min';
        coreAddTarget.max = '240';
        if (!coreAddTarget.value) coreAddTarget.value = '15';
      } else {
        coreAddTarget.placeholder = 'Reps';
        coreAddTarget.max = '999';
        if (!coreAddTarget.value) coreAddTarget.value = '20';
      }
    }
  };

  const closeCoreForm = () => {
    editingCoreId = null;
    addCoreForm?.classList.add('hidden');
    if (btnToggleAddCore) btnToggleAddCore.textContent = '+ ADD CORE';
    if (btnCoreAddSubmit) btnCoreAddSubmit.textContent = '+ ADD';
    btnCoreAddCancel?.classList.add('hidden');
    if (coreAddName) coreAddName.value = '';
    if (coreAddMode) coreAddMode.value = 'reps';
    if (coreAddTarget) coreAddTarget.value = '20';
    setCoreFormCategory('exercise');
    syncCoreFormModeUI();
  };

  const openEditCoreForm = (questId) => {
    if (state.penaltyState?.active) return;
    const quest = (state.userCoreQuests || []).find((q) => q.id === questId);
    if (!quest) return;
    const src = quest.pendingUpdate || quest;
    editingCoreId = questId;
    addCoreForm?.classList.remove('hidden');
    if (btnToggleAddCore) btnToggleAddCore.textContent = '× CLOSE';
    if (btnCoreAddSubmit) btnCoreAddSubmit.textContent = 'SAVE';
    btnCoreAddCancel?.classList.remove('hidden');
    if (coreAddName) coreAddName.value = src.name || quest.name;
    if (coreAddMode) coreAddMode.value = src.mode || quest.mode || 'reps';
    if (coreAddTarget) {
      coreAddTarget.value = String(src.target || quest.target || (src.mode === 'timer' ? 15 : 20));
    }
    setCoreFormCategory(src.category || quest.category);
    syncCoreFormModeUI();
    coreAddName?.focus();
  };

  btnToggleAddCore?.addEventListener('click', () => {
    if (!addCoreForm) return;
    const isHidden = addCoreForm.classList.contains('hidden');
    if (isHidden) {
      editingCoreId = null;
      addCoreForm.classList.remove('hidden');
      btnToggleAddCore.textContent = '× CLOSE';
      if (btnCoreAddSubmit) btnCoreAddSubmit.textContent = '+ ADD';
      btnCoreAddCancel?.classList.add('hidden');
      syncCoreFormModeUI();
      coreAddName?.focus();
    } else {
      closeCoreForm();
    }
  });

  coreCatExerciseBtn?.addEventListener('click', () => setCoreFormCategory('exercise'));
  coreCatOtherBtn?.addEventListener('click', () => setCoreFormCategory('other'));
  coreAddMode?.addEventListener('change', () => {
    if (coreAddTarget && !editingCoreId) {
      coreAddTarget.value = coreAddMode.value === 'timer' ? '15' : '20';
    }
    syncCoreFormModeUI();
  });
  btnCoreAddCancel?.addEventListener('click', closeCoreForm);

  addCoreForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = coreAddName?.value.trim();
    if (!name) return;
    const mode = coreAddMode?.value || 'reps';
    const fallbackTarget = mode === 'timer' ? 15 : 20;
    const target = mode === 'verify' ? 1 : parseInt(coreAddTarget?.value, 10) || fallbackTarget;
    const payload = { name, category: selectedCoreCategory, mode, target };

    if (editingCoreId) {
      commitState(editUserCoreQuest(state, editingCoreId, payload, new Date()));
    } else {
      commitState(addUserCoreQuest(state, payload, Date.now()));
    }
    closeCoreForm();
  });

  // Core Daily Quests: Rep Logger, Plank & User Timers, Verify Habits, Edit/Delete
  document.getElementById('core-quest-list').addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target || target.disabled) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    if (action === 'log-reps') {
      const amount = Number(target.dataset.amount);
      commitState(logCoreReps(state, id, amount, Date.now()));
    } else if (action === 'toggle-core-plank') {
      commitState(toggleCorePlankTimer(state, Date.now()));
    } else if (action === 'toggle-user-core-timer') {
      commitState(toggleUserCoreTimer(state, id, Date.now()));
    } else if (action === 'open-verify-core') {
      openVerifyModal(id, 'user-core');
    } else if (action === 'edit-user-core') {
      openEditCoreForm(id);
    } else if (action === 'delete-user-core') {
      if (editingCoreId === id) closeCoreForm();
      commitState(deleteUserCoreQuest(state, id, new Date()));
    }
  });

  // Custom Daily Task Category Pill (defaults to Study/Other, click to toggle Exercise)
  const taskCatPill = document.getElementById('task-category-pill');
  const setTaskCatPill = (cat) => {
    if (!taskCatPill) return;
    const isEx = cat === 'exercise';
    taskCatPill.dataset.category = isEx ? 'exercise' : 'other';
    taskCatPill.textContent = isEx ? 'Exercise' : 'Study/Other';
    taskCatPill.classList.toggle('cat-exercise', isEx);
    taskCatPill.classList.toggle('cat-other', !isEx);
  };
  taskCatPill?.addEventListener('click', () => {
    const nextCat = taskCatPill.dataset.category === 'exercise' ? 'other' : 'exercise';
    setTaskCatPill(nextCat);
  });

  // Add Custom Daily Task (with optional Minimum Focus Timer & Category)
  document.getElementById('task-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('task-input');
    const minsInput = document.getElementById('task-focus-mins');
    const title = input.value.trim();
    if (!title) return;
    const focusMinutes = Math.max(0, Math.min(240, parseInt(minsInput?.value, 10) || 0));
    const category = taskCatPill?.dataset.category === 'exercise' ? 'exercise' : 'other';
    input.value = '';
    if (minsInput) minsInput.value = '';
    setTaskCatPill('other');
    commitState(addDailyTask(state, title, { focusMinutes, category }));
  });

  // Anti-Cheat Verify Completion Modal Controller (supports Custom Tasks & User Core Habits)
  const verifyModal = document.getElementById('verify-modal');
  const verifyTaskTitle = document.getElementById('verify-task-title');
  const verifyTaskXp = document.getElementById('verify-task-xp');
  const verifyProofNote = document.getElementById('verify-proof-note');
  const verifyNoteCount = document.getElementById('verify-note-count');
  const verifyProofFile = document.getElementById('verify-proof-file');
  const verifyFileInfo = document.getElementById('verify-file-info');
  const btnHoldVerify = document.getElementById('btn-hold-verify');
  const holdProgressFill = document.getElementById('verify-hold-progress');
  const holdVerifyLabel = document.getElementById('verify-hold-label');
  const HOLD_DURATION_MS = 3000;

  let verifyingTarget = null; // { kind: 'custom' | 'user-core', id: string }
  let selectedFileMeta = null;
  let holdTimerId = null;
  let holdStartedAt = 0;

  const isProofReady = () => {
    const noteLen = verifyProofNote.value.trim().length;
    return noteLen >= MIN_PROOF_NOTE_CHARS || Boolean(selectedFileMeta?.fileName);
  };

  const resetHoldState = () => {
    if (holdTimerId !== null) {
      clearInterval(holdTimerId);
      holdTimerId = null;
    }
    holdStartedAt = 0;
    holdProgressFill.style.width = '0%';
    holdVerifyLabel.textContent = 'HOLD TO VERIFY (3.0s)';
  };

  const updateVerifyValidity = () => {
    const noteLen = verifyProofNote.value.trim().length;
    verifyNoteCount.textContent = `${noteLen} / ${MIN_PROOF_NOTE_CHARS} chars`;
    verifyNoteCount.classList.toggle('valid', noteLen >= MIN_PROOF_NOTE_CHARS);
    btnHoldVerify.disabled = !isProofReady();
    if (btnHoldVerify.disabled) {
      resetHoldState();
    }
  };

  const closeVerifyModal = () => {
    resetHoldState();
    verifyingTarget = null;
    selectedFileMeta = null;
    verifyModal.classList.add('hidden');
  };

  const openVerifyModal = (targetId, kind = 'custom') => {
    let title = '';
    let baseXp = 35;

    if (kind === 'user-core') {
      const quest = getCoreQuestProgress(state).find(
        (q) => q.id === targetId && q.isUserAdded && q.mode === 'verify'
      );
      if (!quest || quest.completed) return;
      title = quest.name;
      baseXp = quest.xpReward || 25;
    } else {
      const task = (state.dailyTasks || []).find((t) => t.id === targetId);
      if (!task || task.completed) return;
      const focusRem = Math.max(
        0,
        (Number(task.focusSecondsTotal) || 0) - (Number(task.focusElapsedSeconds) || 0)
      );
      if (focusRem > 0) return;
      title = task.title;
      baseXp = task.xpReward || 35;
    }

    verifyingTarget = { kind, id: targetId };
    selectedFileMeta = null;
    verifyTaskTitle.textContent = title;
    const mult = isCurseOfSlothActive(state, Date.now()) ? 0.5 : 1;
    verifyTaskXp.textContent = `+${Math.round(baseXp * mult)} XP`;
    verifyProofNote.value = '';
    verifyProofFile.value = '';
    verifyFileInfo.textContent = 'No file selected (only filename metadata is stored).';
    verifyFileInfo.classList.remove('valid');
    resetHoldState();
    updateVerifyValidity();
    verifyModal.classList.remove('hidden');
    verifyProofNote.focus();
  };

  verifyProofNote.addEventListener('input', updateVerifyValidity);
  verifyProofFile.addEventListener('change', () => {
    const file = verifyProofFile.files?.[0];
    if (file) {
      selectedFileMeta = { fileName: file.name, fileSize: file.size };
      verifyFileInfo.textContent = `Attached metadata: ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`;
      verifyFileInfo.classList.add('valid');
    } else {
      selectedFileMeta = null;
      verifyFileInfo.textContent = 'No file selected (only filename metadata is stored).';
      verifyFileInfo.classList.remove('valid');
    }
    updateVerifyValidity();
  });

  const startHoldVerify = (e) => {
    if (btnHoldVerify.disabled || !verifyingTarget) return;
    e.preventDefault();
    resetHoldState();
    holdStartedAt = performance.now();
    holdTimerId = setInterval(() => {
      const elapsed = performance.now() - holdStartedAt;
      const pct = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
      const remSec = Math.max(0, (HOLD_DURATION_MS - elapsed) / 1000);
      holdProgressFill.style.width = `${pct.toFixed(1)}%`;
      holdVerifyLabel.textContent = remSec > 0 ? `HOLDING... ${remSec.toFixed(1)}s` : 'VERIFIED!';

      if (elapsed >= HOLD_DURATION_MS) {
        const targetToComplete = verifyingTarget;
        const proof = {
          note: verifyProofNote.value.trim(),
          fileName: selectedFileMeta?.fileName || null,
          fileSize: selectedFileMeta?.fileSize ?? null
        };
        closeVerifyModal();
        if (targetToComplete.kind === 'user-core') {
          commitState(completeUserCoreHabitVerified(state, targetToComplete.id, proof, Date.now()));
        } else {
          commitState(completeCustomTaskVerified(state, targetToComplete.id, proof, Date.now()));
        }
      }
    }, 40);
  };

  btnHoldVerify.addEventListener('pointerdown', startHoldVerify);
  btnHoldVerify.addEventListener('pointerup', resetHoldState);
  btnHoldVerify.addEventListener('pointerleave', resetHoldState);
  btnHoldVerify.addEventListener('pointercancel', resetHoldState);
  document.getElementById('verify-close').addEventListener('click', closeVerifyModal);

  // Custom Daily Tasks actions (Focus Timer / Open Verify Modal / Delete)
  document.getElementById('task-list').addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target || target.disabled) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    if (action === 'toggle-focus') {
      commitState(toggleTaskFocusTimer(state, id, Date.now()));
    } else if (action === 'open-verify') {
      openVerifyModal(id);
    } else if (action === 'delete-task') {
      commitState(deleteDailyTask(state, id));
    }
  });

  // 10-Rank Preview Selector (never mutates real daily progress)
  document.getElementById('rank-preview-select').addEventListener('change', (e) => {
    const val = e.target.value;
    commitState({
      ...state,
      settings: {
        ...state.settings,
        previewRankKey: val === 'live' ? null : val
      }
    });
  });

  // Dock Hide / Show Toggle
  document.getElementById('btn-hide-dock').addEventListener('click', () => {
    commitState({
      ...state,
      settings: { ...state.settings, dockHidden: true }
    });
  });
  document.getElementById('btn-show-dock').addEventListener('click', () => {
    commitState({
      ...state,
      settings: { ...state.settings, dockHidden: false }
    });
  });

  // Penalty Simulator Modal
  const simModal = document.getElementById('sim-modal');
  document.getElementById('btn-sim-menu').addEventListener('click', () => simModal.classList.remove('hidden'));
  document.getElementById('sim-close').addEventListener('click', () => simModal.classList.add('hidden'));

  document.getElementById('sim-lockin-miss').addEventListener('click', () => {
    simModal.classList.add('hidden');
    const resetLock = {
      ...state,
      lockInStatus: { ...state.lockInStatus, missedDeadline: false, forcedInjected: false }
    };
    commitState(checkLockInDeadline(resetLock, new Date(), { forceTrigger: true }));
  });

  document.getElementById('sim-day1-miss').addEventListener('click', () => {
    simModal.classList.add('hidden');
    commitState(applyMissedDayEscalation(state, new Date(), 1), { syncHost: true });
  });

  document.getElementById('sim-day2-miss').addEventListener('click', () => {
    simModal.classList.add('hidden');
    commitState(applyMissedDayEscalation(state, new Date(), 2), { syncHost: true });
  });

  document.getElementById('sim-permadeath').addEventListener('click', () => {
    simModal.classList.add('hidden');
    commitState(applyMissedDayEscalation(state, new Date(), 3), { syncHost: true });
  });

  document.getElementById('sim-add-xp').addEventListener('click', () => {
    simModal.classList.add('hidden');
    commitState(awardXp(state, 250));
  });

  // Penalty Overlay Controls
  document.getElementById('penalty-exercise-list').addEventListener('change', (e) => {
    const input = e.target.closest('input[data-penalty-ex]');
    if (!input) return;
    const nextPenalty = togglePenaltyExercise(state.penaltyState, input.dataset.penaltyEx);
    commitState({ ...state, penaltyState: nextPenalty, updatedAtClient: Date.now() });
  });

  document.getElementById('btn-plank-toggle').addEventListener('click', () => {
    const nextPenalty = setPlankRunning(state.penaltyState, !state.penaltyState.plankRunning);
    commitState({ ...state, penaltyState: nextPenalty, updatedAtClient: Date.now() });
  });

  document.getElementById('btn-complete-penalty').addEventListener('click', () => {
    commitState(completePenaltyQuest(state), { syncHost: true });
  });

  // Permadeath Respawn
  document.getElementById('btn-respawn').addEventListener('click', () => {
    commitState(confirmRespawn(state), { syncHost: true });
  });

  // Settings Modal & Factory Reset Confirmation Modal
  const settingsModal = document.getElementById('settings-modal');
  const resetConfirmModal = document.getElementById('reset-confirm-modal');

  const openSettings = async () => {
    const penaltyLockedOn = Boolean(state.penaltyState?.active && state.settings.lockdownEnabled);
    const lockdownToggle = document.getElementById('set-lockdown-enabled');
    const lockdownLockHint = document.getElementById('lockdown-lock-hint');
    lockdownToggle.checked = Boolean(state.settings.lockdownEnabled);
    lockdownToggle.disabled = penaltyLockedOn;
    if (lockdownLockHint) {
      lockdownLockHint.classList.toggle('hidden', !penaltyLockedOn);
    }
    document.getElementById('set-allow-productivity').checked = state.settings.allowProductivityAndPdf !== false;
    document.getElementById('set-allow-upgrade').checked = state.settings.allowUpgradeTools !== false;
    document.getElementById('set-allow-gmail').checked = Boolean(state.settings.allowGmailAndClassroom);
    document.getElementById('set-allow-github').checked = Boolean(state.settings.allowGitHub);
    document.getElementById('set-allow-android-build').checked = Boolean(state.settings.allowAndroidBuildTools);

    document.getElementById('set-maintenance-mode').checked = Boolean(state.settings.maintenanceMode);
    document.getElementById('set-deadline-mode').value = state.lockInStatus.deadlineMode || 'same_day';
    document.getElementById('set-deadline-time').value = state.lockInStatus.deadlineTime || '10:00';
    document.getElementById('set-blocker-enabled').checked = Boolean(state.settings.blockerEnabled);
    document.getElementById('set-blocked-procs').value = (state.settings.blockedProcesses || []).join('\n');
    document.getElementById('set-blocked-domains').value = (state.settings.blockedDomains || []).join('\n');
    document.getElementById('set-sync-uid').value = state.settings.syncPlayerId || 'hunter-primary-001';
    document.getElementById('set-firebase-json').value = state.settings.firebaseConfig
      ? JSON.stringify(state.settings.firebaseConfig, null, 2)
      : '';

    renderer.renderLockdownStatus(lastDaemonStatus, state);
    pollLockdownDaemon();

    const startupCheckbox = document.getElementById('set-win-startup');
    const hostNote = document.getElementById('host-status-note');
    const hostStatus = await bridge.getHostStatus();
    if (hostStatus.host) {
      startupCheckbox.disabled = false;
      startupCheckbox.checked = Boolean(hostStatus.startupEnabled);
      hostNote.textContent = `Native Windows Wallpaper Host connected (Mode: ${hostStatus.mode}). Hotkey Ctrl+Alt+S toggles Interactive Focus Mode. Hosts file write permission: ${hostStatus.hostsPermission ? 'YES (Admin)' : 'Standard User (Process blocking active; run as Admin for hosts file blocking)'}.`;
    } else {
      startupCheckbox.disabled = true;
      startupCheckbox.checked = false;
      hostNote.textContent =
        'Running in browser / Lively mode. Launch Start_System_Wallpaper.bat on your Desktop for native WorkerW attachment, Ctrl+Alt+S toggle, Startup toggle, and Distraction Blocker.';
    }

    const backupStatusHint = document.getElementById('backup-status-hint');
    if (backupStatusHint) {
      backupStatusHint.textContent = 'Back up or restore your full progress safely as JSON.';
      backupStatusHint.classList.remove('valid', 'error');
    }

    settingsModal.classList.remove('hidden');
  };

  document.getElementById('btn-settings').addEventListener('click', openSettings);
  document.getElementById('settings-close').addEventListener('click', () => settingsModal.classList.add('hidden'));

  // Export & Import JSON Backup
  const btnExportBackup = document.getElementById('btn-export-backup');
  const btnImportBackup = document.getElementById('btn-import-backup');
  const importBackupFile = document.getElementById('import-backup-file');
  const backupStatusHint = document.getElementById('backup-status-hint');

  btnExportBackup?.addEventListener('click', () => {
    try {
      const json = exportBackupPayload(state);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `the-system-backup-${getLocalDateKey(new Date())}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (backupStatusHint) {
        backupStatusHint.textContent = `Backup exported (${a.download}).`;
        backupStatusHint.classList.remove('error');
        backupStatusHint.classList.add('valid');
      }
    } catch (err) {
      if (backupStatusHint) {
        backupStatusHint.textContent = `Export failed: ${err?.message || 'Unable to save file.'}`;
        backupStatusHint.classList.remove('valid');
        backupStatusHint.classList.add('error');
      }
    }
  });

  btnImportBackup?.addEventListener('click', () => {
    importBackupFile?.click();
  });

  importBackupFile?.addEventListener('change', async () => {
    const file = importBackupFile.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const restored = parseBackupPayload(text);
      const restoredWithLog = {
        ...restored,
        lastEventMessage: `[BACKUP RESTORED] Imported "${file.name}" (Lv. ${restored.level} ${restored.name}).`,
        updatedAtClient: Date.now()
      };
      commitState(restoredWithLog, { syncHost: true });
      if (backupStatusHint) {
        backupStatusHint.textContent = `Restored Lv. ${restored.level} (${restored.name}) from ${file.name}.`;
        backupStatusHint.classList.remove('error');
        backupStatusHint.classList.add('valid');
      }
    } catch (err) {
      const msg = err?.message || 'Invalid backup file.';
      if (backupStatusHint) {
        backupStatusHint.textContent = `Import failed: ${msg}`;
        backupStatusHint.classList.remove('valid');
        backupStatusHint.classList.add('error');
      }
      renderer.showIntegrityToast(`[BACKUP IMPORT FAILED] ${msg}`);
    } finally {
      importBackupFile.value = '';
    }
  });

  document.getElementById('btn-factory-reset').addEventListener('click', () => {
    resetConfirmModal.classList.remove('hidden');
  });
  document.getElementById('btn-reset-cancel').addEventListener('click', () => {
    resetConfirmModal.classList.add('hidden');
  });
  document.getElementById('btn-reset-confirm').addEventListener('click', () => {
    resetConfirmModal.classList.add('hidden');
    settingsModal.classList.add('hidden');
    commitState(factoryResetState(state, new Date()), { syncHost: true });
  });

  document.getElementById('btn-dry-run-test').addEventListener('click', async () => {
    const res = await lockdownBridge.startDryRun(10);
    lastDaemonStatus = res.status;
    renderer.renderLockdownStatus(lastDaemonStatus, state);
    if (!res.ok) {
      renderer.showIntegrityToast('PC Lockdown Daemon offline. Start lockdown-service\\Start_Lockdown_Daemon.bat first.');
    }
  });

  // Hidden 5-second long-press emergency recovery gesture on version badge (for Android Capacitor app)
  const versionBadge = document.getElementById('system-version-badge');
  if (versionBadge) {
    let verHoldTimer = null;
    const clearVerHold = () => {
      if (verHoldTimer) {
        clearTimeout(verHoldTimer);
        verHoldTimer = null;
      }
    };
    versionBadge.addEventListener('pointerdown', () => {
      clearVerHold();
      verHoldTimer = setTimeout(async () => {
        try {
          if (isNativeAndroid()) {
            const res = await triggerAndroidEmergencyRecovery();
            if (res?.unlocked) {
              const ts = new Date().toLocaleTimeString();
              renderer.showIntegrityToast(`[SYSTEM INTEGRITY OVERRIDE] Android Emergency Recovery unlocked at ${ts}.`);
              commitState(
                {
                  ...state,
                  penaltyState: { ...state.penaltyState, active: false, plankRunning: false },
                  settings: { ...state.settings, lockdownEnabled: false },
                  lastEventMessage: `[SYSTEM INTEGRITY OVERRIDE] Android 5s Emergency Recovery used at ${ts}.`,
                  updatedAtClient: Date.now()
                },
                { syncHost: true }
              );
            }
          } else {
            renderer.showIntegrityToast('PC Emergency Recovery: run Desktop\\EMERGENCY_UNLOCK.bat');
          }
        } catch {
          // ignore
        }
      }, 5000);
    });
    versionBadge.addEventListener('pointerup', clearVerHold);
    versionBadge.addEventListener('pointerleave', clearVerHold);
    versionBadge.addEventListener('pointercancel', clearVerHold);
  }

  document.getElementById('btn-restore-distractions').addEventListener('click', async () => {
    await bridge.restoreDistractionsNow();
    commitState({
      ...state,
      lastEventMessage: 'Distraction Blocker restored all processes and hosts entries.'
    });
  });

  document.getElementById('settings-save').addEventListener('click', async () => {
    const penaltyLockedOn = Boolean(state.penaltyState?.active && state.settings.lockdownEnabled);
    const lockdownEnabled = penaltyLockedOn ? true : document.getElementById('set-lockdown-enabled').checked;
    const allowProductivityAndPdf = document.getElementById('set-allow-productivity').checked;
    const allowUpgradeTools = document.getElementById('set-allow-upgrade').checked;
    const allowGmailAndClassroom = document.getElementById('set-allow-gmail').checked;
    const allowGitHub = document.getElementById('set-allow-github').checked;
    const allowAndroidBuildTools = document.getElementById('set-allow-android-build').checked;

    const maintenanceMode = document.getElementById('set-maintenance-mode').checked;
    const deadlineMode = document.getElementById('set-deadline-mode').value;
    const deadlineTime = document.getElementById('set-deadline-time').value || '10:00';
    const blockerEnabled = document.getElementById('set-blocker-enabled').checked;
    const blockedProcesses = document
      .getElementById('set-blocked-procs')
      .value.split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const blockedDomains = document
      .getElementById('set-blocked-domains')
      .value.split(/[\r\n,]+/)
      .map((s) => s.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, ''))
      .filter(Boolean);
    const syncPlayerId = document.getElementById('set-sync-uid').value.trim() || 'hunter-primary-001';
    const rawFirebase = document.getElementById('set-firebase-json').value.trim();

    const parseFirebaseConfigInput = (raw) => {
      try {
        return JSON.parse(raw);
      } catch {
        // Also accept raw JS snippets pasted directly from Firebase Console (const firebaseConfig = { ... };)
        const start = raw.indexOf('{');
        const end = raw.lastIndexOf('}');
        if (start === -1 || end === -1 || end <= start) {
          throw new Error('Invalid JSON');
        }
        const normalized = raw
          .slice(start, end + 1)
          .replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3')
          .replace(/:\s*'([^']*)'/g, ': "$1"')
          .replace(/,\s*([}\]])/g, '$1');
        return JSON.parse(normalized);
      }
    };

    let firebaseConfig = null;
    if (rawFirebase) {
      try {
        const parsed = parseFirebaseConfigInput(rawFirebase);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !parsed.apiKey || !parsed.projectId) {
          renderer.setSyncStatus({
            status: 'error',
            message: 'Firebase config must include at least "apiKey" and "projectId".'
          });
          return;
        }
        firebaseConfig = parsed;
      } catch {
        renderer.setSyncStatus({
          status: 'error',
          message: 'Invalid Firebase config JSON. Paste the firebaseConfig object from Firebase Console.'
        });
        return;
      }
    }

    const startupCheckbox = document.getElementById('set-win-startup');
    if (!startupCheckbox.disabled) {
      await bridge.setStartupEnabled(startupCheckbox.checked);
    }

    const nextState = {
      ...state,
      lockInStatus: {
        ...state.lockInStatus,
        deadlineMode,
        deadlineTime
      },
      settings: {
        ...state.settings,
        lockdownEnabled,
        allowProductivityAndPdf,
        allowUpgradeTools,
        allowGmailAndClassroom,
        allowGitHub,
        allowAndroidBuildTools,
        maintenanceMode,
        blockerEnabled,
        blockedProcesses,
        blockedDomains,
        syncPlayerId,
        firebaseConfig
      },
      lastEventMessage: maintenanceMode
        ? 'System settings saved. Setup / Maintenance Mode active (penalties paused).'
        : 'System settings saved.',
      updatedAtClient: Date.now()
    };

    settingsModal.classList.add('hidden');
    commitState(nextState, { syncHost: true });
    storage.initCloudSync(state);
  });

  // Native Desktop Host Mode Indicator & Lively Property Listener
  bridge.onModeChange = (mode) => {
    const banner = document.getElementById('mode-banner');
    if (bridge.isDesktopHost()) {
      banner.classList.toggle('hidden', mode === 'wallpaper');
    }
  };

  bridge.onLivelyProperty = (name, val) => {
    if (name === 'rankPreview') {
      const idx = Number(val);
      const previewKey = idx > 0 && RANKS[idx - 1] ? RANKS[idx - 1].key : null;
      commitState({ ...state, settings: { ...state.settings, previewRankKey: previewKey } });
    } else if (name === 'hideDock') {
      commitState({ ...state, settings: { ...state.settings, dockHidden: Boolean(val) } });
    }
  };
}

function installLivelyInputGuard() {
  const DEDUP_WINDOW_MS = 50;
  const DEDUP_KEYS = new Set(['Backspace', 'Delete', 'Enter']);

  const isEditableField = (el) =>
    el instanceof HTMLElement && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');

  let lastInsert = { target: null, data: null, time: 0 };
  let lastControlKey = { target: null, key: null, time: 0 };

  document.addEventListener(
    'beforeinput',
    (event) => {
      if (!isEditableField(event.target)) return;
      if (event.inputType !== 'insertText' || event.data == null) return;

      const now = performance.now();
      if (
        event.target === lastInsert.target &&
        event.data === lastInsert.data &&
        now - lastInsert.time < DEDUP_WINDOW_MS
      ) {
        event.preventDefault();
        lastInsert = { target: null, data: null, time: 0 };
        return;
      }

      lastInsert = { target: event.target, data: event.data, time: now };
    },
    true
  );

  document.addEventListener(
    'keydown',
    (event) => {
      if (!isEditableField(event.target)) return;
      if (event.repeat || !DEDUP_KEYS.has(event.key)) return;

      const now = performance.now();
      if (
        event.target === lastControlKey.target &&
        event.key === lastControlKey.key &&
        now - lastControlKey.time < DEDUP_WINDOW_MS
      ) {
        event.preventDefault();
        lastControlKey = { target: null, key: null, time: 0 };
        return;
      }

      lastControlKey = { target: event.target, key: event.key, time: now };
    },
    true
  );
}

function bootstrap() {
  installLivelyInputGuard();
  bindEvents();

  if (storage.lastIntegrityCheck && !storage.lastIntegrityCheck.valid) {
    const reason = storage.lastIntegrityCheck.reason || 'Manual state modification detected.';
    state = applyIntegrityPenalty(state, reason, Date.now());
    storage.saveLocal(state);
    renderer.showIntegrityToast(`[SYSTEM INTEGRITY WARNING] -5 HP — ${reason}`);
  }

  renderer.render(state, new Date());
  canvasFX.start();

  // Immediately push initial local state to native Android SharedPreferences / PC Lockdown Daemon
  lockdownBridge.syncState({
    penaltyActive: Boolean(state.penaltyState?.active),
    settings: state.settings
  });

  // Initialize StorageService (offline immediately, Firestore if configured)
  storage.initCloudSync(state, {
    onRemoteUpdate: (remoteState) => {
      state = remoteState;
      renderer.render(state, new Date());
      lockdownBridge.syncState({
        penaltyActive: Boolean(state.penaltyState?.active),
        settings: state.settings
      });
    },
    onSyncStatusChange: (info) => renderer.setSyncStatus(info)
  });

  // Notify Windows host of initial penalty/blocker state once pywebview is ready
  window.addEventListener('pywebviewready', () => {
    bridge.syncPenaltyAndBlocker(Boolean(state.penaltyState?.active), state.settings);
  });

  // 1-second system heartbeat (timers, midnight rollover, lock-in deadline, plank & focus timers)
  setInterval(runPeriodicChecks, 1000);

  // 2-second Total Lockdown PC Daemon status poll (fails silently when offline)
  pollLockdownDaemon();
  setInterval(pollLockdownDaemon, 2000);
}

bootstrap();
