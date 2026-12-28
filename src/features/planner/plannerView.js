/**
 * Planner view & lazy-loaded 238-exercise Library V3 picker / swapper / custom exercise manager.
 * Custom exercises sync across devices via Supabase `custom_exercises` with soft-delete tombstones.
 */
import * as idbStore from '../../storage/idbStore.js';
import { EXERCISE_LIBRARY, PHANTOM_MUSCLE_NAMES, makeLogs } from '../../data/defaultProgram.js';
import {
  CLIENT_AUDIENCE_PRESETS,
  ensureExerciseLibraryLoaded,
  getLoadedBaseLibrary,
  isBaseLibraryLoaded,
  normalizeSearchText,
  isLibraryMobilityItem,
  isLibraryConditioningItem,
  isLibraryPlyoItem,
  mapLibraryGroupBucket,
  inferDefaultsFromLibraryItem,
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
  showToast,
  triggerRenderAll
} from '../../state/appContext.js';
import {
  getAdjacentWeek,
  isSessionCompleted,
  buildClonedWeekFromBestLogged
} from '../../services/programAdaptation.js';
import {
  softDeleteE1RMEntry,
  syncStructureToNextWeekWithUndo,
  handleReorderSessionFromUI
} from '../workout/workoutView.js';
import { renderCoachStudio, syncPlannerDesktopMode } from './coachStudio.js';
import { icon } from '../../ui/icons.js';
import { openModal, closeModal } from '../../ui/modalManager.js';
import { attachTouchLongPressReorder } from '../../ui/dragReorder.js';

let isAddingByMi = false;
let addModalMode = 'LIBRARY';
let swapTargetExId = null;
const libSelectedCodes = new Set();
const libExpandedCodes = new Set();
let libFilterType = 'ALL';
let libSearchDebounceTimer = null;
let libActiveQuery = '';

export function getAllLibraryItems() {
  return mergeLibraryLists(ctx.customLibrary, ctx.remoteLibraryCache, getLoadedBaseLibrary());
}

export function populateExerciseDatalist() {
  const dl = document.getElementById('exerciseLibraryList');
  if (!dl) return;
  const seen = new Set();
  const opts = [];
  getAllLibraryItems().forEach((item) => {
    const upper = String(item.name || '').trim().toUpperCase();
    if (!upper || seen.has(upper)) return;
    seen.add(upper);
    opts.push(`<option value="${escapeHtml(upper)}">${escapeHtml(item.code)} • ${escapeHtml(item.primary || item.target || '')}</option>`);
  });
  EXERCISE_LIBRARY.forEach((item) => {
    const upper = String(item.name || '').trim().toUpperCase();
    if (!upper || seen.has(upper)) return;
    seen.add(upper);
    opts.push(`<option value="${escapeHtml(upper)}">${escapeHtml(item.target)}</option>`);
  });
  dl.innerHTML = opts.join('');
}

export function updateLibraryCountsUI() {
  const all = getAllLibraryItems();
  const loaded = isBaseLibraryLoaded() || all.length > 0;
  let mob = 0; let con = 0; let ply = 0; let res = 0;
  all.forEach((item) => {
    if (isLibraryMobilityItem(item)) mob++;
    else if (isLibraryConditioningItem(item)) con++;
    else if (isLibraryPlyoItem(item)) ply++;
    else res++;
  });
  const setTxt = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  const totalLabel = loaded ? String(all.length) : '238';
  setTxt('toolbarLibraryLabel', `Browse Library (${totalLabel})`);
  setTxt('addTabLibraryBtn', `Library (${totalLabel})`);
  if (loaded) {
    setTxt('libTypeRESISTANCE', `Resistance (${res})`);
    setTxt('libTypeMOBILITY', `Mobility (${mob})`);
    setTxt('libTypeCONDITIONING', `Conditioning (${con})`);
    setTxt('libTypePLYO', `Plyo (${ply})`);
  }
}

export function autofillFromLibrary(val) {
  const upper = String(val || '').trim().toUpperCase();
  const legacy = EXERCISE_LIBRARY.find((i) => i.name === upper);
  if (legacy) {
    document.getElementById('newExTarget').value = legacy.target;
    document.getElementById('newExUnit').value = legacy.unit;
    const mobEl = document.getElementById('newExIsMobility');
    if (mobEl) mobEl.checked = legacy.target === 'MOBILITY';
    return;
  }
  const v3 = getAllLibraryItems().find((i) => String(i.name || '').trim().toUpperCase() === upper);
  if (v3) {
    const defs = inferDefaultsFromLibraryItem(v3);
    document.getElementById('newExTarget').value = defs.target;
    document.getElementById('newExUnit').value = defs.unit;
    document.getElementById('newExSets').value = defs.sets;
    document.getElementById('newExReps').value = defs.reps;
    document.getElementById('newExPlusSet').checked = defs.plusSet;
    const mobEl = document.getElementById('newExIsMobility');
    if (mobEl) mobEl.checked = defs.isMobility;
  }
}

