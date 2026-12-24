(function (global) {
    'use strict';

    const DEFAULT_WEB_APP_URL = 'https://script.google.com/macros/s/AKfycbwdV4wOXfcTVFF9FVXGFauhBzbt_8Q6_9xdKrPdPS2sprD5mL2k4WM8TfV9ex8_yr6E/exec';
    const DEFAULT_CLIENT_ID = 'be-mi';

    function safeEncode(str) {
        return encodeURIComponent(String(str == null ? '' : str));
    }

    // Compact pure-JS SHA-256 fallback for insecure HTTP origins or sandboxes without crypto.subtle
    function sha256FallbackHex(input) {
        const str = unescape(encodeURIComponent(String(input == null ? '' : input)));
        const K = [
            0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
            0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
            0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
            0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
            0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
            0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
            0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
        ];
        const H = [
            0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
            0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
        ];

        const bytes = [];
        for (let i = 0; i < str.length; i++) bytes.push(str.charCodeAt(i) & 0xff);
        const bitLen = bytes.length * 8;
        bytes.push(0x80);
        while ((bytes.length % 64) !== 56) bytes.push(0);
        const hi = Math.floor(bitLen / 0x100000000);
        const lo = bitLen >>> 0;
        bytes.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
        bytes.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

        const rotr = (n, x) => (x >>> n) | (x << (32 - n));
        const W = new Array(64);
        for (let offset = 0; offset < bytes.length; offset += 64) {
            for (let t = 0; t < 16; t++) {
                W[t] = (bytes[offset + t * 4] << 24) |
                       (bytes[offset + t * 4 + 1] << 16) |
                       (bytes[offset + t * 4 + 2] << 8) |
                       (bytes[offset + t * 4 + 3]);
            }
            for (let t = 16; t < 64; t++) {
                const s0 = rotr(7, W[t - 15]) ^ rotr(18, W[t - 15]) ^ (W[t - 15] >>> 3);
                const s1 = rotr(17, W[t - 2]) ^ rotr(19, W[t - 2]) ^ (W[t - 2] >>> 10);
                W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
            }

            let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
            for (let t = 0; t < 64; t++) {
                const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
                const ch = (e & f) ^ (~e & g);
                const temp1 = (h + S1 + ch + K[t] + W[t]) | 0;
                const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
                const maj = (a & b) ^ (a & c) ^ (b & c);
                const temp2 = (S0 + maj) | 0;

                h = g; g = f; f = e; e = (d + temp1) | 0;
                d = c; c = b; b = a; a = (temp1 + temp2) | 0;
            }

            H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
            H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
        }

        return H.map(v => ('00000000' + (v >>> 0).toString(16)).slice(-8)).join('');
    }

    async function sha256Hex(plainText) {
        const text = String(plainText == null ? '' : plainText);
        try {
            const subtle = global.crypto && global.crypto.subtle;
            if (subtle && typeof subtle.digest === 'function' && typeof global.TextEncoder === 'function') {
                const data = new global.TextEncoder().encode(text);
                const buf = await subtle.digest('SHA-256', data);
                const arr = Array.from(new Uint8Array(buf));
                return arr.map(b => b.toString(16).padStart(2, '0')).join('');
            }
        } catch (e) {}
        return sha256FallbackHex(text);
    }

    function buildPullUrl(webAppUrl, opts = {}) {
        const action = opts.action || 'SYNC_PULL';
        const defaultId = opts.defaultClientId || DEFAULT_CLIENT_ID;
        const pairs = [`action=${safeEncode(action)}`];

        if (opts.source) pairs.push(`source=${safeEncode(opts.source)}`);
        if (opts.clientId && opts.clientId !== defaultId) pairs.push(`client=${safeEncode(opts.clientId)}`);
        if (opts.programTab) pairs.push(`programTab=${safeEncode(opts.programTab)}`);
        if (opts.targetTab) pairs.push(`targetTab=${safeEncode(opts.targetTab)}`);
        if (opts.token) pairs.push(`token=${safeEncode(opts.token)}`);
        if (opts.sheetId) pairs.push(`sheetId=${safeEncode(opts.sheetId)}`);
        if (opts.query) pairs.push(`q=${safeEncode(opts.query)}`);

        const base = String(webAppUrl || '').trim();
        if (!base) return '';
        return `${base}${base.includes('?') ? '&' : '?'}${pairs.join('&')}`;
    }

    async function pullSync(opts = {}) {
        const url = buildPullUrl(opts.webAppUrl, opts);
        if (!url) throw new Error('Missing Web App URL');
        const res = await fetch(url);
        return await res.json();
    }

    async function verifyBridge(opts = {}) {
        const defaultId = opts.defaultClientId || DEFAULT_CLIENT_ID;
        if (!opts.clientId || opts.clientId === defaultId) return { ok: true };
        if (!opts.webAppUrl) return { ok: false, reason: 'missing_url' };
        try {
            const result = await pullSync(opts);
            if (result && result.multiClient === true && result.clientId === opts.clientId) {
                return { ok: true, result };
            }
            return { ok: false, reason: 'old_bridge', result };
        } catch (e) {
            return { ok: false, reason: 'network', error: e };
        }
    }

    async function pushBatchSync(opts = {}) {
        const webAppUrl = String(opts.webAppUrl || '').trim();
        if (!webAppUrl) throw new Error('Missing Web App URL');

        const payload = {
            action: 'BATCH_SYNC',
            clientId: opts.clientId || DEFAULT_CLIENT_ID,
            clientName: opts.clientName || opts.clientId || DEFAULT_CLIENT_ID,
            appState: opts.appState,
            flatLogs: Array.isArray(opts.flatLogs) ? opts.flatLogs : [],
            pendingQueue: Array.isArray(opts.pendingQueue) ? opts.pendingQueue : [],
            nutritionLogs: opts.nutritionLogs || null,
            nutritionConfig: opts.nutritionConfig || null,
            token: opts.token || '',
            client_sheet_id: opts.sheetId || ''
        };
        const body = JSON.stringify(payload);
        const headers = { 'Content-Type': 'text/plain;charset=utf-8' };

        try {
            const res = await fetch(webAppUrl, { method: 'POST', headers, body });
            if (res && typeof res.json === 'function') {
                const data = await res.json();
                if (data && typeof data === 'object') return data;
            }
            return { status: 'ok', opaque: !!(res && res.type === 'opaque') };
        } catch (err) {
            // If browser blocks reading cross-origin Apps Script response, retry once with no-cors simple POST
            if (err && err.name === 'TypeError' && opts.allowOpaqueFallback !== false) {
                await fetch(webAppUrl, { method: 'POST', mode: 'no-cors', headers, body });
                return { status: 'ok', opaque: true };
            }
            throw err;
        }
    }

    async function login(opts = {}) {
        const webAppUrl = String(opts.webAppUrl || DEFAULT_WEB_APP_URL).trim();
        const username = String(opts.username || '').trim();
        const password = String(opts.password || '');

        if (!username || !password) {
            return { ok: false, message: 'Please enter both username and password.' };
        }
        if (!webAppUrl) {
            return { ok: false, message: 'Google Apps Script Web App URL is not configured.' };
        }

        const password_hash = await sha256Hex(password);
        const payload = {
            action: 'AUTH_LOGIN',
            username,
            password_hash
        };

        try {
            const res = await fetch(webAppUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (data && data.status === 'ok' && data.token) {
                return {
                    ok: true,
                    token: data.token,
                    user_id: data.user_id || '',
                    role: String(data.role || 'CLIENT').toUpperCase(),
                    client_sheet_id: data.client_sheet_id || '',
                    username
                };
            }
            return {
                ok: false,
                message: (data && data.message) || 'Invalid username or password.'
            };
        } catch (err) {
            return {
                ok: false,
                message: 'Could not reach Google Apps Script. Check your connection or continue offline.'
            };
        }
    }

    async function fetchExerciseLibrary(opts = {}) {
        const webAppUrl = String(opts.webAppUrl || DEFAULT_WEB_APP_URL).trim();
        if (!webAppUrl) return { ok: false, library: [] };

        try {
            const url = buildPullUrl(webAppUrl, {
                action: 'GET_LIBRARY',
                token: opts.token || '',
                sheetId: opts.sheetId || '',
                query: opts.query || ''
            });
            const res = await fetch(url);
            const data = await res.json();
            if (data && data.status === 'ok' && Array.isArray(data.library)) {
                return {
                    ok: true,
                    library: data.library,
                    updatedAt: data.updatedAt || ''
                };
            }
            return { ok: false, library: [] };
        } catch (e) {
            return { ok: false, library: [] };
        }
    }

    const api = {
        DEFAULT_WEB_APP_URL,
        DEFAULT_CLIENT_ID,
        sha256Hex,
        buildPullUrl,
        pullSync,
        verifyBridge,
        pushBatchSync,
        login,
        fetchExerciseLibrary
    };

    global.MiTrackAPI = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
