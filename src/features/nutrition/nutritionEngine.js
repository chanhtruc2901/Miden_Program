/**
 * Pure client-side nutrition & meal-planning calculation engine (MiTrack v9).
 * Implements:
 * - Eric Trexler IDW (Ideal Body Weight) & Katch-McArdle / Mifflin-St Jeor BMR
 * - ISSN macro scaling factors (g/kg FFM & g/kg IDW)
 * - Precision Nutrition sequential auto-compensation & hand-unit meal distribution
 * - Google Sheets `Meal_Plan` export row builder
 */
import * as idbStore from '../../storage/idbStore.js';

export const PORTION_PROFILES = {
  fruit: {
    key: 'fruit',
    label: 'Fresh Fruit',
    measure: '1 Cup',
    handUnit: 'handful',
    handPerServing: 1.5,
    c: 20,
    p: 1,
    f: 0
  },
  veg: {
    key: 'veg',
    label: 'Non-Starchy Veggies',
    measure: '1 Cup',
    handUnit: 'fist',
    handPerServing: 1,
    c: 5,
    p: 1.5,
    f: 0
  },
  carb: {
    key: 'carb',
    label: 'Cooked Carbs',
    measure: '1 Cup',
    handUnit: 'cupped handful',
    handPerServing: 2,
    c: 45,
    p: 5,
    f: 1.5
  },
  protein: {
    key: 'protein',
    label: 'Lean Protein',
    measure: '~85g cooked',
    handUnit: 'palm',
    handPerServing: 1,
    c: 0,
    p: 24,
    f: 2
  },
  fat: {
    key: 'fat',
    label: 'Healthy Fats',
    measure: '1 tbsp',
    handUnit: 'thumb',
    handPerServing: 1,
    c: 2,
    p: 2,
    f: 8.5
  }
};

export const DAIRY_WHEY_PRESETS = [
  { id: 'fresh_unsweet_180', label: 'Unsweetened Milk 180ml', unit: 'carton', p: 6, c: 8, f: 6 },
  { id: 'fresh_pouch_220', label: 'Fresh Milk Pouch 220ml', unit: 'pouch', p: 7, c: 10, f: 7.5 },
  { id: 'fresh_low_sugar_180', label: 'Low-Sugar Milk 180ml', unit: 'carton', p: 5.5, c: 14, f: 6 },
  { id: 'yogurt_100', label: 'Plain Yogurt 100g', unit: 'tub', p: 3.5, c: 14, f: 3 },
  { id: 'greek_yogurt_120', label: 'Greek Yogurt 120g', unit: 'tub', p: 11, c: 5, f: 4 },
  { id: 'soy_milk_200', label: 'Soy Milk 200ml', unit: 'carton', p: 6.5, c: 4, f: 4 },
  { id: 'whey_scoop', label: 'Whey Protein 1 scoop', unit: 'scoop', p: 24, c: 2, f: 1.5 }
];

export const PAL_OPTIONS = [
  { value: 1.2, label: '1.2 — Sedentary (desk job)' },
  { value: 1.375, label: '1.375 — Lightly active (1–3 days/wk)' },
  { value: 1.55, label: '1.55 — Moderately active (3–5 days/wk)' },
  { value: 1.725, label: '1.725 — Very active (6–7 days/wk)' },
  { value: 1.9, label: '1.9 — Athlete / intense daily training' }
];

export const GOAL_OPTIONS = [
  { value: 'cut', label: 'Fat Loss', defaultCarb: 2.5, defaultProtein: 2.2, defaultFat: 0.7 },
  { value: 'recomp', label: 'Body Recomp', defaultCarb: 3.0, defaultProtein: 2.0, defaultFat: 0.7 },
  { value: 'bulk', label: 'Lean Bulk', defaultCarb: 4.0, defaultProtein: 1.8, defaultFat: 0.8 }
];

export const STEPS_OPTIONS = ['6k–8k', '8k–10k', '>10k'];