export function openAddExerciseModal(byMi = false, initialTab = 'LIBRARY', swapExId = null) {
  isAddingByMi = !!byMi;
  swapTargetExId = swapExId || null;
  libSelectedCodes.clear();
  libExpandedCodes.clear();
  libFilterType = 'ALL';

  const name = clientName();
  const titleEl = document.getElementById('addModalTitle');
  const subEl = document.getElementById('addModalSubtitle');
  const manualBtn = document.getElementById('manualConfirmBtn');

  if (swapTargetExId) {
    const session = getCurrentSession();
    const targetEx = session && session.exercises.find((e) => e.id === swapTargetExId);
    titleEl.textContent = 'Swap Exercise';
    subEl.textContent = targetEx ? `Replacing: ${targetEx.name}` : 'Pick a new exercise from library or add custom';
    if (manualBtn) manualBtn.textContent = 'Swap to this exercise';
  } else {
    titleEl.textContent = byMi ? `${name} Bonus Exercise / Note` : 'Add Exercise to Session';
    subEl.textContent = byMi
      ? `Tagged as ADDED BY ${name.toUpperCase()} and auto-counted in Volume`
      : 'Pick from 238 Movement Science exercises or add custom';
    if (manualBtn) manualBtn.textContent = "Add to Today's Session";
  }

  document.getElementById('libSearchInput').value = '';
  document.getElementById('libGroupFilter').value = 'ALL';
  document.getElementById('libPhasePresetFilter').value = 'ALL';
  document.getElementById('libBatchPreset').value = 'AUTO';
  document.getElementById('newExName').value = '';
  document.getElementById('newExNote').value = '';
  document.getElementById('newExIsMobility').checked = false;
  document.getElementById('newExSaveToLib').checked = false;

  setLibTypeFilter('ALL', true);
  switchAddModalTab(initialTab || 'LIBRARY');
  openModal('addExerciseModal');

  if (!isBaseLibraryLoaded()) {
    const listEl = document.getElementById('libPickerList');
    if (listEl) {
      listEl.innerHTML = '<div class="empty-state-card"><p class="empty-state-sub">Loading Movement Science Library (238 exercises)…</p></div>';
    }
    ensureExerciseLibraryLoaded().then(() => {
      populateExerciseDatalist();
      updateLibraryCountsUI();
      if (addModalMode === 'LIBRARY') renderLibraryPicker();
    }).catch(() => {
      if (listEl) listEl.innerHTML = '<div class="empty-state-card"><p class="empty-state-sub" style="color:var(--danger);">Could not load exercise library.</p></div>';
    });
  }
}

export function closeAddExerciseModal() {
  closeModal('addExerciseModal');
  swapTargetExId = null;
  libSelectedCodes.clear();
}

export function switchAddModalTab(tab) {
  addModalMode = tab === 'MANUAL' ? 'MANUAL' : 'LIBRARY';
  const libBtn = document.getElementById('addTabLibraryBtn');
  const manBtn = document.getElementById('addTabManualBtn');
  libBtn?.classList.toggle('active', addModalMode === 'LIBRARY');
  manBtn?.classList.toggle('active', addModalMode === 'MANUAL');
  libBtn?.setAttribute('aria-selected', addModalMode === 'LIBRARY' ? 'true' : 'false');
  manBtn?.setAttribute('aria-selected', addModalMode === 'MANUAL' ? 'true' : 'false');
  document.getElementById('addPaneLibrary')?.classList.toggle('hidden', addModalMode !== 'LIBRARY');
  document.getElementById('addPaneManual')?.classList.toggle('hidden', addModalMode !== 'MANUAL');
  if (addModalMode === 'LIBRARY' && isBaseLibraryLoaded()) renderLibraryPicker();
}

export function setLibTypeFilter(type, skipRender = false) {
  libFilterType = type || 'ALL';
  ['ALL', 'RESISTANCE', 'MOBILITY', 'CONDITIONING', 'PLYO', 'CUSTOM'].forEach((t) => {
    const el = document.getElementById(`libType${t}`);
    el?.classList.toggle('active', libFilterType === t);
    el?.setAttribute('aria-pressed', libFilterType === t ? 'true' : 'false');
  });
  if (!skipRender) renderLibraryPicker();
}

