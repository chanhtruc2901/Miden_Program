/**
 * Editorial 390px Shareable Card Renderer & Offline 2x PNG Exporter.
 * Always renders in MiTrack's warm Light Pantone palette for daylight clarity & chat apps.
 */
import * as nutritionEngine from '../nutrition/nutritionEngine.js';
import { buildMealMockupIdea } from '../nutrition/portionMockup.js';
import {
  ctx,
  escapeHtml,
  clientName,
  getCurrentWeek,
  getCurrentSession,
  showToast
} from '../../state/appContext.js';
import { openModal, closeModal } from '../../ui/modalManager.js';

let activeExportMode = 'workout';

function fmtPortion(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '0';
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function computePlanPlateRatio(plan) {
  const meals = plan?.meals || [];
  let p = 0; let c = 0; let v = 0; let f = 0;
  meals.forEach((m) => {
    const mp = m.portions || {};
    p += Number(mp.protein) || 0;
    c += Number(mp.carb) || 0;
    v += Number(mp.veggie) || 0;
    f += Number(mp.fat) || 0;
  });
  const total = Math.max(0.1, p + c + v + f);
  return {
    p, c, v, f,
    pPct: Math.round((p / total) * 100),
    cPct: Math.round((c / total) * 100),
    vPct: Math.round((v / total) * 100),
    fPct: Math.max(0, 100 - Math.round((p / total) * 100) - Math.round((c / total) * 100) - Math.round((v / total) * 100))
  };
}

function buildWorkoutMeta(session, week) {
  const parts = [];
  if (week?.weekNumber) parts.push(`Week ${week.weekNumber}`);
  if (session?.title) parts.push(session.title);
  if (session?.dayShort) parts.push(session.dayShort);
  return parts.join(' • ');
}

export function renderWorkoutCardHtml(session, week, nameStr = 'Bé Mi') {
  const exercises = session?.exercises || [];
  const totalEx = exercises.length;
  const doneEx = exercises.filter((ex) => ex.logs && ex.logs.length > 0 && ex.logs.every((l) => l.done)).length;

  const rowsHtml = exercises.length === 0
    ? '<p class="ed-empty">No exercises added to this session yet.</p>'
    : exercises.map((ex, idx) => {
      const logs = ex.logs || [];
      const doneSets = logs.filter((l) => l.done).length;
      const totalSets = logs.length || ex.sets || 0;
      const isComplete = totalSets > 0 && doneSets === totalSets;
      const loadStr = ex.unit === 'BW' ? 'BW' : (Number(ex.load) > 0 ? `${ex.load} kg` : '');
      const topRpe = logs.find((l) => l.done && l.rpe)?.rpe || '';
      const schemeParts = [`${ex.sets}×${ex.reps}${ex.plusSet ? '+' : ''}`];
      if (loadStr) schemeParts.push(loadStr);
      if (topRpe) schemeParts.push(`RPE ${topRpe}`);

      const noteLine = ex.traineeNote || ex.note || '';
      return `
        <div class="ed-row">
          <div class="ed-row-top">
            <span class="ed-idx">${String(idx + 1).padStart(2, '0')}</span>
            <span class="ed-name">${escapeHtml(ex.name)}</span>
            <span class="ed-badge ${isComplete ? 'is-sage' : ''}">${isComplete ? '✓ done' : `${doneSets}/${totalSets}`}</span>
          </div>
          <div class="ed-meta-line">${escapeHtml(schemeParts.join('  •  '))}</div>
          ${noteLine ? `<div class="ed-note">${escapeHtml(noteLine)}</div>` : ''}
        </div>
      `;
    }).join('');

  const cardioText = session?.cardio ? `${session.cardioDone ? '✓ ' : ''}${session.cardio}` : '';

  return `
    <div class="ed-artboard" data-export-mode="workout">
      <div class="ed-card">
        <div class="ed-header">
          <div class="ed-kicker">MITRACK • TRACK IT FOR MI</div>
          <div class="ed-title">${escapeHtml(nameStr)}</div>
          <div class="ed-subtitle">${escapeHtml(buildWorkoutMeta(session, week))}</div>
        </div>
        <div class="ed-rows">${rowsHtml}</div>
        <div class="ed-footer">
          <span>Completed: <strong>${doneEx}/${totalEx} exercises</strong></span>
          ${cardioText ? `<span>${escapeHtml(cardioText)}</span>` : '<span>Track it for Mi</span>'}
        </div>
      </div>
    </div>
  `;
}

export function renderMealPlanCardHtml(plan, nameStr = 'Bé Mi') {
  const meals = plan?.meals || [];
  const goalLabel = plan?.label || 'Daily Plan';
  const tgt = plan?.targets || { totalKcal: 0, proteinG: 0, carbG: 0, fatG: 0 };
  const ratio = computePlanPlateRatio(plan);

  const mealRowsHtml = meals.map((m) => {
    const p = m.portions || {};
    const parts = [];
    if (p.protein > 0) parts.push(`${fmtPortion(p.protein)} ${p.protein > 1 ? 'palms' : 'palm'} protein`);
    if (p.carb > 0) parts.push(`${fmtPortion(p.carb)} ${p.carb > 1 ? 'cupped handfuls' : 'cupped handful'} carbs`);
    if (p.veggie > 0) parts.push(`${fmtPortion(p.veggie)} ${p.veggie > 1 ? 'fists' : 'fist'} veggies`);
    if (p.fat > 0) parts.push(`${fmtPortion(p.fat)} ${p.fat > 1 ? 'thumbs' : 'thumb'} fat`);
    if (p.fruit > 0) parts.push(`${fmtPortion(p.fruit)} fruit`);
    if (p.dairy > 0) parts.push(`${fmtPortion(p.dairy)} ${m.dairyUnit || 'scoop'}${p.dairy > 1 ? 's' : ''}`);
    const sample = buildMealMockupIdea(m, { ideaIndex: 0 });
    return `
      <div class="ed-row">
        <div class="ed-row-top">
          <span class="ed-name">${escapeHtml(m.name)}</span>
          ${m.subtitle ? `<span class="ed-badge">${escapeHtml(m.subtitle)}</span>` : ''}
        </div>
        <div class="ed-meta-line">${escapeHtml(parts.join('  •  '))}</div>
        <div class="ed-note">Sample: ${escapeHtml(sample.title)}</div>
      </div>
    `;
  }).join('');

  return `
    <div class="ed-artboard" data-export-mode="nutrition">
      <div class="ed-card">
        <div class="ed-header">
          <div class="ed-kicker">MITRACK • NUTRITION PLAN</div>
          <div class="ed-title">${escapeHtml(nameStr)}</div>
          <div class="ed-subtitle">${escapeHtml(`${goalLabel} • ${tgt.totalKcal} kcal • P ${tgt.proteinG}g / C ${tgt.carbG}g / F ${tgt.fatG}g`)}</div>
          <div class="ed-plate-strip" aria-hidden="true">
            <div class="ed-plate-bar">
              ${ratio.pPct > 0 ? `<span class="seg-p" style="width:${ratio.pPct}%;"></span>` : ''}
              ${ratio.cPct > 0 ? `<span class="seg-c" style="width:${ratio.cPct}%;"></span>` : ''}
              ${ratio.vPct > 0 ? `<span class="seg-v" style="width:${ratio.vPct}%;"></span>` : ''}
              ${ratio.fPct > 0 ? `<span class="seg-f" style="width:${ratio.fPct}%;"></span>` : ''}
            </div>
            <div class="ed-plate-legend mono">Palm ${fmtPortion(ratio.p)}P · Cupped ${fmtPortion(ratio.c)}C · Fist ${fmtPortion(ratio.v)}V · Thumb ${fmtPortion(ratio.f)}F</div>
          </div>
        </div>
        <div class="ed-rows">${mealRowsHtml}</div>
        <div class="ed-footer">
          <span><strong>Plating Rule:</strong> Measure with your hand after food is cooked &amp; plated.</span>
          <span>Water: <strong>${Number(plan?.waterTargetL || 0).toFixed(1)} L</strong> • Steps: <strong>${Number(plan?.stepsTarget || 0).toLocaleString('en-US')}</strong></span>
        </div>
      </div>
    </div>
  `;
}

function wrapLines(c, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (c.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawRoundedRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.lineTo(x + w - r, y);
  c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r);
  c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r);
  c.quadraticCurveTo(x, y, x + r, y);
  c.closePath();
}

