/**
 * Cầu nối API 2 chiều giữa Miden Workout App và Google Sheet "Lịch tập bé Mi"
 * - Quét chuẩn xác cấu trúc 2 chiều của tab "Macro 3 - 2026" / "Macro 3 2026" (Thứ 2 -> Thứ 7, kể cả cụm 3 cột cuối bảng)
 * - Loại bỏ hoàn toàn cột ghi chú Coach Note bị nhận nhầm làm buổi tập ảo
 * - Chuẩn hóa nhận diện ngày tháng US (MM/DD) & VN (DD/MM) để không lệch thứ (VD: 12/11 -> Thứ 6 11/12)
 * - Quét bảng Anchor 1RM & lịch sử Est. 1RM (Plus Set Log) từ tab "Target load (MIDEN)"
 * - Lưu trữ trạng thái toàn bộ App (App_State_DB) và xuất nhật ký tập luyện (App_Workout_Logs)
 *
 * v6 — ĐA KHÁCH HÀNG (multi-client):
 * - Tham số `client` (mã khách), `programTab` (tên tab giáo án), `targetTab` (tên tab Target load / 1RM)
 * - Bé Mi (không gửi `client` hoặc client = 'be-mi') giữ nguyên cách lưu cũ: App_State_DB!A1 + App_Workout_Logs
 * - Khách khác: trạng thái lưu trong tab App_Clients_DB (mỗi khách 1 dòng, JSON chia nhỏ nhiều ô để không vượt 50.000 ký tự/ô),
 *   nhật ký tập lưu ở tab riêng "Logs - <Tên khách>"
 * - Khách khác KHÔNG bao giờ quét nhầm tab giáo án của Bé Mi: chỉ quét khi có `programTab` / `targetTab` chỉ định rõ
 * v7 — AUTH (Users_Auth), BATCH SYNC & EXERCISE LIBRARY API:
 * - action=AUTH_LOGIN (POST): Kiểm tra username + password_hash (SHA-256 từ client) với tab Users_Auth
 *   (cột: user_id, username, password_hash, role [COACH/CLIENT], client_sheet_id, status).
 *   CHỈ trả về { status, token, user_id, role, client_sheet_id } của đúng user đó (không bao giờ trả user khác).
 * - action=GET_LIBRARY (GET): Quét tab Thu_Vien_Bai_Tap (hỗ trợ lọc theo tham số q).
 * - action=BATCH_SYNC (POST): Gom toàn bộ payload thay đổi gửi 1 lần, hỗ trợ client_sheet_id riêng từng khách.
 * - Chạy hàm setupUsersAuthSheet() 1 lần trong Apps Script để tạo sẵn tab Users_Auth.
 * v8 — SECONDARY SHEETS BRIDGE (EXPORT_REPORT, MEAL_PLAN, NUTRITION_LOGS & 45K CHUNKING):
 * - action=EXPORT_REPORT (POST): Writes Workout Logs, Meal_Plan cells, and Nutrition_Logs rows to Google Sheets.
 * - Also accepts nutritionConfig / nutritionLogs / mealPlanCells in BATCH_SYNC (backward compatible).
 * - Automatically chunks App_State_DB across columns E.. when JSON exceeds 45,000 chars (never drops legacy A1).
 * v9 — CROSS-YEAR DATES (isoDate) & FLEXIBLE SHEET FORMAT (MACRO 1 2027):
 * - Emits isoDate (YYYY-MM-DD) per session & handles cross-year week banners (e.g. 28/12 - 01/01/2027).
 * - Supports prefixed weekday headers (T2 21/12, Thứ 5 24/12, Mon 21/12), auto-detected Target/Load/RPE/Note columns,
 *   range/suffix Set x Rep schemes (4 x 8–10, 3 x 10/bên, 2 x 45s/bên), and WARM-UP/COOLDOWN isMobility tagging.
 */

const BRIDGE_VERSION = 9;
const DEFAULT_CLIENT_ID = 'be-mi';
const CLIENTS_DB_SHEET = 'App_Clients_DB';
const NUTRITION_DB_SHEET = 'App_Nutrition_DB';
const MEAL_PLAN_SHEET = 'Meal_Plan';
const NUTRITION_LOGS_SHEET = 'Nutrition_Logs';
const USERS_AUTH_SHEET = 'Users_Auth';
const EXERCISE_LIB_SHEET = 'Thu_Vien_Bai_Tap';
const EXTERNAL_LIBRARY_SHEET_ID = '1JCG9WVhuVtt-XWa5XVJNAdi9NPuNhLR3yVw2ZlKOaUs';
const EXTERNAL_LIBRARY_TAB = 'Exercise_Library_V3';
const AUTH_SECRET_PROP = 'MITRACK_AUTH_SECRET';
const AUTH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 ngày
const CELL_CHUNK_SIZE = 45000;

function normalizeClientId(raw) {
  const id = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return id || DEFAULT_CLIENT_ID;
}

function jsonOutput(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function resolveTargetSpreadsheet(activeSs, sheetId) {
  const cleanId = String(sheetId || '').trim();
  if (!cleanId) return activeSs;
  try {
    if (activeSs && typeof activeSs.getId === 'function' && activeSs.getId() === cleanId) {
      return activeSs;
    }
    return SpreadsheetApp.openById(cleanId);
  } catch (e) {
    return activeSs;
  }
}

function getAuthSecret() {
  try {
    if (typeof PropertiesService !== 'undefined' && PropertiesService.getScriptProperties) {
      const props = PropertiesService.getScriptProperties();
      let secret = props.getProperty(AUTH_SECRET_PROP);
      if (!secret) {
        const rand = (typeof Utilities !== 'undefined' && Utilities.getUuid)
          ? Utilities.getUuid() + '-' + Utilities.getUuid()
          : String(Math.random()) + '-' + Date.now();
        props.setProperty(AUTH_SECRET_PROP, rand);
        secret = rand;
      }
      return secret;
    }
  } catch (e) {}
  return 'mitrack-fallback-secret-change-in-properties';
}

function bytesToHex(bytes) {
  return bytes.map(function(b) {
    const v = (b < 0 ? b + 256 : b);
    return ('0' + v.toString(16)).slice(-2);
  }).join('');
}

function safeBase64Encode(str) {
  if (typeof Utilities !== 'undefined' && Utilities.base64EncodeWebSafe) {
    return Utilities.base64EncodeWebSafe(str).replace(/=+$/, '');
  }
  return str;
}

function safeBase64Decode(b64) {
  if (typeof Utilities !== 'undefined' && Utilities.base64DecodeWebSafe && Utilities.newBlob) {
    let padded = String(b64 || '');
    while (padded.length % 4 !== 0) padded += '=';
    return Utilities.newBlob(Utilities.base64DecodeWebSafe(padded)).getDataAsString();
  }
  return b64;
}

function computeHmacHex(message, secret) {
  if (typeof Utilities !== 'undefined' && Utilities.computeHmacSha256Signature) {
    const sigBytes = Utilities.computeHmacSha256Signature(message, secret);
    return bytesToHex(sigBytes);
  }
  throw new Error('Utilities.computeHmacSha256Signature is unavailable');
}

function signAuthToken(userClaims) {
  const secret = getAuthSecret();
  const payloadObj = {
    user_id: String(userClaims.user_id || ''),
    role: String(userClaims.role || 'CLIENT').toUpperCase(),
    client_sheet_id: String(userClaims.client_sheet_id || ''),
    exp: Date.now() + AUTH_TOKEN_TTL_MS
  };
  const payloadEncoded = safeBase64Encode(JSON.stringify(payloadObj));
  const signature = computeHmacHex(payloadEncoded, secret);
  return payloadEncoded + '.' + signature;
}

function verifyAuthToken(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const payloadEncoded = parts[0];
    const providedSig = parts[1];
    const expectedSig = computeHmacHex(payloadEncoded, getAuthSecret());
    if (providedSig.length !== expectedSig.length) return null;
    let diff = 0;
    for (let i = 0; i < providedSig.length; i++) {
      diff |= providedSig.charCodeAt(i) ^ expectedSig.charCodeAt(i);
    }
    if (diff !== 0) return null;
    const payload = JSON.parse(safeBase64Decode(payloadEncoded));
    if (!payload || !payload.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

function handleAuthLogin(ss, payload) {
  const usernameInput = String(payload.username || '').trim().toLowerCase();
  const hashInput = String(payload.password_hash || '').trim().toLowerCase();
  if (!usernameInput || !hashInput) {
    return jsonOutput({
      status: 'error',
      bridgeVersion: BRIDGE_VERSION,
      message: 'Missing username or password hash'
    });
  }

  const authSheet = ss.getSheetByName(USERS_AUTH_SHEET);
  if (!authSheet) {
    return jsonOutput({
      status: 'error',
      bridgeVersion: BRIDGE_VERSION,
      message: 'Users_Auth tab not found. Run setupUsersAuthSheet() in Apps Script.'
    });
  }

  const values = authSheet.getDataRange().getDisplayValues();
  if (!values || values.length < 2) {
    return jsonOutput({
      status: 'error',
      bridgeVersion: BRIDGE_VERSION,
      message: 'Invalid username or password'
    });
  }

  // Locate column indexes dynamically from header row
  const headers = values[0].map(function(h) { return String(h || '').trim().toLowerCase(); });
  const colIdx = function(name, fallback) {
    const i = headers.indexOf(name);
    return i >= 0 ? i : fallback;
  };
  const iUserId = colIdx('user_id', 0);
  const iUsername = colIdx('username', 1);
  const iPassHash = colIdx('password_hash', 2);
  const iRole = colIdx('role', 3);
  const iSheetId = colIdx('client_sheet_id', 4);
  const iStatus = colIdx('status', 5);

  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const rowUser = String(row[iUsername] || '').trim().toLowerCase();
    const rowHash = String(row[iPassHash] || '').trim().toLowerCase();
    const rowStatus = String(row[iStatus] || '').trim().toUpperCase();

    if (rowUser === usernameInput && rowHash === hashInput) {
      if (rowStatus !== 'ACTIVE') {
        return jsonOutput({
          status: 'error',
          bridgeVersion: BRIDGE_VERSION,
          message: 'Account is disabled'
        });
      }
      const userId = String(row[iUserId] || '').trim();
      const role = String(row[iRole] || 'CLIENT').trim().toUpperCase() === 'COACH' ? 'COACH' : 'CLIENT';
      const clientSheetId = String(row[iSheetId] || '').trim();
      const token = signAuthToken({ user_id: userId, role: role, client_sheet_id: clientSheetId });

      // Never return other users or password_hash
      return jsonOutput({
        status: 'ok',
        bridgeVersion: BRIDGE_VERSION,
        token: token,
        user_id: userId,
        role: role,
        client_sheet_id: clientSheetId
      });
    }
  }

  return jsonOutput({
    status: 'error',
    bridgeVersion: BRIDGE_VERSION,
    message: 'Invalid username or password'
  });
}

/**
 * Chạy thủ công 1 lần trong Apps Script để tạo tab Users_Auth chuẩn.
 * Lưu ý: thay thế password_hash mẫu bằng SHA-256 thực tế của mật khẩu.
 */
function setupUsersAuthSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = getOrCreateSheet(ss, USERS_AUTH_SHEET);
  if (sheet.getLastRow() < 1) {
    sheet.getRange(1, 1, 1, 6).setValues([[
      'user_id', 'username', 'password_hash', 'role', 'client_sheet_id', 'status'
    ]]).setFontWeight('bold');
    // Example row (password_hash is SHA-256 of "changeme123" — please change immediately!)
    sheet.getRange(2, 1, 1, 6).setValues([[
      'coach-01',
      'coach',
      '494a715f7e9b4071aca61bac42ca858a309524e5864f0920030862a4ae7589be',
      'COACH',
      ss.getId(),
      'ACTIVE'
    ]]);
  }
}

function findLibrarySheetInSpreadsheet(ss) {
  if (!ss) return null;
  let sheet = ss.getSheetByName(EXTERNAL_LIBRARY_TAB) || ss.getSheetByName(EXERCISE_LIB_SHEET);
  if (sheet) return sheet;
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    const sName = sheets[i].getName().toLowerCase();
    if (
      sName.indexOf('exercise_library') !== -1 ||
      sName.indexOf('thu_vien_bai_tap') !== -1 ||
      sName.indexOf('library') !== -1
    ) {
      return sheets[i];
    }
  }
  return null;
}