function matchesPhaseFilter(phaseStr, filterVal) {
  const p = String(phaseStr || '');
  if (filterVal === 'PHASE_1') return p.includes('1');
  if (filterVal === 'PHASE_2') return p.includes('2') || /1[–-]3/.test(p);
  if (filterVal === 'PHASE_3') return p.includes('3');
  return true;
}

function getFilteredLibraryItems() {
  const qRaw = document.getElementById('libSearchInput')?.value || '';
  const grpVal = document.getElementById('libGroupFilter')?.value || 'ALL';
  const phVal = document.getElementById('libPhasePresetFilter')?.value || 'ALL';

  const qNorm = normalizeSearchText(qRaw);
  const qTokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
  let presetCodeSet = null;
  if (phVal.startsWith('PRESET:')) {
    const presetObj = CLIENT_AUDIENCE_PRESETS.find((pr) => pr.id === phVal.slice(7));
    presetCodeSet = presetObj ? new Set(presetObj.codes) : new Set();
  }

  return getAllLibraryItems().filter((item) => {
    const isMob = isLibraryMobilityItem(item);
    const isCon = !isMob && isLibraryConditioningItem(item);
    const isPly = !isMob && !isCon && isLibraryPlyoItem(item);
    if (libFilterType === 'MOBILITY' && !isMob) return false;
    if (libFilterType === 'CONDITIONING' && !isCon) return false;
    if (libFilterType === 'PLYO' && !isPly) return false;
    if (libFilterType === 'RESISTANCE' && (isMob || isCon || isPly)) return false;
    if (libFilterType === 'CUSTOM' && !item.isCustom) return false;

    if (grpVal !== 'ALL' && mapLibraryGroupBucket(item) !== grpVal) return false;
    if (presetCodeSet && !presetCodeSet.has(item.code)) return false;
    if (phVal.startsWith('PHASE_') && !matchesPhaseFilter(item.phase, phVal)) return false;

    if (qTokens.length > 0) {
      const hay = normalizeSearchText([
        item.code, item.name, item.primary, item.syn1, item.syn2,
        item.group, item.goal, item.audience, item.bio, item.cue, item.kw
      ].join(' '));
      for (let i = 0; i < qTokens.length; i++) {
        if (!hay.includes(qTokens[i])) return false;
      }
    }
    return true;
  });
}

export function handleLibrarySearchInput(val) {
  libActiveQuery = String(val || '');
  clearTimeout(libSearchDebounceTimer);
  libSearchDebounceTimer = setTimeout(() => {
    renderLibraryPicker();
  }, 220);
}

