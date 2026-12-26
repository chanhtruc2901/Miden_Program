/**
 * Sync & Settings modal (100% English):
 * - Primary: Supabase Cloud Sync (URL, Anon Key, x-mitrack-token) + 1-tap Copy / Paste Config
 * - Secondary Tools: Google Sheets Bridge (Smart Scanner Import, Refresh Library V3, Export Report w/ Meal_Plan)
 * - Multi-client Switcher / Add / Edit / Delete
 * - Local Device Unified JSON Backup / Restore (v9 bundle + legacy v8 compatibility)
 */
import * as idbStore from '../../storage/idbStore.js';
import {
  isConfigured,
  encodeShareConfig,
  decodeShareConfig,
  testConnection
} from '../../services/supabaseClient.js';
import {
  DEFAULT_WEB_APP_URL,
  pullFromSheet,
  exportReportToSheet
} from '../../services/sheetsBridge.js';
import {
  sanitizeWeeksData,
  mergeCompletedLogs,
  mergeE1RMHistory,
  recomputeAllAnchorStats
} from '../../services/syncEngine.js';
import {
  defaultAnchorsForNewClient,
  buildBlankProgramState,
  cloneProgramForNewClient
} from '../../data/defaultProgram.js';
import * as nutritionEngine from '../nutrition/nutritionEngine.js';
import {
  ctx,
  DEFAULT_CLIENT_ID,
  escapeHtml,
  clientName,
  makeClientId,
  loadSheetConfigFor,
  saveSheetConfigFor,
  loadClientStateFor,
  finalizeLoadedState,
  snapshotActiveNav,
  resolveNavAfterWeeksReplace,
  persistNavState,
  saveStateLocal,
  showToast,
  triggerRenderAll
} from '../../state/appContext.js';
import { resetWorkoutEditState } from '../workout/workoutView.js';
import {
  refreshRemoteLibraryInBackground,
  populateExerciseDatalist,
  updateLibraryCountsUI
} from '../planner/plannerView.js';
import { openModal, closeModal } from '../../ui/modalManager.js';
import { syncThemeToggleUI } from '../../ui/theme.js';

export const APP_VERSION = 'v9.2';

let scannedWeeksDraft = null;
let scannedAnchorsDraft = null;
let scannedHistoryDraft = [];
let editingClientId = null;
let deleteClientArmedUntil = 0;

