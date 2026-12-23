import { getRankByKey, getRankForLevel } from '../config/ranks.js';
import {
  getCoreQuestProgress,
  getLockInDeadlineDate,
  getRepCooldownRemainingMs,
  getRepStepAmounts,
  getStatBonuses,
  isCurseOfSlothActive,
  isDigitalLockdownActive,
  isGraceDayActive,
  xpRequiredForLevel
} from '../engine/gameEngine.js';
import { canClearPenalty, formatSecondsMMSS } from '../engine/penaltyEngine.js';
import { applyRankOrnaments } from './ornaments.js';

const STAT_ORDER = ['STR', 'AGI', 'PER', 'VIT', 'INT'];

function formatCountdownMs(ms) {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Builds 12 discrete circular arc segments for the FATIGUE gauge.
 */
export function initFatigueGauge(svgEl) {
  if (!svgEl) return;
  const cx = 50;
  const cy = 50;
  const r = 40;
  const totalSegments = 12;
  const gapDeg = 7;
  const sweepDeg = 360 / totalSegments - gapDeg;

  const paths = [];
  for (let i = 0; i < totalSegments; i++) {
    const startAngle = (i * (360 / totalSegments) * Math.PI) / 180;
    const endAngle = ((i * (360 / totalSegments) + sweepDeg) * Math.PI) / 180;
    const x1 = cx + r * Math.cos(startAngle);
    const y1 = cy + r * Math.sin(startAngle);
    const x2 = cx + r * Math.cos(endAngle);
    const y2 = cy + r * Math.sin(endAngle);
    paths.push(
      `<path class="fatigue-seg" data-seg="${i}" d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}" />`
    );
  }
  svgEl.innerHTML = paths.join('');
}

export class SystemRenderer {
  constructor(canvasFX) {
    this.canvasFX = canvasFX;
    this.lastOrnamentType = null;
    this._toastTimer = null;
    this.el = {
      level: document.getElementById('player-level'),
      xpFill: document.getElementById('xp-bar-fill'),
      xpText: document.getElementById('xp-text'),
      name: document.getElementById('player-name'),
      job: document.getElementById('player-job'),
      title: document.getElementById('player-title'),
      rankBadge: document.getElementById('player-rank-badge'),
      streak: document.getElementById('player-streak'),
      hpValue: document.getElementById('hp-value'),
      hpFill: document.getElementById('hp-bar-fill'),
      mpValue: document.getElementById('mp-value'),
      mpFill: document.getElementById('mp-bar-fill'),
      fatigueSvg: document.getElementById('fatigue-svg'),
      fatigueValue: document.getElementById('fatigue-value'),
      statsGrid: document.getElementById('stats-grid'),
      availablePoints: document.getElementById('available-points'),
      systemLog: document.getElementById('system-log'),
      alertStrip: document.getElementById('alert-strip'),
      maintenanceBadge: document.getElementById('maintenance-badge'),
      graceBanner: document.getElementById('grace-banner'),
      lockinCountdown: document.getElementById('lockin-countdown'),
      lockinBadge: document.getElementById('lockin-badge'),
      midnightCountdown: document.getElementById('midnight-countdown'),
      questProgressBadge: document.getElementById('quest-progress-badge'),
      coreQuestList: document.getElementById('core-quest-list'),
      coreCooldownBadge: document.getElementById('core-cooldown-badge'),
      customTaskCount: document.getElementById('custom-task-count'),
      taskList: document.getElementById('task-list'),
      syncIndicator: document.getElementById('sync-indicator'),
      missCounter: document.getElementById('miss-counter'),
      dock: document.getElementById('control-dock'),
      showDockPill: document.getElementById('btn-show-dock'),
      rankSelect: document.getElementById('rank-preview-select'),
      penaltyOverlay: document.getElementById('penalty-overlay'),
      penaltySubtitle: document.getElementById('penalty-subtitle'),
      penaltyExerciseList: document.getElementById('penalty-exercise-list'),
      plankTimerDisplay: document.getElementById('plank-timer-display'),
      btnPlankToggle: document.getElementById('btn-plank-toggle'),
      btnCompletePenalty: document.getElementById('btn-complete-penalty'),
      deathOverlay: document.getElementById('death-overlay'),
      integrityToast: document.getElementById('integrity-toast'),
      dryrunBanner: document.getElementById('dryrun-banner'),
      dryrunBannerText: document.getElementById('dryrun-banner-text'),
      lockdownBlockedStrip: document.getElementById('lockdown-blocked-strip'),
      lockdownDaemonBadge: document.getElementById('lockdown-daemon-badge'),
      lockdownStateBadge: document.getElementById('lockdown-state-badge'),
      lockdownRecentBlocked: document.getElementById('lockdown-recent-blocked'),
      dryRunHint: document.getElementById('dry-run-hint')
    };

    initFatigueGauge(this.el.fatigueSvg);
  }

  render(state, now = new Date()) {
    const nowMs = now.getTime();
    const liveRank = getRankForLevel(state.level);
    const previewKey = state.settings?.previewRankKey;
    const displayRank = previewKey ? getRankByKey(previewKey) : liveRank;

    const penaltyActive = Boolean(state.penaltyState?.active);
    const isDead = state.hudAlertState === 'dead';
    const warningActive = !penaltyActive && !isDead && state.hudAlertState === 'warning';
    const maintenanceActive = Boolean(state.settings?.maintenanceMode);
    const graceActive = isGraceDayActive(state, now) && !penaltyActive && !isDead;

    // Apply Rank & Alert theme attributes
    document.body.dataset.rank = displayRank.key;
    document.body.dataset.alert = penaltyActive ? 'penalty' : warningActive ? 'warning' : 'normal';

    if (this.lastOrnamentType !== displayRank.ornamentType) {
      applyRankOrnaments(displayRank.ornamentType);
      this.lastOrnamentType = displayRank.ornamentType;
    }

    if (this.canvasFX) {
      this.canvasFX.setProfile(displayRank, {
        penaltyMode: penaltyActive,
        warningMode: warningActive
      });
    }

    if (this.el.maintenanceBadge) {
      this.el.maintenanceBadge.classList.toggle('hidden', !maintenanceActive);
    }
    if (this.el.graceBanner) {
      this.el.graceBanner.classList.toggle('hidden', !graceActive);
    }

    // Top block
    const displayLevel = previewKey ? displayRank.minLevel : state.level;
    this.el.level.textContent = String(displayLevel);
    const reqXp = xpRequiredForLevel(state.level);
    const xpPct = Math.min(100, Math.round((state.xp / Math.max(1, reqXp)) * 100));
    this.el.xpFill.style.width = `${xpPct}%`;
    this.el.xpText.textContent = `${state.xp} / ${reqXp} XP`;

    if (document.activeElement !== this.el.name && !this.el.name.querySelector('input')) {
      this.el.name.textContent = state.name || 'SUNG JINWOO';
    }
    this.el.job.textContent = displayRank.job;
    this.el.title.textContent = state.customTitle || displayRank.defaultTitle;
    this.el.rankBadge.textContent = previewKey ? `${displayRank.label} (PREVIEW)` : displayRank.label;
    this.el.streak.textContent = `${state.streak || 0} ${state.streak === 1 ? 'DAY' : 'DAYS'}`;

    // Vitals
    const hpPct = Math.max(0, Math.min(100, (state.hp / Math.max(1, state.maxHp)) * 100));
    const mpPct = Math.max(0, Math.min(100, (state.mp / Math.max(1, state.maxMp)) * 100));
    this.el.hpValue.textContent = `${state.hp} / ${state.maxHp}`;
    this.el.hpFill.style.width = `${hpPct}%`;
    this.el.mpValue.textContent = `${state.mp} / ${state.maxMp}`;
    this.el.mpFill.style.width = `${mpPct}%`;

    // 12-Segment Fatigue Gauge
    const fatigue = Math.max(0, Math.min(100, Math.round(state.fatigue || 0)));
    this.el.fatigueValue.textContent = String(fatigue);
    const litCount = Math.round((fatigue / 100) * 12);
    const segs = this.el.fatigueSvg.querySelectorAll('.fatigue-seg');
    segs.forEach((seg, idx) => {
      seg.classList.remove('active', 'high', 'critical');
      if (idx < litCount) {
        seg.classList.add('active');
        if (fatigue >= 80) seg.classList.add('critical');
        else if (fatigue >= 50) seg.classList.add('high');
      }
    });

    // Alert & Debuff strip
    const alertParts = [];
    if (warningActive) {
      alertParts.push(
        '<span class="alert-badge-warning">⚠ WARNING STATE (DAY 1 MISS) — Complete all tasks today or face Rank Demotion.</span>'
      );
    }
    if (isCurseOfSlothActive(state, nowMs)) {
      const rem = formatCountdownMs(state.debuffs.curseOfSlothUntil - nowMs);
      alertParts.push(
        `<span class="alert-badge-curse">☠ CURSE OF SLOTH ACTIVE (0.5x XP, Bonus Rewards Locked) — ${rem}</span>`
      );
    }
    if (isDigitalLockdownActive(state, nowMs) && state.penaltyState?.digitalLockdownUntil > nowMs) {
      const rem = formatCountdownMs(state.penaltyState.digitalLockdownUntil - nowMs);
      alertParts.push(`<span class="alert-badge-lockdown">🔒 DIGITAL LOCKDOWN ACTIVE — ${rem}</span>`);
    }
    if (alertParts.length > 0) {
      this.el.alertStrip.innerHTML = alertParts.join('');
      this.el.alertStrip.classList.remove('hidden');
    } else {
      this.el.alertStrip.classList.add('hidden');
    }

    // Stats Sub-frame
    const bonuses = getStatBonuses(state, nowMs);
    const cursed = isCurseOfSlothActive(state, nowMs);
    this.el.statsGrid.innerHTML = STAT_ORDER.map((statKey) => {
      const val = state.stats?.[statKey] ?? 10;
      const bonus = bonuses[statKey] || 0;
      const bonusHtml = cursed
        ? `<span class="stat-bonus locked" title="Locked by Curse of Sloth">(+0)</span>`
        : bonus > 0
          ? `<span class="stat-bonus">(+${bonus})</span>`
          : `<span class="stat-bonus">(+0)</span>`;
      return `
        <div class="stat-item">
          <div class="stat-left">
            <span class="stat-name">${statKey}</span>
            <span class="stat-val">${val}</span>
            ${bonusHtml}
          </div>
          <button type="button" class="stat-plus-btn" data-stat="${statKey}" ${state.availablePoints <= 0 ? 'disabled' : ''} title="Allocate +1 Ability Point to ${statKey}">+</button>
        </div>
      `;
    }).join('');
    this.el.availablePoints.textContent = String(state.availablePoints || 0);
    this.el.systemLog.textContent = `SYSTEM: ${state.lastEventMessage || 'Awaiting orders.'}`;

    // Core Daily Quests (ALWAYS scaled to LIVE rank; never mutated by Rank Preview)
    const coreItems = getCoreQuestProgress(state);
    const coreDone = coreItems.filter((q) => q.completed).length;
    const cooldownMs = getRepCooldownRemainingMs(state, nowMs);
    const onCooldown = cooldownMs > 0;
    const plankRunning = Boolean(state.coreQuests?.plankRunning);

    if (this.el.coreQuestList) {
      this.el.coreQuestList.innerHTML = coreItems
        .map((q) => {
          const catTag = q.isUserAdded
            ? `<span class="quest-cat-tag ${q.category === 'exercise' ? 'cat-exercise' : 'cat-other'}">${q.category === 'exercise' ? 'EX' : 'STUDY'}</span>`
            : '';
          let pendingTag = '';
          if (q.isUserAdded && q.pendingDelete) {
            pendingTag = '<span class="pending-pill" title="Scheduled for removal at midnight">DEL TOMORROW</span>';
          } else if (q.isUserAdded && q.pendingUpdate) {
            const pu = q.pendingUpdate;
            const puTargetStr =
              pu.mode === 'verify'
                ? 'Verify Habit'
                : `${pu.target} ${pu.mode === 'timer' ? 'min' : 'reps'}`;
            pendingTag = `<span class="pending-pill" title="${escapeHtml(`Pending for tomorrow: ${pu.name} (${puTargetStr})`)}">EDIT TOMORROW</span>`;
          }
          const manageBtns = q.isUserAdded
            ? `
              <button type="button" class="core-icon-btn" data-action="edit-user-core" data-id="${escapeHtml(q.id)}" ${penaltyActive ? 'disabled title="Locked during Penalty Zone"' : 'title="Edit Core Quest"'}>&#9998;</button>
              <button type="button" class="core-icon-btn del-btn" data-action="delete-user-core" data-id="${escapeHtml(q.id)}" ${penaltyActive ? 'disabled title="Locked during Penalty Zone"' : `title="${q.pendingDelete ? 'Cancel scheduled removal' : 'Remove Core Quest'}"`}>&times;</button>
            `
            : '';

          if (q.type === 'timer') {
            const isRunning = q.isUserAdded ? Boolean(q.running) : plankRunning;
            const btnLabel = isRunning ? 'PAUSE' : q.current > 0 ? 'RESUME' : 'START';
            const timerAction = q.isUserAdded ? 'toggle-user-core-timer' : 'toggle-core-plank';
            const remainingIdAttr = q.isUserAdded ? '' : 'id="core-plank-remaining"';
            return `
              <li class="core-quest-row ${q.completed ? 'completed' : ''}" data-core-id="${escapeHtml(q.id)}">
                <div class="core-quest-info">
                  <div class="core-quest-name-row">
                    <span class="core-quest-name">${escapeHtml(q.name)}</span>
                    ${catTag}
                    ${pendingTag}
                  </div>
                  <span class="core-quest-progress">${formatSecondsMMSS(q.current)} / ${formatSecondsMMSS(q.target)}</span>
                </div>
                <div class="core-quest-actions">
                  ${
                    q.completed
                      ? '<span class="core-done-tag">✓ 00:00 DONE</span>'
                      : `
                        <span ${remainingIdAttr} class="plank-live-val">${formatSecondsMMSS(q.remaining)}</span>
                        <button type="button" class="sys-btn primary-btn compact-btn" data-action="${timerAction}" data-id="${escapeHtml(q.id)}">${btnLabel}</button>
                      `
                  }
                  ${manageBtns}
                </div>
              </li>
            `;
          }

          if (q.type === 'verify') {
            const proofTip = q.completed
              ? `Verified ${q.completedAt ? new Date(q.completedAt).toLocaleTimeString() : ''}${q.proof?.fileName ? ` • File: ${q.proof.fileName}` : ''}${q.proof?.note ? ` • ${q.proof.note}` : ''}`
              : '';
            return `
              <li class="core-quest-row ${q.completed ? 'completed' : ''}" data-core-id="${escapeHtml(q.id)}">
                <div class="core-quest-info">
                  <div class="core-quest-name-row">
                    <span class="core-quest-name">${escapeHtml(q.name)}</span>
                    ${catTag}
                    ${pendingTag}
                  </div>
                  <span class="core-quest-progress">${q.completed ? 'Habit verified' : 'Daily verify habit'}</span>
                </div>
                <div class="core-quest-actions">
                  ${
                    q.completed
                      ? `<span class="verified-badge" title="${escapeHtml(proofTip)}">✓ VERIFIED</span>`
                      : `<button type="button" class="sys-btn primary-btn compact-btn verify-btn" data-action="open-verify-core" data-id="${escapeHtml(q.id)}">VERIFY</button>`
                  }
                  ${manageBtns}
                </div>
              </li>
            `;
          }

          const steps = getRepStepAmounts(q.target, q.remaining, !q.isUserAdded);
          return `
            <li class="core-quest-row ${q.completed ? 'completed' : ''}" data-core-id="${escapeHtml(q.id)}">
              <div class="core-quest-info">
                <div class="core-quest-name-row">
                  <span class="core-quest-name">${escapeHtml(q.name)}</span>
                  ${catTag}
                  ${pendingTag}
                </div>
                <span class="core-quest-progress">${q.current} / ${q.target} reps</span>
              </div>
              <div class="core-quest-actions">
                ${
                  q.completed
                    ? '<span class="core-done-tag">✓ DONE</span>'
                    : steps
                        .map(
                          (amt) =>
                            `<button type="button" class="sys-btn primary-btn rep-btn" data-action="log-reps" data-id="${escapeHtml(q.id)}" data-amount="${amt}" ${onCooldown ? 'disabled' : ''}>+${amt}</button>`
                        )
                        .join('')
                }
                ${manageBtns}
              </div>
            </li>
          `;
        })
        .join('');
    }

    // Custom Daily Tasks (Anti-Cheat Verification + Optional Minimum Focus Timer)
    const tasks = state.dailyTasks || [];
    const customDone = tasks.filter((t) => t.completed).length;
    if (this.el.customTaskCount) {
      this.el.customTaskCount.textContent = `${customDone} / ${tasks.length}`;
    }
    this.el.questProgressBadge.textContent = `${coreDone + customDone} / ${coreItems.length + tasks.length} DONE`;
    this.el.missCounter.textContent = `MISSES: ${state.consecutiveMisses || 0} / 3`;

    if (tasks.length === 0) {
      this.el.taskList.innerHTML =
        '<li class="task-empty">No custom tasks added yet. Add tasks before the Lock-in Deadline (optional focus minutes supported).</li>';
    } else {
      this.el.taskList.innerHTML = tasks
        .map((t) => {
          const focusTotal = Number(t.focusSecondsTotal) || 0;
          const focusElapsed = Number(t.focusElapsedSeconds) || 0;
          const focusRemaining = Math.max(0, focusTotal - focusElapsed);
          const focusLocked = !t.completed && focusTotal > 0 && focusRemaining > 0;
          const xpText = `+${Math.round((t.xpReward || 35) * (cursed ? 0.5 : 1))} XP`;

          const proofTip = t.completed
            ? `Verified ${t.completedAt ? new Date(t.completedAt).toLocaleTimeString() : ''}${t.proof?.fileName ? ` • File: ${t.proof.fileName}` : ''}${t.proof?.note ? ` • ${t.proof.note}` : ''}`
            : '';

          const focusRow =
            !t.completed && focusTotal > 0
              ? `
                <div class="task-focus-row">
                  <span>FOCUS: <strong data-focus-display="${escapeHtml(t.id)}">${formatSecondsMMSS(focusRemaining)}</strong></span>
                  ${
                    focusRemaining > 0
                      ? `<button type="button" class="sys-btn compact-btn" data-action="toggle-focus" data-id="${escapeHtml(t.id)}">${t.focusRunning ? 'PAUSE' : focusElapsed > 0 ? 'RESUME' : 'START'}</button>`
                      : '<span class="core-done-tag">READY TO VERIFY</span>'
                  }
                </div>
              `
              : '';

          const taskCat = t.category === 'exercise' ? 'exercise' : 'other';
          const taskCatBadge = `<span class="quest-cat-tag ${taskCat === 'exercise' ? 'cat-exercise' : 'cat-other'}">${taskCat === 'exercise' ? 'EX' : 'STUDY'}</span>`;

          return `
            <li class="task-item ${t.completed ? 'completed' : ''} ${t.forced ? 'forced' : ''}" data-task-id="${escapeHtml(t.id)}">
              <div class="task-main-row">
                <span class="task-title">${escapeHtml(t.title)}</span>
                ${taskCatBadge}
                <span class="task-xp">${xpText}</span>
                ${
                  t.completed
                    ? `<span class="verified-badge" title="${escapeHtml(proofTip)}">✓ VERIFIED</span>`
                    : `<button type="button" class="sys-btn primary-btn compact-btn verify-btn" data-action="open-verify" data-id="${escapeHtml(t.id)}" ${focusLocked ? 'disabled title="Complete focus timer to unlock verification"' : ''}>VERIFY</button>`
                }
                ${
                  t.completed
                    ? ''
                    : t.forced
                      ? '<span title="System Forced Quest cannot be deleted">🔒</span>'
                      : `<button type="button" class="task-del" data-action="delete-task" data-id="${escapeHtml(t.id)}" title="Delete task">&times;</button>`
                }
              </div>
              ${focusRow}
            </li>
          `;
        })
        .join('');
    }

    // Dock visibility & Rank select sync
    const dockHidden = Boolean(state.settings?.dockHidden);
    this.el.dock.classList.toggle('hidden', dockHidden);
    this.el.showDockPill.classList.toggle('hidden', !dockHidden);
    this.el.rankSelect.value = previewKey || 'live';

    // Countdowns & cooldowns
    this.renderTimers(state, now);

    // Penalty Overlay
    this.renderPenaltyOverlay(state);

    // Death Overlay
    this.el.deathOverlay.classList.toggle('hidden', !isDead);
  }

  renderTimers(state, now = new Date()) {
    const nowMs = now.getTime();
    const maintenanceActive = Boolean(state.settings?.maintenanceMode);
    const graceActive = isGraceDayActive(state, now);

    // Midnight Reset Countdown
    if (maintenanceActive) {
      this.el.midnightCountdown.textContent = 'PAUSED';
    } else {
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
      this.el.midnightCountdown.textContent = formatCountdownMs(nextMidnight.getTime() - nowMs);
    }

    // Lock-in Deadline Countdown
    const lock = state.lockInStatus || {};
    if (maintenanceActive) {
      this.el.lockinCountdown.textContent = 'PAUSED';
      this.el.lockinBadge.textContent = 'MAINTENANCE MODE';
      this.el.lockinBadge.style.color = '#facc15';
    } else if (lock.missedDeadline) {
      this.el.lockinCountdown.textContent = 'MISSED';
      this.el.lockinBadge.textContent = '-20 HP / FORCED';
      this.el.lockinBadge.style.color = '#f87171';
    } else if ((state.dailyTasks || []).length > 0) {
      this.el.lockinCountdown.textContent = 'LOCKED IN';
      this.el.lockinBadge.textContent = 'SAFE FOR TODAY';
      this.el.lockinBadge.style.color = '#4ade80';
    } else if (graceActive) {
      this.el.lockinCountdown.textContent = 'GRACE DAY';
      this.el.lockinBadge.textContent = 'STARTS TOMORROW';
      this.el.lockinBadge.style.color = '#4ade80';
    } else {
      const deadline = getLockInDeadlineDate(lock, now);
      const diff = deadline.getTime() - nowMs;
      this.el.lockinCountdown.textContent = diff > 0 ? formatCountdownMs(diff) : '00:00:00';
      this.el.lockinBadge.textContent =
        lock.deadlineMode === 'prior_night' ? 'PRIOR NIGHT 23:59' : `CUTOFF ${lock.deadlineTime || '10:00'}`;
      this.el.lockinBadge.style.color = diff > 0 && diff < 3600000 ? '#facc15' : '';
    }

    // Core Quest 25s Rep Cooldown live indicator
    const cooldownMs = getRepCooldownRemainingMs(state, nowMs);
    if (this.el.coreCooldownBadge) {
      if (cooldownMs > 0) {
        this.el.coreCooldownBadge.textContent = `COOLDOWN ${Math.ceil(cooldownMs / 1000)}s`;
        this.el.coreCooldownBadge.classList.remove('hidden');
      } else {
        this.el.coreCooldownBadge.classList.add('hidden');
      }
    }
    if (this.el.coreQuestList) {
      const repButtons = this.el.coreQuestList.querySelectorAll('.rep-btn');
      repButtons.forEach((btn) => {
        btn.disabled = cooldownMs > 0;
      });
    }
  }

  renderPenaltyOverlay(state) {
    const p = state.penaltyState;
    const show = Boolean(p?.active) && state.hudAlertState !== 'dead';
    this.el.penaltyOverlay.classList.toggle('hidden', !show);
    if (!show) return;

    const rankObj = getRankByKey(p.rankKey);
    this.el.penaltySubtitle.textContent = `${p.difficulty === 'hard' ? 'HARD ENDURANCE PENALTY (DAY 2 ESCALATION)' : 'STANDARD ENDURANCE PENALTY'} — Scaled for ${rankObj.label} (Lv. ${p.levelAtTrigger}). Complete all reps & finish the unskippable Plank timer.`;

    this.el.penaltyExerciseList.innerHTML = (p.exercises || [])
      .map(
        (ex) => `
        <label class="penalty-ex-row ${ex.completed ? 'done' : ''}">
          <span class="penalty-ex-left">
            <input type="checkbox" data-penalty-ex="${escapeHtml(ex.id)}" ${ex.completed ? 'checked' : ''} />
            <span>${escapeHtml(ex.name)}</span>
          </span>
          <span class="penalty-ex-target">${ex.target} ${escapeHtml(ex.unit)}</span>
        </label>
      `
      )
      .join('');

    this.updatePlankDisplay(p);
  }

  updatePlankDisplay(p) {
    if (!p || !p.active) return;
    const plankDone = p.plankSecondsRemaining <= 0;
    const plankBox = this.el.plankTimerDisplay.closest('.plank-box');
    if (plankBox) plankBox.classList.toggle('done', plankDone);
    this.el.plankTimerDisplay.textContent = formatSecondsMMSS(p.plankSecondsRemaining);

    if (plankDone) {
      this.el.btnPlankToggle.textContent = 'PLANK COMPLETE';
      this.el.btnPlankToggle.disabled = true;
    } else {
      this.el.btnPlankToggle.disabled = false;
      this.el.btnPlankToggle.textContent = p.plankRunning ? 'PAUSE PLANK' : 'START PLANK';
    }

    this.el.btnCompletePenalty.disabled = !canClearPenalty(p);
  }

  showIntegrityToast(message) {
    if (!this.el.integrityToast) return;
    this.el.integrityToast.textContent = message;
    this.el.integrityToast.classList.remove('hidden');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.el.integrityToast.classList.add('hidden');
    }, 6500);
  }

  renderLockdownStatus(daemonStatus, state) {
    const online = Boolean(daemonStatus?.online);
    const enabled = Boolean(state?.settings?.lockdownEnabled);
    const penaltyActive = Boolean(state?.penaltyState?.active);
    const dryRunActive = Boolean(daemonStatus?.dryRunActive);
    const dryRunRem = Number(daemonStatus?.dryRunRemainingSeconds) || 0;
    const effectiveActive = Boolean(daemonStatus?.effectiveActive) || (enabled && penaltyActive);
    const maintenanceActive = Boolean(state?.settings?.maintenanceMode);

    // Dry-run live countdown banner
    if (this.el.dryrunBanner && this.el.dryrunBannerText) {
      if (online && dryRunActive && dryRunRem > 0) {
        this.el.dryrunBannerText.textContent = `TOTAL LOCKDOWN DRY-RUN ACTIVE — Restoring proxy & apps in ${dryRunRem}s`;
        this.el.dryrunBanner.classList.remove('hidden');
      } else {
        this.el.dryrunBanner.classList.add('hidden');
      }
    }

    // HUD blocked notice strip ([PENALTY ZONE: BLOCKED <name>])
    const recentApps = Array.isArray(daemonStatus?.recentBlockedApps) ? daemonStatus.recentBlockedApps : [];
    const recentDomains = Array.isArray(daemonStatus?.recentBlockedDomains) ? daemonStatus.recentBlockedDomains : [];
    if (this.el.lockdownBlockedStrip) {
      if (online && effectiveActive && (recentApps.length > 0 || recentDomains.length > 0)) {
        const latest = recentApps[0]
          ? recentApps[0].name
          : recentDomains[0]?.domain;
        this.el.lockdownBlockedStrip.textContent = `[PENALTY ZONE: BLOCKED ${latest}]`;
        this.el.lockdownBlockedStrip.classList.remove('hidden');
      } else {
        this.el.lockdownBlockedStrip.classList.add('hidden');
      }
    }

    // Settings badges
    if (this.el.lockdownDaemonBadge) {
      this.el.lockdownDaemonBadge.textContent = online ? 'Connected' : 'Offline';
      this.el.lockdownDaemonBadge.className = `status-pill ${online ? 'online' : 'offline'}`;
    }

    if (this.el.lockdownStateBadge) {
      let label = 'Paused';
      let cls = '';
      if (effectiveActive || dryRunActive) {
        label = dryRunActive ? `ACTIVE (DRY-RUN ${dryRunRem}s)` : 'ACTIVE';
        cls = 'active';
      } else if (enabled && !maintenanceActive) {
        label = 'Armed';
        cls = 'armed';
      } else {
        label = 'Paused';
        cls = 'offline';
      }
      this.el.lockdownStateBadge.textContent = label;
      this.el.lockdownStateBadge.className = `status-pill ${cls}`;
    }

    if (this.el.dryRunHint) {
      this.el.dryRunHint.textContent = online
        ? dryRunActive
          ? `Dry-run active (${dryRunRem}s left). Try opening Gemini/Docs vs YouTube now!`
          : 'PC Daemon connected on 127.0.0.1:47821. Safe 10s test auto-restores proxy.'
        : 'Daemon offline. Launch lockdown-service\\Start_Lockdown_Daemon.bat first.';
    }

    // Recently Blocked Apps & Domains list in Settings
    if (this.el.lockdownRecentBlocked) {
      const combined = [
        ...recentApps.slice(0, 6).map((a) => ({ kind: 'APP', label: a.name, time: a.time })),
        ...recentDomains.slice(0, 8).map((d) => ({ kind: 'WEB', label: d.domain, time: d.time }))
      ];
      if (combined.length === 0) {
        this.el.lockdownRecentBlocked.textContent = 'No blocked activity logged yet.';
      } else {
        this.el.lockdownRecentBlocked.innerHTML = combined
          .map(
            (item) =>
              `<div class="lockdown-recent-item"><span><strong>[${escapeHtml(item.kind)}]</strong> ${escapeHtml(item.label)}</span><span>${escapeHtml(item.time || '')}</span></div>`
          )
          .join('');
      }
    }
  }

  setSyncStatus({ status, message }) {
    this.el.syncIndicator.classList.remove('synced', 'error');
    if (status === 'synced') {
      this.el.syncIndicator.textContent = 'CLOUD SYNCED';
      this.el.syncIndicator.classList.add('synced');
    } else if (status === 'connecting') {
      this.el.syncIndicator.textContent = 'SYNCING...';
    } else if (status === 'error') {
      this.el.syncIndicator.textContent = 'SYNC ERROR';
      this.el.syncIndicator.classList.add('error');
    } else {
      this.el.syncIndicator.textContent = 'OFFLINE LOCAL';
    }
    const settingsHint = document.getElementById('settings-sync-status');
    if (settingsHint) {
      settingsHint.textContent = `Status: ${message}`;
    }
  }
}
