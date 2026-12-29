/**
 * ClientNutritionView — 100% English Daily Nutrition Check-in backed by IndexedDB
 * and connected to MiTrack v9 Delta Sync Engine.
 */
import * as idbStore from '../../storage/idbStore.js';
import * as engine from './nutritionEngine.js';
import { renderMealCard } from './MealCheckinCard.js';
import { openPlatingGuide } from './PlatingGuideModal.js';
import { openNutritionSetup } from './CoachNutritionModal.js';
import { openMealScanModal } from './MealScanModal.js';
import { icon } from '../../ui/icons.js';

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const instanceState = {
  clientId: 'be-mi',
  selectedDateKey: null,
  container: null,
  onChange: null,
  onShare: null,
  openPlateMealIds: new Set(),
  initializedPlateDefault: false,
  ideaIndexByMeal: new Map()
};

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function toDateKey(dateObj) {
  const d = dateObj instanceof Date ? dateObj : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getCurrentWeekDates(anchorDate) {
  const base = anchorDate instanceof Date ? new Date(anchorDate) : new Date();
  base.setHours(0, 0, 0, 0);
  const jsDay = base.getDay();
  const diffToMon = jsDay === 0 ? -6 : 1 - jsDay;
  const mon = new Date(base);
  mon.setDate(base.getDate() + diffToMon);
  const todayKey = toDateKey(new Date());

  return WEEKDAY_LABELS.map((label, idx) => {
    const d = new Date(mon);
    d.setDate(mon.getDate() + idx);
    const key = toDateKey(d);
    return { label, dateKey: key, dayNum: d.getDate(), isToday: key === todayKey };
  });
}

export function parseDecimalComma(raw) {
  const cleaned = String(raw == null ? '' : raw).trim().replace(/\s+/g, '');
  if (!cleaned) return 0;
  if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) return parseInt(cleaned.replace(/\./g, ''), 10) || 0;
  if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) return parseInt(cleaned.replace(/,/g, ''), 10) || 0;
  const num = parseFloat(cleaned.replace(',', '.'));
  return Number.isFinite(num) && num >= 0 ? num : NaN;
}

export function parseStepsInput(raw) {
  const num = parseDecimalComma(raw);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : NaN;
}

export function formatLiters(val) {
  return Math.max(0, Number(val) || 0).toFixed(1);
}

