/**
 * Workout view — week/day selector, session card, quick toggles, Set Logger modal,
 * Bonus Saturday presets, and live session edit/reorder/bulk delete with soft-delete tombstones.
 */
import { RPE_MATRIX, makeLogs, mkEx } from '../../data/defaultProgram.js';
import {
  ensureExerciseLibraryLoaded,
  getLoadedBaseLibrary,
  mergeLibraryLists,
  findLibraryEntryInList
} from '../../data/libraryMeta.js';
import {
  ctx,
  escapeHtml,
  clientName,
  getCurrentWeek,
  getCurrentSession,
  persistNavState,
  saveStateLocal,
  queueSessionDelta,
  queueAnchorDelta,
  queueE1RMDelta,
  showToast,
  markTabsDirty,
  triggerRenderAll
} from '../../state/appContext.js';
import { recomputeAllAnchorStats, inferYearForMonthDay } from '../../services/syncEngine.js';
import {
  syncExercisePrescriptionFromLogs,
  getAdjacentWeek,
  isSessionCompleted,
  findPrevWeekBestForExercise,
  propagateExerciseLogToNextWeek,
  propagateSessionStructureToNextWeek,
  reorderWeekSessionsFixedDates,
  moveSessionToWeekday,
  applySessionOrderToNextWeek
} from '../../services/programAdaptation.js';
import { hasUsableVideoUrl } from '../../services/videoEmbed.js';
import { openVideoDemoModal } from '../library/videoDemoModal.js';
import { icon } from '../../ui/icons.js';
import { openModal, closeModal } from '../../ui/modalManager.js';
import { attachTouchLongPressReorder, attachHorizontalChipReorder } from '../../ui/dragReorder.js';

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

let activeLoggerExerciseId = null;
let loggerLoadStep = 2.5;
let tempSetLogs = [];
let deleteArmedUntil = 0;

export let isSessionEditMode = false;
let isMoveDayBarOpen = false;
const selectedDeleteIds = new Set();
let bulkDeleteArmedUntil = 0;
let quickDeleteArmedId = null;
let quickDeleteArmedUntil = 0;

export function resetWorkoutEditState() {
  isSessionEditMode = false;
  isMoveDayBarOpen = false;
  selectedDeleteIds.clear();
  bulkDeleteArmedUntil = 0;
  quickDeleteArmedId = null;
  quickDeleteArmedUntil = 0;
}

function restoreWeekSessionsSnapshot(targetWeek, beforeSessions, toastMsg) {
  if (!targetWeek || !Array.isArray(beforeSessions)) return;
  const now = Date.now();
  targetWeek.sessions = structuredClone(beforeSessions).map((s) => ({ ...s, updatedAtMs: now }));
  if (ctx.appState.selectedDayIndex >= targetWeek.sessions.length) {
    ctx.appState.selectedDayIndex = Math.max(0, targetWeek.sessions.length - 1);
  }
  persistNavState(true);
  targetWeek.sessions.forEach((s) => queueSessionDelta(targetWeek, s));
  triggerRenderAll();
  if (toastMsg) showToast(toastMsg);
}

function restoreSingleNextWeekSession(nextWeek, beforeSession, toastMsg) {
  if (!nextWeek || !beforeSession) return;
  const idx = (nextWeek.sessions || []).findIndex((s) => s.id === beforeSession.id);
  if (idx < 0) return;
  const restored = { ...structuredClone(beforeSession), updatedAtMs: Date.now() };
  nextWeek.sessions[idx] = restored;
  queueSessionDelta(nextWeek, restored);
  triggerRenderAll();
  if (toastMsg) showToast(toastMsg);
}

export function syncStructureToNextWeekWithUndo(week, session, baseMsg) {
  const res = propagateSessionStructureToNextWeek(ctx.appState?.weeks, week, session);
  if (res.changed) {
    queueSessionDelta(res.nextWeek, res.targetSession);
    showToast(`${baseMsg} • Synced W${res.nextWeek.weekNumber || ''}`, {
      actionLabel: 'Undo',
      onAction: () => restoreSingleNextWeekSession(res.nextWeek, res.beforeSession, `Restored W${res.nextWeek.weekNumber || ''} session`)
    });
    return true;
  }
  showToast(baseMsg);
  return false;
}

function renderMoveDayBar(week) {
  const bar = document.getElementById('workoutMoveDayBar');
  const toggleBtn = document.getElementById('toggleMoveDayBtn');
  if (!bar) return;
  if (toggleBtn) {
    toggleBtn.setAttribute('aria-expanded', isMoveDayBarOpen ? 'true' : 'false');
    toggleBtn.classList.toggle('active', isMoveDayBarOpen);
  }
  if (!isMoveDayBarOpen || !week) {
    bar.classList.add('hidden');
    return;
  }

  const session = getCurrentSession();
  if (!session) {
    bar.classList.add('hidden');
    return;
  }
  const srcLocked = isSessionCompleted(session);
  const nextWeek = getAdjacentWeek(ctx.appState?.weeks, week.id, 1);

  const pillsHtml = WEEKDAY_LABELS.map((label, i) => {
    const dOrder = i + 1;
    const isCurrent = Number(session.dayOrder) === dOrder;
    const occupant = (week.sessions || []).find((s) => Number(s.dayOrder) === dOrder && s.id !== session.id);
    const occLocked = occupant ? isSessionCompleted(occupant) : false;
    const disabled = srcLocked || occLocked;
    const stateTag = isCurrent ? 'Current' : (occLocked ? 'Done' : (occupant ? 'Swap' : 'Open'));
    return `
      <button type="button" onclick="handleMoveSessionToWeekday(${dOrder})" class="move-day-pill ${isCurrent ? 'active' : ''} ${occupant && !occLocked ? 'is-swap' : ''} ${occLocked ? 'is-locked' : ''}" ${disabled && !isCurrent ? 'disabled' : ''} aria-pressed="${isCurrent ? 'true' : 'false'}">
        <span class="mono">${label}</span>
        <small>${stateTag}</small>
      </button>
    `;
  }).join('');

  bar.innerHTML = `
    <div class="move-day-head">
      <span class="move-day-title">${srcLocked ? 'Completed session locked on its date' : `Move "${escapeHtml(session.title)}" to weekday:`}</span>
      ${nextWeek ? `<button type="button" onclick="handleApplyOrderToNextWeek()" class="btn-outline move-order-next-btn">Order → W${nextWeek.weekNumber || ''}</button>` : ''}
    </div>
    <div class="move-day-grid" role="group" aria-label="Move session to weekday">${pillsHtml}</div>
    <p class="move-day-hint">Hold &amp; drag day chips above to reorder workouts while keeping scheduled dates fixed.</p>
  `;
  bar.classList.remove('hidden');
}

export function toggleWorkoutMoveDayBar() {
  isMoveDayBarOpen = !isMoveDayBarOpen;
  renderMoveDayBar(getCurrentWeek());
}

export function handleReorderSessionFromUI(fromIdx, toIdx, hitLockedOnly = false) {
  const week = getCurrentWeek();
  if (!week) return;
  if (hitLockedOnly) {
    showToast('Completed session is locked on its logged date');
    return;
  }
  const res = reorderWeekSessionsFixedDates(week, fromIdx, toIdx);
  if (!res.ok) {
    if (res.reason === 'locked_source') showToast('Completed session is locked on its logged date');
    else if (res.reason === 'locked_target') showToast('No unlocked slot available in that direction');
    return;
  }
  if (ctx.appState.selectedDayIndex === fromIdx) {
    ctx.appState.selectedDayIndex = res.newSelectedIdx;
  } else {
    const stillValid = Math.min(Math.max(0, ctx.appState.selectedDayIndex), week.sessions.length - 1);
    ctx.appState.selectedDayIndex = stillValid;
  }
  persistNavState(true);
  res.affectedSessions.forEach((s) => queueSessionDelta(week, s));
  triggerRenderAll();

  const nextWeek = getAdjacentWeek(ctx.appState?.weeks, week.id, 1);
  if (nextWeek) {
    showToast(`Reordered workouts (dates kept fixed)`, {
      actionLabel: `Apply → W${nextWeek.weekNumber || ''}`,
      onAction: () => handleApplyOrderToNextWeek()
    });
  } else {
    showToast('Reordered workouts (dates kept fixed)', {
      actionLabel: 'Undo',
      onAction: () => restoreWeekSessionsSnapshot(week, res.beforeSessions, 'Restored session order')
    });
  }
}

