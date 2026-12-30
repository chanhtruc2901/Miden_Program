/**
 * Shared application context for MiTrack v9.
 * Coordinates IndexedDB state, multi-client switching, URL ?week=&day= persistence,
 * Delta Sync engine hooks, toast banner, and top-level re-render callbacks.
 */
import * as idbStore from '../storage/idbStore.js';
import {
  DEFAULT_CLIENT_ID,
  buildDefaultState,
  defaultAnchorsForNewClient,
  buildBlankProgramState
} from '../data/defaultProgram.js';
import {
  sanitizeWeeksData,
  recomputeAllAnchorStats,
  createSyncEngine
} from '../services/syncEngine.js';

export { DEFAULT_CLIENT_ID };

export const ctx = {
  clientRegistry: null,
  activeClientId: DEFAULT_CLIENT_ID,
  appState: null,
  customLibrary: [],
  remoteLibraryCache: [],
  syncEngine: null,
  onRenderAll: null,
  onRenderSyncStatus: null,
  onMarkTabsDirty: null
};

export function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let toastTimer = null;
let pendingToastAction = null;
let toastSeq = 0;

export function invokeToastAction() {
  const fn = pendingToastAction;
  const seqAtClick = toastSeq;
  pendingToastAction = null;
  clearTimeout(toastTimer);
  const el = document.getElementById('toastBanner');
  if (typeof fn === 'function') {
    try { fn(); } catch {}
  }
  if (el && toastSeq === seqAtClick) {
    el.classList.remove('has-action');
    el.classList.add('hidden');
  }
}

export function showToast(msg, opts = {}) {
  const el = document.getElementById('toastBanner');
  if (!el) return;
  toastSeq += 1;
  clearTimeout(toastTimer);

  const actionLabel = opts && opts.actionLabel ? String(opts.actionLabel) : '';
  const onAction = opts && typeof opts.onAction === 'function' ? opts.onAction : null;
  if (actionLabel && onAction) {
    pendingToastAction = onAction;
    el.classList.add('has-action');
    el.innerHTML = `<span class="toast-msg">${escapeHtml(msg)}</span><button type="button" onclick="invokeToastAction()" class="toast-action-btn">${escapeHtml(actionLabel)}</button>`;
  } else {
    pendingToastAction = null;
    el.classList.remove('has-action');
    el.textContent = String(msg == null ? '' : msg);
  }
  el.classList.remove('hidden');
  const duration = Number(opts?.durationMs) || (onAction ? 5200 : 2800);
  toastTimer = setTimeout(() => {
    pendingToastAction = null;
    el.classList.remove('has-action');
    el.classList.add('hidden');
  }, duration);
}

export function getDefaultClientRegistry() {
  return {
    activeClientId: DEFAULT_CLIENT_ID,
    clients: [
      { id: DEFAULT_CLIENT_ID, name: 'Bé Mi', programLabel: 'Macro 3', createdAt: 0 }
    ]
  };
}

export function getActiveClient() {
  return ctx.clientRegistry?.clients?.find((c) => c.id === ctx.activeClientId)
    || ctx.clientRegistry?.clients?.[0]
    || { id: DEFAULT_CLIENT_ID, name: 'Bé Mi', programLabel: 'Macro 3' };
}

export function clientName() {
  return getActiveClient()?.name || 'Bé Mi';
}

