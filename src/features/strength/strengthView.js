/**
 * 1RM & Periodization view — Anchor 1RM cards, Est. 1RM SVG chart,
 * RPE Target Load Calculator, and 12-week Periodization Roadmap.
 */
import { RPE_MATRIX } from '../../data/defaultProgram.js';
import {
  ctx,
  escapeHtml,
  getCurrentWeek,
  saveStateLocal,
  queueAnchorDelta,
  showToast
} from '../../state/appContext.js';
import { sanitizeAndDedupeE1RMHistory } from '../../services/syncEngine.js';
import { openModal, closeModal } from '../../ui/modalManager.js';

let editingAnchorLift = null;

function anchorFor(i, n) {
  if (n <= 1) return 'middle';
  if (i === 0) return 'start';
  if (i === n - 1) return 'end';
  return 'middle';
}

export function renderStrengthView() {
  const grid = document.getElementById('anchor1RMGrid');
  if (!grid) return;
  const lifts = ['DEADLIFT', 'HIP THRUST', 'SQUAT', 'BENCH PRESS'];

  grid.innerHTML = lifts.map((lift) => {
    const info = ctx.appState.anchors[lift] || { anchor: 0, latest: 0, peak: 0, tests: 0 };
    const diff = Math.round((info.latest - info.anchor) * 10) / 10;
    const diffBadge = diff > 0
      ? `<span class="mono delta-sage">+${diff}kg</span>`
      : (diff < 0
        ? `<span class="mono delta-amber">${diff}kg</span>`
        : '<span class="mono delta-muted">Steady</span>');
    return `
      <button type="button" onclick="openEditAnchorModal('${lift}')" class="anchor-card">
        <div class="card-header-row">
          <span class="anchor-card-name">${lift}</span>
          ${diffBadge}
        </div>
        <div class="mono anchor-card-val">${info.anchor} <span class="anchor-card-unit">kg</span></div>
        <p class="mono anchor-card-meta">Latest: ${info.latest}kg • Peak: ${info.peak}kg</p>
      </button>
    `;
  }).join('');

  renderE1RMChart();
  recalculateTargetLoad();
  renderMesoRoadmap();
}

export function openEditAnchorModal(lift) {
  editingAnchorLift = lift;
  const cur = (ctx.appState.anchors[lift] && ctx.appState.anchors[lift].anchor) || 60;
  document.getElementById('editAnchorTitle').textContent = `Update Anchor 1RM — ${lift}`;
  document.getElementById('editAnchorInput').value = cur;
  openModal('editAnchorModal');
}

export function closeEditAnchorModal() {
  closeModal('editAnchorModal');
  editingAnchorLift = null;
}

export function saveEditedAnchor() {
  if (!editingAnchorLift) return;
  const raw = String(document.getElementById('editAnchorInput').value || '').replace(',', '.');
  const val = parseFloat(raw);
  if (Number.isNaN(val) || val < 10) {
    showToast('Please enter a valid Anchor 1RM weight');
    return;
  }
  const rounded = Math.round(val * 10) / 10;
  if (!ctx.appState.anchors[editingAnchorLift]) {
    ctx.appState.anchors[editingAnchorLift] = { anchor: rounded, latest: rounded, peak: rounded, tests: 0 };
  } else {
    ctx.appState.anchors[editingAnchorLift].anchor = rounded;
  }
  const liftKey = editingAnchorLift;
  closeEditAnchorModal();
  queueAnchorDelta(liftKey);
  renderStrengthView();
  showToast(`Updated Anchor ${liftKey} = ${rounded}kg`);
}

export function setChartLiftFilter(lift) {
  ctx.appState.selectedChartLift = lift;
  saveStateLocal(false);
  renderE1RMChart();
}

