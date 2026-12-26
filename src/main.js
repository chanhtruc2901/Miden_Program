/**
 * MiTrack v9 — Main Entry Point (Vite ES Modules + Workbox silent auto-update).
 * - Boots directly into the app with NO login overlay and NO coach lock.
 * - Migrates legacy v8.4 localStorage automatically into IndexedDB on first load.
 * - Keeps all inline HTML handler names bound on `window` cleanly.
 */
import './styles/tokens.css';
import './styles/app.css';
import './styles/nutrition.css';

import {
  ctx,
  initAppContext,
  renderClientHeader,
  restoreNavState,
  persistNavState,
  saveStateLocal,
  triggerRenderAll
} from './state/appContext.js';
import {
  renderWeekAndDays,
  handleWeekChange,
  handleDayChange,
  renderActiveSession,
  quickToggleSet,
  toggleCardioDone,
  openSaturdayModal,
  closeSaturdayModal,
  createSaturdaySession,
  removeCustomSaturdaySession,
  openSetLoggerModal,
  closeSetLoggerModal,
  setLoggerLoadStep,
  setTempSetDirect,
  adjustTempSetValue,
  toggleTempSetDone,
  addExtraSetToLogger,
  removeLastSetFromLogger,
  saveExerciseLogs,
  handleDeleteExerciseClick,
  startSwapFromLogger,
  toggleSessionEditMode,
  toggleExerciseDeleteSelect,
  toggleSelectAllForDelete,
  moveExerciseInSession,
  quickDeleteExercise,
  handleBulkDeleteExercises
} from './features/workout/workoutView.js';
import {
  populateExerciseDatalist,
  updateLibraryCountsUI,
  autofillFromLibrary,
  openAddExerciseModal,
  closeAddExerciseModal,
  switchAddModalTab,
  setLibTypeFilter,
  handleLibrarySearchInput,
  renderLibraryPicker,
  toggleLibSelect,
  toggleLibCue,
  clearLibSelection,
  confirmAddSelectedFromLibrary,
  applySwapWithLibraryItem,
  deleteCustomLibraryItem,
  confirmAddExercise,
  renderPlannerView,
  cloneCurrentWeekWithOverload,
  refreshRemoteLibraryInBackground
} from './features/planner/plannerView.js';
import {
  renderStrengthView,
  openEditAnchorModal,
  closeEditAnchorModal,
  saveEditedAnchor,
  setChartLiftFilter,
  recalculateTargetLoad
} from './features/strength/strengthView.js';
import {
  renderNutritionView
} from './features/nutrition/ClientNutritionView.js';
import {
  updateSyncStatusUI,
  openSheetSyncModal,
  closeSheetSyncModal,
  saveAndTestSupabaseConfig,
  copySupabaseConfig,
  openPasteSupabaseConfig,
  applyPastedSupabaseConfig,
  triggerSyncNow,
  saveSyncSettings,
  refreshLibraryFromSheetBtn,
  exportReportToSheetBtn,
  openSmartScanPreview,
  toggleScannedExercise,
  toggleAllScannedExercises,
  applyScannedWeeks,
  exportBackupJson,
  importBackupJson,
  openClientModal,
  closeClientModal,
  openClientForm,
  closeClientForm,
  updateClientFormVisibility,
  saveClientForm,
  handleDeleteClientClick,
  switchClient
} from './features/settings/settingsModal.js';
import { ensureExerciseLibraryLoaded } from './data/libraryMeta.js';

function switchTab(tabName) {
  const valid = ['TRAINEE', 'PLANNER', 'STRENGTH', 'NUTRITION'];
  const target = valid.includes(tabName) ? tabName : 'TRAINEE';
  ctx.appState.activeTab = target;
  saveStateLocal(false);

  valid.forEach((t) => {
    const viewId = `view${t.charAt(0)}${t.slice(1).toLowerCase()}`;
    const viewEl = document.getElementById(viewId);
    const btnEl = document.getElementById(`navBtn${t}`);
    if (!viewEl || !btnEl) return;
    const isActive = t === target;
    viewEl.classList.toggle('hidden', !isActive);
    btnEl.classList.toggle('active', isActive);
  });

  renderAll();
}

function renderNutritionTab() {
  const container = document.getElementById('viewNutrition');
  if (!container) return;
  renderNutritionView(container, {
    clientId: ctx.activeClientId,
    onChange: (evt) => {
      if (!ctx.syncEngine) return;
      if (evt.type === 'nutrition_log' && evt.dateKey && evt.dayLog) {
        ctx.syncEngine.queueDelta('nutrition_log', evt.dateKey, evt.clientId, {
          dateKey: evt.dateKey,
          dayLog: evt.dayLog,
          updatedAtMs: evt.dayLog.updatedAtMs || Date.now()
        });
      } else if (evt.type === 'nutrition_config' && evt.config) {
        ctx.syncEngine.queueDelta('nutrition_config', 'config', evt.clientId, {
          config: evt.config,
          updatedAtMs: evt.config.updatedAtMs || Date.now()
        });
      }
      updateSyncStatusUI();
    }
  });
}

