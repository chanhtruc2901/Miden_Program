/**
 * IndexedDB storage layer (mitrack_v9_db) using `idb`, with:
 * - Lossless one-time auto-migration from v8.4 localStorage (never deletes legacy keys)
 * - Synchronous in-memory cache so UI reads stay instantaneous
 * - Graceful fallback to memory/localStorage in Node tests or restricted sandboxes
 */
import { openDB } from 'idb';

const DB_NAME = 'mitrack_v9_db';
const DB_VERSION = 1;
const MIGRATION_FLAG_KEY = 'mitrack_v9_migrated_ls';
const DEFAULT_CLIENT_ID = 'be-mi';

const LEGACY_KEYS = {
  STATE_DEFAULT: 'miden_workout_state_v5',
  STATE_V4: 'miden_workout_state_v4',
  SYNC_DEFAULT: 'miden_workout_sync_v5',
  SYNC_V4: 'miden_workout_sync_v4',
  CLIENTS: 'miden_clients_v6',
  CUSTOM_LIB: 'miden_custom_library_v1',
  NAV: 'mitrack_nav_v1',
  REMOTE_LIB: 'mitrack_remote_library_v1',
  NUTRITION_LOGS_PREFIX: 'mitrack_nutrition_v1__',
  NUTRITION_CFG_PREFIX: 'mitrack_nutrition_cfg_v1__',
  PENDING_QUEUE_PREFIX: 'mitrack_pending_queue_v1__',
  STATE_PREFIX: 'miden_state_v6__',
  SYNC_PREFIX: 'miden_sync_v6__'
};

const mem = {
  kv: new Map(),
  nutritionConfigs: new Map(),
  nutritionLogs: new Map(),
  customExercises: [],
  outbox: new Map()
};

let dbPromise = null;
let idbAvailable = false;
let initialized = false;

function hasIndexedDB() {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function getLocalStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function safeParseJson(raw, fallback = null) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function stateKeyFor(clientId) {
  const id = clientId || DEFAULT_CLIENT_ID;
  return id === DEFAULT_CLIENT_ID ? LEGACY_KEYS.STATE_DEFAULT : `${LEGACY_KEYS.STATE_PREFIX}${id}`;
}

function sheetSyncKeyFor(clientId) {
  const id = clientId || DEFAULT_CLIENT_ID;
  return id === DEFAULT_CLIENT_ID ? LEGACY_KEYS.SYNC_DEFAULT : `${LEGACY_KEYS.SYNC_PREFIX}${id}`;
}

async function getDb() {
  if (!hasIndexedDB()) return null;
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('nutritionConfigs')) db.createObjectStore('nutritionConfigs');
        if (!db.objectStoreNames.contains('nutritionLogs')) db.createObjectStore('nutritionLogs');
        if (!db.objectStoreNames.contains('customExercises')) db.createObjectStore('customExercises');
        if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'id' });
      }
    }).then((db) => {
      idbAvailable = true;
      return db;
    }).catch(() => {
      idbAvailable = false;
      return null;
    });
  }
  return dbPromise;
}

async function idbPut(storeName, value, key) {
  const db = await getDb();
  if (!db) return;
  try {
    if (key !== undefined) await db.put(storeName, value, key);
    else await db.put(storeName, value);
  } catch {
    // Ignore quota or private-mode IDB errors; memory mirror remains authoritative for session
  }
}

async function idbDelete(storeName, key) {
  const db = await getDb();
  if (!db) return;
  try {
    await db.delete(storeName, key);
  } catch {}
}

async function loadAllIntoMemory(db) {
  if (!db) return;
  const kvKeys = await db.getAllKeys('kv');
  for (const k of kvKeys) {
    mem.kv.set(String(k), await db.get('kv', k));
  }
  const ncKeys = await db.getAllKeys('nutritionConfigs');
  for (const k of ncKeys) {
    mem.nutritionConfigs.set(String(k), await db.get('nutritionConfigs', k));
  }
  const nlKeys = await db.getAllKeys('nutritionLogs');
  for (const k of nlKeys) {
    mem.nutritionLogs.set(String(k), await db.get('nutritionLogs', k));
  }
  const custom = await db.get('customExercises', 'default');
  if (Array.isArray(custom)) mem.customExercises = custom;

  const outboxRows = await db.getAll('outbox');
  mem.outbox.clear();
  for (const row of outboxRows) {
    if (row && row.id) mem.outbox.set(row.id, row);
  }
}