function buildExportSpec(mode) {
  const nameStr = clientName();
  if (mode === 'nutrition') {
    const plan = nutritionEngine.getDailyPlan(ctx.activeClientId);
    const tgt = plan.targets || { totalKcal: 0, proteinG: 0, carbG: 0, fatG: 0 };
    const plateRatio = computePlanPlateRatio(plan);
    return {
      filename: `mitrack-${ctx.activeClientId}-meal-plan.png`,
      title: `MiTrack Meal Plan — ${nameStr}`,
      kicker: 'MITRACK • NUTRITION PLAN',
      name: nameStr,
      meta: `${plan.label} • ${tgt.totalKcal} kcal • P ${tgt.proteinG}g / C ${tgt.carbG}g / F ${tgt.fatG}g`,
      plateRatio,
      rows: (plan.meals || []).map((m, idx) => {
        const p = m.portions || {};
        const parts = [];
        if (p.protein > 0) parts.push(`${fmtPortion(p.protein)} ${p.protein > 1 ? 'palms' : 'palm'} protein`);
        if (p.carb > 0) parts.push(`${fmtPortion(p.carb)} ${p.carb > 1 ? 'cupped handfuls' : 'cupped handful'} carbs`);
        if (p.veggie > 0) parts.push(`${fmtPortion(p.veggie)} ${p.veggie > 1 ? 'fists' : 'fist'} veggies`);
        if (p.fat > 0) parts.push(`${fmtPortion(p.fat)} ${p.fat > 1 ? 'thumbs' : 'thumb'} fat`);
        if (p.fruit > 0) parts.push(`${fmtPortion(p.fruit)} fruit`);
        if (p.dairy > 0) parts.push(`${fmtPortion(p.dairy)} ${m.dairyUnit || 'scoop'}${p.dairy > 1 ? 's' : ''}`);
        const sample = buildMealMockupIdea(m, { ideaIndex: 0 });
        return {
          idx: String(idx + 1).padStart(2, '0'),
          title: m.name || 'Meal',
          badge: m.subtitle || '',
          badgeSage: false,
          scheme: parts.join(' • '),
          note: `Sample: ${sample.title}`
        };
      }),
      footerLine1: 'Plating Rule: Measure with your hand after food is cooked & plated.',
      footerLine2: `Water target: ${Number(plan.waterTargetL || 0).toFixed(1)} L  •  Steps: ${Number(plan.stepsTarget || 0).toLocaleString('en-US')}`
    };
  }

  const week = getCurrentWeek();
  const session = getCurrentSession();
  const wNum = week?.weekNumber || 1;
  const sOrder = session?.dayOrder || ((ctx.appState?.selectedDayIndex || 0) + 1);
  const exercises = session?.exercises || [];
  const doneEx = exercises.filter((ex) => ex.logs && ex.logs.length > 0 && ex.logs.every((l) => l.done)).length;

  return {
    filename: `mitrack-${ctx.activeClientId}-W${wNum}-B${sOrder}.png`,
    title: `MiTrack Workout — ${nameStr} W${wNum}`,
    kicker: 'MITRACK • TRACK IT FOR MI',
    name: nameStr,
    meta: buildWorkoutMeta(session, week),
    rows: exercises.map((ex, idx) => {
      const logs = ex.logs || [];
      const doneSets = logs.filter((l) => l.done).length;
      const totalSets = logs.length || ex.sets || 0;
      const isComplete = totalSets > 0 && doneSets === totalSets;
      const loadStr = ex.unit === 'BW' ? 'BW' : (Number(ex.load) > 0 ? `${ex.load} kg` : '');
      const topRpe = logs.find((l) => l.done && l.rpe)?.rpe || '';
      const schemeParts = [`${ex.sets}×${ex.reps}${ex.plusSet ? '+' : ''}`];
      if (loadStr) schemeParts.push(loadStr);
      if (topRpe) schemeParts.push(`RPE ${topRpe}`);
      return {
        idx: String(idx + 1).padStart(2, '0'),
        title: ex.name,
        badge: isComplete ? '✓ done' : `${doneSets}/${totalSets}`,
        badgeSage: isComplete,
        scheme: schemeParts.join('  •  '),
        note: ex.traineeNote || ex.note || ''
      };
    }),
    footerLine1: `Completed: ${doneEx}/${exercises.length} exercises`,
    footerLine2: session?.cardio ? `${session.cardioDone ? '✓ ' : ''}${session.cardio}` : 'Track it for Mi'
  };
}

