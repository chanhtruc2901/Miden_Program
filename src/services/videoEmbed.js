/**
 * Pure video URL parser & privacy-safe embed resolver for MiTrack v9.4.
 * Supports YouTube (watch, youtu.be, Shorts, embed, timestamps), Vimeo, Google Drive,
 * direct MP4/WebM/MOV/M4V playback, and external quick-open for Instagram/TikTok/other URLs.
 */

function parseStartSeconds(rawVal) {
  const s = String(rawVal || '').trim().toLowerCase();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Math.max(0, parseInt(s, 10));
  let total = 0;
  const h = s.match(/(\d+)h/);
  const m = s.match(/(\d+)m/);
  const sec = s.match(/(\d+)s/);
  if (h) total += parseInt(h[1], 10) * 3600;
  if (m) total += parseInt(m[1], 10) * 60;
  if (sec) total += parseInt(sec[1], 10);
  return total;
}

export function parseExerciseVideoUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) {
    return { ok: false, empty: true, error: 'No URL provided' };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, error: 'Enter a valid https:// video link' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// or https:// links are allowed' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  const path = parsed.pathname || '';
  const originalUrl = parsed.toString();

  // YouTube (watch, youtu.be, shorts, embed, youtube-nocookie)
  const isYoutube = host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com';
  if (isYoutube) {
    let videoId = '';
    let isVertical = false;
    if (host === 'youtu.be') {
      const m = path.match(/^\/([A-Za-z0-9_-]{11})(?:[/?]|$)/);
      if (m) videoId = m[1];
    } else if (/^\/shorts\//.test(path)) {
      const m = path.match(/^\/shorts\/([A-Za-z0-9_-]{11})(?:[/?]|$)/);
      if (m) { videoId = m[1]; isVertical = true; }
    } else if (/^\/embed\//.test(path)) {
      const m = path.match(/^\/embed\/([A-Za-z0-9_-]{11})(?:[/?]|$)/);
      if (m) videoId = m[1];
    } else if (/^\/watch/.test(path)) {
      const v = parsed.searchParams.get('v') || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(v)) videoId = v;
    }

    if (videoId) {
      const startSec = parseStartSeconds(parsed.searchParams.get('t') || parsed.searchParams.get('start'));
      const embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&playsinline=1${startSec > 0 ? `&start=${startSec}` : ''}`;
      return {
        ok: true,
        provider: 'youtube',
        label: isVertical ? 'YouTube Shorts · Inline' : 'YouTube · Inline',
        embedUrl,
        originalUrl,
        canEmbed: true,
        isDirectVideo: false,
        isVertical,
        startSec
      };
    }
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = path.match(/(?:\/video)?\/(\d{6,12})(?:\/|$)/);
    if (m) {
      return {
        ok: true,
        provider: 'vimeo',
        label: 'Vimeo · Inline',
        embedUrl: `https://player.vimeo.com/video/${m[1]}?dnt=1`,
        originalUrl,
        canEmbed: true,
        isDirectVideo: false,
        isVertical: false,
        startSec: 0
      };
    }
  }

  // Google Drive file preview
  if (host === 'drive.google.com') {
    const fileMatch = path.match(/\/file\/d\/([A-Za-z0-9_-]{10,})/);
    const qId = parsed.searchParams.get('id') || '';
    const driveId = fileMatch ? fileMatch[1] : (/^[A-Za-z0-9_-]{10,}$/.test(qId) ? qId : '');
    if (driveId) {
      return {
        ok: true,
        provider: 'drive',
        label: 'Google Drive · Inline',
        embedUrl: `https://drive.google.com/file/d/${driveId}/preview`,
        originalUrl,
        canEmbed: true,
        isDirectVideo: false,
        isVertical: false,
        startSec: 0
      };
    }
  }

  // Direct HTML5 video file
  if (/\.(mp4|webm|mov|m4v)$/i.test(path)) {
    return {
      ok: true,
      provider: 'direct',
      label: 'Direct Video · Inline',
      embedUrl: originalUrl,
      originalUrl,
      canEmbed: true,
      isDirectVideo: true,
      isVertical: false,
      startSec: 0
    };
  }

  // External-only social links
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
    return {
      ok: true,
      provider: 'instagram',
      label: 'Instagram · External',
      providerName: 'Instagram',
      embedUrl: '',
      originalUrl,
      canEmbed: false,
      isDirectVideo: false,
      isVertical: true,
      startSec: 0
    };
  }

  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    return {
      ok: true,
      provider: 'tiktok',
      label: 'TikTok · External',
      providerName: 'TikTok',
      embedUrl: '',
      originalUrl,
      canEmbed: false,
      isDirectVideo: false,
      isVertical: true,
      startSec: 0
    };
  }

  return {
    ok: true,
    provider: 'link',
    label: 'Web Link · External',
    providerName: host,
    embedUrl: '',
    originalUrl,
    canEmbed: false,
    isDirectVideo: false,
    isVertical: false,
    startSec: 0
  };
}

export function buildYoutubeDemoSearchUrl(exerciseName) {
  const q = `${String(exerciseName || '').trim()} exercise proper form tutorial`;
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
}

export function hasUsableVideoUrl(item) {
  const url = String(item?.videoUrl || '').trim();
  if (!url) return false;
  return parseExerciseVideoUrl(url).ok;
}