export function updateSyncStatusUI() {
  const dot = document.getElementById('syncDot');
  const headerLabel = document.getElementById('headerSyncLabel');
  const badge = document.getElementById('pendingSyncBadge');
  const completeBtn = document.getElementById('completeAndSyncBtn');
  const completeLabel = document.getElementById('completeAndSyncLabel');
  const statusEl = document.getElementById('supabaseStatusBadge');
  const detailEl = document.getElementById('lastSyncStatusText');

  const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  const supaCfg = idbStore.getSupabaseConfig();
  const supaReady = isConfigured(supaCfg);
  const syncStatus = ctx.syncEngine ? ctx.syncEngine.getStatus() : { isSyncing: false, pendingCount: 0, lastError: null };
  const pendingCount = syncStatus.pendingCount || 0;

  if (badge) {
    if (pendingCount > 0) {
      badge.textContent = String(pendingCount);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  if (completeBtn && completeLabel) {
    completeBtn.classList.toggle('is-dirty', pendingCount > 0);
    completeLabel.textContent = pendingCount > 0
      ? `Complete Workout & Sync (${pendingCount})`
      : 'Complete Workout & Sync';
  }

  if (!isOnline) {
    if (dot) dot.className = 'sync-dot offline';
    if (headerLabel) headerLabel.textContent = 'Offline';
    if (statusEl) {
      statusEl.textContent = 'Offline — queued safely on device';
      statusEl.className = 'settings-status-pill is-amber';
    }
    if (detailEl) detailEl.textContent = pendingCount > 0 ? `${pendingCount} change(s) queued offline` : 'Offline gym mode ready';
    return;
  }

  if (!supaReady) {
    if (dot) dot.className = 'sync-dot pending';
    if (headerLabel) headerLabel.textContent = 'Local';
    if (statusEl) {
      statusEl.textContent = 'Offline Local Mode (Not paired yet)';
      statusEl.className = 'settings-status-pill is-amber';
    }
    if (detailEl) detailEl.textContent = pendingCount > 0
      ? `${pendingCount} change(s) queued locally — paste Supabase config to sync`
      : 'Working locally — paste Supabase config anytime to sync both devices';
    return;
  }

  if (syncStatus.isSyncing) {
    if (dot) dot.className = 'sync-dot pending';
    if (headerLabel) headerLabel.textContent = 'Syncing';
    if (statusEl) {
      statusEl.textContent = 'Syncing with Supabase...';
      statusEl.className = 'settings-status-pill is-sage';
    }
    return;
  }

  if (syncStatus.lastError) {
    if (dot) dot.className = 'sync-dot offline';
    if (headerLabel) headerLabel.textContent = 'Retry';
    if (statusEl) {
      statusEl.textContent = 'Sync error — changes kept in Outbox';
      statusEl.className = 'settings-status-pill is-amber';
    }
    if (detailEl) detailEl.textContent = syncStatus.lastError;
    return;
  }

  if (pendingCount > 0) {
    if (dot) dot.className = 'sync-dot pending';
    if (headerLabel) headerLabel.textContent = 'Sync';
    if (statusEl) {
      statusEl.textContent = `Connected • ${pendingCount} pending`;
      statusEl.className = 'settings-status-pill is-sage';
    }
    if (detailEl) detailEl.textContent = `${pendingCount} change(s) ready to push`;
  } else {
    if (dot) dot.className = 'sync-dot';
    if (headerLabel) headerLabel.textContent = 'Cloud';
    if (statusEl) {
      statusEl.textContent = 'Connected to Supabase';
      statusEl.className = 'settings-status-pill is-sage';
    }
    if (detailEl) detailEl.textContent = supaCfg.lastSyncedAt ? `Synced at ${supaCfg.lastSyncedAt}` : 'Connected & up to date';
  }
}

export function openSheetSyncModal() {
  const supaCfg = idbStore.getSupabaseConfig();
  document.getElementById('supaUrlInput').value = supaCfg.url || '';
  document.getElementById('supaAnonKeyInput').value = supaCfg.anonKey || '';
  document.getElementById('supaTokenInput').value = supaCfg.token || '';
  document.getElementById('supaAutoSyncCheckbox').checked = supaCfg.autoSync !== false;

  document.getElementById('sheetWebAppUrl').value = ctx.sheetConfig?.webAppUrl || '';
  document.getElementById('sheetProgramTab').value = ctx.sheetConfig?.programTab || '';
  document.getElementById('sheetTargetTab').value = ctx.sheetConfig?.targetTab || '';
  document.getElementById('pasteConfigBox')?.classList.add('hidden');
  document.getElementById('pasteConfigInput').value = '';

  const clientEl = document.getElementById('syncModalClientText');
  if (clientEl) clientEl.textContent = `Active Profile: ${clientName()}`;
  const scannerEl = document.getElementById('smartScannerTitle');
  if (scannerEl) {
    const tabName = ctx.sheetConfig?.programTab || (ctx.activeClientId === DEFAULT_CLIENT_ID ? 'Macro 3 - 2026' : 'Enter program tab name');
    scannerEl.textContent = `Scan Program ("${tabName}")`;
  }
  const verEl = document.getElementById('appVersionBadge');
  if (verEl) verEl.textContent = `MiTrack ${APP_VERSION}`;
  updateSyncStatusUI();
  syncThemeToggleUI();
  openModal('sheetSyncModal');
}

export function closeSheetSyncModal() {
  closeModal('sheetSyncModal');
}

export async function saveAndTestSupabaseConfig() {
  const raw = {
    url: document.getElementById('supaUrlInput').value.trim(),
    anonKey: document.getElementById('supaAnonKeyInput').value.trim(),
    token: document.getElementById('supaTokenInput').value.trim(),
    autoSync: document.getElementById('supaAutoSyncCheckbox').checked
  };

  if (!raw.url && !raw.anonKey && !raw.token) {
    await idbStore.saveSupabaseConfig({ ...raw, lastSyncedAt: null, lastSyncedAtMs: 0 });
    updateSyncStatusUI();
    showToast('Switched to Offline Local Mode');
    return;
  }

  showToast('Testing Supabase connection...');
  const check = await testConnection(raw);
  if (!check.ok) {
    showToast(`⚠️ ${check.message}`);
    updateSyncStatusUI();
    return;
  }

  await idbStore.saveSupabaseConfig({ ...raw, lastSyncedAt: null, lastSyncedAtMs: 0 });
  if (ctx.syncEngine) {
    await ctx.syncEngine.queueFullClientSnapshot(
      ctx.activeClientId,
      clientName(),
      ctx.appState,
      nutritionEngine.loadConfig(ctx.activeClientId),
      idbStore.getNutritionLogs(ctx.activeClientId),
      idbStore.getCustomExercises(true)
    );
    const res = await ctx.syncEngine.syncNow({ clientId: ctx.activeClientId });
    if (res.ok) showToast('✅ Connected & synced with Supabase!');
    else showToast('Connected to Supabase (pending sync retry)');
  }
  updateSyncStatusUI();
}

export async function copySupabaseConfig() {
  const cfg = {
    url: document.getElementById('supaUrlInput').value.trim(),
    anonKey: document.getElementById('supaAnonKeyInput').value.trim(),
    token: document.getElementById('supaTokenInput').value.trim()
  };
  if (!isConfigured(cfg)) {
    showToast('Enter valid URL, Anon Key & App Token first');
    return;
  }
  const encoded = encodeShareConfig(cfg);
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(encoded);
      showToast('📋 Config copied! Send to the other device and tap Paste & Connect.');
      return;
    }
  } catch {}
  const box = document.getElementById('pasteConfigBox');
  const input = document.getElementById('pasteConfigInput');
  if (box && input) {
    box.classList.remove('hidden');
    input.value = encoded;
    input.select();
    showToast('Select and copy the config string below');
  }
}

