/**
 * Windows Coach Studio (>= 1024px) — 3-column live programming workspace inside Planner tab:
 *   Left: Collapsible Movement Science Library Drawer (search, filter, quick +, drag onto day)
 *   Center: Multi-day week board with cross-day drag-drop, focus-safe inline editing, CRUD, Undo
 *   Right: Sticky Live Volume & Resistance Profile Inspector (12 muscles, 3 curves, 3 alert layers)
 */
import { makeLogs } from '../../data/defaultProgram.js';
import * as idbStore from '../../storage/idbStore.js';
import {
  ensureExerciseLibraryLoaded,
  isBaseLibraryLoaded,
  getLoadedBaseLibrary,
  mergeLibraryLists,
  getIndexedLibraryItems,
  normalizeSearchText,
  isLibraryMobilityItem,
  inferDefaultsFromLibraryItem,
  findLibraryEntryInList
} from '../../data/libraryMeta.js';
import { hasUsableVideoUrl } from '../../services/videoEmbed.js';
import { openVideoDemoModal } from '../library/videoDemoModal.js';
import {
  ctx,
  escapeHtml,
  getCurrentWeek,
  persistNavState,
  saveStateLocal,
  queueSessionDelta,
  showToast,
  triggerRenderAll
} from '../../state/appContext.js';
import {
  softDeleteE1RMEntry,
  handleReorderSessionFromUI,
  handleMoveSessionToWeekday
} from '../workout/workoutView.js';
import {
  getAdjacentWeek,
  isSessionCompleted,
  propagateSessionStructureToNextWeek,
  buildClonedWeekFromBestLogged
} from '../../services/programAdaptation.js';
import {
  HIGH_FATIGUE_SESSION_SETS,
  PROFILE_META,
  PROFILE_SHORT,
  classifyResistanceProfile,
  analyzeWeekProgram
} from './volumeAnalytics.js';
import { attachStudioCrossDayDrag } from '../../ui/dragReorder.js';
import { icon } from '../../ui/icons.js';

const MODE_STORAGE_KEY = 'mitrack_planner_mode_v1';
const MAX_UNDO = 25;

const TARGET_OPTIONS = [
  'GLUTE',
  'UPPER GLUTE',
  'GLUTE & HAMS',
  'QUADS',
  'LAT',
  'MID BACK & TRAPS',
  'CHEST',
  'CHEST & SHOULDER',
  'SHOULDER',
  'REAR DELT',
  'ARMS',
  'ABS & HIP FLEXOR',
  'ABS & CORE',
  'LOWER ACC',
  'MOBILITY'
];

const studioState = {
  drawerOpen: true,
  inspectorMode: 'planned', // 'planned' | 'completed'
  showAllMuscles: false,
  selectedDayIdx: 0,
  libQuery: '',
  libFilter: 'ALL',
  libCurveFilter: 'ALL',
  deleteArmedSessionId: null,
  deleteArmedUntil: 0,
  undoStack: [],
  lastEditBurstKey: '',
  lastEditBurstAt: 0,
  libSearchTimer: null
};

function getAllLib() {
  return mergeLibraryLists(ctx.customLibrary, ctx.remoteLibraryCache, getLoadedBaseLibrary());
}

export function isDesktopViewport() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(min-width: 1024px)').matches;
}

export function getPlannerDesktopMode() {
  try {
    const saved = localStorage.getItem(MODE_STORAGE_KEY);
    if (saved === 'overview' || saved === 'studio') return saved;
  } catch {}
  return 'studio';
}

export function setPlannerDesktopMode(mode) {
  const next = mode === 'overview' ? 'overview' : 'studio';
  try {
    localStorage.setItem(MODE_STORAGE_KEY, next);
  } catch {}
  syncPlannerDesktopMode();
  if (next === 'studio') renderCoachStudio();
}

export function syncPlannerDesktopMode() {
  const overviewWrap = document.getElementById('plannerOverviewWrap');
  const studioRoot = document.getElementById('coachStudioRoot');
  const studioBtn = document.getElementById('plannerModeStudioBtn');
  const overviewBtn = document.getElementById('plannerModeOverviewBtn');
  const appMain = document.querySelector('.app-main');

  const isPlannerActive = ctx.appState?.activeTab === 'PLANNER';
  const showStudio = isDesktopViewport() && getPlannerDesktopMode() === 'studio';

  if (studioBtn) {
    studioBtn.classList.toggle('active', showStudio);
    studioBtn.setAttribute('aria-selected', showStudio ? 'true' : 'false');
  }
  if (overviewBtn) {
    overviewBtn.classList.toggle('active', !showStudio);
    overviewBtn.setAttribute('aria-selected', !showStudio ? 'true' : 'false');
  }

  overviewWrap?.classList.toggle('hidden', showStudio);
  studioRoot?.classList.toggle('hidden', !showStudio);
  appMain?.classList.toggle('is-studio-active', !!(isPlannerActive && showStudio));

  return showStudio;
}

function pushUndoSnapshot(week, label, burstKey = '') {
  if (!week) return;
  const now = Date.now();
  if (burstKey && studioState.lastEditBurstKey === burstKey && now - studioState.lastEditBurstAt < 1200) {
    studioState.lastEditBurstAt = now;
    return;
  }
  studioState.lastEditBurstKey = burstKey;
  studioState.lastEditBurstAt = now;
  studioState.undoStack.push({
    weekId: week.id,
    label,
    sessions: structuredClone(week.sessions || [])
  });
  if (studioState.undoStack.length > MAX_UNDO) {
    studioState.undoStack.shift();
  }
  updateUndoBtnUI();
}

function updateUndoBtnUI() {
  const btn = document.getElementById('studioUndoBtn');
  if (!btn) return;
  const count = studioState.undoStack.length;
  btn.disabled = count === 0;
  btn.title = count > 0 ? `Undo (${count}) · Ctrl+Z` : 'Nothing to undo';
  const countSpan = btn.querySelector('.studio-undo-count');
  if (countSpan) countSpan.textContent = count > 0 ? `(${count})` : '';
}

function buildLibraryEx(item) {
  const defs = inferDefaultsFromLibraryItem(item);
  const load = defs.unit === 'BW' ? 0 : (defs.load || 0);
  const uid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: `EX_LIB_${uid}`,
    name: String(item.name || '').trim().toUpperCase(),
    target: defs.isMobility ? 'MOBILITY' : defs.target,
    sets: defs.sets,
    reps: defs.reps,
    plusSet: !!defs.plusSet,
    load,
    unit: defs.unit,
    rest: defs.rest,
    note: '',
    traineeNote: '',
    addedByMi: false,
    libCode: item.code,
    isMobility: !!defs.isMobility,
    resistanceProfile: '',
    updatedAtMs: Date.now(),
    logs: makeLogs(defs.sets, load, defs.reps, defs.isMobility ? 6.0 : 8.0)
  };
}

