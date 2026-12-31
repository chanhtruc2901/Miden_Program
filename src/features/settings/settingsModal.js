/**
 * Sync & Settings modal (100% English • Pure Supabase Cloud + IndexedDB + JSON Backup):
 * - Primary: Supabase Cloud Sync (URL, Anon Key, x-mitrack-token) + 1-tap Copy / Paste Config
 * - Multi-client Switcher / Add / Edit / Delete
 * - Local Device Unified JSON Backup / Restore (v9 bundle + legacy v8 compatibility)
 * - App Version badge & 1-tap cache refresh (`Update App`)
 */
import * as idbStore from '../../storage/idbStore.js';
import {
  isConfigured,
  encodeShareConfig,
  decodeShareConfig,
  testConnection
} from '../../services/supabaseClient.js';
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
  getActiveClient,
  clientName,
  makeClientId,
  loadClientStateFor,
  finalizeLoadedState,
  persistNavState,
  saveStateLocal,
  showToast,
  triggerRenderAll
} from '../../state/appContext.js';
import { resetWorkoutEditState } from '../workout/workoutView.js';
import {
  populateExerciseDatalist,
  updateLibraryCountsUI
} from '../planner/plannerView.js';
import { openModal, closeModal } from '../../ui/modalManager.js';
import { syncThemeToggleUI } from '../../ui/theme.js';

export const APP_VERSION = 'v9.4.2';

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

  document.getElementById('pasteConfigBox')?.classList.add('hidden');
  const pasteInput = document.getElementById('pasteConfigInput');
  if (pasteInput) pasteInput.value = '';

  const clientEl = document.getElementById('syncModalClientText');
  if (clientEl) clientEl.textContent = `Active Profile: ${clientName()}`;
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
    const activeClient = getActiveClient();
    const res = await ctx.syncEngine.syncNow({
      clientId: ctx.activeClientId,
      pairMode: true,
      seedSnapshot: {
        clientName: clientName(),
        programLabel: activeClient?.programLabel || '',
        state: ctx.appState,
        nutritionConfig: nutritionEngine.loadConfig(ctx.activeClientId),
        nutritionLogs: idbStore.getNutritionLogs(ctx.activeClientId),
        customExercises: idbStore.getCustomExercises(true)
      }
    });
    if (res.ok) {
      if (res.seededEmptyCloud) {
        showToast('✅ Connected & uploaded program to Supabase!');
      } else if (res.pulledSessions > 0) {
        showToast(`✅ Connected & synced (${res.pulledSessions} sessions from Cloud)!`);
      } else {
        showToast('✅ Connected & synced with Supabase!');
      }
    } else {
      showToast('Connected to Supabase (pending sync retry)');
    }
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
  const res = await ctx.syncEngine.syncNow({ clientId: ctx.activeClientId, silent: !notifyUser });
  if (res.ok) {
    if (notifyUser) {
      const pushed = res.pushedCount || 0;
      const pulled = res.pulledSessions || 0;
      if (pushed > 0) {
        showToast(`✅ Synced (${pushed} pushed • ${pulled} cloud sessions)!`);
      } else if (res.remoteChanged) {
        showToast(`✅ Updated from Cloud (${pulled} sessions)!`);
      } else {
        showToast(`✅ Up to date with Cloud (${pulled} sessions)`);
      }
    }
    return true;
  }
  if (notifyUser) {
    const msg = res.reason === 'offline'
      ? 'Offline — changes stay queued safely'
      : (res.reason === 'busy' ? 'Sync already in progress — finishing shortly' : `⚠️ ${res.message || 'Sync error'}`);
    showToast(msg);
  }
  return false;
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
        const activeClient = getActiveClient();
        await ctx.syncEngine.queueFullClientSnapshot(
          ctx.activeClientId, clientName(), ctx.appState,
          nutritionEngine.loadConfig(ctx.activeClientId),
          idbStore.getNutritionLogs(ctx.activeClientId),
          idbStore.getCustomExercises(true),
          { includeDefaults: true, forceStamp: true, programLabel: activeClient?.programLabel || '' }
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
function getClientSyncModeLabel() {
  return isConfigured(idbStore.getSupabaseConfig()) ? 'Supabase Cloud' : 'Device Only';
}

export function renderClientList() {
  const box = document.getElementById('clientListBox');
  if (!box) return;
  const modeLabel = getClientSyncModeLabel();
  box.innerHTML = ctx.clientRegistry.clients.map((c) => {
    const isActive = c.id === ctx.activeClientId;
    const initial = escapeHtml(String(c.name || 'C').trim().charAt(0).toUpperCase());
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
    titleEl.textContent = `Edit: ${client.name}`;
    document.getElementById('clientNameInput').value = client.name || '';
    document.getElementById('clientProgramLabelInput').value = client.programLabel || '';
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
  const blankEl = document.getElementById('clientBlankFields');
  if (blankEl && srcEl) {
    blankEl.classList.toggle('hidden', !(isAdding && srcEl.value === 'BLANK'));
  }
}

export async function saveClientForm() {
  const name = document.getElementById('clientNameInput').value.trim();
  if (!name) {
    showToast('Please enter client name');
    return;
  }
  const programLabel = document.getElementById('clientProgramLabelInput').value.trim() || 'Program';
  const now = Date.now();

  if (editingClientId) {
    const target = ctx.clientRegistry.clients.find((c) => c.id === editingClientId);
    if (!target) return;
    target.name = name;
    target.programLabel = programLabel;
    target.updatedAtMs = now;
    await idbStore.saveClientRegistry(ctx.clientRegistry);
    if (ctx.syncEngine) {
      await ctx.syncEngine.queueDelta('client', target.id, target.id, {
        name,
        programLabel,
        programMeta: { programLabel },
        updatedAtMs: now
      });
    }
    closeClientForm();
    renderClientList();
    triggerRenderAll();
    showToast(`Updated profile for ${name}`);
    return;
  }

  const source = document.getElementById('clientProgramSource').value;
  const newId = makeClientId(name);
  ctx.clientRegistry.clients.push({ id: newId, name, programLabel, createdAt: now, updatedAtMs: now });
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
        updatedAtMs: now,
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
  (initState.weeks || []).forEach((w) => {
    (w.sessions || []).forEach((s) => { s.updatedAtMs = now; });
  });
  await idbStore.saveState(newId, initState);
  if (ctx.syncEngine) {
    await ctx.syncEngine.queueFullClientSnapshot(
      newId,
      name,
      initState,
      nutritionEngine.loadConfig(newId),
      {},
      [],
      { includeDefaults: true, forceStamp: true, programLabel }
    );
  }
  closeClientForm();
  await switchClient(newId);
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
  resetWorkoutEditState();

  ctx.activeClientId = targetId;
  ctx.clientRegistry.activeClientId = targetId;
  await idbStore.saveClientRegistry(ctx.clientRegistry);
  ctx.appState = loadClientStateFor(targetId);
  persistNavState(true);
  closeClientModal();
  triggerRenderAll();
  showToast(`Switched to ${clientName()}`);

  if (!opts.skipSync && ctx.syncEngine) {
    ctx.syncEngine.syncNow({ clientId: targetId }).catch(() => {});
  }
}
