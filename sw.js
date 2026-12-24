const CACHE_NAME = 'mitrack-pwa-v8.4';
const PRECACHE_URLS = [
  './',
  './index.html',
  './src/services/api.js',
  './src/nutrition/nutritionEngine.js',
  './src/nutrition/PlatingGuideModal.js',
  './src/nutrition/CoachNutritionModal.js',
  './src/nutrition/MealCheckinCard.js',
  './src/nutrition/ClientNutritionView.js',
  './manifest.json',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function fetchWithTimeout(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    fetch(request).then(
      (res) => { clearTimeout(timer); resolve(res); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }

  // Never cache Google Apps Script API traffic
  if (
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('googleusercontent.com')
  ) {
    return;
  }

  // Cache-first for Google Fonts so typography loads smoothly offline too
  if (
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((networkResp) => {
            if (networkResp && networkResp.ok) {
              cache.put(req, networkResp.clone());
            }
            return networkResp;
          }).catch(() => cached || new Response('', { status: 204 }));
        })
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Network-first (1500ms timeout) for HTML navigation so GitHub Pages updates apply immediately when online
  const isHtmlNav =
    req.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html');

  if (isHtmlNav) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetchWithTimeout(req, 1500)
          .then((networkResp) => {
            if (networkResp && networkResp.ok) {
              cache.put('./index.html', networkResp.clone());
            }
            return networkResp;
          })
          .catch(() =>
            cache.match(req).then((cached) => cached || cache.match('./index.html'))
          )
      )
    );
    return;
  }

  // Stale-while-revalidate for static assets (.png, manifest.json)
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req).then((cached) => {
        const networkFetch = fetch(req)
          .then((networkResp) => {
            if (networkResp && networkResp.ok) {
              cache.put(req, networkResp.clone());
            }
            return networkResp;
          })
          .catch(() => null);

        return cached || networkFetch.then((resp) => resp || new Response('Offline', { status: 503 }));
      })
    )
  );
});
