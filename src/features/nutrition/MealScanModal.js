/**
 * MealScanModal — AI Plate Portion Estimator Bottom Sheet (100% English, Zero-Storage).
 * Flow: Camera/Gallery -> Client JPEG compression (<=1024px) -> Gemini Flash Vision via Edge Function
 *       (or Try Demo Preview offline) -> Hand-portion comparison & ±0.5 tweak -> Apply & Mark Done.
 */
import {
  compressImageToBase64,
  estimateMealPortions,
  buildDemoPlateEstimate,
  roundHalfPortion
} from '../../services/mealVisionApi.js';
import { openModal, closeModal } from '../../ui/modalManager.js';
import { icon } from '../../ui/icons.js';

const PORTION_ROWS = [
  { key: 'protein', icon: '🥩', label: 'Protein', unit: 'palm', plural: 'palms' },
  { key: 'carb', icon: '🍚', label: 'Carbs', unit: 'cupped handful', plural: 'cupped handfuls' },
  { key: 'veggie', icon: '🥦', label: 'Veggies', unit: 'fist', plural: 'fists' },
  { key: 'fat', icon: '🥑', label: 'Healthy Fats', unit: 'thumb', plural: 'thumbs' },
  { key: 'fruit', icon: '🍎', label: 'Fruit', unit: 'handful', plural: 'handfuls' },
  { key: 'dairy', icon: '🥛', label: 'Dairy / Whey', unit: 'serving', plural: 'servings' }
];

