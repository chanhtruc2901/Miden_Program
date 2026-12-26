/**
 * Zero-smear Light / Dark theme controller for MiTrack v9.
 * Uses localStorage key `mitrack_theme_v1` synced with the no-flash <head> bootstrap.
 */
import { icon } from './icons.js';

const THEME_STORAGE_KEY = 'mitrack_theme_v1';

export function getTheme() {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'dark' || attr === 'light') return attr;
  }
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {}
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function syncThemeToggleUI() {
  const isDark = getTheme() === 'dark';
  const btn = document.getElementById('themeToggleBtn');
  if (btn) {
    btn.innerHTML = icon(isDark ? 'sun' : 'moon', 18);
    btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    btn.setAttribute('aria-label', isDark ? 'Switch to light theme' : 'Switch to dark theme');
    btn.setAttribute('title', isDark ? 'Light theme' : 'Dark theme');
  }
  const lightSeg = document.getElementById('themeSegLight');
  const darkSeg = document.getElementById('themeSegDark');
  if (lightSeg) {
    lightSeg.classList.toggle('active', !isDark);
    lightSeg.setAttribute('aria-pressed', !isDark ? 'true' : 'false');
  }
  if (darkSeg) {
    darkSeg.classList.toggle('active', isDark);
    darkSeg.setAttribute('aria-pressed', isDark ? 'true' : 'false');
  }
}

export function applyTheme(theme, { suppressTransitions = true, persist = true } = {}) {
  const next = theme === 'dark' ? 'dark' : 'light';
  const root = document.documentElement;

  if (suppressTransitions) {
    root.classList.add('theme-switching');
  }

  root.dataset.theme = next;
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', next === 'dark' ? '#18130F' : '#E6DCCC');

  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {}
  }

  if (suppressTransitions) {
    // Force style flush before restoring transitions on the next paint frame
    void root.offsetHeight;
    requestAnimationFrame(() => {
      root.classList.remove('theme-switching');
    });
  }

  syncThemeToggleUI();
  return next;
}

export function toggleTheme(forceTheme) {
  const next = forceTheme === 'dark' || forceTheme === 'light'
    ? forceTheme
    : (getTheme() === 'dark' ? 'light' : 'dark');
  return applyTheme(next, { suppressTransitions: true, persist: true });
}

export function initTheme() {
  applyTheme(getTheme(), { suppressTransitions: false, persist: false });
}