function scanExerciseLibrarySheet(ss, query) {
  let sheet = findLibrarySheetInSpreadsheet(ss);
  let sourceSpreadsheetId = '';
  if (!sheet) {
    try {
      const extSs = SpreadsheetApp.openById(EXTERNAL_LIBRARY_SHEET_ID);
      sheet = findLibrarySheetInSpreadsheet(extSs);
      if (sheet) sourceSpreadsheetId = EXTERNAL_LIBRARY_SHEET_ID;
    } catch (e) {}
  }
  if (!sheet) return { library: [], found: false, sourceSpreadsheetId: '' };

  const rows = sheet.getDataRange().getDisplayValues();
  if (!rows || rows.length < 2) return { library: [], found: true, sourceSpreadsheetId: sourceSpreadsheetId };

  // Auto-detect header row (handles Row 4 in Exercise_Library_V3 as well as Row 1 in flat sheets)
  let headerRowIdx = 0;
  const scanLimit = Math.min(15, rows.length);
  for (let r = 0; r < scanLimit; r++) {
    const joined = rows[r].map(function(c) { return String(c || '').trim().toLowerCase(); }).join(' | ');
    if (
      (joined.indexOf('mã bt') !== -1 || joined.indexOf('mã bài') !== -1 || joined.indexOf('code') !== -1) &&
      (joined.indexOf('tên bài') !== -1 || joined.indexOf('name') !== -1)
    ) {
      headerRowIdx = r;
      break;
    }
  }

  const headers = rows[headerRowIdx].map(function(h) { return String(h || '').trim().toLowerCase(); });
  const findCol = function(patterns, fallback) {
    for (let p = 0; p < patterns.length; p++) {
      for (let c = 0; c < headers.length; c++) {
        if (headers[c].indexOf(patterns[p]) !== -1) return c;
      }
    }
    return fallback;
  };

  const cCode = findCol(['mã bt', 'mã bài', 'code', 'mã'], 0);
  const cGroup = findCol(['phân nhóm', 'group', 'nhóm'], 1);
  const cName = findCol(['tên bài tập', 'tên bài', 'name'], 2);
  const cPrimary = findCol(['nhóm cơ chính', 'primary', 'cơ chính'], 3);
  const cSyn1 = findCol(['đồng vận 1', 'syn1', 'synergist 1', 'phụ 1'], 4);
  const cSyn2 = findCol(['đồng vận 2', 'syn2', 'synergist 2', 'phụ 2'], 5);
  const cProfile = findCol(['hồ sơ kháng lực', 'profile', 'hồ sơ'], 6);
  const cPhase = findCol(['phase áp dụng', 'phase', 'giai đoạn'], 7);
  const cGoal = findCol(['mục đích', 'goal', 'mục tiêu'], 8);
  const cAudience = findCol(['đối tượng', 'audience'], 9);
  const cBio = findCol(['cơ sinh học', 'bio', 'cơ sinh'], 10);
  const cCue = findCol(['cue kỹ thuật', 'cue', 'hướng dẫn'], 11);
  const cKw = findCol(['kw', 'keyword', 'từ khóa'], -1);

  const qNorm = String(query || '').trim().toLowerCase();
  const codePattern = /^(EX|MOB|CON|PLY|CUS)-\d+[a-z]?$/i;
  const out = [];

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    const name = String(row[cName] || '').trim();
    const code = String(row[cCode] || '').trim();
    if (!name && !code) continue;
    // Skip accidental banner/divider rows if header is below Row 1
    if (headerRowIdx > 0 && code && !codePattern.test(code)) continue;

    const item = {
      code: code || ('SHEET-' + r),
      group: String(row[cGroup] || '').trim(),
      name: name || code,
      primary: String(row[cPrimary] || '').trim(),
      syn1: String(row[cSyn1] || '').trim(),
      syn2: String(row[cSyn2] || '').trim(),
      profile: String(row[cProfile] || '').trim(),
      phase: String(row[cPhase] || '').trim(),
      goal: String(row[cGoal] || '').trim(),
      audience: String(row[cAudience] || '').trim(),
      bio: String(row[cBio] || '').trim(),
      cue: String(row[cCue] || '').trim(),
      kw: cKw >= 0 ? String(row[cKw] || '').trim() : '',
      source: 'sheet'
    };

    if (qNorm) {
      const hay = [
        item.code, item.group, item.name, item.primary, item.syn1,
        item.syn2, item.goal, item.audience, item.bio, item.cue, item.kw
      ].join(' ').toLowerCase();
      if (hay.indexOf(qNorm) === -1) continue;
    }
    out.push(item);
  }

  return { library: out, found: true, sourceSpreadsheetId: sourceSpreadsheetId };
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const activeSs = SpreadsheetApp.getActiveSpreadsheet();
    const action = String(params.action || 'SYNC_PULL').trim().toUpperCase();
    const targetSheetId = String(params.sheetId || '').trim();
    const ss = resolveTargetSpreadsheet(activeSs, targetSheetId);

    // Endpoint tải thư viện bài tập từ tab Thu_Vien_Bai_Tap
    if (action === 'GET_LIBRARY') {
      const libRes = scanExerciseLibrarySheet(ss, params.q || '');
      return jsonOutput({
        status: 'ok',
        bridgeVersion: BRIDGE_VERSION,
        library: libRes.library,
        found: libRes.found,
        count: libRes.library.length,
        updatedAt: new Date().toISOString()
      });
    }

    const forceSheet = params.source === 'macro_sheet';
    const clientId = normalizeClientId(params.client);
    const isLegacy = clientId === DEFAULT_CLIENT_ID;
    const programTab = String(params.programTab || '').trim();
    const targetTab = String(params.targetTab || '').trim();

    let parsedState = null;
    let updatedAt = '';

    if (isLegacy) {
      const legacy = readLegacyAppState(ss);
      if (!forceSheet && legacy.state) parsedState = legacy.state;
      updatedAt = legacy.updatedAt || '';
    } else {
      const stored = readClientState(ss, clientId);
      if (!forceSheet && stored) parsedState = stored.state;
      updatedAt = stored ? stored.updatedAt : '';
    }

    const nutritionSnap = readNutritionSnapshot(ss, clientId);

    // Bé Mi: tự dò tab Macro 3 / Target load như cũ. Khách khác: chỉ quét tab được chỉ định rõ.
    let scanResult = { weeks: [], stats: { sheetFound: false, skipped: true } };
    if (isLegacy || programTab) scanResult = scanMacro3Sheet(ss, programTab);
    let targetLoadScan = null;
    if (isLegacy || targetTab) targetLoadScan = scanTargetLoadSheet(ss, targetTab);

    return jsonOutput({
      status: 'ok',
      bridgeVersion: BRIDGE_VERSION,
      multiClient: true,
      clientId: clientId,
      appState: parsedState,
      nutritionConfig: nutritionSnap ? nutritionSnap.config : null,
      nutritionLogs: nutritionSnap ? nutritionSnap.logs : null,
      macroWeeks: scanResult.weeks,
      scannedAnchors: targetLoadScan ? targetLoadScan.anchors : null,
      e1rmHistory: targetLoadScan ? targetLoadScan.history : [],
      scanStats: scanResult.stats,
      updatedAt: updatedAt || new Date().toLocaleString('vi-VN')
    });
  } catch (err) {
    return jsonOutput({ status: 'error', bridgeVersion: BRIDGE_VERSION, message: err.toString() });
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('Không nhận được dữ liệu postData từ ứng dụng.');
    }

    const payload = JSON.parse(e.postData.contents);
    const activeSs = SpreadsheetApp.getActiveSpreadsheet();
    const action = String(payload.action || 'BATCH_SYNC').trim().toUpperCase();

    // Auth Login đối chiếu trực tiếp tab Users_Auth trên Spreadsheet gốc
    if (action === 'AUTH_LOGIN') {
      return handleAuthLogin(activeSs, payload);
    }

    // Kiểm tra token nếu có gửi kèm (không chặn legacy payload không gửi token)
    let authClaims = null;
    if (payload.token) {
      authClaims = verifyAuthToken(payload.token);
      if (!authClaims) {
        return jsonOutput({ status: 'error', bridgeVersion: BRIDGE_VERSION, message: 'Session expired. Please sign in again.' });
      }
    }

    const sheetIdToOpen = payload.client_sheet_id || (authClaims && authClaims.client_sheet_id) || '';
    const ss = resolveTargetSpreadsheet(activeSs, sheetIdToOpen);
    const clientId = normalizeClientId(payload.clientId);
    const clientLabel = payload.clientName || clientId;
    const isLegacy = clientId === DEFAULT_CLIENT_ID;

    if (payload.appState) {
      if (isLegacy) {
        saveFullAppState(ss, payload.appState);
      } else {
        saveClientState(ss, clientId, clientLabel, payload.appState);
      }
    }

    if (payload.flatLogs && Array.isArray(payload.flatLogs) && payload.flatLogs.length > 0) {
      const logSheetName = isLegacy ? 'App_Workout_Logs' : clientLogSheetName(clientId, clientLabel);
      logWorkoutSets(ss, payload.flatLogs, logSheetName);
    }

    if (payload.nutritionConfig || payload.nutritionLogs) {
      saveNutritionSnapshot(ss, clientId, clientLabel, payload.nutritionConfig || null, payload.nutritionLogs || null);
    }

    if (payload.mealPlanCells && Array.isArray(payload.mealPlanCells) && payload.mealPlanCells.length > 0) {
      const mealTab = isLegacy ? MEAL_PLAN_SHEET : ('Meal_Plan - ' + safeTabSuffix(clientLabel, clientId));
      writeMealPlanCells(ss, mealTab, payload.mealPlanCells);
    }

    if (payload.nutritionLogs && typeof payload.nutritionLogs === 'object') {
      const nLogTab = isLegacy ? NUTRITION_LOGS_SHEET : ('Nutrition - ' + safeTabSuffix(clientLabel, clientId));
      writeNutritionLogsSheet(ss, nLogTab, payload.nutritionLogs);
    }

    return jsonOutput({
      status: 'ok',
      bridgeVersion: BRIDGE_VERSION,
      action: action,
      clientId: clientId,
      syncedCount: Array.isArray(payload.pendingQueue) ? payload.pendingQueue.length : 0,
      syncedAt: new Date().toISOString(),
      message: action === 'EXPORT_REPORT' ? 'Report exported to Google Sheets' : 'Batch synced successfully'
    });
  } catch (err) {
    return jsonOutput({ status: 'error', bridgeVersion: BRIDGE_VERSION, message: err.toString() });
  }
}