/**
 * Lossless one-time migration from v8.4 localStorage keys into IndexedDB.
 * Legacy localStorage keys are intentionally preserved untouched.
 */
async function migrateFromLegacyLocalStorage(db) {
  const ls = getLocalStorage();
  if (!ls) return false;
  if (ls.getItem(MIGRATION_FLAG_KEY) === '1') return false;

  const allKeys = [];
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i);
    if (k) allKeys.push(k);
  }

  let migratedCount = 0;

  const migrateKv = async (lsKey, targetKey) => {
    const raw = ls.getItem(lsKey);
    const parsed = safeParseJson(raw);
    if (parsed !== null && !mem.kv.has(targetKey)) {
      mem.kv.set(targetKey, parsed);
      if (db) await db.put('kv', parsed, targetKey);
      migratedCount++;
    }
  };

  await migrateKv(LEGACY_KEYS.CLIENTS, 'clients_registry');
  await migrateKv(LEGACY_KEYS.NAV, 'nav_state');
  await migrateKv(LEGACY_KEYS.REMOTE_LIB, 'remote_library');
  await migrateKv(LEGACY_KEYS.STATE_DEFAULT, `state__${DEFAULT_CLIENT_ID}`);
  if (!mem.kv.has(`state__${DEFAULT_CLIENT_ID}`)) {
    await migrateKv(LEGACY_KEYS.STATE_V4, `state__${DEFAULT_CLIENT_ID}`);
  }
  await migrateKv(LEGACY_KEYS.SYNC_DEFAULT, `sheet_cfg__${DEFAULT_CLIENT_ID}`);
  if (!mem.kv.has(`sheet_cfg__${DEFAULT_CLIENT_ID}`)) {
    await migrateKv(LEGACY_KEYS.SYNC_V4, `sheet_cfg__${DEFAULT_CLIENT_ID}`);
  }

  const rawCustomLib = safeParseJson(ls.getItem(LEGACY_KEYS.CUSTOM_LIB));
  if (Array.isArray(rawCustomLib) && rawCustomLib.length > 0 && mem.customExercises.length === 0) {
    const stamped = rawCustomLib.map((item) => ({
      ...item,
      updatedAtMs: item.updatedAtMs || Date.now(),
      deletedAtMs: item.deletedAtMs || null
    }));
    mem.customExercises = stamped;
    if (db) await db.put('customExercises', stamped, 'default');
    migratedCount++;
  }

  for (const key of allKeys) {
    if (key.startsWith(LEGACY_KEYS.STATE_PREFIX)) {
      const cId = key.slice(LEGACY_KEYS.STATE_PREFIX.length);
      if (cId) await migrateKv(key, `state__${cId}`);
    } else if (key.startsWith(LEGACY_KEYS.SYNC_PREFIX)) {
      const cId = key.slice(LEGACY_KEYS.SYNC_PREFIX.length);
      if (cId) await migrateKv(key, `sheet_cfg__${cId}`);
    } else if (key.startsWith(LEGACY_KEYS.NUTRITION_CFG_PREFIX)) {
      const cId = key.slice(LEGACY_KEYS.NUTRITION_CFG_PREFIX.length) || DEFAULT_CLIENT_ID;
      const parsed = safeParseJson(ls.getItem(key));
      if (parsed && !mem.nutritionConfigs.has(cId)) {
        mem.nutritionConfigs.set(cId, parsed);
        if (db) await db.put('nutritionConfigs', parsed, cId);
        migratedCount++;
      }
    } else if (key.startsWith(LEGACY_KEYS.NUTRITION_LOGS_PREFIX)) {
      const cId = key.slice(LEGACY_KEYS.NUTRITION_LOGS_PREFIX.length) || DEFAULT_CLIENT_ID;
      const parsed = safeParseJson(ls.getItem(key));
      if (parsed && typeof parsed === 'object' && !mem.nutritionLogs.has(cId)) {
        mem.nutritionLogs.set(cId, parsed);
        if (db) await db.put('nutritionLogs', parsed, cId);
        migratedCount++;
      }
    }
  }

  try {
    ls.setItem(MIGRATION_FLAG_KEY, '1');
  } catch {}
  return migratedCount > 0;
}

export async function initStore() {
  if (initialized) return { idbAvailable };
  const db = await getDb();
  if (db) {
    await loadAllIntoMemory(db);
  }
  await migrateFromLegacyLocalStorage(db);
  initialized = true;
  return { idbAvailable };
}