export function renderLibraryPicker() {
  const listEl = document.getElementById('libPickerList');
  if (!listEl) return;
  updateLibraryCountsUI();
  const filtered = getFilteredLibraryItems();
  const isSwap = !!swapTargetExId;

  const countEl = document.getElementById('libResultCount');
  if (countEl) {
    countEl.textContent = `Showing ${filtered.length} exercises${!isSwap && libSelectedCodes.size > 0 ? ` • Selected ${libSelectedCodes.size}` : ''}`;
  }
  document.getElementById('libClearSelBtn')?.classList.toggle('hidden', isSwap || libSelectedCodes.size === 0);
  document.getElementById('libPickerFooter')?.classList.toggle('hidden', isSwap);

  const confirmBtn = document.getElementById('libConfirmAddBtn');
  if (confirmBtn && !isSwap) {
    const n = libSelectedCodes.size;
    confirmBtn.disabled = n === 0;
    confirmBtn.style.opacity = n === 0 ? '0.5' : '1';
    confirmBtn.textContent = n > 0 ? `+ Add ${n} exercise${n > 1 ? 's' : ''}` : 'Select exercises above';
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state-card" style="border:1px dashed var(--border-subtle);border-radius:14px;">
        <p class="empty-state-title">No matching exercises found</p>
        <p class="empty-state-sub">Try different keywords or switch to the Custom tab.</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered.map((item) => {
    const code = item.code;
    const isMob = isLibraryMobilityItem(item);
    const isCon = !isMob && isLibraryConditioningItem(item);
    const isPly = !isMob && !isCon && isLibraryPlyoItem(item);
    const isSel = !isSwap && libSelectedCodes.has(code);
    const isExpanded = libExpandedCodes.has(code);
    const subText = item.primary || item.target || item.group || '';
    const safeCode = escapeHtml(code);

    const actionCtrl = isSwap
      ? `<button type="button" onclick="applySwapWithLibraryItem('${safeCode}')" class="btn-soft" style="min-height:36px;padding:0 10px;font-size:11px;flex-shrink:0;">${icon('swap', 13)}<span>Swap</span></button>`
      : `<input type="checkbox" ${isSel ? 'checked' : ''} onchange="toggleLibSelect('${safeCode}')" aria-label="Select ${escapeHtml(item.name)}" class="check-input" style="cursor:pointer;">`;

    return `
      <div class="lib-item ${isSel ? 'selected' : ''}">
        <div class="lib-item-top">
          <div onclick="${isSwap ? `applySwapWithLibraryItem('${safeCode}')` : `toggleLibSelect('${safeCode}')`}" class="min-w-0 lib-item-body">
            <div class="tag-row" style="margin-bottom:3px;">
              <span class="tag tag-code">${safeCode}</span>
              ${isMob ? '<span class="tag tag-mob">MOBILITY</span>' : ''}
              ${isCon ? '<span class="tag tag-con">COND</span>' : ''}
              ${isPly ? '<span class="tag tag-ply">PLYO</span>' : ''}
              ${item.phase ? `<span class="tag">${escapeHtml(item.phase)}</span>` : ''}
              ${item.isCustom ? '<span class="tag tag-mi">CUSTOM</span>' : ''}
            </div>
            <div class="lib-item-title">${escapeHtml(item.name)}</div>
            <div class="lib-item-sub">${escapeHtml(subText)}${item.syn1 && item.syn1 !== 'None' ? ` • ${escapeHtml(item.syn1)}` : ''}</div>
          </div>
          ${actionCtrl}
        </div>
        <div class="lib-item-actions">
          ${(item.cue || item.bio) ? `<button type="button" onclick="toggleLibCue('${safeCode}')" class="lib-cue-btn">${isExpanded ? '▾ Hide Cues' : '▸ Cues &amp; Biomechanics'}</button>` : ''}
          ${item.isCustom ? `<button type="button" onclick="deleteCustomLibraryItem('${safeCode}')" class="lib-del-btn">Delete custom</button>` : ''}
        </div>
        ${isExpanded ? `
          <div class="lib-cue-detail">
            ${item.profile ? `<div><strong>Profile:</strong> ${escapeHtml(item.profile)}</div>` : ''}
            ${item.audience ? `<div><strong>Audience:</strong> ${escapeHtml(item.audience)}</div>` : ''}
            ${item.bio ? `<div style="margin-top:3px;"><strong>Biomechanics:</strong> ${escapeHtml(item.bio)}</div>` : ''}
            ${item.cue ? `<div style="margin-top:3px;">${escapeHtml(item.cue)}</div>` : ''}
          </div>
        ` : ''}
      </div>
    `;
  }).join('');
}

export function toggleLibSelect(code) {
  if (!code) return;
  if (libSelectedCodes.has(code)) libSelectedCodes.delete(code);
  else libSelectedCodes.add(code);
  renderLibraryPicker();
}

export function toggleLibCue(code) {
  if (!code) return;
  if (libExpandedCodes.has(code)) libExpandedCodes.delete(code);
  else libExpandedCodes.add(code);
  renderLibraryPicker();
}

export function clearLibSelection() {
  libSelectedCodes.clear();
  renderLibraryPicker();
}

function buildExerciseFromLibraryItem(item, batchPreset, byTrainee) {
  const defs = inferDefaultsFromLibraryItem(item);
  let { sets, reps, rest, plusSet, isMobility } = defs;
  if (batchPreset === '3x10') { sets = 3; reps = 10; rest = 90; plusSet = false; }
  else if (batchPreset === '3x8') { sets = 3; reps = 8; rest = 120; plusSet = true; }
  else if (batchPreset === '4x8') { sets = 4; reps = 8; rest = 90; plusSet = false; }
  else if (batchPreset === '2x10_MOB') { sets = 2; reps = 10; rest = 30; plusSet = false; isMobility = true; }

  const load = defs.unit === 'BW' ? 0 : defs.load;
  const uid = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: `EX_LIB_${uid}`,
    name: String(item.name || '').trim().toUpperCase(),
    target: isMobility ? 'MOBILITY' : defs.target,
    sets,
    reps,
    plusSet,
    load,
    unit: defs.unit,
    rest,
    note: '',
    traineeNote: '',
    addedByMi: !!byTrainee,
    libCode: item.code,
    isMobility,
    updatedAtMs: Date.now(),
    logs: makeLogs(sets, load, reps, isMobility ? 6.0 : 8.0)
  };
}

