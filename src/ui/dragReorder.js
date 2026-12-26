/**
 * Cross-device Pointer Events Drag & Drop engine (zero external deps).
 * - Supports iPhone press-and-hold (~250ms) reordering without hijacking native vertical scroll.
 * - Supports Windows immediate handle drag for intra-day reorder AND cross-day / library-to-day drops.
 */

function removeEl(el) {
  if (el && el.parentNode) el.parentNode.removeChild(el);
}

function makeGhost(label, x, y, width) {
  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.textContent = label || 'Moving exercise…';
  ghost.style.width = `${Math.min(340, Math.max(180, width || 240))}px`;
  ghost.style.left = `${Math.max(8, Math.min(window.innerWidth - 200, x - 36))}px`;
  ghost.style.top = `${Math.max(8, y - 22)}px`;
  document.body.appendChild(ghost);
  return ghost;
}

function moveGhost(ghost, startY, curY, startX, curX, horizontal = false) {
  if (!ghost) return;
  const dy = curY - startY;
  const dx = horizontal ? (curX - startX) : 0;
  ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(1.02)`;
}

function computeDropIndex(items, clientY) {
  for (let i = 0; i < items.length; i++) {
    const r = items[i].getBoundingClientRect();
    if (clientY < r.top + r.height / 2) return i;
  }
  return items.length;
}

function positionDropLine(lineEl, items, dropIdx, container) {
  if (!lineEl || !container) return;
  if (items.length === 0) {
    const cr = container.getBoundingClientRect();
    lineEl.style.top = `${cr.top + 8}px`;
    lineEl.style.left = `${cr.left + 8}px`;
    lineEl.style.width = `${Math.max(80, cr.width - 16)}px`;
    return;
  }
  const refEl = dropIdx < items.length ? items[dropIdx] : items[items.length - 1];
  const r = refEl.getBoundingClientRect();
  const y = dropIdx < items.length ? r.top - 5 : r.bottom + 3;
  lineEl.style.top = `${y}px`;
  lineEl.style.left = `${r.left + 6}px`;
  lineEl.style.width = `${Math.max(80, r.width - 12)}px`;
}

/**
 * Attaches delegated press-and-hold (touch) + handle drag (mouse/touch) reordering onto a card list.
 */
export function attachTouchLongPressReorder(container, {
  itemSelector = '.ex-card',
  handleSelector = '.drag-handle',
  ignoreSelector = 'button, input, select, textarea, a, label, .quick-set-pill, .ex-edit-controls, .mobile-quick-edit',
  holdMs = 250,
  scrollContainer = null,
  onReorder
} = {}) {
  if (!container || container.__mitrackLongPressBound) return;
  container.__mitrackLongPressBound = true;

  let timer = null;
  let active = null;
  let ghost = null;
  let dropLine = null;
  let scrollRaf = 0;

  function stopAutoScroll() {
    if (scrollRaf) {
      cancelAnimationFrame(scrollRaf);
      scrollRaf = 0;
    }
  }

  function cleanup() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    stopAutoScroll();
    if (active?.sourceEl) active.sourceEl.classList.remove('is-drag-source');
    container.classList.remove('is-dragging');
    removeEl(ghost);
    removeEl(dropLine);
    ghost = null;
    dropLine = null;
    active = null;
  }

  function autoScrollTick() {
    if (!active || !active.dragging || !scrollContainer) {
      scrollRaf = 0;
      return;
    }
    const r = scrollContainer.getBoundingClientRect();
    const edge = 68;
    if (active.lastY < r.top + edge) {
      scrollContainer.scrollTop -= 9;
    } else if (active.lastY > r.bottom - edge) {
      scrollContainer.scrollTop += 9;
    }
    scrollRaf = requestAnimationFrame(autoScrollTick);
  }

  function activateDrag() {
    if (!active || active.dragging) return;
    active.dragging = true;
    const items = Array.from(container.querySelectorAll(itemSelector));
    active.items = items;
    active.dropIdx = active.fromIdx;

    active.sourceEl.classList.add('is-drag-source');
    container.classList.add('is-dragging');
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      try { navigator.vibrate(20); } catch {}
    }

    const rect = active.sourceEl.getBoundingClientRect();
    const titleEl = active.sourceEl.querySelector('.ex-name');
    ghost = makeGhost(titleEl ? titleEl.textContent : 'Exercise', rect.left + 36, active.lastY, rect.width);

    dropLine = document.createElement('div');
    dropLine.className = 'drag-drop-line';
    document.body.appendChild(dropLine);
    positionDropLine(dropLine, items, active.dropIdx, container);

    try { container.setPointerCapture(active.pointerId); } catch {}
    if (scrollContainer && !scrollRaf) scrollRaf = requestAnimationFrame(autoScrollTick);
  }

  function onPointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const card = e.target.closest(itemSelector);
    if (!card || !container.contains(card)) return;
    const isHandle = !!e.target.closest(handleSelector);
    if (!isHandle && e.target.closest(ignoreSelector)) return;

    const items = Array.from(container.querySelectorAll(itemSelector));
    const fromIdx = items.indexOf(card);
    if (fromIdx < 0 || items.length < 2) return;

    active = {
      pointerId: e.pointerId,
      sourceEl: card,
      fromIdx,
      dropIdx: fromIdx,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      dragging: false
    };

    if (isHandle) {
      e.preventDefault();
      activateDrag();
    } else {
      timer = setTimeout(() => {
        timer = null;
        activateDrag();
      }, holdMs);
    }
  }

  function onPointerMove(e) {
    if (!active || e.pointerId !== active.pointerId) return;
    active.lastX = e.clientX;
    active.lastY = e.clientY;

    if (!active.dragging) {
      const dist = Math.hypot(e.clientX - active.startX, e.clientY - active.startY);
      if (dist > 8) {
        cleanup();
      }
      return;
    }

    e.preventDefault();
    moveGhost(ghost, active.startY, e.clientY, active.startX, e.clientX, false);
    const items = Array.from(container.querySelectorAll(itemSelector));
    active.items = items;
    active.dropIdx = computeDropIndex(items, e.clientY);
    positionDropLine(dropLine, items, active.dropIdx, container);
  }

  function onPointerUp(e) {
    if (!active || e.pointerId !== active.pointerId) return;
    if (active.dragging) {
      const fromIdx = active.fromIdx;
      let toIdx = active.dropIdx;
      if (toIdx > fromIdx) toIdx -= 1;
      container.dataset.suppressClickUntil = String(Date.now() + 450);
      cleanup();
      if (fromIdx !== toIdx && typeof onReorder === 'function') {
        onReorder(fromIdx, toIdx);
      }
    } else {
      cleanup();
    }
  }

  function onKeydown(e) {
    if (e.key === 'Escape' && active?.dragging) {
      e.preventDefault();
      cleanup();
    }
  }

  container.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeydown);
}

/**
 * Attaches delegated cross-day & library-to-day pointer dragging inside Windows Coach Studio.
 */
export function attachStudioCrossDayDrag(rootEl, {
  onMoveExercise,
  onDropLibraryItem
} = {}) {
  if (!rootEl || rootEl.__mitrackStudioDragBound) return;
  rootEl.__mitrackStudioDragBound = true;

  let active = null;
  let ghost = null;
  let dropLine = null;
  let hoveredDay = null;

  function clearHoverDay() {
    if (hoveredDay) hoveredDay.classList.remove('is-drop-target-day');
    hoveredDay = null;
  }

  function cleanup() {
    clearHoverDay();
    if (active?.sourceEl) active.sourceEl.classList.remove('is-drag-source');
    rootEl.classList.remove('is-studio-dragging');
    removeEl(ghost);
    removeEl(dropLine);
    ghost = null;
    dropLine = null;
    active = null;
  }

  function findDayTarget(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el) return null;
    return el.closest('[data-studio-day-card]');
  }

  function onPointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const exHandle = e.target.closest('.studio-drag-handle');
    const libHandle = e.target.closest('.studio-lib-drag-handle');
    if (!exHandle && !libHandle) return;

    e.preventDefault();
    if (libHandle) {
      const libRow = libHandle.closest('[data-lib-code]');
      if (!libRow) return;
      const libCode = libRow.getAttribute('data-lib-code');
      const title = libRow.getAttribute('data-lib-name') || libCode;
      active = {
        pointerId: e.pointerId,
        kind: 'library',
        libCode,
        sourceEl: libRow,
        startX: e.clientX,
        startY: e.clientY,
        toSessionIdx: null,
        toExIdx: 0
      };
      libRow.classList.add('is-drag-source');
      ghost = makeGhost(`+ ${title}`, e.clientX, e.clientY, 240);
    } else {
      const row = exHandle.closest('[data-studio-ex-row]');
      if (!row) return;
      const fromSessionIdx = parseInt(row.getAttribute('data-session-idx'), 10);
      const fromExIdx = parseInt(row.getAttribute('data-ex-idx'), 10);
      const title = row.getAttribute('data-ex-name') || 'Exercise';
      active = {
        pointerId: e.pointerId,
        kind: 'exercise',
        fromSessionIdx,
        fromExIdx,
        sourceEl: row,
        startX: e.clientX,
        startY: e.clientY,
        toSessionIdx: fromSessionIdx,
        toExIdx: fromExIdx
      };
      row.classList.add('is-drag-source');
      ghost = makeGhost(title, e.clientX, e.clientY, 250);
    }

    rootEl.classList.add('is-studio-dragging');
    dropLine = document.createElement('div');
    dropLine.className = 'drag-drop-line studio-drop-line';
    document.body.appendChild(dropLine);
  }

  function onPointerMove(e) {
    if (!active || e.pointerId !== active.pointerId) return;
    e.preventDefault();
    moveGhost(ghost, active.startY, e.clientY, active.startX, e.clientX, true);

    const dayCard = findDayTarget(e.clientX, e.clientY);
    if (!dayCard || !rootEl.contains(dayCard)) {
      clearHoverDay();
      if (dropLine) dropLine.style.opacity = '0';
      return;
    }

    if (hoveredDay !== dayCard) {
      clearHoverDay();
      hoveredDay = dayCard;
      dayCard.classList.add('is-drop-target-day');
    }

    const listEl = dayCard.querySelector('.studio-day-ex-list') || dayCard;
    const rows = Array.from(listEl.querySelectorAll('[data-studio-ex-row]'));
    const toSessionIdx = parseInt(dayCard.getAttribute('data-session-idx'), 10);
    const toExIdx = computeDropIndex(rows, e.clientY);
    active.toSessionIdx = toSessionIdx;
    active.toExIdx = toExIdx;

    if (dropLine) {
      dropLine.style.opacity = '1';
      positionDropLine(dropLine, rows, toExIdx, listEl);
    }
  }

  function onPointerUp(e) {
    if (!active || e.pointerId !== active.pointerId) return;
    const payload = { ...active };
    const hadTarget = hoveredDay !== null && Number.isFinite(payload.toSessionIdx);
    cleanup();
    if (!hadTarget) return;

    if (payload.kind === 'library' && payload.libCode && typeof onDropLibraryItem === 'function') {
      onDropLibraryItem({
        libCode: payload.libCode,
        toSessionIdx: payload.toSessionIdx,
        toExIdx: payload.toExIdx
      });
    } else if (payload.kind === 'exercise' && typeof onMoveExercise === 'function') {
      let targetIdx = payload.toExIdx;
      if (payload.fromSessionIdx === payload.toSessionIdx && targetIdx > payload.fromExIdx) {
        targetIdx -= 1;
      }
      if (payload.fromSessionIdx === payload.toSessionIdx && targetIdx === payload.fromExIdx) return;
      onMoveExercise({
        fromSessionIdx: payload.fromSessionIdx,
        fromExIdx: payload.fromExIdx,
        toSessionIdx: payload.toSessionIdx,
        toExIdx: targetIdx
      });
    }
  }

  function onKeydown(e) {
    if (e.key === 'Escape' && active) {
      e.preventDefault();
      cleanup();
    }
  }

  rootEl.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('keydown', onKeydown);
}
