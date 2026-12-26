/**
 * Pure Volume & Resistance Profile Analytics Engine for MiTrack Coach Studio.
 * - Counts Direct Sets (1.0x) across 12 hypertrophy muscle groups.
 * - Classifies hypertrophy exercises into 3 Resistance Profile curves:
 *   Lengthened, Mid-Range, Shortened (excluding Mobility, Conditioning, Plyo, Isometric, Ballistic).
 * - Emits 3 layers of live coaching warnings: MEV/MRV volume, profile imbalance, >22 sets/session fatigue.
 */
import {
  isLibraryMobilityItem,
  isLibraryConditioningItem,
  isLibraryPlyoItem,
  findLibraryEntryInList
} from '../../data/libraryMeta.js';

export const HIGH_FATIGUE_SESSION_SETS = 22;

export const MUSCLE_THRESHOLDS = {
  GLUTE_MAX: { label: 'Glute Max', mev: 8, mavLow: 12, mavHigh: 28, mrv: 32, priority: true },
  UPPER_GLUTE: { label: 'Upper Glute', mev: 4, mavLow: 6, mavHigh: 12, mrv: 16, priority: false },
  HAMSTRINGS: { label: 'Hamstrings', mev: 6, mavLow: 8, mavHigh: 16, mrv: 20, priority: true },
  QUADS: { label: 'Quadriceps', mev: 8, mavLow: 10, mavHigh: 20, mrv: 24, priority: true },
  LATS: { label: 'Lats', mev: 6, mavLow: 8, mavHigh: 18, mrv: 22, priority: true },
  MID_BACK: { label: 'Mid-Back & Traps', mev: 6, mavLow: 8, mavHigh: 18, mrv: 22, priority: true },
  REAR_DELT: { label: 'Rear Delts', mev: 4, mavLow: 6, mavHigh: 16, mrv: 20, priority: false },
  CHEST: { label: 'Chest', mev: 6, mavLow: 10, mavHigh: 20, mrv: 24, priority: false },
  DELTS: { label: 'Front & Side Delts', mev: 6, mavLow: 8, mavHigh: 18, mrv: 22, priority: false },
  ARMS: { label: 'Arms (Bi / Tri)', mev: 6, mavLow: 8, mavHigh: 16, mrv: 20, priority: false },
  CORE: { label: 'Abs & Core', mev: 4, mavLow: 6, mavHigh: 16, mrv: 20, priority: false },
  LOWER_ACC: { label: 'Calves & Adductors', mev: 4, mavLow: 6, mavHigh: 14, mrv: 18, priority: false }
};

export const PROFILE_META = {
  LENGTHENED: 'Lengthened',
  MID: 'Mid-Range',
  SHORTENED: 'Shortened',
  EXCLUDED: 'Excluded'
};

export const PROFILE_SHORT = {
  LENGTHENED: 'L',
  MID: 'M',
  SHORTENED: 'S',
  EXCLUDED: '—'
};

export function isExerciseNonHypertrophy(ex, libEntry) {
  if (!ex) return true;
  if (ex.isMobility) return true;
  const code = String(ex.libCode || libEntry?.code || '');
  if (/^(MOB|CON|PLY)-/i.test(code)) return true;
  if (String(ex.target || '').toUpperCase() === 'MOBILITY') return true;
  if (libEntry && (isLibraryMobilityItem(libEntry) || isLibraryConditioningItem(libEntry) || isLibraryPlyoItem(libEntry))) {
    return true;
  }
  return false;
}

