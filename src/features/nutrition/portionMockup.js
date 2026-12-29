/**
 * Visual Meal Plan & Portion Size Mockup Generator (MiTrack v9.4).
 * Pure inline SVG diagrams styled exclusively with Pantone Warm Neutrals tokens
 * from src/styles/tokens.css (100% English, offline-safe, Light + Dark parity).
 */

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function round1(val) {
  return Math.round((Number(val) || 0) * 10) / 10;
}

function fmtP(val) {
  const r = round1(val);
  if (r <= 0) return '0';
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeSectorPath(cx, cy, r, startAngle, endAngle) {
  const span = Math.max(0.01, Math.min(359.99, endAngle - startAngle));
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, startAngle + span);
  const largeArc = span > 180 ? 1 : 0;
  return `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${largeArc} 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)} Z`;
}

export function renderVisualPlateSvg(portions = {}, opts = {}) {
  const swapMediumFat = !!opts.swapMediumFat;
  const p = Math.max(0, round1(portions.protein));
  const c = Math.max(0, round1(portions.carb));
  const v = Math.max(0, round1(portions.veggie));
  const rawF = Math.max(0, round1(portions.fat));
  const f = swapMediumFat ? Math.max(0, round1(rawF - 0.5)) : rawF;
  const fruit = Math.max(0, round1(portions.fruit));
  const dairy = Math.max(0, round1(portions.dairy));
  const dairyUnit = opts.dairyUnit || 'scoop';

  const ariaSummary = [
    p > 0 ? `${fmtP(p)} palm protein` : '',
    c > 0 ? `${fmtP(c)} cupped handful carb` : '',
    v > 0 ? `${fmtP(v)} fist veggies` : '',
    f > 0 ? `${fmtP(f)} thumb fat` : '',
    fruit > 0 ? `${fmtP(fruit)} fruit` : '',
    dairy > 0 ? `${fmtP(dairy)} ${dairyUnit}` : ''
  ].filter(Boolean).join(', ') || 'Balanced plate';

  // Alternate Snack / Pre-Post Shaker & Bowl layout when veggies = 0
  if (v === 0 && (dairy > 0 || fruit > 0 || opts.isSnack)) {
    return `
      <svg class="nutri-plate-svg" viewBox="0 0 296 148" width="296" height="148" role="img" aria-label="Visual snack mockup: ${escapeHtml(ariaSummary)}">
        <title>Visual Snack Portion Mockup</title>
        <rect x="6" y="6" width="284" height="136" rx="16" fill="var(--plate-ceramic)" stroke="var(--plate-rim)" stroke-width="1.5" />
        <!-- Shaker / Dairy glass -->
        <g transform="translate(26, 20)">
          <path d="M16 24 L56 24 L51 98 A6 6 0 0 1 45 104 L27 104 A6 6 0 0 1 21 98 Z" fill="var(--bg-input)" stroke="var(--plate-rim)" stroke-width="2" />
          <path d="M18 46 L54 46 L50 97 A5 5 0 0 1 45 102 L27 102 A5 5 0 0 1 22 97 Z" fill="${dairy > 0 || p > 0 ? 'var(--plate-protein)' : 'var(--bg-surface-alt)'}" opacity="0.9" />
          <rect x="13" y="16" width="46" height="8" rx="4" fill="var(--plate-rim)" />
          <text x="36" y="78" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${dairy > 0 ? `${fmtP(dairy)}D` : `${fmtP(p)}P`}</text>
          <text x="36" y="119" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--text-secondary)">${dairy > 0 ? escapeHtml(dairyUnit) : 'Protein'}</text>
        </g>
        <!-- Snack / Carb + Fruit bowl -->
        <g transform="translate(108, 22)">
          <ellipse cx="48" cy="54" rx="42" ry="40" fill="var(--bg-input)" stroke="var(--plate-rim)" stroke-width="2" />
          <path d="${describeSectorPath(48, 54, 34, 0, c > 0 && fruit > 0 ? 200 : 359.9)}" fill="${c > 0 ? 'var(--plate-carb)' : 'var(--plate-side)'}" />
          ${c > 0 && fruit > 0 ? `<path d="${describeSectorPath(48, 54, 34, 200, 360)}" fill="var(--plate-side)" />` : ''}
          ${c > 0 ? `<text x="48" y="${fruit > 0 ? 46 : 58}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(c)}C</text>` : ''}
          ${fruit > 0 ? `<text x="${c > 0 ? 32 : 48}" y="${c > 0 ? 74 : 58}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(fruit)}Fr</text>` : ''}
          <text x="48" y="113" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--text-secondary)">Snack Bowl</text>
        </g>
        <!-- Legend -->
        <g transform="translate(212, 28)">
          <text x="0" y="10" font-size="9" font-weight="800" fill="var(--text-eyebrow)" letter-spacing="0.06em">PORTIONS</text>
          ${p > 0 ? `<rect x="0" y="20" width="8" height="8" rx="2" fill="var(--plate-protein)" /><text x="13" y="28" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(p)}P</text>` : ''}
          ${c > 0 ? `<rect x="0" y="37" width="8" height="8" rx="2" fill="var(--plate-carb)" /><text x="13" y="45" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(c)}C</text>` : ''}
          ${fruit > 0 ? `<rect x="0" y="54" width="8" height="8" rx="2" fill="var(--plate-side)" /><text x="13" y="62" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(fruit)} Fr</text>` : ''}
          ${f > 0 ? `<rect x="0" y="71" width="8" height="8" rx="2" fill="var(--plate-fat)" /><text x="13" y="79" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(f)}F</text>` : ''}
          ${dairy > 0 ? `<circle cx="4" cy="92" r="4" fill="var(--plate-rim)" /><text x="13" y="96" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(dairy)}D</text>` : ''}
        </g>
      </svg>
    `;
  }

  // Standard top-down proportional ceramic plate
  const mainSegments = [
    { key: 'veggie', val: v, code: `${fmtP(v)}V`, label: 'Veggies', fill: 'var(--plate-veg)' },
    { key: 'protein', val: p, code: `${fmtP(p)}P`, label: 'Protein', fill: 'var(--plate-protein)' },
    { key: 'carb', val: c, code: `${fmtP(c)}C`, label: 'Carbs', fill: 'var(--plate-carb)' }
  ].filter((s) => s.val > 0);

  if (mainSegments.length === 0) {
    mainSegments.push({ key: 'protein', val: 1, code: '—', label: 'Meal', fill: 'var(--bg-surface-alt)' });
  }

  const totalMain = mainSegments.reduce((sum, s) => sum + s.val, 0);
  const cx = 96;
  const cy = 86;
  const innerR = 58;
  let angleCursor = 0;

  const wedgesHtml = mainSegments.map((seg) => {
    const sweep = (seg.val / totalMain) * 360;
    const midAngle = angleCursor + sweep / 2;
    const pathD = describeSectorPath(cx, cy, innerR, angleCursor, angleCursor + sweep);
    const labelPt = polarToCartesian(cx, cy, mainSegments.length === 1 ? 0 : innerR * 0.56, midAngle);
    angleCursor += sweep;
    return `
      <path d="${pathD}" fill="${seg.fill}" stroke="var(--plate-ceramic)" stroke-width="2.5" />
      <text x="${labelPt.x.toFixed(1)}" y="${(labelPt.y + 4).toFixed(1)}" text-anchor="middle" font-size="11.5" font-weight="800" fill="var(--text-primary)" font-family="var(--font-mono)">${escapeHtml(seg.code)}</text>
    `;
  }).join('');

  // Fat accent dish/droplet overlay at plate edge when fat > 0
  const fatBadgeHtml = f > 0 ? `
    <g transform="translate(152, 28)">
      <circle cx="0" cy="0" r="14.5" fill="var(--plate-fat)" stroke="var(--plate-ceramic)" stroke-width="2.2" />
      <text x="0" y="3.5" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(f)}F</text>
    </g>
  ` : '';

  const dairyLabel = dairyUnit ? `${dairyUnit.charAt(0).toUpperCase()}${dairyUnit.slice(1)}` : 'Dairy';
  const sideBadges = [];
  if (fruit > 0) {
    sideBadges.push(`<div class="nutri-side-chip"><span class="nutri-side-swatch is-side"></span><span>Fruit</span><strong class="mono">${fmtP(fruit)}</strong></div>`);
  }
  if (dairy > 0) {
    sideBadges.push(`<div class="nutri-side-chip"><span class="nutri-side-swatch is-dairy"></span><span>${escapeHtml(dairyLabel)}</span><strong class="mono">${fmtP(dairy)}</strong></div>`);
  }

  return `
    <div class="nutri-plate-wrap">
      <svg class="nutri-plate-svg" viewBox="0 0 296 188" width="296" height="188" role="img" aria-label="Visual portion plate: ${escapeHtml(ariaSummary)}">
        <title>Proportional Hand-Portion Plate</title>
        <rect x="3" y="3" width="290" height="182" rx="16" fill="var(--bg-surface-soft)" stroke="var(--border-hairline)" stroke-width="1" />
        <!-- Ceramic plate rim & well -->
        <circle cx="${cx}" cy="${cy}" r="72" fill="var(--plate-ceramic)" stroke="var(--plate-rim)" stroke-width="2" />
        <circle cx="${cx}" cy="${cy}" r="62" fill="none" stroke="var(--plate-rim)" stroke-width="1" stroke-dasharray="2 3" opacity="0.7" />
        ${wedgesHtml}
        ${fatBadgeHtml}
        <!-- Legend column -->
        <g transform="translate(194, 24)">
          <text x="0" y="10" font-size="9" font-weight="800" fill="var(--text-eyebrow)" letter-spacing="0.06em">PLATE RATIO</text>
          ${p > 0 ? `<rect x="0" y="21" width="9" height="9" rx="2.5" fill="var(--plate-protein)" /><text x="14" y="29" font-size="10.5" font-weight="700" fill="var(--text-primary)">Protein</text><text x="86" y="29" text-anchor="end" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(p)}P</text>` : ''}
          ${c > 0 ? `<rect x="0" y="42" width="9" height="9" rx="2.5" fill="var(--plate-carb)" /><text x="14" y="50" font-size="10.5" font-weight="700" fill="var(--text-primary)">Carbs</text><text x="86" y="50" text-anchor="end" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(c)}C</text>` : ''}
          ${v > 0 ? `<rect x="0" y="63" width="9" height="9" rx="2.5" fill="var(--plate-veg)" /><text x="14" y="71" font-size="10.5" font-weight="700" fill="var(--text-primary)">Veggies</text><text x="86" y="71" text-anchor="end" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(v)}V</text>` : ''}
          ${f > 0 ? `<rect x="0" y="84" width="9" height="9" rx="2.5" fill="var(--plate-fat)" /><text x="14" y="92" font-size="10.5" font-weight="700" fill="var(--text-primary)">Fats${swapMediumFat ? '*' : ''}</text><text x="86" y="92" text-anchor="end" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(f)}F</text>` : ''}
          ${fruit > 0 ? `<rect x="0" y="105" width="9" height="9" rx="2.5" fill="var(--plate-side)" /><text x="14" y="113" font-size="10.5" font-weight="700" fill="var(--text-primary)">Fruit</text><text x="86" y="113" text-anchor="end" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(fruit)}</text>` : ''}
          ${dairy > 0 ? `<circle cx="4.5" cy="${fruit > 0 ? 130.5 : 109.5}" r="4.5" fill="var(--plate-rim)" /><text x="14" y="${fruit > 0 ? 134 : 113}" font-size="10.5" font-weight="700" fill="var(--text-primary)">${escapeHtml(dairyLabel)}</text><text x="86" y="${fruit > 0 ? 134 : 113}" text-anchor="end" font-size="10.5" font-weight="700" fill="var(--text-primary)" font-family="var(--font-mono)">${fmtP(dairy)}</text>` : ''}
        </g>
        <text x="148" y="176" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-secondary)" font-family="var(--font-mono)">${swapMediumFat ? 'ADJUSTED -0.5 FAT (MED-FAT SWAP)' : 'COOKED & PLATED ESTIMATE'}</text>
      </svg>
      ${sideBadges.length > 0 ? `<div class="nutri-side-row">${sideBadges.join('')}</div>` : ''}
    </div>
  `;
}

export function renderHandSizeGridHtml() {
  const cards = [
    {
      title: '1 Palm',
      macro: 'Lean Protein',
      meta: '~85g cooked · ~24g P',
      svg: `
        <svg class="nutri-hand-svg" viewBox="0 0 64 64" width="52" height="52" aria-hidden="true">
          <circle cx="32" cy="34" r="24" fill="var(--bg-surface-soft)" />
          <path d="M22 30 V16 a3 3 0 0 1 6 0 V26 M28 26 V13 a3 3 0 0 1 6 0 V26 M34 26 V15 a3 3 0 0 1 6 0 V28 M40 28 V20 a3 3 0 0 1 6 0 V38 c0 9-6 14-14 14 h-3 c-7 0-12-5-12-12 V31 a3 3 0 0 1 5-2 Z" fill="var(--plate-protein)" stroke="var(--text-primary)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          <ellipse cx="32" cy="37" rx="9" ry="7.5" fill="none" stroke="var(--text-primary)" stroke-width="1.5" stroke-dasharray="2.5 2.5" />
        </svg>
      `
    },
    {
      title: '1 Cupped Hand',
      macro: 'Cooked Carbs',
      meta: '~½ cup · ~22.5g C',
      svg: `
        <svg class="nutri-hand-svg" viewBox="0 0 64 64" width="52" height="52" aria-hidden="true">
          <circle cx="32" cy="34" r="24" fill="var(--bg-surface-soft)" />
          <path d="M12 34 c2 12 10 18 20 18 s18-6 20-18 c-6 3-13 4-20 4 s-14-1-20-4 Z" fill="var(--plate-carb)" stroke="var(--text-primary)" stroke-width="2" stroke-linejoin="round" />
          <ellipse cx="32" cy="30" rx="14" ry="8" fill="var(--plate-carb)" opacity="0.65" stroke="var(--text-primary)" stroke-width="1.6" stroke-dasharray="3 2" />
        </svg>
      `
    },
    {
      title: '1 Fist',
      macro: 'Veggies',
      meta: '~1 cup cooked / raw',
      svg: `
        <svg class="nutri-hand-svg" viewBox="0 0 64 64" width="52" height="52" aria-hidden="true">
          <circle cx="32" cy="34" r="24" fill="var(--bg-surface-soft)" />
          <rect x="17" y="21" width="30" height="24" rx="10" fill="var(--plate-veg)" stroke="var(--text-primary)" stroke-width="2" />
          <path d="M24 21 v9 M32 21 v9 M40 21 v9 M20 34 h24" stroke="var(--text-primary)" stroke-width="1.8" stroke-linecap="round" />
          <path d="M23 45 v5 a4 4 0 0 0 4 4 h10 a4 4 0 0 0 4-4 v-5" fill="var(--plate-veg)" stroke="var(--text-primary)" stroke-width="2" />
        </svg>
      `
    },
    {
      title: '1 Thumb',
      macro: 'Healthy Fats',
      meta: '~1 tbsp · 1 tsp oil',
      svg: `
        <svg class="nutri-hand-svg" viewBox="0 0 64 64" width="52" height="52" aria-hidden="true">
          <circle cx="32" cy="34" r="24" fill="var(--bg-surface-soft)" />
          <rect x="24" y="13" width="16" height="36" rx="8" fill="var(--plate-fat)" stroke="var(--text-primary)" stroke-width="2" />
          <path d="M26 24 h12" stroke="var(--text-primary)" stroke-width="1.8" stroke-linecap="round" />
          <rect x="27" y="16" width="10" height="5" rx="2.5" fill="var(--bg-input)" opacity="0.55" />
        </svg>
      `
    }
  ];

  return `
    <div class="nutri-hand-grid" role="list" aria-label="Hand-size portion reference">
      ${cards.map((c) => `
        <div class="nutri-hand-card" role="listitem">
          ${c.svg}
          <div class="min-w-0">
            <div class="nutri-hand-title">${escapeHtml(c.title)}</div>
            <div class="nutri-hand-macro">${escapeHtml(c.macro)}</div>
            <div class="nutri-hand-meta mono">${escapeHtml(c.meta)}</div>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

const MEAL_IDEAS = {
  breakfast: [
    { title: 'Chicken & Jasmine Rice Morning Plate', leanP: 'chicken breast', medP: 'chicken thigh', carb: 'jasmine rice', veg: 'cucumber & tomatoes', fat: 'olive oil drizzle', fruit: 'sliced apple' },
    { title: 'Egg-White & Sweet Potato Bowl', leanP: 'egg whites + lean ham', medP: '2 whole eggs + egg whites', carb: 'boiled sweet potato', veg: 'sautéed spinach', fat: 'avocado slices', fruit: 'fresh berries' },
    { title: 'Greek Yogurt, Oats & Whey Bowl', leanP: 'whey / lean turkey', medP: 'salmon toast side', carb: 'rolled oats', veg: 'cherry tomatoes', fat: 'peanut butter', fruit: 'banana slices' },
    { title: 'Garlic Shrimp & Rice Noodle Bowl', leanP: 'boiled shrimp', medP: 'pan-seared beef', carb: 'cooked rice noodles', veg: 'bean sprouts & herbs', fat: 'sesame oil', fruit: 'guava wedge' }
  ],
  lunch: [
    { title: 'Grilled Chicken & Jasmine Rice', leanP: 'grilled chicken breast', medP: 'grilled chicken thigh', carb: 'cooked jasmine rice', veg: 'steamed broccoli', fat: 'olive oil', fruit: 'dragon fruit' },
    { title: 'White Fish, Brown Rice & Bok Choy', leanP: 'steamed cod / tilapia', medP: 'seared salmon fillet', carb: 'cooked brown rice', veg: 'bok choy & carrots', fat: 'toasted sesame oil', fruit: 'orange wedge' },
    { title: 'Lean Pork & Broccoli Power Bowl', leanP: 'lean pork tenderloin', medP: 'marbled pork shoulder', carb: 'boiled sweet potato', veg: 'broccoli & green beans', fat: 'roasted peanuts', fruit: 'apple slices' },
    { title: 'Garlic Shrimp & Glass Noodle Plate', leanP: 'garlic-seared shrimp', medP: 'stir-fried beef slices', carb: 'cooked glass noodles', veg: 'cabbage & bell pepper', fat: 'avocado', fruit: 'watermelon' }
  ],
  snack: [
    { title: 'Whey Shake & Banana Recovery', leanP: 'whey protein scoop', medP: 'whole milk + whey', carb: 'rice cakes / bread', veg: 'light side salad', fat: 'almond butter', fruit: 'ripe banana' },
    { title: 'Greek Yogurt & Oats Cup', leanP: 'Greek yogurt / whey', medP: 'whole-milk yogurt', carb: 'dry oats / granola', veg: 'cucumber sticks', fat: 'chopped walnuts', fruit: 'diced apple' },
    { title: 'Pre-Workout Milk & Sweet Potato', leanP: 'whey / egg whites', medP: '2 boiled eggs', carb: 'roasted sweet potato', veg: 'cherry tomatoes', fat: 'cashews', fruit: 'small mango / pear' },
    { title: 'Berry Milk & Whole-Wheat Toast', leanP: 'lean turkey / whey', medP: 'peanut butter & egg', carb: 'whole-wheat toast', veg: 'sliced greens', fat: 'peanut butter', fruit: 'mixed berries' }
  ],
  dinner: [
    { title: 'Herb Chicken & Broccoli Rice Plate', leanP: 'herb chicken breast', medP: 'pan-seared salmon', carb: 'cooked jasmine rice', veg: 'steamed broccoli', fat: 'olive oil', fruit: 'kiwi / berries' },
    { title: 'Seared Fish & Sweet Potato Greens', leanP: 'grilled white fish', medP: 'baked salmon fillet', carb: 'mashed sweet potato', veg: 'asparagus & lettuce', fat: 'sliced avocado', fruit: 'pear wedge' },
    { title: 'Stir-Fried Beef & Morning Glory', leanP: 'lean flank beef', medP: 'ribeye / sirloin strips', carb: 'brown rice', veg: 'morning glory greens', fat: 'cooking oil', fruit: 'guava slices' },
    { title: 'Tofu, Shrimp & Mixed Veggies Bowl', leanP: 'firm tofu & shrimp', medP: 'tofu & 2 whole eggs', carb: 'steamed rice / quinoa', veg: 'mushrooms & bok choy', fat: 'sesame oil', fruit: 'dragon fruit' }
  ]
};

function resolveSlotKey(meal) {
  const id = String(meal?.id || '').toLowerCase();
  const name = String(meal?.name || '').toLowerCase();
  if (id.includes('breakfast') || name.includes('breakfast')) return 'breakfast';
  if (id.includes('lunch') || name.includes('lunch')) return 'lunch';
  if (id.includes('snack') || name.includes('snack') || name.includes('pre/post')) return 'snack';
  return 'dinner';
}

export function buildMealMockupIdea(meal, opts = {}) {
  const slotKey = resolveSlotKey(meal);
  const list = MEAL_IDEAS[slotKey] || MEAL_IDEAS.dinner;
  const idx = ((Number(opts.ideaIndex) || 0) % list.length + list.length) % list.length;
  const tpl = list[idx];
  const swapMediumFat = !!opts.swapMediumFat;
  const p = meal?.portions || {};

  const pVal = Math.max(0, round1(p.protein));
  const cVal = Math.max(0, round1(p.carb));
  const vVal = Math.max(0, round1(p.veggie));
  const rawF = Math.max(0, round1(p.fat));
  const fVal = swapMediumFat ? Math.max(0, round1(rawF - 0.5)) : rawF;
  const frVal = Math.max(0, round1(p.fruit));
  const dVal = Math.max(0, round1(p.dairy));

  const items = [];
  if (pVal > 0) {
    const g = Math.round((pVal * 85) / 5) * 5;
    items.push({ emoji: '🥩', text: `~${g}g ${swapMediumFat ? tpl.medP : tpl.leanP} (${fmtP(pVal)} palm${pVal > 1 ? 's' : ''})` });
  }
  if (cVal > 0) {
    const cups = fmtP(cVal * 0.5);
    items.push({ emoji: '🍚', text: `~${cups} cup ${tpl.carb} (${fmtP(cVal)} cupped)` });
  }
  if (vVal > 0) {
    items.push({ emoji: '🥦', text: `~${fmtP(vVal)} cup ${tpl.veg} (${fmtP(vVal)} fist${vVal > 1 ? 's' : ''})` });
  }
  if (fVal > 0) {
    items.push({ emoji: '🥑', text: `${fmtP(fVal)} tsp/thumb ${tpl.fat}${swapMediumFat ? ' (reduced -0.5)' : ''}` });
  } else if (swapMediumFat && rawF > 0) {
    items.push({ emoji: '🥑', text: `Skip extra oil (covered by med-fat protein)` });
  }
  if (frVal > 0) {
    items.push({ emoji: '🍎', text: `${fmtP(frVal)} handful ${tpl.fruit}` });
  }
  if (dVal > 0) {
    const unit = meal?.dairyUnit || 'scoop';
    items.push({ emoji: '🥛', text: `${fmtP(dVal)} ${unit}${dVal > 1 ? (unit === 'pouch' ? 'es' : 's') : ''} milk / whey` });
  }

  return {
    index: idx,
    total: list.length,
    title: swapMediumFat ? `${tpl.title} (Med-Fat)` : tpl.title,
    items,
    summaryLine: `${tpl.title}${swapMediumFat ? ' • Med-Fat swap' : ''}`
  };
}
