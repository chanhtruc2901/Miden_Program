(function (global) {
    'use strict';

    let draftConfig = null;
    let activeClientId = 'be-mi';
    let onSaveCallback = null;

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function parseNum(raw, fallback) {
        const cleaned = String(raw == null ? '' : raw).trim().replace(/\s+/g, '').replace(',', '.');
        if (!cleaned) return fallback;
        const n = parseFloat(cleaned);
        return Number.isFinite(n) && n >= 0 ? n : fallback;
    }

    function fmtDec(val) {
        const n = Number(val);
        if (!Number.isFinite(n)) return '0';
        const r = Math.round(n * 10) / 10;
        return Number.isInteger(r) ? String(r) : r.toFixed(1).replace('.', ',');
    }

    function ensureContainer() {
        let el = document.getElementById('nutriCoachModal');
        if (!el) {
            el = document.createElement('div');
            el.id = 'nutriCoachModal';
            el.className = 'hidden modal-backdrop';
            el.setAttribute('role', 'dialog');
            el.setAttribute('aria-modal', 'true');
            el.setAttribute('aria-labelledby', 'nutriCoachTitle');
            el.addEventListener('click', function (e) {
                if (e.target === el) close();
            });
            document.body.appendChild(el);
        }
        return el;
    }

    function buildPreviewHtml(engine, cfg) {
        const bm = engine.computeBodyMetrics(cfg);
        const tgt = engine.computeMacroTargets(cfg, bm);
        const ap = engine.computeAutoPortions(cfg, tgt);
        const diffSign = tgt.tdeeDiffKcal >= 0 ? '+' : '';
        const matchCls = ap.isMatched ? 'is-sage' : 'is-amber';

        return `
            <div class="nutri-preview-box">
                <div class="nutri-preview-top">
                    <div>
                        <span class="nutri-preview-k">TỔNG CALO MỤC TIÊU</span>
                        <div class="nutri-preview-kcal mono">${tgt.totalKcal} <small>kcal</small></div>
                    </div>
                    <span class="nutri-match-pill ${matchCls} mono">Khớp ${ap.matchPct.kcal}%</span>
                </div>

                <div class="nutri-preview-metrics mono">
                    <span>BMR: <b>${bm.bmr}</b> (${escapeHtml(bm.bmrFormula)})</span>
                    <span>TDEE: <b>${bm.tdee}</b> (${diffSign}${tgt.tdeeDiffKcal})</span>
                    <span>IDW: <b>${fmtDec(bm.idw)}kg</b> (${escapeHtml(bm.idwMethod)})</span>
                </div>

                <div class="nutri-preview-macros">
                    <div class="nutri-pm-chip">
                        <span class="nutri-pm-lbl">Đạm (P)</span>
                        <span class="nutri-pm-val mono">${tgt.proteinG}g</span>
                        <span class="nutri-pm-pct mono">${tgt.proteinPct}% · tt ${fmtDec(ap.actual.proteinG)}g</span>
                    </div>
                    <div class="nutri-pm-chip">
                        <span class="nutri-pm-lbl">Tinh bột (C)</span>
                        <span class="nutri-pm-val mono">${tgt.carbG}g</span>
                        <span class="nutri-pm-pct mono">${tgt.carbPct}% · tt ${fmtDec(ap.actual.carbG)}g</span>
                    </div>
                    <div class="nutri-pm-chip">
                        <span class="nutri-pm-lbl">Béo (F)</span>
                        <span class="nutri-pm-val mono">${tgt.fatG}g</span>
                        <span class="nutri-pm-pct mono">${tgt.fatPct}% · tt ${fmtDec(ap.actual.fatG)}g</span>
                    </div>
                </div>

                <div class="nutri-preview-water mono">
                    💧 Nước: <b>${fmtDec(tgt.waterMinL)}–${fmtDec(tgt.waterMaxL)} L</b> · 👟 Bước: <b>${escapeHtml(cfg.stepsTarget)}</b>
                </div>
            </div>
        `;
    }

    function renderForm(el) {
        const engine = global.MiTrackNutritionEngine;
        if (!engine || !draftConfig) return;

        const goalOptionsHtml = engine.GOAL_OPTIONS.map(g =>
            `<button type="button" class="nutri-seg-btn ${draftConfig.goal === g.value ? 'is-active' : ''}" data-cfg-goal="${g.value}">${escapeHtml(g.label)}</button>`
        ).join('');

        const palOptionsHtml = engine.PAL_OPTIONS.map(p =>
            `<option value="${p.value}" ${Number(draftConfig.pal) === p.value ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
        ).join('');

        const stepsOptionsHtml = engine.STEPS_OPTIONS.map(s =>
            `<button type="button" class="nutri-seg-btn ${draftConfig.stepsTarget === s ? 'is-active' : ''}" data-cfg-steps="${escapeHtml(s)}">${escapeHtml(s)}</button>`
        ).join('');

        const dairyOptionsHtml = engine.DAIRY_WHEY_PRESETS.map(p =>
            `<option value="${escapeHtml(p.id)}" ${draftConfig.dairyPresetId === p.id ? 'selected' : ''}>${escapeHtml(p.label)} (${p.p}P/${p.c}C/${p.f}F)</option>`
        ).join('');

        const modeOptionsHtml = engine.MEAL_MODES.map(m =>
            `<option value="${escapeHtml(m.id)}" ${draftConfig.mealModeId === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
        ).join('');

        el.innerHTML = `
            <div class="modal-sheet stack-md nutri-modal-sheet">
                <div class="nutri-modal-header">
                    <div class="min-w-0">
                        <p class="nutri-eyebrow">COACH ENGINE · MODULE 4</p>
                        <h3 id="nutriCoachTitle" class="nutri-modal-title">Thiết lập Dinh dưỡng</h3>
                    </div>
                    <button type="button" class="modal-close nutri-touch-target" aria-label="Đóng" data-coach-close="1">✕</button>
                </div>

                <div id="nutriCoachPreview">${buildPreviewHtml(engine, draftConfig)}</div>

                <!-- Goal -->
                <div class="nutri-form-section">
                    <p class="nutri-form-title">1. Mục tiêu &amp; Thể trạng</p>
                    <div class="nutri-seg-row">${goalOptionsHtml}</div>

                    <div class="nutri-seg-row" style="margin-top:8px;">
                        <button type="button" class="nutri-seg-btn ${draftConfig.gender === 'female' ? 'is-active' : ''}" data-cfg-gender="female">Nữ</button>
                        <button type="button" class="nutri-seg-btn ${draftConfig.gender === 'male' ? 'is-active' : ''}" data-cfg-gender="male">Nam</button>
                    </div>

                    <div class="nutri-grid-2" style="margin-top:8px;">
                        <label class="nutri-field">
                            <span>Tuổi</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="age" value="${escapeHtml(fmtDec(draftConfig.age))}" />
                        </label>
                        <label class="nutri-field">
                            <span>Chiều cao (cm)</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="heightCm" value="${escapeHtml(fmtDec(draftConfig.heightCm))}" />
                        </label>
                        <label class="nutri-field">
                            <span>Cân nặng (kg)</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="weightKg" value="${escapeHtml(fmtDec(draftConfig.weightKg))}" />
                        </label>
                        <label class="nutri-field">
                            <span>FFM InBody (kg, 0 nếu ko có)</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="ffmKg" value="${escapeHtml(fmtDec(draftConfig.ffmKg))}" />
                        </label>
                    </div>

                    <label class="nutri-field" style="margin-top:8px;">
                        <span>Hệ số vận động (PAL)</span>
                        <select class="nutri-select" data-cfg-select="pal">${palOptionsHtml}</select>
                    </label>
                </div>

                <!-- Macro Factors -->
                <div class="nutri-form-section">
                    <p class="nutri-form-title">2. Hệ số Macro (ISSN) &amp; Hoạt động</p>
                    <div class="nutri-grid-3">
                        <label class="nutri-field">
                            <span>Đạm (g/kg)</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="proteinFactor" value="${escapeHtml(fmtDec(draftConfig.proteinFactor))}" />
                        </label>
                        <label class="nutri-field">
                            <span>Tinh bột (IDW)</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="carbFactor" value="${escapeHtml(fmtDec(draftConfig.carbFactor))}" />
                        </label>
                        <label class="nutri-field">
                            <span>Béo (IDW)</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="fatFactor" value="${escapeHtml(fmtDec(draftConfig.fatFactor))}" />
                        </label>
                    </div>

                    <div class="nutri-grid-2" style="margin-top:8px;">
                        <label class="nutri-field">
                            <span>Giờ tập / ngày</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="trainingHours" value="${escapeHtml(fmtDec(draftConfig.trainingHours))}" />
                        </label>
                        <div class="nutri-field">
                            <span>Mục tiêu bước</span>
                            <div class="nutri-seg-row">${stepsOptionsHtml}</div>
                        </div>
                    </div>
                </div>

                <!-- Base Portions & Meal Mode -->
                <div class="nutri-form-section">
                    <p class="nutri-form-title">3. Khẩu phần nền &amp; Chia bữa</p>
                    <div class="nutri-grid-3">
                        <label class="nutri-field">
                            <span>Trái cây (cup)</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="fruitServings" value="${escapeHtml(fmtDec(draftConfig.fruitServings))}" />
                        </label>
                        <label class="nutri-field">
                            <span>Rau củ (cup)</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="vegServings" value="${escapeHtml(fmtDec(draftConfig.vegServings))}" />
                        </label>
                        <label class="nutri-field">
                            <span>Sữa/Whey (phần)</span>
                            <input type="text" inputMode="decimal" class="nutri-input mono" data-cfg-num="dairyServings" value="${escapeHtml(fmtDec(draftConfig.dairyServings))}" />
                        </label>
                    </div>

                    <label class="nutri-field" style="margin-top:8px;">
                        <span>Loại Sữa / Whey</span>
                        <select class="nutri-select" data-cfg-select="dairyPresetId">${dairyOptionsHtml}</select>
                    </label>

                    <label class="nutri-field" style="margin-top:8px;">
                        <span>Chế độ chia bữa</span>
                        <select class="nutri-select" data-cfg-select="mealModeId">${modeOptionsHtml}</select>
                    </label>
                </div>

                <div class="nutri-modal-actions">
                    <button type="button" class="btn btn-secondary nutri-touch-target" data-coach-close="1">Hủy</button>
                    <button type="button" class="btn btn-primary nutri-touch-target" data-coach-save="1">Lưu &amp; Áp dụng</button>
                </div>
            </div>
        `;

        bindFormEvents(el, engine);
    }

    function updatePreviewOnly(el, engine) {
        const previewEl = el.querySelector('#nutriCoachPreview');
        if (previewEl) previewEl.innerHTML = buildPreviewHtml(engine, draftConfig);
    }

    function bindFormEvents(el, engine) {
        el.querySelectorAll('[data-coach-close]').forEach(btn => {
            btn.addEventListener('click', close);
        });

        el.querySelectorAll('[data-cfg-goal]').forEach(btn => {
            btn.addEventListener('click', () => {
                const goalVal = btn.getAttribute('data-cfg-goal');
                const found = engine.GOAL_OPTIONS.find(g => g.value === goalVal);
                if (!found) return;
                draftConfig.goal = found.value;
                draftConfig.proteinFactor = found.defaultProtein;
                draftConfig.carbFactor = found.defaultCarb;
                draftConfig.fatFactor = found.defaultFat;
                renderForm(el);
            });
        });

        el.querySelectorAll('[data-cfg-gender]').forEach(btn => {
            btn.addEventListener('click', () => {
                draftConfig.gender = btn.getAttribute('data-cfg-gender') === 'female' ? 'female' : 'male';
                el.querySelectorAll('[data-cfg-gender]').forEach(b => b.classList.toggle('is-active', b === btn));
                updatePreviewOnly(el, engine);
            });
        });

        el.querySelectorAll('[data-cfg-steps]').forEach(btn => {
            btn.addEventListener('click', () => {
                draftConfig.stepsTarget = btn.getAttribute('data-cfg-steps') || '8k–10k';
                el.querySelectorAll('[data-cfg-steps]').forEach(b => b.classList.toggle('is-active', b === btn));
                updatePreviewOnly(el, engine);
            });
        });

        el.querySelectorAll('[data-cfg-num]').forEach(input => {
            const key = input.getAttribute('data-cfg-num');
            input.addEventListener('input', () => {
                draftConfig[key] = parseNum(input.value, draftConfig[key]);
                updatePreviewOnly(el, engine);
            });
        });

        el.querySelectorAll('[data-cfg-select]').forEach(sel => {
            const key = sel.getAttribute('data-cfg-select');
            sel.addEventListener('change', () => {
                if (key === 'pal') {
                    draftConfig.pal = parseFloat(sel.value) || 1.55;
                } else if (key === 'dairyPresetId') {
                    draftConfig.dairyPresetId = sel.value;
                    const preset = engine.DAIRY_WHEY_PRESETS.find(p => p.id === sel.value);
                    if (preset) {
                        draftConfig.dairyCustomP = preset.p;
                        draftConfig.dairyCustomC = preset.c;
                        draftConfig.dairyCustomF = preset.f;
                    }
                } else {
                    draftConfig[key] = sel.value;
                }
                updatePreviewOnly(el, engine);
            });
        });

        const saveBtn = el.querySelector('[data-coach-save]');
        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                const saved = engine.saveConfig(activeClientId, draftConfig);
                close();
                if (typeof onSaveCallback === 'function') {
                    onSaveCallback(saved);
                }
            });
        }
    }

    function open(opts = {}) {
        const engine = global.MiTrackNutritionEngine;
        if (!engine) return;
        activeClientId = opts.clientId || activeClientId || 'be-mi';
        onSaveCallback = typeof opts.onSave === 'function' ? opts.onSave : null;
        draftConfig = Object.assign({}, engine.loadConfig(activeClientId));

        const el = ensureContainer();
        renderForm(el);
        el.classList.remove('hidden');
    }

    function close() {
        const el = document.getElementById('nutriCoachModal');
        if (el) el.classList.add('hidden');
    }

    const api = {
        open,
        close,
    };

    global.CoachNutritionModal = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