export function handleMoveSessionToWeekday(dayOrder, optSessionIdx) {
  const week = getCurrentWeek();
  if (!week) return;
  const sIdx = Number.isFinite(optSessionIdx) ? optSessionIdx : ctx.appState.selectedDayIndex;
  const res = moveSessionToWeekday(week, sIdx, dayOrder);
  if (!res.ok) {
    if (res.reason === 'locked_source') showToast('Completed session is locked on its logged date');
    else if (res.reason === 'locked_target') showToast('Target day is completed and locked');
    renderWeekAndDays();
    return;
  }
  ctx.appState.selectedDayIndex = res.newSelectedIdx;
  persistNavState(true);
  res.affectedSessions.forEach((s) => queueSessionDelta(week, s));
  triggerRenderAll();
  const verb = res.mode === 'swapped' ? `Swapped onto ${res.targetDayShort}` : `Moved to ${res.targetDayShort}`;
  showToast(verb, {
    actionLabel: 'Undo',
    onAction: () => restoreWeekSessionsSnapshot(week, res.beforeSessions, 'Restored schedule')
  });
}

export function handleApplyOrderToNextWeek() {
  const week = getCurrentWeek();
  if (!week) return;
  const res = applySessionOrderToNextWeek(ctx.appState?.weeks, week);
  if (!res.ok) {
    if (res.reason === 'no_next_week') showToast('No next week to update yet');
    else showToast('Need at least 2 unlocked sessions in next week');
    return;
  }
  res.affectedSessions.forEach((s) => queueSessionDelta(res.nextWeek, s));
  triggerRenderAll();
  showToast(`Applied order to Week ${res.nextWeek.weekNumber || ''}`, {
    actionLabel: 'Undo',
    onAction: () => restoreWeekSessionsSnapshot(res.nextWeek, res.beforeSessions, `Restored W${res.nextWeek.weekNumber || ''} order`)
  });
}

export function renderWeekAndDays() {
  const weekSel = document.getElementById('weekSelector');
  if (!weekSel) return;
  weekSel.innerHTML = ctx.appState.weeks.map((w) =>
    `<option value="${escapeHtml(w.id)}" ${w.id === ctx.appState.selectedWeekId ? 'selected' : ''}>${escapeHtml(w.label)}</option>`
  ).join('');

  const week = getCurrentWeek();
  if (!week) return;
  const hasSaturday = week.sessions.some((s) => s.dayOrder === 6 || /^(Thứ 7|Sat)/i.test(s.dayShort || ''));

  const dayRow = document.getElementById('daySelectorRow');
  const chipsHtml = week.sessions.map((s, idx) => {
    const isSelected = idx === ctx.appState.selectedDayIndex;
    const isAllDone = isSessionCompleted(s);
    return `
      <button type="button" data-day-chip-idx="${idx}" data-day-locked="${isAllDone ? '1' : '0'}" onclick="handleDayChange(${idx})" class="day-chip ${isSelected ? 'active' : ''}" aria-pressed="${isSelected ? 'true' : 'false'}" title="${isAllDone ? 'Completed (locked on date)' : 'Tap to view • Hold to reorder'}">
        <span>${escapeHtml(s.dayShort)}</span>
        ${isAllDone ? `<span class="day-chip-check" aria-hidden="true">${icon('check', 13)}</span>` : ''}
      </button>
    `;
  }).join('');

  const satChipHtml = hasSaturday
    ? ''
    : '<button id="addSaturdayChipBtn" type="button" onclick="openSaturdayModal()" class="day-chip bonus">+ Sat</button>';

  dayRow.innerHTML = chipsHtml + satChipHtml;
  attachHorizontalChipReorder(dayRow, { onReorder: handleReorderSessionFromUI });
  renderMoveDayBar(week);
}

export function handleWeekChange(weekId) {
  resetWorkoutEditState();
  ctx.appState.selectedWeekId = weekId;
  ctx.appState.selectedDayIndex = 0;
  persistNavState(true);
  saveStateLocal(false);
  triggerRenderAll();
}

export function handleDayChange(dayIdx) {
  const dayRow = document.getElementById('daySelectorRow');
  if (dayRow && Date.now() < Number(dayRow.dataset.suppressClickUntil || 0)) return;
  resetWorkoutEditState();
  ctx.appState.selectedDayIndex = dayIdx;
  persistNavState(true);
  saveStateLocal(false);
  triggerRenderAll();
}

