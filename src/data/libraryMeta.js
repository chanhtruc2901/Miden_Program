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
  'B STANCE RDL': 'EX-64b',
  'HIP EXTENSION': 'EX-16',
  'HIP ABDUCTION': 'EX-94',
  'ADDUCTOR MACHINE': 'EX-65b',
  'LEG PRESS': 'EX-04',
  'ELEVATED LUNGES': 'EX-92',
  'SL RDL': 'EX-14',
  'BB BENCH PRESS': 'EX-22',
  'INCLINE DB PRESS': 'EX-24',
  'PULLUPS': 'EX-34a',
  'CHINUP': 'EX-34b',
  'PULLUPS W MACHINE': 'EX-34a',
  'LAT PULLDOWN (WIDE)': 'EX-35',
  'LAT PULLDOWN (WIDE/NEUTRAL)': 'EX-35',
  'SA LAT PULLDOWN': 'EX-35',
  'SA BENT OVER ROW': 'EX-39',
  'SEATED CABLE ROW': 'EX-38',
  'T BAR ROW': 'EX-37b',
  'CABLE REAR DELT FLYES': 'EX-95',
  'REAR DELT FLYES': 'EX-42b',
  'CABLE PULLOVER': 'EX-40',
  'BENCH LEG RAISES': 'EX-47a',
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

export function inferEquipmentBucket(item) {
  if (!item) return 'BODYWEIGHT';
  const explicit = String(item.equipment || '').trim().toUpperCase();
  if (['BARBELL', 'DUMBBELL', 'KETTLEBELL', 'CABLE', 'MACHINE', 'BAND', 'BODYWEIGHT'].includes(explicit)) {
    return explicit;
  }
  const text = `${item.name || ''} ${item.group || ''} ${item.primary || ''}`;
  if (/(barbell|\bbb\b|trap bar|ez[- ]bar|smith|landmine|back squat|front squat|deadlift|hip thrust)/i.test(text) && !/(dumbbell|\bdb\b|kettlebell|\bkb\b|cable|machine|band)/i.test(text)) {
    if (/(cable|pulldown|row machine|leg press|hack|abduction|adductor|extension machine|curl machine|pec deck|assisted)/i.test(text)) return 'MACHINE';
    if (/(barbell|\bbb\b|trap bar|ez[- ]bar|landmine|back squat|front squat|conventional deadlift|sumo deadlift|romanian deadlift|rdl|bench press)/i.test(text)) return 'BARBELL';
  }
  if (/(kettlebell|\bkb\b|turkish get-up)/i.test(text)) return 'KETTLEBELL';
  if (/(dumbbell|\bdb\b|goblet)/i.test(text)) return 'DUMBBELL';
  if (/(cable|rope pushdown|face pull|woodchop|pallof)/i.test(text)) return 'CABLE';
  if (/(machine|leg press|hack squat|smith|pulldown|chest-supported|pec deck|abduction|adductor|leg extension|leg curl|seated calf|ergometer|skierg|rower|air bike|assault|sled)/i.test(text)) return 'MACHINE';
  if (/(band|elastic|monster walk|clamshell band)/i.test(text)) return 'BAND';
  if (/(barbell|\bbb\b|trap bar|ez[- ]bar|landmine|back squat|front squat|rdl|deadlift|bench press|overhead press|hip thrust)/i.test(text)) return 'BARBELL';
  return 'BODYWEIGHT';
}

