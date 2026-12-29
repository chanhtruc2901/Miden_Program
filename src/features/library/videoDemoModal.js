/**
 * Demo Video Modal — Lazy-mounted inline player (YouTube-nocookie, Shorts 9:16,
 * Vimeo, Google Drive, direct MP4) + external quick-open (Instagram/TikTok) +
 * YouTube form search fallback + inline Coach URL/cue editor synced via Supabase.
 */
import * as idbStore from '../../storage/idbStore.js';
import {
  getLoadedBaseLibrary,
  ensureExerciseLibraryLoaded,
  mergeLibraryLists,
  findLibraryEntryInList
} from '../../data/libraryMeta.js';
import {
  parseExerciseVideoUrl,
  buildYoutubeDemoSearchUrl
} from '../../services/videoEmbed.js';
import {
  ctx,
  escapeHtml,
  getCurrentWeek,
  getCurrentSession,
  queueSessionDelta,
  showToast,
  triggerRenderAll
} from '../../state/appContext.js';
import { openModal, closeModal } from '../../ui/modalManager.js';
import { icon } from '../../ui/icons.js';

let activeVideoCtx = null;
let editorOpen = false;

function resolveVideoContext(opts = {}) {
  const week = getCurrentWeek();
  let session = getCurrentSession();
  if (opts.sessionIdx != null && week?.sessions?.[opts.sessionIdx]) {
    session = week.sessions[opts.sessionIdx];
  }

  let sessionEx = null;
  if (session && Array.isArray(session.exercises)) {
    if (opts.exId) sessionEx = session.exercises.find((e) => e.id === opts.exId) || null;
    else if (opts.exIdx != null && session.exercises[opts.exIdx]) sessionEx = session.exercises[opts.exIdx];
  }

  const allLib = mergeLibraryLists(ctx.customLibrary, ctx.remoteLibraryCache, getLoadedBaseLibrary());
  const libEntry = opts.libCode
    ? (allLib.find((i) => i.code === opts.libCode) || null)
    : (sessionEx ? findLibraryEntryInList(sessionEx, allLib) : null);

  const name = opts.name || sessionEx?.name || libEntry?.name || 'Exercise Demo';
  const libCode = libEntry?.code || opts.libCode || sessionEx?.libCode || '';
  const videoUrl = String(opts.videoUrl || sessionEx?.videoUrl || libEntry?.videoUrl || '').trim();
  const customCue = String(libEntry?.customCue || '').trim();

  return { week, session, sessionEx, libEntry, libCode, name, videoUrl, customCue };
}

