/**
 * MiTrack v9 Delta Sync Engine:
 * - Smart Merge inside sessions (preserves newer prescriptions + ALL completed `done: true` sets & notes)
 * - Soft-delete (`deletedAtMs` / `deleted_at`) prevents offline devices from resurrecting deleted sessions
 * - Last-Write-Wins (LWW) by timestamp for anchors, e1RM history, nutrition config/logs, and custom exercises
 * - Lossless sanitization removing rogue 200kg Deadlift record & collapsing duplicate SHEET_* e1RM entries
 * - Exponential backoff retry for IndexedDB outbox flushes
 */
import { PHANTOM_MUSCLE_NAMES, makeLogs, defaultAnchorsForNewClient } from '../data/defaultProgram.js';
import { isConfigured, selectRows, upsertRows } from './supabaseClient.js';

export const CORRUPTED_E1RM_ENTRY_IDS = new Set([
  'W_mxpfvjvf_1__EX_LIB_mxqynxpe_hka4'
]);

export function localizeLegacyText(str) {
  const s = String(str || '');
  if (!s) return '';
  return s
    .replace(/\bTuần\s+(\d+)/gi, 'Week $1')
    .replace(/Thứ\s*2/gi, 'Mon')
    .replace(/Thứ\s*3/gi, 'Tue')
    .replace(/Thứ\s*4/gi, 'Wed')
    .replace(/Thứ\s*5/gi, 'Thu')
    .replace(/Thứ\s*6/gi, 'Fri')
    .replace(/Thứ\s*7/gi, 'Sat')
    .replace(/Chủ\s*Nhật/gi, 'Sun')
    .replace(/^BUỔI\s+(\d+)$/i, 'SESSION $1')
    .replace(/Coach đang soạn giáo án/g, 'Program in progress')
    .replace(/Giãn cơ cuối buổi 10 phút/g, '10-min post-workout stretching')
    .replace(/Cardio cuối buổi 15 phút/g, '15-min post-workout cardio')
    .replace(/Đi bộ nghiêng 15 phút cuối buổi/g, '15-min post-workout incline walk')
    .replace(/Đi bộ nghiêng 15 phút/g, '15-min incline walk')
    .replace(/Đi bộ nhẹ 10 phút/g, '10-min light walk')
    .replace(/Đi bộ thư giãn 15 phút/g, '15-min easy walk')
    .replace(/Giãn cơ hông & đi bộ nhẹ 15 phút/g, 'Hip stretch & 15-min light walk')
    .replace(/Đi bộ dốc Zone 2 \(25–30 phút • HR 120–130 bpm\)/g, 'Zone 2 incline walk (25–30 min • HR 120–130 bpm)')
    .replace(/Gợi ý /g, 'Suggested ')
    .replace(/Giữ 2 set/g, 'Keep 2 sets');
}

function normalizeYearNum(rawYear) {
  const y = parseInt(rawYear, 10);
  if (!Number.isFinite(y)) return NaN;
  return y < 100 ? y + 2000 : y;
}

