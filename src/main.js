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
  invokeToastAction,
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
  handleBulkDeleteExercises,
  toggleWorkoutMoveDayBar,
  handleReorderSessionFromUI,
  handleMoveSessionToWeekday,
  handleApplyOrderToNextWeek,
  openLoggerVideoDemo
} from './features/workout/workoutView.js';
import {
  openVideoDemoModal,
  closeVideoDemoModal,
  toggleVideoEditor,
  handleVideoUrlDraftInput,
  saveExerciseVideoLink,
  removeExerciseVideoLink
} from './features/library/videoDemoModal.js';
import {
  populateExerciseDatalist,
  updateLibraryCountsUI,
  autofillFromLibrary,
  openAddExerciseModal,
  openEditCustomExercise,
  closeAddExerciseModal,
  switchAddModalTab,
  setLibTypeFilter,
  handleLibrarySearchInput,
  renderLibraryPicker,
  toggleLibSelect,
  toggleLibCue,
  toggleLibFavorite,
  clearLibSelection,
  loadMoreLibraryItems,
  confirmAddSelectedFromLibrary,
  applySwapWithLibraryItem,
  deleteCustomLibraryItem,
  confirmAddExercise,
  renderPlannerView,
  cloneCurrentWeekWithOverload,
  jumpToWeekFromChart
} from './features/planner/plannerView.js';
import {
  syncPlannerDesktopMode,
  setPlannerDesktopMode,
  renderCoachStudio,
  studioAddDay,
  studioDuplicateDay,
  studioDeleteDay,
  studioCloneWeek,
  studioReorderDay,
  studioMoveDayToWeekday,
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
  studioLibCurveFilter,
  studioOpenVideoDemo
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

const VALID_TABS = ['TRAINEE', 'PLANNER', 'STRENGTH', 'NUTRITION'];
const dirtyTabs = { TRAINEE: true, PLANNER: true, STRENGTH: true, NUTRITION: true };

function markTabsDirty(tabs = VALID_TABS) {
  (Array.isArray(tabs) ? tabs : VALID_TABS).forEach((t) => {
    if (Object.prototype.hasOwnProperty.call(dirtyTabs, t)) dirtyTabs[t] = true;
  });
}

function renderTabByName(tabName) {
  if (tabName === 'TRAINEE') {
    renderWeekAndDays();
    renderActiveSession();
  } else if (tabName === 'PLANNER') {
    renderPlannerView();
  } else if (tabName === 'STRENGTH') {
    renderStrengthView();
  } else if (tabName === 'NUTRITION') {
    renderNutritionTab();
  }
  dirtyTabs[tabName] = false;
}

function switchTab(tabName) {
  const target = VALID_TABS.includes(tabName) ? tabName : 'TRAINEE';
  ctx.appState.activeTab = target;
  saveStateLocal(false);

  const navEl = document.getElementById('bottomNav');
  if (navEl) {
    navEl.style.setProperty('--active-tab-idx', String(Math.max(0, VALID_TABS.indexOf(target))));
  }

  VALID_TABS.forEach((t) => {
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

  renderClientHeader();
  const isStudioMode = syncPlannerDesktopMode();
  if (dirtyTabs[target]) {
    renderTabByName(target);
  } else if (target === 'PLANNER' && isStudioMode) {
    renderCoachStudio();
  }
  updateSyncStatusUI();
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
  markTabsDirty(VALID_TABS);
  const active = VALID_TABS.includes(ctx.appState?.activeTab) ? ctx.appState.activeTab : 'TRAINEE';
  renderTabByName(active);
  updateSyncStatusUI();
}

function openSessionFromPlanner(idx) {
  ctx.appState.selectedDayIndex = idx;
  dirtyTabs.TRAINEE = true;
  persistNavState(true);
  switchTab('TRAINEE');
}

// Expose all UI event handlers cleanly for semantic HTML bindings
Object.assign(window, {
  switchTab,
  invokeToastAction,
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
  openLoggerVideoDemo,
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
  toggleWorkoutMoveDayBar,
  handleReorderSessionFromUI,
  handleMoveSessionToWeekday,
  handleApplyOrderToNextWeek,
  // Demo Video Modal
  openVideoDemoModal,
  closeVideoDemoModal,
  toggleVideoEditor,
  handleVideoUrlDraftInput,
  saveExerciseVideoLink,
  removeExerciseVideoLink,
  // Planner & Library
  autofillFromLibrary,
  openAddExerciseModal,
  openEditCustomExercise,
  closeAddExerciseModal,
  switchAddModalTab,
  setLibTypeFilter,
  handleLibrarySearchInput,
  renderLibraryPicker,
  toggleLibSelect,
  toggleLibCue,
  toggleLibFavorite,
  clearLibSelection,
  loadMoreLibraryItems,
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
  studioReorderDay,
  studioMoveDayToWeekday,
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
  studioLibCurveFilter,
  studioOpenVideoDemo,
  // 1RM & Plan
  openEditAnchorModal,
  closeEditAnchorModal,
  saveEditedAnchor,
  setChartLiftFilter,
  recalculateTargetLoad,
  // Settings & Supabase Cloud Sync
  openSheetSyncModal,
  closeSheetSyncModal,
  saveAndTestSupabaseConfig,
  copySupabaseConfig,
  openPasteSupabaseConfig,
  applyPastedSupabaseConfig,
  triggerSyncNow,
  batchSyncToSheets: triggerSyncNow,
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

let lastForegroundSyncAt = 0;

function triggerForegroundSync(force = false) {
  if (!ctx.syncEngine) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  const now = Date.now();
  if (!force && now - lastForegroundSyncAt < 10000) return;
  lastForegroundSyncAt = now;
  ctx.syncEngine.syncNow({ clientId: ctx.activeClientId, silent: true }).catch(() => {});
}

window.addEventListener('online', () => {
  updateSyncStatusUI();
  triggerForegroundSync(true);
});
window.addEventListener('offline', updateSyncStatusUI);

// Auto-pull latest workouts whenever iOS PWA resumes from background or regains focus
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    triggerForegroundSync(false);
  }
});
window.addEventListener('pageshow', (evt) => {
  if (evt.persisted) triggerForegroundSync(true);
});
window.addEventListener('focus', () => {
  triggerForegroundSync(false);
});

// Lightweight background refresh while app stays open on screen (only re-renders when data changes)
setInterval(() => {
  if (document.visibilityState === 'visible') {
    triggerForegroundSync(false);
  }
}, 60000);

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
    onRenderSyncStatus: updateSyncStatusUI,
    onMarkTabsDirty: markTabsDirty
  });

  // Clean up deprecated rest-timer key if present
  try { localStorage.removeItem('miden_rest_timer_v1'); } catch {}

  restoreNavState(ctx.appState, ctx.activeClientId, { preferUrl: true });
  persistNavState(true);
  updateLibraryCountsUI();
  switchTab(ctx.appState.activeTab || 'TRAINEE');

  // Preload lazy 238-exercise JSON during idle time without blocking first paint
  const warmLibrary = () => {
    ensureExerciseLibraryLoaded().then(() => {
      updateLibraryCountsUI();
      if (ctx.appState?.activeTab === 'TRAINEE') renderActiveSession();
      else if (ctx.appState?.activeTab === 'PLANNER') renderPlannerView();
    }).catch(() => {});
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(warmLibrary, { timeout: 2500 });
  else setTimeout(warmLibrary, 800);

  // Silent background delta sync with Supabase if paired and online
  if (navigator.onLine !== false) {
    lastForegroundSyncAt = Date.now();
    ctx.syncEngine?.syncNow({ clientId: ctx.activeClientId, silent: true }).catch(() => {});
  }
}

boot();