function safeTabSuffix(name, fallback) {
  const base = String(name || fallback || 'Client').replace(/[\[\]\*\?\/\\:]/g, ' ').trim().substring(0, 50);
  return base || 'Client';
}

function readLegacyAppState(ss) {
  const dbSheet = getOrCreateSheet(ss, 'App_State_DB');
  const updatedAt = dbSheet.getRange('B1').getValue() || '';
  const chunkCount = parseInt(dbSheet.getRange('D1').getValue(), 10) || 0;
  if (chunkCount > 0) {
    const chunks = dbSheet.getRange(1, 5, 1, chunkCount).getValues()[0];
    const joined = chunks.map(function(c) { return String(c || ''); }).join('');
    if (joined.trim()) return { state: JSON.parse(joined), updatedAt: updatedAt };
  }
  const rawJson = dbSheet.getRange('A1').getValue();
  if (rawJson && typeof rawJson === 'string' && rawJson.trim() !== '') {
    return { state: JSON.parse(rawJson), updatedAt: updatedAt };
  }
  return { state: null, updatedAt: updatedAt };
}

function saveFullAppState(ss, appStateObj) {
  const dbSheet = getOrCreateSheet(ss, 'App_State_DB');
  const json = JSON.stringify(appStateObj);
  const ts = new Date().toLocaleString('vi-VN');
  if (json.length <= CELL_CHUNK_SIZE) {
    dbSheet.getRange('A1').setValue(json);
    dbSheet.getRange('B1').setValue(ts);
    dbSheet.getRange('D1').setValue(0);
    return;
  }
  const chunks = [];
  for (let i = 0; i < json.length; i += CELL_CHUNK_SIZE) {
    chunks.push(json.substring(i, i + CELL_CHUNK_SIZE));
  }
  const lastCol = dbSheet.getLastColumn();
  if (lastCol >= 5) dbSheet.getRange(1, 5, 1, lastCol - 4).clearContent();
  dbSheet.getRange('A1').setValue('');
  dbSheet.getRange('B1').setValue(ts);
  dbSheet.getRange('D1').setValue(chunks.length);
  dbSheet.getRange(1, 5, 1, chunks.length).setNumberFormat('@').setValues([chunks]);
}

function getNutritionDbSheet(ss) {
  const sheet = getOrCreateSheet(ss, NUTRITION_DB_SHEET);
  if (sheet.getLastRow() < 1) {
    sheet.getRange(1, 1, 1, 5).setValues([['Client ID', 'Name', 'Updated At', 'Chunks', 'JSON Payload']]).setFontWeight('bold');
  }
  return sheet;
}