export function renderE1RMChart() {
  const lifts = ['DEADLIFT', 'HIP THRUST', 'SQUAT', 'BENCH PRESS'];
  const activeLift = lifts.includes(ctx.appState.selectedChartLift) ? ctx.appState.selectedChartLift : 'DEADLIFT';

  const filterRow = document.getElementById('chartLiftFilterRow');
  if (filterRow) {
    filterRow.innerHTML = lifts.map((l) => `
      <button type="button" onclick="setChartLiftFilter('${l}')" class="lift-filter-btn ${l === activeLift ? 'active' : ''}" aria-pressed="${l === activeLift ? 'true' : 'false'}">${l}</button>
    `).join('');
  }

  const container = document.getElementById('e1rmChartContainer');
  if (!container) return;

  const points = sanitizeAndDedupeE1RMHistory(ctx.appState.e1rmHistory)
    .filter((h) => h.lift === activeLift)
    .sort((a, b) => (a.sortKey || 0) - (b.sortKey || 0));

  const anchorVal = (ctx.appState.anchors[activeLift] && ctx.appState.anchors[activeLift].anchor) || 80;
  if (points.length === 0) {
    container.innerHTML = `
      <div class="empty-state-card">
        <p class="empty-state-sub">No Est. 1RM data for <strong>${escapeHtml(activeLift)}</strong> yet. Complete working sets to auto-log progression.</p>
      </div>
    `;
    return;
  }

  const vals = points.map((p) => Number(p.e1rm)).concat([anchorVal]);
  const minV = Math.floor(Math.min(...vals) - 4);
  const maxV = Math.ceil(Math.max(...vals) + 4);
  const spanV = Math.max(4, maxV - minV);

  const W = 360;
  const H = 172;
  const padL = 36;
  const padR = 18;
  const padT = 22;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const yOf = (v) => padT + plotH - ((v - minV) / spanV) * plotH;
  const xOf = (idx) => (points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW);

  const anchorYNum = yOf(anchorVal);
  const anchorY = anchorYNum.toFixed(1);
  const polyPts = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.e1rm).toFixed(1)}`).join(' ');

  const peakVal = Math.max(...points.map((p) => Number(p.e1rm)));
  const peakIdx = points.findIndex((p) => Number(p.e1rm) === peakVal);
  const labelStep = points.length > 6 ? Math.ceil(points.length / 5) : 1;

  const dotsHtml = points.map((p, i) => {
    const cxNum = xOf(i);
    const cyNum = yOf(p.e1rm);
    const cx = cxNum.toFixed(1);
    const cy = cyNum.toFixed(1);
    const shortDate = String(p.date || '').slice(0, 5);
    const ta = anchorFor(i, points.length);
    const isEdgeOrPeak = i === 0 || i === points.length - 1 || i === peakIdx;
    const showVal = points.length <= 6 || isEdgeOrPeak || (i % labelStep === 0);
    const showDate = points.length <= 6 || i === 0 || i === points.length - 1 || (i % labelStep === 0);

    // Push value label below dot when close to the top or colliding with the dashed anchor label
    const nearAnchorTop = Math.abs(cyNum - anchorYNum) < 12 && cyNum > anchorYNum;
    const valY = (cyNum - padT < 16 || nearAnchorTop) ? (cyNum + 15).toFixed(1) : (cyNum - 9).toFixed(1);

    return `
      <g>
        <circle cx="${cx}" cy="${cy}" r="${i === peakIdx ? '4.8' : '4'}" fill="${p.source === 'app' ? 'var(--sage)' : 'var(--accent)'}" stroke="var(--bg-surface)" stroke-width="1.6" />
        ${showVal ? `<text x="${cx}" y="${valY}" text-anchor="${ta}" font-size="9.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${p.e1rm}</text>` : ''}
        ${showDate ? `<text x="${cx}" y="${H - 8}" text-anchor="${ta}" font-size="9.5" fill="var(--text-muted)" font-family="var(--font-mono)">${escapeHtml(shortDate)}</text>` : ''}
      </g>
    `;
  }).join('');

  const latest = points[points.length - 1].e1rm;
  const pctAnchor = anchorVal > 0 ? Math.round((latest / anchorVal) * 100) : 0;

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;height:auto;" role="img" aria-label="Est. 1RM Progression Chart for ${escapeHtml(activeLift)}">
      <title>Est. 1RM Progression for ${escapeHtml(activeLift)}</title>
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="var(--border-subtle)" stroke-width="1"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="var(--border-subtle)" stroke-width="1"/>
      <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" font-size="9.5" fill="var(--text-muted)" font-family="var(--font-mono)">${maxV}</text>
      <text x="${padL - 6}" y="${padT + plotH}" text-anchor="end" font-size="9.5" fill="var(--text-muted)" font-family="var(--font-mono)">${minV}</text>
      <line x1="${padL}" y1="${anchorY}" x2="${W - padR}" y2="${anchorY}" stroke="var(--border-strong)" stroke-width="1.25" stroke-dasharray="4 3" />
      <text x="${W - padR}" y="${(anchorYNum - padT < 14 ? anchorYNum + 12 : anchorYNum - 5).toFixed(1)}" text-anchor="end" font-size="9" font-weight="700" fill="var(--text-kicker)" font-family="var(--font-mono)">Anchor ${anchorVal}kg</text>
      ${points.length > 1 ? `<polyline fill="none" stroke="var(--accent)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" points="${polyPts}" />` : ''}
      ${dotsHtml}
    </svg>
    <div class="chart-summary-row mono">
      <span>Tests: <strong>${points.length}</strong></span>
      <span>Peak: <strong>${peakVal}kg</strong></span>
      <span>Latest: <strong>${latest}kg (${pctAnchor}%)</strong></span>
    </div>
  `;
}