export function isUsingIndexedDB() {
  return idbAvailable;
}

export function getKv(key, fallback = null) {
  return mem.kv.has(key) ? mem.kv.get(key) : fallback;
}

export async function setKv(key, value) {
  mem.kv.set(key, value);
  await idbPut('kv', value, key);
}

export function getState(clientId = DEFAULT_CLIENT_ID) {
  const key = `state__${clientId}`;
  if (mem.kv.has(key)) return mem.kv.get(key);
  const ls = getLocalStorage();
  if (ls) {
    const parsed = safeParseJson(ls.getItem(stateKeyFor(clientId)));
    if (parsed) {
      mem.kv.set(key, parsed);
      return parsed;
    }
  }
  return null;
}

export async function saveState(clientId, state) {
  const id = clientId || DEFAULT_CLIENT_ID;
  mem.kv.set(`state__${id}`, state);
  await idbPut('kv', state, `state__${id}`);
  const ls = getLocalStorage();
  if (ls) {
    try {
      ls.setItem(stateKeyFor(id), JSON.stringify(state));
    } catch {}
  }
}

export function getClientRegistry() {
  return getKv('clients_registry', null);
}

export async function saveClientRegistry(reg) {
  await setKv('clients_registry', reg);
  const ls = getLocalStorage();
  if (ls) {
    try { ls.setItem(LEGACY_KEYS.CLIENTS, JSON.stringify(reg)); } catch {}
  }
}

export function getNavState() {
  return getKv('nav_state', null);
}

export async function saveNavState(nav) {
  await setKv('nav_state', nav);
  const ls = getLocalStorage();
  if (ls) {
    try { ls.setItem(LEGACY_KEYS.NAV, JSON.stringify(nav)); } catch {}
  }
}

export function getRemoteLibrary() {
  const raw = getKv('remote_library', null);
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.library)) return raw.library;
  return [];
}

export async function saveRemoteLibrary(list) {
  const payload = { library: Array.isArray(list) ? list : [], updatedAt: Date.now() };
  await setKv('remote_library', payload);
  const ls = getLocalStorage();
  if (ls) {
    try { ls.setItem(LEGACY_KEYS.REMOTE_LIB, JSON.stringify(payload)); } catch {}
  }
}

export function getSupabaseConfig() {
  return getKv('supabase_config', { url: '', anonKey: '', token: '', autoSync: true, lastSyncedAt: null, lastSyncedAtMs: 0 });
}

export async function saveSupabaseConfig(cfg) {
  const normalized = {
    url: String(cfg?.url || '').trim().replace(/\/+$/, ''),
    anonKey: String(cfg?.anonKey || '').trim(),
    token: String(cfg?.token || '').trim(),
    autoSync: cfg?.autoSync !== false,
    lastSyncedAt: cfg?.lastSyncedAt || null,
    lastSyncedAtMs: Number(cfg?.lastSyncedAtMs) || 0
  };
  await setKv('supabase_config', normalized);
  return normalized;
}

export function getSheetConfig(clientId = DEFAULT_CLIENT_ID) {
  const key = `sheet_cfg__${clientId}`;
  if (mem.kv.has(key)) return mem.kv.get(key);
  const ls = getLocalStorage();
  if (ls) {
    const parsed = safeParseJson(ls.getItem(sheetSyncKeyFor(clientId)));
    if (parsed) {
      mem.kv.set(key, parsed);
      return parsed;
    }
  }
  return null;
}

export async function saveSheetConfig(clientId, cfg) {
  const id = clientId || DEFAULT_CLIENT_ID;
  mem.kv.set(`sheet_cfg__${id}`, cfg);
  await idbPut('kv', cfg, `sheet_cfg__${id}`);
  const ls = getLocalStorage();
  if (ls) {
    try { ls.setItem(sheetSyncKeyFor(id), JSON.stringify(cfg)); } catch {}
  }
}

export function getNutritionConfig(clientId = DEFAULT_CLIENT_ID) {
  const id = clientId || DEFAULT_CLIENT_ID;
  if (mem.nutritionConfigs.has(id)) return mem.nutritionConfigs.get(id);
  const ls = getLocalStorage();
  if (ls) {
    const parsed = safeParseJson(ls.getItem(`${LEGACY_KEYS.NUTRITION_CFG_PREFIX}${id}`));
    if (parsed) {
      mem.nutritionConfigs.set(id, parsed);
      return parsed;
    }
  }
  return null;
}

