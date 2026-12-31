import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import * as nutritionEngine from '../features/nutrition/nutritionEngine.js';
import {
  sanitizeAndDedupeE1RMHistory,
  mergeSessionSmart,
  mergeClientProgramsSmart,
  mergeLwwByTimestamp,
  sessionToSupabaseRow
} from '../services/syncEngine.js';
import {
  encodeShareConfig,
  decodeShareConfig,
  isConfigured
} from '../services/supabaseClient.js';
import {
  isLibraryMobilityItem,
  isLibraryConditioningItem,
  isLibraryPlyoItem
} from '../data/libraryMeta.js';
import * as idbStore from '../storage/idbStore.js';
import { parseDecimalComma, parseStepsInput, computeDaySummary } from '../features/nutrition/ClientNutritionView.js';
import { renderMealCard } from '../features/nutrition/MealCheckinCard.js';
import { renderPlatingGuideHtml, SWAP_GROUPS } from '../features/nutrition/PlatingGuideModal.js';

const ROOT = process.cwd();

test('exerciseLibraryV3.json contains exact 238 exercises (133 Res, 56 Mob, 29 Con, 20 Plyo)', () => {
  const lib = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/exerciseLibraryV3.json'), 'utf8'));
  assert.equal(lib.length, 238);
  const mob = lib.filter(isLibraryMobilityItem).length;
  const con = lib.filter((i) => !isLibraryMobilityItem(i) && isLibraryConditioningItem(i)).length;
  const ply = lib.filter((i) => !isLibraryMobilityItem(i) && !isLibraryConditioningItem(i) && isLibraryPlyoItem(i)).length;
  const res = lib.length - mob - con - ply;
  assert.deepEqual({ res, mob, con, ply }, { res: 133, mob: 56, con: 29, ply: 20 });
});

test('nutritionEngine produces English labels and accurate BMR/IDW/Macro/Meal calculations', () => {
  const cfg = nutritionEngine.createDefaultNutritionConfig();
  const bmMifflin = nutritionEngine.computeBodyMetrics(cfg);
  assert.equal(bmMifflin.bmrFormula, 'Mifflin-St Jeor');
  assert.equal(bmMifflin.idwMethod, 'BMI 22');

  const bmKatch = nutritionEngine.computeBodyMetrics({ ...cfg, ffmKg: 58, targetFFMI: 21 });
  assert.equal(bmKatch.bmrFormula, 'Katch-McArdle');
  assert.equal(bmKatch.idwMethod, 'Target FFMI');

  const tgt = nutritionEngine.computeMacroTargets(cfg, bmMifflin);
  assert.equal(tgt.proteinBaseLabel, 'Body Weight');
  assert.ok(tgt.totalKcal > 1500);

  const ap = nutritionEngine.computeAutoPortions(cfg, tgt);
  assert.ok(ap.servings.carb > 0 && ap.servings.protein > 0);

  for (const [modeId, expectedCount] of [['3_std', 3], ['4_pm', 4], ['4_am', 4], ['2_if', 2]]) {
    const meals = nutritionEngine.distributeMeals({ ...cfg, mealModeId: modeId }, ap);
    assert.equal(meals.length, expectedCount);
    assert.ok(meals[0].handItems.every((s) => !/[ăâđêôơưĂÂĐÊÔƠƯáàảãạéèẻẽẹ]/i.test(s)), `Non-English text in ${modeId}`);
  }

  const meals3 = nutritionEngine.distributeMeals(cfg, ap);
  const cells = nutritionEngine.buildMealPlanSheetCells('Meal_Plan', 'Bé Mi', cfg, bmMifflin, tgt, ap, meals3);
  assert.ok(cells.length >= 48);
  assert.equal(cells[0].value, 'MITRACK — MEAL PLAN');
});

test('Nutrition UI components are 100% English and support decimal comma inputs', () => {
  assert.equal(parseDecimalComma('7,2'), 7.2);
  assert.equal(parseStepsInput('7.200'), 7200);
  assert.equal(parseStepsInput('7,200'), 7200);

  const guide = renderPlatingGuideHtml();
  assert.ok(guide.includes('Plating Rule'));
  assert.ok(guide.includes('Portion &amp; Swap Guide'));
  assert.equal(SWAP_GROUPS.length, 5);

  const cardHtml = renderMealCard(
    { id: 'lunch', name: 'Lunch', icon: '☀️', dairyUnit: 'scoop', portions: { protein: 1.5, carb: 1.5, veggie: 1.5, fat: 1, fruit: 1, dairy: 1 } },
    { done: true, swapMediumFat: true }
  );
  assert.ok(cardHtml.includes('Completed') && cardHtml.includes('Medium-Fat Protein') && cardHtml.includes('-0.5'));

  const plan = nutritionEngine.getDailyPlan('be-mi');
  assert.equal(computeDaySummary({ waterMl: 0, steps: 0, meals: {} }, plan).status, 'none');
  assert.equal(computeDaySummary({ waterMl: 500, steps: 0, meals: {} }, plan).status, 'amber');
  const allMealsDone = Object.fromEntries(plan.meals.map((m) => [m.id, { done: true }]));
  assert.equal(computeDaySummary({ waterMl: Math.ceil(plan.waterTargetL * 1000), steps: 8000, meals: allMealsDone }, plan).status, 'sage');
});

test('sanitizeAndDedupeE1RMHistory strips rogue 200kg Deadlift and collapses SHEET_* duplicates', () => {
  const sample = [
    { entryId: 'SHEET_DEADLIFT_20260824', lift: 'DEADLIFT', sortKey: 20260824, load: 70, reps: 3, e1rm: 81.4, source: 'sheet' },
    { entryId: 'SHEET_DEADLIFT_20260824_23', lift: 'DEADLIFT', sortKey: 20260824, load: 70, reps: 3, e1rm: 81.4, source: 'sheet' },
    { entryId: 'W_mxpfvjvf_1__EX_LIB_mxqynxpe_hka4', lift: 'DEADLIFT', sortKey: 20261217, load: 170, reps: 3, e1rm: 200, source: 'app' },
    { entryId: 'MACRO3_B2_W3_2__EX_M3_2_0_0_0', lift: 'DEADLIFT', sortKey: 20261214, load: 80, reps: 2, e1rm: 92, source: 'app' },
    { entryId: 'MACRO3_B2_W4_3__EX_M3_3_0_0_0', lift: 'DEADLIFT', sortKey: 20261221, load: 80, reps: 1, e1rm: 87.9, source: 'app' }
  ];
  const clean = sanitizeAndDedupeE1RMHistory(sample);
  assert.equal(clean.length, 3);
  assert.equal(Math.max(...clean.map((x) => x.e1rm)), 92);
});

test('mergeSessionSmart preserves completed sets even when coach edits prescriptions & respects soft-delete', () => {
  const local = {
    id: 'S_1',
    dayOrder: 1,
    dayShort: 'Mon',
    title: 'LOWER A',
    updatedAtMs: 1000,
    exercises: [
      { id: 'EX_1', name: 'DEADLIFT', sets: 2, reps: 5, load: 80, traineeNote: 'Felt great', logs: [{ set: 1, load: 80, reps: 5, rpe: 8, done: true, updatedAtMs: 1000 }, { set: 2, load: 80, reps: 5, rpe: 8, done: false }] }
    ]
  };
  const remoteCoachEdit = {
    id: 'S_1',
    dayOrder: 1,
    dayShort: 'Mon',
    title: 'LOWER A (UPDATED)',
    updatedAtMs: 2000,
    exercises: [
      { id: 'EX_1', name: 'DEADLIFT', sets: 3, reps: 5, load: 82.5, logs: [{ set: 1, load: 82.5, reps: 5, rpe: 8, done: false }, { set: 2, load: 82.5, reps: 5, rpe: 8, done: false }, { set: 3, load: 82.5, reps: 5, rpe: 8, done: false }] },
      { id: 'EX_2', name: 'HIP THRUST', sets: 3, reps: 10, load: 120, logs: [{ set: 1, load: 120, reps: 10, rpe: 8, done: false }] }
    ]
  };

  const merged = mergeSessionSmart(local, remoteCoachEdit);
  assert.equal(merged.title, 'LOWER A (UPDATED)');
  assert.equal(merged.exercises.length, 2);
  assert.equal(merged.exercises[0].logs[0].done, true, 'Must preserve Bé Mi completed set 1');
  assert.equal(merged.exercises[0].logs[0].load, 80);
  assert.equal(merged.exercises[0].traineeNote, 'Felt great');

  // Soft-delete wins over older offline device state
  const deletedRemote = { ...remoteCoachEdit, deletedAtMs: 5000, updatedAtMs: 5000 };
  const mergedDel = mergeSessionSmart(local, deletedRemote);
  assert.equal(mergedDel.deletedAtMs, 5000);

  // mergeClientProgramsSmart must keep active selectedWeekId/selectedDayIndex intact
  const localState = { selectedWeekId: 'W1', selectedDayIndex: 2, weeks: [{ id: 'W1', weekNumber: 1, sessions: [local] }] };
  const row = sessionToSupabaseRow('be-mi', { id: 'W1', weekNumber: 1, label: 'Week 1', blockName: 'Block 1' }, deletedRemote);
  const afterPull = mergeClientProgramsSmart(localState, [row]);
  assert.equal(afterPull.selectedWeekId, 'W1');
  assert.equal(afterPull.selectedDayIndex, 2);
  assert.equal(afterPull.weeks.length, 0, 'Soft-deleted sole session should not resurrect');

  // LWW helper
  assert.equal(mergeLwwByTimestamp({ v: 'old', updatedAtMs: 10 }, { v: 'new', updatedAtMs: 20 }).v, 'new');
});