export function renderActiveSession() {
  const session = getCurrentSession();
  if (!session) return;

  document.getElementById('sessionDateLabel').textContent = session.dateLabel || session.dayShort;
  document.getElementById('sessionTitleLabel').textContent = session.title;
  document.getElementById('sessionFocusLabel').textContent = session.focus;

  const totalEx = session.exercises.length;
  const completedEx = session.exercises.filter((ex) => ex.logs && ex.logs.length > 0 && ex.logs.every((l) => l.done)).length;
  const pct = totalEx > 0 ? Math.round((completedEx / totalEx) * 100) : 0;

  document.getElementById('sessionProgressBadge').textContent = `${completedEx}/${totalEx} done`;
  const barEl = document.getElementById('sessionProgressBar');
  if (barEl) {
    barEl.style.transform = `scaleX(${Math.max(0, Math.min(1, pct / 100))})`;
    barEl.setAttribute('data-pct', String(pct));
    barEl.classList.toggle('is-complete', totalEx > 0 && completedEx === totalEx);
  }

  const validIds = new Set(session.exercises.map((ex) => ex.id));
  Array.from(selectedDeleteIds).forEach((id) => {
    if (!validIds.has(id)) selectedDeleteIds.delete(id);
  });
  if (totalEx === 0 && isSessionEditMode) {
    isSessionEditMode = false;
    selectedDeleteIds.clear();
  }

  const editBtn = document.getElementById('toggleEditModeBtn');
  if (editBtn) {
    editBtn.classList.toggle('edit-active', isSessionEditMode);
    editBtn.setAttribute('aria-pressed', isSessionEditMode ? 'true' : 'false');
    editBtn.innerHTML = isSessionEditMode
      ? `${icon('check', 15)}<span>Done</span>`
      : `${icon('edit', 15)}<span>Edit / Remove</span>`;
  }

  const bulkBar = document.getElementById('bulkEditBar');
  if (bulkBar) {
    bulkBar.classList.toggle('hidden', !isSessionEditMode);
    if (isSessionEditMode) {
      const selCount = selectedDeleteIds.size;
      const countEl = document.getElementById('bulkSelectedCount');
      if (countEl) countEl.textContent = `Selected ${selCount}/${totalEx}`;
      const delBtn = document.getElementById('bulkDeleteConfirmBtn');
      if (delBtn) {
        const isArmed = Date.now() < bulkDeleteArmedUntil && selCount > 0;
        delBtn.disabled = selCount === 0;
        delBtn.classList.toggle('armed', isArmed);
        delBtn.innerHTML = isArmed
          ? `${icon('check', 13)}<span>Confirm delete (${selCount})</span>`
          : `${icon('trash', 13)}<span>Delete (${selCount})</span>`;
      }
    }
  }

  const container = document.getElementById('exerciseListContainer');
  const activeName = clientName();
  const activeNameUpper = activeName.toUpperCase();
  if (session.exercises.length === 0) {
    container.innerHTML = `
      <div class="card empty-state-card">
        <div class="empty-state-icon" aria-hidden="true">${icon('dumbbell', 22)}</div>
        <p class="empty-state-title">No exercises in this session yet</p>
        <p class="empty-state-sub">Start fast by picking from the Movement Science library or adding a custom exercise.</p>
        <button type="button" onclick="openAddExerciseModal(false, 'LIBRARY')" class="btn btn-primary">
          ${icon('book', 16)}
          <span>Browse Library</span>
        </button>
      </div>
    `;
  } else {
    const nowMs = Date.now();
    const curWeek = getCurrentWeek();
    const allLib = mergeLibraryLists(ctx.customLibrary, ctx.remoteLibraryCache, getLoadedBaseLibrary());
    container.innerHTML = session.exercises.map((ex, idx) => {
      const logs = ex.logs || [];
      const doneSets = logs.filter((l) => l.done).length;
      const totalSets = logs.length || ex.sets;
      const isComplete = totalSets > 0 && doneSets === totalSets;
      const loadText = ex.unit === 'BW' ? 'BW' : `${ex.load} kg`;
      const isMobEx = !!ex.isMobility || /^MOB-/i.test(ex.libCode || '') || String(ex.target || '').toUpperCase() === 'MOBILITY';
      const isSelectedDel = isSessionEditMode && selectedDeleteIds.has(ex.id);
      const isQuickArmed = quickDeleteArmedId === ex.id && nowMs < quickDeleteArmedUntil;
      const prevBest = (!isSessionEditMode && curWeek)
        ? findPrevWeekBestForExercise(ctx.appState?.weeks, curWeek.id, session, ex)
        : null;
      const libEntry = findLibraryEntryInList(ex, allLib);
      const hasVideo = !!(String(ex.videoUrl || '').trim() || hasUsableVideoUrl(libEntry));
      const safeLibCode = escapeHtml(ex.libCode || libEntry?.code || '');
      const safeExNameAttr = escapeHtml(ex.name || '').replace(/'/g, '&#39;');

      const quickSetPillsHtml = isSessionEditMode ? '' : logs.map((l, sIdx) => {
        const isLast = sIdx === logs.length - 1;
        const repStr = `${l.reps}${ex.plusSet && isLast ? '+' : ''}`;
        const weightStr = ex.unit === 'BW' ? 'BW' : `${l.load}`;
        return `
          <button type="button" data-set-idx="${sIdx}" onclick="event.stopPropagation(); quickToggleSet('${ex.id}', ${sIdx})" class="quick-set-pill ${l.done ? 'done' : ''}" aria-pressed="${l.done ? 'true' : 'false'}" title="Tap to quick toggle Set ${l.set}">
            <span aria-hidden="true">${l.done ? '✓' : '○'}</span>
            <span>S${l.set}: ${weightStr}×${repStr}</span>
          </button>
        `;
      }).join('');

      const editControlsHtml = isSessionEditMode ? `
        <div class="mobile-quick-edit" onclick="event.stopPropagation()">
          <div class="mqe-item">
            <span class="mqe-label">Sets</span>
            <div class="mqe-stepper">
              <button type="button" onclick="quickEditExerciseField('${ex.id}', 'sets', ${Math.max(1, ex.sets - 1)})" class="mqe-btn" aria-label="Decrease sets">−</button>
              <span class="mono mqe-val">${ex.sets}</span>
              <button type="button" onclick="quickEditExerciseField('${ex.id}', 'sets', ${Math.min(12, ex.sets + 1)})" class="mqe-btn" aria-label="Increase sets">+</button>
            </div>
          </div>
          <div class="mqe-item">
            <span class="mqe-label">Reps</span>
            <div class="mqe-stepper">
              <button type="button" onclick="quickEditExerciseField('${ex.id}', 'reps', ${Math.max(1, ex.reps - 1)})" class="mqe-btn" aria-label="Decrease reps">−</button>
              <span class="mono mqe-val">${ex.reps}</span>
              <button type="button" onclick="quickEditExerciseField('${ex.id}', 'reps', ${Math.min(50, ex.reps + 1)})" class="mqe-btn" aria-label="Increase reps">+</button>
            </div>
          </div>
          <div class="mqe-item mqe-load-item">
            <span class="mqe-label">Load</span>
            <div class="mqe-load-row">
              <input type="text" inputmode="decimal" value="${ex.unit === 'BW' ? '0' : ex.load}" ${ex.unit === 'BW' ? 'disabled' : ''} onchange="quickEditExerciseField('${ex.id}', 'load', this.value)" class="mqe-load-input mono" aria-label="Quick edit load">
              <button type="button" onclick="quickEditExerciseField('${ex.id}', 'unit', '${ex.unit === 'BW' ? 'kg' : 'BW'}')" class="mqe-unit-btn mono">${ex.unit === 'BW' ? 'BW' : 'kg'}</button>
            </div>
          </div>
        </div>
        <div class="ex-edit-controls" onclick="event.stopPropagation()">
          <label class="ex-select-lbl">
            <input type="checkbox" ${isSelectedDel ? 'checked' : ''} onchange="toggleExerciseDeleteSelect('${ex.id}')" class="check-input">
            <span>Select</span>
          </label>
          <div class="ex-edit-btns">
            <button type="button" onclick="moveExerciseInSession('${ex.id}', -1)" class="mini-ctrl-btn" ${idx === 0 ? 'disabled' : ''} aria-label="Move up">${icon('arrowUp', 14)}</button>
            <button type="button" onclick="moveExerciseInSession('${ex.id}', 1)" class="mini-ctrl-btn" ${idx === totalEx - 1 ? 'disabled' : ''} aria-label="Move down">${icon('arrowDown', 14)}</button>
            <button type="button" onclick="openAddExerciseModal(false, 'LIBRARY', '${ex.id}')" class="mini-ctrl-btn">${icon('swap', 13)}<span>Swap</span></button>
            <button type="button" onclick="quickDeleteExercise('${ex.id}')" class="mini-ctrl-btn danger ${isQuickArmed ? 'armed' : ''}">${isQuickArmed ? 'Confirm?' : `${icon('trash', 13)}<span>Delete</span>`}</button>
          </div>
        </div>
      ` : '';

      const cardClick = isSessionEditMode ? `toggleExerciseDeleteSelect('${ex.id}')` : `openSetLoggerModal('${ex.id}')`;
      const cardKeydown = `if(event.key==='Enter'||event.key===' '){event.preventDefault();${cardClick}}`;

      return `
        <article data-ex-id="${ex.id}" onclick="${cardClick}" onkeydown="${cardKeydown}" role="button" tabindex="0" class="ex-card ${isComplete ? 'completed' : ''} ${isSessionEditMode ? 'edit-mode' : ''} ${isSelectedDel ? 'selected-del' : ''}">
          <div class="ex-top">
            <span class="drag-handle" aria-hidden="true" title="Hold or drag to reorder">${icon('grip', 16)}</span>
            <div class="min-w-0 ex-top-main">
              <div class="tag-row">
                <span class="ex-idx">#${idx + 1}</span>
                <span class="tag">${escapeHtml(ex.target)}</span>
                ${isMobEx ? '<span class="tag tag-mob">MOBILITY</span>' : ''}
                ${ex.libCode ? `<span class="tag tag-code">${escapeHtml(ex.libCode)}</span>` : ''}
                ${ex.plusSet ? '<span class="tag tag-dark">PLUS (+)</span>' : ''}
                ${ex.addedByMi ? `<span class="tag tag-mi">ADDED BY ${escapeHtml(activeNameUpper)}</span>` : ''}
              </div>
              <h3 class="ex-name">${escapeHtml(ex.name)}</h3>
            </div>
            <div class="ex-meta-right">
              <div class="ex-scheme">${ex.sets}×${ex.reps}${ex.plusSet ? '+' : ''} <span class="ex-scheme-load">@ ${loadText}</span></div>
              <div class="ex-done-pill ${isComplete ? 'is-done' : ''}">${doneSets}/${totalSets} sets</div>
            </div>
          </div>
          ${prevBest ? `<div class="ex-prev-best mono">Last wk: <strong>${escapeHtml(prevBest.text)}</strong></div>` : ''}
          ${quickSetPillsHtml ? `<div class="quick-sets-row">${quickSetPillsHtml}</div>` : ''}
          ${ex.note && !isSessionEditMode ? `<div class="ex-note-box"><strong class="note-strong">Note:</strong> ${escapeHtml(ex.note)}</div>` : ''}
          ${ex.traineeNote && !isSessionEditMode ? `<div class="ex-trainee-box">${icon('note', 13)}<span>${escapeHtml(activeName)}: ${escapeHtml(ex.traineeNote)}</span></div>` : ''}
          ${isSessionEditMode ? editControlsHtml : `
            <div class="ex-footer-row">
              <div class="ex-footer-left">
                <button type="button" onclick="event.stopPropagation(); openVideoDemoModal({ libCode: '${safeLibCode}', exId: '${ex.id}', name: '${safeExNameAttr}' })" class="ex-demo-btn ${hasVideo ? 'has-video' : ''}" aria-label="${hasVideo ? 'Watch demo video for ' : 'Find or attach video for '}${escapeHtml(ex.name)}">
                  ${icon('play', 11)}<span>${hasVideo ? 'Demo' : 'Video'}</span>
                </button>
                <span class="ex-footer-hint">${ex.libCode ? `${icon('book', 13)}<span>Cues</span>` : 'Hold to drag'}</span>
              </div>
              <span class="edit-link-hint"><span>Log sets / RPE</span>${icon('chevronRight', 13)}</span>
            </div>
          `}
        </article>
      `;
    }).join('');
  }

  attachTouchLongPressReorder(container, {
    itemSelector: '.ex-card',
    handleSelector: '.drag-handle',
    scrollContainer: document.getElementById('appScroll'),
    holdMs: 250,
    onReorder: reorderExerciseInSession
  });

  document.getElementById('cardioTextLabel').textContent = session.cardio || '10 min post-workout stretching';
  const cardioBtn = document.getElementById('cardioToggleBtn');
  if (cardioBtn) {
    const isDone = !!session.cardioDone;
    cardioBtn.classList.toggle('is-done', isDone);
    cardioBtn.setAttribute('aria-pressed', isDone ? 'true' : 'false');
    cardioBtn.innerHTML = isDone ? `${icon('check', 14)}<span>Done</span>` : 'Complete';
  }
}

export function detectMainLiftKey(name) {
  const upper = String(name || '').toUpperCase();
  if (upper.indexOf('DEADLIFT') !== -1 && !/(RDL|ROMANIAN|STIFF|TRAP BAR|\bDB\b|DUMBBELL|\bKB\b|KETTLEBELL|SINGLE-LEG|B-STANCE|SUITCASE)/.test(upper)) return 'DEADLIFT';
  if (upper.indexOf('HIP THRUST') !== -1) return 'HIP THRUST';
  if (upper.indexOf('SQUAT') !== -1 && !/(SPLIT|GOBLET|SPANISH|SISSY|FROG|COSSACK|JUMP|HACK)/.test(upper)) return 'SQUAT';
  if (upper.indexOf('BENCH PRESS') !== -1 && !/(\bDB\b|DUMBBELL|CLOSE-GRIP)/.test(upper)) return 'BENCH PRESS';
  return null;
}

export function softDeleteE1RMEntry(entryId) {
  if (!Array.isArray(ctx.appState.e1rmHistory)) return;
  const idx = ctx.appState.e1rmHistory.findIndex((h) => h.entryId === entryId);
  if (idx < 0) return;
  const prev = ctx.appState.e1rmHistory[idx];
  const updated = { ...prev, deleted: true, updatedAtMs: Date.now() };
  ctx.appState.e1rmHistory[idx] = updated;
  recomputeAllAnchorStats(ctx.appState);
  queueE1RMDelta(updated);
  if (prev.lift) queueAnchorDelta(prev.lift);
}

export function updateEstimated1RMFromExercise(ex) {
  const key = detectMainLiftKey(ex.name);
  if (!key || !ctx.appState.anchors[key]) return;
  if (!Array.isArray(ctx.appState.e1rmHistory)) ctx.appState.e1rmHistory = [];

  const week = getCurrentWeek();
  const session = getCurrentSession();
  const entryId = `${week ? week.id : 'W'}__${ex.id}`;
  const doneLogs = (ex.logs || []).filter((l) => l.done && l.load > 0 && l.reps >= 1 && l.reps <= 12 && l.rpe >= 5);

  if (doneLogs.length === 0) {
    softDeleteE1RMEntry(entryId);
    return;
  }

  let bestSet = null;
  let bestE1rm = 0;
  doneLogs.forEach((l) => {
    const rpeRounded = Math.round(Number(l.rpe) * 2) / 2;
    const row = RPE_MATRIX[String(rpeRounded)] || RPE_MATRIX['8'];
    const pct = row[l.reps - 1] || 0.8;
    const est1rm = Math.round((l.load / pct) * 10) / 10;
    if (est1rm > bestE1rm) {
      bestE1rm = est1rm;
      bestSet = l;
    }
  });

  if (bestSet && bestE1rm > 0) {
    let dateText = new Date().toLocaleDateString('en-GB');
    let sortKey = parseInt(new Date().toISOString().slice(0, 10).replace(/-/g, ''), 10);
    const dm = String(session?.dayShort || '').match(/(\d{1,2})\/(\d{1,2})/);
    if (dm) {
      const dd = dm[1].padStart(2, '0');
      const mm = dm[2].padStart(2, '0');
      const yr = inferYearForMonthDay(parseInt(mm, 10), parseInt(dd, 10), {
        weekLabel: week?.label || '',
        isoDate: session?.isoDate || ''
      });
      dateText = `${dd}/${mm}/${yr}`;
      sortKey = parseInt(`${yr}${mm}${dd}`, 10);
    }

    const record = {
      entryId,
      date: dateText,
      sortKey,
      lift: key,
      load: bestSet.load,
      reps: bestSet.reps,
      rpe: bestSet.rpe,
      e1rm: bestE1rm,
      source: 'app',
      deleted: false,
      updatedAtMs: Date.now()
    };
    const existingIdx = ctx.appState.e1rmHistory.findIndex((h) => h.entryId === entryId);
    if (existingIdx >= 0) ctx.appState.e1rmHistory[existingIdx] = record;
    else ctx.appState.e1rmHistory.push(record);

    recomputeAllAnchorStats(ctx.appState);
    queueE1RMDelta(record);
    queueAnchorDelta(key);
  }
}

export function quickToggleSet(exId, setIdx) {
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session) return;
  const ex = session.exercises.find((item) => item.id === exId);
  if (!ex || !ex.logs || !ex.logs[setIdx]) return;

  const wasSessionDone = isSessionCompleted(session);
  ex.logs[setIdx].done = !ex.logs[setIdx].done;
  ex.logs[setIdx].updatedAtMs = Date.now();
  ex.updatedAtMs = Date.now();
  syncExercisePrescriptionFromLogs(ex);
  updateEstimated1RMFromExercise(ex);
  queueSessionDelta(week, session);

  const prop = propagateExerciseLogToNextWeek(ctx.appState?.weeks, week, session, ex);
  if (prop.changed) {
    queueSessionDelta(prop.nextWeek, prop.targetSession);
    showToast(`Logged • ${prop.summary}`, {
      actionLabel: 'Undo',
      onAction: () => restoreSingleNextWeekSession(prop.nextWeek, prop.beforeSession, `Restored W${prop.nextWeek.weekNumber || ''} session`)
    });
  }

  // Surgical in-place DOM patch for near-zero tap latency
  const card = document.querySelector(`.ex-card[data-ex-id="${exId}"]`);
  if (card) {
    const logs = ex.logs || [];
    const doneSets = logs.filter((l) => l.done).length;
    const totalSets = logs.length || ex.sets;
    const isComplete = totalSets > 0 && doneSets === totalSets;
    const loadText = ex.unit === 'BW' ? 'BW' : `${ex.load} kg`;

    card.classList.toggle('completed', isComplete);
    const pill = card.querySelector(`.quick-set-pill[data-set-idx="${setIdx}"]`);
    if (pill) {
      const l = logs[setIdx];
      const isLast = setIdx === logs.length - 1;
      const repStr = `${l.reps}${ex.plusSet && isLast ? '+' : ''}`;
      const weightStr = ex.unit === 'BW' ? 'BW' : `${l.load}`;
      pill.classList.toggle('done', !!l.done);
      pill.setAttribute('aria-pressed', l.done ? 'true' : 'false');
      pill.innerHTML = `<span aria-hidden="true">${l.done ? '✓' : '○'}</span><span>S${l.set}: ${weightStr}×${repStr}</span>`;
    }
    const schemeEl = card.querySelector('.ex-scheme');
    if (schemeEl) schemeEl.innerHTML = `${ex.sets}×${ex.reps}${ex.plusSet ? '+' : ''} <span class="ex-scheme-load">@ ${loadText}</span>`;
    const donePill = card.querySelector('.ex-done-pill');
    if (donePill) {
      donePill.classList.toggle('is-done', isComplete);
      donePill.textContent = `${doneSets}/${totalSets} sets`;
    }

    const totalEx = session.exercises.length;
    const completedEx = session.exercises.filter((item) => item.logs && item.logs.length > 0 && item.logs.every((l) => l.done)).length;
    const pct = totalEx > 0 ? Math.round((completedEx / totalEx) * 100) : 0;
    const progBadge = document.getElementById('sessionProgressBadge');
    if (progBadge) progBadge.textContent = `${completedEx}/${totalEx} done`;
    const barEl = document.getElementById('sessionProgressBar');
    if (barEl) {
      barEl.style.transform = `scaleX(${Math.max(0, Math.min(1, pct / 100))})`;
      barEl.setAttribute('data-pct', String(pct));
      barEl.classList.toggle('is-complete', totalEx > 0 && completedEx === totalEx);
    }

    const isSessionDone = isSessionCompleted(session);
    if (wasSessionDone !== isSessionDone) {
      renderWeekAndDays();
    }
    markTabsDirty(['PLANNER', 'STRENGTH']);
    if (typeof ctx.onRenderSyncStatus === 'function') ctx.onRenderSyncStatus();
  } else {
    triggerRenderAll();
  }

  if (ex.logs[setIdx].done && navigator.vibrate) navigator.vibrate(25);
}