export function confirmAddSelectedFromLibrary() {
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session || libSelectedCodes.size === 0) return;
  const preset = document.getElementById('libBatchPreset')?.value || 'AUTO';
  const allMap = new Map(getAllLibraryItems().map((i) => [i.code, i]));
  const added = [];
  libSelectedCodes.forEach((code) => {
    const item = allMap.get(code);
    if (item) {
      const exObj = buildExerciseFromLibraryItem(item, preset, isAddingByMi);
      session.exercises.push(exObj);
      added.push(exObj);
    }
  });
  if (added.length === 0) return;
  session.isBlankSession = false;
  queueSessionDelta(week, session);
  closeAddExerciseModal();
  triggerRenderAll();
  syncStructureToNextWeekWithUndo(week, session, `Added ${added.length} exercise${added.length > 1 ? 's' : ''} from library`);
}

export function applySwapWithLibraryItem(code) {
  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session || !swapTargetExId) return;
  const idx = session.exercises.findIndex((e) => e.id === swapTargetExId);
  if (idx === -1) return;
  const item = getAllLibraryItems().find((i) => i.code === code);
  if (!item) return;

  const oldEx = session.exercises[idx];
  softDeleteE1RMEntry(`${week.id}__${oldEx.id}`);
  const preset = document.getElementById('libBatchPreset')?.value || 'AUTO';
  const newEx = buildExerciseFromLibraryItem(item, preset, !!oldEx.addedByMi);
  session.exercises[idx] = newEx;

  queueSessionDelta(week, session);
  closeAddExerciseModal();
  triggerRenderAll();
  syncStructureToNextWeekWithUndo(week, session, `Swapped to ${newEx.name}`);
}

export async function deleteCustomLibraryItem(code) {
  const now = Date.now();
  let deletedRecord = null;
  ctx.customLibrary = ctx.customLibrary.map((i) => {
    if (i.code === code) {
      deletedRecord = { ...i, deletedAtMs: now, updatedAtMs: now };
      return deletedRecord;
    }
    return i;
  });
  await idbStore.saveCustomExercises(ctx.customLibrary);
  if (deletedRecord && ctx.syncEngine) {
    ctx.syncEngine.queueDelta('custom_exercise', code, ctx.activeClientId, deletedRecord);
  }
  libSelectedCodes.delete(code);
  populateExerciseDatalist();
  renderLibraryPicker();
  showToast('Removed custom template from library');
}

export async function confirmAddExercise() {
  const nameRaw = document.getElementById('newExName').value.trim().toUpperCase();
  if (!nameRaw || PHANTOM_MUSCLE_NAMES.has(nameRaw)) {
    showToast('Please enter a valid exercise name');
    return;
  }
  const target = document.getElementById('newExTarget').value;
  const unit = document.getElementById('newExUnit').value;
  const sets = Math.max(1, Math.min(12, parseInt(document.getElementById('newExSets').value, 10) || 3));
  const reps = Math.max(1, Math.min(50, parseInt(document.getElementById('newExReps').value, 10) || 10));
  const load = unit === 'BW' ? 0 : (parseFloat(String(document.getElementById('newExLoad').value || '').replace(',', '.')) || 0);
  const plusSet = document.getElementById('newExPlusSet').checked;
  const note = document.getElementById('newExNote').value.trim();
  const isMobCheck = document.getElementById('newExIsMobility');
  const saveToLibCheck = document.getElementById('newExSaveToLib');

  const matchedV3 = findLibraryEntryInList({ name: nameRaw }, getAllLibraryItems());
  const isMobility = !!(isMobCheck && isMobCheck.checked) || target === 'MOBILITY' || (matchedV3 && isLibraryMobilityItem(matchedV3));
  const libMatch = EXERCISE_LIBRARY.find((i) => i.name === nameRaw);
  const rest = isMobility ? 30 : (libMatch ? libMatch.rest : (reps <= 5 ? 120 : 90));

  let customCode = '';
  if (saveToLibCheck && saveToLibCheck.checked) {
    const exists = getAllLibraryItems().some((i) => String(i.name || '').trim().toUpperCase() === nameRaw);
    if (!exists) {
      const now = Date.now();
      customCode = `CUS-${String(now).slice(-4)}`;
      const customItem = {
        code: customCode,
        group: isMobility ? 'Mobility – Custom' : 'Custom',
        groupBucket: isMobility ? 'MOB_OTHER' : 'LOWER_PULL',
        name: nameRaw,
        primary: target,
        target,
        unit,
        sets,
        reps,
        load,
        rest,
        plusSet,
        isMobility,
        isCustom: true,
        phase: 'Phase 1–3',
        cue: note,
        updatedAtMs: now,
        deletedAtMs: null
      };
      ctx.customLibrary.unshift(customItem);
      await idbStore.saveCustomExercises(ctx.customLibrary);
      if (ctx.syncEngine) {
        ctx.syncEngine.queueDelta('custom_exercise', customCode, ctx.activeClientId, customItem);
      }
      populateExerciseDatalist();
    }
  }

  const week = getCurrentWeek();
  const session = getCurrentSession();
  if (!week || !session) return;

  const newExObj = {
    id: `EX_CUSTOM_${Date.now()}`,
    name: nameRaw,
    target: isMobility ? 'MOBILITY' : target,
    sets,
    reps,
    plusSet,
    load,
    unit,
    rest,
    note,
    traineeNote: '',
    addedByMi: isAddingByMi,
    libCode: (matchedV3 && matchedV3.code) || customCode || '',
    isMobility,
    updatedAtMs: Date.now(),
    logs: makeLogs(sets, load, reps, isMobility ? 6.0 : 8.0)
  };

  if (swapTargetExId) {
    const idx = session.exercises.findIndex((e) => e.id === swapTargetExId);
    if (idx >= 0) {
      softDeleteE1RMEntry(`${week.id}__${swapTargetExId}`);
      newExObj.addedByMi = !!session.exercises[idx].addedByMi;
      session.exercises[idx] = newExObj;
      queueSessionDelta(week, session);
      closeAddExerciseModal();
      triggerRenderAll();
      syncStructureToNextWeekWithUndo(week, session, `Swapped to ${nameRaw}`);
      return;
    }
  }

  session.exercises.push(newExObj);
  session.isBlankSession = false;
  queueSessionDelta(week, session);
  closeAddExerciseModal();
  triggerRenderAll();
  syncStructureToNextWeekWithUndo(week, session, `Added ${nameRaw} to session`);
}