export async function openPasteSupabaseConfig() {
  try {
    if (navigator.clipboard && navigator.clipboard.readText) {
      const text = await navigator.clipboard.readText();
      const decoded = decodeShareConfig(text);
      if (decoded) {
        document.getElementById('supaUrlInput').value = decoded.url;
        document.getElementById('supaAnonKeyInput').value = decoded.anonKey;
        document.getElementById('supaTokenInput').value = decoded.token;
        await saveAndTestSupabaseConfig();
        return;
      }
    }
  } catch {}
  const box = document.getElementById('pasteConfigBox');
  if (box) {
    box.classList.toggle('hidden');
    if (!box.classList.contains('hidden')) document.getElementById('pasteConfigInput')?.focus();
  }
}

export async function applyPastedSupabaseConfig() {
  const raw = document.getElementById('pasteConfigInput')?.value || '';
  const decoded = decodeShareConfig(raw);
  if (!decoded) {
    showToast('⚠️ Invalid MiTrack config string or JSON');
    return;
  }
  document.getElementById('supaUrlInput').value = decoded.url;
  document.getElementById('supaAnonKeyInput').value = decoded.anonKey;
  document.getElementById('supaTokenInput').value = decoded.token;
  document.getElementById('pasteConfigBox')?.classList.add('hidden');
  await saveAndTestSupabaseConfig();
}

export async function triggerSyncNow(notifyUser = true) {
  if (!ctx.syncEngine) return false;
  const supaCfg = idbStore.getSupabaseConfig();
  if (!isConfigured(supaCfg)) {
    if (notifyUser) showToast('Saved locally — paste Supabase config in Settings to sync');
    openSheetSyncModal();
    return false;
  }
  if (notifyUser) showToast('Syncing changes with Supabase...');
  const res = await ctx.syncEngine.syncNow({ clientId: ctx.activeClientId });
  if (res.ok) {
    if (notifyUser) showToast(`✅ Synced (${res.pushedCount || 0} delta update${res.pushedCount === 1 ? '' : 's'})!`);
    return true;
  }
  if (notifyUser) showToast(res.reason === 'offline' ? 'Offline — changes stay queued safely' : `⚠️ ${res.message || 'Sync error'}`);
  return false;
}

export async function saveSyncSettings() {
  const rawUrl = document.getElementById('sheetWebAppUrl').value.trim();
  const resolvedUrl = ctx.activeClientId === DEFAULT_CLIENT_ID ? (rawUrl || DEFAULT_WEB_APP_URL) : rawUrl;
  const cfg = {
    webAppUrl: resolvedUrl,
    programTab: document.getElementById('sheetProgramTab').value.trim(),
    targetTab: document.getElementById('sheetTargetTab').value.trim()
  };
  await saveSheetConfigFor(cfg, ctx.activeClientId);
  const scannerEl = document.getElementById('smartScannerTitle');
  if (scannerEl) scannerEl.textContent = `Scan Program ("${cfg.programTab || 'Macro 3 - 2026'}")`;
  showToast('Saved Google Sheets bridge settings');
}

function buildFlatWorkoutLogs(stateObj = ctx.appState, nameStr = clientName()) {
  const rows = [];
  (stateObj.weeks || []).forEach((w) => {
    (w.sessions || []).forEach((s) => {
      (s.exercises || []).forEach((ex) => {
        (ex.logs || []).forEach((l) => {
          if (l.done) {
            rows.push({
              week: w.label,
              day: s.dayShort,
              sessionTitle: s.title,
              exercise: ex.name,
              target: ex.target,
              set: l.set,
              load: l.load,
              unit: ex.unit,
              reps: l.reps,
              rpe: l.rpe,
              addedByMi: ex.addedByMi ? `Added by ${nameStr}` : 'Coach',
              note: ex.traineeNote || ex.note || ''
            });
          }
        });
      });
    });
  });
  return rows;
}