export function toggleCardioDone() {
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session) return;
  session.cardioDone = !session.cardioDone;
  queueSessionDelta(week, session);
  renderActiveSession();
}

function computeSaturdayDateShort(week) {
  const dayNames = {};
  (week.sessions || []).forEach((s) => {
    const m = String(s.dayShort || '').match(/(\d{1,2})\/(\d{1,2})/);
    if (m) dayNames[s.dayOrder] = { d: parseInt(m[1], 10), mo: parseInt(m[2], 10), isoDate: s.isoDate || '' };
  });
  let base = null; let offset = 0;
  if (dayNames[5]) { base = dayNames[5]; offset = 1; }
  else if (dayNames[4]) { base = dayNames[4]; offset = 2; }
  else if (dayNames[3]) { base = dayNames[3]; offset = 3; }
  else if (dayNames[2]) { base = dayNames[2]; offset = 4; }
  else if (dayNames[1]) { base = dayNames[1]; offset = 5; }
  if (!base) return 'Sat';
  const yr = inferYearForMonthDay(base.mo, base.d, { weekLabel: week?.label || '', isoDate: base.isoDate || '' });
  const dt = new Date(yr, base.mo - 1, base.d + offset);
  return `Sat (${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')})`;
}

export function openSaturdayModal() {
  const week = getCurrentWeek();
  if (!week) return;
  const satShort = computeSaturdayDateShort(week);
  document.getElementById('saturdayModalSubtitle').textContent = `Add session for ${clientName()} • ${satShort} • ${week.blockName || 'Block 1'} Week ${week.weekNumber || 1}`;
  openModal('saturdayModal');
}

