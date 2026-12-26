/**
 * Movement Science & Mobility Library V3 metadata helpers + lazy JSON loader.
 * Vite splits exerciseLibraryV3.json into a separate lazy chunk so the initial
 * app boot stays light and fast on mobile.
 */

export const CLIENT_AUDIENCE_PRESETS = [
  { id: 'office', label: '🎯 Office Posture (UCS & LCS)', codes: ['EX-37', 'EX-68', 'EX-41', 'EX-46', 'EX-49', 'EX-53', 'EX-54', 'EX-55', 'EX-56', 'EX-57', 'EX-58', 'EX-60', 'MOB-09', 'MOB-14', 'MOB-15', 'MOB-16', 'MOB-21', 'MOB-22', 'MOB-23', 'MOB-25'] },
  { id: 'postpartum', label: '🎯 Postpartum Recovery', codes: ['EX-26', 'EX-46', 'EX-49', 'EX-60', 'EX-73', 'EX-77', 'MOB-01', 'MOB-06', 'MOB-10', 'MOB-14', 'MOB-18', 'MOB-20', 'MOB-27'] },
  { id: 'women40', label: '🎯 Women 40+ & Bone Health', codes: ['EX-01', 'EX-08', 'EX-11', 'EX-29', 'EX-78', 'EX-85', 'MOB-02', 'MOB-06', 'MOB-15', 'MOB-19', 'MOB-23', 'MOB-27'] },
  { id: 'rehab', label: '🎯 Injury Rehab & Return', codes: ['EX-10', 'EX-06', 'EX-62', 'EX-65', 'EX-81', 'EX-82', 'EX-83', 'EX-84', 'MOB-01', 'MOB-02', 'MOB-03', 'MOB-06', 'MOB-07', 'MOB-12', 'MOB-18', 'MOB-24'] },
  { id: 'runner', label: '🎯 Runners & Flat Feet', codes: ['EX-06', 'EX-13', 'EX-14', 'EX-17', 'EX-20', 'EX-21', 'EX-59', 'EX-63', 'EX-81', 'MOB-01', 'MOB-03', 'MOB-04', 'MOB-12', 'MOB-13', 'MOB-27'] }
];

export const LEGACY_LIB_ALIAS = {
  'DEADLIFT': 'EX-11',
  'HIP THRUST': 'EX-15',
  'RDL': 'EX-13',
  'RDL (BARBELL)': 'EX-13',
  'BULGARIAN SPLIT SQUAT': 'EX-06',
  'B STANCE RDL': 'EX-64',
  'HIP EXTENSION': 'EX-16',
  'CABLE GLUTE KICKBACK': 'EX-17',
  'HIP ABDUCTION': 'EX-17',
  'ADDUCTOR MACHINE': 'EX-65',
  'LEG PRESS': 'EX-04',
  'ELEVATED LUNGES': 'EX-07',
  'SL RDL': 'EX-14',
  'BB BENCH PRESS': 'EX-22',
  'INCLINE DB PRESS': 'EX-24',
  'PULLUPS': 'EX-34',
  'CHINUP': 'EX-34',
  'PULLUPS W MACHINE': 'EX-34',
  'LAT PULLDOWN (WIDE)': 'EX-35',
  'LAT PULLDOWN (WIDE/NEUTRAL)': 'EX-35',
  'SA LAT PULLDOWN': 'EX-35',
  'SA BENT OVER ROW': 'EX-39',
  'SEATED CABLE ROW': 'EX-38',
  'T BAR ROW': 'EX-37',
  'CABLE REAR DELT FLYES': 'EX-42',
  'REAR DELT FLYES': 'EX-42',
  'CABLE PULLOVER': 'EX-40',
  'BENCH LEG RAISES': 'EX-47',
  'DRAGON FLAG': 'EX-74'
};

let cachedBaseLibrary = null;
let loadPromise = null;

export function getLoadedBaseLibrary() {
  return cachedBaseLibrary || [];
}

export function isBaseLibraryLoaded() {
  return Array.isArray(cachedBaseLibrary);
}