export async function refreshLibraryFromSheetBtn() {
  if (!ctx.sheetConfig?.webAppUrl) {
    showToast('Enter Google Apps Script Web App URL first');
    return;
  }
  showToast('Refreshing exercise library from Google Sheet...');
  const res = await refreshRemoteLibraryInBackground('');
  if (res.ok) showToast(`✅ Library updated (${res.count} exercises)!`);
  else showToast('⚠️ Could not reach exercise library on Google Sheet');
}

export async function exportReportToSheetBtn() {
  if (!ctx.sheetConfig?.webAppUrl) {
    showToast('Enter Google Apps Script Web App URL first');
    return;
  }
  try {
    showToast('Exporting Workout & Meal Plan report to Sheet...');
    const plan = nutritionEngine.getDailyPlan(ctx.activeClientId);
    const tabName = ctx.activeClientId === DEFAULT_CLIENT_ID ? 'Meal_Plan' : `Meal_Plan - ${clientName()}`;
    const mealPlanCells = nutritionEngine.buildMealPlanSheetCells(
      tabName, clientName(), plan.config, plan.bodyMetrics, plan.targets, plan.autoPortions, plan.rawMeals
    );
    const resp = await exportReportToSheet({
      webAppUrl: ctx.sheetConfig.webAppUrl,
      clientId: ctx.activeClientId,
      clientName: clientName(),
      appState: ctx.appState,
      flatLogs: buildFlatWorkoutLogs(),
      mealPlanCells,
      nutritionConfig: plan.config,
      nutritionLogs: idbStore.getNutritionLogs(ctx.activeClientId)
    });
    if (resp && resp.status === 'error') showToast(`⚠️ ${resp.message || 'Export error'}`);
    else showToast('✅ Exported Workout Logs & Meal Plan to Google Sheet!');
  } catch {
    showToast('⚠️ Could not export report to Google Sheet');
  }
}

export async function openSmartScanPreview() {
  if (!ctx.sheetConfig?.webAppUrl) {
    showToast('No Web App URL configured');
    return;
  }
  if (ctx.activeClientId !== DEFAULT_CLIENT_ID && !ctx.sheetConfig.programTab) {
    showToast(`⚠️ Enter ${clientName()}'s Program Tab and Save first`);
    return;
  }
  const tabLabel = ctx.sheetConfig.programTab || 'Macro 3 - 2026';
  try {
    showToast(`Scanning tab "${tabLabel}"...`);
    const result = await pullFromSheet({
      webAppUrl: ctx.sheetConfig.webAppUrl,
      clientId: ctx.activeClientId,
      defaultClientId: DEFAULT_CLIENT_ID,
      source: 'macro_sheet',
      programTab: ctx.sheetConfig.programTab,
      targetTab: ctx.sheetConfig.targetTab
    });
    if (result.status === 'ok' && Array.isArray(result.macroWeeks) && result.macroWeeks.length > 0) {
      const cleanWeeks = sanitizeWeeksData(result.macroWeeks);
      cleanWeeks.forEach((w) => w.sessions.forEach((s) => s.exercises.forEach((ex) => { ex._selected = true; })));
      scannedWeeksDraft = cleanWeeks;
      scannedAnchorsDraft = result.scannedAnchors || null;
      scannedHistoryDraft = Array.isArray(result.e1rmHistory) ? result.e1rmHistory : [];

      const totalEx = cleanWeeks.reduce((acc, w) => acc + w.sessions.reduce((a2, s) => a2 + s.exercises.length, 0), 0);
      document.getElementById('scanSummaryText').textContent = `Filtered ${cleanWeeks.length} weeks • ${totalEx} valid exercises`;
      renderSmartScanPreviewList();
      document.getElementById('smartScanPreviewBox').classList.remove('hidden');
      showToast('✅ Scan complete! Tap Apply to import.');
    } else {
      showToast(`⚠️ No valid exercises found in tab "${tabLabel}"`);
    }
  } catch {
    showToast(`⚠️ Connection error while scanning "${tabLabel}"`);
  }
}