function renderAll() {
  renderClientHeader();
  renderWeekAndDays();
  renderActiveSession();
  renderPlannerView();
  renderStrengthView();
  renderNutritionTab();
  updateSyncStatusUI();
}

function openSessionFromPlanner(idx) {
  ctx.appState.selectedDayIndex = idx;
  persistNavState(true);
  switchTab('TRAINEE');
}

// Expose all UI event handlers cleanly for semantic HTML bindings
Object.assign(window, {
  switchTab,
  openSessionFromPlanner,
  // Workout
  handleWeekChange,
  handleDayChange,
  quickToggleSet,
  toggleCardioDone,
  openSaturdayModal,
  closeSaturdayModal,
  createSaturdaySession,
  removeCustomSaturdaySession,
  openSetLoggerModal,
  closeSetLoggerModal,
  setLoggerLoadStep,
  setTempSetDirect,
  adjustTempSetValue,
  toggleTempSetDone,
  addExtraSetToLogger,
  removeLastSetFromLogger,
  saveExerciseLogs,
  handleDeleteExerciseClick,
  startSwapFromLogger: () => startSwapFromLogger(openAddExerciseModal),
  toggleSessionEditMode,
  toggleExerciseDeleteSelect,
  toggleSelectAllForDelete,
  moveExerciseInSession,
  quickDeleteExercise,
  handleBulkDeleteExercises,
  // Planner & Library
  autofillFromLibrary,
  openAddExerciseModal,
  closeAddExerciseModal,
  switchAddModalTab,
  setLibTypeFilter,
  handleLibrarySearchInput,
  renderLibraryPicker,
  toggleLibSelect,
  toggleLibCue,
  clearLibSelection,
  confirmAddSelectedFromLibrary,
  applySwapWithLibraryItem,
  deleteCustomLibraryItem,
  confirmAddExercise,
  cloneCurrentWeekWithOverload,
  // 1RM & Plan
  openEditAnchorModal,
  closeEditAnchorModal,
  saveEditedAnchor,
  setChartLiftFilter,
  recalculateTargetLoad,
  // Settings, Supabase & Sheet Bridge
  openSheetSyncModal,
  closeSheetSyncModal,
  saveAndTestSupabaseConfig,
  copySupabaseConfig,
  openPasteSupabaseConfig,
  applyPastedSupabaseConfig,
  triggerSyncNow,
  batchSyncToSheets: triggerSyncNow,
  saveSyncSettings,
  refreshLibraryFromSheetBtn,
  exportReportToSheetBtn,
  openSmartScanPreview,
  toggleScannedExercise,
  toggleAllScannedExercises,
  applyScannedWeeks,
  exportBackupJson,
  importBackupJson,
  // Multi-client
  openClientModal,
  closeClientModal,
  openClientForm,
  closeClientForm,
  updateClientFormVisibility,
  saveClientForm,
  handleDeleteClientClick,
  switchClient
});

window.addEventListener('popstate', () => {
  if (!ctx.appState) return;
  restoreNavState(ctx.appState, ctx.activeClientId, { preferUrl: true });
  renderAll();
});

window.addEventListener('online', () => {
  updateSyncStatusUI();
  ctx.syncEngine?.syncNow({ clientId: ctx.activeClientId }).catch(() => {});
});
window.addEventListener('offline', updateSyncStatusUI);

async function boot() {
  await initAppContext({
    onRenderAll: renderAll,
    onRenderSyncStatus: updateSyncStatusUI
  });

  // Clean up deprecated rest-timer key if present
  try { localStorage.removeItem('miden_rest_timer_v1'); } catch {}

  restoreNavState(ctx.appState, ctx.activeClientId, { preferUrl: true });
  persistNavState(true);
  populateExerciseDatalist();
  updateLibraryCountsUI();
  switchTab(ctx.appState.activeTab || 'TRAINEE');

  // Preload lazy 238-exercise JSON during idle time without blocking first paint
  const warmLibrary = () => {
    ensureExerciseLibraryLoaded().then(() => {
      populateExerciseDatalist();
      updateLibraryCountsUI();
    }).catch(() => {});
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(warmLibrary, { timeout: 2500 });
  else setTimeout(warmLibrary, 800);

  // Silent background delta sync with Supabase if paired and online
  if (navigator.onLine !== false) {
    ctx.syncEngine?.syncNow({ clientId: ctx.activeClientId }).catch(() => {});
    refreshRemoteLibraryInBackground('').catch(() => {});
  }
}

boot();