let scanState = {
  meal: null,
  onApply: null,
  step: 'capture', // 'capture' | 'loading' | 'review'
  photo: null,
  hint: '',
  errorMsg: '',
  estimate: null,
  adjusted: null,
  swapMediumFat: false
};

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmt(val) {
  const n = roundHalfPortion(val);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function ensureContainer() {
  let el = document.getElementById('mealScanModal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mealScanModal';
    el.className = 'hidden modal-backdrop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'mealScanTitle');
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('click', (e) => {
      if (e.target === el) closeMealScanModal();
    });
    document.body.appendChild(el);
  }
  return el;
}

function renderCaptureHtml() {
  const mealName = escapeHtml(scanState.meal?.name || 'Meal');
  const photoPreview = scanState.photo
    ? `
      <div class="scan-photo-wrap">
        <img src="${scanState.photo.previewDataUrl}" alt="Selected plate preview" class="scan-photo-img" />
        <div class="scan-photo-meta mono">${scanState.photo.width}×${scanState.photo.height} · ${scanState.photo.sizeKb} KB JPEG · Not uploaded to storage</div>
      </div>
    `
    : `
      <div class="scan-empty-drop">
        <div class="scan-drop-icon" aria-hidden="true">${icon('camera', 26)}</div>
        <p class="scan-drop-title">Snap your cooked &amp; plated meal</p>
        <p class="scan-drop-sub">Images are compressed on-device and discarded immediately after portion estimation.</p>
      </div>
    `;

  const errorHtml = scanState.errorMsg
    ? `<div class="scan-error-box">${icon('warning', 15)}<span>${escapeHtml(scanState.errorMsg)}</span></div>`
    : '';

  return `
    ${photoPreview}
    <div class="scan-source-row">
      <label class="btn btn-secondary scan-file-btn">
        ${icon('camera', 16)}
        <span>Take Photo</span>
        <input id="mealScanCameraInput" type="file" accept="image/*" capture="environment" class="hidden" />
      </label>
      <label class="btn btn-secondary scan-file-btn">
        ${icon('upload', 16)}
        <span>Choose Library</span>
        <input id="mealScanGalleryInput" type="file" accept="image/*" class="hidden" />
      </label>
    </div>

    <div>
      <label for="mealScanHintInput" class="form-label">Optional Dish / Oil Hint</label>
      <input id="mealScanHintInput" type="text" class="field-input" value="${escapeHtml(scanState.hint)}" placeholder="e.g., salmon, stir-fried with oil, phở bò…" />
    </div>

    ${errorHtml}

    <div class="stack-sm">
      <button id="mealScanAnalyzeBtn" type="button" class="btn btn-primary nutri-full-btn" ${scanState.photo ? '' : 'disabled'}>
        ${icon('sparkles', 16)}
        <span>Analyze Plate with AI</span>
      </button>
      <button id="mealScanDemoBtn" type="button" class="btn btn-secondary nutri-full-btn">
        Try Demo Preview (Offline)
      </button>
    </div>
  `;
}

function renderLoadingHtml() {
  return `
    <div class="empty-state-card scan-loading-box">
      <div class="scan-drop-icon" aria-hidden="true">${icon('sparkles', 22)}</div>
      <p class="empty-state-title">Estimating hand portions…</p>
      <p class="empty-state-sub">Identifying cooked foods, proteins, carbs, veggies &amp; visible oils.</p>
    </div>
  `;
}

function renderReviewHtml() {
  const est = scanState.estimate;
  const target = scanState.meal?.portions || {};
  const confCls = est.confidence === 'high' ? 'is-sage' : (est.confidence === 'low' ? 'is-danger' : 'is-amber');
  const confText = `${est.confidence.charAt(0).toUpperCase()}${est.confidence.slice(1)} confidence`;

  const foodsHtml = (est.foods || []).length > 0
    ? `<div class="nutri-swap-chips">${est.foods.map((f) => `<span class="nutri-swap-chip">${escapeHtml(f)}</span>`).join('')}</div>`
    : '';

  const rowsHtml = PORTION_ROWS.map((row) => {
    const tVal = roundHalfPortion(target[row.key] || 0);
    const eVal = roundHalfPortion(scanState.adjusted[row.key] || 0);
    if (tVal === 0 && eVal === 0 && (row.key === 'fruit' || row.key === 'dairy')) return '';

    const diff = Math.round((eVal - tVal) * 10) / 10;
    const diffText = diff === 0 ? 'On target' : `${diff > 0 ? '+' : ''}${diff}`;
    const diffCls = diff === 0 ? 'is-sage' : (Math.abs(diff) <= 0.5 ? 'is-amber' : 'is-danger');

    return `
      <div class="scan-portion-row">
        <div class="scan-pr-left">
          <span class="nutri-portion-icon" aria-hidden="true">${row.icon}</span>
          <div class="min-w-0">
            <div class="scan-pr-name">${escapeHtml(row.label)}</div>
            <div class="scan-pr-target mono">Target: ${fmt(tVal)} · <span class="scan-delta-pill ${diffCls}">${diffText}</span></div>
          </div>
        </div>
        <div class="scan-pr-ctrl">
          <button type="button" class="mqe-btn" data-scan-adj="${row.key}" data-delta="-0.5" aria-label="Decrease ${row.label}">−</button>
          <span class="mono scan-pr-val">${fmt(eVal)}</span>
          <button type="button" class="mqe-btn" data-scan-adj="${row.key}" data-delta="0.5" aria-label="Increase ${row.label}">+</button>
        </div>
      </div>
    `;
  }).filter(Boolean).join('');

  const medFatHtml = `
    <label class="scan-medfat-card ${scanState.swapMediumFat ? 'is-active' : ''}">
      <input id="mealScanMedFatCheck" type="checkbox" ${scanState.swapMediumFat ? 'checked' : ''} class="check-input" />
      <div class="min-w-0">
        <span class="check-card-title">Medium-Fat Protein Swap (−0.5 thumb fat)</span>
        <span class="check-card-sub">${est.mediumFatProteinDetected ? 'AI detected salmon, beef, thigh, pork, or whole eggs.' : 'Toggle if you swapped lean protein for a fattier cut.'}</span>
      </div>
    </label>
  `;

  return `
    <div class="scan-review-meta">
      <span class="settings-status-pill ${confCls}">${escapeHtml(confText)}</span>
      ${est.isDemo ? '<span class="tag tag-mi">DEMO PREVIEW</span>' : '<span class="tag tag-mob">GEMINI FLASH</span>'}
    </div>
    ${foodsHtml}
    <div class="stack-sm">${rowsHtml}</div>
    ${medFatHtml}
    ${est.coachingNote ? `<div class="ex-note-box ex-note-flush"><strong class="note-strong">AI Note:</strong> ${escapeHtml(est.coachingNote)}</div>` : ''}
    <div class="nutri-modal-actions">
      <button id="mealScanRetakeBtn" type="button" class="btn btn-secondary">Retake</button>
      <button id="mealScanApplyBtn" type="button" class="btn btn-primary">Apply &amp; Mark Done</button>
    </div>
  `;
}

function renderModal(el) {
  const mealTitle = escapeHtml(scanState.meal?.name || 'Meal');
  const bodyHtml = scanState.step === 'loading'
    ? renderLoadingHtml()
    : (scanState.step === 'review' ? renderReviewHtml() : renderCaptureHtml());

  el.innerHTML = `
    <div class="modal-sheet stack-md" tabindex="-1">
      <div class="nutri-modal-header">
        <div class="min-w-0">
          <p class="nutri-eyebrow">AI PLATE ESTIMATOR</p>
          <h3 id="mealScanTitle" class="nutri-modal-title">Scan Plate — ${mealTitle}</h3>
        </div>
        <button type="button" class="modal-close nutri-touch-target" aria-label="Close plate scanner" data-scan-close="1">${icon('x', 16)}</button>
      </div>
      ${bodyHtml}
    </div>
  `;

  el.querySelectorAll('[data-scan-close]').forEach((b) => b.addEventListener('click', closeMealScanModal));

  const onFilePicked = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    scanState.errorMsg = '';
    try {
      scanState.photo = await compressImageToBase64(file, { maxDim: 1024, quality: 0.78 });
    } catch (err) {
      scanState.errorMsg = err?.message || 'Could not process image.';
    }
    renderModal(el);
  };

  el.querySelector('#mealScanCameraInput')?.addEventListener('change', onFilePicked);
  el.querySelector('#mealScanGalleryInput')?.addEventListener('change', onFilePicked);

  const hintInput = el.querySelector('#mealScanHintInput');
  if (hintInput) {
    hintInput.addEventListener('input', () => {
      scanState.hint = hintInput.value;
    });
  }

  el.querySelector('#mealScanAnalyzeBtn')?.addEventListener('click', async () => {
    if (!scanState.photo) return;
    scanState.step = 'loading';
    scanState.errorMsg = '';
    renderModal(el);
    const res = await estimateMealPortions({
      imageBase64: scanState.photo.base64,
      mimeType: scanState.photo.mimeType,
      meal: scanState.meal,
      hint: scanState.hint
    });
    if (!res.ok) {
      scanState.step = 'capture';
      scanState.errorMsg = res.message || 'AI estimation failed.';
      renderModal(el);
      return;
    }
    scanState.estimate = res.estimate;
    scanState.adjusted = { ...res.estimate.portions };
    scanState.swapMediumFat = !!res.estimate.mediumFatProteinDetected;
    scanState.step = 'review';
    renderModal(el);
  });

  el.querySelector('#mealScanDemoBtn')?.addEventListener('click', () => {
    const demo = buildDemoPlateEstimate(scanState.meal, scanState.hint);
    scanState.estimate = demo;
    scanState.adjusted = { ...demo.portions };
    scanState.swapMediumFat = !!demo.mediumFatProteinDetected;
    scanState.step = 'review';
    renderModal(el);
  });

  el.querySelectorAll('[data-scan-adj]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-scan-adj');
      const delta = parseFloat(btn.getAttribute('data-delta')) || 0;
      if (!key || !scanState.adjusted) return;
      scanState.adjusted[key] = roundHalfPortion(Math.max(0, (Number(scanState.adjusted[key]) || 0) + delta));
      renderModal(el);
    });
  });

  el.querySelector('#mealScanMedFatCheck')?.addEventListener('change', (e) => {
    scanState.swapMediumFat = !!e.target.checked;
    const card = e.target.closest('.scan-medfat-card');
    card?.classList.toggle('is-active', scanState.swapMediumFat);
  });

  el.querySelector('#mealScanRetakeBtn')?.addEventListener('click', () => {
    scanState.step = 'capture';
    scanState.errorMsg = '';
    renderModal(el);
  });

  el.querySelector('#mealScanApplyBtn')?.addEventListener('click', () => {
    const summary = {
      portions: { ...scanState.adjusted },
      foods: scanState.estimate?.foods || [],
      confidence: scanState.estimate?.confidence || 'medium',
      mediumFatProteinDetected: scanState.swapMediumFat,
      coachingNote: scanState.estimate?.coachingNote || '',
      isDemo: !!scanState.estimate?.isDemo,
      scannedAt: new Date().toISOString()
    };
    const cb = scanState.onApply;
    closeMealScanModal();
    if (typeof cb === 'function') cb({ swapMediumFat: scanState.swapMediumFat, aiScan: summary });
  });
}

export function openMealScanModal({ meal, currentEntry, onApply }) {
  scanState = {
    meal,
    onApply,
    step: 'capture',
    photo: null,
    hint: '',
    errorMsg: '',
    estimate: null,
    adjusted: null,
    swapMediumFat: !!currentEntry?.swapMediumFat
  };
  const el = ensureContainer();
  renderModal(el);
  openModal(el);
}

export function closeMealScanModal() {
  closeModal('mealScanModal');
}
