(function (global) {
    'use strict';

    const STORAGE_PREFIX = 'mitrack_nutrition_v1__';
    const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

    const DEFAULT_PLAN = {
        source: 'default_fallback',
        label: 'Chế độ mẫu (chờ nutritionEngine.js)',
        waterTargetL: 2.8,
        stepsTarget: 8000,
        meals: [
            {
                id: 'breakfast',
                name: 'Bữa Sáng',
                subtitle: 'Khởi động năng lượng',
                portions: { protein: 1, carb: 1, veggie: 1, fat: 1, fruit: 1, dairy: 0 }
            },
            {
                id: 'lunch',
                name: 'Bữa Trưa',
                subtitle: 'Đầy đủ nhóm chất',
                portions: { protein: 1.5, carb: 1.5, veggie: 1.5, fat: 1, fruit: 0, dairy: 0 }
            },
            {
                id: 'snack',
                name: 'Bữa Phụ (Pre / Post)',
                subtitle: 'Hỗ trợ buổi tập',
                portions: { protein: 0.5, carb: 1, veggie: 0, fat: 0, fruit: 1, dairy: 1 }
            },
            {
                id: 'dinner',
                name: 'Bữa Tối',
                subtitle: 'Phục hồi nhẹ nhàng',
                portions: { protein: 1.5, carb: 1, veggie: 1.5, fat: 1, fruit: 0, dairy: 0 }
            }
        ]
    };

    const instanceState = {
        clientId: 'be-mi',
        selectedDateKey: null,
        container: null,
        onChange: null
    };

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function toDateKey(dateObj) {
        const d = dateObj instanceof Date ? dateObj : new Date();
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${day}`;
    }

    function getCurrentWeekDates(anchorDate) {
        const base = anchorDate instanceof Date ? new Date(anchorDate) : new Date();
        base.setHours(0, 0, 0, 0);
        const jsDay = base.getDay(); // 0=Sun..6=Sat
        const diffToMon = jsDay === 0 ? -6 : 1 - jsDay;
        const mon = new Date(base);
        mon.setDate(base.getDate() + diffToMon);
        const todayKey = toDateKey(new Date());

        return WEEKDAY_LABELS.map((label, idx) => {
            const d = new Date(mon);
            d.setDate(mon.getDate() + idx);
            const key = toDateKey(d);
            return {
                label,
                dateKey: key,
                dayNum: d.getDate(),
                isToday: key === todayKey
            };
        });
    }

    function parseDecimalComma(raw) {
        const cleaned = String(raw == null ? '' : raw)
            .trim()
            .replace(/\s+/g, '');
        if (!cleaned) return 0;

        // Support Vietnamese decimal comma (e.g. "7,2" -> 7.2) and thousands dot/comma
        if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
            return parseInt(cleaned.replace(/\./g, ''), 10) || 0;
        }
        if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) {
            return parseInt(cleaned.replace(/,/g, ''), 10) || 0;
        }
        const normalized = cleaned.replace(',', '.');
        const num = parseFloat(normalized);
        return Number.isFinite(num) && num >= 0 ? num : NaN;
    }

    function parseStepsInput(raw) {
        const num = parseDecimalComma(raw);
        if (!Number.isFinite(num) || num < 0) return NaN;
        return Math.round(num);
    }

    function formatLiters(val) {
        const num = Math.max(0, Number(val) || 0);
        return num.toFixed(1).replace('.', ',');
    }

    function formatNumberVi(val) {
        const num = Math.max(0, Math.round(Number(val) || 0));
        return num.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function resolvePlan(opts) {
        // 1. Explicit plan passed by caller
        if (opts && opts.plan && Array.isArray(opts.plan.meals) && opts.plan.meals.length > 0) {
            return normalizePlan(opts.plan, opts.plan.source || 'custom');
        }
        // 2. Module 4 nutritionEngine.js hook if present
        if (global.MiTrackNutritionEngine && typeof global.MiTrackNutritionEngine.getDailyPlan === 'function') {
            try {
                const enginePlan = global.MiTrackNutritionEngine.getDailyPlan(opts && opts.clientId);
                if (enginePlan && Array.isArray(enginePlan.meals) && enginePlan.meals.length > 0) {
                    return normalizePlan(enginePlan, 'nutrition_engine');
                }
            } catch (e) {}
        }
        // 3. Fallback default plan until Module 4 is added
        return normalizePlan(DEFAULT_PLAN, 'default_fallback');
    }

    function normalizePlan(raw, source) {
        return {
            source: source || 'default_fallback',
            label: raw.label || '',
            config: raw.config || null,
            bodyMetrics: raw.bodyMetrics || null,
            targets: raw.targets || null,
            autoPortions: raw.autoPortions || null,
            rawMeals: raw.rawMeals || null,
            waterTargetL: Math.max(0.5, Number(raw.waterTargetL) || DEFAULT_PLAN.waterTargetL),
            waterMinL: raw.waterMinL || null,
            waterMaxL: raw.waterMaxL || null,
            stepsTargetLabel: raw.stepsTargetLabel || '',
            stepsTarget: Math.max(1000, Math.round(Number(raw.stepsTarget) || DEFAULT_PLAN.stepsTarget)),
            meals: raw.meals.map((m, idx) => ({
                id: String(m.id || `meal_${idx + 1}`),
                icon: m.icon || '',
                name: m.name || `Bữa ${idx + 1}`,
                subtitle: m.subtitle || '',
                kcal: Number(m.kcal) || 0,
                dairyUnit: m.dairyUnit || 'hộp/muỗng',
                portions: {
                    protein: Number(m.portions && m.portions.protein) || 0,
                    carb: Number(m.portions && m.portions.carb) || 0,
                    veggie: Number(m.portions && m.portions.veggie) || 0,
                    fat: Number(m.portions && m.portions.fat) || 0,
                    fruit: Number(m.portions && m.portions.fruit) || 0,
                    dairy: Number(m.portions && m.portions.dairy) || 0
                }
            }))
        };
    }

    function getStorageKey(clientId) {
        return STORAGE_PREFIX + String(clientId || 'be-mi');
    }

    function loadAllLogs(clientId) {
        try {
            const raw = localStorage.getItem(getStorageKey(clientId));
            if (!raw) return {};
            const parsed = JSON.parse(raw);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (e) {
            return {};
        }
    }

    function saveAllLogs(clientId, logs) {
        try {
            localStorage.setItem(getStorageKey(clientId), JSON.stringify(logs || {}));
        } catch (e) {}
    }

    function createEmptyDayLog() {
        return {
            waterMl: 0,
            steps: 0,
            stepsRaw: '',
            meals: {},
            updatedAt: null
        };
    }

    function getDayLog(allLogs, dateKey) {
        const existing = allLogs && allLogs[dateKey];
        if (!existing || typeof existing !== 'object') return createEmptyDayLog();
        return {
            waterMl: Math.max(0, Math.round(Number(existing.waterMl) || 0)),
            steps: Math.max(0, Math.round(Number(existing.steps) || 0)),
            stepsRaw: existing.stepsRaw != null ? String(existing.stepsRaw) : (existing.steps ? String(existing.steps) : ''),
            meals: existing.meals && typeof existing.meals === 'object' ? existing.meals : {},
            updatedAt: existing.updatedAt || null
        };
    }

    function computeDaySummary(dayLog, plan) {
        const totalMeals = plan.meals.length;
        const completedMeals = plan.meals.filter(m => dayLog.meals && dayLog.meals[m.id] && dayLog.meals[m.id].done).length;
        const waterL = Math.round((dayLog.waterMl / 1000) * 100) / 100;
        const mealPct = totalMeals > 0 ? Math.min(1, completedMeals / totalMeals) : 0;
        const waterPct = plan.waterTargetL > 0 ? Math.min(1, waterL / plan.waterTargetL) : 0;
        const stepsPct = plan.stepsTarget > 0 ? Math.min(1, dayLog.steps / plan.stepsTarget) : 0;

        let status = 'none'; // 'sage' | 'amber' | 'none'
        const hasAnyLog = completedMeals > 0 || dayLog.waterMl > 0 || dayLog.steps > 0;
        if (mealPct >= 0.8 && waterPct >= 0.8) {
            status = 'sage';
        } else if (hasAnyLog) {
            status = 'amber';
        }

        return {
            totalMeals,
            completedMeals,
            waterL,
            waterTargetL: plan.waterTargetL,
            steps: dayLog.steps,
            stepsTarget: plan.stepsTarget,
            mealPct,
            waterPct,
            stepsPct,
            status
        };
    }

    function computeStreak(allLogs, plan, referenceDateKey) {
        const base = referenceDateKey ? new Date(referenceDateKey + 'T00:00:00') : new Date();
        let streak = 0;
        for (let i = 0; i < 60; i++) {
            const d = new Date(base);
            d.setDate(base.getDate() - i);
            const key = toDateKey(d);
            const summary = computeDaySummary(getDayLog(allLogs, key), plan);
            if (summary.status === 'sage') {
                streak += 1;
            } else if (i === 0) {
                // Allow today to still be in progress without breaking yesterday's streak
                continue;
            } else {
                break;
            }
        }
        return streak;
    }

    function renderRingSvg(pct, colorVar, label) {
        const r = 24;
        const circ = 2 * Math.PI * r;
        const clamped = Math.max(0, Math.min(1, Number(pct) || 0));
        const dashOffset = circ * (1 - clamped);
        return `
            <svg class="nutri-ring-svg" viewBox="0 0 60 60" width="60" height="60" role="img" aria-label="${escapeHtml(label)} ${Math.round(clamped * 100)}%">
                <circle class="nutri-ring-track" cx="30" cy="30" r="${r}" />
                <circle class="nutri-ring-fill" cx="30" cy="30" r="${r}"
                    style="stroke:${colorVar};stroke-dasharray:${circ.toFixed(2)};stroke-dashoffset:${dashOffset.toFixed(2)};" />
            </svg>
        `;
    }

    function formatDisplayDate(dateKey) {
        const parts = String(dateKey || '').split('-');
        if (parts.length !== 3) return dateKey;
        const todayKey = toDateKey(new Date());
        const d = `${parts[2]}/${parts[1]}`;
        return dateKey === todayKey ? `Hôm nay · ${d}` : `Ngày ${d}`;
    }

    function renderView(container, opts = {}) {
        if (!container) return;

        instanceState.clientId = opts.clientId || instanceState.clientId || 'be-mi';
        instanceState.container = container;
        if (typeof opts.onChange === 'function') {
            instanceState.onChange = opts.onChange;
        }
        if (!instanceState.selectedDateKey || opts.resetDate) {
            instanceState.selectedDateKey = toDateKey(new Date());
        }

        const plan = resolvePlan({ clientId: instanceState.clientId, plan: opts.plan });
        const allLogs = loadAllLogs(instanceState.clientId);
        const dayKey = instanceState.selectedDateKey;
        const dayLog = getDayLog(allLogs, dayKey);
        const summary = computeDaySummary(dayLog, plan);
        const weekDays = getCurrentWeekDates();
        const streak = computeStreak(allLogs, plan, toDateKey(new Date()));

        const MealCard = global.MealCheckinCard;
        const mealsHtml = plan.meals.map(meal => {
            const entry = dayLog.meals && dayLog.meals[meal.id];
            return MealCard ? MealCard.render(meal, entry) : '';
        }).join('');

        const dotsHtml = weekDays.map(wd => {
            const wSummary = computeDaySummary(getDayLog(allLogs, wd.dateKey), plan);
            const isSelected = wd.dateKey === dayKey;
            const statusClass = wSummary.status === 'sage'
                ? 'is-sage'
                : (wSummary.status === 'amber' ? 'is-amber' : 'is-empty');
            const titleText = wSummary.status === 'sage'
                ? 'Đạt >=80% bữa + nước'
                : (wSummary.status === 'amber' ? 'Đạt một phần' : 'Chưa log');
            return `
                <button type="button"
                    class="nutri-day-dot-btn ${isSelected ? 'is-selected' : ''}"
                    data-action="select-date"
                    data-date-key="${wd.dateKey}"
                    aria-label="${wd.label} (${wd.dayNum}): ${titleText}">
                    <span class="nutri-day-dot-label ${wd.isToday ? 'is-today' : ''}">${wd.label}</span>
                    <span class="nutri-day-dot ${statusClass}">${wSummary.status === 'sage' ? '✓' : ''}</span>
                    <span class="nutri-day-dot-num mono">${wd.dayNum}</span>
                </button>
            `;
        }).join('');

        const waterLDisplay = formatLiters(summary.waterL);
        const waterTargetDisplay = formatLiters(summary.waterTargetL);
        const stepsDisplay = formatNumberVi(summary.steps);
        const stepsTargetDisplay = formatNumberVi(summary.stepsTarget);
        const sourceBadge = plan.source === 'nutrition_engine' && plan.label
            ? `<span class="nutri-source-badge nutri-source-live">${escapeHtml(plan.label)}</span>`
            : (plan.source === 'default_fallback'
                ? `<span class="nutri-source-badge">Mẫu</span>`
                : '');

        const engineStripHtml = (plan.bodyMetrics && plan.targets && plan.autoPortions) ? `
            <div class="nutri-macro-strip">
                <div class="nutri-macro-strip-top">
                    <span class="mono nutri-ms-kcal">${plan.targets.totalKcal} <small>kcal</small></span>
                    <span class="nutri-ms-meta mono">BMR ${plan.bodyMetrics.bmr} · TDEE ${plan.bodyMetrics.tdee}</span>
                    <span class="nutri-match-pill ${plan.autoPortions.isMatched ? 'is-sage' : 'is-amber'} mono">${plan.autoPortions.matchPct.kcal}%</span>
                </div>
                <div class="nutri-macro-strip-bars mono">
                    <span><b>P</b> ${plan.targets.proteinG}g (${plan.targets.proteinPct}%)</span>
                    <span><b>C</b> ${plan.targets.carbG}g (${plan.targets.carbPct}%)</span>
                    <span><b>F</b> ${plan.targets.fatG}g (${plan.targets.fatPct}%)</span>
                </div>
            </div>
        ` : '';

        container.innerHTML = `
            <div class="nutri-shell stack-md">
                <!-- Header row -->
                <div class="nutri-header-bar">
                    <div class="min-w-0">
                        <div class="nutri-eyebrow-row">
                            <span class="nutri-eyebrow">DINH DƯỠNG</span>
                            ${sourceBadge}
                        </div>
                        <h2 class="nutri-page-title">${escapeHtml(formatDisplayDate(dayKey))}</h2>
                    </div>
                    <div class="nutri-header-actions">
                        ${global.CoachNutritionModal ? `<button type="button" class="nutri-guide-btn nutri-coach-btn" data-action="open-coach" aria-label="Thiết lập dinh dưỡng"><span aria-hidden="true">⚙️</span><span>Thiết lập</span></button>` : ''}
                        <button type="button" class="nutri-guide-btn" data-action="open-guide">
                            <span aria-hidden="true">📏</span>
                            <span>Mẹo đo &amp; Đổi món</span>
                        </button>
                    </div>
                </div>

                ${engineStripHtml}

                <!-- 1. Top Summary Card -->
                <section class="card stack-md nutri-summary-card" aria-label="Tiến độ trong ngày">
                    <div class="nutri-rings-grid">
                        <div class="nutri-ring-item">
                            <div class="nutri-ring-wrap">
                                ${renderRingSvg(summary.mealPct, summary.mealPct >= 0.8 ? 'var(--sage)' : 'var(--mocha)', 'Bữa ăn')}
                                <span class="nutri-ring-center mono">${summary.completedMeals}/${summary.totalMeals}</span>
                            </div>
                            <span class="nutri-ring-label">Bữa ăn</span>
                            <span class="nutri-ring-sub mono">${summary.completedMeals}/${summary.totalMeals} bữa</span>
                        </div>

                        <div class="nutri-ring-item">
                            <div class="nutri-ring-wrap">
                                ${renderRingSvg(summary.waterPct, summary.waterPct >= 0.8 ? 'var(--sage)' : 'var(--tan)', 'Nước uống')}
                                <span class="nutri-ring-center mono">${Math.round(summary.waterPct * 100)}%</span>
                            </div>
                            <span class="nutri-ring-label">Nước uống</span>
                            <span class="nutri-ring-sub mono">${waterLDisplay}/${waterTargetDisplay} L</span>
                        </div>

                        <div class="nutri-ring-item">
                            <div class="nutri-ring-wrap">
                                ${renderRingSvg(summary.stepsPct, summary.stepsPct >= 0.8 ? 'var(--sage)' : 'var(--amber)', 'Bước chân')}
                                <span class="nutri-ring-center mono">${Math.round(summary.stepsPct * 100)}%</span>
                            </div>
                            <span class="nutri-ring-label">Bước chân</span>
                            <span class="nutri-ring-sub mono">${stepsDisplay}/${stepsTargetDisplay}</span>
                        </div>
                    </div>

                    <div class="nutri-quick-divider"></div>

                    <!-- Quick Water Controls -->
                    <div class="nutri-quick-row">
                        <span class="nutri-quick-label">💧 Cộng nhanh nước</span>
                        <div class="nutri-water-actions">
                            <button type="button" class="nutri-chip-btn" data-action="add-water" data-ml="250">+250ml</button>
                            <button type="button" class="nutri-chip-btn" data-action="add-water" data-ml="500">+500ml</button>
                            <button type="button" class="nutri-chip-btn nutri-chip-muted" data-action="add-water" data-ml="-250" aria-label="Bớt 250ml">-250</button>
                        </div>
                    </div>

                    <!-- Quick Steps Input -->
                    <div class="nutri-quick-row nutri-steps-row">
                        <label class="nutri-quick-label" for="nutriStepsInput">👟 Bước chân cuối ngày</label>
                        <div class="nutri-steps-input-wrap">
                            <input id="nutriStepsInput"
                                type="text"
                                inputMode="decimal"
                                autocomplete="off"
                                class="nutri-steps-input mono"
                                placeholder="vd: 7200"
                                value="${escapeHtml(dayLog.steps > 0 ? String(dayLog.steps) : '')}"
                                data-action="steps-input" />
                            <button type="button" class="nutri-steps-save-btn" data-action="save-steps">Lưu</button>
                        </div>
                    </div>
                </section>

                <!-- 2. Meal Check-in Cards -->
                <section class="stack-sm" aria-label="Danh sách bữa ăn theo bàn tay">
                    <div class="nutri-section-head">
                        <h3 class="nutri-section-title">Bữa ăn theo bàn tay</h3>
                        <span class="nutri-section-hint mono">${summary.completedMeals}/${summary.totalMeals} xong</span>
                    </div>
                    <div class="stack-sm">
                        ${mealsHtml}
                    </div>
                </section>

                <!-- 3. 7-Day Adherence Strip -->
                <section class="card stack-sm nutri-adherence-card" aria-label="Lịch sử tuân thủ 7 ngày">
                    <div class="nutri-adherence-head">
                        <div>
                            <h3 class="nutri-section-title" style="margin:0;">Tuân thủ 7 ngày</h3>
                            <p class="nutri-adherence-sub">Chạm vào ngày để xem hoặc cập nhật nhanh</p>
                        </div>
                        <span class="nutri-streak-pill mono">🔥 ${streak} ngày</span>
                    </div>

                    <div class="nutri-week-dots">
                        ${dotsHtml}
                    </div>

                    <div class="nutri-legend-row">
                        <span class="nutri-legend-item"><span class="nutri-legend-dot is-sage"></span>≥80% bữa + nước</span>
                        <span class="nutri-legend-item"><span class="nutri-legend-dot is-amber"></span>Một phần</span>
                        <span class="nutri-legend-item"><span class="nutri-legend-dot is-empty"></span>Chưa log</span>
                    </div>
                </section>
            </div>
        `;

        bindEvents(container);
    }

    function commitDayLog(dateKey, updater) {
        const allLogs = loadAllLogs(instanceState.clientId);
        const dayLog = getDayLog(allLogs, dateKey);
        updater(dayLog);
        dayLog.updatedAt = new Date().toISOString();
        allLogs[dateKey] = dayLog;
        saveAllLogs(instanceState.clientId, allLogs);

        if (typeof instanceState.onChange === 'function') {
            try {
                instanceState.onChange({
                    clientId: instanceState.clientId,
                    dateKey,
                    dayLog,
                    allLogs
                });
            } catch (e) {}
        }

        renderView(instanceState.container, {
            clientId: instanceState.clientId,
            onChange: instanceState.onChange
        });
    }

    function saveStepsFromInput(container) {
        const input = container.querySelector('#nutriStepsInput');
        if (!input) return;
        const parsed = parseStepsInput(input.value);
        if (!Number.isFinite(parsed)) {
            input.value = '';
            return;
        }
        commitDayLog(instanceState.selectedDateKey, (dayLog) => {
            dayLog.steps = Math.max(0, parsed);
            dayLog.stepsRaw = input.value;
        });
    }

    function bindEvents(container) {
        container.querySelectorAll('[data-action="add-water"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const delta = parseInt(btn.getAttribute('data-ml'), 10) || 0;
                commitDayLog(instanceState.selectedDateKey, (dayLog) => {
                    dayLog.waterMl = Math.max(0, (Number(dayLog.waterMl) || 0) + delta);
                });
            });
        });

        container.querySelectorAll('[data-action="toggle-meal"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const mealId = btn.getAttribute('data-meal-id');
                if (!mealId) return;
                commitDayLog(instanceState.selectedDateKey, (dayLog) => {
                    const prev = dayLog.meals[mealId] || {};
                    dayLog.meals[mealId] = Object.assign({}, prev, { done: !prev.done });
                });
            });
        });

        container.querySelectorAll('[data-action="toggle-swap"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const mealId = btn.getAttribute('data-meal-id');
                if (!mealId) return;
                commitDayLog(instanceState.selectedDateKey, (dayLog) => {
                    const prev = dayLog.meals[mealId] || {};
                    dayLog.meals[mealId] = Object.assign({}, prev, { swapMediumFat: !prev.swapMediumFat });
                });
            });
        });

        container.querySelectorAll('[data-action="select-date"]').forEach(btn => {
            btn.addEventListener('click', () => {
                const targetKey = btn.getAttribute('data-date-key');
                if (!targetKey) return;
                instanceState.selectedDateKey = targetKey;
                renderView(container, {
                    clientId: instanceState.clientId,
                    onChange: instanceState.onChange
                });
            });
        });

        const guideBtn = container.querySelector('[data-action="open-guide"]');
        if (guideBtn) {
            guideBtn.addEventListener('click', () => {
                if (global.PlatingGuideModal && typeof global.PlatingGuideModal.open === 'function') {
                    global.PlatingGuideModal.open();
                }
            });
        }

        const coachBtn = container.querySelector('[data-action="open-coach"]');
        if (coachBtn) {
            coachBtn.addEventListener('click', () => {
                if (global.CoachNutritionModal && typeof global.CoachNutritionModal.open === 'function') {
                    global.CoachNutritionModal.open({
                        clientId: instanceState.clientId,
                        onSave: (savedCfg) => {
                            if (typeof instanceState.onChange === 'function') {
                                try {
                                    instanceState.onChange({
                                        clientId: instanceState.clientId,
                                        type: 'nutrition_config',
                                        config: savedCfg
                                    });
                                } catch (e) {}
                            }
                            renderView(container, {
                                clientId: instanceState.clientId,
                                onChange: instanceState.onChange
                            });
                        }
                    });
                }
            });
        }

        const saveStepsBtn = container.querySelector('[data-action="save-steps"]');
        if (saveStepsBtn) {
            saveStepsBtn.addEventListener('click', () => saveStepsFromInput(container));
        }

        const stepsInput = container.querySelector('#nutriStepsInput');
        if (stepsInput) {
            stepsInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    saveStepsFromInput(container);
                }
            });
            stepsInput.addEventListener('change', () => saveStepsFromInput(container));
        }
    }

    function getLogsForSync(clientId) {
        return loadAllLogs(clientId || instanceState.clientId);
    }

    const api = {
        DEFAULT_PLAN,
        WEEKDAY_LABELS,
        toDateKey,
        getCurrentWeekDates,
        parseDecimalComma,
        parseStepsInput,
        formatLiters,
        formatNumberVi,
        resolvePlan,
        loadAllLogs,
        saveAllLogs,
        computeDaySummary,
        computeStreak,
        getLogsForSync,
        render: renderView
    };

    global.ClientNutritionView = api;
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }
})(typeof window !== 'undefined' ? window : globalThis);