function computeWeekVolume(week) {
  let glute = 0; let gluteDone = 0;
  let back = 0; let backDone = 0;
  let quads = 0; let quadsDone = 0;
  let other = 0; let otherDone = 0;
  let mobility = 0; let mobilityDone = 0;

  (week.sessions || []).forEach((s) => {
    (s.exercises || []).forEach((ex) => {
      const logs = ex.logs || [];
      const planned = logs.length || ex.sets || 0;
      const done = logs.filter((l) => l.done).length;
      const t = (ex.target || '').toUpperCase();
      const isMob = !!ex.isMobility || /^MOB-/i.test(ex.libCode || '') || t.indexOf('MOBILITY') !== -1;
      if (isMob) { mobility += planned; mobilityDone += done; }
      else if (t.indexOf('GLUTE') !== -1) { glute += planned; gluteDone += done; }
      else if (t.indexOf('LAT') !== -1 || t.indexOf('BACK') !== -1 || t.indexOf('REAR') !== -1) { back += planned; backDone += done; }
      else if (t.indexOf('QUAD') !== -1) { quads += planned; quadsDone += done; }
      else { other += planned; otherDone += done; }
    });
  });
  return { glute, gluteDone, back, backDone, quads, quadsDone, other, otherDone, mobility, mobilityDone };
}

export function jumpToWeekFromChart(weekId) {
  if (!weekId || !ctx.appState?.weeks?.some((w) => w.id === weekId)) return;
  ctx.appState.selectedWeekId = weekId;
  ctx.appState.selectedDayIndex = 0;
  persistNavState(true);
  saveStateLocal(false);
  triggerRenderAll();
}