export const MEAL_MODES = [
  {
    id: '3_std',
    label: '3 Standard Meals (Breakfast · Lunch · Dinner)',
    slots: [
      { id: 'breakfast', icon: '🌅', name: 'Breakfast', ratio: { carb: 0.3, protein: 0.3, fat: 0.3, fruit: 0.5, veg: 0.2, dairy: 1 } },
      { id: 'lunch', icon: '☀️', name: 'Lunch', ratio: { carb: 0.4, protein: 0.4, fat: 0.35, fruit: 0.5, veg: 0.4, dairy: 0 } },
      { id: 'dinner', icon: '🌙', name: 'Dinner', ratio: { carb: 0.3, protein: 0.3, fat: 0.35, fruit: 0, veg: 0.4, dairy: 0 } }
    ]
  },
  {
    id: '4_pm',
    label: '4 Meals — PM Workout (Breakfast · Lunch · Pre/Post · Dinner)',
    slots: [
      { id: 'breakfast', icon: '🌅', name: 'Breakfast', ratio: { carb: 0.25, protein: 0.25, fat: 0.3, fruit: 0.4, veg: 0.2, dairy: 0.5 } },
      { id: 'lunch', icon: '☀️', name: 'Lunch', ratio: { carb: 0.3, protein: 0.3, fat: 0.35, fruit: 0.2, veg: 0.4, dairy: 0 } },
      { id: 'snack', icon: '⚡', name: 'Pre/Post Snack', ratio: { carb: 0.2, protein: 0.2, fat: 0.05, fruit: 0.4, veg: 0, dairy: 0.5 } },
      { id: 'dinner', icon: '🌙', name: 'Dinner', ratio: { carb: 0.25, protein: 0.25, fat: 0.3, fruit: 0, veg: 0.4, dairy: 0 } }
    ]
  },
  {
    id: '4_am',
    label: '4 Meals — AM Workout (Pre/Post · Breakfast · Lunch · Dinner)',
    slots: [
      { id: 'snack', icon: '⚡', name: 'Pre/Post Snack', ratio: { carb: 0.2, protein: 0.15, fat: 0.05, fruit: 0.5, veg: 0, dairy: 0.5 } },
      { id: 'breakfast', icon: '🌅', name: 'Breakfast', ratio: { carb: 0.25, protein: 0.3, fat: 0.25, fruit: 0.5, veg: 0.2, dairy: 0.5 } },
      { id: 'lunch', icon: '☀️', name: 'Lunch', ratio: { carb: 0.3, protein: 0.3, fat: 0.35, fruit: 0, veg: 0.4, dairy: 0 } },
      { id: 'dinner', icon: '🌙', name: 'Dinner', ratio: { carb: 0.25, protein: 0.25, fat: 0.35, fruit: 0, veg: 0.4, dairy: 0 } }
    ]
  },
  {
    id: '2_if',
    label: '2 Main Meals (Lunch · Dinner) / IF 16:8',
    slots: [
      { id: 'lunch', icon: '☀️', name: 'Lunch (Break Fast)', ratio: { carb: 0.5, protein: 0.5, fat: 0.5, fruit: 0.6, veg: 0.5, dairy: 1 } },
      { id: 'dinner', icon: '🌙', name: 'Dinner', ratio: { carb: 0.5, protein: 0.5, fat: 0.5, fruit: 0.4, veg: 0.5, dairy: 0 } }
    ]
  }
];

export function createDefaultNutritionConfig() {
  return {
    gender: 'male',
    age: 26,
    heightCm: 172,
    weightKg: 70,
    ffmKg: 0,
    goal: 'recomp',
    pal: 1.55,
    targetFFMI: 0,
    targetBF: 15,
    proteinFactor: 2.0,
    carbFactor: 3.0,
    fatFactor: 0.7,
    trainingHours: 1,
    stepsTarget: '8k–10k',
    fruitServings: 1.5,
    vegServings: 3,
    dairyPresetId: 'whey_scoop',
    dairyServings: 1,
    dairyCustomP: 24,
    dairyCustomC: 2,
    dairyCustomF: 1.5,
    roundingStep: 0.5,
    mealModeId: '3_std',
    updatedAt: '',
    updatedAtMs: 0
  };
}

