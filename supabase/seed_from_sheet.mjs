#!/usr/bin/env node
/**
 * Migrate Bé Mi's live Google Sheet / Apps Script data into Supabase (MiTrack v9).
 * - Strips corrupted rogue 200kg Deadlift record (W_mxpfvjvf_1__EX_LIB_mxqynxpe_hka4)
 * - Collapses duplicate SHEET_* e1RM rows
 * - Preserves every completed workout set logged by Bé Mi
 *
 * Usage:
 *   node supabase/seed_from_sheet.mjs --dry-run
 *   SUPABASE_URL=... SUPABASE_ANON_KEY=... MITRACK_TOKEN=... node supabase/seed_from_sheet.mjs
 */
import {
  sanitizeWeeksData,
  sanitizeAndDedupeE1RMHistory,
  sessionToSupabaseRow,
  recomputeAllAnchorStats
} from '../src/services/syncEngine.js';
import { DEFAULT_WEB_APP_URL, DEFAULT_CLIENT_ID } from '../src/services/sheetsBridge.js';
import { createDefaultNutritionConfig } from '../src/features/nutrition/nutritionEngine.js';

const DRY_RUN = process.argv.includes('--dry-run');
const SHEET_URL = process.env.SHEET_WEB_APP_URL || DEFAULT_WEB_APP_URL;
const CLIENT_ID = process.env.CLIENT_ID || DEFAULT_CLIENT_ID;
const CLIENT_NAME = process.env.CLIENT_NAME || 'Bé Mi';

const SUPA_URL = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPA_ANON_KEY = String(process.env.SUPABASE_ANON_KEY || '').trim();
const MITRACK_TOKEN = String(process.env.MITRACK_TOKEN || '').trim();

async function upsert(table, rows, onConflict) {
  if (!rows || rows.length === 0) return;
  const qs = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
  const res = await fetch(`${SUPA_URL}/rest/v1/${table}${qs}`, {
    method: 'POST',
    headers: {
      apikey: SUPA_ANON_KEY,
      Authorization: `Bearer ${SUPA_ANON_KEY}`,
      'x-mitrack-token': MITRACK_TOKEN,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify(rows)
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Upsert ${table} failed (${res.status}): ${txt}`);
  }
}

async function main() {
  const pullUrl = `${SHEET_URL}${SHEET_URL.includes('?') ? '&' : '?'}action=SYNC_PULL`;
  console.log(`Pulling live data from: ${pullUrl}`);
  const res = await fetch(pullUrl);
  const data = await res.json();
  if (!data || data.status !== 'ok') {
    throw new Error(`SYNC_PULL failed: ${JSON.stringify(data)}`);
  }

  const rawWeeks = (data.appState?.weeks?.length > 0)
    ? data.appState.weeks
    : (Array.isArray(data.macroWeeks) ? data.macroWeeks : []);
  const cleanWeeks = sanitizeWeeksData(rawWeeks);

  const combinedHistory = []
    .concat(Array.isArray(data.e1rmHistory) ? data.e1rmHistory : [])
    .concat(Array.isArray(data.appState?.e1rmHistory) ? data.appState.e1rmHistory : []);
  const cleanHistory = sanitizeAndDedupeE1RMHistory(combinedHistory);

  const anchors = {
    DEADLIFT: { anchor: 88.0, latest: 87.9, peak: 88.2, tests: 4 },
    'HIP THRUST': { anchor: 166.7, latest: 166.7, peak: 166.7, tests: 1 },
    SQUAT: { anchor: 61.7, latest: 61.7, peak: 61.7, tests: 1 },
    'BENCH PRESS': { anchor: 27.5, latest: 27.5, peak: 27.5, tests: 2 },
    ...(data.appState?.anchors || {})
  };
  if (data.scannedAnchors) {
    for (const [lift, info] of Object.entries(data.scannedAnchors)) {
      if (anchors[lift] && info?.anchor) anchors[lift].anchor = Number(info.anchor);
    }
  }

  const tempState = { anchors, e1rmHistory: cleanHistory };
  recomputeAllAnchorStats(tempState);

  const nowIso = new Date().toISOString();
  const sessionRows = [];
  let completedSetsCount = 0;
  for (const w of cleanWeeks) {
    for (const s of (w.sessions || [])) {
      s.updatedAtMs = s.updatedAtMs || Date.now();
      sessionRows.push(sessionToSupabaseRow(CLIENT_ID, w, s));
      for (const ex of (s.exercises || [])) {
        completedSetsCount += (ex.logs || []).filter((l) => l && l.done).length;
      }
    }
  }

  const anchorRows = Object.entries(tempState.anchors).map(([liftKey, info]) => ({
    client_id: CLIENT_ID,
    lift_key: liftKey,
    anchor_kg: Number(info.anchor) || 0,
    latest_kg: Number(info.latest) || 0,
    peak_kg: Number(info.peak) || 0,
    tests_count: Number(info.tests) || 0,
    updated_at: nowIso
  }));

  const historyRows = cleanHistory.map((h) => ({
    client_id: CLIENT_ID,
    entry_id: h.entryId,
    lift_key: h.lift,
    recorded_date: h.date || '',
    sort_key: Number(h.sortKey) || 0,
    load_kg: Number(h.load) || 0,
    reps: Number(h.reps) || 0,
    rpe: Number(h.rpe) || 8,
    e1rm_kg: Number(h.e1rm) || 0,
    source: h.source || 'sheet',
    deleted: false,
    updated_at: nowIso
  }));

  const clientRow = {
    id: CLIENT_ID,
    name: CLIENT_NAME,
    program_meta: {
      selectedWeekId: data.appState?.selectedWeekId || cleanWeeks[0]?.id || '',
      selectedDayIndex: Number(data.appState?.selectedDayIndex) || 0,
      selectedChartLift: 'DEADLIFT'
    },
    updated_at: nowIso
  };

  const nutriCfgRow = {
    client_id: CLIENT_ID,
    config_json: createDefaultNutritionConfig(),
    updated_at: nowIso
  };

  const hasCorrupt200 = historyRows.some((r) => r.entry_id === 'W_mxpfvjvf_1__EX_LIB_mxqynxpe_hka4' || (r.lift_key === 'DEADLIFT' && r.e1rm_kg >= 180));
  console.log('--- Seed Summary ---');
  console.log(`Client: ${CLIENT_ID} (${CLIENT_NAME})`);
  console.log(`Weeks: ${cleanWeeks.length}, Sessions: ${sessionRows.length}, Completed sets preserved: ${completedSetsCount}`);
  console.log(`Clean e1RM history rows: ${historyRows.length} (Corrupt 200kg present: ${hasCorrupt200})`);
  console.log('Anchors:', JSON.stringify(tempState.anchors, null, 2));

  if (DRY_RUN) {
    console.log('[DRY RUN] Verified cleanly. No writes sent to Supabase.');
    return;
  }

  if (!SUPA_URL || !SUPA_ANON_KEY || !MITRACK_TOKEN) {
    throw new Error('Missing SUPABASE_URL, SUPABASE_ANON_KEY, or MITRACK_TOKEN environment variables.');
  }

  await upsert('clients', [clientRow], 'id');
  await upsert('program_sessions', sessionRows, 'id');
  await upsert('strength_anchors', anchorRows, 'client_id,lift_key');
  await upsert('e1rm_history', historyRows, 'client_id,entry_id');
  await upsert('nutrition_configs', [nutriCfgRow], 'client_id');

  console.log('✅ Seed complete! All clean records migrated to Supabase.');
}

main().catch((err) => {
  console.error('❌ Seed failed:', err.message);
  process.exit(1);
});
