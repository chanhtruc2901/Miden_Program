/**
 * Accessible Modal & Bottom Sheet lifecycle manager (WCAG 2.2 AA).
 * - Smooth enter/exit CSS transitions respecting prefers-reduced-motion.
 * - Focus trap (Tab / Shift+Tab), Escape-to-close on topmost dialog, and focus restoration.
 * - Avoids auto-focusing text inputs on touch viewports so the iOS keyboard doesn't jump.
 */

const openStack = [];
const openerMap = new WeakMap();
const closeTimers = new WeakMap();
let initialized = false;

function resolveEl(elOrId) {
  if (!elOrId) return null;
  return typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function getFocusable(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
  )).filter((el) => {
    if (el.offsetParent === null) return false;
    return !el.closest('.hidden');
  });
}

function handleGlobalKeydown(e) {
  if (openStack.length === 0) return;
  const topEl = openStack[openStack.length - 1];
  if (!topEl || topEl.classList.contains('hidden')) return;

  if (e.key === 'Escape') {
    e.preventDefault();
    closeModal(topEl);
    return;
  }

  if (e.key === 'Tab') {
    const sheet = topEl.querySelector('.modal-sheet') || topEl;
    const focusables = getFocusable(sheet);
    if (focusables.length === 0) {
      e.preventDefault();
      sheet.focus?.();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey) {
      if (document.activeElement === first || document.activeElement === sheet || !sheet.contains(document.activeElement)) {
        e.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !sheet.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }
}

export function initModalManager() {
  if (initialized || typeof document === 'undefined') return;
  initialized = true;
  document.addEventListener('keydown', handleGlobalKeydown);
}

export function openModal(elOrId) {
  initModalManager();
  const el = resolveEl(elOrId);
  if (!el) return;

  const pendingTimer = closeTimers.get(el);
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    closeTimers.delete(el);
  }

  if (!openStack.includes(el)) {
    const active = document.activeElement;
    if (active && active !== document.body && !el.contains(active)) {
      openerMap.set(el, active);
    }
    openStack.push(el);
  }

  el.classList.remove('hidden');
  el.setAttribute('aria-hidden', 'false');

  const sheet = el.querySelector('.modal-sheet');
  if (sheet) {
    if (!sheet.hasAttribute('tabindex')) sheet.setAttribute('tabindex', '-1');
    sheet.scrollTop = 0;
  }

  const reveal = () => {
    el.classList.add('is-open');
    // Move focus to the sheet container so screen readers enter the dialog without popping mobile keyboard
    sheet?.focus?.({ preventScroll: true });
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(reveal);
  else reveal();
}

export function closeModal(elOrId) {
  const el = resolveEl(elOrId);
  if (!el) return;

  const idx = openStack.indexOf(el);
  if (idx >= 0) openStack.splice(idx, 1);

  el.classList.remove('is-open');
  el.setAttribute('aria-hidden', 'true');

  const finishHide = () => {
    el.classList.add('hidden');
    closeTimers.delete(el);
  };

  if (prefersReducedMotion()) {
    finishHide();
  } else {
    const prev = closeTimers.get(el);
    if (prev) clearTimeout(prev);
    const t = setTimeout(finishHide, 165);
    closeTimers.set(el, t);
  }

  const opener = openerMap.get(el);
  if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
    setTimeout(() => {
      try { opener.focus({ preventScroll: true }); } catch {}
    }, 0);
  }
  openerMap.delete(el);
}