function buildTufteVolumeSvg(weeks, activeWeekId) {
  const maxSets = Math.max(15, ...weeks.map((w) => {
    const v = computeWeekVolume(w);
    return Math.max(v.glute, v.back);
  }));
  const W = 360;
  const H = 138;
  const padL = 28;
  const padR = 12;
  const padT = 22;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;
  const n = Math.max(1, weeks.length);
  const slotW = plotW / n;
  const barW = Math.max(8, Math.min(20, (slotW - 14) / 2));

  const slotsHtml = weeks.map((w, i) => {
    const v = computeWeekVolume(w);
    const isCur = w.id === activeWeekId;
    const gH = v.glute > 0 ? Math.max(2, (v.glute / maxSets) * plotH) : 0;
    const bH = v.back > 0 ? Math.max(2, (v.back / maxSets) * plotH) : 0;
    const cx = padL + slotW * i + slotW / 2;
    const gX = cx - barW - 1.5;
    const bX = cx + 1.5;
    const safeId = escapeHtml(w.id);

    const outlineW = Math.min(slotW - 6, barW * 2 + 12);
    const outlineX = cx - outlineW / 2;

    return `
      <g class="svg-week-btn" role="button" tabindex="0" aria-label="Jump to Week ${w.weekNumber || i + 1}: ${v.glute} glute sets, ${v.back} back sets" onclick="jumpToWeekFromChart('${safeId}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();jumpToWeekFromChart('${safeId}')}">
        ${isCur ? `<rect x="${outlineX.toFixed(1)}" y="${padT - 16}" width="${outlineW.toFixed(1)}" height="${plotH + 38}" rx="8" fill="var(--bg-surface-muted)" stroke="var(--accent)" stroke-width="1.35" />` : '<rect x="' + (padL + slotW * i).toFixed(1) + '" y="0" width="' + slotW.toFixed(1) + '" height="' + H + '" fill="transparent" />'}
        <text x="${cx.toFixed(1)}" y="${padT - 5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${v.glute}/${v.back}</text>
        ${gH > 0 ? `<rect x="${gX.toFixed(1)}" y="${(baseY - gH).toFixed(1)}" width="${barW.toFixed(1)}" height="${gH.toFixed(1)}" rx="3" fill="var(--accent)" />` : ''}
        ${bH > 0 ? `<rect x="${bX.toFixed(1)}" y="${(baseY - bH).toFixed(1)}" width="${barW.toFixed(1)}" height="${bH.toFixed(1)}" rx="3" fill="var(--chart-secondary)" />` : ''}
        <text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="10" font-weight="${isCur ? '800' : '600'}" fill="${isCur ? 'var(--text-primary)' : 'var(--text-muted)'}" font-family="var(--font-mono)">W${w.weekNumber || i + 1}</text>
      </g>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;height:auto;" role="img" aria-label="Week-over-Week Volume comparison for Glutes and Back">
      <title>Week-over-Week Volume</title>
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="var(--border-hairline)" stroke-width="0.75" stroke-dasharray="3 3" />
      <text x="${padL - 5}" y="${padT + 3}" text-anchor="end" font-size="9" fill="var(--text-muted)" font-family="var(--font-mono)">${maxSets}</text>
      <text x="${padL - 5}" y="${baseY + 3}" text-anchor="end" font-size="9" fill="var(--text-muted)" font-family="var(--font-mono)">0</text>
      <line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="var(--border-subtle)" stroke-width="1" />
      ${slotsHtml}
    </svg>
  `;
}

export function renderPlannerView() {
  const week = getCurrentWeek();
  if (!week) return;
  const badgeEl = document.getElementById('plannerWeekBadge');
  if (badgeEl) badgeEl.textContent = `${week.blockName || 'Block 1'} • Week ${week.weekNumber || 1}`;

  const vol = computeWeekVolume(week);
  const tGlute = week.targetGluteSets || 28;
  const tBack = week.targetBackSets || 20;

  const cards = [
    { label: 'Glutes', planned: vol.glute, done: vol.gluteDone, target: tGlute },
    { label: 'Back & Rear Delt', planned: vol.back, done: vol.backDone, target: tBack },
    { label: 'Quadriceps', planned: vol.quads, done: vol.quadsDone, target: null },
    { label: 'Chest & Core', planned: vol.other, done: vol.otherDone, target: null }
  ];

  document.getElementById('volumeStatsGrid').innerHTML = cards.map((c) => {
    const denom = c.target || Math.max(c.planned, 1);
    const planPct = c.target ? Math.min(100, Math.round((c.planned / denom) * 100)) : 0;
    const donePct = c.planned > 0 ? Math.min(100, Math.round((c.done / c.planned) * 100)) : 0;
    return `
      <div class="stat-box">
        <span class="eyebrow" style="font-size:10px;">${c.label}</span>
        <div class="stat-val">${c.planned}${c.target ? `<span class="stat-val-unit">/${c.target}</span>` : '<span class="stat-val-unit"> sets</span>'}</div>
        <div class="stat-sub">Completed: <strong class="mono">${c.done}/${c.planned}</strong> (${donePct}%)</div>
        <div class="mini-bar-track">
          ${planPct > 0 ? `<div class="mini-bar-planned" style="width:${planPct}%;"></div>` : ''}
          <div class="mini-bar-fill ${c.done >= c.planned && c.planned > 0 ? 'sage' : ''}" style="width:100%;transform:scaleX(${Math.max(0, Math.min(1, donePct / 100))});"></div>
        </div>
      </div>
    `;
  }).join('');

  const mobPillHtml = vol.mobility > 0
    ? `<div class="mob-pill-banner">${icon('activity', 14)}<span>Mobility / Warm-up: <strong class="mono">${vol.mobilityDone}/${vol.mobility}</strong> sets (excluded from hypertrophy)</span></div>`
    : '';

  document.getElementById('crossWeekVolumeChart').innerHTML = mobPillHtml + `
    <div class="tufte-chart-head">
      <span>Week-over-Week Volume (tap bar to jump)</span>
      <span class="tufte-legend">
        <span><i class="tufte-swatch primary"></i>Glutes</span>
        <span><i class="tufte-swatch secondary"></i>Back</span>
      </span>
    </div>
    ${buildTufteVolumeSvg(ctx.appState.weeks, week.id)}
  `;

  const hasSaturday = week.sessions.some((s) => s.dayOrder === 6 || /^(Thứ 7|Sat)/i.test(s.dayShort || ''));
  document.getElementById('plannerAddSatBtn')?.classList.toggle('hidden', hasSaturday);

  const nextWeekObj = getAdjacentWeek(ctx.appState?.weeks, week.id, 1);
  const applyOrderBtn = document.getElementById('plannerApplyOrderNextBtn');
  if (applyOrderBtn) {
    applyOrderBtn.classList.toggle('hidden', !nextWeekObj);
    if (nextWeekObj) applyOrderBtn.textContent = `Order → W${nextWeekObj.weekNumber || ''}`;
  }

  const overviewEl = document.getElementById('plannerSessionOverview');
  if (overviewEl) {
    overviewEl.innerHTML = week.sessions.map((s, idx) => {
      const doneEx = s.exercises.filter((ex) => ex.logs && ex.logs.length > 0 && ex.logs.every((l) => l.done)).length;
      const isCustomSat = !!s.isCustomSaturday || s.dayOrder === 6;
      const isLocked = isSessionCompleted(s);
      const dayOrderNum = Math.max(1, Math.min(7, Number(s.dayOrder) || (idx + 1)));
      const weekdayOpts = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((lbl, i) => {
        const ord = i + 1;
        const occ = (week.sessions || []).find((cand) => Number(cand.dayOrder) === ord && cand.id !== s.id);
        const occLocked = occ ? isSessionCompleted(occ) : false;
        const suffix = ord === dayOrderNum ? '' : (occLocked ? ' (Done)' : (occ ? ' (Swap)' : ''));
        return `<option value="${ord}" ${ord === dayOrderNum ? 'selected' : ''} ${occLocked && ord !== dayOrderNum ? 'disabled' : ''}>${lbl}${suffix}</option>`;
      }).join('');

      return `
        <div onclick="if(Date.now()>=Number(this.parentElement?.dataset?.suppressClickUntil||0)) openSessionFromPlanner(${idx})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openSessionFromPlanner(${idx})}" role="button" tabindex="0" class="planner-session-row ${isLocked ? 'is-locked-row' : ''}">
          <span class="drag-handle planner-drag-handle ${isLocked ? 'is-locked' : ''}" aria-hidden="true" title="${isLocked ? 'Completed session locked on date' : 'Hold or drag to reorder (dates stay fixed)'}">${icon('grip', 15)}</span>
          <div class="min-w-0" style="flex:1;">
            <p class="planner-row-day">${escapeHtml(s.dayShort)}${isLocked ? ' · Done' : ''}</p>
            <p class="planner-row-title">${escapeHtml(s.title)}</p>
            <p class="truncate planner-row-sub">${s.exercises.length > 0 ? s.exercises.map((e) => escapeHtml(e.name)).join(' • ') : 'No exercises yet'}</p>
          </div>
          <div class="planner-row-right">
            <select class="planner-day-move-select mono" aria-label="Move session to weekday" onclick="event.stopPropagation()" onchange="event.stopPropagation(); handleMoveSessionToWeekday(Number(this.value), ${idx})" ${isLocked ? 'disabled' : ''}>${weekdayOpts}</select>
            <span class="mono planner-done-pill">${doneEx}/${s.exercises.length}</span>
            ${isCustomSat ? `<button type="button" onclick="event.stopPropagation(); removeCustomSaturdaySession(${idx})" class="planner-del-sat-btn" aria-label="Remove Saturday session">${icon('x', 14)}</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    attachTouchLongPressReorder(overviewEl, {
      itemSelector: '.planner-session-row',
      handleSelector: '.drag-handle',
      ignoreSelector: 'button, select',
      scrollContainer: document.getElementById('appScroll'),
      onReorder: handleReorderSessionFromUI
    });
  }

  if (syncPlannerDesktopMode()) {
    renderCoachStudio();
  }
}

export function cloneCurrentWeekWithOverload() {
  const current = getCurrentWeek();
  if (!current) return;
  const cloned = buildClonedWeekFromBestLogged(current, ctx.appState.weeks.length, 'best');

  ctx.appState.weeks.push(cloned);
  ctx.appState.selectedWeekId = cloned.id;
  ctx.appState.selectedDayIndex = 0;
  persistNavState(true);
  saveStateLocal(true);
  cloned.sessions.forEach((s) => queueSessionDelta(cloned, s));
  triggerRenderAll();
  showToast(`Cloned Week ${cloned.weekNumber} from best logged sets!`);
}