function readNutritionSnapshot(ss, clientId) {
  try {
    const sheet = ss.getSheetByName(NUTRITION_DB_SHEET);
    if (!sheet) return null;
    const row = findClientRow(sheet, clientId);
    if (row === -1) return null;
    const chunkCount = parseInt(sheet.getRange(row, 4).getValue(), 10) || 0;
    if (chunkCount <= 0) return null;
    const chunks = sheet.getRange(row, 5, 1, chunkCount).getValues()[0];
    const raw = chunks.map(function(c) { return String(c || ''); }).join('');
    return raw.trim() ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveNutritionSnapshot(ss, clientId, clientName, configObj, logsObj) {
  const sheet = getNutritionDbSheet(ss);
  let row = findClientRow(sheet, clientId);
  if (row === -1) row = Math.max(2, sheet.getLastRow() + 1);
  const existing = readNutritionSnapshot(ss, clientId) || {};
  const merged = {
    config: configObj || existing.config || null,
    logs: logsObj || existing.logs || {}
  };
  const json = JSON.stringify(merged);
  const chunks = [];
  for (let i = 0; i < json.length; i += CELL_CHUNK_SIZE) chunks.push(json.substring(i, i + CELL_CHUNK_SIZE));
  if (chunks.length === 0) chunks.push('{}');
  const lastCol = sheet.getLastColumn();
  if (lastCol >= 5) sheet.getRange(row, 5, 1, lastCol - 4).clearContent();
  sheet.getRange(row, 1, 1, 4).setValues([[clientId, clientName || clientId, new Date().toISOString(), chunks.length]]);
  sheet.getRange(row, 5, 1, chunks.length).setNumberFormat('@').setValues([chunks]);
}

function writeMealPlanCells(ss, tabName, cells) {
  const sheet = getOrCreateSheet(ss, tabName || MEAL_PLAN_SHEET);
  sheet.clearContents();
  cells.forEach(function(cell) {
    if (!cell || !cell.rangeA1) return;
    const parts = String(cell.rangeA1).split('!');
    const a1 = parts.length > 1 ? parts[1] : parts[0];
    sheet.getRange(a1).setValue(String(cell.value == null ? '' : cell.value));
  });
}

function writeNutritionLogsSheet(ss, tabName, logsMap) {
  const sheet = getOrCreateSheet(ss, tabName || NUTRITION_LOGS_SHEET);
  sheet.clearContents();
  const headers = ['Date', 'Water (ml)', 'Steps', 'Completed Meals', 'Swapped Medium-Fat Meals', 'Updated At'];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  const dates = Object.keys(logsMap || {}).sort();
  if (dates.length === 0) return;
  const rows = dates.map(function(dKey) {
    const entry = logsMap[dKey] || {};
    const meals = entry.meals || {};
    const mealKeys = Object.keys(meals);
    const doneMeals = mealKeys.filter(function(k) { return meals[k] && meals[k].done; });
    const swappedMeals = mealKeys.filter(function(k) { return meals[k] && meals[k].swapMediumFat; });
    return [
      dKey,
      Number(entry.waterMl) || 0,
      Number(entry.steps) || 0,
      doneMeals.join(', '),
      swappedMeals.join(', '),
      entry.updatedAt || ''
    ];
  });
  sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

/**
 * App_Clients_DB: A = clientId, B = tên khách, C = cập nhật lúc, D = số mảnh JSON, E.. = các mảnh JSON
 */
function findClientRow(dbSheet, clientId) {
  const lastRow = dbSheet.getLastRow();
  if (lastRow < 2) return -1;
  const ids = dbSheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === clientId) return i + 2;
  }
  return -1;
}

function getClientsDbSheet(ss) {
  const sheet = getOrCreateSheet(ss, CLIENTS_DB_SHEET);
  if (sheet.getLastRow() < 1) {
    sheet.getRange(1, 1, 1, 5).setValues([['Mã khách', 'Tên khách', 'Cập nhật lúc', 'Số mảnh JSON', 'Dữ liệu JSON (chia nhỏ)']]).setFontWeight('bold');
  }
  return sheet;
}

function readClientState(ss, clientId) {
  const dbSheet = getClientsDbSheet(ss);
  const row = findClientRow(dbSheet, clientId);
  if (row === -1) return null;
  const chunkCount = parseInt(dbSheet.getRange(row, 4).getValue(), 10) || 0;
  if (chunkCount <= 0) return null;
  const chunks = dbSheet.getRange(row, 5, 1, chunkCount).getValues()[0];
  const raw = chunks.map(function(c) { return String(c || ''); }).join('');
  if (!raw.trim()) return null;
  return { state: JSON.parse(raw), updatedAt: dbSheet.getRange(row, 3).getValue() || '' };
}

function saveClientState(ss, clientId, clientName, appStateObj) {
  const dbSheet = getClientsDbSheet(ss);
  let row = findClientRow(dbSheet, clientId);
  if (row === -1) row = Math.max(2, dbSheet.getLastRow() + 1);

  const json = JSON.stringify(appStateObj);
  const chunks = [];
  for (let i = 0; i < json.length; i += CELL_CHUNK_SIZE) chunks.push(json.substring(i, i + CELL_CHUNK_SIZE));
  if (chunks.length === 0) chunks.push('');

  // Xóa các mảnh cũ (nếu lần trước dài hơn) rồi ghi mới
  const lastCol = dbSheet.getLastColumn();
  if (lastCol >= 5) dbSheet.getRange(row, 5, 1, lastCol - 4).clearContent();
  dbSheet.getRange(row, 1, 1, 4).setValues([[clientId, clientName, new Date().toLocaleString('vi-VN'), chunks.length]]);
  dbSheet.getRange(row, 5, 1, chunks.length).setNumberFormat('@').setValues([chunks]);
}

function clientLogSheetName(clientId, clientName) {
  const base = String(clientName || clientId).replace(/[\[\]\*\?\/\\:]/g, ' ').trim().substring(0, 60);
  return 'Logs - ' + (base || clientId);
}

function logWorkoutSets(ss, flatLogs, sheetName) {
  const logSheet = getOrCreateSheet(ss, sheetName || 'App_Workout_Logs');
  logSheet.clearContents();

  const headers = [
    'Tuần / Block', 'Thứ & Ngày', 'Buổi tập', 'Bài tập', 'Nhóm cơ',
    'Set', 'Tạ (kg)', 'Đơn vị', 'Reps thực tế', 'RPE', 'Nguồn bài', 'Ghi chú'
  ];
  logSheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');

  const rows = flatLogs.map(function(item) {
    return [
      item.week || '',
      item.day || '',
      item.sessionTitle || '',
      item.exercise || '',
      item.target || '',
      item.set || '',
      item.load || '',
      item.unit || '',
      item.reps || '',
      item.rpe || '',
      item.addedByMi || '',
      item.note || ''
    ];
  });

  logSheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

/**
 * Quét thông minh tab "Macro 3 - 2026" / "Macro 3 2026" (hỗ trợ đầy đủ Thứ 2 -> Thứ 7 và cụm 3 cột cuối bảng)
 */
function scanMacro3Sheet(ss, tabName) {
  const explicitTab = String(tabName || '').trim();
  const sheet = explicitTab
    ? ss.getSheetByName(explicitTab)
    : (ss.getSheetByName('Macro 3 - 2026') ||
       ss.getSheetByName('Macro 3 2026') ||
       ss.getSheets().find(function(s) {
         const n = s.getName().toLowerCase();
         return n.indexOf('macro 3') !== -1 || n.indexOf('macro3') !== -1;
       }));

  if (!sheet) {
    return { weeks: [], stats: { sheetFound: false, error: 'Không tìm thấy tab ' + (explicitTab || 'Macro 3 - 2026') } };
  }

  const ssTimeZone = (ss && typeof ss.getSpreadsheetTimeZone === 'function') ? ss.getSpreadsheetTimeZone() : '';
  const sheetYearMatch = String(sheet.getName() || '').match(/\b(20\d{2})\b/);
  const sheetYearHint = sheetYearMatch ? parseInt(sheetYearMatch[1], 10) : new Date().getFullYear();

  const range = sheet.getDataRange();
  const data = range.getDisplayValues();
  const rawValues = range.getValues();
  if (!data || data.length < 2) {
    return { weeks: [], stats: { sheetFound: true, sheetName: sheet.getName(), validExercises: 0 } };
  }

  const schemeColHits = {};
  const headerSchemeCols = {};
  const excludedCols = {};
  const schemeHeaderRegex = /^(sets?\s*[\/x×*]\s*reps?(\s*&\s*load)?)$/i;
  const nonSchemeHeaderRegex = /^(coach\s*note|note|ghi\s*chú|target|nhóm\s*cơ|load|tạ|rpe\s*\/\s*rir|rpe|rir|intensity)$/i;

  for (let r = 0; r < data.length; r++) {
    for (let c = 0; c < data[r].length; c++) {
      const val = (data[r][c] || '').trim();
      if (!val) continue;
      if (schemeHeaderRegex.test(val)) {
        headerSchemeCols[c] = true;
      } else if (nonSchemeHeaderRegex.test(val)) {
        excludedCols[c] = true;
      } else if (parseSchemeCell(val)) {
        schemeColHits[c] = (schemeColHits[c] || 0) + 1;
      }
    }
  }

  const candidateCols = Object.keys(schemeColHits)
    .concat(Object.keys(headerSchemeCols))
    .map(function(k) { return parseInt(k, 10); })
    .filter(function(c, idx, arr) { return arr.indexOf(c) === idx && c >= 1; })
    .sort(function(a, b) { return a - b; });

  const dayAnchorCols = [];
  candidateCols.forEach(function(c) {
    if (excludedCols[c] && !headerSchemeCols[c]) return;
    const isStrongScheme = !!headerSchemeCols[c] || (schemeColHits[c] || 0) >= 3;
    if (!isStrongScheme) return;

    const lastAccepted = dayAnchorCols.length > 0 ? dayAnchorCols[dayAnchorCols.length - 1] : -99;
    // Bỏ qua các cột LOAD/TARGET/COACH NOTE nằm ngay sau cột SET/REP vừa nhận (khoảng cách <= 4),
    // trừ khi cột đó có tiêu đề chính thức là SET/REP (hỗ trợ cụm 3 cột cuối bảng).
    if (!headerSchemeCols[c] && (c - lastAccepted) <= 4) return;
    if (headerSchemeCols[c] && (c - lastAccepted) <= 2) return;

    dayAnchorCols.push(c);
  });

  if (dayAnchorCols.length === 0) {
    return { weeks: [], stats: { sheetFound: true, error: 'Không tìm thấy cột Sets x Reps hợp lệ.' } };
  }

  const weekBannerRegex = /(week\s*\d+|tuần\s*\d+|block\s*\d+|\d{1,2}\/\d{1,2}\s*[-–]\s*\d{1,2}\/\d{1,2})/i;
  const weekSegments = [];
  let currentSeg = {
    rawBanner: 'WEEK 1 / BLOCK 1 (ACCUMULATION)',
    startRow: 0,
    endRow: data.length - 1
  };

  for (let r = 0; r < data.length; r++) {
    const rowBanner = findWeekBannerInRow(data[r], weekBannerRegex);
    if (rowBanner) {
      if (r > currentSeg.startRow) {
        currentSeg.endRow = r - 1;
        weekSegments.push(currentSeg);
      }
      currentSeg = {
        rawBanner: rowBanner,
        startRow: r + 1,
        endRow: data.length - 1
      };
    }
  }
  weekSegments.push(currentSeg);

  const blacklistPattern = /^(tổng|total|volume|ghi chú|coach note|coach:|note|tuần|week|block|macro|target|nhóm cơ|bài tập|exercise[\s_]*name|exercise|sets?|reps?|set\/rep|set\s*x\s*rep|load|tạ|rpe|rir|main workout|rest|nghỉ|lưu ý|mục tiêu|inbody|nguyên tắc|lịch conditioning|#ref!|#value!|#n\/a|err)/i;
  const muscleLabelBlacklist = /^(glute(\s*&\s*hams)?|upper\s*glute|quads?|lat(\s*&\s*back)?|back\s*&\s*rhomboi[dr]|mid\s*back(\s*&\s*traps)?|chest(\s*&\s*shoulder)?|rear\s*delt(\s*&\s*upper\s*back)?|abs(\s*&\s*hip\s*flexor)?)$/i;
  const sectionSubHeaderRegex = /^(warm[\s-]*up|main\s*workout|cool[\s-]*down|activation|mobility|recovery|finisher|accessory|superset(\s*[a-z0-9]+)?|circuit(\s*[a-z0-9]+)?|exercise[\s_]*name)$/i;
  const titleSkipRegex = /^(coach\s*:|sets?\s*[\/x×*]\s*reps?|target|nhóm\s*cơ|load|tạ|rpe|rir|note|ghi\s*chú|exercise[\s_]*name)/i;

  // Kiểm tra quy ước ngày trên toàn sheet (Google Sheets US thường hiển thị M/D như 11/30, 12/7..12/11)
  const globalMonthFirst = detectSheetMonthFirst(data);

  const weeks = [];
  let totalValidExercises = 0;
  let skippedNoiseRows = 0;

  weekSegments.forEach(function(seg, wIdx) {
    const parsedMeta = parseBlockAndWeek(seg.rawBanner, wIdx + 1, sheetYearHint);
    const segMonthFirst = detectSegmentMonthFirst(data, seg, dayAnchorCols, globalMonthFirst);
    const sessions = [];

    dayAnchorCols.forEach(function(schemeCol, dIdx) {
      const nameCol = schemeCol - 1;
      const nextNameCol = dIdx + 1 < dayAnchorCols.length ? (dayAnchorCols[dIdx + 1] - 1) : 9999;
      const colOffsets = detectDayColumnOffsets(data, seg, schemeCol, nextNameCol, schemeHeaderRegex);
      const loadCol = colOffsets.loadCol;
      const targetCol = colOffsets.targetCol;
      const rpeCol = colOffsets.rpeCol;
      const noteCol = colOffsets.noteCol;

      let detectedSessionTitle = '';
      let detectedDateStr = '';
      let detectedDateVal = null;
      let detectedExplicitWeekday = null;
      let detectedCardio = '';
      let detectedFocusHint = '';
      let currentBlockTitle = '';
      let currentBlockDate = '';
      let currentBlockDateVal = null;
      let currentBlockExplicitWeekday = null;
      let currentBlockCardio = '';
      let currentSection = 'MAIN';
      let currentBlockExercises = [];

      function flushVerticalSubSession(subIdx) {
        if (currentBlockExercises.length === 0) return;
        const resolvedDay = resolveDayOfWeekInfo(
          currentBlockDate || detectedDateStr,
          dIdx,
          currentBlockDateVal || detectedDateVal,
          segMonthFirst,
          parsedMeta,
          currentBlockExplicitWeekday !== null ? currentBlockExplicitWeekday : detectedExplicitWeekday,
          ssTimeZone
        );
        const dayChipLabel = resolvedDay.formattedDate
          ? (resolvedDay.dayName + ' (' + resolvedDay.formattedDate + ')')
          : resolvedDay.dayName;
        const fullDateHeader = (resolvedDay.formattedDate
          ? (resolvedDay.dayName + ', ' + resolvedDay.formattedDate)
          : resolvedDay.dayName) + ' • ' + parsedMeta.shortBlockWeek;
        const sessionTitle = currentBlockTitle || detectedSessionTitle || inferSessionTitle(currentBlockExercises);
        const focusLine = parsedMeta.blockLabel + ' • ' + parsedMeta.phaseFocus + (detectedFocusHint ? ' • ' + detectedFocusHint : '');

        sessions.push({
          id: 'S_M3_' + wIdx + '_' + dIdx + '_' + subIdx,
          dayOrder: resolvedDay.dayOrder,
          dayShort: dayChipLabel,
          isoDate: resolvedDay.isoDate || '',
          dateLabel: fullDateHeader,
          title: sessionTitle,
          focus: focusLine,
          cardio: currentBlockCardio || detectedCardio || 'Giãn cơ cuối buổi 10 phút',
          cardioDone: false,
          exercises: currentBlockExercises
        });

        currentBlockExercises = [];
        currentBlockTitle = '';
        currentBlockDate = '';
        currentBlockDateVal = null;
        currentBlockExplicitWeekday = null;
        currentBlockCardio = '';
        currentSection = 'MAIN';
      }

      if (seg.startRow === 0 && data[0] && nameCol < data[0].length) {
        const topCell = (data[0][nameCol] || '').trim();
        const topRaw = rawValues[0] ? rawValues[0][nameCol] : null;
        const topParsed = parseDayDateCell(topCell, topRaw);
        if (topParsed) {
          detectedDateStr = topParsed.dateStr;
          detectedDateVal = topParsed.dateObj;
          detectedExplicitWeekday = topParsed.explicitWeekdayIdx;
          currentBlockDate = topParsed.dateStr;
          currentBlockDateVal = topParsed.dateObj;
          currentBlockExplicitWeekday = topParsed.explicitWeekdayIdx;
        }
      }

      let subSessionCounter = 0;

      for (let r = seg.startRow; r <= seg.endRow; r++) {
        const row = data[r] || [];
        const rawRow = rawValues[r] || [];
        const rawName = nameCol < row.length ? (row[nameCol] || '').trim() : '';
        const rawNameVal = nameCol < rawRow.length ? rawRow[nameCol] : null;
        const rawScheme = schemeCol < row.length ? (row[schemeCol] || '').trim() : '';
        const rawLoad = loadCol >= 0 && loadCol < row.length ? (row[loadCol] || '').trim() : '';
        const rawTarget = targetCol >= 0 && targetCol < row.length ? (row[targetCol] || '').trim() : '';
        const rawRpe = rpeCol >= 0 && rpeCol < row.length ? (row[rpeCol] || '').trim() : '';
        const rawNote = noteCol >= 0 && noteCol < row.length ? (row[noteCol] || '').trim() : '';

        if (!rawName && !rawScheme) continue;

        const schemeInfo = parseSchemeCell(rawScheme);
        const dayDateParsed = !schemeInfo ? parseDayDateCell(rawName, rawNameVal) : null;
        if (dayDateParsed) {
          if (currentBlockExercises.length > 0) {
            flushVerticalSubSession(subSessionCounter++);
          }
          detectedDateStr = dayDateParsed.dateStr;
          detectedDateVal = dayDateParsed.dateObj;
          detectedExplicitWeekday = dayDateParsed.explicitWeekdayIdx;
          currentBlockDate = dayDateParsed.dateStr;
          currentBlockDateVal = dayDateParsed.dateObj;
          currentBlockExplicitWeekday = dayDateParsed.explicitWeekdayIdx;

          // Check adjacent columns on the same row for session title (e.g. MACRO 1 2027: "T2 21/12 | | LOWER STRENGTH & POSTERIOR")
          const titleScanEnd = Math.min(row.length - 1, nextNameCol - 1, schemeCol + 4);
          for (let tc = schemeCol; tc <= titleScanEnd; tc++) {
            const tv = (row[tc] || '').trim();
            if (!tv || tv.length > 55) continue;
            if (titleSkipRegex.test(tv) || parseDayDateCell(tv, null) || parseSchemeCell(tv)) continue;
            if (/^\d+(\.\d+)?$/.test(tv)) continue;
            detectedSessionTitle = tv.toUpperCase();
            currentBlockTitle = tv.toUpperCase();
            break;
          }
          continue;
        }

        if (/^cardio/i.test(rawName)) {
          const cardioVal = rawScheme || rawNote || rawLoad || 'Cardio cuối buổi 15 phút';
          detectedCardio = cardioVal;
          currentBlockCardio = cardioVal;
          continue;
        }

        if (!schemeInfo) {
          if (rawName && sectionSubHeaderRegex.test(rawName)) {
            if (/^(warm[\s-]*up|cool[\s-]*down|activation|mobility|recovery)/i.test(rawName)) {
              currentSection = 'MOBILITY';
            } else if (/^(main\s*workout|finisher|accessory|superset|circuit)/i.test(rawName)) {
              currentSection = 'MAIN';
            }
            continue;
          }

          // Row like "GLUTE - DEADLIFT | SET/REP | LOAD | TARGET | COACH NOTE"
          if (rawName && schemeHeaderRegex.test(rawScheme) && !blacklistPattern.test(rawName) && !muscleLabelBlacklist.test(rawName) && rawName.length <= 55) {
            if (currentBlockExercises.length > 0 && !currentBlockDate) {
              flushVerticalSubSession(subSessionCounter++);
            }
            if (!detectedSessionTitle) detectedSessionTitle = rawName.toUpperCase();
            currentBlockTitle = rawName.toUpperCase();
            continue;
          }

          const isHeaderNoise = blacklistPattern.test(rawName) || muscleLabelBlacklist.test(rawName);
          if (rawName && !isHeaderNoise && rawName.length <= 55 && !/^\d+(\.\d+)?$/.test(rawName) && !/[|•]/.test(rawName)) {
            if (currentBlockExercises.length > 0 && !currentBlockDate) {
              flushVerticalSubSession(subSessionCounter++);
            }
            if (!detectedSessionTitle) detectedSessionTitle = rawName.toUpperCase();
            currentBlockTitle = rawName.toUpperCase();
          } else if (rawName) {
            skippedNoiseRows++;
          }
          continue;
        }

        if (!rawName || rawName.length < 2 || blacklistPattern.test(rawName) || muscleLabelBlacklist.test(rawName) || /^\d+(\.\d+)?$/.test(rawName)) {
          skippedNoiseRows++;
          continue;
        }

        const sets = schemeInfo.sets;
        const reps = schemeInfo.reps;
        const plusSet = schemeInfo.plusSet;

        if (sets < 1 || sets > 15 || reps < 1 || reps > 120) {
          skippedNoiseRows++;
          continue;
        }

        const parsedLoad = parseSmartLoad(rawLoad);
        const cleanName = rawName.replace(/\/$/, '').trim().toUpperCase();
        const safeTarget = (rawTarget && rawTarget.length <= 32 && !parseDayDateCell(rawTarget, null) && !parseSchemeCell(rawTarget))
          ? rawTarget
          : '';
        const isMobility = (currentSection === 'MOBILITY') || /^(mobility|activation|recovery|warm[\s-]*up|cool[\s-]*down|stretch)/i.test(safeTarget);
        const targetMuscle = isMobility ? 'MOBILITY' : detectMuscleGroup(cleanName, safeTarget);
        const restSec = isMobility ? 30 : inferRestSeconds(cleanName, sets, reps);

        let defaultSetRpe = isMobility ? 6.0 : 8.0;
        const safeNote = (rawNote && rawNote.length <= 160 && !parseDayDateCell(rawNote, null) && !parseSchemeCell(rawNote))
          ? rawNote
          : '';
        const rpeSource = rawRpe ? (rawRpe + ' ' + safeNote) : safeNote;
        const rpeNoteMatch = rpeSource.match(/RPE\s*(\d+(?:\.\d+)?)/i);
        const rirNoteMatch = rpeSource.match(/RIR\s*(\d+(?:\.\d+)?(?:[-–]\d+(?:\.\d+)?)?)/i) || rpeSource.match(/(\d+(?:[-–]\d+)?)\s*RIR/i);
        if (rpeNoteMatch) {
          defaultSetRpe = Math.min(10, Math.max(5, parseFloat(rpeNoteMatch[1])));
          if (!detectedFocusHint) detectedFocusHint = 'Target RPE ' + rpeNoteMatch[1];
        } else if (rirNoteMatch) {
          const rirNum = parseFloat(rirNoteMatch[1]);
          if (!isNaN(rirNum)) defaultSetRpe = Math.min(10, Math.max(5, 10 - rirNum));
          if (!detectedFocusHint) detectedFocusHint = 'Target ' + rirNoteMatch[1] + ' RIR';
        }

        const logs = [];
        for (let i = 1; i <= sets; i++) {
          logs.push({ set: i, load: parsedLoad.load, reps: reps, rpe: defaultSetRpe, done: false });
        }

        let cleanNote = blacklistPattern.test(safeNote) ? '' : safeNote;
        if (/^[xX\-–—]+$/.test(cleanNote)) cleanNote = '';
        const noteParts = [];
        if (schemeInfo.notePrefix) noteParts.push(schemeInfo.notePrefix);
        if (parsedLoad.loadNote && cleanNote.toLowerCase().indexOf(parsedLoad.loadNote.toLowerCase()) === -1) {
          noteParts.push(parsedLoad.loadNote);
        }
        if (cleanNote) noteParts.push(cleanNote);
        const finalNote = noteParts.join(' • ');

        currentBlockExercises.push({
          id: 'EX_M3_' + wIdx + '_' + dIdx + '_' + subSessionCounter + '_' + currentBlockExercises.length,
          name: cleanName,
          target: targetMuscle,
          isMobility: isMobility,
          sets: sets,
          reps: reps,
          plusSet: plusSet,
          load: parsedLoad.load,
          unit: parsedLoad.unit,
          rest: restSec,
          note: finalNote,
          traineeNote: '',
          addedByMi: false,
          logs: logs
        });

        totalValidExercises++;
      }

      if (currentBlockExercises.length > 0) {
        flushVerticalSubSession(subSessionCounter++);
      }
    });

    if (sessions.length > 0) {
      sessions.sort(function(a, b) {
        return (a.dayOrder || 99) - (b.dayOrder || 99);
      });

      weeks.push({
        id: 'MACRO3_B' + parsedMeta.blockNum + '_W' + parsedMeta.weekNum + '_' + wIdx,
        blockName: parsedMeta.blockLabel,
        weekNumber: parsedMeta.weekNum,
        label: parsedMeta.fullLabel,
        targetGluteSets: Math.min(34, 24 + (parsedMeta.weekNum - 1) * 2),
        targetBackSets: Math.min(26, 16 + (parsedMeta.weekNum - 1) * 2),
        sessions: sessions
      });
    }
  });

  return {
    weeks: weeks,
    stats: {
      sheetFound: true,
      sheetName: sheet.getName(),
      weeksDetected: weeks.length,
      validExercises: totalValidExercises,
      skippedNoiseRows: skippedNoiseRows
    }
  };
}

function parseSchemeCell(rawScheme) {
  const s = String(rawScheme || '').trim();
  if (!s) return null;
  const totalMatch = s.match(/^(\d+)\s*TOTAL$/i);
  if (totalMatch) {
    const total = parseInt(totalMatch[1], 10);
    return {
      sets: 3,
      reps: Math.max(1, Math.round(total / 3)),
      plusSet: true,
      notePrefix: s.toUpperCase()
    };
  }
  const m = s.match(/^(\d+)\s*[xX×*]\s*(\d+)(?:\s*[-–]\s*(\d+))?(\+?)(?:\s*([a-zA-ZÀ-ỹ\/]{1,14}(?:\s+[a-zA-ZÀ-ỹ\/]{1,8})?))?$/i);
  if (!m) return null;
  const sets = parseInt(m[1], 10);
  const reps = parseInt(m[2], 10);
  const maxReps = m[3] ? parseInt(m[3], 10) : null;
  const plusSet = m[4] === '+';
  const suffix = (m[5] || '').trim();
  let notePrefix = '';
  if (maxReps && suffix) notePrefix = reps + '–' + maxReps + suffix;
  else if (maxReps) notePrefix = reps + '–' + maxReps + ' reps';
  else if (suffix) notePrefix = reps + suffix;
  return {
    sets: sets,
    reps: reps,
    plusSet: plusSet,
    notePrefix: notePrefix
  };
}

function detectDayColumnOffsets(data, seg, schemeCol, nextNameCol, schemeHeaderRegex) {
  const fallback = {
    loadCol: schemeCol + 1,
    targetCol: schemeCol + 2,
    rpeCol: -1,
    noteCol: schemeCol + 3
  };
  const scanEnd = Math.min(seg.endRow, seg.startRow + 6);
  let headerRow = null;
  for (let r = seg.startRow; r <= scanEnd; r++) {
    const row = data[r] || [];
    if (schemeHeaderRegex.test((row[schemeCol] || '').trim())) {
      headerRow = row;
      break;
    }
  }
  if (!headerRow) {
    for (let r = 0; r < Math.min(data.length, 6); r++) {
      const row = data[r] || [];
      if (schemeHeaderRegex.test((row[schemeCol] || '').trim())) {
        headerRow = row;
        break;
      }
    }
  }
  if (!headerRow) return fallback;

  let loadCol = -1;
  let targetCol = -1;
  let rpeCol = -1;
  let noteCol = -1;
  const colEnd = Math.min(headerRow.length - 1, nextNameCol - 1, schemeCol + 5);
  for (let c = schemeCol + 1; c <= colEnd; c++) {
    const h = (headerRow[c] || '').trim();
    if (!h) continue;
    if (targetCol < 0 && /^(target|nhóm\s*cơ|muscle)/i.test(h)) targetCol = c;
    else if (loadCol < 0 && /^(load|tạ|weight)/i.test(h)) loadCol = c;
    else if (rpeCol < 0 && /^(rpe\s*\/\s*rir|rpe|rir|intensity)/i.test(h)) rpeCol = c;
    else if (noteCol < 0 && /^(coach\s*note|note|ghi\s*chú)/i.test(h)) noteCol = c;
  }

  if (loadCol < 0 && targetCol < 0 && rpeCol < 0 && noteCol < 0) return fallback;
  return {
    loadCol: loadCol >= 0 ? loadCol : fallback.loadCol,
    targetCol: targetCol >= 0 ? targetCol : fallback.targetCol,
    rpeCol: rpeCol,
    noteCol: noteCol >= 0 ? noteCol : fallback.noteCol
  };
}

function parseWeekdayTokenToIdx(token) {
  const t = String(token || '').trim().toLowerCase();
  const numM = t.match(/^(?:thứ\s*|t)([2-7])$/);
  if (numM) return parseInt(numM[1], 10) - 2;
  if (/^(chủ\s*nhật|cn|sun(?:day)?)$/.test(t)) return 6;
  if (/^mon(?:day)?$/.test(t)) return 0;
  if (/^tue(?:sday)?$/.test(t)) return 1;
  if (/^wed(?:nesday)?$/.test(t)) return 2;
  if (/^thu(?:rsday)?$/.test(t)) return 3;
  if (/^fri(?:day)?$/.test(t)) return 4;
  if (/^sat(?:urday)?$/.test(t)) return 5;
  return null;
}

function parseDayDateCell(cellText, rawVal) {
  if (isValidDateObj(rawVal)) {
    return { explicitWeekdayIdx: null, dateStr: String(cellText || '').trim(), dateObj: rawVal };
  }
  const s = String(cellText || '').trim();
  if (!s) return null;

  const pureDateRegex = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?)$/;
  if (pureDateRegex.test(s)) {
    return { explicitWeekdayIdx: null, dateStr: s, dateObj: null };
  }

  const prefixedMatch = s.match(/^(thứ\s*[2-7]|t[2-7]|chủ\s*nhật|cn|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?:\s*[-–:,]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}(?:[-/]\d{2,4})?))?$/i);
  if (prefixedMatch) {
    const idx = parseWeekdayTokenToIdx(prefixedMatch[1]);
    if (idx !== null) {
      return {
        explicitWeekdayIdx: idx,
        dateStr: prefixedMatch[2] ? prefixedMatch[2].trim() : '',
        dateObj: null
      };
    }
  }
  return null;
}