function renderSmartScanPreviewList() {
  if (!scannedWeeksDraft) return;
  const targetLabel = ctx.sheetConfig?.targetTab || (ctx.activeClientId === DEFAULT_CLIENT_ID ? 'Target load MIDEN' : 'Target load');
  const anchorHtml = scannedAnchorsDraft ? `
    <div class="scan-anchor-box">
      <strong class="note-strong">Anchor 1RM (${escapeHtml(targetLabel)}):</strong>
      <div style="margin-top:2px;">${Object.keys(scannedAnchorsDraft).map((k) => `${k}: <b>${scannedAnchorsDraft[k].anchor}kg</b>`).join(' • ')}</div>
    </div>
  ` : '';

  document.getElementById('scanPreviewList').innerHTML = anchorHtml + scannedWeeksDraft.map((w, wIdx) => `
    <div class="scan-week-card stack-sm">
      <div class="card-header-row">
        <span class="settings-card-title">${escapeHtml(w.label)}</span>
        <span class="mono" style="font-size:11px;color:var(--text-secondary);flex-shrink:0;">${w.sessions.length} sessions</span>
      </div>
      ${w.sessions.map((s, sIdx) => `
        <div class="scan-session-block">
          <div class="scan-session-title">${escapeHtml(s.dayShort)} — ${escapeHtml(s.title)}</div>
          <div style="display:flex;flex-direction:column;gap:4px;">
            ${s.exercises.map((ex, eIdx) => `
              <label class="scan-ex-row ${ex._selected ? '' : 'is-unselected'}">
                <span style="display:flex;align-items:center;gap:6px;min-width:0;">
                  <input type="checkbox" ${ex._selected ? 'checked' : ''} onchange="toggleScannedExercise(${wIdx},${sIdx},${eIdx})" class="check-input-sm">
                  <span class="truncate" style="font-weight:700;color:var(--text-primary);">${escapeHtml(ex.name)}</span>
                </span>
                <span class="mono" style="font-weight:700;color:var(--text-secondary);flex-shrink:0;">${ex.sets}×${ex.reps}${ex.plusSet ? '+' : ''} @ ${ex.unit === 'BW' ? 'BW' : `${ex.load}kg`}</span>
              </label>
            `).join('')}
          </div>
        </div>
      `).join('')}
    </div>
  `).join('');
}

export function toggleScannedExercise(wIdx, sIdx, eIdx) {
  const ex = scannedWeeksDraft?.[wIdx]?.sessions?.[sIdx]?.exercises?.[eIdx];
  if (ex) {
    ex._selected = !ex._selected;
    renderSmartScanPreviewList();
  }
}

export function toggleAllScannedExercises(checked) {
  if (!scannedWeeksDraft) return;
  scannedWeeksDraft.forEach((w) => w.sessions.forEach((s) => s.exercises.forEach((ex) => { ex._selected = !!checked; })));
  renderSmartScanPreviewList();
}

export async function applyScannedWeeks() {
  if (!scannedWeeksDraft || scannedWeeksDraft.length === 0) return;
  const prevNav = snapshotActiveNav();
  const filteredWeeks = [];
  scannedWeeksDraft.forEach((w) => {
    const sessions = [];
    w.sessions.forEach((s) => {
      const selectedEx = s.exercises.filter((ex) => ex._selected).map((ex) => {
        const cp = { ...ex };
        delete cp._selected;
        return cp;
      });
      if (selectedEx.length > 0) sessions.push({ ...s, exercises: selectedEx, updatedAtMs: Date.now() });
    });
    if (sessions.length > 0) filteredWeeks.push({ ...w, sessions });
  });

  if (filteredWeeks.length === 0) {
    showToast('⚠️ Select at least one exercise to apply');
    return;
  }

  const preserveLogs = document.getElementById('preserveLogsCheckbox').checked;
  const prevWeeks = structuredClone(ctx.appState.weeks || []);
  const nextWeeks = preserveLogs ? mergeCompletedLogs(filteredWeeks, prevWeeks) : filteredWeeks;
  ctx.appState.weeks = nextWeeks;
  resolveNavAfterWeeksReplace(ctx.appState, prevNav);

  const activeKeys = new Set();
  nextWeeks.forEach((w) => {
    (w.sessions || []).forEach((s) => activeKeys.add(`${w.id}::${s.id}`));
  });

  if (scannedAnchorsDraft) {
    Object.keys(scannedAnchorsDraft).forEach((lift) => {
      if (ctx.appState.anchors[lift] && scannedAnchorsDraft[lift].anchor) {
        ctx.appState.anchors[lift].anchor = scannedAnchorsDraft[lift].anchor;
        ctx.appState.anchors[lift].updatedAtMs = Date.now();
      }
    });
  }
  if (scannedHistoryDraft.length > 0) {
    ctx.appState.e1rmHistory = mergeE1RMHistory(ctx.appState.e1rmHistory, scannedHistoryDraft, { includeDeleted: true });
  }
  recomputeAllAnchorStats(ctx.appState);
  persistNavState(true);
  saveStateLocal(true);
  if (ctx.syncEngine) {
    const now = Date.now();
    for (const oldW of prevWeeks) {
      for (const oldS of (oldW.sessions || [])) {
        if (oldS.deletedAtMs) continue;
        const key = `${oldW.id}::${oldS.id}`;
        if (!activeKeys.has(key)) {
          await ctx.syncEngine.queueDelta('session', key, ctx.activeClientId, {
            week: { id: oldW.id, weekNumber: oldW.weekNumber, label: oldW.label, blockName: oldW.blockName },
            session: { ...oldS, deletedAtMs: now, updatedAtMs: now },
            updatedAtMs: now
          });
        }
      }
    }
    await ctx.syncEngine.queueFullClientSnapshot(
      ctx.activeClientId, clientName(), ctx.appState,
      nutritionEngine.loadConfig(ctx.activeClientId),
      idbStore.getNutritionLogs(ctx.activeClientId),
      idbStore.getCustomExercises(true)
    );
    ctx.syncEngine.scheduleSync(500);
  }
  document.getElementById('smartScanPreviewBox').classList.add('hidden');
  closeSheetSyncModal();
  triggerRenderAll();
  showToast(`🎉 Applied ${ctx.appState.weeks.length} weeks to MiTrack!`);
}