test('supabaseClient share config encoding/decoding round-trips MITRACKCFG1 and raw JSON', () => {
  const cfg = { url: 'https://demo.supabase.co/', anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test', token: 'super-secret-token-123' };
  assert.equal(isConfigured(cfg), true);
  const encoded = encodeShareConfig(cfg);
  assert.ok(encoded.startsWith('MITRACKCFG1:'));
  const decoded = decodeShareConfig(encoded);
  assert.deepEqual(decoded, { url: 'https://demo.supabase.co', anonKey: cfg.anonKey, token: cfg.token });
  assert.deepEqual(decodeShareConfig(JSON.stringify(cfg)), decoded);
  assert.equal(decodeShareConfig('not-valid'), null);
});

test('idbStore gracefully migrates legacy localStorage keys without deleting them', async () => {
  const memLs = new Map([
    ['miden_workout_state_v5', JSON.stringify({ selectedWeekId: 'W_OLD', weeks: [] })],
    ['mitrack_nutrition_v1__be-mi', JSON.stringify({ '2026-12-25': { waterMl: 1500, steps: 6000, meals: {} } })],
    ['miden_custom_library_v1', JSON.stringify([{ code: 'CUS-1', name: 'MY EXERCISE', isCustom: true }])]
  ]);
  globalThis.localStorage = {
    get length() { return memLs.size; },
    key: (i) => Array.from(memLs.keys())[i] ?? null,
    getItem: (k) => memLs.get(k) ?? null,
    setItem: (k, v) => memLs.set(k, String(v)),
    removeItem: (k) => memLs.delete(k)
  };
  idbStore.resetMemoryCacheForTests();
  await idbStore.initStore();

  assert.equal(idbStore.getState('be-mi').selectedWeekId, 'W_OLD');
  assert.equal(idbStore.getNutritionLogs('be-mi')['2026-12-25'].waterMl, 1500);
  assert.equal(idbStore.getCustomExercises().length, 1);
  assert.ok(memLs.has('miden_workout_state_v5'), 'Legacy localStorage key must remain untouched');
  assert.equal(memLs.get('mitrack_v9_migrated_ls'), '1');
});

test('index.html has NO login overlay and every inline handler is wired in src/main.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  assert.ok(!html.includes('authLoginOverlay'), 'Login overlay must be completely removed');
  assert.ok(!html.includes('Sign Out'), 'Sign Out button must be removed');

  const matches = [...html.matchAll(/\bon(?:click|change|input|submit)="([^"]+)"/g)];
  const names = new Set();
  for (const m of matches) {
    for (const fnMatch of m[1].matchAll(/\b([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g)) {
      const fn = fnMatch[1];
      if (!['if', 'event', 'stopPropagation', 'preventDefault'].includes(fn)) names.add(fn);
    }
  }
  for (const name of names) {
    const regex = new RegExp(`\\b${name}\\b`);
    assert.ok(regex.test(mainJs), `Handler "${name}" referenced in index.html must be bound in src/main.js`);
  }
});

test('Code.gs v9 parses cleanly and handles EXPORT_REPORT + chunked App_State_DB', () => {
  const code = fs.readFileSync(path.join(ROOT, 'Code.gs'), 'utf8');
  assert.equal(code, fs.readFileSync(path.join(ROOT, 'google_apps_script_bridge.js'), 'utf8'), 'Mirror file must match Code.gs');
  assert.ok(code.includes('const BRIDGE_VERSION = 9;'));

  const sheets = new Map();
  const makeSheet = (name) => {
    const cells = new Map();
    const s = {
      name,
      getLastRow: () => {
        let maxR = 0;
        for (const k of cells.keys()) maxR = Math.max(maxR, Number(k.split(':')[0]));
        return maxR;
      },
      getLastColumn: () => {
        let maxC = 0;
        for (const k of cells.keys()) maxC = Math.max(maxC, Number(k.split(':')[1]));
        return maxC;
      },
      clearContents: () => cells.clear(),
      getRange: (a, b, rCount = 1, cCount = 1) => {
        let r1 = a; let c1 = b;
        if (typeof a === 'string') {
          const m = a.match(/^([A-Z]+)(\d+)$/i);
          c1 = m[1].toUpperCase().charCodeAt(0) - 64;
          r1 = parseInt(m[2], 10);
          rCount = 1; cCount = 1;
        }
        return {
          setValue: (v) => { cells.set(`${r1}:${c1}`, v); return s; },
          getValue: () => cells.get(`${r1}:${c1}`) ?? '',
          setValues: (vals) => {
            vals.forEach((row, ri) => row.forEach((v, ci) => cells.set(`${r1 + ri}:${c1 + ci}`, v)));
            return { setFontWeight: () => s, setNumberFormat: () => s };
          },
          getValues: () => Array.from({ length: rCount }, (_, ri) => Array.from({ length: cCount }, (__, ci) => cells.get(`${r1 + ri}:${c1 + ci}`) ?? '')),
          setNumberFormat: () => ({ setValues: (vals) => { vals.forEach((row, ri) => row.forEach((v, ci) => cells.set(`${r1 + ri}:${c1 + ci}`, v))); return s; } }),
          setFontWeight: () => s,
          clearContent: () => {
            for (let ri = 0; ri < rCount; ri++) for (let ci = 0; ci < cCount; ci++) cells.delete(`${r1 + ri}:${c1 + ci}`);
          }
        };
      }
    };
    return s;
  };
  const fakeSs = {
    getId: () => 'ss-1',
    getSheetByName: (n) => sheets.get(n) || null,
    insertSheet: (n) => { const s = makeSheet(n); sheets.set(n, s); return s; },
    getSheets: () => Array.from(sheets.values())
  };
  const sandbox = new Function('SpreadsheetApp', 'ContentService', `${code}\nreturn { doPost, readLegacyAppState, saveFullAppState };`)(
    { getActiveSpreadsheet: () => fakeSs },
    { MimeType: { JSON: 'application/json' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) }
  );

  const bigState = { padding: 'X'.repeat(55000), selectedWeekId: 'W2' };
  sandbox.saveFullAppState(fakeSs, bigState);
  const restored = sandbox.readLegacyAppState(fakeSs);
  assert.equal(restored.state.selectedWeekId, 'W2');
  assert.equal(restored.state.padding.length, 55000);

  const postRes = sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'EXPORT_REPORT',
        clientId: 'be-mi',
        clientName: 'Bé Mi',
        mealPlanCells: [{ rangeA1: "'Meal_Plan'!A1", value: 'MITRACK — MEAL PLAN' }],
        nutritionLogs: { '2026-12-26': { waterMl: 2500, steps: 8200, meals: { breakfast: { done: true } } } }
      })
    }
  });
  const parsed = JSON.parse(postRes.text);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.bridgeVersion, 9);
  assert.equal(sheets.get('Meal_Plan').getRange('A1').getValue(), 'MITRACK — MEAL PLAN');
  assert.equal(sheets.get('Nutrition_Logs').getRange(2, 1).getValue(), '2026-12-26');
});

test('Design tokens, CSS motion/a11y rules, iOS 16px selects, and dark mode parity are intact', () => {
  const tokensCss = fs.readFileSync(path.join(ROOT, 'src/styles/tokens.css'), 'utf8');
  assert.ok(tokensCss.includes('[data-theme="dark"]'), 'Dark theme block required');
  ['--bg-canvas', '--bg-surface', '--text-primary', '--accent', '--sage', '--amber', '--danger'].forEach((tok) => {
    assert.ok(tokensCss.includes(tok), `Missing token ${tok}`);
  });

  const appCss = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8');
  assert.ok(appCss.includes('prefers-reduced-motion: reduce'), 'Reduced motion gate required');
  assert.ok(appCss.includes(':focus-visible'), 'Keyboard focus-visible ring required');
  assert.ok(appCss.includes('overscroll-behavior: contain'), 'Modal overscroll containment required');
  assert.ok(appCss.includes('.btn-primary') && appCss.includes('.btn-secondary'), 'Shared button classes required');
  assert.ok(!/transition\s*:\s*all\b/.test(appCss), 'Never use transition: all');
  assert.ok(!appCss.includes('.auth-overlay'), 'Dead auth overlay styles must stay removed');

  const nutriCss = fs.readFileSync(path.join(ROOT, 'src/styles/nutrition.css'), 'utf8');
  assert.ok(!/\.nutri-select\s*\{[^}]*font-size\s*:\s*13px/.test(nutriCss), '.nutri-select must be >= 16px for iOS Safari');
});

test('index.html enforces WAI-ARIA dialogs, active nav state, and MiTrack brand purity', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!/AIDENCOACH|MOMENTUM/i.test(html), 'Brand must stay MiTrack');
  assert.ok(html.includes('aria-current="page"'), 'Active nav tab must set aria-current="page"');
  assert.ok(html.includes('role="tablist"') && html.includes('role="tab"'), 'Segmented modal tabs must expose tablist/tab roles');

  const modalBackdrops = [...html.matchAll(/<div[^>]*class="[^"]*modal-backdrop[^"]*"[^>]*>/g)].map((m) => m[0]);
  assert.ok(modalBackdrops.length >= 7, 'Expected all 7 static modals including editorialShareModal');
  modalBackdrops.forEach((tag) => {
    assert.ok(tag.includes('role="dialog"') && tag.includes('aria-modal="true"'), `Modal missing dialog ARIA: ${tag}`);
  });

  ['logo.svg', 'favicon.svg', 'icon-512.png', 'icon-192.png', 'apple-touch-icon.png'].forEach((file) => {
    assert.ok(fs.existsSync(path.join(ROOT, 'public', file)), `Missing logo asset public/${file}`);
  });
  assert.ok(html.includes('class="brand-logo-svg"'), 'Header must render inline vector .brand-logo-svg');
  assert.ok(html.includes('href="./favicon.svg"'), 'Head must link ./favicon.svg');

  const tokensCss = fs.readFileSync(path.join(ROOT, 'src/styles/tokens.css'), 'utf8');
  ['--logo-primary', '--logo-secondary', '--logo-dot'].forEach((tok) => {
    assert.ok(tokensCss.includes(tok), `Missing logo token ${tok}`);
  });
});

test('editorialCard renders 390px MiTrack workout and meal plan cards with zero forbidden brand names', async () => {
  const { renderWorkoutCardHtml, renderMealPlanCardHtml } = await import('../features/export/editorialCard.js');
  const wHtml = renderWorkoutCardHtml(
    {
      title: 'GLUTE - DEADLIFT',
      dayShort: 'Mon (07/12)',
      cardio: '10 min stretching',
      cardioDone: true,
      exercises: [
        { name: 'DEADLIFT', sets: 3, reps: 5, load: 80, unit: 'kg', plusSet: true, note: 'Brace core', logs: [{ set: 1, load: 80, reps: 5, rpe: 8, done: true }, { set: 2, load: 80, reps: 5, rpe: 8, done: true }, { set: 3, load: 80, reps: 5, rpe: 8, done: true }] }
      ]
    },
    { weekNumber: 2 },
    'Bé Mi'
  );
  assert.ok(wHtml.includes('MITRACK • TRACK IT FOR MI'));
  assert.ok(wHtml.includes('DEADLIFT') && wHtml.includes('✓ done') && wHtml.includes('80 kg'));
  assert.ok(!/AIDENCOACH|MOMENTUM/i.test(wHtml));

  const plan = nutritionEngine.getDailyPlan('be-mi');
  const mHtml = renderMealPlanCardHtml(plan, 'Bé Mi');
  assert.ok(mHtml.includes('MITRACK • NUTRITION PLAN') && mHtml.includes('Plating Rule:'));
  assert.ok(!/AIDENCOACH|MOMENTUM/i.test(mHtml));
});