export function makeClientId(name) {
  const base = String(name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';
  const existing = new Set((ctx.clientRegistry?.clients || []).map((c) => c.id));
  let id = base;
  while (existing.has(id)) {
    id = `${base}-${Math.random().toString(36).slice(2, 6)}`;
  }
  return id;
}

export function finalizeLoadedState(state) {
  const s = state && typeof state === 'object' ? state : buildDefaultState();
  if (!s.anchors) s.anchors = defaultAnchorsForNewClient();
  if (!Array.isArray(s.e1rmHistory)) s.e1rmHistory = [];
  if (!s.selectedChartLift) s.selectedChartLift = 'DEADLIFT';
  if (!Array.isArray(s.weeks) || s.weeks.length === 0) {
    s.weeks = buildBlankProgramState({}).weeks;
  }
  s.weeks = sanitizeWeeksData(s.weeks);
  if (s.weeks.length === 0) s.weeks = buildDefaultState().weeks;
  if (!s.weeks.some((w) => w.id === s.selectedWeekId)) {
    s.selectedWeekId = s.weeks[0].id;
  }
  recomputeAllAnchorStats(s);
  return s;
}

export function loadClientStateFor(clientId = ctx.activeClientId) {
  const stored = idbStore.getState(clientId);
  if (stored && Array.isArray(stored.weeks) && stored.weeks.length > 0) {
    return finalizeLoadedState(stored);
  }
  if (clientId === DEFAULT_CLIENT_ID) {
    const def = buildDefaultState();
    recomputeAllAnchorStats(def);
    return def;
  }
  return buildBlankProgramState({});
}

export function getCurrentWeek() {
  const weeks = ctx.appState?.weeks || [];
  return weeks.find((w) => w.id === ctx.appState.selectedWeekId) || weeks[0] || null;
}

export function getCurrentSession() {
  const week = getCurrentWeek();
  if (!week || !Array.isArray(week.sessions) || week.sessions.length === 0) return null;
  if (ctx.appState.selectedDayIndex >= week.sessions.length || ctx.appState.selectedDayIndex < 0) {
    ctx.appState.selectedDayIndex = 0;
  }
  return week.sessions[ctx.appState.selectedDayIndex];
}

export function snapshotActiveNav() {
  const weeks = ctx.appState?.weeks || [];
  const weekIdx = Math.max(0, weeks.findIndex((w) => w.id === ctx.appState.selectedWeekId));
  const week = weeks[weekIdx] || null;
  const sessions = week?.sessions || [];
  const dayIdx = Math.max(0, Math.min(Math.max(0, sessions.length - 1), Number(ctx.appState?.selectedDayIndex) || 0));
  const session = sessions[dayIdx] || null;
  return {
    weekId: week ? week.id : ctx.appState?.selectedWeekId,
    weekNumber: week ? week.weekNumber : null,
    weekIndex: weekIdx,
    dayIndex: dayIdx,
    dayOrder: session ? (session.dayOrder || null) : null,
    sessionId: session ? (session.id || null) : null
  };
}

export function persistNavState(updateUrl = true) {
  const state = ctx.appState;
  if (!state || !Array.isArray(state.weeks) || state.weeks.length === 0) return;
  const week = state.weeks.find((w) => w.id === state.selectedWeekId) || state.weeks[0];
  const weekNum = Number(week.weekNumber) || (state.weeks.indexOf(week) + 1) || 1;
  const dayIdx = Math.max(0, Math.min((week.sessions || []).length - 1, Number(state.selectedDayIndex) || 0));
  state.selectedWeekId = week.id;
  state.selectedDayIndex = dayIdx;
  const session = week.sessions?.[dayIdx] || null;

  idbStore.saveNavState({
    activeProfileId: ctx.activeClientId,
    activeWeekId: week.id,
    activeWeek: weekNum,
    activeDay: dayIdx + 1,
    activeDayOrder: session ? (session.dayOrder || null) : null,
    activeSessionId: session ? (session.id || null) : null,
    updatedAt: Date.now()
  });

  if (updateUrl && typeof window !== 'undefined' && window.history?.replaceState && window.location) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('_r');
      url.searchParams.set('week', String(weekNum));
      url.searchParams.set('day', String(dayIdx + 1));
      window.history.replaceState(null, '', url.toString());
    } catch {}
  }
}

export function readUrlNavParams() {
  try {
    if (typeof window === 'undefined' || !window.location?.search) return null;
    const sp = new URLSearchParams(window.location.search);
    const wNum = sp.get('week') ? parseInt(sp.get('week'), 10) : NaN;
    const dNum = sp.get('day') ? parseInt(sp.get('day'), 10) : NaN;
    if (!Number.isNaN(wNum) || !Number.isNaN(dNum)) {
      return {
        weekNumber: !Number.isNaN(wNum) && wNum > 0 ? wNum : null,
        dayNumber: !Number.isNaN(dNum) && dNum > 0 ? dNum : null
      };
    }
  } catch {}
  return null;
}