function isValidDateObj(val) {
  return Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime());
}

function detectSheetMonthFirst(data) {
  let monthFirstEvidence = 0;
  let dayFirstEvidence = 0;
  for (let r = 0; r < data.length; r++) {
    for (let c = 0; c < data[r].length; c++) {
      const parsed = parseDayDateCell(data[r][c], null);
      if (!parsed || !parsed.dateStr) continue;
      const m = parsed.dateStr.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/]\d{2,4})?$/);
      if (m) {
        const p1 = parseInt(m[1], 10);
        const p2 = parseInt(m[2], 10);
        if (p2 > 12 && p1 <= 12) monthFirstEvidence++;
        else if (p1 > 12 && p2 <= 12) dayFirstEvidence++;
      }
    }
  }
  return monthFirstEvidence > dayFirstEvidence;
}

function detectSegmentMonthFirst(data, seg, dayAnchorCols, globalFallback) {
  const rowPairs = [];
  let hasPrefixedWeekday = false;
  for (let r = seg.startRow; r <= seg.endRow; r++) {
    const row = data[r] || [];
    const pairs = [];
    dayAnchorCols.forEach(function(sc) {
      const parsed = parseDayDateCell(row[sc - 1], null);
      if (!parsed || !parsed.dateStr) return;
      if (parsed.explicitWeekdayIdx !== null) hasPrefixedWeekday = true;
      const m = parsed.dateStr.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/]\d{2,4})?$/);
      if (m) pairs.push([parseInt(m[1], 10), parseInt(m[2], 10)]);
    });
    if (pairs.length >= 2) rowPairs.push(pairs);
  }

  for (let i = 0; i < rowPairs.length; i++) {
    const pairs = rowPairs[i];
    for (let j = 0; j < pairs.length; j++) {
      if (pairs[j][1] > 12 && pairs[j][0] <= 12) return true;
      if (pairs[j][0] > 12 && pairs[j][1] <= 12) return false;
    }
    if (hasPrefixedWeekday) return false;
    // Nếu p1 giữ nguyên (VD: 12) và p2 tăng dần đều (7, 8, 9, 10, 11) -> chuẩn M/D của Google Sheets
    const sameP1 = pairs.every(function(p) { return p[0] === pairs[0][0]; });
    const incP2 = pairs.every(function(p, idx) { return idx === 0 || p[1] > pairs[idx - 1][1]; });
    if (sameP1 && incP2 && pairs[0][0] <= 12) return true;

    const sameP2 = pairs.every(function(p) { return p[1] === pairs[0][1]; });
    const incP1 = pairs.every(function(p, idx) { return idx === 0 || p[0] > pairs[idx - 1][0]; });
    if (sameP2 && incP1 && pairs[0][1] <= 12) return false;
  }

  return hasPrefixedWeekday ? false : !!globalFallback;
}