export function closeSaturdayModal() {
  closeModal('saturdayModal');
}

export function createSaturdaySession(presetKey) {
  const week = getCurrentWeek();
  if (!week) return;
  if (week.sessions.some((s) => s.dayOrder === 6 || /^(Thứ 7|Sat)/i.test(s.dayShort || ''))) {
    closeSaturdayModal();
    return;
  }

  const dayShort = computeSaturdayDateShort(week);
  const datePart = (dayShort.match(/\(([^)]+)\)/) || [])[1] || '';
  const dateLabel = `${datePart ? `Sat, ${datePart}` : 'Saturday'} • ${week.blockName || 'Block 1'} • Week ${week.weekNumber || 1}`;
  const uid = Date.now();

  let title = 'BONUS SATURDAY';
  let focus = 'Light bonus session • 2–3 RIR';
  let cardio = '15 min easy walk';
  let exercises = [];

  if (presetKey === 'GLUTE_PUMP') {
    title = 'GLUTE PUMP (SAT)';
    focus = 'Glute & Upper Glute isolation • Light 2–3 RIR';
    cardio = 'Hip stretching & 15 min easy walk';
    exercises = [
      mkEx(`EX_SAT_${uid}_1`, 'CABLE GLUTE KICKBACK', 'UPPER GLUTE', 3, 12, true, 24, 'kg', 60, 'Slow tempo, feel upper glutes', 7.5),
      mkEx(`EX_SAT_${uid}_2`, 'HIP ABDUCTION', 'UPPER GLUTE', 3, 15, true, 36, 'kg', 60, 'Hold peak squeeze 1 sec per rep', 7.5),
      mkEx(`EX_SAT_${uid}_3`, 'HIP THRUST', 'GLUTE', 3, 15, true, 100, 'kg', 90, 'Kas Glute Bridge / Light pump', 7.5)
    ];
  } else if (presetKey === 'BACK_POSTURE') {
    title = 'BACK & POSTURE (SAT)';
    focus = 'Mid-Back, Lats & Rear Delts • 2–3 RIR';
    cardio = '15 min incline walk post-workout';
    exercises = [
      mkEx(`EX_SAT_${uid}_1`, 'SEATED CABLE ROW', 'MID BACK & TRAPS', 3, 12, true, 24, 'kg', 90, 'Squeeze shoulder blades hard', 7.5),
      mkEx(`EX_SAT_${uid}_2`, 'CABLE PULLOVER', 'LAT', 3, 12, true, 20, 'kg', 60, 'Deep stretch through lats', 7.5),
      mkEx(`EX_SAT_${uid}_3`, 'REAR DELT FLYES', 'REAR DELT', 3, 15, true, 10, 'kg', 60, '', 7.5)
    ];
  } else if (presetKey === 'CARDIO_CORE') {
    title = 'CARDIO & CORE (SAT)';
    focus = 'Active Recovery • Zone 2 Cardio & Core';
    cardio = 'Zone 2 Incline Walk (25–30 min • HR 120–130 bpm)';
    exercises = [
      mkEx(`EX_SAT_${uid}_1`, 'BENCH LEG RAISES', 'ABS & HIP FLEXOR', 3, 15, false, 0, 'BW', 60, 'Control lowering tempo', 7.5),
      mkEx(`EX_SAT_${uid}_2`, 'DRAGON FLAG', 'ABS & HIP FLEXOR', 3, 6, false, 0, 'BW', 60, 'Brace lower abs tightly', 8.0)
    ];
  } else {
    title = 'CUSTOM SESSION (SAT)';
    focus = `${clientName()} chooses bonus exercises freely`;
    cardio = '10 min post-workout stretching';
  }

  const newSession = {
    id: `S_SAT_${uid}`,
    dayOrder: 6,
    dayShort,
    dateLabel,
    title,
    focus,
    cardio,
    cardioDone: false,
    isCustomSaturday: true,
    updatedAtMs: uid,
    exercises
  };
  week.sessions.push(newSession);
  week.sessions.sort((a, b) => (a.dayOrder || 99) - (b.dayOrder || 99));

  const satIdx = week.sessions.findIndex((s) => s.id === newSession.id);
  ctx.appState.selectedDayIndex = satIdx >= 0 ? satIdx : 0;

  closeSaturdayModal();
  persistNavState(true);
  queueSessionDelta(week, newSession);
  triggerRenderAll();
  showToast(`Added ${dayShort}: ${title}`);
}