function parseExplicitWeekdayPrefix(dayShort) {
  const raw = String(dayShort || '').trim().toLowerCase();
  const m = raw.match(/^(thứ\s*([2-7])|t([2-7])(?:\b|\s|\()|chủ\s*nhật|cn(?:\b|\s|\()|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)/i);
  if (!m) return null;
  if (m[2]) return parseInt(m[2], 10) - 2;
  if (m[3]) return parseInt(m[3], 10) - 2;
  const tok = m[1].replace(/\s+/g, ' ').trim();
  if (tok.startsWith('chủ') || tok.startsWith('cn') || tok.startsWith('sun')) return 6;
  if (tok.startsWith('mon')) return 0;
  if (tok.startsWith('tue')) return 1;
  if (tok.startsWith('wed')) return 2;
  if (tok.startsWith('thu')) return 3;
  if (tok.startsWith('fri')) return 4;
  if (tok.startsWith('sat')) return 5;
  return null;
}

function weekdayIdxForDate(y, mo, d) {
  const dt = new Date(y, mo - 1, d);
  if (Number.isNaN(dt.getTime()) || dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return -1;
  const jsDay = dt.getDay();
  return jsDay === 0 ? 6 : jsDay - 1;
}

export function inferYearForMonthDay(mo, d, { weekLabel = '', isoDate = '', explicitWeekdayIdx = null } = {}) {
  const isoMatch = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) return parseInt(isoMatch[1], 10);

  const labelStr = String(weekLabel || '');
  const rangeMatch = labelStr.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*[-–]\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (rangeMatch) {
    const startMonth = parseInt(rangeMatch[2], 10);
    const endMonth = parseInt(rangeMatch[5], 10);
    const startYear = rangeMatch[3] ? normalizeYearNum(rangeMatch[3]) : NaN;
    const endYear = rangeMatch[6] ? normalizeYearNum(rangeMatch[6]) : NaN;
    if (Number.isFinite(endYear)) {
      if (startMonth > endMonth) {
        return mo >= startMonth ? endYear - 1 : endYear;
      }
      return endYear;
    }
    if (startMonth > endMonth) {
      const ym = labelStr.match(/\b(20\d{2})\b/);
      const startYr = Number.isFinite(startYear)
        ? startYear
        : (ym ? parseInt(ym[1], 10) : (new Date().getFullYear() || 2026));
      return mo >= startMonth ? startYr : startYr + 1;
    }
  }

  const ym = labelStr.match(/\b(20\d{2})\b/);
  const baseYear = ym ? parseInt(ym[1], 10) : (new Date().getFullYear() || 2026);
  if (explicitWeekdayIdx != null && explicitWeekdayIdx >= 0 && explicitWeekdayIdx <= 6) {
    for (const cand of [baseYear, baseYear - 1, baseYear + 1]) {
      if (weekdayIdxForDate(cand, mo, d) === explicitWeekdayIdx) return cand;
    }
  }
  return baseYear;
}

export function resolveWeekdayFromShort(dayShort, fallbackOrder = 1, opts = {}) {
  const dayNamesEN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const explicitWeekdayIdx = parseExplicitWeekdayPrefix(dayShort);
  const isoMatch = String(opts?.isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);

  let y = 0;
  let mo = 0;
  let d = 0;
  if (isoMatch) {
    y = parseInt(isoMatch[1], 10);
    mo = parseInt(isoMatch[2], 10);
    d = parseInt(isoMatch[3], 10);
  } else {
    const m = String(dayShort || '').match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (!m) {
      const idx = explicitWeekdayIdx !== null
        ? explicitWeekdayIdx
        : Math.min(6, Math.max(0, (fallbackOrder || 1) - 1));
      return { dayName: dayNamesEN[idx], dayOrder: idx + 1, dateText: '', isoDate: '' };
    }
    d = parseInt(m[1], 10);
    mo = parseInt(m[2], 10);
    y = m[3]
      ? normalizeYearNum(m[3])
      : inferYearForMonthDay(mo, d, { weekLabel: opts?.weekLabel || '', explicitWeekdayIdx });
  }

  const dateText = `${String(d).padStart(2, '0')}/${String(mo).padStart(2, '0')}`;
  const orderIdx = weekdayIdxForDate(y, mo, d);
  if (orderIdx < 0) {
    const idx = explicitWeekdayIdx !== null
      ? explicitWeekdayIdx
      : Math.min(6, Math.max(0, (fallbackOrder || 1) - 1));
    return { dayName: dayNamesEN[idx], dayOrder: idx + 1, dateText, isoDate: '' };
  }

  const isoDate = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return {
    dayName: dayNamesEN[orderIdx],
    dayOrder: orderIdx + 1,
    dateText,
    isoDate
  };
}

export function sanitizeWeeksData(weeks) {
  if (!Array.isArray(weeks)) return [];
  const cleaned = [];

  weeks.forEach((w, wIdx) => {
    if (!w || !Array.isArray(w.sessions)) return;
    const cleanSessions = [];

    w.sessions.forEach((s, sIdx) => {
      if (!s || !Array.isArray(s.exercises)) return;
      if (s.deletedAtMs) return; // Keep soft-deleted sessions hidden in active UI
      const cleanExList = [];

      s.exercises.forEach((ex) => {
        if (!ex || !ex.name) return;
        const upperName = String(ex.name).trim().toUpperCase();
        if (PHANTOM_MUSCLE_NAMES.has(upperName)) return;

        let fixedTarget = ex.target || 'GLUTE';
        if (upperName.indexOf('REAR DELT') !== -1) fixedTarget = 'REAR DELT';
        const isMobility = !!ex.isMobility || /^MOB-/i.test(ex.libCode || '') || String(fixedTarget).toUpperCase() === 'MOBILITY';

        let fixedNote = localizeLegacyText(String(ex.note || '').trim());
        if (/^[xX\-]+$/.test(fixedNote)) fixedNote = '';

        const logs = Array.isArray(ex.logs) && ex.logs.length > 0
          ? ex.logs.map((l, idx) => ({
            set: l.set || idx + 1,
            load: Number(l.load) || 0,
            reps: Math.max(1, parseInt(l.reps, 10) || ex.reps || 8),
            rpe: Math.min(10, Math.max(5, Number(l.rpe) || 8)),
            done: !!l.done,
            ...(l.updatedAtMs ? { updatedAtMs: Number(l.updatedAtMs) } : {})
          }))
          : makeLogs(ex.sets || 3, ex.load || 0, ex.reps || 8, isMobility ? 6.0 : 8.0);

        cleanExList.push({
          ...ex,
          name: upperName,
          target: fixedTarget,
          isMobility,
          note: fixedNote,
          sets: logs.length,
          logs
        });
      });

      const isCustomSat = !!s.isCustomSaturday || s.dayOrder === 6 || /^(Thứ 7|Sat)/i.test(s.dayShort || '');
      if (cleanExList.length === 0 && !isCustomSat && !s.isBlankSession) return;

      const resolved = resolveWeekdayFromShort(s.dayShort, s.dayOrder || (sIdx + 1), {
        weekLabel: w.label || '',
        isoDate: s.isoDate || ''
      });
      const fixedDayShort = resolved.dateText ? `${resolved.dayName} (${resolved.dateText})` : resolved.dayName;

      let fixedDateLabel = localizeLegacyText(s.dateLabel || '');
      if (resolved.dateText) {
        const blk = w.blockName || 'Block 1';
        const wk = w.weekNumber || (wIdx + 1);
        fixedDateLabel = `${resolved.dayName}, ${resolved.dateText} • ${blk} • Week ${wk}`;
      }

      cleanSessions.push({
        ...s,
        dayOrder: resolved.dayOrder,
        dayShort: fixedDayShort,
        isoDate: resolved.isoDate || s.isoDate || '',
        dateLabel: fixedDateLabel,
        title: localizeLegacyText(s.title || ''),
        focus: localizeLegacyText(s.focus || ''),
        cardio: localizeLegacyText(s.cardio || ''),
        exercises: cleanExList
      });
    });

    if (cleanSessions.length > 0) {
      cleanSessions.sort((a, b) => (a.dayOrder || 99) - (b.dayOrder || 99));
      cleaned.push({
        ...w,
        label: localizeLegacyText(w.label || ''),
        sessions: cleanSessions
      });
    }
  });

  return cleaned;
}

export function sanitizeAndDedupeE1RMHistory(history, opts = {}) {
  const includeDeleted = !!opts.includeDeleted;
  const byId = new Map();
  (Array.isArray(history) ? history : []).forEach((item) => {
    if (!item || !item.entryId) return;
    if (CORRUPTED_E1RM_ENTRY_IDS.has(item.entryId)) return;
    const prev = byId.get(item.entryId);
    if (!prev || (Number(item.updatedAtMs) || 0) >= (Number(prev.updatedAtMs) || 0)) {
      byId.set(item.entryId, item);
    }
  });

  const bySemanticKey = new Map();
  Array.from(byId.values()).forEach((item) => {
    const isSheet = String(item.source || '').toLowerCase() === 'sheet' || String(item.entryId || '').startsWith('SHEET_');
    const dedupeKey = isSheet
      ? `SHEET|${item.lift}|${item.sortKey}|${item.load}|${item.reps}|${item.e1rm}`
      : `APP|${item.entryId}`;
    const prev = bySemanticKey.get(dedupeKey);
    if (!prev || (Number(item.updatedAtMs) || 0) >= (Number(prev.updatedAtMs) || 0)) {
      bySemanticKey.set(dedupeKey, item);
    }
  });

  return Array.from(bySemanticKey.values())
    .filter((item) => includeDeleted || !item.deleted)
    .sort((a, b) => (a.sortKey || 0) - (b.sortKey || 0));
}

export function mergeE1RMHistory(baseHistory, incomingHistory, opts = {}) {
  return sanitizeAndDedupeE1RMHistory(
    (Array.isArray(baseHistory) ? baseHistory : []).concat(
      Array.isArray(incomingHistory) ? incomingHistory : []
    ),
    opts
  );
}

export function recomputeAllAnchorStats(state) {
  const lifts = ['DEADLIFT', 'HIP THRUST', 'SQUAT', 'BENCH PRESS'];
  if (!state.anchors) state.anchors = {};
  state.e1rmHistory = sanitizeAndDedupeE1RMHistory(state.e1rmHistory, { includeDeleted: true });
  const activeHistory = state.e1rmHistory.filter((h) => !h.deleted);
  lifts.forEach((lift) => {
    if (!state.anchors[lift]) state.anchors[lift] = { anchor: 60, latest: 60, peak: 60, tests: 0 };
    const entries = activeHistory.filter((h) => h.lift === lift).sort((a, b) => (a.sortKey || 0) - (b.sortKey || 0));
    if (entries.length > 0) {
      state.anchors[lift].tests = entries.length;
      state.anchors[lift].latest = entries[entries.length - 1].e1rm;
      state.anchors[lift].peak = Math.max(...entries.map((e) => Number(e.e1rm) || 0));
    }
  });
}

export function sessionMatchKey(w, s) {
  const wk = w?.weekNumber || '';
  const day = s?.dayOrder || s?.dayShort || '';
  return `${wk}__${day}`;
}

/**
 * Pure Last-Write-Wins merge comparing updatedAtMs (or ISO updatedAt).
 */
export function mergeLwwByTimestamp(localItem, remoteItem) {
  if (!localItem && !remoteItem) return null;
  if (!localItem) return remoteItem;
  if (!remoteItem) return localItem;
  const localTs = Number(localItem.updatedAtMs) || (localItem.updatedAt ? Date.parse(localItem.updatedAt) : 0) || 0;
  const remoteTs = Number(remoteItem.updatedAtMs) || (remoteItem.updatedAt ? Date.parse(remoteItem.updatedAt) : 0) || 0;
  return remoteTs >= localTs ? remoteItem : localItem;
}

/**
 * Returns true if a session has real user edits, completed sets, notes, or soft-delete tombstones
 * (distinguishes user-authored sessions from untouched factory-default placeholders).
 */
export function sessionHasUserActivity(session) {
  if (!session) return false;
  if (Number(session.updatedAtMs) > 0) return true;
  if (session.deletedAtMs) return true;
  if (session.cardioDone) return true;
  return (Array.isArray(session.exercises) ? session.exercises : []).some((ex) => {
    if (!ex) return false;
    if (Number(ex.updatedAtMs) > 0) return true;
    if (ex.addedByMi) return true;
    if (String(ex.traineeNote || '').trim()) return true;
    return (Array.isArray(ex.logs) ? ex.logs : []).some((l) => l && l.done);
  });
}

function sessionHasExtraCompletedData(mergedSession, remoteSession) {
  if (!mergedSession || !remoteSession) return false;
  if (mergedSession.cardioDone && !remoteSession.cardioDone) return true;
  const rById = new Map();
  (Array.isArray(remoteSession.exercises) ? remoteSession.exercises : []).forEach((ex) => {
    if (ex?.id) rById.set(ex.id, ex);
  });
  for (const mEx of (Array.isArray(mergedSession.exercises) ? mergedSession.exercises : [])) {
    if (!mEx) continue;
    const rEx = mEx.id ? rById.get(mEx.id) : null;
    const mLogs = Array.isArray(mEx.logs) ? mEx.logs : [];
    const mHasDone = mLogs.some((l) => l && l.done);
    if (!rEx) {
      if (mHasDone) return true;
      continue;
    }
    if (String(mEx.traineeNote || '').trim() && !String(rEx.traineeNote || '').trim()) return true;
    const rLogs = Array.isArray(rEx.logs) ? rEx.logs : [];
    for (let i = 0; i < mLogs.length; i++) {
      if (mLogs[i]?.done && !rLogs[i]?.done) return true;
    }
  }
  return false;
}

/**
 * Merges two exercise log arrays, guaranteeing NO completed set (`done: true`) is ever lost,
 * while allowing the newer side (e.g., Coach edit) to cleanly reduce uncompleted set counts.
 */
function mergeExerciseLogs(localEx, remoteEx, localSessionNewer) {
  const lLogs = Array.isArray(localEx?.logs) ? localEx.logs : [];
  const rLogs = Array.isArray(remoteEx?.logs) ? remoteEx.logs : [];
  const primaryLogs = localSessionNewer ? lLogs : rLogs;
  const secondaryLogs = localSessionNewer ? rLogs : lLogs;
  const maxLen = Math.max(primaryLogs.length, secondaryLogs.length);
  const merged = [];

  for (let i = 0; i < maxLen; i++) {
    const p = primaryLogs[i];
    const s = secondaryLogs[i];
    if (p && !s) {
      merged.push({ ...p, set: merged.length + 1 });
    } else if (!p && s) {
      // Newer side reduced set count: retain extra older set ONLY if already completed
      if (s.done) {
        merged.push({ ...s, set: merged.length + 1 });
      }
    } else if (p.done && !s.done) {
      merged.push({ ...p, set: merged.length + 1 });
    } else if (!p.done && s.done) {
      merged.push({ ...s, set: merged.length + 1 });
    } else if (p.done && s.done) {
      const l = localSessionNewer ? p : s;
      const r = localSessionNewer ? s : p;
      const lTs = Number(l.updatedAtMs) || Number(localEx?.updatedAtMs) || 0;
      const rTs = Number(r.updatedAtMs) || Number(remoteEx?.updatedAtMs) || 0;
      const winner = rTs > lTs ? r : (lTs > rTs ? l : p);
      merged.push({ ...winner, set: merged.length + 1, done: true });
    } else {
      merged.push({ ...p, set: merged.length + 1 });
    }
  }
  return merged;
}

/**
 * Smart Merge for a single workout session:
 * 1. Respect soft-delete tombstones (`deletedAtMs`) so offline devices never resurrect deleted sessions.
 * 2. Take the newer session's metadata & exercise list/order/prescriptions.
 * 3. ALWAYS preserve every `done: true` set and non-empty `traineeNote` from either device.
 */
export function mergeSessionSmart(localSession, remoteSession) {
  if (!localSession && !remoteSession) return null;
  if (!localSession) return structuredClone(remoteSession);
  if (!remoteSession) return structuredClone(localSession);

  const lUpd = Number(localSession.updatedAtMs) || 0;
  const rUpd = Number(remoteSession.updatedAtMs) || 0;
  const lDel = Number(localSession.deletedAtMs) || 0;
  const rDel = Number(remoteSession.deletedAtMs) || 0;

  const latestDel = Math.max(lDel, rDel);
  if (latestDel > 0 && latestDel >= Math.max(lUpd, rUpd)) {
    const base = rDel >= lDel ? remoteSession : localSession;
    return { ...structuredClone(base), deletedAtMs: latestDel, updatedAtMs: Math.max(lUpd, rUpd, latestDel) };
  }

  const localNewer = lUpd > rUpd;
  const primary = structuredClone(localNewer ? localSession : remoteSession);
  const secondary = localNewer ? remoteSession : localSession;

  primary.cardioDone = !!(localSession.cardioDone || remoteSession.cardioDone);
  primary.deletedAtMs = null;
  primary.updatedAtMs = Math.max(lUpd, rUpd);

  const secById = new Map();
  const secByName = new Map();
  (Array.isArray(secondary.exercises) ? secondary.exercises : []).forEach((ex) => {
    if (!ex) return;
    if (ex.id) secById.set(ex.id, ex);
    const nameKey = String(ex.name || '').trim().toUpperCase();
    if (nameKey) {
      if (!secByName.has(nameKey)) secByName.set(nameKey, []);
      secByName.get(nameKey).push(ex);
    }
  });

  const matchedSecondaryIds = new Set();
  primary.exercises = (Array.isArray(primary.exercises) ? primary.exercises : []).map((pEx) => {
    let sEx = pEx.id ? secById.get(pEx.id) : null;
    if (!sEx) {
      const nameKey = String(pEx.name || '').trim().toUpperCase();
      const candidates = secByName.get(nameKey);
      if (candidates && candidates.length > 0) sEx = candidates.shift();
    }
    if (!sEx) return pEx;
    if (sEx.id) matchedSecondaryIds.add(sEx.id);

    const localEx = localNewer ? pEx : sEx;
    const remoteEx = localNewer ? sEx : pEx;
    const mergedLogs = mergeExerciseLogs(localEx, remoteEx, localNewer);
    const mergedNote = (pEx.traineeNote && pEx.traineeNote.trim())
      ? pEx.traineeNote
      : (sEx.traineeNote || '');

    return {
      ...pEx,
      logs: mergedLogs,
      sets: mergedLogs.length,
      traineeNote: mergedNote,
      updatedAtMs: Math.max(Number(pEx.updatedAtMs) || 0, Number(sEx.updatedAtMs) || 0)
    };
  });

  // Preserve any exercise added on the older side that already has completed sets (`done: true`)
  (Array.isArray(secondary.exercises) ? secondary.exercises : []).forEach((sEx) => {
    if (!sEx || (sEx.id && matchedSecondaryIds.has(sEx.id))) return;
    const alreadyExists = primary.exercises.some((pEx) => pEx.id && sEx.id && pEx.id === sEx.id);
    if (alreadyExists) return;
    const hasCompleted = (sEx.logs || []).some((l) => l && l.done);
    if (hasCompleted && !sEx.deletedAtMs) {
      primary.exercises.push(structuredClone(sEx));
    }
  });

  return primary;
}

export function mergeCompletedLogs(targetWeeks, sourceWeeks) {
  if (!Array.isArray(sourceWeeks) || sourceWeeks.length === 0) return targetWeeks;
  const outWeeks = structuredClone(targetWeeks);

  const sourceMap = new Map();
  sourceWeeks.forEach((sw) => {
    (sw.sessions || []).forEach((ss) => {
      if (ss.deletedAtMs) return;
      sourceMap.set(sessionMatchKey(sw, ss), ss);
    });
  });

  outWeeks.forEach((tw) => {
    (tw.sessions || []).forEach((ts, sIdx) => {
      const hit = sourceMap.get(sessionMatchKey(tw, ts));
      if (!hit) return;
      tw.sessions[sIdx] = mergeSessionSmart(hit, ts);
    });

    const hasSat = (tw.sessions || []).some((s) => s.dayOrder === 6 || /^Sat/i.test(s.dayShort || ''));
    if (!hasSat) {
      const srcWeek = sourceWeeks.find((sw) => sw.id === tw.id || Number(sw.weekNumber) === Number(tw.weekNumber));
      if (srcWeek) {
        (srcWeek.sessions || []).forEach((ss) => {
          if (ss.deletedAtMs) return;
          if (ss.isCustomSaturday || ss.dayOrder === 6) {
            tw.sessions.push(structuredClone(ss));
          }
        });
        tw.sessions.sort((a, b) => (a.dayOrder || 99) - (b.dayOrder || 99));
      }
    }
  });

  return outWeeks;
}

export function buildSessionRowId(clientId, weekId, sessionId) {
  return `${clientId}::${weekId}::${sessionId}`;
}

export function sessionToSupabaseRow(clientId, week, session) {
  const updatedAtMs = Number(session.updatedAtMs) || Date.now();
  return {
    id: buildSessionRowId(clientId, week.id, session.id),
    client_id: clientId,
    week_id: week.id,
    week_number: Number(week.weekNumber) || 1,
    week_label: week.label || `Week ${week.weekNumber || 1}`,
    block_name: week.blockName || 'Block 1',
    day_order: Number(session.dayOrder) || 1,
    day_short: session.dayShort || '',
    date_label: session.dateLabel || '',
    title: session.title || '',
    focus: session.focus || '',
    cardio: session.cardio || '',
    cardio_done: !!session.cardioDone,
    exercises_json: Array.isArray(session.exercises) ? session.exercises : [],
    deleted_at: session.deletedAtMs ? new Date(session.deletedAtMs).toISOString() : null,
    updated_at: new Date(updatedAtMs).toISOString()
  };
}

export function supabaseRowToSession(row) {
  return {
    id: row.id.includes('::') ? row.id.split('::').slice(2).join('::') : row.id,
    dayOrder: Number(row.day_order) || 1,
    dayShort: row.day_short || '',
    dateLabel: row.date_label || '',
    title: row.title || '',
    focus: row.focus || '',
    cardio: row.cardio || '',
    cardioDone: !!row.cardio_done,
    isBlankSession: Array.isArray(row.exercises_json) && row.exercises_json.length === 0,
    isCustomSaturday: Number(row.day_order) === 6 || /^Sat/i.test(row.day_short || ''),
    exercises: Array.isArray(row.exercises_json) ? row.exercises_json : [],
    deletedAtMs: row.deleted_at ? Date.parse(row.deleted_at) : null,
    updatedAtMs: row.updated_at ? Date.parse(row.updated_at) : 0
  };
}

/**
 * Reconstructs & Smart-Merges `weeks` from Supabase `program_sessions` rows.
 * Never mutates `selectedWeekId` or `selectedDayIndex`.
 * Drops untouched factory-default placeholder sessions when Supabase already has an active program.
 */
export function mergeClientProgramsSmart(localState, remoteRows, opts = {}) {
  if (!Array.isArray(remoteRows) || remoteRows.length === 0) return localState;

  const baseState = localState && typeof localState === 'object'
    ? localState
    : {
      activeTab: 'TRAINEE',
      selectedWeekId: '',
      selectedDayIndex: 0,
      selectedChartLift: 'DEADLIFT',
      updatedAtMs: 0,
      anchors: defaultAnchorsForNewClient(),
      e1rmHistory: [],
      weeks: []
    };

  const hasActiveRemote = remoteRows.some((r) => r && !r.deleted_at);
  const pendingKeys = opts?.pendingSessionKeys instanceof Set ? opts.pendingSessionKeys : null;

  const weekMap = new Map();
  const localSessionMap = new Map();

  (baseState.weeks || []).forEach((w) => {
    weekMap.set(w.id, {
      id: w.id,
      blockName: w.blockName || 'Block 1',
      weekNumber: Number(w.weekNumber) || 1,
      label: w.label || `Week ${w.weekNumber || 1}`,
      targetGluteSets: w.targetGluteSets || 24,
      targetBackSets: w.targetBackSets || 16,
      sessions: []
    });
    (w.sessions || []).forEach((s) => {
      localSessionMap.set(`${w.id}::${s.id}`, { week: w, session: s });
    });
  });

  const handledKeys = new Set();
  const allMergedSessionsByWeek = new Map();

  remoteRows.forEach((row) => {
    const weekId = row.week_id;
    const remoteSession = supabaseRowToSession(row);
    const key = `${weekId}::${remoteSession.id}`;
    handledKeys.add(key);

    const localHit = localSessionMap.get(key);
    if (!weekMap.has(weekId)) {
      weekMap.set(weekId, {
        id: weekId,
        blockName: row.block_name || 'Block 1',
        weekNumber: Number(row.week_number) || 1,
        label: row.week_label || `Week ${row.week_number || 1}`,
        targetGluteSets: 24,
        targetBackSets: 16,
        sessions: []
      });
    } else {
      const weekObj = weekMap.get(weekId);
      const remoteNewerOrEq = remoteSession.updatedAtMs >= (Number(localHit?.session?.updatedAtMs) || 0);
      if (row.week_label) {
        const remoteHasYear = /\b20\d{2}\b/.test(row.week_label);
        const localHasYear = /\b20\d{2}\b/.test(weekObj.label || '');
        if (remoteNewerOrEq || (remoteHasYear && !localHasYear)) {
          weekObj.label = row.week_label;
        }
      }
      if (remoteNewerOrEq) {
        if (row.block_name) weekObj.blockName = row.block_name;
        if (row.week_number) weekObj.weekNumber = Number(row.week_number);
      }
    }

    const merged = localHit ? mergeSessionSmart(localHit.session, remoteSession) : remoteSession;
    if (merged && !merged.deletedAtMs) {
      if (!allMergedSessionsByWeek.has(weekId)) allMergedSessionsByWeek.set(weekId, []);
      allMergedSessionsByWeek.get(weekId).push(merged);
    }
  });

  // Retain local sessions not present remotely ONLY if they are real user-authored/pending edits
  // (never keep untouched factory-default weeks as phantom duplicates once Supabase has active rows).
  localSessionMap.forEach(({ week, session }, key) => {
    if (handledKeys.has(key)) return;
    if (session.deletedAtMs) return;
    const isPending = !!(pendingKeys && pendingKeys.has(key));
    if (hasActiveRemote && !isPending && !sessionHasUserActivity(session)) return;
    if (!allMergedSessionsByWeek.has(week.id)) allMergedSessionsByWeek.set(week.id, []);
    allMergedSessionsByWeek.get(week.id).push(session);
  });

  const mergedWeeks = Array.from(weekMap.values())
    .map((w) => {
      const sessions = (allMergedSessionsByWeek.get(w.id) || [])
        .sort((a, b) => (a.dayOrder || 99) - (b.dayOrder || 99));
      return { ...w, sessions };
    })
    .filter((w) => w.sessions.length > 0)
    .sort((a, b) => (a.weekNumber || 0) - (b.weekNumber || 0));

  return {
    ...baseState,
    weeks: mergedWeeks
  };
}

function mergeClientRegistries(localReg, remoteRows) {
  if (!Array.isArray(remoteRows) || remoteRows.length === 0) {
    return { registry: localReg, changed: false };
  }
  const base = localReg && Array.isArray(localReg.clients)
    ? structuredClone(localReg)
    : { activeClientId: 'be-mi', clients: [] };
  const byId = new Map(base.clients.map((c) => [c.id, c]));
  let changed = false;

  remoteRows.forEach((row) => {
    if (!row || !row.id) return;
    const remoteTs = row.updated_at ? Date.parse(row.updated_at) : 0;
    const remoteLabel = typeof row.program_meta?.programLabel === 'string'
      ? row.program_meta.programLabel.trim()
      : '';
    const existing = byId.get(row.id);
    if (!existing) {
      const next = {
        id: row.id,
        name: row.name || row.id,
        programLabel: remoteLabel || 'Program',
        createdAt: remoteTs || Date.now(),
        updatedAtMs: remoteTs
      };
      base.clients.push(next);
      byId.set(row.id, next);
      changed = true;
    } else {
      const localTs = Number(existing.updatedAtMs) || 0;
      if (remoteTs > localTs) {
        if (row.name && row.name !== existing.name) {
          existing.name = row.name;
          changed = true;
        }
        if (remoteLabel && remoteLabel !== existing.programLabel) {
          existing.programLabel = remoteLabel;
          changed = true;
        }
        existing.updatedAtMs = remoteTs;
      }
    }
  });

  if (!base.activeClientId && base.clients.length > 0) {
    base.activeClientId = base.clients[0].id;
  }
  return { registry: base, changed };
}

async function withBackoff(fn, maxAttempts = 3) {
  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt - 1)));
      }
    }
  }
  throw lastErr;
}