export async function downloadEditorialCardPng(modeOverride) {
  const mode = modeOverride || activeExportMode || 'workout';
  try {
    if (document.fonts?.ready) await document.fonts.ready;
    const spec = buildExportSpec(mode);

    const W = 390;
    const DPR = 2;
    const outerPad = 14;
    const cardPad = 18;
    const cardW = W - outerPad * 2;
    const innerW = cardW - cardPad * 2;

    const sans = '-apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif';
    const mono = '"Roboto Mono", ui-monospace, "SF Mono", Menlo, monospace';

    const measureCanvas = document.createElement('canvas');
    const m = measureCanvas.getContext('2d');

    m.font = `600 12px ${sans}`;
    const metaLines = wrapLines(m, spec.meta, innerW);

    const laidRows = spec.rows.map((row) => {
      m.font = `800 13px ${sans}`;
      const badgeW = row.badge ? Math.min(82, m.measureText(row.badge).width + 18) : 0;
      const titleLines = wrapLines(m, row.title, innerW - 26 - badgeW);
      m.font = `600 11px ${mono}`;
      const schemeLines = wrapLines(m, row.scheme, innerW - 26);
      m.font = `italic 11px ${sans}`;
      const noteLines = row.note ? wrapLines(m, row.note, innerW - 26) : [];
      const rowH = 12 + titleLines.length * 16 + schemeLines.length * 15 + (noteLines.length ? noteLines.length * 14 + 3 : 0) + 10;
      return { ...row, titleLines, schemeLines, noteLines, rowH };
    });

    m.font = `600 11px ${sans}`;
    const f1Lines = wrapLines(m, spec.footerLine1, innerW);
    const f2Lines = wrapLines(m, spec.footerLine2, innerW);

    const plateStripH = spec.plateRatio ? 32 : 0;
    const headerH = 14 + 26 + metaLines.length * 16 + plateStripH + 14;
    const rowsH = laidRows.length > 0 ? laidRows.reduce((s, r) => s + r.rowH, 0) : 44;
    const footerH = 14 + f1Lines.length * 15 + f2Lines.length * 15 + 6;
    const cardH = cardPad + headerH + rowsH + footerH + cardPad;
    const totalH = outerPad + cardH + outerPad;

    const canvas = document.createElement('canvas');
    canvas.width = W * DPR;
    canvas.height = totalH * DPR;
    const c = canvas.getContext('2d');
    c.scale(DPR, DPR);

    // Solid warm Light Pantone outer frame & card surface
    c.fillStyle = '#E6DCCC';
    c.fillRect(0, 0, W, totalH);

    drawRoundedRect(c, outerPad, outerPad, cardW, cardH, 20);
    c.fillStyle = '#F5EFE6';
    c.fill();
    c.strokeStyle = '#CBB392';
    c.lineWidth = 1;
    c.stroke();

    let y = outerPad + cardPad;
    const x = outerPad + cardPad;

    // Header
    c.fillStyle = '#A77E5F';
    c.font = `800 10.5px ${sans}`;
    c.fillText(spec.kicker, x, y + 10);
    y += 18;

    c.fillStyle = '#3A2819';
    c.font = `800 21px ${sans}`;
    c.fillText(spec.name, x, y + 18);
    y += 24;

    c.fillStyle = '#6C5042';
    c.font = `600 12px ${sans}`;
    metaLines.forEach((line) => {
      c.fillText(line, x, y + 12);
      y += 16;
    });

    if (spec.plateRatio) {
      const pr = spec.plateRatio;
      y += 8;
      const barH = 8;
      let bx = x;
      const segs = [
        [pr.pPct, '#D5A78A'],
        [pr.cPct, '#E4CB9E'],
        [pr.vPct, '#9DC4AD'],
        [pr.fPct, '#DFBA77']
      ];
      segs.forEach(([pct, col]) => {
        if (pct <= 0) return;
        const sw = (innerW * pct) / 100;
        c.fillStyle = col;
        c.fillRect(bx, y, sw, barH);
        bx += sw;
      });
      y += barH + 14;
      c.fillStyle = '#6C5042';
      c.font = `600 9.5px ${mono}`;
      c.fillText(`Palm ${fmtPortion(pr.p)}P · Cupped ${fmtPortion(pr.c)}C · Fist ${fmtPortion(pr.v)}V · Thumb ${fmtPortion(pr.f)}F`, x, y);
      y += 2;
    }

    y += 10;

    // Divider
    c.strokeStyle = '#CBB392';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + innerW, y);
    c.stroke();

    // Rows
    if (laidRows.length === 0) {
      c.fillStyle = '#6C5042';
      c.font = `600 12px ${sans}`;
      c.fillText('No items logged yet.', x, y + 26);
      y += 44;
    } else {
      laidRows.forEach((r, idx) => {
        y += 12;
        c.fillStyle = '#A77E5F';
        c.font = `700 11px ${mono}`;
        c.fillText(r.idx, x, y + 11);

        if (r.badge) {
          c.font = `800 10px ${mono}`;
          const tw = c.measureText(r.badge).width;
          const bw = Math.min(82, tw + 12);
          const bx = x + innerW - bw;
          drawRoundedRect(c, bx, y - 1, bw, 17, 8.5);
          c.fillStyle = r.badgeSage ? '#E5F0EA' : '#DFCAAE';
          c.fill();
          c.fillStyle = r.badgeSage ? '#2E6B4E' : '#3A2819';
          c.fillText(r.badge, bx + (bw - tw) / 2, y + 11);
        }

        c.fillStyle = '#3A2819';
        c.font = `800 13px ${sans}`;
        r.titleLines.forEach((line) => {
          c.fillText(line, x + 26, y + 11);
          y += 16;
        });

        c.fillStyle = '#6C5042';
        c.font = `600 11px ${mono}`;
        r.schemeLines.forEach((line) => {
          c.fillText(line, x + 26, y + 11);
          y += 15;
        });

        if (r.noteLines.length) {
          y += 2;
          c.fillStyle = '#6C5042';
          c.font = `italic 11px ${sans}`;
          r.noteLines.forEach((line) => {
            c.fillText(line, x + 26, y + 10);
            y += 14;
          });
        }

        y += 10;
        if (idx < laidRows.length - 1) {
          c.strokeStyle = 'rgba(203, 179, 146, 0.55)';
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + innerW, y);
          c.stroke();
        }
      });
    }

    // Footer divider
    c.strokeStyle = '#CBB392';
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + innerW, y);
    c.stroke();
    y += 12;

    c.fillStyle = '#3A2819';
    c.font = `600 11px ${sans}`;
    f1Lines.forEach((line) => {
      c.fillText(line, x, y + 11);
      y += 15;
    });
    c.fillStyle = '#6C5042';
    c.font = `600 10.5px ${sans}`;
    f2Lines.forEach((line) => {
      c.fillText(line, x, y + 11);
      y += 15;
    });

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Canvas export failed');

    // Use native mobile share sheet when supported for instant Zalo / iMessage sharing
    const pngFile = new File([blob], spec.filename, { type: 'image/png' });
    if (typeof navigator !== 'undefined' && navigator.canShare?.({ files: [pngFile] }) && navigator.share) {
      try {
        await navigator.share({ files: [pngFile], title: spec.title });
        showToast('Shared 2× editorial card');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = spec.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Downloaded ${spec.filename}`);
  } catch {
    showToast('Could not export card image');
  }
}

export function openShareCardModal(mode = 'workout') {
  activeExportMode = mode === 'nutrition' ? 'nutrition' : 'workout';
  const titleEl = document.getElementById('editorialShareTitle');
  const previewEl = document.getElementById('editorialSharePreview');
  if (!previewEl) return;

  if (activeExportMode === 'nutrition') {
    if (titleEl) titleEl.textContent = 'Share Meal Plan Card';
    const plan = nutritionEngine.getDailyPlan(ctx.activeClientId);
    previewEl.innerHTML = renderMealPlanCardHtml(plan, clientName());
  } else {
    if (titleEl) titleEl.textContent = 'Share Workout Card';
    previewEl.innerHTML = renderWorkoutCardHtml(getCurrentSession(), getCurrentWeek(), clientName());
  }
  openModal('editorialShareModal');
}

export function closeShareCardModal() {
  closeModal('editorialShareModal');
}
