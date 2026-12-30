/**
 * Lightweight Supabase PostgREST client (zero SDK bloat).
 * Authenticates via anon key + custom app header `x-mitrack-token` enforced by PostgreSQL RLS.
 * Supports 1-tap Copy/Paste config sharing (`MITRACKCFG1:<base64url>` or raw JSON).
 */

export const SHARE_PREFIX = 'MITRACKCFG1:';

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64u) {
  let padded = String(b64u || '').replace(/-/g, '+').replace(/_/g, '/');
  while (padded.length % 4 !== 0) padded += '=';
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function normalizeSupabaseConfig(cfg) {
  return {
    url: String(cfg?.url || '').trim().replace(/\/+$/, ''),
    anonKey: String(cfg?.anonKey || '').trim(),
    token: String(cfg?.token || '').trim()
  };
}

export function isConfigured(cfg) {
  const norm = normalizeSupabaseConfig(cfg);
  return /^https?:\/\/.+/i.test(norm.url) && norm.anonKey.length > 10 && norm.token.length >= 6;
}

export function encodeShareConfig(cfg) {
  const norm = normalizeSupabaseConfig(cfg);
  const payload = JSON.stringify({
    url: norm.url,
    anonKey: norm.anonKey,
    token: norm.token
  });
  return `${SHARE_PREFIX}${toBase64Url(payload)}`;
}

export function decodeShareConfig(rawStr) {
  const cleaned = String(rawStr || '').trim();
  if (!cleaned) return null;
  try {
    let jsonStr = cleaned;
    if (cleaned.startsWith(SHARE_PREFIX)) {
      jsonStr = fromBase64Url(cleaned.slice(SHARE_PREFIX.length));
    }
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== 'object') return null;
    const norm = normalizeSupabaseConfig({
      url: parsed.url || parsed.supabaseUrl || parsed.projectUrl,
      anonKey: parsed.anonKey || parsed.supabaseAnonKey || parsed.key,
      token: parsed.token || parsed.mitrackToken || parsed.appToken
    });
    if (!isConfigured(norm)) return null;
    return norm;
  } catch {
    return null;
  }
}

export function buildHeaders(cfg, extra = {}) {
  const norm = normalizeSupabaseConfig(cfg);
  return {
    apikey: norm.anonKey,
    Authorization: `Bearer ${norm.anonKey}`,
    'x-mitrack-token': norm.token,
    'Content-Type': 'application/json',
    ...extra
  };
}

export async function testConnection(cfg) {
  const norm = normalizeSupabaseConfig(cfg);
  if (!isConfigured(norm)) {
    return { ok: false, message: 'Enter valid Supabase URL, Anon Key, and App Token (min 6 chars).' };
  }
  try {
    const res = await fetch(`${norm.url}/rest/v1/rpc/mitrack_ping`, {
      method: 'POST',
      cache: 'no-store',
      headers: buildHeaders(norm),
      body: '{}'
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      if (res.status === 401 || res.status === 403 || /invalid.*token|permission/i.test(text)) {
        return { ok: false, status: res.status, message: 'Invalid Anon Key or App Access Token.' };
      }
      return { ok: false, status: res.status, message: `Connection failed (${res.status}): ${text.slice(0, 140)}` };
    }
    const data = await res.json().catch(() => ({ ok: true }));
    return { ok: true, ts: data?.ts || new Date().toISOString(), message: 'Connected to Supabase!' };
  } catch (err) {
    return { ok: false, message: err?.message || 'Network error reaching Supabase.' };
  }
}

export async function selectRows(cfg, table, queryParams = {}) {
  const norm = normalizeSupabaseConfig(cfg);
  if (!isConfigured(norm)) throw new Error('Supabase is not configured');
  const params = new URLSearchParams();
  Object.entries(queryParams || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') params.set(k, String(v));
  });
  const qs = params.toString();
  const url = `${norm.url}/rest/v1/${table}${qs ? `?${qs}` : ''}`;
  const res = await fetch(url, {
    method: 'GET',
    cache: 'no-store',
    headers: buildHeaders(norm, { Accept: 'application/json' })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Supabase GET ${table} failed (${res.status}): ${text.slice(0, 160)}`);
  }
  return res.json();
}

export async function upsertRows(cfg, table, rows, onConflict = '') {
  const norm = normalizeSupabaseConfig(cfg);
  if (!isConfigured(norm)) throw new Error('Supabase is not configured');
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const qs = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
  const url = `${norm.url}/rest/v1/${table}${qs}`;
  const res = await fetch(url, {
    method: 'POST',
    cache: 'no-store',
    headers: buildHeaders(norm, {
      Prefer: 'resolution=merge-duplicates,return=minimal'
    }),
    body: JSON.stringify(rows)
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Supabase UPSERT ${table} failed (${res.status}): ${text.slice(0, 160)}`);
  }
  return rows;
}