export function removeCustomSaturdaySession(sessionIdx) {
  const week = getCurrentWeek();
  if (!week || !week.sessions[sessionIdx]) return;
  const removed = week.sessions.splice(sessionIdx, 1)[0];
  if (ctx.appState.selectedDayIndex >= week.sessions.length) {
    ctx.appState.selectedDayIndex = Math.max(0, week.sessions.length - 1);
  }
  const now = Date.now();
  removed.deletedAtMs = now;
  removed.updatedAtMs = now;
  persistNavState(true);
  saveStateLocal(true);
  if (ctx.syncEngine) {
    ctx.syncEngine.queueDelta('session', `${week.id}::${removed.id}`, ctx.activeClientId, {
      week: { id: week.id, weekNumber: week.weekNumber, label: week.label, blockName: week.blockName },
      session: removed,
      updatedAtMs: now
    });
  }
  triggerRenderAll();
  showToast(`Removed ${removed.dayShort} session`);
}

function renderCueDetails(ex) {
  const allItems = mergeLibraryLists(ctx.customLibrary, ctx.remoteLibraryCache, getLoadedBaseLibrary());
  const libEntry = findLibraryEntryInList(ex, allItems);
  const demoBtn = document.getElementById('loggerDemoVideoBtn');
  if (demoBtn) {
    const hasVid = !!(String(ex.videoUrl || '').trim() || hasUsableVideoUrl(libEntry));
    demoBtn.classList.toggle('has-video', hasVid);
    demoBtn.innerHTML = `${icon('play', 13)}<span>${hasVid ? 'Watch Demo Video' : 'Find / Attach Demo Video'}</span>`;
  }

  const cueDetails = document.getElementById('loggerCueDetails');
  if (!cueDetails) return;
  if (libEntry && (libEntry.cue || libEntry.bio || libEntry.customCue)) {
    cueDetails.open = false;
    cueDetails.removeAttribute?.('open');
    document.getElementById('loggerCueCode').textContent = `${libEntry.code} • ${libEntry.group || ''}`;
    document.getElementById('loggerCueBody').innerHTML = `
      ${libEntry.profile ? `<div style="margin-bottom:4px;"><strong>Resistance Profile:</strong> ${escapeHtml(libEntry.profile)}</div>` : ''}
      ${libEntry.customCue ? `<div class="video-custom-cue" style="margin-bottom:4px;"><strong>Coach Cue:</strong> ${escapeHtml(libEntry.customCue)}</div>` : ''}
      ${libEntry.bio ? `<div style="margin-bottom:4px;"><strong>Biomechanics:</strong> ${escapeHtml(libEntry.bio)}</div>` : ''}
      ${libEntry.cue ? `<div>${escapeHtml(libEntry.cue)}</div>` : ''}
    `;
    cueDetails.classList.remove('hidden');
  } else {
    cueDetails.classList.add('hidden');
  }
}

export function openLoggerVideoDemo() {
  const session = getCurrentSession();
  const ex = session?.exercises?.find((item) => item.id === activeLoggerExerciseId);
  if (!ex) return;
  openVideoDemoModal({
    libCode: ex.libCode || '',
    exId: ex.id,
    name: ex.name,
    videoUrl: ex.videoUrl || ''
  });
}

function updateLoggerLiveE1rm(exName) {
  const badge = document.getElementById('loggerLiveE1rm');
  if (!badge) return;
  const liftKey = detectMainLiftKey(exName || tempSetLogs._exName);
  if (!liftKey) {
    badge.classList.add('hidden');
    return;
  }
  let best = 0;
  tempSetLogs.forEach((l) => {
    const load = Number(l.load) || 0;
    const reps = Math.round(Number(l.reps) || 0);
    const rpe = Math.round((Number(l.rpe) || 8) * 2) / 2;
    if (load > 0 && reps >= 1 && reps <= 12 && rpe >= 5) {
      const row = RPE_MATRIX[String(rpe)] || RPE_MATRIX['8'];
      const pct = row[reps - 1] || 0.8;
      const est = Math.round((load / pct) * 10) / 10;
      if (est > best) best = est;
    }
  });
  if (best > 0) {
    badge.textContent = `Est. 1RM: ${best} kg`;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

export function openSetLoggerModal(exId) {
  const listEl = document.getElementById('exerciseListContainer');
  if (listEl && Date.now() < Number(listEl.dataset.suppressClickUntil || 0)) return;
  const session = getCurrentSession();
  if (!session) return;
  const ex = session.exercises.find((item) => item.id === exId);
  if (!ex) return;

  activeLoggerExerciseId = exId;
  deleteArmedUntil = 0;
  const delBtn = document.getElementById('deleteExerciseBtn');
  delBtn.textContent = 'Delete';
  delBtn.classList.remove('armed');

  tempSetLogs = structuredClone(ex.logs || makeLogs(ex.sets, ex.load, ex.reps, 8.0));
  tempSetLogs._plusSet = !!ex.plusSet;
  tempSetLogs._exName = ex.name;

  document.getElementById('loggerTargetBadge').textContent = ex.target;
  document.getElementById('loggerPlusBadge').classList.toggle('hidden', !ex.plusSet);
  document.getElementById('loggerExerciseName').textContent = ex.name;
  const loadText = ex.unit === 'BW' ? 'BW' : `${ex.load} kg`;
  document.getElementById('loggerPrescribedMeta').textContent = `Target: ${ex.sets}×${ex.reps}${ex.plusSet ? '+' : ''} @ ${loadText}`;
  const prevEl = document.getElementById('loggerPrevWeekMeta');
  if (prevEl) {
    const week = getCurrentWeek();
    const prevBest = week ? findPrevWeekBestForExercise(ctx.appState?.weeks, week.id, session, ex) : null;
    if (prevBest) {
      prevEl.textContent = `Last wk best: ${prevBest.text}`;
      prevEl.classList.remove('hidden');
    } else {
      prevEl.classList.add('hidden');
    }
  }
  document.getElementById('loggerTraineeNote').value = ex.traineeNote || '';
  const noteLabelEl = document.getElementById('loggerTraineeNoteLabel');
  if (noteLabelEl) noteLabelEl.textContent = `${clientName()}'s session notes`;

  const noteBox = document.getElementById('loggerCoachNoteBox');
  if (ex.note) {
    noteBox.classList.remove('hidden');
    document.getElementById('loggerCoachNoteText').textContent = ex.note;
  } else {
    noteBox.classList.add('hidden');
  }

  renderCueDetails(ex);
  ensureExerciseLibraryLoaded().then(() => {
    if (activeLoggerExerciseId === ex.id) renderCueDetails(ex);
  }).catch(() => {});

  renderLoggerSetRows();
  openModal('setLoggerModal');
}

export function closeSetLoggerModal() {
  closeModal('setLoggerModal');
  activeLoggerExerciseId = null;
  deleteArmedUntil = 0;
}

export function setLoggerLoadStep(step) {
  loggerLoadStep = step;
  const map = [['stepOpt2_5', 2.5], ['stepOpt1_0', 1], ['stepOpt0_5', 0.5]];
  map.forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('active', step === val);
    el.setAttribute('aria-pressed', step === val ? 'true' : 'false');
  });
}