export function createSyncEngine({ store, onSyncStateChange, onRemoteMerged }) {
  let syncTimer = null;
  let isSyncing = false;
  let activeSyncPromise = null;
  let pendingFollowUp = null;
  let lastError = null;

  function emit() {
    if (typeof onSyncStateChange === 'function') {
      onSyncStateChange({
        isSyncing,
        lastError,
        pendingCount: store.getOutbox().length,
        configured: isConfigured(store.getSupabaseConfig())
      });
    }
  }

  function scheduleSync(delayMs = 1500, extraOpts = null) {
    clearTimeout(syncTimer);
    const cfg = store.getSupabaseConfig();
    if (!isConfigured(cfg) || !cfg.autoSync) {
      emit();
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      emit();
      return;
    }
    syncTimer = setTimeout(() => {
      syncNow({ silent: true, ...(extraOpts || {}) }).catch(() => {});
    }, delayMs);
    if (typeof syncTimer?.unref === 'function') syncTimer.unref();
  }

  async function queueDelta(entityType, entityId, clientId, payload) {
    const id = `${entityType}__${clientId}__${entityId}`;
    await store.enqueueOutbox({
      id,
      entityType,
      entityId,
      clientId,
      payload,
      updatedAtMs: Number(payload?.updatedAtMs) || Date.now(),
      retries: 0
    });
    emit();
    scheduleSync(1500);
  }

  async function pushOutboxRows(cfg, entries) {
    const byType = new Map();
    for (const entry of entries) {
      if (!byType.has(entry.entityType)) byType.set(entry.entityType, []);
      byType.get(entry.entityType).push(entry);
    }

    const flushedEntries = [];

    const runGroup = async (entityType, table, onConflict, mapFn) => {
      const list = byType.get(entityType);
      if (!list || list.length === 0) return;
      const rows = list.map(mapFn).filter(Boolean);
      if (rows.length > 0) {
        await withBackoff(() => upsertRows(cfg, table, rows, onConflict));
      }
      list.forEach((e) => flushedEntries.push({ id: e.id, seq: e.seq, updatedAtMs: e.updatedAtMs }));
    };

    await runGroup('client', 'clients', 'id', (e) => ({
      id: e.clientId,
      name: e.payload.name || e.clientId,
      program_meta: {
        ...(e.payload.programMeta || {}),
        ...(e.payload.programLabel ? { programLabel: e.payload.programLabel } : {})
      },
      updated_at: new Date(e.updatedAtMs).toISOString()
    }));

    await runGroup('session', 'program_sessions', 'id', (e) => {
      if (!e.payload?.week || !e.payload?.session) return null;
      return sessionToSupabaseRow(e.clientId, e.payload.week, e.payload.session);
    });

    await runGroup('anchor', 'strength_anchors', 'client_id,lift_key', (e) => ({
      client_id: e.clientId,
      lift_key: e.payload.liftKey,
      anchor_kg: Number(e.payload.anchor) || 0,
      latest_kg: Number(e.payload.latest) || 0,
      peak_kg: Number(e.payload.peak) || 0,
      tests_count: Number(e.payload.tests) || 0,
      updated_at: new Date(e.updatedAtMs).toISOString()
    }));

    await runGroup('e1rm', 'e1rm_history', 'client_id,entry_id', (e) => {
      const h = e.payload;
      if (!h || !h.entryId || CORRUPTED_E1RM_ENTRY_IDS.has(h.entryId)) return null;
      return {
        client_id: e.clientId,
        entry_id: h.entryId,
        lift_key: h.lift,
        recorded_date: h.date || '',
        sort_key: Number(h.sortKey) || 0,
        load_kg: Number(h.load) || 0,
        reps: Number(h.reps) || 0,
        rpe: Number(h.rpe) || 8,
        e1rm_kg: Number(h.e1rm) || 0,
        source: h.source || 'app',
        deleted: !!h.deleted,
        updated_at: new Date(e.updatedAtMs).toISOString()
      };
    });

    await runGroup('nutrition_config', 'nutrition_configs', 'client_id', (e) => ({
      client_id: e.clientId,
      config_json: e.payload.config || e.payload,
      updated_at: new Date(e.updatedAtMs).toISOString()
    }));

    await runGroup('nutrition_log', 'nutrition_logs', 'client_id,log_date', (e) => ({
      client_id: e.clientId,
      log_date: e.payload.dateKey,
      water_ml: Math.max(0, Math.round(Number(e.payload.dayLog?.waterMl) || 0)),
      steps: Math.max(0, Math.round(Number(e.payload.dayLog?.steps) || 0)),
      meals_json: e.payload.dayLog?.meals || {},
      updated_at: new Date(e.updatedAtMs).toISOString()
    }));

    await runGroup('custom_exercise', 'custom_exercises', 'code', (e) => ({
      code: e.payload.code,
      item_json: e.payload,
      deleted_at: e.payload.deletedAtMs ? new Date(e.payload.deletedAtMs).toISOString() : null,
      updated_at: new Date(e.updatedAtMs).toISOString()
    }));

    if (typeof store.clearOutboxEntries === 'function') {
      await store.clearOutboxEntries(flushedEntries);
    } else {
      await store.clearOutboxIds(flushedEntries.map((e) => e.id));
    }
    return flushedEntries.length;
  }

  async function pullAndMergeClient(cfg, clientId) {
    const [clientRows, sessionRows, anchorRows, historyRows, nutriCfgRows, nutriLogRows, customExRows] = await Promise.all([
      selectRows(cfg, 'clients', { select: '*' }).catch(() => []),
      selectRows(cfg, 'program_sessions', { client_id: `eq.${clientId}`, select: '*' }),
      selectRows(cfg, 'strength_anchors', { client_id: `eq.${clientId}`, select: '*' }),
      selectRows(cfg, 'e1rm_history', { client_id: `eq.${clientId}`, select: '*' }),
      selectRows(cfg, 'nutrition_configs', { client_id: `eq.${clientId}`, select: '*' }),
      selectRows(cfg, 'nutrition_logs', { client_id: `eq.${clientId}`, select: '*' }),
      selectRows(cfg, 'custom_exercises', { select: '*' })
    ]);

    const regMerge = mergeClientRegistries(store.getClientRegistry(), clientRows);
    if (regMerge.changed && regMerge.registry) {
      await store.saveClientRegistry(regMerge.registry);
    }

    const safeSessionRows = Array.isArray(sessionRows) ? sessionRows : [];
    const activeRemoteRows = safeSessionRows.filter((r) => r && !r.deleted_at);
    const pendingSessionKeys = new Set(
      store.getOutbox(clientId)
        .filter((e) => e.entityType === 'session' && e.entityId)
        .map((e) => e.entityId)
    );

    const localState = store.getState(clientId);
    const buildDigest = (st) => JSON.stringify({
      weeks: st?.weeks || [],
      anchors: st?.anchors || {},
      e1rm: st?.e1rmHistory || [],
      nutriCfg: store.getNutritionConfig(clientId) || null,
      nutriLogs: store.getNutritionLogs(clientId) || {},
      customEx: store.getCustomExercises(true) || []
    });
    const beforeDigest = buildDigest(localState);
    let mergedState = (localState || safeSessionRows.length > 0)
      ? mergeClientProgramsSmart(localState, safeSessionRows, { pendingSessionKeys })
      : null;

    let reconciledCount = 0;

    if (mergedState) {
      // Self-healing bidirectional reconciliation: if any non-outbox local session is strictly newer
      // than Supabase (e.g., an earlier push was interrupted) or merged local completed sets onto
      // a newer remote Coach edit, push the converged session back up automatically.
      if (safeSessionRows.length > 0) {
        const remoteByKey = new Map();
        safeSessionRows.forEach((row) => {
          const rs = supabaseRowToSession(row);
          remoteByKey.set(`${row.week_id}::${rs.id}`, rs);
        });

        const reconcileRows = [];
        for (const w of (mergedState.weeks || [])) {
          for (const s of (w.sessions || [])) {
            if (!s || s.deletedAtMs) continue;
            const key = `${w.id}::${s.id}`;
            if (pendingSessionKeys.has(key)) continue;
            const remote = remoteByKey.get(key);
            if (!remote) {
              if (sessionHasUserActivity(s)) {
                if (!Number(s.updatedAtMs)) s.updatedAtMs = Date.now();
                reconcileRows.push(sessionToSupabaseRow(clientId, w, s));
              }
            } else if (!remote.deletedAtMs) {
              const localTs = Number(s.updatedAtMs) || 0;
              const remoteTs = Number(remote.updatedAtMs) || 0;
              if (localTs > remoteTs + 5) {
                reconcileRows.push(sessionToSupabaseRow(clientId, w, s));
              } else if (sessionHasExtraCompletedData(s, remote)) {
                s.updatedAtMs = Math.max(localTs, remoteTs + 10, Date.now());
                reconcileRows.push(sessionToSupabaseRow(clientId, w, s));
              }
            }
          }
        }
        if (reconcileRows.length > 0) {
          await withBackoff(() => upsertRows(cfg, 'program_sessions', reconcileRows, 'id'));
          reconciledCount = reconcileRows.length;
        }
      }

      // Merge anchors LWW
      (Array.isArray(anchorRows) ? anchorRows : []).forEach((row) => {
        const lift = row.lift_key;
        const localA = mergedState.anchors?.[lift];
        const remoteA = {
          anchor: Number(row.anchor_kg) || 0,
          latest: Number(row.latest_kg) || 0,
          peak: Number(row.peak_kg) || 0,
          tests: Number(row.tests_count) || 0,
          updatedAtMs: row.updated_at ? Date.parse(row.updated_at) : 0
        };
        const winner = mergeLwwByTimestamp(localA, remoteA);
        if (winner) {
          if (!mergedState.anchors) mergedState.anchors = {};
          mergedState.anchors[lift] = {
            ...(mergedState.anchors[lift] || {}),
            anchor: winner.anchor,
            latest: winner.latest,
            peak: winner.peak,
            tests: winner.tests,
            updatedAtMs: winner.updatedAtMs
          };
        }
      });

      // Merge e1RM history with sanitization & dedupe
      const remoteHistory = (Array.isArray(historyRows) ? historyRows : []).map((row) => ({
        entryId: row.entry_id,
        lift: row.lift_key,
        date: row.recorded_date,
        sortKey: Number(row.sort_key) || 0,
        load: Number(row.load_kg) || 0,
        reps: Number(row.reps) || 0,
        rpe: Number(row.rpe) || 8,
        e1rm: Number(row.e1rm_kg) || 0,
        source: row.source || 'app',
        deleted: !!row.deleted,
        updatedAtMs: row.updated_at ? Date.parse(row.updated_at) : 0
      }));
      mergedState.e1rmHistory = mergeE1RMHistory(mergedState.e1rmHistory, remoteHistory, { includeDeleted: true });
      recomputeAllAnchorStats(mergedState);
      mergedState.weeks = sanitizeWeeksData(mergedState.weeks);
      await store.saveState(clientId, mergedState);
    }

    // Merge nutrition config LWW
    if (Array.isArray(nutriCfgRows) && nutriCfgRows.length > 0) {
      const rRow = nutriCfgRows[0];
      const remoteCfg = {
        ...(rRow.config_json || {}),
        updatedAtMs: rRow.updated_at ? Date.parse(rRow.updated_at) : 0
      };
      const localCfg = store.getNutritionConfig(clientId);
      const winnerCfg = mergeLwwByTimestamp(localCfg, remoteCfg);
      if (winnerCfg) await store.saveNutritionConfig(clientId, winnerCfg);
    }

    // Merge nutrition logs LWW per dateKey
    if (Array.isArray(nutriLogRows) && nutriLogRows.length > 0) {
      const localLogs = { ...store.getNutritionLogs(clientId) };
      nutriLogRows.forEach((row) => {
        const dKey = row.log_date;
        const remoteDay = {
          waterMl: Number(row.water_ml) || 0,
          steps: Number(row.steps) || 0,
          stepsRaw: row.steps ? String(row.steps) : '',
          meals: row.meals_json || {},
          updatedAt: row.updated_at || null,
          updatedAtMs: row.updated_at ? Date.parse(row.updated_at) : 0
        };
        localLogs[dKey] = mergeLwwByTimestamp(localLogs[dKey], remoteDay);
      });
      await store.saveNutritionLogs(clientId, localLogs);
    }

    // Merge custom exercises LWW with soft-delete
    if (Array.isArray(customExRows) && customExRows.length > 0) {
      const byCode = new Map();
      store.getCustomExercises(true).forEach((item) => {
        if (item?.code) byCode.set(item.code, item);
      });
      customExRows.forEach((row) => {
        const remoteItem = {
          ...(row.item_json || {}),
          code: row.code,
          deletedAtMs: row.deleted_at ? Date.parse(row.deleted_at) : null,
          updatedAtMs: row.updated_at ? Date.parse(row.updated_at) : 0
        };
        const existing = byCode.get(row.code);
        byCode.set(row.code, mergeLwwByTimestamp(existing, remoteItem));
      });
      await store.saveCustomExercises(Array.from(byCode.values()));
    }

    const afterDigest = buildDigest(mergedState || localState);
    const remoteChanged = regMerge.changed || (beforeDigest !== afterDigest);

    return {
      mergedState,
      clientRegistry: regMerge.changed ? regMerge.registry : null,
      remoteSessionCount: activeRemoteRows.length,
      reconciledCount,
      remoteChanged
    };
  }

  async function queueFullClientSnapshot(
    clientId,
    clientName,
    state,
    nutritionConfig,
    nutritionLogs,
    customExercises,
    opts = {}
  ) {
    const now = Date.now();
    const includeDefaults = opts.includeDefaults !== false;
    const forceStamp = !!opts.forceStamp;

    await store.enqueueOutbox({
      id: `client__${clientId}__${clientId}`,
      entityType: 'client',
      entityId: clientId,
      clientId,
      payload: {
        name: clientName || clientId,
        programLabel: opts.programLabel || '',
        programMeta: {
          programLabel: opts.programLabel || '',
          selectedWeekId: state?.selectedWeekId || '',
          selectedDayIndex: Number(state?.selectedDayIndex) || 0,
          selectedChartLift: state?.selectedChartLift || 'DEADLIFT'
        }
      },
      updatedAtMs: now
    });

    for (const w of (state?.weeks || [])) {
      for (const s of (w.sessions || [])) {
        if (!includeDefaults && !sessionHasUserActivity(s)) continue;
        const ts = forceStamp ? now : (Number(s.updatedAtMs) || now);
        await store.enqueueOutbox({
          id: `session__${clientId}__${w.id}::${s.id}`,
          entityType: 'session',
          entityId: `${w.id}::${s.id}`,
          clientId,
          payload: { week: w, session: { ...s, updatedAtMs: ts } },
          updatedAtMs: ts
        });
      }
    }

    for (const [liftKey, info] of Object.entries(state?.anchors || {})) {
      const ts = forceStamp ? now : (Number(info?.updatedAtMs) || now);
      await store.enqueueOutbox({
        id: `anchor__${clientId}__${liftKey}`,
        entityType: 'anchor',
        entityId: liftKey,
        clientId,
        payload: { liftKey, ...info },
        updatedAtMs: ts
      });
    }

    for (const h of sanitizeAndDedupeE1RMHistory(state?.e1rmHistory || [], { includeDeleted: true })) {
      const ts = forceStamp ? now : (Number(h.updatedAtMs) || now);
      await store.enqueueOutbox({
        id: `e1rm__${clientId}__${h.entryId}`,
        entityType: 'e1rm',
        entityId: h.entryId,
        clientId,
        payload: h,
        updatedAtMs: ts
      });
    }

    if (nutritionConfig) {
      const ts = forceStamp ? now : (Number(nutritionConfig.updatedAtMs) || now);
      await store.enqueueOutbox({
        id: `nutrition_config__${clientId}__config`,
        entityType: 'nutrition_config',
        entityId: 'config',
        clientId,
        payload: { config: nutritionConfig },
        updatedAtMs: ts
      });
    }

    for (const [dateKey, dayLog] of Object.entries(nutritionLogs || {})) {
      const ts = forceStamp ? now : (Number(dayLog?.updatedAtMs) || now);
      await store.enqueueOutbox({
        id: `nutrition_log__${clientId}__${dateKey}`,
        entityType: 'nutrition_log',
        entityId: dateKey,
        clientId,
        payload: { dateKey, dayLog },
        updatedAtMs: ts
      });
    }

    for (const item of (customExercises || [])) {
      if (!item?.code) continue;
      const ts = forceStamp ? now : (Number(item.updatedAtMs) || now);
      await store.enqueueOutbox({
        id: `custom_exercise__global__${item.code}`,
        entityType: 'custom_exercise',
        entityId: item.code,
        clientId,
        payload: item,
        updatedAtMs: ts
      });
    }
    emit();
  }

  async function syncNow(opts = {}) {
    const cfg = store.getSupabaseConfig();
    if (!isConfigured(cfg)) {
      emit();
      return { ok: false, reason: 'unconfigured', pendingCount: store.getOutbox().length };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      emit();
      return { ok: false, reason: 'offline', pendingCount: store.getOutbox().length };
    }
    if (isSyncing) {
      if (!opts.silent && activeSyncPromise) {
        await activeSyncPromise.catch(() => {});
        if (!isSyncing) return syncNow(opts);
      }
      pendingFollowUp = {
        clientId: opts.clientId || pendingFollowUp?.clientId,
        pairMode: !!(opts.pairMode || pendingFollowUp?.pairMode),
        silent: opts.silent !== false && (pendingFollowUp ? pendingFollowUp.silent !== false : true),
        seedSnapshot: opts.seedSnapshot || pendingFollowUp?.seedSnapshot || null
      };
      return { ok: false, reason: 'busy', queuedFollowUp: true, pendingCount: store.getOutbox().length };
    }

    isSyncing = true;
    lastError = null;
    emit();

    const run = (async () => {
      try {
        const clientId = opts.clientId || store.getClientRegistry()?.activeClientId || 'be-mi';
        let pushedCount = 0;
        let seededEmptyCloud = false;
        let pullRes;

        if (opts.pairMode) {
          // Pull-first pairing: NEVER overwrite an existing Supabase database with stale defaults
          // from a newly connected second device.
          pullRes = await pullAndMergeClient(cfg, clientId);
          pushedCount += pullRes.reconciledCount || 0;

          if (pullRes.remoteSessionCount === 0 && opts.seedSnapshot) {
            const snap = opts.seedSnapshot;
            await queueFullClientSnapshot(
              clientId,
              snap.clientName,
              snap.state || store.getState(clientId),
              snap.nutritionConfig,
              snap.nutritionLogs,
              snap.customExercises,
              { includeDefaults: true, forceStamp: false, programLabel: snap.programLabel || '' }
            );
            seededEmptyCloud = true;
          }

          const pendingAfterPull = store.getOutbox();
          if (pendingAfterPull.length > 0) {
            pushedCount += await pushOutboxRows(cfg, pendingAfterPull);
          }
        } else {
          const pending = store.getOutbox();
          if (pending.length > 0) {
            pushedCount += await pushOutboxRows(cfg, pending);
          }
          pullRes = await pullAndMergeClient(cfg, clientId);
          pushedCount += pullRes.reconciledCount || 0;
        }

        const updatedCfg = await store.saveSupabaseConfig({
          ...cfg,
          lastSyncedAt: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          lastSyncedAtMs: Date.now()
        });

        if (typeof onRemoteMerged === 'function') {
          onRemoteMerged({
            clientId,
            mergedState: pullRes.mergedState,
            clientRegistry: pullRes.clientRegistry,
            config: updatedCfg,
            pushedCount,
            pulledSessions: pullRes.remoteSessionCount,
            remoteChanged: pullRes.remoteChanged,
            silent: !!opts.silent
          });
        }

        return {
          ok: true,
          pushedCount,
          pulledSessions: pullRes.remoteSessionCount,
          remoteChanged: pullRes.remoteChanged,
          seededEmptyCloud,
          pendingCount: store.getOutbox().length
        };
      } catch (err) {
        lastError = err?.message || 'Sync error';
        return { ok: false, reason: 'error', message: lastError, pendingCount: store.getOutbox().length };
      } finally {
        isSyncing = false;
        activeSyncPromise = null;
        emit();

        // If new edits arrived while this sync was in-flight (or another sync was requested), flush them!
        const nextFollowUp = pendingFollowUp;
        pendingFollowUp = null;
        const stillOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
        const latestCfg = store.getSupabaseConfig();
        if (!lastError && stillOnline && isConfigured(latestCfg)) {
          if (nextFollowUp) {
            scheduleSync(200, nextFollowUp);
          } else if (latestCfg.autoSync && store.getOutbox().length > 0) {
            scheduleSync(250, { clientId: opts.clientId, silent: true });
          }
        }
      }
    })();

    activeSyncPromise = run;
    return run;
  }

  return {
    queueDelta,
    queueFullClientSnapshot,
    scheduleSync,
    syncNow,
    getStatus: () => ({
      isSyncing,
      lastError,
      pendingCount: store.getOutbox().length,
      configured: isConfigured(store.getSupabaseConfig())
    })
  };
}