function roundTo(val, decimals = 1) {
  const m = Math.pow(10, decimals);
  return Math.round(val * m) / m;
}

export function roundServing(val, step = 0.5) {
  if (!Number.isFinite(val) || val <= 0) return 0;
  const safeStep = step === 0.1 ? 0.1 : 0.5;
  return roundTo(Math.round(val / safeStep) * safeStep, 1);
}

function formatNumberClean(val) {
  const r = roundTo(val, 1);
  return Number.isInteger(r) ? String(r) : String(r);
}

function pluralize(count, unit) {
  if (count === 1 || count <= 0) return unit;
  if (unit === 'pouch') return 'pouches';
  return `${unit}s`;
}

export function computeBodyMetrics(config) {
  const cfg = config || createDefaultNutritionConfig();
  const weight = Math.max(0, Number(cfg.weightKg) || 0);
  const height = Math.max(0, Number(cfg.heightCm) || 0);
  const age = Math.max(0, Number(cfg.age) || 0);
  const ffm = Math.max(0, Math.min(weight > 0 ? weight : 200, Number(cfg.ffmKg) || 0));
  const pal = Math.max(1.0, Number(cfg.pal) || 1.55);
  const targetFFMI = Math.max(0, Number(cfg.targetFFMI) || 0);
  const targetBF = Math.min(30, Math.max(8, Number(cfg.targetBF) || 15));
  const hM = height / 100;

  const bmrFormula = ffm > 0 ? 'Katch-McArdle' : 'Mifflin-St Jeor';
  const bmrRaw = ffm > 0
    ? 370 + 21.6 * ffm
    : 10 * weight + 6.25 * height - 5 * age + (cfg.gender === 'female' ? -161 : 5);
  const bmr = Math.max(0, Math.round(bmrRaw));
  const tdee = Math.max(0, Math.round(bmrRaw * pal));

  const currentFFMI = ffm > 0 && hM > 0 ? roundTo(ffm / (hM * hM), 1) : 0;
  const currentBF = ffm > 0 && weight > 0 ? roundTo(Math.max(0, (1 - ffm / weight) * 100), 1) : 0;

  const idwRaw = hM > 0
    ? (targetFFMI > 0 ? (targetFFMI * hM * hM) / (1 - targetBF / 100) : 22 * hM * hM)
    : weight;
  const idw = roundTo(idwRaw, 1);
  const targetFFM = roundTo(idwRaw * (1 - targetBF / 100), 1);

  return {
    bmr,
    bmrFormula,
    tdee,
    currentFFMI,
    currentBF,
    idw,
    idwMethod: targetFFMI > 0 ? 'Target FFMI' : 'BMI 22',
    targetFFM,
    targetBF,
    hasInBody: ffm > 0
  };
}