export function recalculateTargetLoad() {
  const liftEl = document.getElementById('calcLiftSelect');
  const rpeEl = document.getElementById('calcRpeSelect');
  const repEl = document.getElementById('calcRepSelect');
  if (!liftEl || !rpeEl || !repEl) return;

  const lift = liftEl.value;
  const rpe = rpeEl.value;
  const rep = parseInt(repEl.value, 10);

  const anchor = (ctx.appState.anchors[lift] && ctx.appState.anchors[lift].anchor) || 80;
  const pct = (RPE_MATRIX[rpe] && RPE_MATRIX[rpe][rep - 1]) || 0.8;
  const rawLoad = anchor * pct;
  const roundedLoad = Math.round(rawLoad / 2.5) * 2.5;

  document.getElementById('calcFormulaDetail').textContent = `Anchor ${anchor}kg × ${Math.round(pct * 100)}% = ${rawLoad.toFixed(1)}kg`;
  document.getElementById('calcOutputLoad').textContent = `${roundedLoad.toFixed(1)} kg`;
}

export function renderMesoRoadmap() {
  const el = document.getElementById('mesoRoadmapList');
  if (!el) return;
  const week = getCurrentWeek();
  const curNum = week ? (week.weekNumber || 1) : 1;
  const activeMeso = curNum <= 4 ? 1 : (curNum <= 8 ? 2 : 3);
  const phases = [
    { id: 1, title: 'Meso 1 (Weeks 1–4): Baseline & Mechanical', desc: '6–10 reps • 2–3 RIR • Glutes 24–30 sets/wk • Back 16–22 sets/wk' },
    { id: 2, title: 'Meso 2 (Weeks 5–8): Hypertrophic Accumulation', desc: '8–12 reps • 2–3 RIR • Glutes 26–32 sets/wk • Back 18–24 sets/wk' },
    { id: 3, title: 'Meso 3 (Weeks 9–12): Overreaching & Peak Volume', desc: '6–12 & 15–25 reps • 5–6 sessions/wk • Peak 34+ Glute sets/wk' }
  ];
  el.innerHTML = phases.map((p) => {
    const isCur = p.id === activeMeso;
    return `
      <div class="meso-card ${isCur ? 'is-active' : ''}">
        <div class="card-header-row">
          <span class="meso-title">${p.title}</span>
          ${isCur ? '<span class="meso-active-pill">Active</span>' : ''}
        </div>
        <p class="meso-desc">${p.desc}</p>
      </div>
    `;
  }).join('');
}