export function restoreNavState(state, clientId, opts = {}) {
  if (!state || !Array.isArray(state.weeks) || state.weeks.length === 0) return;
  const urlNav = opts.preferUrl === false ? null : readUrlNavParams();
  const storedRaw = idbStore.getNavState();
  const storedNav = (storedRaw && (!storedRaw.activeProfileId || storedRaw.activeProfileId === clientId))
    ? storedRaw
    : null;

  let targetWeek = null;
  if (urlNav?.weekNumber) {
    targetWeek = state.weeks.find((w) => Number(w.weekNumber) === urlNav.weekNumber) || state.weeks[urlNav.weekNumber - 1];
  }
  if (!targetWeek && storedNav) {
    targetWeek = state.weeks.find((w) => w.id === storedNav.activeWeekId)
      || state.weeks.find((w) => Number(w.weekNumber) === Number(storedNav.activeWeek));
  }
  if (!targetWeek) {
    targetWeek = state.weeks.find((w) => w.id === state.selectedWeekId) || state.weeks[0];
  }

  state.selectedWeekId = targetWeek.id;
  const sessions = targetWeek.sessions || [];
  let dayIdx = Math.max(0, Number(state.selectedDayIndex) || 0);

  if (urlNav?.dayNumber) {
    dayIdx = urlNav.dayNumber - 1;
  } else if (storedNav) {
    const byId = storedNav.activeSessionId ? sessions.findIndex((s) => s.id === storedNav.activeSessionId) : -1;
    const byOrder = storedNav.activeDayOrder ? sessions.findIndex((s) => s.dayOrder === storedNav.activeDayOrder) : -1;
    if (byId >= 0) dayIdx = byId;
    else if (byOrder >= 0) dayIdx = byOrder;
    else if (Number(storedNav.activeDay) > 0) dayIdx = Number(storedNav.activeDay) - 1;
  }
  state.selectedDayIndex = Math.max(0, Math.min(Math.max(0, sessions.length - 1), dayIdx));
}

export function resolveNavAfterWeeksReplace(state, prevSnap) {
  if (!state || !Array.isArray(state.weeks) || state.weeks.length === 0 || !prevSnap) return;
  let matchedWeek = state.weeks.find((w) => w.id === prevSnap.weekId);
  if (!matchedWeek && prevSnap.weekNumber != null) {
    matchedWeek = state.weeks.find((w) => Number(w.weekNumber) === Number(prevSnap.weekNumber));
  }
  if (!matchedWeek && typeof prevSnap.weekIndex === 'number') {
    matchedWeek = state.weeks[Math.max(0, Math.min(state.weeks.length - 1, prevSnap.weekIndex))];
  }
  if (!matchedWeek) matchedWeek = state.weeks[0];

  state.selectedWeekId = matchedWeek.id;
  const sessions = matchedWeek.sessions || [];
  if (sessions.length === 0) {
    state.selectedDayIndex = 0;
    return;
  }
  let matchedDayIdx = prevSnap.sessionId ? sessions.findIndex((s) => s.id === prevSnap.sessionId) : -1;
  if (matchedDayIdx < 0 && prevSnap.dayOrder != null) {
    matchedDayIdx = sessions.findIndex((s) => s.dayOrder === prevSnap.dayOrder);
  }
  if (matchedDayIdx < 0) {
    matchedDayIdx = Math.max(0, Math.min(sessions.length - 1, Number(prevSnap.dayIndex) || 0));
  }
  state.selectedDayIndex = matchedDayIdx;
}

export function saveStateLocal(stampUpdated = false) {
  if (stampUpdated && ctx.appState) ctx.appState.updatedAtMs = Date.now();
  idbStore.saveState(ctx.activeClientId, ctx.appState);
  if (typeof ctx.onRenderSyncStatus === 'function') ctx.onRenderSyncStatus();
}

export function queueSessionDelta(week, session) {
  if (!week || !session || !ctx.syncEngine) return;
  const now = Date.now();
  session.updatedAtMs = now;
  saveStateLocal(true);
  ctx.syncEngine.queueDelta('session', `${week.id}::${session.id}`, ctx.activeClientId, {
    week: { id: week.id, weekNumber: week.weekNumber, label: week.label, blockName: week.blockName },
    session: structuredClone(session),
    updatedAtMs: now
  });
}

