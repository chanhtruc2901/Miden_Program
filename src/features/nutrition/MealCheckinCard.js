/**
 * MealCheckinCard — 100% English hand-portion meal card with sage completion state
 * and medium-fat protein swap reminder (-0.5 thumb fat).
 */

import { icon } from '../../ui/icons.js';

export const PORTION_META = [
  { key: 'protein', icon: '🥩', label: 'Lean Protein', unit: 'palm', plural: 'palms' },
  { key: 'carb', icon: '🍚', label: 'Carbs', unit: 'cupped handful', plural: 'cupped handfuls' },
  { key: 'veggie', icon: '🥦', label: 'Veggies', unit: 'fist', plural: 'fists' },
  { key: 'fat', icon: '🥑', label: 'Healthy Fats', unit: 'thumb', plural: 'thumbs' }
];

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function formatPortion(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return '0';
  const rounded = Math.round(num * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function pluralUnit(val, singular, plural) {
  return Number(val) > 1 ? plural : singular;
}

export function renderMealCard(meal, logEntry) {
  const entry = logEntry || {};
  const done = !!entry.done;
  const swappedMediumFat = !!entry.swapMediumFat;
  const portions = meal && meal.portions ? meal.portions : {};
  const baseFat = Number(portions.fat) || 0;
  const effectiveFat = swappedMediumFat ? Math.max(0, Math.round((baseFat - 0.5) * 10) / 10) : baseFat;
  const hasProtein = (Number(portions.protein) || 0) > 0;

  const mainRows = PORTION_META.map((meta) => {
    const rawVal = meta.key === 'fat' ? effectiveFat : (Number(portions[meta.key]) || 0);
    if (rawVal <= 0 && !(meta.key === 'fat' && swappedMediumFat && baseFat > 0)) return '';
    const label = (meta.key === 'protein' && swappedMediumFat) ? 'Medium-Fat Protein' : meta.label;
    const unitText = pluralUnit(rawVal, meta.unit, meta.plural);
    const fatAdjustedNote = (meta.key === 'fat' && swappedMediumFat && baseFat > 0)
      ? '<span class="nutri-portion-delta mono">-0.5</span>'
      : '';
    return `
      <div class="nutri-portion-row">
        <span class="nutri-portion-icon" aria-hidden="true">${meta.icon}</span>
        <span class="nutri-portion-label">${escapeHtml(label)}</span>
        <span class="nutri-portion-value">
          <span class="mono nutri-portion-num">${escapeHtml(formatPortion(rawVal))}</span>
          <span class="nutri-portion-unit">${escapeHtml(unitText)}</span>
          ${fatAdjustedNote}
        </span>
      </div>
    `;
  }).filter(Boolean).join('');

  const extras = [];
  if ((Number(portions.fruit) || 0) > 0) {
    const fVal = Number(portions.fruit);
    extras.push(`<span class="nutri-extra-pill"><span aria-hidden="true">🍎</span> <span class="mono">${escapeHtml(formatPortion(fVal))}</span> ${fVal > 1 ? 'handfuls' : 'handful'}</span>`);
  }
  const dairyUnit = (meal && meal.dairyUnit) ? meal.dairyUnit : 'scoop';
  if ((Number(portions.dairy) || 0) > 0) {
    const dVal = Number(portions.dairy);
    const dLabel = dVal > 1 ? (dairyUnit === 'pouch' ? 'pouches' : `${dairyUnit}s`) : dairyUnit;
    extras.push(`<span class="nutri-extra-pill"><span aria-hidden="true">🥛</span> <span class="mono">${escapeHtml(formatPortion(dVal))}</span> ${escapeHtml(dLabel)}</span>`);
  }
  const extrasHtml = extras.length > 0
    ? `<div class="nutri-extras-row">${extras.join('<span class="nutri-extra-dot" aria-hidden="true">•</span>')}</div>`
    : '';

  const aiScan = entry.aiScan && entry.aiScan.portions ? entry.aiScan : null;
  const aiBadgeHtml = aiScan
    ? `<div class="nutri-ai-badge mono">${icon('sparkles', 12)}<span>AI Scan · ${formatPortion(aiScan.portions.protein)}P · ${formatPortion(aiScan.portions.carb)}C · ${formatPortion(aiScan.portions.veggie)}V · ${formatPortion(aiScan.portions.fat)}F</span></div>`
    : '';

  const scanBtnHtml = `
    <button type="button"
      class="nutri-scan-btn"
      data-action="scan-meal"
      data-meal-id="${escapeHtml(meal.id)}"
      aria-label="Scan plate for ${escapeHtml(meal.name || 'meal')}">
      ${icon('camera', 14)}
      <span>Scan Plate</span>
    </button>
  `;

  const swapBtnHtml = hasProtein ? `
    <button type="button"
      class="nutri-swap-toggle ${swappedMediumFat ? 'is-active' : ''}"
      data-action="toggle-swap"
      data-meal-id="${escapeHtml(meal.id)}"
      aria-pressed="${swappedMediumFat ? 'true' : 'false'}">
      ${swappedMediumFat ? 'Medium-fat swap active' : 'Swap to medium-fat protein?'}
    </button>
  ` : '';

  const swapAlertHtml = swappedMediumFat ? `
    <div class="nutri-swap-alert" role="status">
      <span aria-hidden="true">${icon('warning', 14)}</span>
      <span>Swapped to medium-fat protein: reduce oil/fat by <strong><span class="mono">0.5</span> thumb</strong> in this meal.</span>
    </div>
  ` : '';

  const mealIconHtml = meal && meal.icon ? `<span class="nutri-meal-icon" aria-hidden="true">${escapeHtml(meal.icon)}</span>` : '';

  return `
    <article class="card nutri-meal-card ${done ? 'is-done' : ''}" data-meal-id="${escapeHtml(meal.id)}">
      <div class="nutri-meal-head">
        <div class="min-w-0">
          <div class="nutri-meal-title-row">
            ${mealIconHtml}
            <h3 class="nutri-meal-title">${escapeHtml(meal.name || 'Meal')}</h3>
            ${done ? '<span class="nutri-done-badge">Completed</span>' : ''}
          </div>
          ${meal.subtitle ? `<p class="nutri-meal-sub">${escapeHtml(meal.subtitle)}</p>` : ''}
        </div>
        <button type="button"
          class="nutri-check-btn ${done ? 'is-done' : ''}"
          data-action="toggle-meal"
          data-meal-id="${escapeHtml(meal.id)}"
          aria-pressed="${done ? 'true' : 'false'}"
          aria-label="${done ? 'Uncheck ' : 'Complete '}${escapeHtml(meal.name || 'meal')}">
          <span class="nutri-check-icon" aria-hidden="true">${done ? '✓' : ''}</span>
          <span>${done ? 'Done' : 'Complete'}</span>
        </button>
      </div>
      <div class="nutri-portions-list">
        ${mainRows}
        ${extrasHtml}
      </div>
      ${aiBadgeHtml}
      ${swapAlertHtml}
      <div class="nutri-meal-foot">${scanBtnHtml}${swapBtnHtml}</div>
    </article>
  `;
}