function pad2(num) {
  return String(num).padStart(2, '0');
}

function resolveDayOfWeekInfo(rawDate, fallbackColIndex, rawDateObj, useMonthFirst, parsedMeta, explicitWeekdayIdx, ssTimeZone) {
  const dayNamesVN = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ Nhật'];
  const meta = (parsedMeta && typeof parsedMeta === 'object')
    ? parsedMeta
    : { yearHint: Number(parsedMeta) || 2026, startMonth: 0, endMonth: 0 };
  let y = meta.yearHint || 2026;
  let m = 0;
  let d = 0;
  let hasExplicitYear = false;

  if (isValidDateObj(rawDateObj)) {
    if (typeof Utilities !== 'undefined' && Utilities.formatDate && ssTimeZone) {
      const isoParts = Utilities.formatDate(rawDateObj, ssTimeZone, 'yyyy-MM-dd').split('-');
      y = parseInt(isoParts[0], 10);
      m = parseInt(isoParts[1], 10);
      d = parseInt(isoParts[2], 10);
    } else {
      y = rawDateObj.getFullYear();
      m = rawDateObj.getMonth() + 1;
      d = rawDateObj.getDate();
    }
    hasExplicitYear = true;
  } else if (rawDate) {
    const isoMatch = rawDate.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    const slashMatch = rawDate.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{2,4}))?$/);

    if (isoMatch) {
      y = parseInt(isoMatch[1], 10);
      m = parseInt(isoMatch[2], 10);
      d = parseInt(isoMatch[3], 10);
      hasExplicitYear = true;
    } else if (slashMatch) {
      const p1 = parseInt(slashMatch[1], 10);
      const p2 = parseInt(slashMatch[2], 10);
      if (slashMatch[3]) {
        y = parseInt(slashMatch[3], 10);
        if (y < 100) y += 2000;
        hasExplicitYear = true;
      }
      if (p2 > 12 && p1 <= 12) {
        m = p1;
        d = p2;
      } else if (p1 > 12 && p2 <= 12) {
        d = p1;
        m = p2;
      } else if (useMonthFirst) {
        m = p1;
        d = p2;
      } else {
        d = p1;
        m = p2;
      }
    }
  }

  if (!hasExplicitYear && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
    if (meta.startMonth && meta.endMonth && meta.startMonth > meta.endMonth) {
      y = m >= meta.startMonth ? meta.yearHint - 1 : meta.yearHint;
    } else if (explicitWeekdayIdx !== null && explicitWeekdayIdx !== undefined && explicitWeekdayIdx >= 0 && explicitWeekdayIdx <= 6) {
      const candidates = [meta.yearHint, meta.yearHint - 1, meta.yearHint + 1];
      for (let i = 0; i < candidates.length; i++) {
        const candDt = new Date(candidates[i], m - 1, d);
        const candIdx = candDt.getDay() === 0 ? 6 : (candDt.getDay() - 1);
        if (candIdx === explicitWeekdayIdx) {
          y = candidates[i];
          break;
        }
      }
    }
  }

  const formattedDate = (m >= 1 && m <= 12 && d >= 1 && d <= 31)
    ? (pad2(d) + '/' + pad2(m))
    : formatSheetDate(rawDate, useMonthFirst);

  if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
    const dt = new Date(y, m - 1, d);
    if (!isNaN(dt.getTime())) {
      const jsDay = dt.getDay();
      const orderIdx = jsDay === 0 ? 6 : (jsDay - 1);
      return {
        dayName: dayNamesVN[orderIdx],
        dayOrder: orderIdx + 1,
        formattedDate: formattedDate,
        isoDate: y + '-' + pad2(m) + '-' + pad2(d)
      };
    }
  }

  const safeIdx = (explicitWeekdayIdx !== null && explicitWeekdayIdx !== undefined && explicitWeekdayIdx >= 0 && explicitWeekdayIdx <= 6)
    ? explicitWeekdayIdx
    : Math.min(dayNamesVN.length - 1, Math.max(0, fallbackColIndex));
  return {
    dayName: dayNamesVN[safeIdx],
    dayOrder: safeIdx + 1,
    formattedDate: formattedDate,
    isoDate: ''
  };
}

