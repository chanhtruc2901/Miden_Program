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
import { fetchExerciseLibrary } from '../../services/sheetsBridge.js';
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
import { softDeleteE1RMEntry } from '../workout/workoutView.js';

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
  setTxt('addTabLibraryBtn', `📚 Library (${totalLabel})`);
  if (loaded) {
    setTxt('libTypeRESISTANCE', `Resistance (${res})`);
    setTxt('libTypeMOBILITY', `Mobility (${mob})`);
    setTxt('libTypeCONDITIONING', `Conditioning (${con})`);
    setTxt('libTypePLYO', `Plyo (${ply})`);
  }
}

export async function refreshRemoteLibraryInBackground(query = '') {
  const url = ctx.sheetConfig?.webAppUrl;
  if (!url || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { ok: false };
  try {
    const res = await fetchExerciseLibrary({ webAppUrl: url, query });
    if (res && res.ok && Array.isArray(res.library) && res.library.length > 0) {
      if (query) {
        const byCode = new Map(ctx.remoteLibraryCache.map((i) => [String(i.code || '').toUpperCase(), i]));
        res.library.forEach((item) => {
          if (item && item.code) byCode.set(String(item.code).toUpperCase(), item);
        });
        ctx.remoteLibraryCache = Array.from(byCode.values());
      } else {
        ctx.remoteLibraryCache = res.library;
      }
      await idbStore.saveRemoteLibrary(ctx.remoteLibraryCache);
      populateExerciseDatalist();
      updateLibraryCountsUI();
      const modal = document.getElementById('addExerciseModal');
      if (modal && !modal.classList.contains('hidden') && addModalMode === 'LIBRARY') {
        renderLibraryPicker();
      }
      return { ok: true, count: res.library.length };
    }
    return { ok: false };
  } catch {
    return { ok: false };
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
    titleEl.textContent = '🔄 Swap Exercise';
    subEl.textContent = targetEx ? `Replacing: ${targetEx.name}` : 'Pick a new exercise from library or add custom';
    if (manualBtn) manualBtn.textContent = 'Swap to this exercise';
  } else {
    titleEl.textContent = byMi ? `✨ ${name} Bonus Exercise / Note` : 'Add Exercise to Session';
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
  document.getElementById('addExerciseModal').classList.remove('hidden');

  if (!isBaseLibraryLoaded()) {
    const listEl = document.getElementById('libPickerList');
    if (listEl) {
      listEl.innerHTML = '<div style="padding:18px;text-align:center;color:var(--cocoa);font-size:12px;font-weight:700;">Loading Movement Science Library (238 exercises)...</div>';
    }
    ensureExerciseLibraryLoaded().then(() => {
      populateExerciseDatalist();
      updateLibraryCountsUI();
      if (addModalMode === 'LIBRARY') renderLibraryPicker();
    }).catch(() => {
      if (listEl) listEl.innerHTML = '<div style="padding:18px;text-align:center;color:var(--danger);font-size:12px;">Could not load exercise library.</div>';
    });
  }
}

export function closeAddExerciseModal() {
  document.getElementById('addExerciseModal').classList.add('hidden');
  swapTargetExId = null;
  libSelectedCodes.clear();
}

export function switchAddModalTab(tab) {
  addModalMode = tab === 'MANUAL' ? 'MANUAL' : 'LIBRARY';
  document.getElementById('addTabLibraryBtn')?.classList.toggle('active', addModalMode === 'LIBRARY');
  document.getElementById('addTabManualBtn')?.classList.toggle('active', addModalMode === 'MANUAL');
  document.getElementById('addPaneLibrary')?.classList.toggle('hidden', addModalMode !== 'LIBRARY');
  document.getElementById('addPaneManual')?.classList.toggle('hidden', addModalMode !== 'MANUAL');
  if (addModalMode === 'LIBRARY' && isBaseLibraryLoaded()) renderLibraryPicker();
}

export function setLibTypeFilter(type, skipRender = false) {
  libFilterType = type || 'ALL';
  ['ALL', 'RESISTANCE', 'MOBILITY', 'CONDITIONING', 'PLYO', 'CUSTOM'].forEach((t) => {
    document.getElementById(`libType${t}`)?.classList.toggle('active', libFilterType === t);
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
    if (ctx.sheetConfig?.webAppUrl && navigator.onLine !== false && libActiveQuery.trim().length >= 2) {
      refreshRemoteLibraryInBackground(libActiveQuery.trim());
    }
  }, 350);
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
      <div style="padding:18px 12px;text-align:center;border:1px dashed var(--honey);border-radius:14px;background:var(--ivory);">
        <p style="margin:0;font-size:13px;font-weight:800;color:var(--mocha);">No matching exercises found</p>
        <p style="margin:4px 0 0;font-size:11px;color:var(--cocoa);">Try different keywords or switch to the "✍️ Custom" tab.</p>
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
      ? `<button type="button" onclick="applySwapWithLibraryItem('${safeCode}')" class="btn-soft" style="padding:6px 10px;font-size:11px;flex-shrink:0;">🔄 Swap</button>`
      : `<input type="checkbox" ${isSel ? 'checked' : ''} onchange="toggleLibSelect('${safeCode}')" aria-label="Select ${escapeHtml(item.name)}" style="width:20px;height:20px;accent-color:var(--mocha);flex-shrink:0;cursor:pointer;">`;

    return `
      <div class="lib-item ${isSel ? 'selected' : ''}">
        <div class="lib-item-top">
          <div onclick="${isSwap ? `applySwapWithLibraryItem('${safeCode}')` : `toggleLibSelect('${safeCode}')`}" class="min-w-0" style="flex:1;cursor:pointer;">
            <div class="tag-row" style="margin-bottom:3px;">
              <span class="tag tag-code">${safeCode}</span>
              ${isMob ? '<span class="tag tag-mob">MOBILITY</span>' : ''}
              ${isCon ? '<span class="tag tag-con">COND</span>' : ''}
              ${isPly ? '<span class="tag tag-ply">PLYO</span>' : ''}
              ${item.phase ? `<span class="tag">${escapeHtml(item.phase)}</span>` : ''}
              ${item.isCustom ? '<span class="tag tag-mi">CUSTOM</span>' : ''}
            </div>
            <div style="font-size:13px;font-weight:800;color:var(--mocha);line-height:1.25;">${escapeHtml(item.name)}</div>
            <div style="font-size:11px;color:var(--cocoa);margin-top:2px;">${escapeHtml(subText)}${item.syn1 && item.syn1 !== 'None' ? ` • ${escapeHtml(item.syn1)}` : ''}</div>
          </div>
          ${actionCtrl}
        </div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
          ${(item.cue || item.bio) ? `<button type="button" onclick="toggleLibCue('${safeCode}')" style="background:none;border:none;padding:0;font-size:11px;font-weight:800;color:var(--tan);cursor:pointer;">${isExpanded ? '▾ Hide Cue' : '▸ 💡 Cues & Biomechanics'}</button>` : ''}
          ${item.isCustom ? `<button type="button" onclick="deleteCustomLibraryItem('${safeCode}')" style="background:none;border:none;padding:0;font-size:11px;font-weight:700;color:var(--danger);cursor:pointer;margin-left:auto;">🗑 Delete custom</button>` : ''}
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
  showToast(`✅ Added ${added.length} exercise${added.length > 1 ? 's' : ''} from library!`);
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
  showToast(`🔄 Swapped to ${newEx.name}!`);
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
      showToast(`🔄 Swapped to ${nameRaw}!`);
      return;
    }
  }

  session.exercises.push(newExObj);
  session.isBlankSession = false;
  queueSessionDelta(week, session);
  closeAddExerciseModal();
  triggerRenderAll();
  showToast(`Added ${nameRaw} to session!`);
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
        <div class="stat-val">${c.planned}${c.target ? `<span style="font-size:12px;font-weight:600;color:var(--cocoa);">/${c.target}</span>` : '<span style="font-size:12px;font-weight:600;color:var(--cocoa);"> sets</span>'}</div>
        <div class="stat-sub">Completed: <strong class="mono">${c.done}/${c.planned}</strong> (${donePct}%)</div>
        <div class="mini-bar-track" style="position:relative;">
          ${planPct > 0 ? `<div style="position:absolute;inset:0;width:${planPct}%;background:rgba(167,126,95,0.35);border-radius:999px;"></div>` : ''}
          <div class="mini-bar-fill ${c.done >= c.planned && c.planned > 0 ? 'sage' : ''}" style="position:relative;width:${donePct}%;"></div>
        </div>
      </div>
    `;
  }).join('');

  const mobPillHtml = vol.mobility > 0
    ? `<div style="margin-top:10px;padding:8px 11px;border-radius:12px;background:var(--sage-bg);border:1px solid rgba(46,107,78,0.22);font-size:11px;font-weight:800;color:var(--sage);">🧘 Mobility / Warm-up: <span class="mono">${vol.mobilityDone}/${vol.mobility}</span> sets (excluded from Hypertrophy Volume)</div>`
    : '';

  const maxSets = Math.max(30, ...ctx.appState.weeks.map((w) => {
    const v = computeWeekVolume(w);
    return Math.max(v.glute, v.back);
  }));

  document.getElementById('crossWeekVolumeChart').innerHTML = mobPillHtml + `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-top:14px;font-size:11px;font-weight:700;color:var(--cocoa);">
      <span>Week-over-Week Volume</span>
      <span style="display:flex;gap:10px;">
        <span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--mocha);margin-right:4px;"></i>Glutes</span>
        <span><i style="display:inline-block;width:8px;height:8px;border-radius:2px;background:var(--tan);margin-right:4px;"></i>Back</span>
      </span>
    </div>
    <div class="cross-week-bars">
      ${ctx.appState.weeks.map((w) => {
        const v = computeWeekVolume(w);
        const gH = Math.max(8, Math.round((v.glute / maxSets) * 100));
        const bH = Math.max(8, Math.round((v.back / maxSets) * 100));
        const isCur = w.id === week.id;
        return `
          <div class="cw-col">
            <span class="mono" style="font-size:10px;font-weight:700;color:var(--mocha);">${v.glute}/${v.back}</span>
            <div class="cw-bar-wrap" style="${isCur ? 'border:1.5px solid var(--mocha);' : ''}">
              <div class="cw-bar-glute" style="height:${gH}%;"></div>
              <div class="cw-bar-back" style="height:${bH}%;"></div>
            </div>
            <span style="font-size:10px;font-weight:${isCur ? '800' : '600'};color:${isCur ? 'var(--mocha)' : 'var(--cocoa)'};">W${w.weekNumber || '?'}</span>
          </div>
        `;
      }).join('')}
    </div>
  `;

  const hasSaturday = week.sessions.some((s) => s.dayOrder === 6 || /^(Thứ 7|Sat)/i.test(s.dayShort || ''));
  document.getElementById('plannerAddSatBtn')?.classList.toggle('hidden', hasSaturday);

  document.getElementById('plannerSessionOverview').innerHTML = week.sessions.map((s, idx) => {
    const doneEx = s.exercises.filter((ex) => ex.logs && ex.logs.length > 0 && ex.logs.every((l) => l.done)).length;
    const isCustomSat = !!s.isCustomSaturday || s.dayOrder === 6;
    return `
      <div onclick="openSessionFromPlanner(${idx})" class="planner-session-row">
        <div class="min-w-0" style="flex:1;">
          <p style="margin:0;font-size:11px;font-weight:800;color:var(--tan);">${escapeHtml(s.dayShort)}</p>
          <p style="margin:2px 0 0;font-size:14px;font-weight:800;color:var(--mocha);">${escapeHtml(s.title)}</p>
          <p class="truncate" style="margin:2px 0 0;font-size:11px;color:var(--cocoa);">${s.exercises.length > 0 ? s.exercises.map((e) => escapeHtml(e.name)).join(' • ') : 'No exercises yet'}</p>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          <span class="mono" style="font-size:11px;font-weight:800;padding:4px 9px;border-radius:999px;background:var(--white);border:1px solid var(--honey);color:var(--mocha);">${doneEx}/${s.exercises.length} done</span>
          ${isCustomSat ? `<button type="button" onclick="event.stopPropagation(); removeCustomSaturdaySession(${idx})" title="Remove Saturday session" style="width:28px;height:28px;border-radius:999px;background:var(--danger-bg);color:var(--danger);font-size:12px;font-weight:800;">✕</button>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

export function cloneCurrentWeekWithOverload() {
  const current = getCurrentWeek();
  if (!current) return;
  const now = Date.now();
  const nextNum = (current.weekNumber || ctx.appState.weeks.length) + 1;
  const cloned = structuredClone(current);
  cloned.id = `WEEK_CLONE_${now}`;
  cloned.weekNumber = nextNum;
  cloned.label = `${cloned.blockName || 'Block 2'} • Week ${nextNum} (Overload +2.5kg)`;

  cloned.sessions.forEach((s, sIdx) => {
    s.id = `S_${now}_${sIdx}`;
    s.cardioDone = false;
    s.updatedAtMs = now;
    s.deletedAtMs = null;
    s.dateLabel = `${s.dayShort} • ${cloned.blockName || 'Block 2'} • Week ${nextNum}`;
    s.exercises.forEach((ex, eIdx) => {
      ex.id = `EX_${now}_${sIdx}_${eIdx}`;
      ex.traineeNote = '';
      if (ex.unit === 'kg' && ex.load > 0) ex.load = Math.round((ex.load + 2.5) * 10) / 10;
      ex.logs = makeLogs(ex.sets, ex.load, ex.reps, 8.0);
    });
  });

  ctx.appState.weeks.push(cloned);
  ctx.appState.selectedWeekId = cloned.id;
  ctx.appState.selectedDayIndex = 0;
  persistNavState(true);
  saveStateLocal(true);
  cloned.sessions.forEach((s) => queueSessionDelta(cloned, s));
  triggerRenderAll();
  showToast(`Cloned to Week ${nextNum} (+2.5kg)!`);
}