export function computeMacroTargets(config, bodyMetrics) {
  const cfg = config || createDefaultNutritionConfig();
  const bm = bodyMetrics || computeBodyMetrics(cfg);
  const weight = Math.max(0, Number(cfg.weightKg) || 0);
  const ffm = Math.max(0, Number(cfg.ffmKg) || 0);
  const proteinBaseKg = ffm > 0 ? ffm : weight;
  const idw = Math.max(0, Number(bm.idw) || weight);

  const pFactor = Math.min(3.1, Math.max(1.4, Number(cfg.proteinFactor) || 2.0));
  const cFactor = Math.min(6.0, Math.max(1.5, Number(cfg.carbFactor) || 3.0));
  const fFactor = Math.min(1.2, Math.max(0.5, Number(cfg.fatFactor) || 0.7));

  const proteinG = Math.round(proteinBaseKg * pFactor);
  const carbG = Math.round(idw * cFactor);
  const fatG = Math.round(idw * fFactor);

  const proteinKcal = proteinG * 4;
  const carbKcal = carbG * 4;
  const fatKcal = fatG * 9;
  const totalKcal = proteinKcal + carbKcal + fatKcal;

  const safeTotal = Math.max(1, totalKcal);
  const proteinPct = Math.round((proteinKcal / safeTotal) * 100);
  const carbPct = Math.round((carbKcal / safeTotal) * 100);
  const fatPct = Math.max(0, 100 - proteinPct - carbPct);

  const tdee = bm.tdee || 0;
  const tdeeDiffKcal = totalKcal - tdee;
  const tdeeDiffPct = tdee > 0 ? roundTo((tdeeDiffKcal / tdee) * 100, 1) : 0;

  const trainingHours = Math.max(0, Number(cfg.trainingHours) || 0);
  const extraWaterL = trainingHours * 0.5;
  const waterMinL = roundTo((weight * 35) / 1000 + extraWaterL, 1);
  const waterMaxL = roundTo((weight * 40) / 1000 + extraWaterL, 1);

  return {
    proteinBaseLabel: ffm > 0 ? 'FFM' : 'Body Weight',
    proteinG,
    carbG,
    fatG,
    proteinKcal,
    carbKcal,
    fatKcal,
    proteinPct,
    carbPct,
    fatPct,
    totalKcal,
    tdeeDiffKcal,
    tdeeDiffPct,
    waterMinL,
    waterMaxL
  };
}

export function computeAutoPortions(config, targets) {
  const cfg = config || createDefaultNutritionConfig();
  const tgt = targets || computeMacroTargets(cfg, computeBodyMetrics(cfg));
  const step = cfg.roundingStep === 0.1 ? 0.1 : 0.5;
  const fruitServings = Math.max(0, Number(cfg.fruitServings) || 0);
  const vegServings = Math.max(0, Number(cfg.vegServings) || 0);
  const dairyServings = Math.max(0, Number(cfg.dairyServings) || 0);

  const dairyMacro = {
    p: Math.max(0, Number(cfg.dairyCustomP) || 0),
    c: Math.max(0, Number(cfg.dairyCustomC) || 0),
    f: Math.max(0, Number(cfg.dairyCustomF) || 0)
  };

  let remP = tgt.proteinG - fruitServings * PORTION_PROFILES.fruit.p - vegServings * PORTION_PROFILES.veg.p - dairyServings * dairyMacro.p;
  let remC = tgt.carbG - fruitServings * PORTION_PROFILES.fruit.c - vegServings * PORTION_PROFILES.veg.c - dairyServings * dairyMacro.c;
  let remF = tgt.fatG - fruitServings * PORTION_PROFILES.fruit.f - vegServings * PORTION_PROFILES.veg.f - dairyServings * dairyMacro.f;

  const carbServings = Math.max(0, roundServing(remC / PORTION_PROFILES.carb.c, step));
  remC -= carbServings * PORTION_PROFILES.carb.c;
  remP -= carbServings * PORTION_PROFILES.carb.p;
  remF -= carbServings * PORTION_PROFILES.carb.f;

  const proteinServings = Math.max(0, roundServing(remP / PORTION_PROFILES.protein.p, step));
  remC -= proteinServings * PORTION_PROFILES.protein.c;
  remP -= proteinServings * PORTION_PROFILES.protein.p;
  remF -= proteinServings * PORTION_PROFILES.protein.f;

  const fatServings = Math.max(0, roundServing(remF / PORTION_PROFILES.fat.f, step));

  const actualP = roundTo(
    fruitServings * PORTION_PROFILES.fruit.p +
    vegServings * PORTION_PROFILES.veg.p +
    dairyServings * dairyMacro.p +
    carbServings * PORTION_PROFILES.carb.p +
    proteinServings * PORTION_PROFILES.protein.p +
    fatServings * PORTION_PROFILES.fat.p,
    1
  );
  const actualC = roundTo(
    fruitServings * PORTION_PROFILES.fruit.c +
    vegServings * PORTION_PROFILES.veg.c +
    dairyServings * dairyMacro.c +
    carbServings * PORTION_PROFILES.carb.c +
    proteinServings * PORTION_PROFILES.protein.c +
    fatServings * PORTION_PROFILES.fat.c,
    1
  );
  const actualF = roundTo(
    fruitServings * PORTION_PROFILES.fruit.f +
    vegServings * PORTION_PROFILES.veg.f +
    dairyServings * dairyMacro.f +
    carbServings * PORTION_PROFILES.carb.f +
    proteinServings * PORTION_PROFILES.protein.f +
    fatServings * PORTION_PROFILES.fat.f,
    1
  );
  const actualKcal = Math.round(actualP * 4 + actualC * 4 + actualF * 9);

  const pct = (actual, target) => (target > 0 ? Math.round((actual / target) * 100) : 100);
  const kcalPct = pct(actualKcal, tgt.totalKcal);
  const pPct = pct(actualP, tgt.proteinG);
  const cPct = pct(actualC, tgt.carbG);
  const fPct = pct(actualF, tgt.fatG);
  const inRange = (v) => v >= 95 && v <= 105;

  return {
    servings: {
      fruit: roundTo(fruitServings, 1),
      veg: roundTo(vegServings, 1),
      dairy: roundTo(dairyServings, 1),
      carb: carbServings,
      protein: proteinServings,
      fat: fatServings
    },
    actual: {
      proteinG: actualP,
      carbG: actualC,
      fatG: actualF,
      totalKcal: actualKcal
    },
    matchPct: {
      kcal: kcalPct,
      protein: pPct,
      carb: cPct,
      fat: fPct
    },
    isMatched: inRange(kcalPct) && inRange(pPct) && inRange(cPct) && inRange(fPct)
  };
}