function getFilteredStudioLibrary() {
  const qNorm = normalizeSearchText(studioState.libQuery);
  const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
  const favSet = new Set(idbStore.getLibraryPrefs().favorites);

  return getIndexedLibraryItems(ctx.customLibrary, ctx.remoteLibraryCache, getLoadedBaseLibrary()).filter((item) => {
    if (studioState.libFilter === 'FAVORITES' && !favSet.has(item.code)) return false;
    if (studioState.libFilter === 'VIDEO' && !item._hasVideo) return false;
    if (studioState.libFilter === 'MOBILITY' && item._typeBucket !== 'MOBILITY') return false;
    if (studioState.libFilter === 'CONDITIONING' && item._typeBucket !== 'CONDITIONING') return false;
    if (studioState.libFilter === 'PLYO' && item._typeBucket !== 'PLYO') return false;
    if (studioState.libFilter === 'RESISTANCE' && item._typeBucket !== 'RESISTANCE') return false;
    if (studioState.libFilter === 'CUSTOM' && !item.isCustom) return false;

    if (studioState.libCurveFilter !== 'ALL' && item._curveBucket !== studioState.libCurveFilter) return false;

    if (tokens.length > 0) {
      for (let i = 0; i < tokens.length; i++) {
        if (!item._searchHay.includes(tokens[i])) return false;
      }
    }
    return true;
  });
}

