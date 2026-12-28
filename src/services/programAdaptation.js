/**
 * MiTrack v9.3 Program Adaptation & Fixed-Date Session Scheduling Engine.
 * - Pure helpers for Best Completed Set tracking, Last-Week badges, next-week propagation
 *   (best load/reps/sets + structural edits), fixed-date session reordering with completed
 *   session locking, weekday shifting with cross-year DD/MM dates, and Best-Logged cloning.
 */
import { makeLogs } from '../data/defaultProgram.js';
import { inferYearForMonthDay } from './syncEngine.js';

const DAY_NAMES_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function norm(str) {
  return String(str || '').trim().toUpperCase();
}

function exKey(ex) {
  if (!ex) return '';
  if (ex.libCode) return `CODE:${norm(ex.libCode)}`;
  return `NAME:${norm(ex.name)}`;
}

function sameEx(a, b) {
  if (!a || !b) return false;
  if (a.libCode && b.libCode && norm(a.libCode) === norm(b.libCode)) return true;
  return norm(a.name) !== '' && norm(a.name) === norm(b.name);
}

function overlapScore(sessionA, sessionB) {
  const listA = Array.isArray(sessionA?.exercises) ? sessionA.exercises : [];
  const listB = Array.isArray(sessionB?.exercises) ? sessionB.exercises : [];
  if (listA.length === 0 || listB.length === 0) return 0;
  const setB = new Set(listB.map(exKey).filter(Boolean));
  let score = 0;
  const counted = new Set();
  for (const ex of listA) {
    const k = exKey(ex);
    if (k && setB.has(k) && !counted.has(k)) {
      counted.add(k);
      score += 1;
    }
  }
  return score;
}

function isBonusSaturday(session) {
  return !!session?.isCustomSaturday;
}

function resizeLogsPreservingDone(logs, targetSets, nextLoad, nextReps, defaultRpe, now) {
  const out = Array.isArray(logs) ? logs.map((l) => ({ ...l })) : [];
  const desired = Math.max(1, Math.min(12, Math.round(Number(targetSets) || 1)));

  if (out.length < desired) {
    while (out.length < desired) {
      out.push({
        set: out.length + 1,
        load: nextLoad,
        reps: nextReps,
        rpe: defaultRpe,
        done: false,
        updatedAtMs: now
      });
    }
  } else if (out.length > desired) {
    for (let i = out.length - 1; i >= 0 && out.length > desired; i--) {
      if (!out[i]?.done) out.splice(i, 1);
    }
  }

  for (let i = 0; i < out.length; i++) {
    out[i].set = i + 1;
    if (!out[i].done) {
      out[i].load = nextLoad;
      out[i].reps = nextReps;
      if (!out[i].rpe) out[i].rpe = defaultRpe;
      out[i].updatedAtMs = now;
    }
  }
  return out;
}

function extractIsoParts(isoDate) {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { y: parseInt(m[1], 10), mo: parseInt(m[2], 10), d: parseInt(m[3], 10) };
}

function formatDateTuple(dt) {
  const y = dt.getFullYear();
  const mo = dt.getMonth() + 1;
  const d = dt.getDate();
  const ddmm = `${String(d).padStart(2, '0')}/${String(mo).padStart(2, '0')}`;
  const isoDate = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const jsDay = dt.getDay();
  const dayOrder = jsDay === 0 ? 7 : jsDay;
  const dayName = DAY_NAMES_EN[dayOrder - 1];
  return { y, mo, d, ddmm, isoDate, dayOrder, dayName };
}