export function distributeMeals(config, autoPortions) {
  const cfg = config || createDefaultNutritionConfig();
  const ap = autoPortions || computeAutoPortions(cfg, computeMacroTargets(cfg, computeBodyMetrics(cfg)));
  const mode = MEAL_MODES.find((m) => m.id === cfg.mealModeId) || MEAL_MODES[0];
  const preset = DAIRY_WHEY_PRESETS.find((p) => p.id === cfg.dairyPresetId) || DAIRY_WHEY_PRESETS[6];
  const dairyMacro = {
    p: Math.max(0, Number(cfg.dairyCustomP) || 0),
    c: Math.max(0, Number(cfg.dairyCustomC) || 0),
    f: Math.max(0, Number(cfg.dairyCustomF) || 0)
  };
  const totalS = ap.servings;
  const slots = mode.slots;

  const allocate = (total, key) => {
    const out = slots.map((s) => roundTo(roundServing(total * s.ratio[key], 0.5), 1));
    const sum = roundTo(out.reduce((a, b) => a + b, 0), 1);
    const diff = roundTo(total - sum, 1);
    if (Math.abs(diff) >= 0.1 && out.length > 0) {
      let targetIdx = out.length - 1;
      for (let i = slots.length - 1; i >= 0; i--) {
        if (slots[i].ratio[key] > 0) {
          targetIdx = i;
          break;
        }
      }
      out[targetIdx] = Math.max(0, roundTo(out[targetIdx] + diff, 1));
    }
    return out;
  };

  const carbAlloc = allocate(totalS.carb, 'carb');
  const proteinAlloc = allocate(totalS.protein, 'protein');
  const fatAlloc = allocate(totalS.fat, 'fat');
  const fruitAlloc = allocate(totalS.fruit, 'fruit');
  const vegAlloc = allocate(totalS.veg, 'veg');
  const dairyAlloc = allocate(totalS.dairy, 'dairy');

  return slots.map((slot, idx) => {
    const sCarb = carbAlloc[idx];
    const sProt = proteinAlloc[idx];
    const sFat = fatAlloc[idx];
    const sFruit = fruitAlloc[idx];
    const sVeg = vegAlloc[idx];
    const sDairy = dairyAlloc[idx];

    const kcal = Math.round(
      (sCarb * PORTION_PROFILES.carb.p + sProt * PORTION_PROFILES.protein.p + sFat * PORTION_PROFILES.fat.p + sFruit * PORTION_PROFILES.fruit.p + sVeg * PORTION_PROFILES.veg.p + sDairy * dairyMacro.p) * 4 +
      (sCarb * PORTION_PROFILES.carb.c + sProt * PORTION_PROFILES.protein.c + sFat * PORTION_PROFILES.fat.c + sFruit * PORTION_PROFILES.fruit.c + sVeg * PORTION_PROFILES.veg.c + sDairy * dairyMacro.c) * 4 +
      (sCarb * PORTION_PROFILES.carb.f + sProt * PORTION_PROFILES.protein.f + sFat * PORTION_PROFILES.fat.f + sFruit * PORTION_PROFILES.fruit.f + sVeg * PORTION_PROFILES.veg.f + sDairy * dairyMacro.f) * 9
    );

    const handPortions = {
      carb: roundTo(sCarb * PORTION_PROFILES.carb.handPerServing, 1),
      protein: roundTo(sProt * PORTION_PROFILES.protein.handPerServing, 1),
      fat: roundTo(sFat * PORTION_PROFILES.fat.handPerServing, 1),
      veggie: roundTo(sVeg * PORTION_PROFILES.veg.handPerServing, 1),
      fruit: roundTo(sFruit * PORTION_PROFILES.fruit.handPerServing, 1),
      dairy: roundTo(sDairy, 1)
    };

    const handItems = [];
    if (handPortions.carb > 0) handItems.push(`${formatNumberClean(handPortions.carb)} ${pluralize(handPortions.carb, 'cupped handful')} carbs`);
    if (handPortions.protein > 0) handItems.push(`${formatNumberClean(handPortions.protein)} ${pluralize(handPortions.protein, 'palm')} protein`);
    if (handPortions.fat > 0) handItems.push(`${formatNumberClean(handPortions.fat)} ${pluralize(handPortions.fat, 'thumb')} fats`);
    if (handPortions.veggie > 0) handItems.push(`${formatNumberClean(handPortions.veggie)} ${pluralize(handPortions.veggie, 'fist')} veggies`);
    if (handPortions.fruit > 0) handItems.push(`${formatNumberClean(handPortions.fruit)} ${pluralize(handPortions.fruit, 'handful')} fruit`);
    if (handPortions.dairy > 0) handItems.push(`${formatNumberClean(handPortions.dairy)} ${pluralize(handPortions.dairy, preset.unit)} dairy/whey`);

    return {
      id: slot.id,
      icon: slot.icon,
      name: slot.name,
      kcal,
      servings: { carb: sCarb, protein: sProt, fat: sFat, fruit: sFruit, veg: sVeg, dairy: sDairy },
      handPortions,
      dairyUnit: preset.unit,
      handItems,
      summaryLine: handItems.join(' • ')
    };
  });
}