function findWeekBannerInRow(rowCells, regex) {
  for (let c = 0; c < rowCells.length; c++) {
    const val = (rowCells[c] || '').trim();
    if (val && regex.test(val) && val.length <= 75) {
      return val;
    }
  }
  return null;
}

function parseBlockAndWeek(rawBanner, fallbackWeekNum, sheetYearHint) {
  const upper = (rawBanner || '').toUpperCase();
  const weekMatch = upper.match(/(?:WEEK|TUẦN)\s*(\d+)/);
  const blockMatch = upper.match(/BLOCK\s*(\d+)/);
  const dateRangeMatch = rawBanner.match(/(\d{1,2}\/\d{1,2}\s*[-–]\s*\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/);
  const crossRangeMatch = rawBanner.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*[-–]\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
  const yearMatch = rawBanner.match(/\b(20\d{2})\b/);

  const weekNum = weekMatch ? parseInt(weekMatch[1], 10) : fallbackWeekNum;
  const blockNum = blockMatch ? parseInt(blockMatch[1], 10) : (fallbackWeekNum > 4 ? 2 : 1);

  let phaseFocus = blockNum === 2 ? 'Hypertrophy' : 'Mechanical Tension';
  if (upper.indexOf('ACCUM') !== -1) phaseFocus = 'Accumulation • Mechanical Tension';
  else if (upper.indexOf('HYPER') !== -1) phaseFocus = 'Hypertrophy';
  else if (upper.indexOf('PEAK') !== -1 || upper.indexOf('STRENGTH') !== -1) phaseFocus = 'Strength / Peak';

  let startMonth = 0;
  let endMonth = 0;
  let yearHint = sheetYearHint || 2026;
  if (crossRangeMatch) {
    startMonth = parseInt(crossRangeMatch[2], 10);
    endMonth = parseInt(crossRangeMatch[5], 10);
    if (crossRangeMatch[6]) {
      yearHint = parseInt(crossRangeMatch[6], 10);
      if (yearHint < 100) yearHint += 2000;
    } else if (startMonth > endMonth) {
      let startYr = crossRangeMatch[3]
        ? parseInt(crossRangeMatch[3], 10)
        : (yearMatch ? parseInt(yearMatch[1], 10) : (sheetYearHint || 2026));
      if (startYr < 100) startYr += 2000;
      yearHint = startYr + 1;
    } else if (yearMatch) {
      yearHint = parseInt(yearMatch[1], 10);
    }
  } else if (yearMatch) {
    yearHint = parseInt(yearMatch[1], 10);
  }

  const blockLabel = 'Block ' + blockNum;
  const shortBlockWeek = blockLabel + ' • Tuần ' + weekNum;
  const dateSuffix = dateRangeMatch ? (' (' + dateRangeMatch[1] + ')') : '';

  return {
    blockNum: blockNum,
    weekNum: weekNum,
    yearHint: yearHint,
    startMonth: startMonth,
    endMonth: endMonth,
    blockLabel: blockLabel,
    phaseFocus: phaseFocus,
    shortBlockWeek: shortBlockWeek,
    fullLabel: blockLabel + ' • Tuần ' + weekNum + dateSuffix + ' — ' + phaseFocus
  };
}

function formatSheetDate(rawDate, useMonthFirst) {
  if (!rawDate) return '';
  const isoMatch = rawDate.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    return pad2(isoMatch[3]) + '/' + pad2(isoMatch[2]);
  }
  const slashMatch = rawDate.match(/^(\d{1,2})[-/](\d{1,2})(?:[-/]\d{2,4})?$/);
  if (slashMatch) {
    const p1 = parseInt(slashMatch[1], 10);
    const p2 = parseInt(slashMatch[2], 10);
    if (p2 > 12 && p1 <= 12) {
      return pad2(p2) + '/' + pad2(p1);
    }
    if (p1 > 12 && p2 <= 12) {
      return pad2(p1) + '/' + pad2(p2);
    }
    if (useMonthFirst) {
      return pad2(p2) + '/' + pad2(p1);
    }
    return pad2(p1) + '/' + pad2(p2);
  }
  return rawDate;
}