export function queueAnchorDelta(liftKey) {
  const info = ctx.appState?.anchors?.[liftKey];
  if (!info || !ctx.syncEngine) return;
  const now = Date.now();
  info.updatedAtMs = now;
  saveStateLocal(true);
  ctx.syncEngine.queueDelta('anchor', liftKey, ctx.activeClientId, { liftKey, ...info, updatedAtMs: now });
}

export function queueE1RMDelta(record) {
  if (!record?.entryId || !ctx.syncEngine) return;
  const now = Date.now();
  record.updatedAtMs = now;
  ctx.syncEngine.queueDelta('e1rm', record.entryId, ctx.activeClientId, { ...record, updatedAtMs: now });
}

export function renderClientHeader() {
  const client = getActiveClient();
  const name = client?.name || 'Bé Mi';
  const badge = client?.programLabel || 'Program';

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('clientChipName', name);
  setText('brandBadge', badge);
  setText('traineeAddExLabel', `${name} — Add extra exercise / session note`);
  setText('preserveLogsLabel', `Keep logged sets, Saturday & ${name}'s added exercises`);
  const noteInput = document.getElementById('newExNote');
  if (noteInput) noteInput.placeholder = `e.g., ${name} wants extra upper glute work...`;
  const satEmptyEl = document.getElementById('saturdayEmptyDesc');
  if (satEmptyEl) satEmptyEl.textContent = `Open Saturday so ${name} can add exercises freely`;
}

export async function initAppContext({ onRenderAll, onRenderSyncStatus, onMarkTabsDirty }) {
  ctx.onRenderAll = onRenderAll;
  ctx.onRenderSyncStatus = onRenderSyncStatus;
  ctx.onMarkTabsDirty = onMarkTabsDirty || null;

  await idbStore.initStore();
  let reg = idbStore.getClientRegistry();
  if (!reg || !Array.isArray(reg.clients) || reg.clients.length === 0) {
    reg = getDefaultClientRegistry();
    await idbStore.saveClientRegistry(reg);
  }
  ctx.clientRegistry = reg;
  ctx.activeClientId = reg.clients.some((c) => c.id === reg.activeClientId) ? reg.activeClientId : reg.clients[0].id;
  ctx.appState = loadClientStateFor(ctx.activeClientId);
  ctx.customLibrary = idbStore.getCustomExercises(true);
  ctx.remoteLibraryCache = idbStore.getRemoteLibrary();

  ctx.syncEngine = createSyncEngine({
    store: idbStore,
    onSyncStateChange: () => {
      if (typeof ctx.onRenderSyncStatus === 'function') ctx.onRenderSyncStatus();
    },
    onRemoteMerged: ({ clientId, mergedState, clientRegistry, remoteChanged, silent }) => {
      if (clientRegistry && Array.isArray(clientRegistry.clients) && clientRegistry.clients.length > 0) {
        ctx.clientRegistry = clientRegistry;
      }
      if (clientId !== ctx.activeClientId) {
        if (typeof ctx.onRenderSyncStatus === 'function') ctx.onRenderSyncStatus();
        return;
      }
      if (mergedState) {
        const prevNav = snapshotActiveNav();
        ctx.appState = finalizeLoadedState(mergedState);
        resolveNavAfterWeeksReplace(ctx.appState, prevNav);
        persistNavState(true);
      }
      ctx.customLibrary = idbStore.getCustomExercises(true);

      // Avoid interrupting the user or causing zero-diff DOM flicker on silent polls
      if (silent && !remoteChanged) {
        if (typeof ctx.onRenderSyncStatus === 'function') ctx.onRenderSyncStatus();
        return;
      }
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      const isEditingStudioInput = !!(
        silent
        && activeEl
        && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName)
        && activeEl.closest?.('#coachStudioRoot')
      );
      if (isEditingStudioInput) {
        markTabsDirty();
        if (typeof ctx.onRenderSyncStatus === 'function') ctx.onRenderSyncStatus();
        return;
      }
      if (typeof ctx.onRenderAll === 'function') ctx.onRenderAll();
    }
  });
}

export function markTabsDirty(tabs) {
  if (typeof ctx.onMarkTabsDirty === 'function') ctx.onMarkTabsDirty(tabs);
}

export function triggerRenderAll() {
  if (typeof ctx.onRenderAll === 'function') ctx.onRenderAll();
}