export function buildMealPlanSheetCells(tabName, clientName, config, bodyMetrics, targets, autoPortions, meals) {
  const safeTab = tabName || 'Meal_Plan';
  const goalOption = GOAL_OPTIONS.find((g) => g.value === config.goal);
  const goalLabel = goalOption ? goalOption.label : config.goal;
  const rows = [
    ['MITRACK — MEAL PLAN', clientName, 'Goal', goalLabel, 'Updated', new Date().toISOString().slice(0, 10)],
    ['BMR', `${bodyMetrics.bmr} kcal`, 'TDEE', `${bodyMetrics.tdee} kcal`, 'IDW', `${bodyMetrics.idw} kg`],
    ['Target kcal', `${targets.totalKcal} kcal`, 'Protein (P)', `${targets.proteinG}g (${targets.proteinPct}%)`, 'Carbs (C)', `${targets.carbG}g (${targets.carbPct}%)`],
    ['Fats (F)', `${targets.fatG}g (${targets.fatPct}%)`, 'Hydration', `${targets.waterMinL}–${targets.waterMaxL} L`, 'Steps', config.stepsTarget],
    ['Match', `${autoPortions.matchPct.kcal}% kcal`, 'Actual P/C/F', `${autoPortions.actual.proteinG}/${autoPortions.actual.carbG}/${autoPortions.actual.fatG}g`, '', ''],
    ['', '', '', '', '', ''],
    ['Meal', 'Calories', 'Hand Portions', '', '', ''],
    ...meals.map((m) => [m.name, `${m.kcal} kcal`, m.summaryLine, '', '', ''])
  ];

  const colLetters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const cells = [];
  rows.forEach((row, rIdx) => {
    row.forEach((val, cIdx) => {
      cells.push({
        rangeA1: `'${safeTab.replace(/'/g, "''")}'!${colLetters[cIdx]}${rIdx + 1}`,
        value: String(val == null ? '' : val)
      });
    });
  });
  return cells;
}