export function exportBackupJson() {
  const bundle = {
    schemaVersion: 9,
    exportedAt: new Date().toISOString(),
    clientId: ctx.activeClientId,
    clientName: clientName(),
    appState: ctx.appState,
    nutritionConfig: nutritionEngine.loadConfig(ctx.activeClientId),
    nutritionLogs: idbStore.getNutritionLogs(ctx.activeClientId),
    customExercises: idbStore.getCustomExercises(true)
  };
  const dataStr = JSON.stringify(bundle, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mitrack-${ctx.activeClientId}-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`Exported v9 JSON backup (${clientName()})`);
}

export function importBackupJson(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      const stateCandidate = parsed.schemaVersion === 9 && parsed.appState ? parsed.appState : parsed;
      if (!stateCandidate || !Array.isArray(stateCandidate.weeks) || stateCandidate.weeks.length === 0) {
        throw new Error('Invalid');
      }
      ctx.appState = finalizeLoadedState(stateCandidate);
      if (parsed.nutritionConfig) await nutritionEngine.saveConfig(ctx.activeClientId, parsed.nutritionConfig);
      if (parsed.nutritionLogs) await idbStore.saveNutritionLogs(ctx.activeClientId, parsed.nutritionLogs);
      if (Array.isArray(parsed.customExercises)) {
        ctx.customLibrary = parsed.customExercises;
        await idbStore.saveCustomExercises(ctx.customLibrary);
        populateExerciseDatalist();
        updateLibraryCountsUI();
      }
      persistNavState(true);
      saveStateLocal(true);
      if (ctx.syncEngine) {
        await ctx.syncEngine.queueFullClientSnapshot(
          ctx.activeClientId, clientName(), ctx.appState,
          nutritionEngine.loadConfig(ctx.activeClientId),
          idbStore.getNutritionLogs(ctx.activeClientId),
          idbStore.getCustomExercises(true)
        );
        ctx.syncEngine.scheduleSync(500);
      }
      closeSheetSyncModal();
      triggerRenderAll();
      showToast(`✅ Restored backup for ${clientName()}!`);
    } catch {
      showToast('⚠️ Invalid MiTrack JSON file');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

export async function forceRefreshApp() {
  showToast('Updating MiTrack to latest version...');
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {}
  try {
    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {}
  const url = new URL(window.location.href);
  url.searchParams.set('_r', String(Date.now()));
  window.location.replace(url.toString());
}

// Multi-Client Modal Management
function getClientSyncModeLabel(clientId) {
  const supaReady = isConfigured(idbStore.getSupabaseConfig());
  if (supaReady) return 'Supabase Cloud';
  const cfg = clientId === ctx.activeClientId ? ctx.sheetConfig : loadSheetConfigFor(clientId);
  return cfg?.webAppUrl ? 'Sheet Bridge (Local)' : 'Device Only';
}

export function renderClientList() {
  const box = document.getElementById('clientListBox');
  if (!box) return;
  box.innerHTML = ctx.clientRegistry.clients.map((c) => {
    const isActive = c.id === ctx.activeClientId;
    const initial = escapeHtml(String(c.name || 'C').trim().charAt(0).toUpperCase());
    const modeLabel = getClientSyncModeLabel(c.id);
    const progLabel = c.programLabel ? `${escapeHtml(c.programLabel)} • ` : '';
    return `
      <div class="client-row ${isActive ? 'active' : ''}">
        <button type="button" class="client-row-main" onclick="switchClient('${escapeHtml(c.id)}')">
          <div class="client-avatar">${initial}</div>
          <div class="min-w-0" style="flex:1;">
            <div style="display:flex;align-items:center;gap:6px;">
              <span class="truncate" style="font-size:14px;font-weight:800;color:var(--mocha);">${escapeHtml(c.name)}</span>
              ${isActive ? '<span class="tag tag-done">Active</span>' : ''}
            </div>
            <div class="truncate" style="font-size:11px;color:var(--cocoa);margin-top:2px;">${progLabel}${escapeHtml(modeLabel)}</div>
          </div>
        </button>
        <button type="button" class="btn-outline" style="padding:6px 10px;font-size:11px;flex-shrink:0;" onclick="openClientForm('${escapeHtml(c.id)}')">Edit</button>
      </div>
    `;
  }).join('');
}

export function openClientModal() {
  closeClientForm();
  renderClientList();
  openModal('clientModal');
}

export function closeClientModal() {
  closeModal('clientModal');
}

export function openClientForm(clientId) {
  editingClientId = clientId || null;
  deleteClientArmedUntil = 0;
  const formBox = document.getElementById('clientFormBox');
  const newFields = document.getElementById('clientNewProgramFields');
  const delBtn = document.getElementById('deleteClientBtn');
  const titleEl = document.getElementById('clientFormTitle');

  if (editingClientId) {
    const client = ctx.clientRegistry.clients.find((c) => c.id === editingClientId);
    if (!client) return;
    const cfg = editingClientId === ctx.activeClientId ? ctx.sheetConfig : loadSheetConfigFor(editingClientId);
    const mode = !cfg.webAppUrl ? 'LOCAL' : (cfg.webAppUrl === DEFAULT_WEB_APP_URL ? 'SHARED' : 'OWN');
    titleEl.textContent = `Edit: ${client.name}`;
    document.getElementById('clientNameInput').value = client.name || '';
    document.getElementById('clientProgramLabelInput').value = client.programLabel || '';
    document.getElementById('clientSheetMode').value = mode;
    document.getElementById('clientWebAppUrlInput').value = mode === 'OWN' ? (cfg.webAppUrl || '') : '';
    document.getElementById('clientProgramTabInput').value = cfg.programTab || '';
    document.getElementById('clientTargetTabInput').value = cfg.targetTab || '';
    newFields.classList.add('hidden');
    if (editingClientId !== DEFAULT_CLIENT_ID) {
      delBtn.classList.remove('hidden');
      delBtn.textContent = 'Delete Client from Device';
    } else {
      delBtn.classList.add('hidden');
    }
  } else {
    titleEl.textContent = 'Add New Client';
    document.getElementById('clientNameInput').value = '';
    document.getElementById('clientProgramLabelInput').value = '';
    document.getElementById('clientProgramSource').value = 'BLANK';
    document.getElementById('clientSessionsPerWeek').value = '3';
    document.getElementById('clientWeekCount').value = '4';
    document.getElementById('clientSheetMode').value = 'SHARED';
    document.getElementById('clientWebAppUrlInput').value = '';
    document.getElementById('clientProgramTabInput').value = '';
    document.getElementById('clientTargetTabInput').value = '';
    newFields.classList.remove('hidden');
    delBtn.classList.add('hidden');
  }
  formBox.classList.remove('hidden');
  updateClientFormVisibility();
}

export function closeClientForm() {
  editingClientId = null;
  deleteClientArmedUntil = 0;
  document.getElementById('clientFormBox')?.classList.add('hidden');
}

export function updateClientFormVisibility() {
  const isAdding = !editingClientId;
  const srcEl = document.getElementById('clientProgramSource');
  const modeEl = document.getElementById('clientSheetMode');
  const blankEl = document.getElementById('clientBlankFields');
  const ownUrlEl = document.getElementById('clientOwnUrlField');
  const tabEl = document.getElementById('clientTabFields');
  const hintEl = document.getElementById('clientSheetHint');

  if (isAdding && srcEl.value === 'SHEET' && modeEl.value === 'LOCAL') modeEl.value = 'SHARED';
  const mode = modeEl.value;
  blankEl.classList.toggle('hidden', !(isAdding && srcEl.value === 'BLANK'));
  ownUrlEl.classList.toggle('hidden', mode !== 'OWN');
  tabEl.classList.toggle('hidden', mode === 'LOCAL');
  hintEl.textContent = mode === 'LOCAL'
    ? 'Data syncs via Supabase when paired, or stays local.'
    : (mode === 'OWN'
      ? 'Paste the Web App URL for this client\'s dedicated Google Sheet bridge.'
      : 'Uses the shared Google Sheet bridge strictly for optional import/export.');
}

export async function saveClientForm() {
  const name = document.getElementById('clientNameInput').value.trim();
  if (!name) {
    showToast('Please enter client name');
    return;
  }
  const programLabel = document.getElementById('clientProgramLabelInput').value.trim() || 'Program';
  const mode = document.getElementById('clientSheetMode').value;
  const customUrl = document.getElementById('clientWebAppUrlInput').value.trim();
  const programTab = document.getElementById('clientProgramTabInput').value.trim();
  const targetTab = document.getElementById('clientTargetTabInput').value.trim();

  if (mode === 'OWN' && !/^https:\/\/.+/i.test(customUrl)) {
    showToast('Enter a valid https:// Web App URL');
    return;
  }
  const resolvedUrl = mode === 'LOCAL' ? '' : (mode === 'SHARED' ? DEFAULT_WEB_APP_URL : customUrl);

  if (editingClientId) {
    const target = ctx.clientRegistry.clients.find((c) => c.id === editingClientId);
    if (!target) return;
    target.name = name;
    target.programLabel = programLabel;
    await idbStore.saveClientRegistry(ctx.clientRegistry);
    await saveSheetConfigFor({ webAppUrl: resolvedUrl, programTab, targetTab }, editingClientId);
    closeClientForm();
    renderClientList();
    triggerRenderAll();
    showToast(`Updated profile for ${name}`);
    return;
  }

  const source = document.getElementById('clientProgramSource').value;
  const newId = makeClientId(name);
  ctx.clientRegistry.clients.push({ id: newId, name, programLabel, createdAt: Date.now() });
  await idbStore.saveClientRegistry(ctx.clientRegistry);

  let initState;
  if (source === 'COPY') {
    const clonedWeeks = cloneProgramForNewClient(ctx.appState.weeks);
    initState = clonedWeeks.length > 0
      ? finalizeLoadedState({
        activeTab: 'TRAINEE',
        selectedWeekId: clonedWeeks[0].id,
        selectedDayIndex: 0,
        selectedChartLift: 'DEADLIFT',
        updatedAtMs: Date.now(),
        anchors: defaultAnchorsForNewClient(),
        e1rmHistory: [],
        weeks: clonedWeeks
      })
      : buildBlankProgramState({ sessionsPerWeek: 3, weekCount: 4 });
  } else {
    initState = buildBlankProgramState({
      sessionsPerWeek: document.getElementById('clientSessionsPerWeek').value,
      weekCount: document.getElementById('clientWeekCount').value
    });
  }
  await idbStore.saveState(newId, initState);
  await saveSheetConfigFor({ webAppUrl: resolvedUrl, programTab, targetTab }, newId);
  closeClientForm();
  await switchClient(newId, { skipSync: source === 'SHEET' });
  if (source === 'SHEET') {
    openSheetSyncModal();
    if (programTab) openSmartScanPreview();
  }
}

export async function handleDeleteClientClick() {
  if (!editingClientId || editingClientId === DEFAULT_CLIENT_ID) return;
  const btn = document.getElementById('deleteClientBtn');
  const now = Date.now();
  if (now > deleteClientArmedUntil) {
    deleteClientArmedUntil = now + 4000;
    btn.textContent = 'Tap again to confirm delete';
    showToast('Tap again to delete this client');
    return;
  }
  const victimId = editingClientId;
  const victim = ctx.clientRegistry.clients.find((c) => c.id === victimId);
  const victimName = victim?.name || victimId;

  if (victimId === ctx.activeClientId) {
    ctx.activeClientId = DEFAULT_CLIENT_ID;
    ctx.clientRegistry.activeClientId = DEFAULT_CLIENT_ID;
    ctx.appState = loadClientStateFor(DEFAULT_CLIENT_ID);
    ctx.sheetConfig = loadSheetConfigFor(DEFAULT_CLIENT_ID);
  }
  ctx.clientRegistry.clients = ctx.clientRegistry.clients.filter((c) => c.id !== victimId);
  await idbStore.saveClientRegistry(ctx.clientRegistry);
  closeClientForm();
  renderClientList();
  triggerRenderAll();
  showToast(`Deleted client ${victimName} from device`);
}

export async function switchClient(targetId, opts = {}) {
  if (!ctx.clientRegistry.clients.some((c) => c.id === targetId)) return;
  if (targetId === ctx.activeClientId) {
    closeClientModal();
    return;
  }
  scannedWeeksDraft = null;
  scannedAnchorsDraft = null;
  scannedHistoryDraft = [];
  resetWorkoutEditState();
  document.getElementById('smartScanPreviewBox')?.classList.add('hidden');

  ctx.activeClientId = targetId;
  ctx.clientRegistry.activeClientId = targetId;
  await idbStore.saveClientRegistry(ctx.clientRegistry);
  ctx.appState = loadClientStateFor(targetId);
  ctx.sheetConfig = loadSheetConfigFor(targetId);
  persistNavState(true);
  closeClientModal();
  triggerRenderAll();
  showToast(`Switched to ${clientName()}`);

  if (!opts.skipSync && ctx.syncEngine) {
    ctx.syncEngine.syncNow({ clientId: targetId }).catch(() => {});
  }
}