function buildLibraryListHtml() {
  if (!isBaseLibraryLoaded() && getAllLib().length === 0) {
    return '<div class="studio-empty-note">Loading 238 Movement Science exercises…</div>';
  }
  const items = getFilteredStudioLibrary();
  if (items.length === 0) {
    return '<div class="studio-empty-note">No matching exercises found.</div>';
  }
  return items.slice(0, 120).map((item) => {
    const safeCode = escapeHtml(item.code);
    const safeName = escapeHtml(item.name);
    const safeNameAttr = safeName.replace(/'/g, '&#39;');
    const isMob = item._typeBucket === 'MOBILITY';
    const isCon = item._typeBucket === 'CONDITIONING';
    const isPly = item._typeBucket === 'PLYO';
    const prof = item._curveBucket || classifyResistanceProfile({ libCode: item.code, name: item.name, isMobility: isMob }, item);
    const profShort = PROFILE_SHORT[prof] || '—';
    const hasVid = hasUsableVideoUrl(item);
    const typeTag = isMob ? '<span class="tag tag-mob">MOB</span>'
      : (isCon ? '<span class="tag tag-con">CON</span>'
        : (isPly ? '<span class="tag tag-ply">PLY</span>' : `<span class="studio-prof-pill prof-${prof.toLowerCase()}" title="${escapeHtml(PROFILE_META[prof] || '')}">${profShort}</span>`));

    return `
      <div class="studio-lib-item" data-lib-code="${safeCode}" data-lib-name="${safeName}">
        <span class="studio-lib-drag-handle" aria-hidden="true" title="Drag onto any day">${icon('grip', 14)}</span>
        <div class="min-w-0 studio-lib-info">
          <div class="studio-lib-top">
            <span class="tag tag-code">${safeCode}</span>
            ${typeTag}
          </div>
          <div class="studio-lib-name truncate" title="${safeName}">${safeName}</div>
          <div class="studio-lib-sub truncate">${escapeHtml(item.primary || item.group || '')}</div>
        </div>
        <button type="button" class="studio-lib-play-btn ${hasVid ? 'has-video' : ''}" onclick="studioOpenVideoDemo('${safeCode}', -1, -1, '${safeNameAttr}')" aria-label="Demo video for ${safeName}" title="${hasVid ? 'Watch demo' : 'Attach demo video'}">${icon('play', 12)}</button>
        <button type="button" class="studio-lib-add-btn" onclick="studioQuickAddFromLibrary('${safeCode}')" aria-label="Add ${safeName} to active day" title="Add to active day">${icon('plus', 14)}</button>
      </div>
    `;
  }).join('') + (items.length > 120 ? `<div class="studio-empty-note">Showing first 120 of ${items.length}. Narrow search to see more.</div>` : '');
}

function buildInspectorBodyHtml(week) {
  const allLib = getAllLib();
  const analysis = analyzeWeekProgram(week, allLib, { mode: studioState.inspectorMode });
  const { totalWorkingSets, totalMobilitySets, profiles, muscles, alerts } = analysis;

  // Alerts section
  const alertsHtml = alerts.length === 0
    ? `<div class="studio-alert is-sage">${icon('check', 14)}<div><strong>Balanced Week</strong><p>All active muscle groups, resistance curves, and session loads look solid.</p></div></div>`
    : alerts.slice(0, 8).map((a) => `
      <div class="studio-alert ${a.severity === 'danger' ? 'is-danger' : 'is-amber'}">
        <span class="studio-alert-icon" aria-hidden="true">${icon('warning', 14)}</span>
        <div class="min-w-0">
          <strong>${escapeHtml(a.title)}</strong>
          <p>${escapeHtml(a.detail)}</p>
        </div>
      </div>
    `).join('') + (alerts.length > 8 ? `<div class="studio-empty-note">+ ${alerts.length - 8} more advisories</div>` : '');

  // Resistance profile stacked bar
  const hasHyp = profiles.totalHypertrophy > 0;
  const pLen = profiles.pct.LENGTHENED;
  const pMid = profiles.pct.MID;
  const pShort = profiles.pct.SHORTENED;

  const profileHtml = `
    <div class="studio-insp-card">
      <div class="studio-insp-head">
        <span class="studio-insp-title">Resistance Profile Curves</span>
        <span class="mono studio-insp-meta">${profiles.totalHypertrophy} hyp. sets</span>
      </div>
      <div class="studio-prof-bar" role="img" aria-label="Lengthened ${pLen}%, Mid-Range ${pMid}%, Shortened ${pShort}%">
        ${hasHyp && pLen > 0 ? `<div class="studio-prof-seg seg-l" style="width:${pLen}%"></div>` : ''}
        ${hasHyp && pMid > 0 ? `<div class="studio-prof-seg seg-m" style="width:${pMid}%"></div>` : ''}
        ${hasHyp && pShort > 0 ? `<div class="studio-prof-seg seg-s" style="width:${pShort}%"></div>` : ''}
      </div>
      <div class="studio-prof-legend mono">
        <span><i class="swatch-l"></i>L ${profiles.LENGTHENED} (${pLen}%)</span>
        <span><i class="swatch-m"></i>M ${profiles.MID} (${pMid}%)</span>
        <span><i class="swatch-s"></i>S ${profiles.SHORTENED} (${pShort}%)</span>
      </div>
      ${profiles.excludedSets > 0 ? `<div class="studio-insp-note">${profiles.excludedSets} Mobility / Cond / Plyo / Iso sets excluded</div>` : ''}
    </div>
  `;

  // Muscle direct-set bars (show active + priority by default, or all 12)
  const visibleMuscles = studioState.showAllMuscles
    ? muscles
    : muscles.filter((m) => m.sets > 0 || m.priority);
  const hiddenCount = muscles.length - visibleMuscles.length;

  const musclesHtml = visibleMuscles.map((m) => {
    const scaleMax = Math.max(m.mrv + 4, m.sets + 2, 16);
    const fillPct = Math.min(100, Math.round((m.sets / scaleMax) * 100));
    const mevPct = Math.round((m.mev / scaleMax) * 100);
    const mrvPct = Math.round((m.mrv / scaleMax) * 100);
    const statusCls = m.status === 'over' ? 'is-over' : (m.status === 'optimal' ? 'is-optimal' : (m.status === 'under' ? 'is-under' : (m.status === 'high' ? 'is-high' : 'is-none')));
    return `
      <div class="studio-muscle-row">
        <div class="studio-muscle-top">
          <span class="studio-muscle-label">${escapeHtml(m.label)}</span>
          <span class="mono studio-muscle-sets ${statusCls}">${m.sets} <small>/ ${m.mev}–${m.mrv}</small></span>
        </div>
        <div class="studio-mev-track" title="MEV ${m.mev} · MAV ${m.mavLow}–${m.mavHigh} · MRV ${m.mrv}">
          <div class="studio-mev-band" style="left:${mevPct}%;width:${Math.max(4, mrvPct - mevPct)}%;"></div>
          <div class="studio-mev-fill ${statusCls}" style="width:${fillPct}%;"></div>
          <span class="studio-mev-tick" style="left:${mevPct}%;" aria-hidden="true"></span>
          <span class="studio-mrv-tick" style="left:${mrvPct}%;" aria-hidden="true"></span>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div class="studio-insp-kpis">
      <div class="studio-kpi">
        <span class="studio-kpi-lbl">Working Sets</span>
        <span class="mono studio-kpi-val">${totalWorkingSets}</span>
      </div>
      <div class="studio-kpi">
        <span class="studio-kpi-lbl">Mobility</span>
        <span class="mono studio-kpi-val">${totalMobilitySets}</span>
      </div>
      <div class="studio-kpi">
        <span class="studio-kpi-lbl">Alerts</span>
        <span class="mono studio-kpi-val ${alerts.some((a) => a.severity === 'danger') ? 'is-danger' : (alerts.length > 0 ? 'is-amber' : 'is-sage')}">${alerts.length}</span>
      </div>
    </div>

    <div class="studio-insp-card stack-xs">
      <div class="studio-insp-head">
        <span class="studio-insp-title">Coach Alerts</span>
        <span class="mono studio-insp-meta">${alerts.length} active</span>
      </div>
      ${alertsHtml}
    </div>

    ${profileHtml}

    <div class="studio-insp-card">
      <div class="studio-insp-head">
        <span class="studio-insp-title">Direct Sets (1.0×)</span>
        <span class="mono studio-insp-meta">MEV–MRV</span>
      </div>
      <div class="studio-muscle-list">${musclesHtml}</div>
      ${(hiddenCount > 0 || studioState.showAllMuscles) ? `
        <button type="button" class="studio-link-btn" onclick="studioToggleAllMuscles()">
          ${studioState.showAllMuscles ? 'Hide zero-set minor groups' : `Show all 12 muscles (+${hiddenCount})`}
        </button>
      ` : ''}
    </div>
  `;
}

function getSessionWorkingSets(session, allLib) {
  let working = 0;
  let mob = 0;
  (session?.exercises || []).forEach((ex) => {
    const sets = (Array.isArray(ex.logs) && ex.logs.length > 0) ? ex.logs.length : (Number(ex.sets) || 0);
    const lib = findLibraryEntryInList(ex, allLib);
    if (ex.isMobility || /^MOB-/i.test(ex.libCode || '') || String(ex.target || '').toUpperCase() === 'MOBILITY' || (lib && isLibraryMobilityItem(lib))) {
      mob += sets;
    } else {
      working += sets;
    }
  });
  return { working, mob };
}

function updateLiveInspectorAndDayBadge(sessionIdx) {
  const week = getCurrentWeek();
  if (!week) return;
  const body = document.getElementById('studioInspectorBody');
  if (body) body.innerHTML = buildInspectorBodyHtml(week);

  if (typeof sessionIdx === 'number' && week.sessions?.[sessionIdx]) {
    const allLib = getAllLib();
    const { working, mob } = getSessionWorkingSets(week.sessions[sessionIdx], allLib);
    const badge = document.getElementById(`studioDaySetBadge_${sessionIdx}`);
    if (badge) {
      badge.textContent = `${working} sets${mob > 0 ? ` · ${mob}m` : ''}`;
      badge.classList.toggle('is-fatigue', working > HIGH_FATIGUE_SESSION_SETS);
    }
    const card = document.querySelector(`[data-studio-day-card][data-session-idx="${sessionIdx}"]`);
    card?.classList.toggle('is-fatigue-day', working > HIGH_FATIGUE_SESSION_SETS);
  }
}

export function renderCoachStudio() {
  const root = document.getElementById('coachStudioRoot');
  if (!root) return;
  const showStudio = syncPlannerDesktopMode();
  if (!showStudio) return;

  const week = getCurrentWeek();
  if (!week) {
    root.innerHTML = '<div class="card"><p class="section-sub">No training week found.</p></div>';
    return;
  }

  const sessions = week.sessions || [];
  if (studioState.selectedDayIdx >= sessions.length) {
    studioState.selectedDayIdx = Math.max(0, sessions.length - 1);
  }
  const allLib = getAllLib();
  const nowMs = Date.now();

  const weekOptions = (ctx.appState?.weeks || []).map((w) =>
    `<option value="${escapeHtml(w.id)}" ${w.id === week.id ? 'selected' : ''}>${escapeHtml(w.label)}</option>`
  ).join('');

  const filterChips = [
    ['ALL', 'All'],
    ['FAVORITES', '★ Fav'],
    ['VIDEO', 'Video'],
    ['RESISTANCE', 'Res'],
    ['MOBILITY', 'Mob'],
    ['CONDITIONING', 'Cond'],
    ['PLYO', 'Plyo'],
    ['CUSTOM', 'Saved']
  ].map(([key, label]) => `
    <button type="button" class="studio-filter-chip ${studioState.libFilter === key ? 'active' : ''}" onclick="studioLibFilter('${key}')" aria-pressed="${studioState.libFilter === key ? 'true' : 'false'}">${label}</button>
  `).join('');

  const curveChips = [
    ['ALL', 'All'],
    ['LENGTHENED', 'L'],
    ['MID', 'M'],
    ['SHORTENED', 'S']
  ].map(([key, label]) => `
    <button type="button" class="studio-filter-chip ${studioState.libCurveFilter === key ? 'active' : ''}" onclick="studioLibCurveFilter('${key}')" aria-pressed="${studioState.libCurveFilter === key ? 'true' : 'false'}">${label}</button>
  `).join('');

  const daysHtml = sessions.length === 0
    ? `
      <div class="card empty-state-card">
        <p class="empty-state-title">No sessions in this week yet</p>
        <button type="button" class="btn btn-primary" onclick="studioAddDay()">+ Add Day</button>
      </div>
    `
    : sessions.map((s, sIdx) => {
      const isSelected = sIdx === studioState.selectedDayIdx;
      const { working, mob } = getSessionWorkingSets(s, allLib);
      const isFatigue = working > HIGH_FATIGUE_SESSION_SETS;
      const isDelArmed = studioState.deleteArmedSessionId === s.id && nowMs < studioState.deleteArmedUntil;

      const exRowsHtml = (s.exercises || []).length === 0
        ? '<div class="studio-empty-drop">Drop an exercise from the Library or click <strong>+</strong> to add</div>'
        : (s.exercises || []).map((ex, eIdx) => {
          const lib = findLibraryEntryInList(ex, allLib);
          const autoProf = classifyResistanceProfile({ ...ex, resistanceProfile: '' }, lib);
          const selProf = ex.resistanceProfile || '';
          const rpeVal = (Array.isArray(ex.logs) && ex.logs[0]?.rpe != null) ? ex.logs[0].rpe : 8;
          const hasVid = !!(String(ex.videoUrl || '').trim() || hasUsableVideoUrl(lib));
          const safeLibCode = escapeHtml(ex.libCode || lib?.code || '');
          const safeExNameAttr = escapeHtml(ex.name || '').replace(/'/g, '&#39;');
          const targetOpts = TARGET_OPTIONS.map((t) => `<option value="${t}" ${String(ex.target || '').toUpperCase() === t ? 'selected' : ''}>${t}</option>`).join('');
          const profOpts = [
            ['', `Auto (${PROFILE_SHORT[autoProf] || '—'})`],
            ['LENGTHENED', 'Lengthened'],
            ['MID', 'Mid-Range'],
            ['SHORTENED', 'Shortened'],
            ['EXCLUDED', 'Excluded']
          ].map(([v, lbl]) => `<option value="${v}" ${selProf === v ? 'selected' : ''}>${lbl}</option>`).join('');

          return `
            <div class="studio-ex-row" data-studio-ex-row="1" data-session-idx="${sIdx}" data-ex-idx="${eIdx}" data-ex-name="${escapeHtml(ex.name)}">
              <div class="studio-ex-main-line">
                <span class="studio-drag-handle" aria-hidden="true" title="Drag to reorder or move across days">${icon('grip', 15)}</span>
                <span class="mono studio-ex-idx">${eIdx + 1}</span>
                <input type="text" class="studio-input studio-ex-name-input" value="${escapeHtml(ex.name)}" oninput="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'name', this.value)" aria-label="Exercise name" />
                <select class="studio-select studio-target-sel" onchange="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'target', this.value)" aria-label="Primary target muscle">${targetOpts}</select>
                <select class="studio-select studio-prof-sel" onchange="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'resistanceProfile', this.value)" aria-label="Resistance profile">${profOpts}</select>
                <div class="studio-ex-row-actions">
                  <button type="button" class="studio-icon-btn ${hasVid ? 'has-video' : ''}" onclick="studioOpenVideoDemo('${safeLibCode}', ${sIdx}, ${eIdx}, '${safeExNameAttr}')" title="${hasVid ? 'Watch demo video' : 'Attach demo video'}" aria-label="Demo video for ${escapeHtml(ex.name)}">${icon('play', 12)}</button>
                  <button type="button" class="studio-icon-btn" onclick="studioDuplicateExercise(${sIdx}, ${eIdx})" title="Duplicate exercise" aria-label="Duplicate ${escapeHtml(ex.name)}">${icon('copy', 13)}</button>
                  <button type="button" class="studio-icon-btn danger" onclick="studioDeleteExercise(${sIdx}, ${eIdx})" title="Remove exercise" aria-label="Remove ${escapeHtml(ex.name)}">${icon('trash', 13)}</button>
                </div>
              </div>
              <div class="studio-ex-metrics-line">
                <label class="studio-mini-field">
                  <span>Sets</span>
                  <input type="number" min="1" max="12" value="${ex.sets}" oninput="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'sets', this.value)" class="studio-input mono studio-num-sm" />
                </label>
                <label class="studio-mini-field">
                  <span>Reps</span>
                  <input type="number" min="1" max="50" value="${ex.reps}" oninput="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'reps', this.value)" class="studio-input mono studio-num-sm" />
                </label>
                <button type="button" class="studio-plus-toggle ${ex.plusSet ? 'active' : ''}" onclick="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'plusSet', ${ex.plusSet ? 'false' : 'true'})" aria-pressed="${ex.plusSet ? 'true' : 'false'}" title="Toggle Plus Set (+)">+</button>
                <label class="studio-mini-field">
                  <span>Load</span>
                  <input type="text" inputmode="decimal" value="${ex.unit === 'BW' ? '0' : ex.load}" ${ex.unit === 'BW' ? 'disabled' : ''} oninput="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'load', this.value)" class="studio-input mono studio-num-md" />
                </label>
                <button type="button" class="studio-unit-toggle mono" onclick="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'unit', '${ex.unit === 'BW' ? 'kg' : 'BW'}')" title="Switch kg / BW">${ex.unit === 'BW' ? 'BW' : 'kg'}</button>
                <label class="studio-mini-field">
                  <span>RPE</span>
                  <input type="text" inputmode="decimal" value="${rpeVal}" oninput="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'rpe', this.value)" class="studio-input mono studio-num-sm" />
                </label>
                <label class="studio-mini-field studio-note-field">
                  <span>Note</span>
                  <input type="text" value="${escapeHtml(ex.note || '')}" placeholder="Coach cue…" oninput="studioUpdateExerciseField(${sIdx}, ${eIdx}, 'note', this.value)" class="studio-input" />
                </label>
              </div>
            </div>
          `;
        }).join('');

      const isLocked = isSessionCompleted(s);
      const dayOrderNum = Math.max(1, Math.min(7, Number(s.dayOrder) || (sIdx + 1)));
      const weekdayOpts = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((lbl, i) => {
        const ord = i + 1;
        const occ = (week.sessions || []).find((cand) => Number(cand.dayOrder) === ord && cand.id !== s.id);
        const occLocked = occ ? isSessionCompleted(occ) : false;
        const suffix = ord === dayOrderNum ? '' : (occLocked ? ' (Done)' : (occ ? ' (Swap)' : ''));
        return `<option value="${ord}" ${ord === dayOrderNum ? 'selected' : ''} ${occLocked && ord !== dayOrderNum ? 'disabled' : ''}>${lbl}${suffix}</option>`;
      }).join('');

      return `
        <article class="studio-day-card ${isSelected ? 'is-active-day' : ''} ${isFatigue ? 'is-fatigue-day' : ''} ${isLocked ? 'is-locked-day' : ''}" data-studio-day-card="1" data-session-idx="${sIdx}" data-day-locked="${isLocked ? '1' : '0'}" onclick="studioSelectDay(${sIdx})">
          <div class="studio-day-head">
            <div class="studio-day-meta-inputs" onclick="event.stopPropagation()">
              <span class="studio-day-drag-handle ${isLocked ? 'is-locked' : ''}" title="${isLocked ? 'Completed session locked on date' : 'Drag to reorder session (dates stay fixed)'}" aria-hidden="true">${icon('grip', 14)}</span>
              <select class="studio-select studio-weekday-move mono" aria-label="Move session to weekday" onchange="studioMoveDayToWeekday(${sIdx}, Number(this.value))" ${isLocked ? 'disabled' : ''}>${weekdayOpts}</select>
              <input type="text" class="studio-input studio-day-short-in mono" value="${escapeHtml(s.dayShort || '')}" oninput="studioUpdateDayField(${sIdx}, 'dayShort', this.value)" aria-label="Day label" />
              <input type="text" class="studio-input studio-day-title-in" value="${escapeHtml(s.title || '')}" oninput="studioUpdateDayField(${sIdx}, 'title', this.value)" aria-label="Session title" />
              <span id="studioDaySetBadge_${sIdx}" class="mono studio-day-sets-pill ${isFatigue ? 'is-fatigue' : ''}" title="${isFatigue ? `Over ${HIGH_FATIGUE_SESSION_SETS} working sets/session` : 'Working sets in session'}">${working} sets${mob > 0 ? ` · ${mob}m` : ''}</span>
            </div>
            <div class="studio-day-actions" onclick="event.stopPropagation()">
              <button type="button" class="studio-icon-btn" onclick="studioDuplicateDay(${sIdx})" title="Duplicate day" aria-label="Duplicate day">${icon('copy', 13)}</button>
              <button type="button" class="studio-icon-btn danger ${isDelArmed ? 'armed' : ''}" onclick="studioDeleteDay(${sIdx})" title="Delete day (2 clicks)" aria-label="${isDelArmed ? 'Confirm delete day' : 'Delete day'}">${isDelArmed ? 'Confirm?' : icon('trash', 13)}</button>
            </div>
          </div>
          <div class="studio-day-focus-row" onclick="event.stopPropagation()">
            <input type="text" class="studio-input studio-day-focus-in" value="${escapeHtml(s.focus || '')}" placeholder="Session focus / RIR note…" oninput="studioUpdateDayField(${sIdx}, 'focus', this.value)" aria-label="Session focus" />
          </div>
          <div class="studio-day-ex-list">${exRowsHtml}</div>
        </article>
      `;
    }).join('');

  const nextWeekObj = getAdjacentWeek(ctx.appState?.weeks, week.id, 1);

  root.innerHTML = `
    <div class="studio-toolbar">
      <div class="studio-toolbar-left">
        <button type="button" class="studio-tool-btn" onclick="studioToggleDrawer()" aria-pressed="${studioState.drawerOpen ? 'true' : 'false'}" title="Toggle Library Drawer">
          ${icon('panelLeft', 15)}
          <span>Library</span>
        </button>
        <select id="studioWeekSelect" class="studio-select studio-week-sel mono" onchange="handleWeekChange(this.value)" aria-label="Select week">${weekOptions}</select>
        <button type="button" class="studio-tool-btn" onclick="studioAddDay()">
          ${icon('plus', 14)}<span>Add Day</span>
        </button>
        ${nextWeekObj ? `<button type="button" class="studio-tool-btn" onclick="handleApplyOrderToNextWeek()" title="Apply current day order to Week ${nextWeekObj.weekNumber || ''}">Order → W${nextWeekObj.weekNumber || ''}</button>` : ''}
      </div>
      <div class="studio-toolbar-right">
        <button id="studioUndoBtn" type="button" class="studio-tool-btn" onclick="studioUndo()" ${studioState.undoStack.length === 0 ? 'disabled' : ''}>
          ${icon('undo', 14)}<span>Undo <span class="studio-undo-count mono">${studioState.undoStack.length > 0 ? `(${studioState.undoStack.length})` : ''}</span></span>
        </button>
        <button type="button" class="studio-tool-btn" onclick="studioCloneWeek('overload')" title="Clone week with +2.5kg progressive overload">+ Clone (+2.5kg)</button>
        <button type="button" class="studio-tool-btn primary" onclick="studioCloneWeek('best')" title="Clone week from exact best logged sets">+ Clone (Best)</button>
        <button type="button" class="studio-tool-btn" onclick="triggerSyncNow(true)">${icon('refresh', 14)}<span>Sync Now</span></button>
      </div>
    </div>

    <div class="studio-grid ${studioState.drawerOpen ? '' : 'is-drawer-collapsed'}">
      <aside class="studio-drawer" aria-label="Exercise library drawer">
        <div class="studio-drawer-head">
          <span class="studio-insp-title">Library (${getAllLib().length || 238})</span>
          <span class="studio-drawer-hint">Drag ⠿ or +</span>
        </div>
        <input id="studioLibSearchInput" type="search" class="studio-input" value="${escapeHtml(studioState.libQuery)}" oninput="studioLibSearch(this.value)" placeholder="Search name, code, muscle…" autocomplete="off" />
        <div class="studio-filter-row">${filterChips}</div>
        <div class="studio-curve-row" role="group" aria-label="Filter by resistance curve">
          <span class="studio-curve-lbl">Curve:</span>${curveChips}
        </div>
        <div id="studioLibList" class="studio-lib-list">${buildLibraryListHtml()}</div>
      </aside>

      <div class="studio-board" aria-label="Weekly sessions board">${daysHtml}</div>

      <aside class="studio-inspector" aria-label="Live volume and resistance profile inspector">
        <div class="studio-insp-toggle-row">
          <span class="studio-insp-kicker">LIVE INSPECTOR</span>
          <div class="studio-insp-seg" role="group" aria-label="Volume mode">
            <button type="button" class="${studioState.inspectorMode === 'planned' ? 'active' : ''}" onclick="studioSetInspectorMode('planned')" aria-pressed="${studioState.inspectorMode === 'planned' ? 'true' : 'false'}">Planned</button>
            <button type="button" class="${studioState.inspectorMode === 'completed' ? 'active' : ''}" onclick="studioSetInspectorMode('completed')" aria-pressed="${studioState.inspectorMode === 'completed' ? 'true' : 'false'}">Completed</button>
          </div>
        </div>
        <div id="studioInspectorBody" class="stack-sm">${buildInspectorBodyHtml(week)}</div>
      </aside>
    </div>
  `;

  attachStudioCrossDayDrag(root, {
    onMoveExercise: studioMoveExercise,
    onDropLibraryItem: ({ libCode, toSessionIdx, toExIdx }) => studioQuickAddFromLibrary(libCode, toSessionIdx, toExIdx),
    onReorderDay: studioReorderDay
  });

  if (!isBaseLibraryLoaded()) {
    ensureExerciseLibraryLoaded().then(() => {
      const list = document.getElementById('studioLibList');
      if (list) list.innerHTML = buildLibraryListHtml();
      const body = document.getElementById('studioInspectorBody');
      if (body && getCurrentWeek()) body.innerHTML = buildInspectorBodyHtml(getCurrentWeek());
    }).catch(() => {});
  }
}

export function studioToggleDrawer() {
  studioState.drawerOpen = !studioState.drawerOpen;
  renderCoachStudio();
}

export function studioSetInspectorMode(mode) {
  studioState.inspectorMode = mode === 'completed' ? 'completed' : 'planned';
  renderCoachStudio();
}

export function studioToggleAllMuscles() {
  studioState.showAllMuscles = !studioState.showAllMuscles;
  const week = getCurrentWeek();
  const body = document.getElementById('studioInspectorBody');
  if (body && week) body.innerHTML = buildInspectorBodyHtml(week);
}

export function studioSelectDay(sessionIdx) {
  if (!Number.isFinite(sessionIdx)) return;
  if (studioState.selectedDayIdx === sessionIdx) return;
  studioState.selectedDayIdx = sessionIdx;
  document.querySelectorAll('[data-studio-day-card]').forEach((el) => {
    el.classList.toggle('is-active-day', Number(el.getAttribute('data-session-idx')) === sessionIdx);
  });
}

export function studioLibSearch(val) {
  studioState.libQuery = String(val || '');
  clearTimeout(studioState.libSearchTimer);
  studioState.libSearchTimer = setTimeout(() => {
    const list = document.getElementById('studioLibList');
    if (list) list.innerHTML = buildLibraryListHtml();
  }, 80);
}

export function studioLibFilter(filterType) {
  studioState.libFilter = filterType || 'ALL';
  renderCoachStudio();
}

export function studioLibCurveFilter(curveKey) {
  studioState.libCurveFilter = curveKey || 'ALL';
  renderCoachStudio();
}

export function studioOpenVideoDemo(libCode, sessionIdx = -1, exIdx = -1, name = '') {
  openVideoDemoModal({
    libCode: libCode || '',
    sessionIdx: sessionIdx >= 0 ? sessionIdx : undefined,
    exIdx: exIdx >= 0 ? exIdx : undefined,
    name: name || ''
  });
}

export function studioAddDay() {
  const week = getCurrentWeek();
  if (!week) return;
  pushUndoSnapshot(week, 'Add Day');
  const nextOrder = (week.sessions.reduce((max, s) => Math.max(max, Number(s.dayOrder) || 0), 0)) + 1;
  const now = Date.now();
  const session = {
    id: `S_DAY_${now}`,
    dayOrder: nextOrder,
    dayShort: `Day ${week.sessions.length + 1}`,
    dateLabel: `Day ${week.sessions.length + 1} • ${week.blockName || 'Block 1'} • Week ${week.weekNumber || 1}`,
    title: 'NEW SESSION',
    focus: 'Hypertrophy • 1–2 RIR',
    cardio: '10 min post-workout stretching',
    cardioDone: false,
    updatedAtMs: now,
    exercises: []
  };
  week.sessions.push(session);
  studioState.selectedDayIdx = week.sessions.length - 1;
  queueSessionDelta(week, session);
  triggerRenderAll();
  showToast(`Added ${session.dayShort}`);
}

export function studioDuplicateDay(sessionIdx) {
  const week = getCurrentWeek();
  const src = week?.sessions?.[sessionIdx];
  if (!week || !src) return;
  pushUndoSnapshot(week, 'Duplicate Day');
  const now = Date.now();
  const copy = structuredClone(src);
  copy.id = `S_DUP_${now}`;
  copy.dayShort = `${src.dayShort} (Copy)`;
  copy.dayOrder = (Number(src.dayOrder) || sessionIdx + 1) + 0.5;
  copy.cardioDone = false;
  copy.deletedAtMs = null;
  copy.updatedAtMs = now;
  copy.exercises = (copy.exercises || []).map((ex, i) => ({
    ...ex,
    id: `EX_DUP_${now}_${i}`,
    traineeNote: '',
    updatedAtMs: now,
    logs: makeLogs(ex.sets, ex.unit === 'BW' ? 0 : ex.load, ex.reps, ex.logs?.[0]?.rpe || 8.0)
  }));
  week.sessions.splice(sessionIdx + 1, 0, copy);
  week.sessions.forEach((s, i) => {
    const nextOrder = i + 1;
    if (s === copy || Number(s.dayOrder) !== nextOrder) {
      s.dayOrder = nextOrder;
      s.updatedAtMs = now;
      queueSessionDelta(week, s);
    }
  });
  studioState.selectedDayIdx = sessionIdx + 1;
  triggerRenderAll();
  showToast(`Duplicated ${src.dayShort}`);
}

export function studioDeleteDay(sessionIdx) {
  const week = getCurrentWeek();
  const target = week?.sessions?.[sessionIdx];
  if (!week || !target) return;
  const now = Date.now();
  if (studioState.deleteArmedSessionId !== target.id || now > studioState.deleteArmedUntil) {
    studioState.deleteArmedSessionId = target.id;
    studioState.deleteArmedUntil = now + 3500;
    renderCoachStudio();
    setTimeout(() => {
      if (studioState.deleteArmedSessionId === target.id && Date.now() >= studioState.deleteArmedUntil) {
        studioState.deleteArmedSessionId = null;
        renderCoachStudio();
      }
    }, 3600);
    return;
  }

  pushUndoSnapshot(week, `Delete ${target.dayShort}`);
  const removed = week.sessions.splice(sessionIdx, 1)[0];
  studioState.deleteArmedSessionId = null;
  studioState.deleteArmedUntil = 0;
  if (ctx.appState.selectedDayIndex >= week.sessions.length) {
    ctx.appState.selectedDayIndex = Math.max(0, week.sessions.length - 1);
  }
  studioState.selectedDayIdx = Math.max(0, Math.min(studioState.selectedDayIdx, week.sessions.length - 1));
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
  showToast(`Deleted ${removed.dayShort} (Undo available)`);
}

export function studioReorderDay(fromIdx, toIdx, hitLockedOnly = false) {
  handleReorderSessionFromUI(fromIdx, toIdx, hitLockedOnly);
}

export function studioMoveDayToWeekday(sessionIdx, targetDayOrder) {
  handleMoveSessionToWeekday(targetDayOrder, sessionIdx);
}

function syncStudioNextWeekStructure(week, session) {
  const res = propagateSessionStructureToNextWeek(ctx.appState?.weeks, week, session);
  if (res.changed) queueSessionDelta(res.nextWeek, res.targetSession);
  return res.changed;
}

export function studioCloneWeek(mode = 'best') {
  const current = getCurrentWeek();
  if (!current) return;
  const cloned = buildClonedWeekFromBestLogged(current, ctx.appState.weeks.length, mode === 'overload' ? 'overload' : 'best');

  ctx.appState.weeks.push(cloned);
  ctx.appState.selectedWeekId = cloned.id;
  ctx.appState.selectedDayIndex = 0;
  studioState.selectedDayIdx = 0;
  persistNavState(true);
  saveStateLocal(true);
  cloned.sessions.forEach((s) => queueSessionDelta(cloned, s));
  triggerRenderAll();
  showToast(mode === 'overload' ? `Cloned Week ${cloned.weekNumber} (+2.5kg)` : `Cloned Week ${cloned.weekNumber} (best logged)`);
}

export function studioUndo() {
  const snap = studioState.undoStack.pop();
  if (!snap) return;
  const week = ctx.appState?.weeks?.find((w) => w.id === snap.weekId) || getCurrentWeek();
  if (!week) return;

  const now = Date.now();
  const prevById = new Map((week.sessions || []).map((s) => [s.id, s]));
  const restoredIds = new Set((snap.sessions || []).map((s) => s.id));

  week.sessions = structuredClone(snap.sessions).map((s) => ({
    ...s,
    deletedAtMs: null,
    updatedAtMs: now
  }));
  saveStateLocal(true);

  week.sessions.forEach((s) => queueSessionDelta(week, s));
  // Soft-delete any session that only existed after the snapshot
  prevById.forEach((s, id) => {
    if (!restoredIds.has(id) && ctx.syncEngine) {
      const del = { ...s, deletedAtMs: now, updatedAtMs: now };
      ctx.syncEngine.queueDelta('session', `${week.id}::${id}`, ctx.activeClientId, {
        week: { id: week.id, weekNumber: week.weekNumber, label: week.label, blockName: week.blockName },
        session: del,
        updatedAtMs: now
      });
    }
  });

  triggerRenderAll();
  showToast(`Undid: ${snap.label || 'last edit'}`);
}

export function studioQuickAddFromLibrary(code, targetSessionIdx, insertIdx) {
  const week = getCurrentWeek();
  if (!week || !week.sessions?.length) {
    showToast('Add a session day first');
    return;
  }
  const sIdx = Number.isFinite(targetSessionIdx) ? targetSessionIdx : studioState.selectedDayIdx;
  const session = week.sessions[sIdx] || week.sessions[0];
  if (!session) return;
  const item = getAllLib().find((i) => i.code === code);
  if (!item) return;

  pushUndoSnapshot(week, `Add ${item.name}`);
  const exObj = buildLibraryEx(item);
  if (!Array.isArray(session.exercises)) session.exercises = [];
  if (Number.isFinite(insertIdx) && insertIdx >= 0 && insertIdx <= session.exercises.length) {
    session.exercises.splice(insertIdx, 0, exObj);
  } else {
    session.exercises.push(exObj);
  }
  session.isBlankSession = false;
  studioState.selectedDayIdx = week.sessions.indexOf(session);
  queueSessionDelta(week, session);
  const synced = syncStudioNextWeekStructure(week, session);
  triggerRenderAll();
  showToast(`Added ${exObj.name} to ${session.dayShort}${synced ? ' • Synced next wk' : ''}`);
}

export function studioUpdateDayField(sessionIdx, field, rawVal) {
  const week = getCurrentWeek();
  const session = week?.sessions?.[sessionIdx];
  if (!week || !session) return;
  if (!['dayShort', 'title', 'focus', 'cardio'].includes(field)) return;
  pushUndoSnapshot(week, 'Edit Day', `day_${session.id}_${field}`);
  session[field] = String(rawVal ?? '');
  session.updatedAtMs = Date.now();
  queueSessionDelta(week, session);
  updateLiveInspectorAndDayBadge(sessionIdx);
}

export function studioUpdateExerciseField(sessionIdx, exIdx, field, rawVal) {
  const week = getCurrentWeek();
  const session = week?.sessions?.[sessionIdx];
  const ex = session?.exercises?.[exIdx];
  if (!week || !session || !ex) return;

  const isDiscrete = field === 'plusSet' || field === 'unit' || field === 'target' || field === 'resistanceProfile';
  pushUndoSnapshot(week, `Edit ${ex.name}`, isDiscrete ? '' : `ex_${ex.id}_${field}`);

  const now = Date.now();
  if (!Array.isArray(ex.logs)) ex.logs = makeLogs(ex.sets || 3, ex.load || 0, ex.reps || 10, ex.isMobility ? 6.0 : 8.0);

  if (field === 'name') {
    ex.name = String(rawVal ?? '').toUpperCase();
  } else if (field === 'target') {
    ex.target = String(rawVal || 'GLUTE');
    ex.isMobility = ex.target === 'MOBILITY';
  } else if (field === 'resistanceProfile') {
    ex.resistanceProfile = String(rawVal || '');
  } else if (field === 'note') {
    ex.note = String(rawVal ?? '');
  } else if (field === 'plusSet') {
    ex.plusSet = rawVal === true || rawVal === 'true';
  } else if (field === 'sets') {
    const parsed = parseInt(rawVal, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const targetSets = Math.max(1, Math.min(12, parsed));
    if (targetSets > ex.logs.length) {
      const last = ex.logs[ex.logs.length - 1] || { load: ex.unit === 'BW' ? 0 : ex.load, reps: ex.reps, rpe: 8 };
      while (ex.logs.length < targetSets) {
        ex.logs.push({
          set: ex.logs.length + 1,
          load: ex.unit === 'BW' ? 0 : (Number(last.load) || Number(ex.load) || 0),
          reps: Number(last.reps) || Number(ex.reps) || 10,
          rpe: Number(last.rpe) || 8.0,
          done: false,
          updatedAtMs: now
        });
      }
    } else if (targetSets < ex.logs.length) {
      for (let i = ex.logs.length - 1; i >= 0 && ex.logs.length > targetSets; i--) {
        if (!ex.logs[i].done) ex.logs.splice(i, 1);
      }
    }
    ex.logs.forEach((l, i) => { l.set = i + 1; });
    ex.sets = ex.logs.length;
  } else if (field === 'reps') {
    const parsed = parseInt(rawVal, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    const val = Math.max(1, Math.min(50, parsed));
    ex.reps = val;
    ex.initialReps = val;
    ex.logs.forEach((l) => { if (!l.done) { l.reps = val; l.updatedAtMs = now; } });
  } else if (field === 'load') {
    const parsed = parseFloat(String(rawVal).replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const val = Math.round(parsed * 10) / 10;
    ex.load = val;
    ex.initialLoad = val;
    ex.logs.forEach((l) => { if (!l.done) { l.load = val; l.updatedAtMs = now; } });
  } else if (field === 'unit') {
    ex.unit = rawVal === 'BW' ? 'BW' : 'kg';
    if (ex.unit === 'BW') {
      ex.load = 0;
      ex.initialLoad = 0;
      ex.logs.forEach((l) => { if (!l.done) { l.load = 0; l.updatedAtMs = now; } });
    }
  } else if (field === 'rpe') {
    const parsed = parseFloat(String(rawVal).replace(',', '.'));
    if (!Number.isFinite(parsed)) return;
    const val = Math.min(10, Math.max(5, Math.round(parsed * 2) / 2));
    ex.logs.forEach((l) => { if (!l.done) { l.rpe = val; l.updatedAtMs = now; } });
  } else {
    return;
  }

  ex.updatedAtMs = now;
  session.updatedAtMs = now;
  queueSessionDelta(week, session);
  if (['name', 'sets', 'reps', 'load', 'unit', 'plusSet', 'target', 'resistanceProfile', 'note'].includes(field)) {
    syncStudioNextWeekStructure(week, session);
  }

  if (field === 'plusSet' || field === 'unit') {
    renderCoachStudio();
  } else {
    // Keep active input focus intact — update only Inspector + day set badge!
    updateLiveInspectorAndDayBadge(sessionIdx);
  }
}

export function studioDuplicateExercise(sessionIdx, exIdx) {
  const week = getCurrentWeek();
  const session = week?.sessions?.[sessionIdx];
  const src = session?.exercises?.[exIdx];
  if (!week || !session || !src) return;
  pushUndoSnapshot(week, `Duplicate ${src.name}`);
  const now = Date.now();
  const copy = structuredClone(src);
  copy.id = `EX_DUP_${now}_${Math.random().toString(36).slice(2, 5)}`;
  copy.traineeNote = '';
  copy.updatedAtMs = now;
  copy.logs = makeLogs(copy.sets, copy.unit === 'BW' ? 0 : copy.load, copy.reps, copy.logs?.[0]?.rpe || 8.0);
  session.exercises.splice(exIdx + 1, 0, copy);
  queueSessionDelta(week, session);
  syncStudioNextWeekStructure(week, session);
  triggerRenderAll();
}

export function studioDeleteExercise(sessionIdx, exIdx) {
  const week = getCurrentWeek();
  const session = week?.sessions?.[sessionIdx];
  const removed = session?.exercises?.[exIdx];
  if (!week || !session || !removed) return;
  pushUndoSnapshot(week, `Delete ${removed.name}`);
  softDeleteE1RMEntry(`${week.id}__${removed.id}`);
  session.exercises.splice(exIdx, 1);
  if (session.exercises.length === 0) session.isBlankSession = true;
  queueSessionDelta(week, session);
  const synced = syncStudioNextWeekStructure(week, session);
  triggerRenderAll();
  showToast(`Removed ${removed.name}${synced ? ' • Synced next wk' : ' (Undo available)'}`);
}

export function studioMoveExercise({ fromSessionIdx, fromExIdx, toSessionIdx, toExIdx }) {
  const week = getCurrentWeek();
  const fromSession = week?.sessions?.[fromSessionIdx];
  const toSession = week?.sessions?.[toSessionIdx];
  if (!week || !fromSession || !toSession) return;
  const ex = fromSession.exercises?.[fromExIdx];
  if (!ex) return;

  pushUndoSnapshot(week, `Move ${ex.name}`);
  fromSession.exercises.splice(fromExIdx, 1);
  const clampedIdx = Math.max(0, Math.min(toSession.exercises.length, Number(toExIdx) || 0));
  toSession.exercises.splice(clampedIdx, 0, ex);
  toSession.isBlankSession = false;
  if (fromSession.exercises.length === 0) fromSession.isBlankSession = true;

  const now = Date.now();
  ex.updatedAtMs = now;
  fromSession.updatedAtMs = now;
  toSession.updatedAtMs = now;
  studioState.selectedDayIdx = toSessionIdx;

  queueSessionDelta(week, fromSession);
  syncStudioNextWeekStructure(week, fromSession);
  if (toSession !== fromSession) {
    queueSessionDelta(week, toSession);
    syncStudioNextWeekStructure(week, toSession);
  }
  triggerRenderAll();
}

// Keyboard Ctrl+Z / Cmd+Z Undo when Studio is visible and user is not editing text inside an input
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
    if (ctx.appState?.activeTab !== 'PLANNER') return;
    if (!isDesktopViewport() || getPlannerDesktopMode() !== 'studio') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (studioState.undoStack.length === 0) return;
    e.preventDefault();
    studioUndo();
  });
}