export async function saveNutritionConfig(clientId, cfg) {
  const id = clientId || DEFAULT_CLIENT_ID;
  mem.nutritionConfigs.set(id, cfg);
  await idbPut('nutritionConfigs', cfg, id);
  const ls = getLocalStorage();
  if (ls) {
    try { ls.setItem(`${LEGACY_KEYS.NUTRITION_CFG_PREFIX}${id}`, JSON.stringify(cfg)); } catch {}
  }
}

export function getNutritionLogs(clientId = DEFAULT_CLIENT_ID) {
  const id = clientId || DEFAULT_CLIENT_ID;
  if (mem.nutritionLogs.has(id)) return mem.nutritionLogs.get(id) || {};
  const ls = getLocalStorage();
  if (ls) {
    const parsed = safeParseJson(ls.getItem(`${LEGACY_KEYS.NUTRITION_LOGS_PREFIX}${id}`));
    if (parsed && typeof parsed === 'object') {
      mem.nutritionLogs.set(id, parsed);
      return parsed;
    }
  }
  return {};
}

export async function saveNutritionLogs(clientId, logs) {
  const id = clientId || DEFAULT_CLIENT_ID;
  const clean = logs && typeof logs === 'object' ? logs : {};
  mem.nutritionLogs.set(id, clean);
  await idbPut('nutritionLogs', clean, id);
  const ls = getLocalStorage();
  if (ls) {
    try { ls.setItem(`${LEGACY_KEYS.NUTRITION_LOGS_PREFIX}${id}`, JSON.stringify(clean)); } catch {}
  }
}

export function getCustomExercises(includeDeleted = false) {
  const list = Array.isArray(mem.customExercises) ? mem.customExercises : [];
  return includeDeleted ? list.slice() : list.filter((item) => item && !item.deletedAtMs);
}

export async function saveCustomExercises(list) {
  const clean = Array.isArray(list) ? list : [];
  mem.customExercises = clean;
  await idbPut('customExercises', clean, 'default');
  const ls = getLocalStorage();
  if (ls) {
    try { ls.setItem(LEGACY_KEYS.CUSTOM_LIB, JSON.stringify(clean.filter((i) => i && !i.deletedAtMs))); } catch {}
  }
}

export async function enqueueOutbox(entry) {
  if (!entry || !entry.id) return;
  const record = {
    id: String(entry.id),
    entityType: String(entry.entityType || 'unknown'),
    entityId: String(entry.entityId || ''),
    clientId: String(entry.clientId || DEFAULT_CLIENT_ID),
    payload: entry.payload ?? null,
    updatedAtMs: Number(entry.updatedAtMs) || Date.now(),
    retries: Number(entry.retries) || 0
  };
  mem.outbox.set(record.id, record);
  await idbPut('outbox', record);
  return record;
}

export function getOutbox(clientId = null) {
  const all = Array.from(mem.outbox.values()).sort((a, b) => (a.updatedAtMs || 0) - (b.updatedAtMs || 0));
  if (!clientId) return all;
  return all.filter((r) => r.clientId === clientId || r.entityType === 'custom_exercise');
}

export async function clearOutboxIds(ids) {
  const list = Array.isArray(ids) ? ids : [];
  for (const id of list) {
    mem.outbox.delete(id);
    await idbDelete('outbox', id);
  }
}

export function resetMemoryCacheForTests() {
  mem.kv.clear();
  mem.nutritionConfigs.clear();
  mem.nutritionLogs.clear();
  mem.customExercises = [];
  mem.outbox.clear();
  initialized = false;
}

export default {
  DEFAULT_CLIENT_ID,
  initStore,
  isUsingIndexedDB,
  getKv,
  setKv,
  getState,
  saveState,
  getClientRegistry,
  saveClientRegistry,
  getNavState,
  saveNavState,
  getRemoteLibrary,
  saveRemoteLibrary,
  getSupabaseConfig,
  saveSupabaseConfig,
  getSheetConfig,
  saveSheetConfig,
  getNutritionConfig,
  saveNutritionConfig,
  getNutritionLogs,
  saveNutritionLogs,
  getCustomExercises,
  saveCustomExercises,
  enqueueOutbox,
  getOutbox,
  clearOutboxIds,
  resetMemoryCacheForTests
};