export function formatNumber(val) {
  return Math.max(0, Math.round(Number(val) || 0)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function getDayLog(allLogs, dateKey) {
  const existing = allLogs && allLogs[dateKey];
  if (!existing || typeof existing !== 'object') {
    return { waterMl: 0, steps: 0, stepsRaw: '', meals: {}, updatedAt: null, updatedAtMs: 0 };
  }
  return {
    waterMl: Math.max(0, Math.round(Number(existing.waterMl) || 0)),
    steps: Math.max(0, Math.round(Number(existing.steps) || 0)),
    stepsRaw: existing.stepsRaw != null ? String(existing.stepsRaw) : (existing.steps ? String(existing.steps) : ''),
    meals: existing.meals && typeof existing.meals === 'object' ? existing.meals : {},
    updatedAt: existing.updatedAt || null,
    updatedAtMs: Number(existing.updatedAtMs) || 0
  };
}

export function computeDaySummary(dayLog, plan) {
  const totalMeals = plan.meals.length;
  const completedMeals = plan.meals.filter((m) => dayLog.meals && dayLog.meals[m.id] && dayLog.meals[m.id].done).length;
  const waterL = Math.round((dayLog.waterMl / 1000) * 100) / 100;
  const mealPct = totalMeals > 0 ? Math.min(1, completedMeals / totalMeals) : 0;
  const waterPct = plan.waterTargetL > 0 ? Math.min(1, waterL / plan.waterTargetL) : 0;
  const stepsPct = plan.stepsTarget > 0 ? Math.min(1, dayLog.steps / plan.stepsTarget) : 0;

  let status = 'none';
  const hasAnyLog = completedMeals > 0 || dayLog.waterMl > 0 || dayLog.steps > 0;
  if (mealPct >= 0.8 && waterPct >= 0.8) status = 'sage';
  else if (hasAnyLog) status = 'amber';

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

export function computeStreak(allLogs, plan, referenceDateKey) {
  const base = referenceDateKey ? new Date(`${referenceDateKey}T00:00:00`) : new Date();
  let streak = 0;
  for (let i = 0; i < 60; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const key = toDateKey(d);
    const summary = computeDaySummary(getDayLog(allLogs, key), plan);
    if (summary.status === 'sage') streak += 1;
    else if (i === 0) continue;
    else break;
  }
  return streak;
}

function renderRingSvg(pct, colorVar, label) {
  const r = 24;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, Number(pct) || 0));
  const dashOffset = circ * (1 - clamped);
  const pctNum = Math.round(clamped * 100);
  return `
    <svg class="nutri-ring-svg" viewBox="0 0 60 60" width="60" height="60" role="img" aria-label="${escapeHtml(label)} ${pctNum}%">
      <title>${escapeHtml(label)}: ${pctNum}%</title>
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
  return dateKey === todayKey ? `Today · ${d}` : `Date ${d}`;
}

async function commitDayLog(dateKey, updater) {
  const allLogs = { ...idbStore.getNutritionLogs(instanceState.clientId) };
  const dayLog = getDayLog(allLogs, dateKey);
  updater(dayLog);
  const now = Date.now();
  dayLog.updatedAt = new Date(now).toISOString();
  dayLog.updatedAtMs = now;
  allLogs[dateKey] = dayLog;
  await idbStore.saveNutritionLogs(instanceState.clientId, allLogs);

  if (typeof instanceState.onChange === 'function') {
    instanceState.onChange({
      type: 'nutrition_log',
      clientId: instanceState.clientId,
      dateKey,
      dayLog,
      allLogs
    });
  }
  renderNutritionView(instanceState.container, {
    clientId: instanceState.clientId,
    onChange: instanceState.onChange,
    onShare: instanceState.onShare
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

function bindDelegatedEvents(container) {
  if (!container || container.dataset.nutriBound === '1') return;
  container.dataset.nutriBound = '1';

  container.addEventListener('click', (evt) => {
    const btn = evt.target.closest('[data-action]');
    if (!btn || !container.contains(btn)) return;
    const action = btn.getAttribute('data-action');
    const mealId = btn.getAttribute('data-meal-id') || '';

    if (action === 'add-water') {
      const delta = parseInt(btn.getAttribute('data-ml'), 10) || 0;
      commitDayLog(instanceState.selectedDateKey, (dayLog) => {
        dayLog.waterMl = Math.max(0, (Number(dayLog.waterMl) || 0) + delta);
      });
      return;
    }

    if (action === 'toggle-meal' && mealId) {
      commitDayLog(instanceState.selectedDateKey, (dayLog) => {
        const prev = dayLog.meals[mealId] || {};
        dayLog.meals[mealId] = { ...prev, done: !prev.done };
      });
      return;
    }

    if (action === 'toggle-swap' && mealId) {
      commitDayLog(instanceState.selectedDateKey, (dayLog) => {
        const prev = dayLog.meals[mealId] || {};
        dayLog.meals[mealId] = { ...prev, swapMediumFat: !prev.swapMediumFat };
      });
      return;
    }

    if (action === 'toggle-plate' && mealId) {
      if (instanceState.openPlateMealIds.has(mealId)) instanceState.openPlateMealIds.delete(mealId);
      else instanceState.openPlateMealIds.add(mealId);
      renderNutritionView(container, {
        clientId: instanceState.clientId,
        onChange: instanceState.onChange,
        onShare: instanceState.onShare
      });
      return;
    }

    if (action === 'shuffle-idea' && mealId) {
      const cur = Number(instanceState.ideaIndexByMeal.get(mealId)) || 0;
      instanceState.ideaIndexByMeal.set(mealId, (cur + 1) % 4);
      instanceState.openPlateMealIds.add(mealId);
      renderNutritionView(container, {
        clientId: instanceState.clientId,
        onChange: instanceState.onChange,
        onShare: instanceState.onShare
      });
      return;
    }

    if (action === 'scan-meal' && mealId) {
      const activePlan = engine.getDailyPlan(instanceState.clientId);
      const meal = activePlan?.meals?.find((m) => m.id === mealId);
      if (!meal) return;
      const allLogs = idbStore.getNutritionLogs(instanceState.clientId);
      const dayLog = getDayLog(allLogs, instanceState.selectedDateKey);
      const currentEntry = dayLog.meals?.[mealId] || {};
      openMealScanModal({
        meal,
        currentEntry,
        onApply: ({ swapMediumFat, aiScan }) => {
          commitDayLog(instanceState.selectedDateKey, (draft) => {
            const prev = draft.meals[mealId] || {};
            draft.meals[mealId] = {
              ...prev,
              done: true,
              swapMediumFat: !!swapMediumFat,
              aiScan
            };
          });
        }
      });
      return;
    }

    if (action === 'select-date') {
      const targetKey = btn.getAttribute('data-date-key');
      if (!targetKey) return;
      instanceState.selectedDateKey = targetKey;
      renderNutritionView(container, {
        clientId: instanceState.clientId,
        onChange: instanceState.onChange,
        onShare: instanceState.onShare
      });
      return;
    }

    if (action === 'open-guide') {
      openPlatingGuide();
      return;
    }

    if (action === 'share-meal-plan') {
      if (typeof instanceState.onShare === 'function') instanceState.onShare();
      else if (typeof window !== 'undefined' && typeof window.openShareCardModal === 'function') window.openShareCardModal('nutrition');
      return;
    }

    if (action === 'open-coach') {
      openNutritionSetup({
        clientId: instanceState.clientId,
        onSave: (savedCfg) => {
          if (typeof instanceState.onChange === 'function') {
            instanceState.onChange({
              type: 'nutrition_config',
              clientId: instanceState.clientId,
              config: savedCfg
            });
          }
          renderNutritionView(container, {
            clientId: instanceState.clientId,
            onChange: instanceState.onChange,
            onShare: instanceState.onShare
          });
        }
      });
      return;
    }

    if (action === 'save-steps') {
      saveStepsFromInput(container);
    }
  });

  container.addEventListener('keydown', (evt) => {
    if (evt.target && evt.target.id === 'nutriStepsInput' && evt.key === 'Enter') {
      evt.preventDefault();
      saveStepsFromInput(container);
    }
  });

  container.addEventListener('change', (evt) => {
    if (evt.target && evt.target.id === 'nutriStepsInput') {
      saveStepsFromInput(container);
    }
  });
}

export function renderNutritionView(container, opts = {}) {
  if (!container) return;
  const nextClientId = opts.clientId || instanceState.clientId || 'be-mi';
  if (nextClientId !== instanceState.clientId) {
    instanceState.initializedPlateDefault = false;
    instanceState.openPlateMealIds.clear();
  }
  instanceState.clientId = nextClientId;
  instanceState.container = container;
  if (typeof opts.onChange === 'function') instanceState.onChange = opts.onChange;
  if (typeof opts.onShare === 'function') instanceState.onShare = opts.onShare;
  if (!instanceState.selectedDateKey || opts.resetDate) instanceState.selectedDateKey = toDateKey(new Date());

  const plan = engine.getDailyPlan(instanceState.clientId);
  const allLogs = idbStore.getNutritionLogs(instanceState.clientId);
  const dayKey = instanceState.selectedDateKey;
  const dayLog = getDayLog(allLogs, dayKey);
  const summary = computeDaySummary(dayLog, plan);
  const weekDays = getCurrentWeekDates();
  const streak = computeStreak(allLogs, plan, toDateKey(new Date()));

  if (!instanceState.initializedPlateDefault && plan.meals.length > 0) {
    instanceState.initializedPlateDefault = true;
    const firstOpen = plan.meals.find((m) => !(dayLog.meals && dayLog.meals[m.id] && dayLog.meals[m.id].done)) || plan.meals[0];
    if (firstOpen) instanceState.openPlateMealIds.add(firstOpen.id);
  }

  const mealsHtml = plan.meals.map((meal) => renderMealCard(
    meal,
    dayLog.meals && dayLog.meals[meal.id],
    {
      plateOpen: instanceState.openPlateMealIds.has(meal.id),
      ideaIndex: instanceState.ideaIndexByMeal.get(meal.id) || 0
    }
  )).join('');

  const dotsHtml = weekDays.map((wd) => {
    const wSummary = computeDaySummary(getDayLog(allLogs, wd.dateKey), plan);
    const isSelected = wd.dateKey === dayKey;
    const statusClass = wSummary.status === 'sage' ? 'is-sage' : (wSummary.status === 'amber' ? 'is-amber' : 'is-empty');
    const titleText = wSummary.status === 'sage' ? '≥80% meals + water' : (wSummary.status === 'amber' ? 'Partial' : 'Not logged');
    return `
      <button type="button"
        class="nutri-day-dot-btn ${isSelected ? 'is-selected' : ''}"
        data-action="select-date"
        data-date-key="${wd.dateKey}"
        aria-pressed="${isSelected ? 'true' : 'false'}"
        aria-label="${wd.label} (${wd.dayNum}): ${titleText}">
        <span class="nutri-day-dot-label ${wd.isToday ? 'is-today' : ''}">${wd.label}</span>
        <span class="nutri-day-dot ${statusClass}">${wSummary.status === 'sage' ? '✓' : ''}</span>
        <span class="nutri-day-dot-num mono">${wd.dayNum}</span>
      </button>
    `;
  }).join('');

  container.innerHTML = `
    <div class="nutri-shell stack-md">
      <div class="nutri-header-bar">
        <div class="min-w-0">
          <div class="nutri-eyebrow-row">
            <span class="nutri-eyebrow">NUTRITION</span>
            <span class="nutri-source-badge nutri-source-live">${escapeHtml(plan.label)}</span>
          </div>
          <h2 class="nutri-page-title">${escapeHtml(formatDisplayDate(dayKey))}</h2>
        </div>
        <div class="nutri-header-actions">
          <button type="button" class="nutri-guide-btn nutri-icon-only-btn" data-action="share-meal-plan" aria-label="Share meal plan card" title="Share 2× editorial card">
            ${icon('share', 15)}
          </button>
          <button type="button" class="nutri-guide-btn nutri-coach-btn" data-action="open-coach" aria-label="Nutrition setup">
            ${icon('sliders', 15)}<span>Setup</span>
          </button>
          <button type="button" class="nutri-guide-btn" data-action="open-guide">
            ${icon('ruler', 15)}<span>Guide</span>
          </button>
        </div>
      </div>

      <div class="nutri-layout-grid">
        <div class="nutri-macro-strip nutri-area-macro">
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

        <section class="card stack-md nutri-summary-card nutri-area-summary" aria-label="Daily progress">
          <div class="nutri-rings-grid">
            <div class="nutri-ring-item">
              <div class="nutri-ring-wrap">
                ${renderRingSvg(summary.mealPct, summary.mealPct >= 0.8 ? 'var(--sage)' : 'var(--accent)', 'Meals')}
                <span class="nutri-ring-center mono">${summary.completedMeals}/${summary.totalMeals}</span>
              </div>
              <span class="nutri-ring-label">Meals</span>
              <span class="nutri-ring-sub mono">${summary.completedMeals}/${summary.totalMeals} meals</span>
            </div>

            <div class="nutri-ring-item">
              <div class="nutri-ring-wrap">
                ${renderRingSvg(summary.waterPct, summary.waterPct >= 0.8 ? 'var(--sage)' : 'var(--chart-secondary)', 'Hydration')}
                <span class="nutri-ring-center mono">${Math.round(summary.waterPct * 100)}%</span>
              </div>
              <span class="nutri-ring-label">Hydration</span>
              <span class="nutri-ring-sub mono">${formatLiters(summary.waterL)}/${formatLiters(summary.waterTargetL)} L</span>
            </div>

            <div class="nutri-ring-item">
              <div class="nutri-ring-wrap">
                ${renderRingSvg(summary.stepsPct, summary.stepsPct >= 0.8 ? 'var(--sage)' : 'var(--amber)', 'Steps')}
                <span class="nutri-ring-center mono">${Math.round(summary.stepsPct * 100)}%</span>
              </div>
              <span class="nutri-ring-label">Steps</span>
              <span class="nutri-ring-sub mono">${formatNumber(summary.steps)}/${formatNumber(summary.stepsTarget)}</span>
            </div>
          </div>

          <div class="nutri-quick-divider"></div>

          <div class="nutri-quick-row">
            <span class="nutri-quick-label">${icon('droplet', 15)}<span>Quick Hydration</span></span>
            <div class="nutri-water-actions">
              <button type="button" class="nutri-chip-btn" data-action="add-water" data-ml="250">+250ml</button>
              <button type="button" class="nutri-chip-btn" data-action="add-water" data-ml="500">+500ml</button>
              <button type="button" class="nutri-chip-btn nutri-chip-muted" data-action="add-water" data-ml="-250" aria-label="Subtract 250ml">-250</button>
            </div>
          </div>

          <div class="nutri-quick-row nutri-steps-row">
            <label class="nutri-quick-label" for="nutriStepsInput">${icon('footprints', 15)}<span>End-of-Day Steps</span></label>
            <div class="nutri-steps-input-wrap">
              <input id="nutriStepsInput"
                type="text"
                inputMode="decimal"
                autocomplete="off"
                class="nutri-steps-input mono"
                placeholder="e.g. 7200"
                value="${escapeHtml(dayLog.steps > 0 ? String(dayLog.steps) : '')}"
                data-action="steps-input" />
              <button type="button" class="nutri-steps-save-btn" data-action="save-steps">Save</button>
            </div>
          </div>
        </section>

        <section class="stack-sm nutri-meals-section nutri-area-meals" aria-label="Hand-portion meals">
          <div class="nutri-section-head">
            <h3 class="nutri-section-title">Hand-Portion Meals</h3>
            <span class="nutri-section-hint mono">${summary.completedMeals}/${summary.totalMeals} done</span>
          </div>
          <div class="stack-sm">${mealsHtml}</div>
        </section>

        <section class="card stack-sm nutri-adherence-card nutri-area-adherence" aria-label="7-day adherence">
          <div class="nutri-adherence-head">
            <div>
              <h3 class="nutri-section-title">7-Day Adherence</h3>
              <p class="nutri-adherence-sub">Tap any day to review or update</p>
            </div>
            <span class="nutri-streak-pill mono">${icon('flame', 13)}<span>${streak}-day streak</span></span>
          </div>
          <div class="nutri-week-dots">${dotsHtml}</div>
          <div class="nutri-legend-row">
            <span class="nutri-legend-item"><span class="nutri-legend-dot is-sage"></span>≥80% meals + water</span>
            <span class="nutri-legend-item"><span class="nutri-legend-dot is-amber"></span>Partial</span>
            <span class="nutri-legend-item"><span class="nutri-legend-dot is-empty"></span>Not logged</span>
          </div>
        </section>
      </div>
    </div>
  `;

  bindDelegatedEvents(container);
}