test('LEGACY_LIB_ALIAS codes all exist in exerciseLibraryV3.json', async () => {
  const { LEGACY_LIB_ALIAS } = await import('../data/libraryMeta.js');
  const lib = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/exerciseLibraryV3.json'), 'utf8'));
  const codes = new Set(lib.map((item) => item.code));
  for (const [legacyName, code] of Object.entries(LEGACY_LIB_ALIAS)) {
    assert.ok(codes.has(code), `Alias "${legacyName}" -> "${code}" missing in V3 library`);
  }
});

test('volumeAnalytics computes direct sets, 3 hypertrophy curves, and 3 warning layers', async () => {
  const {
    HIGH_FATIGUE_SESSION_SETS,
    classifyResistanceProfile,
    analyzeWeekProgram
  } = await import('../features/planner/volumeAnalytics.js');
  const lib = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/exerciseLibraryV3.json'), 'utf8'));

  assert.equal(classifyResistanceProfile({ name: 'B-STANCE RDL', target: 'GLUTE & HAMS', libCode: 'EX-64b' }, lib.find((i) => i.code === 'EX-64b')), 'LENGTHENED');
  assert.equal(classifyResistanceProfile({ name: 'PLANK', target: 'ABS & CORE', libCode: '' }, null), 'EXCLUDED');
  assert.equal(classifyResistanceProfile({ name: 'HIP MOBILITY FLOW', target: 'MOBILITY', isMobility: true }, null), 'EXCLUDED');

  // High-fatigue (>22 sets) + Over MRV + >75% Shortened skew + 0 Lengthened
  const skewedWeek = {
    id: 'W_TEST',
    sessions: [
      {
        id: 'S_1',
        dayShort: 'Mon',
        title: 'GLUTE BLAST',
        exercises: [
          { id: 'E1', name: 'HIP THRUST', target: 'GLUTE', sets: 12, resistanceProfile: 'SHORTENED', logs: Array.from({ length: 12 }, (_, i) => ({ set: i + 1, done: i < 4 })) },
          { id: 'E2', name: 'GLUTE BRIDGE', target: 'GLUTE', sets: 22, resistanceProfile: 'SHORTENED', logs: Array.from({ length: 22 }, (_, i) => ({ set: i + 1, done: false })) },
          { id: 'E3', name: 'HIP MOBILITY', target: 'MOBILITY', isMobility: true, sets: 3, logs: Array.from({ length: 3 }, (_, i) => ({ set: i + 1, done: true })) }
        ]
      }
    ]
  };

  const planned = analyzeWeekProgram(skewedWeek, lib, { mode: 'planned' });
  assert.equal(planned.muscleSets.GLUTE_MAX, 34);
  assert.equal(planned.totalWorkingSets, 34);
  assert.equal(planned.totalMobilitySets, 3);
  assert.equal(planned.profiles.excludedSets, 3);
  assert.equal(planned.profiles.pct.SHORTENED, 100);
  assert.ok(planned.sessionStats[0].highFatigue && HIGH_FATIGUE_SESSION_SETS === 22);
  assert.ok(planned.alerts.some((a) => a.category === 'volume' && a.title.includes('Over MRV')));
  assert.ok(planned.alerts.some((a) => a.category === 'profile' && a.title.includes('No Lengthened')));
  assert.ok(planned.alerts.some((a) => a.category === 'fatigue'));

  const completed = analyzeWeekProgram(skewedWeek, lib, { mode: 'completed' });
  assert.equal(completed.muscleSets.GLUTE_MAX, 4);
  assert.equal(completed.totalMobilitySets, 3);
});

test('mealVisionApi demo preview & MealCheckinCard Scan Plate / aiScan badge work cleanly', async () => {
  const { roundHalfPortion, buildDemoPlateEstimate } = await import('../services/mealVisionApi.js');
  assert.equal(roundHalfPortion(1.24), 1);
  assert.equal(roundHalfPortion(1.26), 1.5);
  assert.equal(roundHalfPortion(-2), 0);

  const meal = { id: 'dinner', name: 'Dinner', portions: { protein: 1.5, carb: 1.5, veggie: 1.5, fat: 1, fruit: 0, dairy: 0 } };
  const demo = buildDemoPlateEstimate(meal, 'salmon stir-fried with oil');
  assert.equal(demo.isDemo, true);
  assert.equal(demo.mediumFatProteinDetected, true);
  assert.ok(demo.portions.fat >= 1.5);

  const html = renderMealCard(meal, { done: true, swapMediumFat: true, aiScan: demo });
  assert.ok(html.includes('Scan Plate'));
  assert.ok(html.includes('AI Scan'));
  assert.ok(html.includes('data-action="scan-meal"'));
});

