/**
 * MiTrack v9 — Main Entry Point (Vite ES Modules + Workbox silent auto-update).
 * - Boots directly into the app with NO login overlay and NO coach lock.
 * - Migrates legacy v8.4 localStorage automatically into IndexedDB on first load.
 * - Keeps all inline HTML handler names bound on `window` cleanly.
 */
import './styles/tokens.css';
import './styles/app.css';
import './styles/nutrition.css';

import { initTheme, toggleTheme } from './ui/theme.js';
import { initModalManager } from './ui/modalManager.js';
import {
  ctx,
  showToast,
  renderClientHeader,
  restoreNavState,
  persistNavState,
  saveStateLocal,
  initAppContext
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
  reorderExerciseInSession,
  quickEditExerciseField,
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
  jumpToWeekFromChart,
  refreshRemoteLibraryInBackground
} from './features/planner/plannerView.js';
import {
  syncPlannerDesktopMode,
  setPlannerDesktopMode,
  renderCoachStudio,
  studioAddDay,
  studioDuplicateDay,
  studioDeleteDay,
  studioCloneWeek,
  studioUndo,
  studioToggleDrawer,
  studioSetInspectorMode,
  studioToggleAllMuscles,
  studioSelectDay,
  studioQuickAddFromLibrary,
  studioUpdateDayField,
  studioUpdateExerciseField,
  studioDuplicateExercise,
  studioDeleteExercise,
  studioMoveExercise,
  studioLibSearch,
  studioLibFilter
} from './features/planner/coachStudio.js';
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
  openShareCardModal,
  closeShareCardModal,
  downloadEditorialCardPng
} from './features/export/editorialCard.js';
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
  forceRefreshApp,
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

const TAB_TITLES = {
  TRAINEE: 'Workout · MiTrack',
  PLANNER: 'Planner · MiTrack',
  STRENGTH: '1RM & Plan · MiTrack',
  NUTRITION: 'Nutrition · MiTrack'
};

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
    if (isActive) btnEl.setAttribute('aria-current', 'page');
    else btnEl.removeAttribute('aria-current');
  });

  document.title = TAB_TITLES[target] || 'MiTrack — Track it for Mi';
  const scrollEl = document.getElementById('appScroll');
  if (scrollEl) scrollEl.scrollTo({ top: 0 });

  syncPlannerDesktopMode();
  renderAll();
}

function renderNutritionTab() {
  const container = document.getElementById('viewNutrition');
  if (!container) return;
  renderNutritionView(container, {
    clientId: ctx.activeClientId,
    onShare: () => openShareCardModal('nutrition'),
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
  toggleTheme,
  // Editorial share cards
  openShareCardModal,
  closeShareCardModal,
  downloadEditorialCardPng,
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
  reorderExerciseInSession,
  quickEditExerciseField,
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
  jumpToWeekFromChart,
  // Windows Coach Studio
  setPlannerDesktopMode,
  studioAddDay,
  studioDuplicateDay,
  studioDeleteDay,
  studioCloneWeek,
  studioUndo,
  studioToggleDrawer,
  studioSetInspectorMode,
  studioToggleAllMuscles,
  studioSelectDay,
  studioQuickAddFromLibrary,
  studioUpdateDayField,
  studioUpdateExerciseField,
  studioDuplicateExercise,
  studioDeleteExercise,
  studioMoveExercise,
  studioLibSearch,
  studioLibFilter,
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
  forceRefreshApp,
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

if (typeof window.matchMedia === 'function') {
  const desktopMq = window.matchMedia('(min-width: 1024px)');
  const onDesktopChange = () => {
    if (syncPlannerDesktopMode() && ctx.appState?.activeTab === 'PLANNER') {
      renderCoachStudio();
    }
  };
  if (typeof desktopMq.addEventListener === 'function') desktopMq.addEventListener('change', onDesktopChange);
  else if (typeof desktopMq.addListener === 'function') desktopMq.addListener(onDesktopChange);
}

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

// Graceful runtime error recovery toast
window.addEventListener('error', (evt) => {
  if (evt?.message && /Script error/i.test(evt.message)) return;
  showToast('Something went wrong — local data is safe.');
});
window.addEventListener('unhandledrejection', () => {
  showToast('Action could not finish — please retry.');
});

function initPwaAutoUpdate() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let swReloading = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || swReloading) return;
    try {
      const last = Number(sessionStorage.getItem('mitrack_sw_reloaded_at') || '0');
      if (Date.now() - last < 10000) return;
      sessionStorage.setItem('mitrack_sw_reloaded_at', String(Date.now()));
    } catch {}
    swReloading = true;
    window.location.reload();
  });

  let lastUpdateCheckAt = 0;
  const checkSwUpdate = () => {
    if (navigator.onLine === false) return;
    const now = Date.now();
    if (now - lastUpdateCheckAt < 60000) return;
    lastUpdateCheckAt = now;
    navigator.serviceWorker.getRegistration()
      .then((reg) => reg?.update?.())
      .catch(() => {});
  };

  setTimeout(checkSwUpdate, 1500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkSwUpdate();
  });
}

async function boot() {
  initPwaAutoUpdate();
  initTheme();
  initModalManager();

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
