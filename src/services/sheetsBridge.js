/**
 * Secondary Google Sheets bridge (Code.gs v8) used ONLY for 3 on-demand tools:
 * 1. Smart Scanner: Import program / 1RM anchors from Google Sheet into MiTrack
 * 2. Refresh Exercise Library: Pull latest 238+ exercises from Thu_Vien_Bai_Tap_V3
 * 3. Export Report: Write Workout Logs, Meal_Plan & Nutrition_Logs back to Google Sheet
 */

export const DEFAULT_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbwdV4wOXfcTVFF9FVXGFauhBzbt_8Q6_9xdKrPdPS2sprD5mL2k4WM8TfV9ex8_yr6E/exec';
export const DEFAULT_CLIENT_ID = 'be-mi';

const LEGACY_WEB_APP_URLS = [
  'https://script.google.com/macros/s/AKfycbw9k-Z5q9e4zV8W6F3x2Y7a1b0c/exec'
];

export function migrateWebAppUrl(url) {
  const clean = String(url || '').trim();
  if (!clean || LEGACY_WEB_APP_URLS.includes(clean)) return DEFAULT_WEB_APP_URL;
  return clean;
}

function safeEncode(str) {
  return encodeURIComponent(String(str == null ? '' : str));
}

export function buildPullUrl(webAppUrl, opts = {}) {
  const action = opts.action || 'SYNC_PULL';
  const defaultId = opts.defaultClientId || DEFAULT_CLIENT_ID;
  const pairs = [`action=${safeEncode(action)}`];

  if (opts.source) pairs.push(`source=${safeEncode(opts.source)}`);
  if (opts.clientId && opts.clientId !== defaultId) pairs.push(`client=${safeEncode(opts.clientId)}`);
  if (opts.programTab) pairs.push(`programTab=${safeEncode(opts.programTab)}`);
  if (opts.targetTab) pairs.push(`targetTab=${safeEncode(opts.targetTab)}`);
  if (opts.sheetId) pairs.push(`sheetId=${safeEncode(opts.sheetId)}`);
  if (opts.query) pairs.push(`q=${safeEncode(opts.query)}`);

  const base = migrateWebAppUrl(webAppUrl);
  return `${base}${base.includes('?') ? '&' : '?'}${pairs.join('&')}`;
}

export async function pullFromSheet(opts = {}) {
  const url = buildPullUrl(opts.webAppUrl, opts);
  const res = await fetch(url);
  return res.json();
}

export async function fetchExerciseLibrary(opts = {}) {
  try {
    const url = buildPullUrl(opts.webAppUrl, {
      action: 'GET_LIBRARY',
      sheetId: opts.sheetId || '',
      query: opts.query || ''
    });
    const res = await fetch(url);
    const data = await res.json();
    if (data && data.status === 'ok' && Array.isArray(data.library)) {
      return { ok: true, library: data.library, updatedAt: data.updatedAt || '' };
    }
    return { ok: false, library: [] };
  } catch {
    return { ok: false, library: [] };
  }
}

export async function exportReportToSheet(opts = {}) {
  const webAppUrl = migrateWebAppUrl(opts.webAppUrl);
  const payload = {
    action: 'EXPORT_REPORT',
    clientId: opts.clientId || DEFAULT_CLIENT_ID,
    clientName: opts.clientName || opts.clientId || DEFAULT_CLIENT_ID,
    appState: opts.appState || null,
    flatLogs: Array.isArray(opts.flatLogs) ? opts.flatLogs : [],
    mealPlanCells: Array.isArray(opts.mealPlanCells) ? opts.mealPlanCells : [],
    nutritionConfig: opts.nutritionConfig || null,
    nutritionLogs: opts.nutritionLogs || null
  };
  const body = JSON.stringify(payload);
  const headers = { 'Content-Type': 'text/plain;charset=utf-8' };

  try {
    const res = await fetch(webAppUrl, { method: 'POST', headers, body });
    const data = await res.json();
    return data && typeof data === 'object' ? data : { status: 'ok' };
  } catch (err) {
    if (err && err.name === 'TypeError' && opts.allowOpaqueFallback !== false) {
      await fetch(webAppUrl, { method: 'POST', mode: 'no-cors', headers, body });
      return { status: 'ok', opaque: true };
    }
    throw err;
  }
}