export function inferResistanceCurveBucket(item) {
  if (!item) return 'EXCLUDED';
  if (isLibraryMobilityItem(item) || isLibraryConditioningItem(item) || isLibraryPlyoItem(item)) {
    return 'EXCLUDED';
  }
  const rawProfile = String(item.profile || '').trim();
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
  const name = String(item.name || '');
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

function applyOverrideOnBase(baseItem, overrideItem) {
  const merged = { ...baseItem };
  if (overrideItem.videoUrl !== undefined) merged.videoUrl = String(overrideItem.videoUrl || '').trim();
  if (overrideItem.customCue !== undefined) merged.customCue = String(overrideItem.customCue || '').trim();
  if (overrideItem.notes !== undefined) merged.notes = String(overrideItem.notes || '').trim();
  if (overrideItem.equipment !== undefined && overrideItem.equipment) merged.equipment = overrideItem.equipment;
  merged.isCustom = false;
  merged.isBuiltInOverride = true;
  merged.hasCustomVideo = !!merged.videoUrl;
  merged.updatedAtMs = Math.max(Number(baseItem.updatedAtMs) || 0, Number(overrideItem.updatedAtMs) || 0);
  return merged;
}

export function mergeLibraryLists(customList, remoteList, baseList = getLoadedBaseLibrary()) {
  const baseArr = Array.isArray(baseList) ? baseList : [];
  const remoteArr = Array.isArray(remoteList) ? remoteList : [];
  const activeCustom = (Array.isArray(customList) ? customList : []).filter((item) => item && item.code && !item.deletedAtMs);

  const baseByKey = new Map();
  baseArr.forEach((item) => {
    if (!item || !item.code) return;
    baseByKey.set(String(item.code).trim().toUpperCase(), item);
  });
  remoteArr.forEach((item) => {
    if (!item || !item.code) return;
    const key = String(item.code).trim().toUpperCase();
    if (!baseByKey.has(key)) baseByKey.set(key, item);
  });

  const seen = new Set();
  const merged = [];

  // Process custom & override records first so custom-only items sit at top and overrides enrich built-in items
  activeCustom.forEach((item) => {
    const key = String(item.code).trim().toUpperCase();
    if (seen.has(key)) return;
    seen.add(key);
    if (item.isOverride || baseByKey.has(key)) {
      const base = baseByKey.get(key);
      if (base) {
        merged.push(applyOverrideOnBase(base, item));
        return;
      }
    }
    merged.push(item);
  });

  remoteArr.forEach((item) => {
    if (!item || !item.code) return;
    const key = String(item.code).trim().toUpperCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(item);
  });

  baseArr.forEach((item) => {
    if (!item || !item.code) return;
    const key = String(item.code).trim().toUpperCase();
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(item);
  });

  return merged;
}

let lastIndexSig = '';
let cachedIndexedItems = [];

function buildLibrarySignature(customList, remoteList, baseList) {
  const cArr = Array.isArray(customList) ? customList : [];
  const rArr = Array.isArray(remoteList) ? remoteList : [];
  const bArr = Array.isArray(baseList) ? baseList : [];
  let cSig = `${cArr.length}:`;
  for (let i = 0; i < cArr.length; i++) {
    const it = cArr[i];
    if (!it) continue;
    cSig += `${it.code || ''}|${it.updatedAtMs || 0}|${it.deletedAtMs || 0}|${it.videoUrl ? 1 : 0};`;
  }
  return `${cSig}#r${rArr.length}#b${bArr.length}`;
}

export function getIndexedLibraryItems(customList, remoteList, baseList = getLoadedBaseLibrary()) {
  const sig = buildLibrarySignature(customList, remoteList, baseList);
  if (sig === lastIndexSig && cachedIndexedItems.length > 0) {
    return cachedIndexedItems;
  }
  const merged = mergeLibraryLists(customList, remoteList, baseList);
  cachedIndexedItems = merged.map((item) => {
    const isMob = isLibraryMobilityItem(item);
    const isCon = !isMob && isLibraryConditioningItem(item);
    const isPly = !isMob && !isCon && isLibraryPlyoItem(item);
    const typeBucket = isMob ? 'MOBILITY' : (isCon ? 'CONDITIONING' : (isPly ? 'PLYO' : 'RESISTANCE'));
    return {
      ...item,
      _typeBucket: typeBucket,
      _equipBucket: inferEquipmentBucket(item),
      _curveBucket: inferResistanceCurveBucket(item),
      _groupBucket: mapLibraryGroupBucket(item),
      _hasVideo: !!String(item.videoUrl || '').trim(),
      _searchHay: normalizeSearchText([
        item.code, item.name, item.primary, item.syn1, item.syn2,
        item.group, item.goal, item.audience, item.bio, item.cue, item.customCue, item.kw
      ].join(' '))
    };
  });
  lastIndexSig = sig;
  return cachedIndexedItems;
}

export function findLibraryEntryInList(ex, allItems) {
  if (!ex || !Array.isArray(allItems) || allItems.length === 0) return null;
  if (ex.libCode) {
    const byCode = allItems.find((i) => i.code === ex.libCode);
    if (byCode) return byCode;
  }
  const upper = String(ex.name || '').trim().toUpperCase();
  if (!upper) return null;
  const byName = allItems.find((i) => String(i.name || '').trim().toUpperCase() === upper);
  if (byName) return byName;
  const aliasCode = LEGACY_LIB_ALIAS[upper];
  if (aliasCode) {
    return allItems.find((i) => i.code === aliasCode) || null;
  }
  return null;
}
