/**
 * PlatingGuideModal — 100% English quick reference bottom sheet with:
 * 1. Plating Rule (measure after cooked & plated)
 * 2. Medium-fat protein swap rule (-0.5 thumb fat/oil)
 * 3. Quick food swap list for 5 macro groups
 */

import { openModal, closeModal } from '../../ui/modalManager.js';
import { icon } from '../../ui/icons.js';
import { renderHandSizeGridHtml } from './portionMockup.js';

export const SWAP_GROUPS = [
  {
    key: 'carb',
    icon: '🍚',
    label: 'Carbs (1 cupped handful)',
    items: ['Jasmine / brown rice', 'Boiled sweet potato / potato', 'Oats / whole-wheat bread', 'Cooked noodles / pasta']
  },
  {
    key: 'protein',
    icon: '🥩',
    label: 'Lean Protein (1 palm)',
    items: ['Chicken breast / lean pork / lean beef', 'White fish (tilapia, cod, basa)', 'Shrimp / squid / firm tofu', '4–5 egg whites or 1 scoop Whey']
  },
  {
    key: 'fat',
    icon: '🥑',
    label: 'Healthy Fats (1 thumb)',
    items: ['Olive oil / cooking oil (1 tsp)', 'Peanut butter / almond butter', 'Almonds / walnuts / cashews', '1/4 ripe avocado']
  },
  {
    key: 'veggie',
    icon: '🥦',
    label: 'Veggies (1 fist)',
    items: ['Broccoli / bok choy / morning glory', 'Tomatoes / cucumber / lettuce', 'Pumpkin / green beans / asparagus', 'Mushrooms (oyster, enoki, shiitake)']
  },
  {
    key: 'fruit',
    icon: '🍎',
    label: 'Fruit (1 handful)',
    items: ['1 medium apple / pear / orange', '1 small banana', '1 small cup berries', '1 slice watermelon / dragon fruit / guava']
  }
];

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderPlatingGuideHtml() {
  const groupsHtml = SWAP_GROUPS.map((g) => `
    <div class="nutri-swap-group">
      <div class="nutri-swap-title">
        <span aria-hidden="true">${g.icon}</span>
        <span>${escapeHtml(g.label)}</span>
      </div>
      <div class="nutri-swap-chips">
        ${g.items.map((item) => `<span class="nutri-swap-chip">${escapeHtml(item)}</span>`).join('')}
      </div>
    </div>
  `).join('');

  return `
    <div class="modal-sheet stack-md nutri-modal-sheet" tabindex="-1">
      <div class="nutri-modal-header">
        <div class="min-w-0">
          <p class="nutri-eyebrow">QUICK REFERENCE</p>
          <h3 id="nutriPlatingTitle" class="nutri-modal-title">Portion &amp; Swap Guide</h3>
        </div>
        <button type="button" class="modal-close nutri-touch-target" aria-label="Close guide" data-nutri-close="1">${icon('x', 16)}</button>
      </div>

      <div class="stack-sm">
        <p class="nutri-rule-heading">Visual Hand-Size Reference</p>
        ${renderHandSizeGridHtml()}
      </div>

      <div class="nutri-rule-card">
        <div class="nutri-rule-badge">1</div>
        <div class="min-w-0">
          <p class="nutri-rule-heading">Plating Rule — Measure After Cooking</p>
          <p class="nutri-rule-text">Always measure portions with your hand <strong>after food is cooked and plated</strong>, never raw weight, to keep estimates consistent.</p>
        </div>
      </div>

      <div class="nutri-rule-card nutri-rule-amber">
        <div class="nutri-rule-badge nutri-rule-badge-amber">2</div>
        <div class="min-w-0">
          <p class="nutri-rule-heading">Medium-Fat Protein Swap → Reduce Fat</p>
          <p class="nutri-rule-text">When swapping <span class="mono">1</span> <strong>Lean Protein</strong> portion (chicken breast / white fish) for <strong>Medium-Fat Protein</strong> (salmon, beef, chicken thigh, 2 whole eggs) → <strong>reduce oil/fat by <span class="mono">0.5</span> thumb</strong> in that meal.</p>
        </div>
      </div>

      <div class="stack-sm">
        <div class="nutri-rule-inline-title">
          <span class="nutri-rule-badge nutri-rule-badge-sage">3</span>
          <span class="nutri-rule-heading">Quick Food Swaps (5 Macro Groups)</span>
        </div>
        <div class="stack-sm">${groupsHtml}</div>
      </div>

      <button type="button" class="btn btn-primary nutri-touch-target nutri-full-btn" data-nutri-close="1">Got it</button>
    </div>
  `;
}

function ensureContainer() {
  let el = document.getElementById('nutriPlatingModal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'nutriPlatingModal';
    el.className = 'hidden modal-backdrop';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'nutriPlatingTitle');
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('click', (e) => {
      if (e.target === el) closePlatingGuide();
    });
    document.body.appendChild(el);
  }
  return el;
}

export function openPlatingGuide() {
  const el = ensureContainer();
  el.innerHTML = renderPlatingGuideHtml();
  el.querySelectorAll('[data-nutri-close]').forEach((btn) => {
    btn.addEventListener('click', closePlatingGuide);
  });
  openModal(el);
}

export function closePlatingGuide() {
  closeModal('nutriPlatingModal');
}