export function renderLoggerSetRows() {
  const container = document.getElementById('loggerSetRows');
  const showPlusOnLast = !!tempSetLogs._plusSet;
  const removeBtn = document.getElementById('removeSetBtn');
  if (removeBtn) removeBtn.disabled = tempSetLogs.length <= 1;

  container.innerHTML = tempSetLogs.map((log, idx) => {
    const isLast = idx === tempSetLogs.length - 1;
    return `
      <div class="set-row-box ${log.done ? 'done' : ''}">
        <div class="card-header-row">
          <span class="mono set-row-title">
            Set ${log.set} ${isLast && showPlusOnLast ? '(Final Set +)' : ''}
          </span>
          <button type="button" onclick="toggleTempSetDone(${idx})" class="set-done-btn ${log.done ? 'is-done' : ''}" aria-pressed="${log.done ? 'true' : 'false'}">
            ${log.done ? `${icon('check', 13)}<span>Done</span>` : 'Mark Done'}
          </button>
        </div>
        <div class="set-inputs-grid">
          <div class="stepper-card">
            <span class="stepper-label">Load (kg)</span>
            <div class="stepper-row">
              <button type="button" onclick="adjustTempSetValue(${idx}, 'load', ${-loggerLoadStep})" class="step-btn" aria-label="Decrease Set ${log.set} load">−</button>
              <input type="text" inputmode="decimal" value="${log.load}" onchange="setTempSetDirect(${idx}, 'load', this.value)" class="step-num-input" aria-label="Set ${log.set} load">
              <button type="button" onclick="adjustTempSetValue(${idx}, 'load', ${loggerLoadStep})" class="step-btn" aria-label="Increase Set ${log.set} load">+</button>
            </div>
          </div>
          <div class="stepper-card">
            <span class="stepper-label">Reps</span>
            <div class="stepper-row">
              <button type="button" onclick="adjustTempSetValue(${idx}, 'reps', -1)" class="step-btn" aria-label="Decrease Set ${log.set} reps">−</button>
              <input type="text" inputmode="numeric" value="${log.reps}" onchange="setTempSetDirect(${idx}, 'reps', this.value)" class="step-num-input" aria-label="Set ${log.set} reps">
              <button type="button" onclick="adjustTempSetValue(${idx}, 'reps', 1)" class="step-btn" aria-label="Increase Set ${log.set} reps">+</button>
            </div>
          </div>
          <div class="stepper-card">
            <span class="stepper-label">RPE</span>
            <div class="stepper-row">
              <button type="button" onclick="adjustTempSetValue(${idx}, 'rpe', -0.5)" class="step-btn" aria-label="Decrease Set ${log.set} RPE">−</button>
              <input type="text" inputmode="decimal" value="${log.rpe}" onchange="setTempSetDirect(${idx}, 'rpe', this.value)" class="step-num-input" aria-label="Set ${log.set} RPE">
              <button type="button" onclick="adjustTempSetValue(${idx}, 'rpe', 0.5)" class="step-btn" aria-label="Increase Set ${log.set} RPE">+</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  updateLoggerLiveE1rm();
}

export function setTempSetDirect(idx, field, rawVal) {
  if (!tempSetLogs[idx]) return;
  let val = parseFloat(String(rawVal).replace(',', '.'));
  if (Number.isNaN(val)) val = tempSetLogs[idx][field];
  if (field === 'load') val = Math.max(0, Math.round(val * 10) / 10);
  if (field === 'reps') val = Math.max(1, Math.min(100, Math.round(val)));
  if (field === 'rpe') val = Math.min(10, Math.max(5, Math.round(val * 2) / 2));
  tempSetLogs[idx][field] = val;
  tempSetLogs[idx].updatedAtMs = Date.now();
  renderLoggerSetRows();
}

export function adjustTempSetValue(idx, field, delta) {
  if (!tempSetLogs[idx]) return;
  setTempSetDirect(idx, field, Number(tempSetLogs[idx][field]) + delta);
}

export function toggleTempSetDone(idx) {
  if (!tempSetLogs[idx]) return;
  tempSetLogs[idx].done = !tempSetLogs[idx].done;
  tempSetLogs[idx].updatedAtMs = Date.now();
  renderLoggerSetRows();
  if (tempSetLogs[idx].done && navigator.vibrate) navigator.vibrate(25);
}

export function addExtraSetToLogger() {
  const last = tempSetLogs[tempSetLogs.length - 1] || { load: 20, reps: 10, rpe: 8.0 };
  tempSetLogs.push({ set: tempSetLogs.length + 1, load: last.load, reps: last.reps, rpe: last.rpe, done: false, updatedAtMs: Date.now() });
  renderLoggerSetRows();
}

export function removeLastSetFromLogger() {
  if (tempSetLogs.length <= 1) return;
  tempSetLogs.pop();
  renderLoggerSetRows();
}

export function saveExerciseLogs() {
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session) return;
  const ex = session.exercises.find((item) => item.id === activeLoggerExerciseId);
  if (!ex) return;

  const now = Date.now();
  const cleanLogs = tempSetLogs.map((l, idx) => ({
    set: idx + 1,
    load: Number(l.load) || 0,
    reps: Math.max(1, parseInt(l.reps, 10) || 1),
    rpe: Math.min(10, Math.max(5, Number(l.rpe) || 8.0)),
    done: !!l.done,
    updatedAtMs: l.updatedAtMs || now
  }));

  ex.logs = cleanLogs;
  ex.sets = cleanLogs.length;
  ex.traineeNote = document.getElementById('loggerTraineeNote').value.trim();
  ex.updatedAtMs = now;

  syncExercisePrescriptionFromLogs(ex);
  updateEstimated1RMFromExercise(ex);
  queueSessionDelta(week, session);
  const prop = propagateExerciseLogToNextWeek(ctx.appState?.weeks, week, session, ex);
  if (prop.changed) queueSessionDelta(prop.nextWeek, prop.targetSession);
  closeSetLoggerModal();
  triggerRenderAll();
  if (prop.changed) {
    showToast(`Saved ${ex.name} • ${prop.summary}`, {
      actionLabel: 'Undo',
      onAction: () => restoreSingleNextWeekSession(prop.nextWeek, prop.beforeSession, `Restored W${prop.nextWeek.weekNumber || ''} session`)
    });
  } else {
    showToast(`Saved logs for ${ex.name}`);
  }
}

export function handleDeleteExerciseClick() {
  const btn = document.getElementById('deleteExerciseBtn');
  const now = Date.now();
  if (now > deleteArmedUntil) {
    deleteArmedUntil = now + 3500;
    btn.textContent = 'Confirm delete?';
    btn.classList.add('armed');
    setTimeout(() => {
      if (Date.now() >= deleteArmedUntil && btn) {
        btn.textContent = 'Delete';
        btn.classList.remove('armed');
      }
    }, 3600);
    return;
  }
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session || !activeLoggerExerciseId) return;
  softDeleteE1RMEntry(`${week.id}__${activeLoggerExerciseId}`);
  session.exercises = session.exercises.filter((item) => item.id !== activeLoggerExerciseId);
  if (session.exercises.length === 0) session.isBlankSession = true;
  queueSessionDelta(week, session);
  closeSetLoggerModal();
  triggerRenderAll();
  syncStructureToNextWeekWithUndo(week, session, 'Removed exercise from session');
}

export function startSwapFromLogger(openAddModalFn) {
  const targetId = activeLoggerExerciseId;
  if (!targetId) return;
  closeSetLoggerModal();
  if (typeof openAddModalFn === 'function') openAddModalFn(false, 'LIBRARY', targetId);
}

export function toggleSessionEditMode(forceState) {
  isSessionEditMode = typeof forceState === 'boolean' ? forceState : !isSessionEditMode;
  selectedDeleteIds.clear();
  bulkDeleteArmedUntil = 0;
  quickDeleteArmedId = null;
  quickDeleteArmedUntil = 0;
  renderActiveSession();
}

export function toggleExerciseDeleteSelect(exId) {
  const listEl = document.getElementById('exerciseListContainer');
  if (listEl && Date.now() < Number(listEl.dataset.suppressClickUntil || 0)) return;
  if (!exId) return;
  if (selectedDeleteIds.has(exId)) selectedDeleteIds.delete(exId);
  else selectedDeleteIds.add(exId);
  bulkDeleteArmedUntil = 0;
  renderActiveSession();
}

export function toggleSelectAllForDelete() {
  const session = getCurrentSession();
  if (!session) return;
  if (selectedDeleteIds.size === session.exercises.length) selectedDeleteIds.clear();
  else session.exercises.forEach((ex) => selectedDeleteIds.add(ex.id));
  bulkDeleteArmedUntil = 0;
  renderActiveSession();
}

export function reorderExerciseInSession(fromIdx, toIdx) {
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session || !Array.isArray(session.exercises)) return;
  if (fromIdx < 0 || toIdx < 0 || fromIdx >= session.exercises.length || toIdx >= session.exercises.length || fromIdx === toIdx) return;
  const [moved] = session.exercises.splice(fromIdx, 1);
  if (!moved) return;
  session.exercises.splice(toIdx, 0, moved);
  session.updatedAtMs = Date.now();
  queueSessionDelta(week, session);
  triggerRenderAll();
  syncStructureToNextWeekWithUndo(week, session, 'Reordered exercise');
}

export function quickEditExerciseField(exId, field, rawVal) {
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session) return;
  const ex = session.exercises.find((item) => item.id === exId);
  if (!ex) return;

  const now = Date.now();
  if (!Array.isArray(ex.logs)) ex.logs = makeLogs(ex.sets || 3, ex.load || 0, ex.reps || 10, ex.isMobility ? 6.0 : 8.0);

  if (field === 'sets') {
    const targetSets = Math.max(1, Math.min(12, Math.round(Number(rawVal) || ex.sets || 1)));
    const doneCount = ex.logs.filter((l) => l.done).length;
    if (targetSets > ex.logs.length) {
      const last = ex.logs[ex.logs.length - 1] || { load: ex.unit === 'BW' ? 0 : (ex.load || 0), reps: ex.reps || 10, rpe: ex.isMobility ? 6.0 : 8.0 };
      while (ex.logs.length < targetSets) {
        ex.logs.push({
          set: ex.logs.length + 1,
          load: ex.unit === 'BW' ? 0 : (Number(last.load) || Number(ex.load) || 0),
          reps: Number(last.reps) || Number(ex.reps) || 10,
          rpe: Number(last.rpe) || (ex.isMobility ? 6.0 : 8.0),
          done: false,
          updatedAtMs: now
        });
      }
    } else if (targetSets < ex.logs.length) {
      // Never delete completed (done: true) sets — trim trailing undone sets only.
      for (let i = ex.logs.length - 1; i >= 0 && ex.logs.length > targetSets; i--) {
        if (!ex.logs[i].done) ex.logs.splice(i, 1);
      }
      if (ex.logs.length > targetSets && doneCount > targetSets) {
        showToast(`Kept ${doneCount} completed set${doneCount > 1 ? 's' : ''}`);
      }
    }
    ex.logs.forEach((l, i) => { l.set = i + 1; });
    ex.sets = ex.logs.length;
  } else if (field === 'reps') {
    const val = Math.max(1, Math.min(50, Math.round(Number(rawVal) || ex.reps || 1)));
    ex.reps = val;
    ex.initialReps = val;
    ex.logs.forEach((l) => {
      if (!l.done) {
        l.reps = val;
        l.updatedAtMs = now;
      }
    });
  } else if (field === 'load') {
    const parsed = parseFloat(String(rawVal).replace(',', '.'));
    if (!Number.isFinite(parsed)) {
      renderActiveSession();
      return;
    }
    const val = Math.max(0, Math.round(parsed * 10) / 10);
    ex.load = val;
    ex.initialLoad = val;
    ex.logs.forEach((l) => {
      if (!l.done) {
        l.load = val;
        l.updatedAtMs = now;
      }
    });
  } else if (field === 'unit') {
    const nextUnit = rawVal === 'BW' ? 'BW' : 'kg';
    ex.unit = nextUnit;
    if (nextUnit === 'BW') {
      ex.load = 0;
      ex.initialLoad = 0;
      ex.logs.forEach((l) => {
        if (!l.done) {
          l.load = 0;
          l.updatedAtMs = now;
        }
      });
    }
  } else {
    return;
  }

  ex.updatedAtMs = now;
  updateEstimated1RMFromExercise(ex);
  queueSessionDelta(week, session);
  const prop = propagateExerciseLogToNextWeek(ctx.appState?.weeks, week, session, ex);
  if (prop.changed) queueSessionDelta(prop.nextWeek, prop.targetSession);
  triggerRenderAll();
}

export function moveExerciseInSession(exId, delta) {
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session) return;
  const idx = session.exercises.findIndex((e) => e.id === exId);
  const targetIdx = idx + delta;
  if (idx < 0 || targetIdx < 0 || targetIdx >= session.exercises.length) return;
  const tmp = session.exercises[idx];
  session.exercises[idx] = session.exercises[targetIdx];
  session.exercises[targetIdx] = tmp;
  queueSessionDelta(week, session);
  triggerRenderAll();
  syncStructureToNextWeekWithUndo(week, session, 'Reordered exercise');
}

export function quickDeleteExercise(exId) {
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session) return;
  const now = Date.now();
  if (quickDeleteArmedId !== exId || now > quickDeleteArmedUntil) {
    quickDeleteArmedId = exId;
    quickDeleteArmedUntil = now + 3500;
    renderActiveSession();
    return;
  }
  softDeleteE1RMEntry(`${week.id}__${exId}`);
  session.exercises = session.exercises.filter((item) => item.id !== exId);
  if (session.exercises.length === 0) session.isBlankSession = true;
  quickDeleteArmedId = null;
  quickDeleteArmedUntil = 0;
  selectedDeleteIds.delete(exId);
  queueSessionDelta(week, session);
  triggerRenderAll();
  syncStructureToNextWeekWithUndo(week, session, 'Removed exercise from session');
}

export function handleBulkDeleteExercises() {
  if (selectedDeleteIds.size === 0) {
    showToast('Select exercises to delete first');
    return;
  }
  const now = Date.now();
  if (now > bulkDeleteArmedUntil) {
    bulkDeleteArmedUntil = now + 3500;
    renderActiveSession();
    showToast(`Tap again to delete ${selectedDeleteIds.size} selected exercise${selectedDeleteIds.size > 1 ? 's' : ''}`);
    return;
  }
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session) return;
  const count = selectedDeleteIds.size;
  selectedDeleteIds.forEach((exId) => softDeleteE1RMEntry(`${week.id}__${exId}`));
  session.exercises = session.exercises.filter((item) => !selectedDeleteIds.has(item.id));
  if (session.exercises.length === 0) session.isBlankSession = true;
  selectedDeleteIds.clear();
  bulkDeleteArmedUntil = 0;
  isSessionEditMode = false;
  queueSessionDelta(week, session);
  triggerRenderAll();
  syncStructureToNextWeekWithUndo(week, session, `Removed ${count} exercise${count > 1 ? 's' : ''} from session`);
}