function renderPlayerStage(resolved) {
  const host = document.getElementById('videoDemoPlayerHost');
  if (!host) return;

  const parsed = resolved.videoUrl ? parseExerciseVideoUrl(resolved.videoUrl) : null;
  const searchUrl = buildYoutubeDemoSearchUrl(resolved.name);

  if (parsed && parsed.ok && parsed.canEmbed) {
    const safeTitle = escapeHtml(`${resolved.name} demo video`);
    const safeSrc = escapeHtml(parsed.embedUrl);
    const safeOrig = escapeHtml(parsed.originalUrl);
    const mediaHtml = parsed.isDirectVideo
      ? `<video class="video-player-el" src="${safeSrc}" controls playsinline preload="metadata"></video>`
      : `<iframe class="video-player-el" src="${safeSrc}" title="${safeTitle}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;

    host.innerHTML = `
      <div class="video-stage ${parsed.isVertical ? 'is-vertical' : ''}">${mediaHtml}</div>
      <div class="video-stage-bar">
        <span class="tag tag-mob mono">${escapeHtml(parsed.label)}</span>
        <a href="${safeOrig}" target="_blank" rel="noopener noreferrer" class="video-ext-link">
          ${icon('externalLink', 13)}<span>Open original</span>
        </a>
      </div>
    `;
    return;
  }

  if (parsed && parsed.ok && !parsed.canEmbed) {
    const safeOrig = escapeHtml(parsed.originalUrl);
    const providerName = escapeHtml(parsed.providerName || 'Browser');
    host.innerHTML = `
      <div class="video-fallback-card">
        <div class="video-fallback-icon" aria-hidden="true">${icon('externalLink', 22)}</div>
        <span class="tag tag-code mono">${escapeHtml(parsed.label)}</span>
        <p class="video-fallback-title">Opens externally on ${providerName}</p>
        <p class="video-fallback-sub">This link format cannot be embedded inline inside the app.</p>
        <div class="video-fallback-actions">
          <a href="${safeOrig}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
            ${icon('externalLink', 15)}<span>Open in ${providerName}</span>
          </a>
          <a href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">
            ${icon('search', 14)}<span>YouTube Search</span>
          </a>
        </div>
      </div>
    `;
    return;
  }

  host.innerHTML = `
    <div class="video-fallback-card">
      <div class="video-fallback-icon" aria-hidden="true">${icon('video', 24)}</div>
      <p class="video-fallback-title">No demo video linked yet</p>
      <p class="video-fallback-sub">Search form tutorials on YouTube or attach a YouTube, Shorts, Vimeo, Drive, MP4, Instagram, or TikTok link.</p>
      <div class="video-fallback-actions">
        <a href="${escapeHtml(searchUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary">
          ${icon('search', 15)}<span>Search Form on YouTube</span>
        </a>
        <button type="button" onclick="toggleVideoEditor(true)" class="btn btn-secondary">
          ${icon('plus', 14)}<span>Attach Video Link</span>
        </button>
      </div>
    </div>
  `;
}

function renderMetaBox(resolved) {
  const box = document.getElementById('videoDemoMetaBox');
  if (!box) return;
  const entry = resolved.libEntry;
  if (!entry && !resolved.customCue && !resolved.sessionEx?.note) {
    box.classList.add('hidden');
    return;
  }
  const rows = [];
  if (entry?.profile) rows.push(`<div><strong>Resistance Profile:</strong> ${escapeHtml(entry.profile)}</div>`);
  if (entry?.primary) rows.push(`<div><strong>Target:</strong> ${escapeHtml(entry.primary)}${entry.syn1 && entry.syn1 !== 'None' ? ` • ${escapeHtml(entry.syn1)}` : ''}</div>`);
  if (resolved.customCue) rows.push(`<div class="video-custom-cue"><strong>Coach Cue Override:</strong> ${escapeHtml(resolved.customCue)}</div>`);
  if (entry?.bio) rows.push(`<div><strong>Biomechanics:</strong> ${escapeHtml(entry.bio)}</div>`);
  if (entry?.cue) rows.push(`<div>${escapeHtml(entry.cue)}</div>`);
  if (!entry?.cue && resolved.sessionEx?.note) rows.push(`<div><strong>Session Note:</strong> ${escapeHtml(resolved.sessionEx.note)}</div>`);

  if (rows.length === 0) {
    box.classList.add('hidden');
    return;
  }
  box.innerHTML = rows.join('');
  box.classList.remove('hidden');
}

function updateUrlStatusPill(rawUrl) {
  const statusEl = document.getElementById('videoDemoUrlStatus');
  if (!statusEl) return;
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    statusEl.textContent = 'Paste YouTube, Shorts, Vimeo, Drive, MP4, IG, or TikTok URL';
    statusEl.className = 'video-url-status';
    return;
  }
  const parsed = parseExerciseVideoUrl(trimmed);
  if (!parsed.ok) {
    statusEl.textContent = parsed.error || 'Invalid URL';
    statusEl.className = 'video-url-status is-danger';
  } else if (parsed.canEmbed) {
    statusEl.textContent = parsed.label;
    statusEl.className = 'video-url-status is-sage';
  } else {
    statusEl.textContent = parsed.label;
    statusEl.className = 'video-url-status is-amber';
  }
}

export function handleVideoUrlDraftInput(val) {
  updateUrlStatusPill(val);
}

export function toggleVideoEditor(forceState) {
  editorOpen = typeof forceState === 'boolean' ? forceState : !editorOpen;
  const box = document.getElementById('videoDemoEditorBox');
  const btn = document.getElementById('videoDemoEditorToggleBtn');
  if (box) box.classList.toggle('hidden', !editorOpen);
  if (btn) btn.setAttribute('aria-expanded', editorOpen ? 'true' : 'false');
  if (editorOpen) {
    const urlInput = document.getElementById('videoDemoUrlInput');
    if (urlInput && activeVideoCtx) {
      urlInput.value = activeVideoCtx.videoUrl || '';
      updateUrlStatusPill(urlInput.value);
    }
    const cueInput = document.getElementById('videoDemoCueInput');
    if (cueInput && activeVideoCtx) {
      cueInput.value = activeVideoCtx.customCue || '';
      cueInput.disabled = !activeVideoCtx.libCode;
    }
  }
}

function renderVideoModalContent(resolved) {
  const titleEl = document.getElementById('videoDemoTitle');
  const subEl = document.getElementById('videoDemoSub');
  const editBtn = document.getElementById('videoDemoEditorToggleBtn');
  const rmBtn = document.getElementById('videoDemoRemoveBtn');

  if (titleEl) titleEl.textContent = resolved.name;
  if (subEl) {
    const parts = [];
    if (resolved.libCode) parts.push(resolved.libCode);
    if (resolved.libEntry?.group) parts.push(resolved.libEntry.group);
    subEl.textContent = parts.length > 0 ? parts.join(' • ') : 'Session Exercise Demo';
  }
  if (editBtn) {
    editBtn.innerHTML = `${icon('edit', 14)}<span>${resolved.videoUrl ? 'Edit Link / Cue' : 'Attach Link / Cue'}</span>`;
  }
  if (rmBtn) {
    rmBtn.classList.toggle('hidden', !resolved.videoUrl && !resolved.customCue);
  }

  renderPlayerStage(resolved);
  renderMetaBox(resolved);
}

export function openVideoDemoModal(opts = {}) {
  const resolved = resolveVideoContext(opts);
  activeVideoCtx = { ...opts, ...resolved };
  editorOpen = false;

  renderVideoModalContent(resolved);
  toggleVideoEditor(false);
  openModal('videoDemoModal');

  // Ensure built-in biomechanics load cleanly if library wasn't warmed yet
  if (resolved.libCode && !resolved.libEntry) {
    ensureExerciseLibraryLoaded().then(() => {
      if (!activeVideoCtx) return;
      const refreshed = resolveVideoContext(opts);
      activeVideoCtx = { ...opts, ...refreshed };
      renderVideoModalContent(refreshed);
    }).catch(() => {});
  }
}

export function closeVideoDemoModal() {
  // Immediately unmount iframe / <video> to halt playback & release memory
  const host = document.getElementById('videoDemoPlayerHost');
  if (host) host.innerHTML = '';
  activeVideoCtx = null;
  editorOpen = false;
  closeModal('videoDemoModal');
}

export async function saveExerciseVideoLink() {
  if (!activeVideoCtx) return;
  const rawUrl = String(document.getElementById('videoDemoUrlInput')?.value || '').trim();
  const rawCue = String(document.getElementById('videoDemoCueInput')?.value || '').trim();

  if (rawUrl) {
    const parsed = parseExerciseVideoUrl(rawUrl);
    if (!parsed.ok) {
      showToast(parsed.error || 'Please enter a valid video URL');
      return;
    }
  }

  const now = Date.now();
  const code = activeVideoCtx.libCode;

  if (code) {
    const existingIdx = ctx.customLibrary.findIndex((i) => String(i?.code || '').trim().toUpperCase() === code.toUpperCase());
    const baseItem = getLoadedBaseLibrary().find((i) => String(i?.code || '').trim().toUpperCase() === code.toUpperCase());
    const isBuiltIn = !!baseItem;

    let record;
    if (existingIdx >= 0) {
      record = {
        ...ctx.customLibrary[existingIdx],
        code,
        videoUrl: rawUrl,
        customCue: rawCue,
        isOverride: isBuiltIn || !!ctx.customLibrary[existingIdx].isOverride,
        deletedAtMs: null,
        updatedAtMs: now
      };
      ctx.customLibrary[existingIdx] = record;
    } else {
      record = {
        code,
        name: activeVideoCtx.name,
        isOverride: isBuiltIn,
        isCustom: !isBuiltIn,
        videoUrl: rawUrl,
        customCue: rawCue,
        deletedAtMs: null,
        updatedAtMs: now
      };
      ctx.customLibrary.unshift(record);
    }

    await idbStore.saveCustomExercises(ctx.customLibrary);
    if (ctx.syncEngine) {
      ctx.syncEngine.queueDelta('custom_exercise', code, ctx.activeClientId, record);
    }
  } else if (activeVideoCtx.week && activeVideoCtx.session && activeVideoCtx.sessionEx) {
    activeVideoCtx.sessionEx.videoUrl = rawUrl;
    activeVideoCtx.sessionEx.updatedAtMs = now;
    queueSessionDelta(activeVideoCtx.week, activeVideoCtx.session);
  } else {
    showToast('Could not attach link to this item');
    return;
  }

  // Keep session exercise mirror updated if opened from workout/studio
  if (activeVideoCtx.sessionEx && !code) {
    activeVideoCtx.sessionEx.videoUrl = rawUrl;
  }

  const refreshed = resolveVideoContext({
    libCode: activeVideoCtx.libCode,
    exId: activeVideoCtx.sessionEx?.id,
    sessionIdx: activeVideoCtx.sessionIdx,
    exIdx: activeVideoCtx.exIdx,
    name: activeVideoCtx.name
  });
  activeVideoCtx = { ...activeVideoCtx, ...refreshed };
  editorOpen = false;
  renderVideoModalContent(refreshed);
  toggleVideoEditor(false);
  triggerRenderAll();
  showToast(rawUrl ? 'Saved demo video link' : 'Updated exercise cue');
}

export async function removeExerciseVideoLink() {
  if (!activeVideoCtx) return;
  const now = Date.now();
  const code = activeVideoCtx.libCode;

  if (code) {
    const existingIdx = ctx.customLibrary.findIndex((i) => String(i?.code || '').trim().toUpperCase() === code.toUpperCase());
    if (existingIdx >= 0) {
      const existing = ctx.customLibrary[existingIdx];
      const isPureOverride = !!existing.isOverride && !existing.isCustom;
      const updated = isPureOverride
        ? { ...existing, videoUrl: '', customCue: '', deletedAtMs: now, updatedAtMs: now }
        : { ...existing, videoUrl: '', customCue: '', updatedAtMs: now };
      ctx.customLibrary[existingIdx] = updated;
      await idbStore.saveCustomExercises(ctx.customLibrary);
      if (ctx.syncEngine) {
        ctx.syncEngine.queueDelta('custom_exercise', code, ctx.activeClientId, updated);
      }
    }
  } else if (activeVideoCtx.week && activeVideoCtx.session && activeVideoCtx.sessionEx) {
    delete activeVideoCtx.sessionEx.videoUrl;
    activeVideoCtx.sessionEx.updatedAtMs = now;
    queueSessionDelta(activeVideoCtx.week, activeVideoCtx.session);
  }

  const refreshed = resolveVideoContext({
    libCode: activeVideoCtx.libCode,
    exId: activeVideoCtx.sessionEx?.id,
    sessionIdx: activeVideoCtx.sessionIdx,
    exIdx: activeVideoCtx.exIdx,
    name: activeVideoCtx.name
  });
  activeVideoCtx = { ...activeVideoCtx, ...refreshed };
  editorOpen = false;
  renderVideoModalContent(refreshed);
  toggleVideoEditor(false);
  triggerRenderAll();
  showToast('Removed demo video link');
}