export function classifyResistanceProfile(ex, libEntry) {
  const explicit = String(ex?.resistanceProfile || '').toUpperCase();
  if (explicit === 'LENGTHENED' || explicit === 'MID' || explicit === 'SHORTENED' || explicit === 'EXCLUDED') {
    return explicit;
  }

  if (isExerciseNonHypertrophy(ex, libEntry)) return 'EXCLUDED';

  const rawProfile = String(libEntry?.profile || '').trim();
  if (rawProfile) {
    if (
      /isometric|ballistic|ssc|mobility|air resistance|fluid|dynamic instability|anti-extension|anti-rotation|locomotion|waves|concentric-only|braking|\bcod\b/i.test(rawProfile)
      && !/short-length\s*\(ckc\)/i.test(rawProfile)
    ) {
      return 'EXCLUDED';
    }
    if (/long-length|long-to-mid|lengthened|eccentric/i.test(rawProfile)) return 'LENGTHENED';
    if (/short-length/i.test(rawProfile)) return 'SHORTENED';
    if (/mid-length|mid-to-short|constant tension|accommodating|ascending|rotational/i.test(rawProfile)) return 'MID';
  }

  const name = String(ex?.name || libEntry?.name || '');
  if (/(RDL|ROMANIAN|DEADLIFT|SQUAT|LUNGE|SPLIT SQUAT|STEP-UP|LEG PRESS|BENCH PRESS|INCLINE|CHEST FLY|PULLOVER|\bDIP\b|OVERHEAD EXT|GOOD MORNING)/i.test(name)) {
    return 'LENGTHENED';
  }
  if (/(HIP THRUST|GLUTE BRIDGE|KICKBACK|ABDUCTION|LEG EXTENSION|LEG CURL|LATERAL RAISE|REAR DELT|BICEP|CURL|PUSH-?DOWN|CALF|LEG RAISE|CRUNCH|DRAGON FLAG|HIP EXTENSION)/i.test(name)) {
    return 'SHORTENED';
  }
  if (/(PLANK|DEAD BUG|BIRD DOG|HOLLOW|CARRY|SLED|JUMP|HOP|BOUND|THROW|SLAM|SPRINT|ROWER|ERG)/i.test(name)) {
    return 'EXCLUDED';
  }
  return 'MID';
}

export function resolveDetailedMuscleKey(ex, libEntry) {
  if (ex?.isMobility || /^MOB-/i.test(String(ex?.libCode || '')) || String(ex?.target || '').toUpperCase() === 'MOBILITY') {
    return 'MOBILITY';
  }
  if (libEntry && isLibraryMobilityItem(libEntry)) return 'MOBILITY';

  const target = String(ex?.target || '').toUpperCase();
  const name = String(ex?.name || libEntry?.name || '').toUpperCase();
  const primary = String(libEntry?.primary || '').toUpperCase();

  if (target === 'UPPER GLUTE' || primary.includes('GLUTEUS MEDIUS') || /ABDUCTION|KICKBACK/.test(name)) return 'UPPER_GLUTE';
  if (target === 'GLUTE & HAMS') {
    if (/RDL|ROMANIAN|HAMSTRING|LEG CURL|GOOD MORNING|NORDIC/.test(name)) return 'HAMSTRINGS';
    return 'GLUTE_MAX';
  }
  if (target.includes('GLUTE') || primary.includes('GLUTEUS MAXIMUS')) return 'GLUTE_MAX';
  if (target.includes('HAM') || primary.includes('HAMSTRING')) return 'HAMSTRINGS';
  if (target.includes('QUAD') || primary.includes('QUADRICEP')) return 'QUADS';
  if (target.includes('REAR DELT') || primary.includes('REAR DELT') || /REAR DELT/.test(name)) return 'REAR_DELT';
  if (target === 'LAT' || primary.includes('LATISSIMUS')) return 'LATS';
  if (target.includes('BACK') || target.includes('TRAP') || primary.includes('UPPER BACK')) return 'MID_BACK';
  if (target.includes('CHEST') || primary.includes('CHEST')) return 'CHEST';
  if (target.includes('SHOULDER') || target.includes('DELT') || primary.includes('DELTOID')) return 'DELTS';
  if (target.includes('ARM') || primary.includes('BICEP') || primary.includes('TRICEP') || primary.includes('FOREARM')) return 'ARMS';
  if (target.includes('ABS') || target.includes('CORE') || primary.includes('CORE')) return 'CORE';
  if (target.includes('LOWER ACC') || primary.includes('CALVE') || primary.includes('ADDUCTOR') || primary.includes('TIBIALIS')) return 'LOWER_ACC';

  return 'GLUTE_MAX';
}