export function stepsOptionToNumber(stepsOption) {
  const s = String(stepsOption || '').trim();
  if (s.includes('>10') || s.includes('10k')) return 10000;
  if (s.includes('6k')) return 8000;
  const digits = parseInt(s.replace(/[^\d]/g, ''), 10);
  return Number.isFinite(digits) && digits >= 1000 ? digits : 8000;
}

export function loadConfig(clientId = 'be-mi') {
  const defaults = createDefaultNutritionConfig();
  const stored = idbStore.getNutritionConfig(clientId);
  if (stored && typeof stored === 'object') return { ...defaults, ...stored };
  return defaults;
}

export async function saveConfig(clientId = 'be-mi', config = {}) {
  const now = Date.now();
  const merged = {
    ...createDefaultNutritionConfig(),
    ...config,
    updatedAt: new Date(now).toISOString(),
    updatedAtMs: now
  };
  await idbStore.saveNutritionConfig(clientId, merged);
  return merged;
}

export function getDailyPlan(clientId = 'be-mi', overrideConfig = null) {
  const config = overrideConfig
    ? { ...createDefaultNutritionConfig(), ...overrideConfig }
    : loadConfig(clientId);
  const bodyMetrics = computeBodyMetrics(config);
  const targets = computeMacroTargets(config, bodyMetrics);
  const autoPortions = computeAutoPortions(config, targets);
  const distributed = distributeMeals(config, autoPortions);
  const goalOption = GOAL_OPTIONS.find((g) => g.value === config.goal) || GOAL_OPTIONS[1];
  const modeOption = MEAL_MODES.find((m) => m.id === config.mealModeId) || MEAL_MODES[0];

  return {
    source: 'nutrition_engine',
    label: `${goalOption.label} · ${modeOption.slots.length} meals`,
    config,
    bodyMetrics,
    targets,
    autoPortions,
    rawMeals: distributed,
    waterTargetL: targets.waterMaxL || targets.waterMinL || 2.5,
    waterMinL: targets.waterMinL,
    waterMaxL: targets.waterMaxL,
    stepsTargetLabel: config.stepsTarget || '8k–10k',
    stepsTarget: stepsOptionToNumber(config.stepsTarget),
    meals: distributed.map((m) => ({
      id: m.id,
      icon: m.icon,
      name: m.name,
      subtitle: m.kcal > 0 ? `~${m.kcal} kcal` : '',
      kcal: m.kcal,
      dairyUnit: m.dairyUnit,
      portions: {
        protein: m.handPortions.protein,
        carb: m.handPortions.carb,
        veggie: m.handPortions.veggie,
        fat: m.handPortions.fat,
        fruit: m.handPortions.fruit,
        dairy: m.handPortions.dairy
      },
      handItems: m.handItems,
      summaryLine: m.summaryLine
    }))
  };
}