function parseSmartLoad(rawLoad) {
  const clean = String(rawLoad || '').trim();
  if (!clean || /^bw$/i.test(clean) || /^[-–—]+$/.test(clean)) {
    return { load: 0, unit: 'BW', loadNote: '' };
  }
  const rangeMatch = clean.match(/^(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(?:kg)?$/i);
  if (rangeMatch) {
    return { load: parseFloat(rangeMatch[1].replace(',', '.')), unit: 'kg', loadNote: '' };
  }
  const numMatch = clean.match(/(\d+(?:[.,]\d+)?)/);
  if (numMatch) {
    const val = parseFloat(numMatch[1].replace(',', '.'));
    return { load: val, unit: 'kg', loadNote: '' };
  }
  return { load: 0, unit: 'BW', loadNote: clean };
}

function detectMuscleGroup(upperName, rawTarget) {
  const t = (rawTarget || '').toUpperCase();
  if (t.indexOf('UPPER GLUTE') !== -1) return 'UPPER GLUTE';
  if (t.indexOf('HAMS') !== -1) return 'GLUTE & HAMS';
  if (t.indexOf('GLUTE') !== -1) return 'GLUTE';
  if (t.indexOf('QUAD') !== -1) return 'QUADS';
  if (t.indexOf('REAR DELT') !== -1) return 'REAR DELT';
  if (t.indexOf('LAT') !== -1) return 'LAT';
  if (t.indexOf('TRAP') !== -1 || t.indexOf('BACK') !== -1 || t.indexOf('RHOMBOI') !== -1) return 'MID BACK & TRAPS';
  if (t.indexOf('CHEST') !== -1 || t.indexOf('SHOULDER') !== -1) return 'CHEST & SHOULDER';
  if (t.indexOf('ABS') !== -1 || t.indexOf('HIP FLEXOR') !== -1) return 'ABS & HIP FLEXOR';

  if (upperName.indexOf('DEADLIFT') !== -1 || upperName.indexOf('RDL') !== -1) return 'GLUTE & HAMS';
  if (upperName.indexOf('ABDUCTION') !== -1 || upperName.indexOf('KICKBACK') !== -1) return 'UPPER GLUTE';
  if (upperName.indexOf('HIP THRUST') !== -1 || upperName.indexOf('HIP EXTENSION') !== -1 ||
      upperName.indexOf('SPLIT SQUAT') !== -1 || upperName.indexOf('LUNGE') !== -1 ||
      upperName.indexOf('ADDUCTOR') !== -1 || upperName.indexOf('STEP UP') !== -1) return 'GLUTE';
  if (upperName.indexOf('SQUAT') !== -1 || upperName.indexOf('LEG PRESS') !== -1) return 'QUADS';
  if (upperName.indexOf('REAR DELT') !== -1 || upperName.indexOf('FACE PULL') !== -1) return 'REAR DELT';
  if (upperName.indexOf('PULLDOWN') !== -1 || upperName.indexOf('PULLOVER') !== -1 ||
      upperName.indexOf('PULLUP') !== -1 || upperName.indexOf('CHINUP') !== -1) return 'LAT';
  if (upperName.indexOf('ROW') !== -1 || upperName.indexOf('SCAPULLAR') !== -1) return 'MID BACK & TRAPS';
  if (upperName.indexOf('BENCH PRESS') !== -1 || upperName.indexOf('DB PRESS') !== -1) return 'CHEST & SHOULDER';
  if (upperName.indexOf('LEG RAISE') !== -1 || upperName.indexOf('DRAGON') !== -1 || upperName.indexOf('PLANK') !== -1) return 'ABS & HIP FLEXOR';
  return 'GLUTE';
}

function inferSessionTitle(exercises) {
  const targets = exercises.map(function(e) { return e.target; }).join(' ');
  if (targets.indexOf('QUAD') !== -1 && targets.indexOf('GLUTE') !== -1) {
    return 'HYPERTROPHY (LOWER)';
  }
  if (targets.indexOf('GLUTE') !== -1 && targets.indexOf('LAT') === -1 && targets.indexOf('CHEST') === -1) {
    return 'LOWER / GLUTE FOCUS';
  }
  if (targets.indexOf('CHEST') !== -1 || targets.indexOf('LAT') !== -1) {
    return 'UPPER BODY';
  }
  return 'FULL WORKOUT';
}

function inferRestSeconds(upperName, sets, reps) {
  if (upperName.indexOf('DEADLIFT') !== -1 || upperName.indexOf('SQUAT') !== -1) return 120;
  if (upperName.indexOf('ABDUCTION') !== -1 || upperName.indexOf('KICKBACK') !== -1 ||
      upperName.indexOf('REAR DELT') !== -1 || upperName.indexOf('LEG RAISE') !== -1 ||
      upperName.indexOf('DRAGON') !== -1 || upperName.indexOf('ADDUCTOR') !== -1 ||
      upperName.indexOf('PULLOVER') !== -1) {
    return 60;
  }
  return reps <= 5 ? 120 : 90;
}

/**
 * Quét bảng Anchor 1RM & lịch sử Est. 1RM (Plus Set Log) từ tab "Target load (MIDEN)"
 */
function scanTargetLoadSheet(ss, tabName) {
  const explicitTab = String(tabName || '').trim();
  const sheet = explicitTab
    ? ss.getSheetByName(explicitTab)
    : (ss.getSheetByName('Target load (MIDEN)') ||
       ss.getSheetByName('Target load MIDEN') ||
       ss.getSheets().find(function(s) {
         return s.getName().toLowerCase().indexOf('target load') !== -1;
       }));
  if (!sheet) return null;

  const data = sheet.getDataRange().getDisplayValues();
  const anchors = {};
  const history = [];
  const validLifts = ['DEADLIFT', 'HIP THRUST', 'SQUAT', 'BENCH PRESS'];
  const fullDateRegex = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

  for (let r = 0; r < data.length; r++) {
    const colA = (data[r][0] || '').trim().toUpperCase();
    const colBStr = (data[r][1] || '').trim().toUpperCase();

    if (validLifts.indexOf(colA) !== -1) {
      const colB = parseFloat((data[r][1] || '').replace(',', '.'));
      const colC = parseFloat((data[r][2] || '').replace(',', '.'));
      const colD = parseFloat((data[r][3] || '').replace(',', '.'));
      const colE = parseFloat((data[r][4] || '').replace(',', '.'));
      if (!isNaN(colB) && colB > 15 && !isNaN(colD) && colD > 15) {
        anchors[colA] = {
          anchor: colB,
          tests: !isNaN(colC) ? parseInt(colC, 10) : 1,
          latest: colD,
          peak: !isNaN(colE) ? colE : colD
        };
      } else if (!isNaN(colC) && colC > 15 && !anchors[colA]) {
        anchors[colA] = {
          anchor: colC,
          tests: 1,
          latest: colC,
          peak: colC
        };
      }
    }

    // Quét Bảng B (PLUS SET LOG) lấy lịch sử Est. 1RM theo thời gian
    const dateMatch = (data[r][0] || '').trim().match(fullDateRegex);
    if (dateMatch && validLifts.indexOf(colBStr) !== -1) {
      const loadVal = parseFloat((data[r][3] || '').replace(',', '.'));
      const repsVal = parseInt(data[r][4], 10);
      const rpeVal = parseFloat((data[r][5] || '').replace(',', '.'));
      const e1rmVal = parseFloat((data[r][7] || '').replace(',', '.'));
      if (!isNaN(loadVal) && loadVal > 0 && !isNaN(repsVal) && repsVal > 0 && !isNaN(e1rmVal) && e1rmVal > 15) {
        const dd = dateMatch[1].padStart(2, '0');
        const mm = dateMatch[2].padStart(2, '0');
        const yyyy = dateMatch[3];
        history.push({
          entryId: 'SHEET_' + colBStr + '_' + yyyy + mm + dd + '_' + r,
          date: dd + '/' + mm + '/' + yyyy,
          sortKey: parseInt(yyyy + mm + dd, 10),
          lift: colBStr,
          load: loadVal,
          reps: repsVal,
          rpe: !isNaN(rpeVal) ? rpeVal : 8.0,
          e1rm: e1rmVal,
          source: 'sheet'
        });
      }
    }
  }

  history.sort(function(a, b) { return a.sortKey - b.sortKey; });

  return {
    anchors: Object.keys(anchors).length > 0 ? anchors : null,
    history: history
  };
}

function getOrCreateSheet(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  return sheet;
}