function resolveSessionDateObj(week, session) {
  const iso = extractIsoParts(session?.isoDate);
  if (iso) return new Date(iso.y, iso.mo - 1, iso.d);
  const m = String(session?.dayShort || '').match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  if (!m) return null;
  const d = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const y = m[3]
    ? (parseInt(m[3], 10) < 100 ? parseInt(m[3], 10) + 2000 : parseInt(m[3], 10))
    : inferYearForMonthDay(mo, d, { weekLabel: week?.label || '', isoDate: session?.isoDate || '' });
  const dt = new Date(y, mo - 1, d);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function computeBestCompletedSet(ex) {
  const logs = Array.isArray(ex?.logs) ? ex.logs : [];
  const doneLogs = logs.filter((l) => l && l.done);
  if (doneLogs.length === 0) return null;

  const isBw = ex?.unit === 'BW';
  const sorted = doneLogs.slice().sort((a, b) => {
    if (!isBw) {
      const loadDiff = (Number(b.load) || 0) - (Number(a.load) || 0);
      if (loadDiff !== 0) return loadDiff;
    }
    const repDiff = (Number(b.reps) || 0) - (Number(a.reps) || 0);
    if (repDiff !== 0) return repDiff;
    const rpeDiff = (Number(a.rpe) || 8) - (Number(b.rpe) || 8);
    if (rpeDiff !== 0) return rpeDiff;
    return (Number(b.set) || 0) - (Number(a.set) || 0);
  });

  const best = sorted[0];
  return {
    load: isBw ? 0 : (Math.round((Number(best.load) || 0) * 10) / 10),
    reps: Math.max(1, parseInt(best.reps, 10) || 1),
    rpe: Number(best.rpe) || 8,
    doneCount: doneLogs.length,
    totalSets: logs.length || Number(ex?.sets) || 1
  };
}

export function formatBestSetText(best, unit = 'kg') {
  if (!best) return '';
  return unit === 'BW'
    ? `BW × ${best.reps} · RPE ${best.rpe}`
    : `${best.load}kg × ${best.reps} · RPE ${best.rpe}`;
}

export function syncExercisePrescriptionFromLogs(ex) {
  if (!ex) return null;
  if (ex.initialLoad === undefined) ex.initialLoad = ex.unit === 'BW' ? 0 : (Number(ex.load) || 0);
  if (ex.initialReps === undefined) ex.initialReps = Math.max(1, parseInt(ex.reps, 10) || 1);

  ex.sets = Array.isArray(ex.logs) && ex.logs.length > 0 ? ex.logs.length : (ex.sets || 1);
  const best = computeBestCompletedSet(ex);
  if (best) {
    ex.load = ex.unit === 'BW' ? 0 : best.load;
    ex.reps = best.reps;
  } else {
    ex.load = ex.unit === 'BW' ? 0 : (Number(ex.initialLoad) || 0);
    ex.reps = Math.max(1, parseInt(ex.initialReps, 10) || 1);
  }
  return best;
}

export function getAdjacentWeek(weeks, currentWeekId, offset) {
  if (!Array.isArray(weeks) || weeks.length === 0) return null;
  const idx = weeks.findIndex((w) => w && w.id === currentWeekId);
  if (idx < 0) return null;
  const target = weeks[idx + offset];
  return target || null;
}

export function isSessionCompleted(session) {
  return Array.isArray(session?.exercises)
    && session.exercises.length > 0
    && session.exercises.every(
      (ex) => Array.isArray(ex?.logs) && ex.logs.length > 0 && ex.logs.every((l) => l && l.done)
    );
}

export function findMatchingSessionInWeek(sourceSession, targetWeek) {
  if (!sourceSession || !targetWeek) return null;
  const candidates = (targetWeek.sessions || []).filter((s) => s && !s.deletedAtMs && !isBonusSaturday(s));
  if (candidates.length === 0) return null;

  // 1. Exact workoutKey match (preserved across fixed-date reorders & weekday moves)
  if (sourceSession.workoutKey) {
    const byKey = candidates.find((s) => s.workoutKey && s.workoutKey === sourceSession.workoutKey);
    if (byKey) return byKey;
  }

  // 2. Exact non-empty title match
  const srcTitle = norm(sourceSession.title);
  if (srcTitle) {
    const titleMatches = candidates.filter((s) => norm(s.title) === srcTitle);
    if (titleMatches.length === 1) return titleMatches[0];
    if (titleMatches.length > 1) {
      return titleMatches
        .slice()
        .sort((a, b) => {
          const ovDiff = overlapScore(sourceSession, b) - overlapScore(sourceSession, a);
          if (ovDiff !== 0) return ovDiff;
          return Math.abs((Number(a.dayOrder) || 0) - (Number(sourceSession.dayOrder) || 0))
            - Math.abs((Number(b.dayOrder) || 0) - (Number(sourceSession.dayOrder) || 0));
        })[0];
    }
  }

  // 3. Exercise overlap score match
  let bestCand = null;
  let bestScore = 0;
  for (const cand of candidates) {
    const sc = overlapScore(sourceSession, cand);
    if (sc > bestScore) {
      bestScore = sc;
      bestCand = cand;
    }
  }
  const srcExCount = (sourceSession.exercises || []).length;
  if (bestCand && (bestScore >= 2 || (srcExCount === 1 && bestScore === 1))) {
    return bestCand;
  }

  // 4. Fallback to dayOrder only when session wasn't explicitly reordered away or target has generic title
  const byDay = candidates.find((s) => Number(s.dayOrder) === Number(sourceSession.dayOrder));
  if (byDay) {
    const genericTitle = !norm(byDay.title) || /^SESSION\s+\d+$/i.test(byDay.title) || /^NEW SESSION$/i.test(byDay.title);
    if (!sourceSession.workoutKey || genericTitle) return byDay;
  }
  return null;
}

export function findPrevWeekBestForExercise(weeks, currentWeekId, currentSession, ex) {
  const prevWeek = getAdjacentWeek(weeks, currentWeekId, -1);
  if (!prevWeek || !ex) return null;

  const searchOrder = [];
  const matched = findMatchingSessionInWeek(currentSession, prevWeek);
  if (matched) searchOrder.push(matched);
  for (const s of (prevWeek.sessions || [])) {
    if (!s || s.deletedAtMs || s === matched) continue;
    searchOrder.push(s);
  }

  for (const s of searchOrder) {
    const prevEx = (s.exercises || []).find((item) => sameEx(item, ex));
    if (!prevEx) continue;
    const best = computeBestCompletedSet(prevEx);
    if (best) {
      const unit = prevEx.unit || ex.unit || 'kg';
      return {
        best,
        unit,
        text: formatBestSetText(best, unit),
        weekNumber: prevWeek.weekNumber || ''
      };
    }
  }
  return null;
}

export function propagateExerciseLogToNextWeek(weeks, currentWeek, currentSession, ex) {
  if (!currentWeek || !currentSession || !ex || isBonusSaturday(currentSession)) {
    return { changed: false };
  }
  const nextWeek = getAdjacentWeek(weeks, currentWeek.id, 1);
  if (!nextWeek) return { changed: false };

  const targetSession = findMatchingSessionInWeek(currentSession, nextWeek);
  if (!targetSession) return { changed: false };

  const targetEx = (targetSession.exercises || []).find((item) => sameEx(ex, item));
  if (!targetEx) return { changed: false };

  const beforeSession = structuredClone(targetSession);
  const now = Date.now();
  const best = computeBestCompletedSet(ex);
  const nextUnit = ex.unit === 'BW' ? 'BW' : 'kg';
  const nextSets = Math.max(1, (Array.isArray(ex.logs) ? ex.logs.length : 0) || Number(ex.sets) || 1);
  const nextLoad = nextUnit === 'BW'
    ? 0
    : (best ? best.load : (Number(ex.initialLoad ?? ex.load) || 0));
  const nextReps = best
    ? best.reps
    : Math.max(1, parseInt(ex.initialReps ?? ex.reps, 10) || 8);
  const defaultRpe = targetEx.logs?.[0]?.rpe || ex.logs?.[0]?.rpe || (targetEx.isMobility ? 6.0 : 8.0);

  targetEx.logs = resizeLogsPreservingDone(targetEx.logs, nextSets, nextLoad, nextReps, defaultRpe, now);
  targetEx.unit = nextUnit;
  targetEx.load = nextLoad;
  targetEx.reps = nextReps;
  targetEx.initialLoad = nextLoad;
  targetEx.initialReps = nextReps;
  targetEx.sets = targetEx.logs.length;
  targetEx.plusSet = !!ex.plusSet;
  targetEx.updatedAtMs = now;
  targetSession.updatedAtMs = now;

  const loadLabel = nextUnit === 'BW' ? 'BW' : `${nextLoad}kg`;
  return {
    changed: true,
    nextWeek,
    targetSession,
    beforeSession,
    summary: `W${nextWeek.weekNumber || ''}: ${targetEx.sets}×${nextReps}${targetEx.plusSet ? '+' : ''} @ ${loadLabel}`
  };
}

export function propagateSessionStructureToNextWeek(weeks, currentWeek, currentSession) {
  if (!currentWeek || !currentSession || isBonusSaturday(currentSession)) {
    return { changed: false };
  }
  const nextWeek = getAdjacentWeek(weeks, currentWeek.id, 1);
  if (!nextWeek) return { changed: false };

  const targetSession = findMatchingSessionInWeek(currentSession, nextWeek);
  if (!targetSession) return { changed: false };

  const beforeSession = structuredClone(targetSession);
  const now = Date.now();
  const pool = Array.isArray(targetSession.exercises) ? targetSession.exercises.slice() : [];
  const nextExercises = [];

  (currentSession.exercises || []).forEach((srcEx, idx) => {
    if (!srcEx) return;
    const matchIdx = pool.findIndex((cand) => sameEx(srcEx, cand));
    const existing = matchIdx >= 0 ? pool.splice(matchIdx, 1)[0] : null;

    const best = computeBestCompletedSet(srcEx);
    const unit = srcEx.unit === 'BW' ? 'BW' : 'kg';
    const sets = Math.max(1, (Array.isArray(srcEx.logs) ? srcEx.logs.length : 0) || Number(srcEx.sets) || 1);
    const load = unit === 'BW' ? 0 : (best ? best.load : (Number(srcEx.load) || 0));
    const reps = best ? best.reps : Math.max(1, parseInt(srcEx.reps, 10) || 8);
    const defaultRpe = srcEx.logs?.[0]?.rpe || (srcEx.isMobility ? 6.0 : 8.0);

    if (existing) {
      const nextLogs = resizeLogsPreservingDone(existing.logs, sets, load, reps, defaultRpe, now);
      nextExercises.push({
        ...existing,
        name: srcEx.name,
        target: srcEx.target,
        libCode: srcEx.libCode || existing.libCode || '',
        isMobility: !!srcEx.isMobility,
        resistanceProfile: srcEx.resistanceProfile || existing.resistanceProfile || '',
        plusSet: !!srcEx.plusSet,
        unit,
        rest: srcEx.rest ?? existing.rest,
        note: srcEx.note || existing.note || '',
        load,
        reps,
        initialLoad: load,
        initialReps: reps,
        sets: nextLogs.length,
        updatedAtMs: now,
        logs: nextLogs
      });
    } else {
      const cloned = structuredClone(srcEx);
      nextExercises.push({
        ...cloned,
        id: `EX_NXT_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        traineeNote: '',
        unit,
        load,
        reps,
        initialLoad: load,
        initialReps: reps,
        sets,
        updatedAtMs: now,
        logs: makeLogs(sets, load, reps, defaultRpe)
      });
    }
  });

  // Never discard future exercises that already have completed logs
  for (const leftover of pool) {
    if (leftover && Array.isArray(leftover.logs) && leftover.logs.some((l) => l && l.done)) {
      nextExercises.push(leftover);
    }
  }

  targetSession.exercises = nextExercises;
  targetSession.isBlankSession = nextExercises.length === 0;
  targetSession.updatedAtMs = now;

  return {
    changed: true,
    nextWeek,
    targetSession,
    beforeSession
  };
}

function extractWorkoutBundle(s) {
  const wkKey = s.workoutKey || s.id;
  s.workoutKey = wkKey;
  return {
    workoutKey: wkKey,
    title: s.title,
    focus: s.focus,
    cardio: s.cardio,
    cardioDone: !!s.cardioDone,
    isBlankSession: !!s.isBlankSession,
    exercises: structuredClone(s.exercises || [])
  };
}

function applyWorkoutBundleToSlot(slotSession, bundle, now) {
  slotSession.workoutKey = bundle.workoutKey;
  slotSession.title = bundle.title;
  slotSession.focus = bundle.focus;
  slotSession.cardio = bundle.cardio;
  slotSession.cardioDone = !!bundle.cardioDone;
  slotSession.isBlankSession = !!bundle.isBlankSession;
  slotSession.exercises = structuredClone(bundle.exercises || []);
  slotSession.updatedAtMs = now;
}

export function reorderWeekSessionsFixedDates(week, fromIdx, toIdx) {
  const sessions = week?.sessions;
  if (!Array.isArray(sessions) || sessions.length < 2) return { ok: false, reason: 'invalid' };
  if (fromIdx < 0 || toIdx < 0 || fromIdx >= sessions.length || toIdx >= sessions.length || fromIdx === toIdx) {
    return { ok: false, reason: 'invalid' };
  }
  if (isSessionCompleted(sessions[fromIdx])) {
    return { ok: false, reason: 'locked_source' };
  }

  const unlockedIndices = sessions
    .map((s, idx) => (!isSessionCompleted(s) ? idx : -1))
    .filter((idx) => idx >= 0);

  const uFrom = unlockedIndices.indexOf(fromIdx);
  if (uFrom < 0) return { ok: false, reason: 'locked_source' };

  let uTo = unlockedIndices.indexOf(toIdx);
  if (uTo < 0) {
    // Dropped on a locked completed day — snap to nearest unlocked slot in drag direction
    if (toIdx < fromIdx) {
      uTo = unlockedIndices.findIndex((idx) => idx >= toIdx);
    } else {
      for (let k = unlockedIndices.length - 1; k >= 0; k--) {
        if (unlockedIndices[k] <= toIdx) { uTo = k; break; }
      }
    }
  }
  if (uTo < 0 || uFrom === uTo) return { ok: false, reason: 'locked_target' };

  const beforeSessions = structuredClone(sessions);
  const now = Date.now();
  const bundles = unlockedIndices.map((idx) => extractWorkoutBundle(sessions[idx]));
  const [moved] = bundles.splice(uFrom, 1);
  bundles.splice(uTo, 0, moved);
  unlockedIndices.forEach((slotIdx, k) => {
    applyWorkoutBundleToSlot(sessions[slotIdx], bundles[k], now);
  });

  return {
    ok: true,
    newSelectedIdx: unlockedIndices[uTo],
    beforeSessions,
    affectedSessions: unlockedIndices.map((i) => sessions[i])
  };
}

export function computeDateForWeekdayInWeek(week, targetDayOrder) {
  const safeOrder = Math.max(1, Math.min(7, parseInt(targetDayOrder, 10) || 1));
  const dayName = DAY_NAMES_EN[safeOrder - 1];
  const blockName = week?.blockName || 'Block 1';
  const weekNumber = week?.weekNumber || 1;

  let mondayDt = null;
  for (const s of (week?.sessions || [])) {
    const dt = resolveSessionDateObj(week, s);
    if (dt) {
      const order = Math.max(1, Math.min(7, Number(s.dayOrder) || 1));
      mondayDt = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - (order - 1));
      break;
    }
  }

  if (!mondayDt) {
    const m = String(week?.label || '').match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (m) {
      const d = parseInt(m[1], 10);
      const mo = parseInt(m[2], 10);
      const y = m[3]
        ? (parseInt(m[3], 10) < 100 ? parseInt(m[3], 10) + 2000 : parseInt(m[3], 10))
        : inferYearForMonthDay(mo, d, { weekLabel: week?.label || '' });
      const startDt = new Date(y, mo - 1, d);
      if (!Number.isNaN(startDt.getTime())) {
        const jsDay = startDt.getDay();
        const order = jsDay === 0 ? 7 : jsDay;
        mondayDt = new Date(startDt.getFullYear(), startDt.getMonth(), startDt.getDate() - (order - 1));
      }
    }
  }

  if (!mondayDt) {
    return {
      dayOrder: safeOrder,
      dayName,
      dayShort: dayName,
      isoDate: '',
      dateLabel: `${dayName} • ${blockName} • Week ${weekNumber}`
    };
  }

  const targetDt = new Date(mondayDt.getFullYear(), mondayDt.getMonth(), mondayDt.getDate() + (safeOrder - 1));
  const info = formatDateTuple(targetDt);
  return {
    dayOrder: safeOrder,
    dayName,
    dayShort: `${dayName} (${info.ddmm})`,
    isoDate: info.isoDate,
    dateLabel: `${dayName}, ${info.ddmm} • ${blockName} • Week ${weekNumber}`
  };
}

export function moveSessionToWeekday(week, sessionIdx, targetDayOrder) {
  const sessions = week?.sessions;
  const order = Math.max(1, Math.min(7, parseInt(targetDayOrder, 10) || 1));
  if (!Array.isArray(sessions) || !sessions[sessionIdx]) return { ok: false, reason: 'invalid' };
  const src = sessions[sessionIdx];
  if (Number(src.dayOrder) === order) return { ok: false, reason: 'same_day' };
  if (isSessionCompleted(src)) return { ok: false, reason: 'locked_source' };

  const existingIdx = sessions.findIndex((s, i) => i !== sessionIdx && Number(s.dayOrder) === order);
  const now = Date.now();
  const beforeSessions = structuredClone(sessions);

  if (existingIdx >= 0) {
    const dest = sessions[existingIdx];
    if (isSessionCompleted(dest)) return { ok: false, reason: 'locked_target' };
    const srcBundle = extractWorkoutBundle(src);
    const destBundle = extractWorkoutBundle(dest);
    applyWorkoutBundleToSlot(src, destBundle, now);
    applyWorkoutBundleToSlot(dest, srcBundle, now);
    return {
      ok: true,
      mode: 'swapped',
      newSelectedIdx: existingIdx,
      targetDayShort: dest.dayShort,
      beforeSessions,
      affectedSessions: [src, dest]
    };
  }

  const slot = computeDateForWeekdayInWeek(week, order);
  src.workoutKey = src.workoutKey || src.id;
  src.dayOrder = slot.dayOrder;
  src.dayShort = slot.dayShort;
  src.isoDate = slot.isoDate;
  src.dateLabel = slot.dateLabel;
  if (slot.dayOrder !== 6) src.isCustomSaturday = false;
  src.updatedAtMs = now;
  sessions.sort((a, b) => (Number(a.dayOrder) || 99) - (Number(b.dayOrder) || 99));
  const newIdx = sessions.findIndex((s) => s.id === src.id);

  return {
    ok: true,
    mode: 'moved',
    newSelectedIdx: Math.max(0, newIdx),
    targetDayShort: slot.dayShort,
    beforeSessions,
    affectedSessions: [src]
  };
}

export function applySessionOrderToNextWeek(weeks, currentWeek) {
  const nextWeek = getAdjacentWeek(weeks, currentWeek?.id, 1);
  if (!nextWeek) return { ok: false, reason: 'no_next_week' };

  const nextSessions = nextWeek.sessions || [];
  const unlockedIndices = nextSessions
    .map((s, idx) => (!s.deletedAtMs && !isBonusSaturday(s) && !isSessionCompleted(s) ? idx : -1))
    .filter((idx) => idx >= 0);

  if (unlockedIndices.length < 2) {
    return { ok: false, reason: 'nothing_to_reorder' };
  }

  const beforeSessions = structuredClone(nextSessions);
  const currentRegular = (currentWeek.sessions || []).filter((s) => s && !s.deletedAtMs && !isBonusSaturday(s));
  const poolIndices = unlockedIndices.slice();
  const orderedBundles = [];
  const usedIds = new Set();

  for (const srcS of currentRegular) {
    const tempWeek = { sessions: poolIndices.map((idx) => nextSessions[idx]).filter((s) => !usedIds.has(s.id)) };
    const matched = findMatchingSessionInWeek(srcS, tempWeek);
    if (matched) {
      usedIds.add(matched.id);
      orderedBundles.push(extractWorkoutBundle(matched));
    }
  }
  for (const idx of unlockedIndices) {
    const s = nextSessions[idx];
    if (!usedIds.has(s.id)) orderedBundles.push(extractWorkoutBundle(s));
  }

  const now = Date.now();
  unlockedIndices.forEach((slotIdx, k) => {
    applyWorkoutBundleToSlot(nextSessions[slotIdx], orderedBundles[k], now);
  });

  return {
    ok: true,
    nextWeek,
    beforeSessions,
    affectedSessions: unlockedIndices.map((i) => nextSessions[i])
  };
}

export function buildClonedWeekFromBestLogged(currentWeek, weeksCount = 1, mode = 'best') {
  const now = Date.now();
  const nextNum = (Number(currentWeek?.weekNumber) || weeksCount || 1) + 1;
  const isOverload = mode === 'overload';
  const blockName = currentWeek?.blockName || 'Block 2';

  const regularSessions = (currentWeek?.sessions || []).filter((s) => s && !s.deletedAtMs && !isBonusSaturday(s));
  const sourceSessions = regularSessions.length > 0 ? regularSessions : (currentWeek?.sessions || []);

  const shiftedDates = [];
  const clonedSessions = sourceSessions.map((srcS, sIdx) => {
    const s = structuredClone(srcS);
    s.id = `S_${now}_${sIdx}`;
    s.workoutKey = srcS.workoutKey || srcS.id;
    s.cardioDone = false;
    s.deletedAtMs = null;
    s.updatedAtMs = now;
    s.isCustomSaturday = false;

    const srcDt = resolveSessionDateObj(currentWeek, srcS);
    if (srcDt) {
      const nextDt = new Date(srcDt.getFullYear(), srcDt.getMonth(), srcDt.getDate() + 7);
      const info = formatDateTuple(nextDt);
      shiftedDates.push({ dt: nextDt, info });
      s.isoDate = info.isoDate;
      s.dayOrder = srcS.dayOrder || info.dayOrder;
      const dayName = DAY_NAMES_EN[(Math.max(1, Math.min(7, Number(s.dayOrder) || info.dayOrder))) - 1];
      s.dayShort = `${dayName} (${info.ddmm})`;
      s.dateLabel = `${dayName}, ${info.ddmm} • ${blockName} • Week ${nextNum}`;
    } else {
      s.dateLabel = `${s.dayShort} • ${blockName} • Week ${nextNum}`;
    }

    s.exercises = (srcS.exercises || []).map((srcEx, eIdx) => {
      const ex = structuredClone(srcEx);
      const best = computeBestCompletedSet(srcEx);
      const sets = Math.max(1, (Array.isArray(srcEx.logs) ? srcEx.logs.length : 0) || Number(srcEx.sets) || 1);
      const unit = srcEx.unit === 'BW' ? 'BW' : 'kg';
      const baseLoad = unit === 'BW' ? 0 : (best ? best.load : (Number(srcEx.load) || 0));
      const nextLoad = (isOverload && unit === 'kg' && !srcEx.isMobility && baseLoad > 0)
        ? Math.round((baseLoad + 2.5) * 10) / 10
        : baseLoad;
      const nextReps = best ? best.reps : Math.max(1, parseInt(srcEx.reps, 10) || 8);
      const defaultRpe = srcEx.logs?.[0]?.rpe || (srcEx.isMobility ? 6.0 : 8.0);

      ex.id = `EX_${now}_${sIdx}_${eIdx}`;
      ex.traineeNote = '';
      ex.unit = unit;
      ex.sets = sets;
      ex.reps = nextReps;
      ex.load = nextLoad;
      ex.initialLoad = nextLoad;
      ex.initialReps = nextReps;
      ex.updatedAtMs = now;
      ex.logs = makeLogs(sets, nextLoad, nextReps, defaultRpe);
      return ex;
    });
    return s;
  });

  let label = String(currentWeek?.label || `${blockName} • Week ${nextNum}`)
    .replace(/\bWeek\s+\d+\b/i, `Week ${nextNum}`)
    .replace(/\s*\((?:Overload[^)]*|Best Logged)\)/gi, '')
    .trim();

  if (shiftedDates.length > 0) {
    shiftedDates.sort((a, b) => a.dt.getTime() - b.dt.getTime());
    const first = shiftedDates[0].info;
    const last = shiftedDates[shiftedDates.length - 1].info;
    const rangeStr = `(${first.ddmm} - ${last.ddmm}/${last.y})`;
    if (/\(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s*[-–]\s*\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\)/.test(label)) {
      label = label.replace(/\(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\s*[-–]\s*\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\)/, rangeStr);
    }
  }
  if (!/\bWeek\s+\d+\b/i.test(label)) {
    label = `${blockName} • Week ${nextNum}`;
  }
  if (isOverload) label = `${label} (Overload +2.5kg)`;

  return {
    id: `WEEK_CLONE_${now}`,
    blockName,
    weekNumber: nextNum,
    label,
    targetGluteSets: currentWeek?.targetGluteSets || 26,
    targetBackSets: currentWeek?.targetBackSets || 18,
    sessions: clonedSessions
  };
}