export function analyzeWeekProgram(week, allLibItems = [], { mode = 'planned' } = {}) {
  const muscleSets = {};
  Object.keys(MUSCLE_THRESHOLDS).forEach((k) => {
    muscleSets[k] = 0;
  });

  const profiles = {
    LENGTHENED: 0,
    MID: 0,
    SHORTENED: 0,
    excludedSets: 0,
    totalHypertrophy: 0,
    pct: { LENGTHENED: 0, MID: 0, SHORTENED: 0 }
  };

  let totalWorkingSets = 0;
  let totalMobilitySets = 0;
  const sessionStats = [];
  const sessions = Array.isArray(week?.sessions) ? week.sessions.filter((s) => s && !s.deletedAtMs) : [];

  sessions.forEach((s, idx) => {
    let workingSets = 0;
    let mobilitySets = 0;
    (s.exercises || []).forEach((ex) => {
      const logs = Array.isArray(ex.logs) ? ex.logs : [];
      const sets = mode === 'completed'
        ? logs.filter((l) => l.done).length
        : (logs.length || Number(ex.sets) || 0);
      if (sets <= 0) return;

      const libEntry = findLibraryEntryInList(ex, allLibItems);
      const muscleKey = resolveDetailedMuscleKey(ex, libEntry);
      if (muscleKey === 'MOBILITY') {
        mobilitySets += sets;
        totalMobilitySets += sets;
        profiles.excludedSets += sets;
        return;
      }

      workingSets += sets;
      totalWorkingSets += sets;
      if (muscleSets[muscleKey] !== undefined) {
        muscleSets[muscleKey] += sets;
      }

      const prof = classifyResistanceProfile(ex, libEntry);
      if (prof === 'LENGTHENED' || prof === 'MID' || prof === 'SHORTENED') {
        profiles[prof] += sets;
        profiles.totalHypertrophy += sets;
      } else {
        profiles.excludedSets += sets;
      }
    });

    sessionStats.push({
      sessionId: s.id,
      sessionIndex: idx,
      dayShort: s.dayShort || `Day ${idx + 1}`,
      title: s.title || '',
      workingSets,
      mobilitySets,
      highFatigue: workingSets > HIGH_FATIGUE_SESSION_SETS
    });
  });

  if (profiles.totalHypertrophy > 0) {
    profiles.pct.LENGTHENED = Math.round((profiles.LENGTHENED / profiles.totalHypertrophy) * 100);
    profiles.pct.MID = Math.round((profiles.MID / profiles.totalHypertrophy) * 100);
    profiles.pct.SHORTENED = Math.max(0, 100 - profiles.pct.LENGTHENED - profiles.pct.MID);
  }

  const muscles = Object.entries(MUSCLE_THRESHOLDS).map(([key, meta]) => {
    const sets = muscleSets[key] || 0;
    let status = 'none';
    if (sets > meta.mrv) status = 'over';
    else if (sets > meta.mavHigh) status = 'high';
    else if (sets >= meta.mev) status = 'optimal';
    else if (sets > 0 || (meta.priority && totalWorkingSets > 0)) status = 'under';
    return { key, ...meta, sets, status };
  });

  const alerts = [];

  // Layer 1: Muscle Volume MEV / MRV alerts
  muscles.forEach((m) => {
    if (m.sets > m.mrv) {
      alerts.push({
        severity: 'danger',
        category: 'volume',
        title: `${m.label}: Over MRV`,
        detail: `${m.sets} sets exceeds MRV (${m.mrv}) — consider trimming or shifting volume.`
      });
    } else if (totalWorkingSets > 0 && ((m.sets > 0 && m.sets < m.mev) || (m.priority && m.sets === 0))) {
      alerts.push({
        severity: 'amber',
        category: 'volume',
        title: `${m.label}: Under MEV`,
        detail: `${m.sets} sets is below MEV (${m.mev}) for hypertrophy stimulus.`
      });
    }
  });

  // Layer 2: Resistance Profile Imbalance alerts
  if (profiles.totalHypertrophy >= 8) {
    if (profiles.LENGTHENED === 0) {
      alerts.push({
        severity: 'amber',
        category: 'profile',
        title: 'No Lengthened-Biased Sets',
        detail: 'Add stretch-loaded movements (e.g., RDL, Split Squat, Incline Press) for full-ROM hypertrophy.'
      });
    } else {
      for (const k of ['LENGTHENED', 'MID', 'SHORTENED']) {
        if (profiles.pct[k] > 75) {
          alerts.push({
            severity: 'amber',
            category: 'profile',
            title: 'Resistance Profile Skewed',
            detail: `${profiles.pct[k]}% of hypertrophy sets are ${PROFILE_META[k]}-biased (>75%). Balance across curves.`
          });
          break;
        }
      }
    }
  }

  // Layer 3: High-Fatigue Session alerts (>22 working sets)
  sessionStats.forEach((st) => {
    if (st.highFatigue) {
      alerts.push({
        severity: 'danger',
        category: 'fatigue',
        title: `High Session Fatigue (${st.dayShort})`,
        detail: `${st.workingSets} working sets in one session (>${HIGH_FATIGUE_SESSION_SETS}). Split volume across days.`
      });
    }
  });

  // Sort danger alerts first, then amber
  alerts.sort((a, b) => (a.severity === 'danger' ? 0 : 1) - (b.severity === 'danger' ? 0 : 1));

  return {
    mode,
    totalWorkingSets,
    totalMobilitySets,
    muscleSets,
    muscles,
    profiles,
    sessionStats,
    alerts
  };
}