test('estimate-meal-portions Edge Function enforces x-mitrack-token, zero-storage, and Gemini 2.5 Flash', () => {
  const fnCode = fs.readFileSync(path.join(ROOT, 'supabase/functions/estimate-meal-portions/index.ts'), 'utf8');
  assert.ok(fnCode.includes('mitrack_ping'), 'Must authenticate token via mitrack_ping RPC');
  assert.ok(fnCode.includes('GEMINI_API_KEY'), 'Must read GEMINI_API_KEY from env');
  assert.ok(fnCode.includes('gemini-2.5-flash'), 'Must use Gemini 2.5 Flash model');
  assert.ok(fnCode.includes("req.method === 'OPTIONS'"), 'Must handle CORS preflight');
  assert.ok(!/storage\.from\(/i.test(fnCode), 'Must stay zero-storage (never upload images)');
});

test('resolveWeekdayFromShort & sanitizeWeeksData handle cross-year 2026->2027 and isoDate priority', async () => {
  const { resolveWeekdayFromShort, sanitizeWeeksData, inferYearForMonthDay } = await import('../services/syncEngine.js');

  assert.equal(inferYearForMonthDay(12, 28, { weekLabel: 'Block 2 • Week 5 (28/12 - 01/01/2027)' }), 2026);
  assert.equal(inferYearForMonthDay(1, 1, { weekLabel: 'Block 2 • Week 5 (28/12 - 01/01/2027)' }), 2027);
  assert.equal(inferYearForMonthDay(1, 4, { weekLabel: 'Block 2 • Week 6 (04/01 - 08/01/2027)' }), 2027);

  const w5 = sanitizeWeeksData([
    {
      id: 'W5',
      blockName: 'Block 2',
      weekNumber: 5,
      label: 'Block 2 • Week 5 (28/12 - 01/01/2027) — Hypertrophy',
      sessions: [
        { id: 'S1', dayOrder: 1, dayShort: 'Thứ 2 (28/12)', title: 'LOWER A', exercises: [{ id: 'E1', name: 'DEADLIFT', sets: 3, reps: 5 }] },
        { id: 'S5', dayOrder: 5, dayShort: 'Thu (01/01)', title: 'LOWER C', exercises: [{ id: 'E2', name: 'HIP THRUST', sets: 3, reps: 10 }] }
      ]
    },
    {
      id: 'W6',
      blockName: 'Block 2',
      weekNumber: 6,
      label: 'Block 2 • Week 6 (04/01 - 08/01/2027) — Hypertrophy',
      sessions: [
        // Simulate corrupted Sun (04/01) from old hardcoded-2026 bug
        { id: 'S1', dayOrder: 7, dayShort: 'Sun (04/01)', title: 'LOWER A', exercises: [{ id: 'E1', name: 'DEADLIFT', sets: 3, reps: 5 }] },
        { id: 'S2', dayOrder: 1, dayShort: 'Mon (05/01)', title: 'UPPER A', exercises: [{ id: 'E2', name: 'BENCH PRESS', sets: 3, reps: 8 }] }
      ]
    }
  ]);

  assert.equal(w5[0].sessions[0].dayShort, 'Mon (28/12)');
  assert.equal(w5[0].sessions[0].dayOrder, 1);
  assert.equal(w5[0].sessions[0].isoDate, '2026-12-28');
  assert.equal(w5[0].sessions[1].dayShort, 'Fri (01/01)');
  assert.equal(w5[0].sessions[1].dayOrder, 5);
  assert.equal(w5[0].sessions[1].isoDate, '2027-01-01');

  assert.equal(w5[1].sessions[0].dayShort, 'Mon (04/01)');
  assert.equal(w5[1].sessions[0].dayOrder, 1);
  assert.equal(w5[1].sessions[0].isoDate, '2027-01-04');
  assert.equal(w5[1].sessions[1].dayShort, 'Tue (05/01)');
  assert.equal(w5[1].sessions[1].dayOrder, 2);

  // isoDate always wins over weekLabel
  const explicit = resolveWeekdayFromShort('Sun (04/01)', 7, {
    weekLabel: 'Block 1 • Week 1 (2026)',
    isoDate: '2027-01-04'
  });
  assert.equal(explicit.dayName, 'Mon');
  assert.equal(explicit.dayOrder, 1);
  assert.equal(explicit.isoDate, '2027-01-04');
});

test('mergeCompletedLogs preserves completed sets and custom Saturday bonus sessions', async () => {
  const { mergeCompletedLogs } = await import('../services/syncEngine.js');
  const sourceWeeks = [
    {
      id: 'MACRO3_B1_W2_1',
      weekNumber: 2,
      sessions: [
        {
          id: 'S_M3_1_0_0',
          dayOrder: 1,
          dayShort: 'Mon (07/12)',
          updatedAtMs: 1000,
          exercises: [
            { id: 'E1', name: 'DEADLIFT', sets: 2, reps: 5, load: 80, logs: [{ set: 1, load: 80, reps: 5, rpe: 8, done: true }, { set: 2, load: 80, reps: 5, rpe: 8, done: false }] }
          ]
        },
        {
          id: 'S_SAT_123',
          dayOrder: 6,
          dayShort: 'Sat (12/12)',
          title: 'BACK & POSTURE (SAT)',
          isCustomSaturday: true,
          exercises: [{ id: 'ES1', name: 'SEATED CABLE ROW', sets: 3, reps: 12, load: 24, logs: [{ set: 1, load: 24, reps: 12, rpe: 7.5, done: true }] }]
        }
      ]
    }
  ];
  const targetWeeks = [
    {
      id: 'MACRO3_B1_W2_1',
      weekNumber: 2,
      sessions: [
        {
          id: 'S_M3_1_0_0',
          dayOrder: 1,
          dayShort: 'Mon (07/12)',
          updatedAtMs: 2000,
          exercises: [
            { id: 'E1', name: 'DEADLIFT', sets: 3, reps: 5, load: 82.5, logs: [{ set: 1, load: 82.5, reps: 5, rpe: 8, done: false }, { set: 2, load: 82.5, reps: 5, rpe: 8, done: false }, { set: 3, load: 82.5, reps: 5, rpe: 8, done: false }] }
          ]
        }
      ]
    }
  ];
  const merged = mergeCompletedLogs(targetWeeks, sourceWeeks);
  assert.equal(merged[0].sessions.length, 2, 'Custom Saturday session must be preserved');
  assert.equal(merged[0].sessions[0].exercises[0].logs[0].done, true, 'Completed set must be preserved');
  assert.equal(merged[0].sessions[1].id, 'S_SAT_123');
});

test('Code.gs v9 scanMacro3Sheet handles 2027 cross-year dates and MACRO 1 2027 flexible format', () => {
  const code = fs.readFileSync(path.join(ROOT, 'Code.gs'), 'utf8');
  const makeFakeSheet = (name, rows) => ({
    getName: () => name,
    getDataRange: () => ({
      getDisplayValues: () => rows,
      getValues: () => rows
    })
  });
  const runScan = (sheets, tabName) => {
    const fakeSs = {
      getSpreadsheetTimeZone: () => 'Asia/Bangkok',
      getSheetByName: (n) => sheets.find((s) => s.getName() === n) || null,
      getSheets: () => sheets
    };
    const sandbox = new Function('SpreadsheetApp', 'ContentService', `${code}\nreturn { scanMacro3Sheet };`)(
      { getActiveSpreadsheet: () => fakeSs },
      { MimeType: { JSON: 'application/json' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) }
    );
    return sandbox.scanMacro3Sheet(fakeSs, tabName);
  };

  // Case 1: Cross-year Week 5 + 2027 Week 6
  const m3Rows = [
    ['WEEK 5/ BLOCK 2 (28/12 - 01/01/2027, 3 RIR)', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['LOWER A', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE', '', 'UPPER A', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE', '', 'LOWER B', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE', '', 'UPPER B', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE', '', 'LOWER C', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE'],
    ['28/12/2026', '', '', '', '', '', '29/12/2026', '', '', '', '', '', '30/12/2026', '', '', '', '', '', '31/12/2026', '', '', '', '', '', '01/01/2027', '', '', '', ''],
    ['DEADLIFT', '2X5', '80', 'GLUTE & HAMS', '', '', 'PULLUPS', '2X4', 'BW', 'LAT', '', '', 'HIP THRUST', '2X8', '135', 'GLUTE', '', '', 'BENCH PRESS', '2X6', '30', 'CHEST', '', '', 'SQUAT', '3X8', '60', 'QUADS', ''],
    ['WEEK 6/ BLOCK 2 (04/01 - 08/01/2027, 2-3 RIR)', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['LOWER A', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE', '', 'UPPER A', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE', '', 'LOWER B', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE', '', 'UPPER B', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE', '', 'LOWER C', 'SET/REP', 'LOAD', 'TARGET', 'COACH NOTE'],
    ['04/01/2027', '', '', '', '', '', '05/01/2027', '', '', '', '', '', '06/01/2027', '', '', '', '', '', '07/01/2027', '', '', '', '', '', '08/01/2027', '', '', '', ''],
    ['DEADLIFT', '2X5', '82.5', 'GLUTE & HAMS', '', '', 'PULLUPS', '2X4', 'BW', 'LAT', '', '', 'HIP THRUST', '2X8', '137.5', 'GLUTE', '', '', 'BENCH PRESS', '2X6', '32.5', 'CHEST', '', '', 'SQUAT', '3X8', '62.5', 'QUADS', '']
  ];
  const m3Res = runScan([makeFakeSheet('Macro 3 - 2026', m3Rows)], 'Macro 3 - 2026');
  assert.equal(m3Res.weeks.length, 2);
  assert.deepEqual(m3Res.weeks[0].sessions.map((s) => s.dayOrder), [1, 2, 3, 4, 5]);
  assert.equal(m3Res.weeks[0].sessions[4].isoDate, '2027-01-01');
  assert.equal(m3Res.weeks[1].sessions[0].dayOrder, 1);
  assert.equal(m3Res.weeks[1].sessions[0].isoDate, '2027-01-04');
  assert.equal(m3Res.weeks[1].sessions[0].dayShort, 'Thứ 2 (04/01)');

  // Case 2: MACRO 1 2027 (T2/T3/T5/T6, Target before Load, RPE/RIR col, WARM-UP/COOLDOWN/SUPERSET, range/suffix reps)
  const m1Rows = [
    ['WEEK 1 / PHASE 2 (UPPER-LOWER RECOMP) — 21–27/12', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['T2 21/12', '', 'LOWER STRENGTH & POSTERIOR', '', '', 'Coach: Aiden', '', 'T3 22/12', '', 'UPPER STRENGTH', '', '', 'Coach: Aiden', '', 'T5 24/12', '', 'LOWER HYPERTROPHY', '', '', 'Coach: Aiden', '', 'T6 25/12', '', 'UPPER HYPERTROPHY & ARMS', '', '', 'Coach: Aiden'],
    ['Exercise_Name', 'Sets x Reps', 'Target', 'Load', 'RPE/RIR', 'Note', '', 'Exercise_Name', 'Sets x Reps', 'Target', 'Load', 'RPE/RIR', 'Note', '', 'Exercise_Name', 'Sets x Reps', 'Target', 'Load', 'RPE/RIR', 'Note', '', 'Exercise_Name', 'Sets x Reps', 'Target', 'Load', 'RPE/RIR', 'Note'],
    ['WARM-UP', '', '', '', '', '', '', 'WARM-UP', '', '', '', '', '', '', 'WARM-UP', '', '', '', '', '', '', 'WARM-UP', '', '', '', '', ''],
    ['90/90 Hip Switches', '2 x 10/bên', 'Mobility', 'BW', 'RPE 4', 'Open hips', '', 'Band Pull-Apart', '2 x 12', 'Mobility', 'Light Band', 'RPE 4', '', '', 'WGS', '2 x 8/bên', 'Mobility', 'BW', 'RPE 4', '', '', 'Wall Slides', '2 x 12', 'Mobility', 'Light Band', 'RPE 4', ''],
    ['MAIN WORKOUT', '', '', '', '', '', '', 'MAIN WORKOUT', '', '', '', '', '', '', 'MAIN WORKOUT', '', '', '', '', '', '', 'MAIN WORKOUT', '', '', '', '', ''],
    ['Back Squat', '4 x 5+', 'Quads / Glutes', '120–125 kg', 'RPE 8', 'Brace', '', 'Barbell Bench Press', '4 x 5+', 'Chest', '—', 'RPE 8', '', '', 'Deadlift', '3 x 3+', 'Posterior', '170 kg', 'RPE 8', '', '', 'Incline DB Bench Press', '4 x 8–10', 'Upper Chest', '35–40 kg', 'RPE 8–9', 'Tempo'],
    ['SUPERSET A', '', '', '', '', '', '', 'SUPERSET A', '', '', '', '', '', '', '', '', '', '', '', '', '', 'SUPERSET A', '', '', '', '', ''],
    ['DB Split Squat', '3 x 10/bên', 'Quads', '—', 'RPE 8', '', '', 'SS: EZ Curl', '3 x 12', 'Arms', '—', 'RPE 8', '', '', 'Leg Ext', '3 x 12–15', 'Quads', '—', 'RPE 9', '', '', 'SS: Incline Curl', '3 x 12–15', 'Arms', '—', 'RPE 9', ''],
    ['COOLDOWN', '', '', '', '', '', '', 'COOLDOWN', '', '', '', '', '', '', 'COOLDOWN', '', '', '', '', '', '', 'COOLDOWN', '', '', '', '', ''],
    ['Hip Stretch', '2 x 45s/bên', 'Recovery', 'BW', 'RPE 3', 'Relax', '', 'Chest Stretch', '2 x 45s/bên', 'Recovery', 'BW', 'RPE 3', '', '', 'Pigeon Pose', '2 x 45s/bên', 'Recovery', 'BW', 'RPE 3', '', '', 'Tricep Stretch', '2 x 45s/bên', 'Recovery', 'BW', 'RPE 3', ''],
    ['InBody 21/11/2026: 78.7 kg', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['NGUYÊN TẮC AUTO-REGULATION (PLUS SET): ...', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']
  ];
  const m1Res = runScan([makeFakeSheet('MACRO 1 2027', m1Rows)], 'MACRO 1 2027');
  assert.equal(m1Res.weeks.length, 1);
  const sess = m1Res.weeks[0].sessions;
  assert.equal(sess.length, 4, 'Must keep exact 4 sessions without splitting on WARM-UP/SUPERSET/COOLDOWN');
  assert.deepEqual(sess.map((s) => s.dayOrder), [1, 2, 4, 5]);
  assert.deepEqual(sess.map((s) => s.dayShort), ['Thứ 2 (21/12)', 'Thứ 3 (22/12)', 'Thứ 5 (24/12)', 'Thứ 6 (25/12)']);
  assert.equal(sess[0].title, 'LOWER STRENGTH & POSTERIOR');
  assert.equal(sess[0].isoDate, '2026-12-21');
  assert.equal(sess[2].isoDate, '2026-12-24');

  const d1Ex = sess[0].exercises;
  assert.equal(d1Ex[0].isMobility, true, 'WARM-UP must be flagged isMobility');
  assert.equal(d1Ex[0].reps, 10);
  assert.ok(d1Ex[0].note.includes('10/bên'));
  assert.equal(d1Ex[1].isMobility, false, 'MAIN WORKOUT must not be mobility');
  assert.equal(d1Ex[1].load, 120);
  assert.equal(d1Ex[1].unit, 'kg');
  assert.equal(d1Ex[3].isMobility, true, 'COOLDOWN must be flagged isMobility');
  assert.equal(d1Ex[3].reps, 45);
  assert.ok(d1Ex[3].note.includes('45s/bên'));

  const d4Ex = sess[3].exercises;
  const incline = d4Ex.find((e) => e.name.includes('INCLINE DB'));
  assert.equal(incline.sets, 4);
  assert.equal(incline.reps, 8, 'Range 4 x 8–10 must use lower bound 8');
  assert.equal(incline.load, 35);
  assert.ok(incline.note.includes('8–10 reps'));
});

test('yearless cross-year banners and Supabase week_label refresh resolve exact weekdays', async () => {
  const {
    inferYearForMonthDay,
    resolveWeekdayFromShort,
    sanitizeWeeksData
  } = await import('../services/syncEngine.js');

  // 1. Yearless cross-year banner in JS helper
  const yearlessLabel = 'WEEK 1 / PHASE 4 (STRENGTH) — 28/12 - 03/01';
  assert.equal(inferYearForMonthDay(12, 29, { weekLabel: yearlessLabel }), 2026);
  assert.equal(inferYearForMonthDay(1, 2, { weekLabel: yearlessLabel }), 2027);
  const tue = resolveWeekdayFromShort('29/12', 1, { weekLabel: yearlessLabel });
  assert.equal(tue.dayName, 'Tue');
  assert.equal(tue.isoDate, '2026-12-29');
  const sat = resolveWeekdayFromShort('02/01', 2, { weekLabel: yearlessLabel });
  assert.equal(sat.dayName, 'Sat');
  assert.equal(sat.isoDate, '2027-01-02');

  // 2. mergeClientProgramsSmart refreshes stale local week.label (no year) from Supabase row.week_label
  const staleLocalState = {
    selectedWeekId: 'MACRO3_B2_W6_5',
    selectedDayIndex: 0,
    weeks: [
      {
        id: 'MACRO3_B2_W6_5',
        blockName: 'Block 2',
        weekNumber: 6,
        label: 'Block 2 • Week 6 (04/01 - 08/01)',
        sessions: [
          {
            id: 'S_M3_5_0_0',
            dayOrder: 7,
            dayShort: 'Sun (04/01)',
            updatedAtMs: 5000,
            exercises: [{ id: 'EX1', name: 'RDL', sets: 3, reps: 8, load: 67.5, logs: [{ set: 1, load: 67.5, reps: 8, rpe: 8, done: false }] }]
          }
        ]
      }
    ]
  };
  const remoteRow = {
    id: 'be-mi::MACRO3_B2_W6_5::S_M3_5_0_0',
    client_id: 'be-mi',
    week_id: 'MACRO3_B2_W6_5',
    week_number: 6,
    week_label: 'Block 2 • Week 6 (04/01 - 08/01/2027) — Hypertrophy',
    block_name: 'Block 2',
    day_order: 1,
    day_short: 'Mon (04/01)',
    date_label: 'Mon, 04/01 • Block 2 • Week 6',
    title: 'LOWER A',
    focus: '',
    cardio: '',
    cardio_done: false,
    exercises_json: [{ id: 'EX1', name: 'RDL', sets: 3, reps: 8, load: 67.5, logs: [{ set: 1, load: 67.5, reps: 8, rpe: 8, done: false }] }],
    deleted_at: null,
    updated_at: new Date(1000).toISOString()
  };
  const merged = mergeClientProgramsSmart(staleLocalState, [remoteRow]);
  assert.equal(merged.weeks[0].label, 'Block 2 • Week 6 (04/01 - 08/01/2027) — Hypertrophy');
  const sanitized = sanitizeWeeksData(merged.weeks);
  assert.equal(sanitized[0].sessions[0].dayShort, 'Mon (04/01)');
  assert.equal(sanitized[0].sessions[0].dayOrder, 1);
  assert.equal(sanitized[0].sessions[0].isoDate, '2027-01-04');

  // 3. Code.gs scanMacro3Sheet handles yearless cross-year banner (28/12 - 03/01)
  const code = fs.readFileSync(path.join(ROOT, 'Code.gs'), 'utf8');
  const rows = [
    [yearlessLabel, '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
    ['29/12', '', '', '', '', '30/12', '', '', '', '', '02/01', '', '', '', ''],
    ['LOWER A', 'SET/REP', 'LOAD', 'TARGET', '', 'UPPER A', 'SET/REP', 'LOAD', 'TARGET', '', 'FULLBODY', 'SET/REP', 'LOAD', 'TARGET', ''],
    ['BACK SQUAT', '3X5', '60', 'QUADS', '', 'BENCH PRESS', '3X5', '40', 'CHEST', '', 'RDL', '3X8', '50', 'GLUTE', '']
  ];
  const fakeSheet = {
    getName: () => 'Program 2026',
    getDataRange: () => ({ getDisplayValues: () => rows, getValues: () => rows })
  };
  const fakeSs = {
    getSpreadsheetTimeZone: () => 'Asia/Bangkok',
    getSheetByName: (n) => (n === 'Program 2026' ? fakeSheet : null),
    getSheets: () => [fakeSheet]
  };
  const sandbox = new Function('SpreadsheetApp', 'ContentService', `${code}\nreturn { scanMacro3Sheet };`)(
    { getActiveSpreadsheet: () => fakeSs },
    { MimeType: { JSON: 'application/json' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) }
  );
  const res = sandbox.scanMacro3Sheet(fakeSs, 'Program 2026');
  assert.equal(res.weeks.length, 1);
  const sess = res.weeks[0].sessions;
  assert.equal(sess.length, 3);
  assert.deepEqual(sess.map((s) => s.dayShort), ['Thứ 3 (29/12)', 'Thứ 4 (30/12)', 'Thứ 7 (02/01)']);
  assert.deepEqual(sess.map((s) => s.isoDate), ['2026-12-29', '2026-12-30', '2027-01-02']);
});

test('programAdaptation tracks best completed set, propagates logs & structure to Week N+1, and formats Last wk', async () => {
  const {
    computeBestCompletedSet,
    syncExercisePrescriptionFromLogs,
    findPrevWeekBestForExercise,
    propagateExerciseLogToNextWeek,
    propagateSessionStructureToNextWeek
  } = await import('../services/programAdaptation.js');

  // Best set picks heaviest load first, tie-break highest reps, BW picks highest reps
  const ex = {
    id: 'EX_1',
    name: 'RDL',
    target: 'GLUTE & HAMS',
    unit: 'kg',
    sets: 3,
    reps: 10,
    load: 65,
    plusSet: true,
    logs: [
      { set: 1, load: 70, reps: 10, rpe: 8, done: true },
      { set: 2, load: 75, reps: 8, rpe: 8, done: true },
      { set: 3, load: 75, reps: 6, rpe: 9, done: false }
    ]
  };
  const best = computeBestCompletedSet(ex);
  assert.deepEqual({ load: best.load, reps: best.reps, rpe: best.rpe }, { load: 75, reps: 8, rpe: 8 });

  syncExercisePrescriptionFromLogs(ex);
  assert.equal(ex.load, 75, 'Must adopt exact best load (no +2.5kg)');
  assert.equal(ex.reps, 8);
  assert.equal(ex.initialLoad, 65);
  assert.equal(ex.initialReps, 10);

  // Unchecking all sets restores baseline
  ex.logs.forEach((l) => { l.done = false; });
  syncExercisePrescriptionFromLogs(ex);
  assert.equal(ex.load, 65);
  assert.equal(ex.reps, 10);

  // Re-check for next-week propagation tests
  ex.logs[0].done = true;
  ex.logs[1].done = true;
  syncExercisePrescriptionFromLogs(ex);

  const bwEx = {
    id: 'EX_BW', name: 'PULLUPS', unit: 'BW', sets: 2, reps: 8, load: 0,
    logs: [{ set: 1, load: 0, reps: 9, rpe: 8, done: true }, { set: 2, load: 0, reps: 11, rpe: 8.5, done: true }]
  };
  assert.equal(computeBestCompletedSet(bwEx).reps, 11);

  const weeks = [
    {
      id: 'W1',
      weekNumber: 1,
      sessions: [
        { id: 'S1_W1', workoutKey: 'LOWER_A', dayOrder: 2, dayShort: 'Tue (29/12)', title: 'LOWER A', exercises: [ex] },
        { id: 'S_SAT_1', isCustomSaturday: true, dayOrder: 6, dayShort: 'Sat (02/01)', title: 'BONUS', exercises: [structuredClone(ex)] }
      ]
    },
    {
      id: 'W2',
      weekNumber: 2,
      sessions: [
        {
          id: 'S1_W2',
          workoutKey: 'LOWER_A',
          dayOrder: 1,
          dayShort: 'Mon (04/01)',
          title: 'LOWER A',
          exercises: [
            {
              id: 'EX_1_W2', name: 'RDL', target: 'GLUTE & HAMS', unit: 'kg', sets: 2, reps: 8, load: 65, plusSet: false,
              logs: [
                { set: 1, load: 62.5, reps: 8, rpe: 8, done: true },
                { set: 2, load: 65, reps: 8, rpe: 8, done: false }
              ]
            }
          ]
        }
      ]
    }
  ];

  // Propagate best log across reordered dayOrder using workoutKey/title
  const prop = propagateExerciseLogToNextWeek(weeks, weeks[0], weeks[0].sessions[0], ex);
  assert.equal(prop.changed, true);
  assert.equal(prop.targetSession.id, 'S1_W2');
  const nextEx = prop.targetSession.exercises[0];
  assert.equal(nextEx.sets, 3);
  assert.equal(nextEx.load, 75);
  assert.equal(nextEx.reps, 8);
  assert.equal(nextEx.logs[0].done, true, 'Must preserve already completed set in Week N+1');
  assert.equal(nextEx.logs[0].load, 62.5);
  assert.equal(nextEx.logs[1].load, 75);
  assert.equal(nextEx.logs[2].load, 75);

  // Bonus Saturday never propagates to Week N+1
  const satProp = propagateExerciseLogToNextWeek(weeks, weeks[0], weeks[0].sessions[1], weeks[0].sessions[1].exercises[0]);
  assert.equal(satProp.changed, false);

  // Last wk badge reads prev week best completed set
  const lastWk = findPrevWeekBestForExercise(weeks, 'W2', weeks[1].sessions[0], nextEx);
  assert.ok(lastWk);
  assert.equal(lastWk.text, '75kg × 8 · RPE 8');

  // Structure sync adds new exercise to Week N+1
  weeks[0].sessions[0].exercises.push({
    id: 'EX_NEW', name: 'HIP ABDUCTION', target: 'UPPER GLUTE', unit: 'kg', sets: 3, reps: 12, load: 36, plusSet: false,
    logs: [{ set: 1, load: 36, reps: 12, rpe: 8, done: false }, { set: 2, load: 36, reps: 12, rpe: 8, done: false }, { set: 3, load: 36, reps: 12, rpe: 8, done: false }]
  });
  const sProp = propagateSessionStructureToNextWeek(weeks, weeks[0], weeks[0].sessions[0]);
  assert.equal(sProp.changed, true);
  assert.equal(sProp.targetSession.exercises.length, 2);
  assert.equal(sProp.targetSession.exercises[1].name, 'HIP ABDUCTION');
});

test('programAdaptation reorders fixed-date sessions with completed lock, moves weekdays cross-year, and clones Best Logged', async () => {
  const {
    reorderWeekSessionsFixedDates,
    moveSessionToWeekday,
    applySessionOrderToNextWeek,
    buildClonedWeekFromBestLogged
  } = await import('../services/programAdaptation.js');

  const mkDoneEx = (id, name, load, reps) => ({
    id, name, target: 'GLUTE', unit: 'kg', sets: 2, reps, load, plusSet: false,
    logs: [{ set: 1, load, reps, rpe: 8, done: true }, { set: 2, load, reps, rpe: 8, done: true }]
  });
  const mkOpenEx = (id, name, load, reps) => ({
    id, name, target: 'LAT', unit: 'kg', sets: 2, reps, load, plusSet: false,
    logs: [{ set: 1, load, reps, rpe: 8, done: false }, { set: 2, load, reps, rpe: 8, done: false }]
  });

  const week = {
    id: 'W5', blockName: 'Block 2', weekNumber: 5, label: 'Block 2 • Week 5 (28/12 - 01/01/2027) — Hypertrophy',
    sessions: [
      { id: 'S_MON', workoutKey: 'LOWER_A', dayOrder: 1, dayShort: 'Mon (28/12)', isoDate: '2026-12-28', dateLabel: 'Mon, 28/12 • Block 2 • Week 5', title: 'LOWER A', exercises: [mkDoneEx('E1', 'RDL', 70, 8)] },
      { id: 'S_TUE', workoutKey: 'UPPER_A', dayOrder: 2, dayShort: 'Tue (29/12)', isoDate: '2026-12-29', dateLabel: 'Tue, 29/12 • Block 2 • Week 5', title: 'UPPER A', exercises: [mkOpenEx('E2', 'PULLUPS', 50, 8)] },
      { id: 'S_WED', workoutKey: 'LOWER_B', dayOrder: 3, dayShort: 'Wed (30/12)', isoDate: '2026-12-30', dateLabel: 'Wed, 30/12 • Block 2 • Week 5', title: 'LOWER B', exercises: [mkOpenEx('E3', 'HIP THRUST', 120, 10)] }
    ]
  };

  // Locked completed Mon cannot be dragged
  assert.equal(reorderWeekSessionsFixedDates(week, 0, 1).ok, false);
  assert.equal(reorderWeekSessionsFixedDates(week, 0, 1).reason, 'locked_source');

  // Reorder unlocked Tue <-> Wed keeps dates fixed while swapping workout content
  const rOk = reorderWeekSessionsFixedDates(week, 1, 2);
  assert.equal(rOk.ok, true);
  assert.equal(week.sessions[1].dayShort, 'Tue (29/12)');
  assert.equal(week.sessions[1].title, 'LOWER B');
  assert.equal(week.sessions[2].dayShort, 'Wed (30/12)');
  assert.equal(week.sessions[2].title, 'UPPER A');

  // Move Wed (30/12) -> empty Sat auto-computes cross-year Sat (02/01) / 2027-01-02
  const mOk = moveSessionToWeekday(week, 2, 6);
  assert.equal(mOk.ok, true);
  assert.equal(mOk.mode, 'moved');
  const satS = week.sessions.find((s) => s.title === 'UPPER A');
  assert.equal(satS.dayOrder, 6);
  assert.equal(satS.dayShort, 'Sat (02/01)');
  assert.equal(satS.isoDate, '2027-01-02');

  // Apply order to next week
  const nextWeek = {
    id: 'W6', blockName: 'Block 2', weekNumber: 6, label: 'Block 2 • Week 6 (04/01 - 08/01/2027)',
    sessions: [
      { id: 'N_MON', workoutKey: 'LOWER_A', dayOrder: 1, dayShort: 'Mon (04/01)', isoDate: '2027-01-04', title: 'LOWER A', exercises: [mkOpenEx('NE1', 'RDL', 65, 8)] },
      { id: 'N_TUE', workoutKey: 'UPPER_A', dayOrder: 2, dayShort: 'Tue (05/01)', isoDate: '2027-01-05', title: 'UPPER A', exercises: [mkOpenEx('NE2', 'PULLUPS', 50, 8)] },
      { id: 'N_WED', workoutKey: 'LOWER_B', dayOrder: 3, dayShort: 'Wed (06/01)', isoDate: '2027-01-06', title: 'LOWER B', exercises: [mkOpenEx('NE3', 'HIP THRUST', 120, 10)] }
    ]
  };
  const ordRes = applySessionOrderToNextWeek([week, nextWeek], week);
  assert.equal(ordRes.ok, true);
  assert.deepEqual(nextWeek.sessions.map((s) => s.title), ['LOWER A', 'LOWER B', 'UPPER A']);
  assert.deepEqual(nextWeek.sessions.map((s) => s.dayShort), ['Mon (04/01)', 'Tue (05/01)', 'Wed (06/01)']);

  // Clone Week (Best Logged) preserves exact 70kg (no +2.5kg) and shifts isoDate +7 days
  const clonedBest = buildClonedWeekFromBestLogged(week, 2, 'best');
  assert.equal(clonedBest.weekNumber, 6);
  assert.equal(clonedBest.sessions[0].isoDate, '2027-01-04');
  assert.equal(clonedBest.sessions[0].exercises[0].load, 70);
  assert.equal(clonedBest.sessions[0].exercises[0].logs.every((l) => !l.done), true);

  // Clone Week (+2.5kg overload) adds +2.5kg in Coach Studio overload mode
  const clonedOver = buildClonedWeekFromBestLogged(week, 2, 'overload');
  assert.equal(clonedOver.sessions[0].exercises[0].load, 72.5);
});

test('index.html completely removes Google Sheets UI while keeping pure Supabase Cloud & v9.4 controls', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('sheetWebAppUrl'), 'Apps Script URL input must be removed');
  assert.ok(!html.includes('exportReportToSheetBtn'), 'Export to Sheet button must be removed');
  assert.ok(!html.includes('clientSheetMode'), 'Client Sheet mode selector must be removed');
  assert.ok(!html.includes('smartScanPreviewBox'), 'Smart Scan preview box must be removed');
  assert.ok(html.includes('MiTrack v9.4'), 'Version badge must show MiTrack v9.4');
  assert.ok(html.includes('loggerPrevWeekMeta'), 'Set Logger must include Last wk meta element');
  assert.ok(html.includes('workoutMoveDayBar'), 'Workout view must include Move Day bar');
  assert.ok(html.includes('+ Clone Week (Best Logged)'), 'Planner clone button must use Best Logged label');
});

test('videoEmbed parses YouTube/Shorts/Vimeo/Drive/MP4/IG/TikTok and rejects unsafe URLs', async () => {
  const { parseExerciseVideoUrl, buildYoutubeDemoSearchUrl, hasUsableVideoUrl } = await import('../services/videoEmbed.js');

  const yt = parseExerciseVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s');
  assert.equal(yt.ok, true);
  assert.equal(yt.provider, 'youtube');
  assert.equal(yt.canEmbed, true);
  assert.equal(yt.isVertical, false);
  assert.equal(yt.startSec, 90);
  assert.ok(yt.embedUrl.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ') && yt.embedUrl.includes('start=90'));

  const shortLink = parseExerciseVideoUrl('https://youtu.be/dQw4w9WgXcQ?t=45');
  assert.equal(shortLink.ok, true);
  assert.equal(shortLink.startSec, 45);

  const shorts = parseExerciseVideoUrl('https://youtube.com/shorts/abc123XYZ_-');
  assert.equal(shorts.ok, true);
  assert.equal(shorts.isVertical, true);
  assert.equal(shorts.canEmbed, true);

  const vimeo = parseExerciseVideoUrl('https://vimeo.com/123456789');
  assert.equal(vimeo.ok, true);
  assert.equal(vimeo.provider, 'vimeo');
  assert.ok(vimeo.embedUrl.includes('player.vimeo.com/video/123456789'));

  const drive = parseExerciseVideoUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing');
  assert.equal(drive.ok, true);
  assert.equal(drive.provider, 'drive');
  assert.ok(drive.embedUrl.endsWith('/preview'));

  const mp4 = parseExerciseVideoUrl('https://cdn.example.com/demos/hip-thrust.mp4');
  assert.equal(mp4.ok, true);
  assert.equal(mp4.isDirectVideo, true);

  const ig = parseExerciseVideoUrl('https://www.instagram.com/reel/Cx123/');
  assert.equal(ig.ok, true);
  assert.equal(ig.provider, 'instagram');
  assert.equal(ig.canEmbed, false);

  const tt = parseExerciseVideoUrl('https://www.tiktok.com/@coach/video/712345');
  assert.equal(tt.ok, true);
  assert.equal(tt.provider, 'tiktok');
  assert.equal(tt.canEmbed, false);

  assert.equal(parseExerciseVideoUrl('javascript:alert(1)').ok, false);
  assert.equal(parseExerciseVideoUrl('not-a-url').ok, false);
  assert.ok(buildYoutubeDemoSearchUrl('Hip Thrust').includes('youtube.com/results?search_query='));
  assert.equal(hasUsableVideoUrl({ videoUrl: 'https://youtu.be/dQw4w9WgXcQ' }), true);
  assert.equal(hasUsableVideoUrl({ videoUrl: 'javascript:void(0)' }), false);
});

test('libraryMeta V3.5 pre-indexes search, infers equipment/curves, and merges overrides non-destructively', async () => {
  const {
    inferEquipmentBucket,
    inferResistanceCurveBucket,
    mergeLibraryLists,
    getIndexedLibraryItems
  } = await import('../data/libraryMeta.js');
  const baseLib = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/exerciseLibraryV3.json'), 'utf8'));
  const hipThrust = baseLib.find((i) => i.code === 'EX-15');
  assert.ok(hipThrust, 'EX-15 Hip Thrust must exist');

  const override = {
    code: 'EX-15',
    isOverride: true,
    videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
    customCue: 'Posterior pelvic tilt at lockout',
    updatedAtMs: Date.now()
  };
  const merged = mergeLibraryLists([override], [], baseLib);
  const enriched = merged.find((i) => i.code === 'EX-15');
  assert.equal(enriched.isBuiltInOverride, true);
  assert.equal(enriched.isCustom, false);
  assert.equal(enriched.videoUrl, 'https://youtu.be/dQw4w9WgXcQ');
  assert.equal(enriched.customCue, 'Posterior pelvic tilt at lockout');
  assert.equal(enriched.bio, hipThrust.bio, 'Built-in biomechanics must be preserved');
  assert.equal(enriched.cue, hipThrust.cue, 'Built-in cues must be preserved');

  const indexed = getIndexedLibraryItems([override], [], baseLib);
  const idxHip = indexed.find((i) => i.code === 'EX-15');
  assert.equal(idxHip._hasVideo, true);
  assert.ok(idxHip._searchHay.includes('posterior pelvic tilt'));
  assert.equal(inferEquipmentBucket({ name: 'Dumbbell Romanian Deadlift' }), 'DUMBBELL');
  assert.equal(inferEquipmentBucket({ name: 'Cable Glute Kickback' }), 'CABLE');
  assert.equal(inferEquipmentBucket({ name: 'Bodyweight Push-Up' }), 'BODYWEIGHT');
  assert.equal(inferResistanceCurveBucket({ name: 'Barbell RDL', profile: 'Long-length (Bottom-heavy)' }), 'LENGTHENED');
  assert.equal(inferResistanceCurveBucket({ name: 'Hip Thrust', profile: 'Short-length (Top-heavy)' }), 'SHORTENED');
});

test('portionMockup renders proportional SVG plates, snack layout, 4 hand SVGs, and scaled combos', async () => {
  const { renderVisualPlateSvg, renderHandSizeGridHtml, buildMealMockupIdea } = await import('../features/nutrition/portionMockup.js');
  const { renderMealPlanCardHtml } = await import('../features/export/editorialCard.js');

  const plateHtml = renderVisualPlateSvg({ protein: 1.5, carb: 2, veggie: 1.5, fat: 1, fruit: 0.5, dairy: 0 }, { swapMediumFat: true });
  assert.ok(plateHtml.includes('<svg') && plateHtml.includes('1.5P') && plateHtml.includes('2C') && plateHtml.includes('1.5V'));
  assert.ok(plateHtml.includes('0.5F') && plateHtml.includes('ADJUSTED -0.5 FAT'));

  const snackHtml = renderVisualPlateSvg({ protein: 0, carb: 1, veggie: 0, fat: 0, fruit: 1, dairy: 1 }, { isSnack: true, dairyUnit: 'scoop' });
  assert.ok(snackHtml.includes('Snack Bowl') && snackHtml.includes('1D'));

  const handsHtml = renderHandSizeGridHtml();
  assert.ok(handsHtml.includes('1 Palm') && handsHtml.includes('1 Cupped Hand') && handsHtml.includes('1 Fist') && handsHtml.includes('1 Thumb'));

  const lunch = { id: 'lunch', name: 'Lunch', dairyUnit: 'scoop', portions: { protein: 1.5, carb: 1.5, veggie: 1.5, fat: 1, fruit: 0, dairy: 0 } };
  const idea0 = buildMealMockupIdea(lunch, { ideaIndex: 0, swapMediumFat: false });
  const ideaSwap = buildMealMockupIdea(lunch, { ideaIndex: 0, swapMediumFat: true });
  assert.equal(idea0.total, 4);
  assert.ok(idea0.items.some((it) => it.text.includes('chicken breast')));
  assert.ok(ideaSwap.title.includes('Med-Fat') && ideaSwap.items.some((it) => it.text.includes('reduced -0.5')));

  const plan = nutritionEngine.getDailyPlan('be-mi');
  const shareHtml = renderMealPlanCardHtml(plan, 'Bé Mi');
  assert.ok(shareHtml.includes('ed-plate-strip') && shareHtml.includes('Sample:'));
  assert.ok(!/AIDENCOACH|MOMENTUM/i.test(shareHtml));
});

test('idbStore library_prefs and index.html #videoDemoModal WAI-ARIA + CSS token parity pass', async () => {
  const idb = await import('../storage/idbStore.js');
  idb.resetMemoryCacheForTests();
  assert.deepEqual(idb.getLibraryPrefs(), { favorites: [], recents: [] });
  await idb.saveLibraryPrefs({ favorites: ['EX-15', 'EX-15', 'EX-11'], recents: ['EX-15', 'EX-01'] });
  assert.deepEqual(idb.getLibraryPrefs(), { favorites: ['EX-15', 'EX-11'], recents: ['EX-15', 'EX-01'] });

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
  assert.ok(html.includes('id="videoDemoModal"'), '#videoDemoModal must exist');
  assert.ok(html.includes('libTypeFAVORITES') && html.includes('libCurveFilter') && html.includes('libEquipFilter'));

  const newHandlers = ['openVideoDemoModal', 'closeVideoDemoModal', 'toggleVideoEditor', 'handleVideoUrlDraftInput', 'saveExerciseVideoLink', 'removeExerciseVideoLink', 'openLoggerVideoDemo', 'toggleLibFavorite', 'loadMoreLibraryItems', 'openEditCustomExercise', 'studioOpenVideoDemo', 'studioLibCurveFilter'];
  newHandlers.forEach((h) => assert.ok(mainJs.includes(h), `Handler ${h} must be exposed in src/main.js`));

  const appCss = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8');
  const nutriCss = fs.readFileSync(path.join(ROOT, 'src/styles/nutrition.css'), 'utf8');
  const tokensCss = fs.readFileSync(path.join(ROOT, 'src/styles/tokens.css'), 'utf8');
  assert.ok(!/transition\s*:\s*all\b/.test(appCss + nutriCss), 'Never use transition: all');
  ['--plate-ceramic', '--plate-rim', '--plate-protein', '--plate-carb', '--plate-veg', '--plate-fat'].forEach((tok) => {
    assert.ok(tokensCss.includes(tok), `Missing token ${tok}`);
  });
});

test('mergeClientProgramsSmart drops untouched default weeks & mergeSessionSmart shrinks uncompleted sets', () => {
  const untouchedDefault = {
    selectedWeekId: 'MACRO3_B1_W2_1',
    selectedDayIndex: 0,
    weeks: [
      {
        id: 'MACRO3_B1_W2_1',
        weekNumber: 2,
        label: 'Default Week 2',
        blockName: 'Block 1',
        sessions: [
          {
            id: 'S_M3_1_0_0',
            dayOrder: 1,
            dayShort: 'Mon (07/12)',
            title: 'OLD DEFAULT',
            cardioDone: false,
            exercises: [
              { id: 'EX_OLD', name: 'DEADLIFT', sets: 4, reps: 5, load: 80, logs: [
                { set: 1, load: 80, reps: 5, rpe: 8, done: false },
                { set: 2, load: 80, reps: 5, rpe: 8, done: false },
                { set: 3, load: 80, reps: 5, rpe: 8, done: false },
                { set: 4, load: 80, reps: 5, rpe: 8, done: false }
              ] }
            ]
          }
        ]
      }
    ]
  };

  const remoteRow = sessionToSupabaseRow(
    'be-mi',
    { id: 'W_LIVE_2', weekNumber: 2, label: 'Block 1 • Week 2 (07/12 - 11/12/2026)', blockName: 'Block 1' },
    {
      id: 'S_LIVE_1',
      dayOrder: 1,
      dayShort: 'Mon (07/12)',
      title: 'COACH UPDATED LOWER',
      updatedAtMs: 5000,
      exercises: [
        { id: 'EX_NEW', name: 'SUMO DEADLIFT', sets: 3, reps: 6, load: 85, logs: [
          { set: 1, load: 85, reps: 6, rpe: 8, done: false },
          { set: 2, load: 85, reps: 6, rpe: 8, done: false },
          { set: 3, load: 85, reps: 6, rpe: 8, done: false }
        ] }
      ]
    }
  );

  const merged = mergeClientProgramsSmart(untouchedDefault, [remoteRow]);
  assert.equal(merged.weeks.length, 1, 'Untouched default week must NOT linger as duplicate');
  assert.equal(merged.weeks[0].id, 'W_LIVE_2');
  assert.equal(merged.weeks[0].sessions[0].exercises[0].name, 'SUMO DEADLIFT');

  // Coach shrinks sets from 4 -> 3: uncompleted Set 4 must be removed, but completed Set 4 must be kept
  const local4Undone = {
    id: 'S1',
    updatedAtMs: 1000,
    exercises: [{
      id: 'EX1', name: 'HIP THRUST', sets: 4, reps: 8, load: 120,
      logs: [
        { set: 1, load: 120, reps: 8, rpe: 8, done: true },
        { set: 2, load: 120, reps: 8, rpe: 8, done: false },
        { set: 3, load: 120, reps: 8, rpe: 8, done: false },
        { set: 4, load: 120, reps: 8, rpe: 8, done: false }
      ]
    }]
  };
  const remote3Sets = {
    id: 'S1',
    updatedAtMs: 2000,
    exercises: [{
      id: 'EX1', name: 'HIP THRUST', sets: 3, reps: 10, load: 125,
      logs: [
        { set: 1, load: 125, reps: 10, rpe: 8, done: false },
        { set: 2, load: 125, reps: 10, rpe: 8, done: false },
        { set: 3, load: 125, reps: 10, rpe: 8, done: false }
      ]
    }]
  };
  const shrunk = mergeSessionSmart(local4Undone, remote3Sets);
  assert.equal(shrunk.exercises[0].sets, 3, 'Uncompleted 4th set must be trimmed when Coach reduces to 3 sets');
  assert.equal(shrunk.exercises[0].logs.length, 3);
  assert.equal(shrunk.exercises[0].logs[0].done, true, 'Completed set 1 must stay preserved');
  assert.equal(shrunk.exercises[0].logs[1].load, 125, 'Undone sets must pick up Coach updated load');

  // If Set 4 WAS completed, preserve it!
  local4Undone.exercises[0].logs[3].done = true;
  const preservedDone4 = mergeSessionSmart(local4Undone, remote3Sets);
  assert.equal(preservedDone4.exercises[0].logs.length, 4, 'Completed 4th set must never be lost');
});

test('pairMode pulls first on 2nd iPhone without overwriting Supabase, and seeds only when Cloud is empty', async () => {
  const { createSyncEngine } = await import('../services/syncEngine.js');
  const { buildDefaultState } = await import('../data/defaultProgram.js');

  idbStore.resetMemoryCacheForTests();
  const supaCfg = { url: 'https://demo.supabase.co', anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid', token: 'secret-token-123', autoSync: true };
  await idbStore.saveSupabaseConfig(supaCfg);
  await idbStore.saveClientRegistry({ activeClientId: 'be-mi', clients: [{ id: 'be-mi', name: 'Bé Mi', programLabel: 'Macro 3', createdAt: 0 }] });
  const freshDefault = buildDefaultState();
  await idbStore.saveState('be-mi', freshDefault);

  const coachRow = sessionToSupabaseRow(
    'be-mi',
    { id: 'MACRO3_B1_W2_1', weekNumber: 2, label: 'Block 1 • Week 2 (07/12 - 11/12/2026)', blockName: 'Block 1' },
    {
      id: 'S_M3_1_0_0',
      dayOrder: 1,
      dayShort: 'Mon (07/12)',
      title: 'GLUTE - COACH NEW',
      updatedAtMs: 1700000000000,
      exercises: [
        { id: 'EX_COACH', name: 'KAS GLUTE BRIDGE', sets: 3, reps: 12, load: 110, logs: [
          { set: 1, load: 110, reps: 12, rpe: 8, done: false },
          { set: 2, load: 110, reps: 12, rpe: 8, done: false },
          { set: 3, load: 110, reps: 12, rpe: 8, done: false }
        ] }
      ]
    }
  );

  const postedTables = [];
  const fetchCacheModes = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    fetchCacheModes.push(init.cache);
    const u = String(url);
    if (init.method === 'POST') {
      postedTables.push(u);
      return { ok: true, json: async () => [], text: async () => '' };
    }
    if (u.includes('/program_sessions')) return { ok: true, json: async () => [coachRow], text: async () => '' };
    if (u.includes('/clients')) return { ok: true, json: async () => [{ id: 'be-mi', name: 'Bé Mi', program_meta: { programLabel: 'Macro 4' }, updated_at: new Date(1700000000000).toISOString() }, { id: 'chloe', name: 'Chloe', program_meta: { programLabel: 'Cut' }, updated_at: new Date(1700000000000).toISOString() }], text: async () => '' };
    return { ok: true, json: async () => [], text: async () => '' };
  };

  try {
    const engine = createSyncEngine({ store: idbStore });
    const res = await engine.syncNow({
      clientId: 'be-mi',
      pairMode: true,
      seedSnapshot: { clientName: 'Bé Mi', programLabel: 'Macro 3', state: freshDefault }
    });
    assert.equal(res.ok, true);
    assert.equal(res.seededEmptyCloud, false);
    assert.equal(postedTables.length, 0, 'Fresh 2nd iPhone must NEVER POST stale defaults over existing Supabase rows');
    assert.ok(fetchCacheModes.every((m) => m === 'no-store'), 'All Supabase fetches must use cache: no-store');

    const syncedState = idbStore.getState('be-mi');
    assert.equal(syncedState.weeks.length, 1, 'Untouched default weeks must be replaced by remote program');
    assert.equal(syncedState.weeks[0].sessions[0].exercises[0].name, 'KAS GLUTE BRIDGE');
    assert.equal(idbStore.getClientRegistry().clients.length, 2, 'Remote client Chloe must merge into registry');
    assert.equal(idbStore.getClientRegistry().clients[0].programLabel, 'Macro 4');

    // Now test pairing against an EMPTY cloud DB -> should seed automatically
    idbStore.resetMemoryCacheForTests();
    await idbStore.saveSupabaseConfig(supaCfg);
    await idbStore.saveState('be-mi', freshDefault);
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (init.method === 'POST') {
        postedTables.push(u);
        return { ok: true, json: async () => [], text: async () => '' };
      }
      return { ok: true, json: async () => [], text: async () => '' };
    };
    const resSeed = await engine.syncNow({
      clientId: 'be-mi',
      pairMode: true,
      seedSnapshot: { clientName: 'Bé Mi', programLabel: 'Macro 3', state: freshDefault }
    });
    assert.equal(resSeed.ok, true);
    assert.equal(resSeed.seededEmptyCloud, true);
    assert.ok(postedTables.some((u) => u.includes('/program_sessions')), 'Empty cloud DB must be seeded');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Outbox flush race preserves newer in-flight edit & self-healing reconciliation pushes back newer local session', async () => {
  const { createSyncEngine } = await import('../services/syncEngine.js');

  idbStore.resetMemoryCacheForTests();
  const supaCfg = { url: 'https://demo.supabase.co', anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.valid', token: 'secret-token-123', autoSync: false };
  await idbStore.saveSupabaseConfig(supaCfg);

  const wk = { id: 'W1', weekNumber: 1, label: 'Week 1 (01/12 - 05/12/2026)', blockName: 'Block 1' };
  const sEdit1 = { id: 'S1', dayOrder: 1, dayShort: 'Mon (01/12)', title: 'EDIT 1', updatedAtMs: 2000, exercises: [{ id: 'E1', name: 'SQUAT', sets: 3, reps: 5, load: 60, logs: [{ set: 1, load: 60, reps: 5, rpe: 8, done: false }] }] };
  const sEdit2 = { id: 'S1', dayOrder: 1, dayShort: 'Mon (01/12)', title: 'EDIT 2', updatedAtMs: 3000, exercises: [{ id: 'E1', name: 'SQUAT', sets: 3, reps: 5, load: 65, logs: [{ set: 1, load: 65, reps: 5, rpe: 8, done: false }] }] };
  await idbStore.saveState('be-mi', { selectedWeekId: 'W1', selectedDayIndex: 0, weeks: [{ ...wk, sessions: [sEdit1] }] });

  const engine = createSyncEngine({ store: idbStore });
  await engine.queueDelta('session', 'W1::S1', 'be-mi', { week: wk, session: sEdit1, updatedAtMs: 2000 });

  let injectedConcurrentEdit = false;
  const pushedBodies = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    if (init.method === 'POST' && u.includes('/program_sessions')) {
      pushedBodies.push(JSON.parse(init.body));
      if (!injectedConcurrentEdit) {
        injectedConcurrentEdit = true;
        // Simulate Coach making Edit 2 on the exact same session while Edit 1 is uploading!
        await idbStore.saveState('be-mi', { selectedWeekId: 'W1', selectedDayIndex: 0, weeks: [{ ...wk, sessions: [sEdit2] }] });
        await engine.queueDelta('session', 'W1::S1', 'be-mi', { week: wk, session: sEdit2, updatedAtMs: 3000 });
      }
      return { ok: true, json: async () => [], text: async () => '' };
    }
    if (u.includes('/program_sessions')) {
      return { ok: true, json: async () => [sessionToSupabaseRow('be-mi', wk, sEdit1)], text: async () => '' };
    }
    return { ok: true, json: async () => [], text: async () => '' };
  };

  try {
    const res1 = await engine.syncNow({ clientId: 'be-mi', silent: true });
    assert.equal(res1.ok, true);
    assert.equal(idbStore.getOutbox().length, 1, 'Edit 2 queued mid-upload must NOT be wiped by Edit 1 clearOutboxEntries');
    assert.equal(idbStore.getOutbox()[0].payload.session.title, 'EDIT 2');

    // Now test self-healing push-back when outbox is empty but local session is strictly newer than Supabase
    await idbStore.clearOutboxIds(idbStore.getOutbox().map((e) => e.id));
    assert.equal(idbStore.getOutbox().length, 0);
    pushedBodies.length = 0;

    const res2 = await engine.syncNow({ clientId: 'be-mi', silent: true });
    assert.equal(res2.ok, true);
    assert.equal(pushedBodies.length, 1, 'Self-healing reconciliation must push newer local Edit 2 back to Supabase');
    assert.equal(pushedBodies[0][0].title, 'EDIT 2');

    // Verify foreground auto-sync is wired in main.js
    const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
    assert.ok(mainJs.includes('triggerForegroundSync') && mainJs.includes("addEventListener('visibilitychange'") && mainJs.includes("addEventListener('pageshow'"));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('iOS 26 Liquid Glass design tokens, sliding nav lens, progressive fallback, and motion guardrails pass', () => {
  const tokensCss = fs.readFileSync(path.join(ROOT, 'src/styles/tokens.css'), 'utf8');
  const appCss = fs.readFileSync(path.join(ROOT, 'src/styles/app.css'), 'utf8');
  const nutriCss = fs.readFileSync(path.join(ROOT, 'src/styles/nutrition.css'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');

  // Verify Liquid Glass token parity across Light and Dark blocks
  const darkIdx = tokensCss.indexOf('[data-theme="dark"]');
  const lightBlock = tokensCss.slice(0, darkIdx);
  const darkBlock = tokensCss.slice(darkIdx);
  [
    '--canvas-mesh',
    '--glass-bg-chrome',
    '--glass-bg-dock',
    '--glass-bg-card',
    '--glass-bg-sheet',
    '--glass-bg-lens',
    '--glass-lens-text',
    '--glass-border',
    '--glass-shadow-dock',
    '--glass-shadow-lens'
  ].forEach((tok) => {
    assert.ok(lightBlock.includes(tok), `Light theme missing Liquid Glass token ${tok}`);
    assert.ok(darkBlock.includes(tok), `Dark theme missing Liquid Glass token ${tok}`);
  });

  // Sliding Liquid Glass capsule indicator in nav
  assert.ok(html.includes('id="bottomNav"') && html.includes('id="navGlassPill"'), 'Bottom nav must include sliding Liquid Glass lens');
  assert.ok(mainJs.includes('--active-tab-idx'), 'switchTab must update --active-tab-idx for sliding lens');
  assert.ok(appCss.includes('.nav-glass-indicator') && appCss.includes('@supports not ((backdrop-filter: blur(1px))'));
  assert.ok(nutriCss.includes('@supports not ((backdrop-filter: blur(1px))'));
  assert.ok(!/transition\s*:\s*all\b/.test(appCss + nutriCss), 'Never use transition: all');
});