export async function ensureExerciseLibraryLoaded() {
  if (Array.isArray(cachedBaseLibrary)) return cachedBaseLibrary;
  if (!loadPromise) {
    loadPromise = import('./exerciseLibraryV3.json')
      .then((mod) => {
        const list = Array.isArray(mod?.default) ? mod.default : (Array.isArray(mod) ? mod : []);
        cachedBaseLibrary = list;
        return list;
      })
      .catch((err) => {
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}

export function normalizeSearchText(str) {
  return String(str || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().trim();
}

export function isLibraryMobilityItem(item) {
  if (!item) return false;
  return !!item.isMobility ||
    /^MOB-/i.test(item.code || '') ||
    /^Mobility/i.test(item.group || '') ||
    /^EX-(55|56)[a-z]?$/i.test(item.code || '');
}

export function isLibraryConditioningItem(item) {
  if (!item) return false;
  return /^CON-/i.test(item.code || '') ||
    /^Conditioning/i.test(item.group || '');
}

export function isLibraryPlyoItem(item) {
  if (!item) return false;
  return /^PLY-/i.test(item.code || '') ||
    /^Plyometrics/i.test(item.group || '');
}

export function mapLibraryGroupBucket(item) {
  if (!item) return 'LOWER_PULL';
  if (item.groupBucket) return item.groupBucket;
  const g = String(item.group || '');
  if (g.startsWith('Mobility – Foot') || g === 'Corrective & Ankle') return 'MOB_FOOT';
  if (g.startsWith('Mobility – Hip') || g === 'Mobility & Hip') return 'MOB_HIP';
  if (g.startsWith('Mobility – Spine') || g === 'Mobility & T-Spine') return 'MOB_SPINE';
  if (g.startsWith('Mobility – Scapular') || g === 'Corrective & Shoulder') return 'MOB_SHOULDER';
  if (g.startsWith('Mobility')) return 'MOB_OTHER';
  if (isLibraryConditioningItem(item)) return 'CONDITIONING';
  if (isLibraryPlyoItem(item)) return 'PLYOMETRICS';
  if (g === 'Lower Body Push') return 'LOWER_PUSH';
  if (g === 'Lower Body Pull') return 'LOWER_PULL';
  if (g === 'Upper Body Push') return 'UPPER_PUSH';
  if (g === 'Upper Body Pull') return 'UPPER_PULL';
  if (g === 'Core & Functional') return 'CORE';
  if (g.startsWith('Power') || g.startsWith('Speed') || g.startsWith('Nontraditional') || g.startsWith('Variable') || g.startsWith('Aerobic')) return 'PLYOMETRICS';
  if (g.startsWith('Corrective')) return 'CORRECTIVE';
  return isLibraryMobilityItem(item) ? 'MOB_OTHER' : 'LOWER_PULL';
}

export function mapPrimaryMuscleToTarget(primary) {
  const p = String(primary || '').toLowerCase();
  if (p.includes('quadriceps')) return 'QUADS';
  if (p.includes('gluteus maximus')) return 'GLUTE';
  if (p.includes('gluteus medius')) return 'UPPER GLUTE';
  if (p.includes('hamstrings')) return 'GLUTE & HAMS';
  if (p.includes('latissimus')) return 'LAT';
  if (p.includes('upper back')) return 'MID BACK & TRAPS';
  if (p.includes('rear deltoid')) return 'REAR DELT';
  if (p.includes('chest')) return 'CHEST';
  if (p.includes('deltoid')) return 'SHOULDER';
  if (p.includes('biceps') || p.includes('triceps') || p.includes('forearms')) return 'ARMS';
  if (p.includes('core')) return 'ABS & CORE';
  if (p.includes('calves') || p.includes('adductors') || p.includes('tibialis')) return 'LOWER ACC';
  if (p.includes('neck') || p.includes('spine') || p.includes('hip mobility')) return 'MOBILITY';
  return 'GLUTE';
}

export function inferDefaultsFromLibraryItem(item) {
  const isMob = isLibraryMobilityItem(item);
  if (isMob && !item.isCustom) {
    return {
      target: 'MOBILITY',
      unit: 'BW',
      sets: 2,
      reps: 10,
      load: 0,
      rest: 30,
      plusSet: false,
      isMobility: true
    };
  }
  const nameStr = String(item.name || '');
  const groupStr = String(item.group || '');
  const target = item.target || (isMob ? 'MOBILITY' : mapPrimaryMuscleToTarget(item.primary));
  const isBw = item.unit
    ? item.unit === 'BW'
    : /(bodyweight|push-up|pull-up|chin-up|dip\b|plank|dead bug|bird dog|dragon flag|hanging leg raise|ab wheel|pike|mcgill|hollow|nordic|sissy|step-down|jump|skip|band|isometric|bridge|y-t-w|inverted row|tibialis|copenhagen|ergometer)/i.test(nameStr);
  const unit = isBw ? 'BW' : 'kg';

  if (item.isCustom) {
    return {
      target,
      unit,
      sets: item.sets || 3,
      reps: item.reps || 10,
      load: unit === 'BW' ? 0 : (Number(item.load) || 0),
      rest: item.rest || (isMob ? 30 : 90),
      plusSet: !!item.plusSet,
      isMobility: isMob
    };
  }

  const isMainCompound = /(power |snatch|deadlift|back squat|front squat|bench press|\bohp\b|push press|pull-up|hip thrust)/i.test(nameStr);
  const isCoreOrCorrective = /(core|corrective)/i.test(groupStr);
  return {
    target,
    unit,
    sets: 3,
    reps: isMainCompound ? 6 : (isCoreOrCorrective ? 12 : 10),
    load: 0,
    rest: isMainCompound ? 120 : (isCoreOrCorrective ? 60 : 90),
    plusSet: isMainCompound,
    isMobility: isMob
  };
}

export function mergeLibraryLists(customList, remoteList, baseList = getLoadedBaseLibrary()) {
  const activeCustom = (Array.isArray(customList) ? customList : []).filter(item => item && item.code && !item.deletedAtMs);
  const seen = new Set();
  const merged = [];
  [...activeCustom, ...(Array.isArray(remoteList) ? remoteList : []), ...(Array.isArray(baseList) ? baseList : [])].forEach(item => {
    if (!item || !item.code) return;
    const key = String(item.code).trim().toUpperCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(item);
  });
  return merged;
}

export function findLibraryEntryInList(ex, allItems) {
  if (!ex || !Array.isArray(allItems) || allItems.length === 0) return null;
  if (ex.libCode) {
    const byCode = allItems.find(i => i.code === ex.libCode);
    if (byCode) return byCode;
  }
  const upper = String(ex.name || '').trim().toUpperCase();
  if (!upper) return null;
  const byName = allItems.find(i => String(i.name || '').trim().toUpperCase() === upper);
  if (byName) return byName;
  const aliasCode = LEGACY_LIB_ALIAS[upper];
  if (aliasCode) {
    return allItems.find(i => i.code === aliasCode) || null;
  }
  return null;
}
