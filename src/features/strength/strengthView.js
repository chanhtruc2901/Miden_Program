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

let editingAnchorLift = null;

export function renderStrengthView() {
  const grid = document.getElementById('anchor1RMGrid');
  if (!grid) return;
  const lifts = ['DEADLIFT', 'HIP THRUST', 'SQUAT', 'BENCH PRESS'];

  grid.innerHTML = lifts.map((lift) => {
    const info = ctx.appState.anchors[lift] || { anchor: 0, latest: 0, peak: 0, tests: 0 };
    const diff = Math.round((info.latest - info.anchor) * 10) / 10;
    const diffBadge = diff > 0
      ? `<span class="mono" style="font-size:10px;font-weight:800;color:var(--sage);">+${diff}kg</span>`
      : (diff < 0
        ? `<span class="mono" style="font-size:10px;font-weight:800;color:var(--amber);">${diff}kg</span>`
        : '<span class="mono" style="font-size:10px;color:var(--cocoa);">Steady</span>');
    return `
      <button type="button" onclick="openEditAnchorModal('${lift}')" class="anchor-card">
        <div class="card-header-row">
          <span style="font-size:11px;font-weight:800;color:var(--mocha);">${lift}</span>
          ${diffBadge}
        </div>
        <div class="mono" style="margin-top:4px;font-size:20px;font-weight:800;color:var(--mocha);">${info.anchor} <span style="font-size:12px;font-weight:600;">kg</span></div>
        <p class="mono" style="margin:3px 0 0;font-size:10px;color:var(--cocoa);">Latest: ${info.latest}kg • Peak: ${info.peak}kg</p>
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
  document.getElementById('editAnchorModal').classList.remove('hidden');
}

export function closeEditAnchorModal() {
  document.getElementById('editAnchorModal').classList.add('hidden');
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
      <button type="button" onclick="setChartLiftFilter('${l}')" class="lift-filter-btn ${l === activeLift ? 'active' : ''}">${l}</button>
    `).join('');
  }

  const container = document.getElementById('e1rmChartContainer');
  if (!container) return;

  const points = sanitizeAndDedupeE1RMHistory(ctx.appState.e1rmHistory)
    .filter((h) => h.lift === activeLift)
    .sort((a, b) => (a.sortKey || 0) - (b.sortKey || 0));

  const anchorVal = (ctx.appState.anchors[activeLift] && ctx.appState.anchors[activeLift].anchor) || 80;
  if (points.length === 0) {
    container.innerHTML = `<p style="font-size:12px;color:var(--cocoa);text-align:center;padding:18px 0;">No Est. 1RM data for ${activeLift} yet. Complete sets to auto-log.</p>`;
    return;
  }

  const vals = points.map((p) => Number(p.e1rm)).concat([anchorVal]);
  const minV = Math.floor(Math.min(...vals) - 4);
  const maxV = Math.ceil(Math.max(...vals) + 4);
  const spanV = Math.max(4, maxV - minV);

  const W = 360; const H = 165; const padL = 34; const padR = 16; const padT = 18; const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const yOf = (v) => padT + plotH - ((v - minV) / spanV) * plotH;
  const xOf = (idx) => (points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW);

  const anchorY = yOf(anchorVal).toFixed(1);
  const polyPts = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.e1rm).toFixed(1)}`).join(' ');

  const dotsHtml = points.map((p, i) => {
    const cx = xOf(i).toFixed(1);
    const cy = yOf(p.e1rm).toFixed(1);
    const shortDate = String(p.date || '').slice(0, 5);
    return `
      <g>
        <circle cx="${cx}" cy="${cy}" r="4.5" fill="${p.source === 'app' ? '#2E6B4E' : '#3A2819'}" stroke="#F5EFE6" stroke-width="1.5" />
        <text x="${cx}" y="${(Number(cy) - 8).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#3A2819" font-family="Roboto Mono, monospace">${p.e1rm}</text>
        <text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="9" fill="#6C5042" font-family="Roboto Mono, monospace">${escapeHtml(shortDate)}</text>
      </g>
    `;
  }).join('');

  const latest = points[points.length - 1].e1rm;
  const peak = Math.max(...points.map((p) => Number(p.e1rm)));
  const pctAnchor = Math.round((latest / anchorVal) * 100);

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;overflow:visible;" role="img" aria-label="Est. 1RM Progression Chart for ${activeLift}">
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#CBB392" stroke-width="1"/>
      <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="#CBB392" stroke-width="1"/>
      <text x="${padL - 5}" y="${padT + 4}" text-anchor="end" font-size="9" fill="#6C5042" font-family="Roboto Mono, monospace">${maxV}</text>
      <text x="${padL - 5}" y="${padT + plotH}" text-anchor="end" font-size="9" fill="#6C5042" font-family="Roboto Mono, monospace">${minV}</text>
      <line x1="${padL}" y1="${anchorY}" x2="${W - padR}" y2="${anchorY}" stroke="#A77E5F" stroke-width="1.2" stroke-dasharray="4 3" />
      <text x="${W - padR}" y="${(Number(anchorY) - 4).toFixed(1)}" text-anchor="end" font-size="8.5" font-weight="700" fill="#A77E5F" font-family="Roboto Mono, monospace">Anchor ${anchorVal}kg</text>
      ${points.length > 1 ? `<polyline fill="none" stroke="#3A2819" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${polyPts}" />` : ''}
      ${dotsHtml}
    </svg>
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-top:8px;padding:8px 11px;border-radius:12px;background:rgba(230,220,204,0.75);font-size:11px;color:var(--cocoa);">
      <span>Tests: <strong class="mono" style="color:var(--mocha);">${points.length}</strong></span>
      <span>Peak: <strong class="mono" style="color:var(--mocha);">${peak}kg</strong></span>
      <span>Latest: <strong class="mono" style="color:var(--mocha);">${latest}kg (${pctAnchor}%)</strong></span>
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
      <div style="padding:12px;border-radius:16px;background:${isCur ? 'rgba(223,202,174,0.65)' : 'rgba(230,220,204,0.55)'};border:1px solid ${isCur ? 'var(--tan)' : 'var(--honey)'};">
        <div class="card-header-row">
          <span style="font-size:12px;font-weight:800;color:var(--mocha);">${p.title}</span>
          ${isCur ? '<span style="padding:2px 8px;border-radius:999px;background:var(--mocha);color:#FFF;font-size:10px;font-weight:800;flex-shrink:0;">Active</span>' : ''}
        </div>
        <p style="margin:4px 0 0;font-size:11px;color:var(--cocoa);">${p.desc}</p>
      </div>
    `;
  }).join('');
}
