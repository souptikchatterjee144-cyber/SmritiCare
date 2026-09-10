const CACHE_NAME = 'smriticare-v1';

const STATIC_ASSETS = [
  '/FRONTED/game.html',
  '/FRONTED/family-dashboard.html',
  '/BACKEND/frontend-snippets/firebase-config.js',
  '/BACKEND/frontend-snippets/dashboard-firebase.js',
  '/FRONTED/images/family_celebration.jpg',
  '/FRONTED/images/family_gathering.jpg',
  '/FRONTED/images/family_tea.jpg',
  '/FRONTED/images/family_temple.jpg',
  '/FRONTED/images/garden_morning.jpg',
  'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js',
  'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js',
  'https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js',
  'https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,400;0,500;0,600;0,700;1,400&family=Merriweather:wght@300;400;700;900&display=swap'
];

// Install: pre-cache critical assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      console.log('[SmritiCare SW] Pre-caching offline assets...');
      for (const url of STATIC_ASSETS) {
        try {
          await cache.add(url);
        } catch (err) {
          console.warn('[SmritiCare SW] Failed to pre-cache:', url, err.message);
        }
      }
    }).then(() => self.skipWaiting())
  );
});

// Activate: clean up old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// Fetch: serve from cache when offline
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Bypass Realtime Database, Auth, and telemetry endpoints — handled by client offline queue
  if (
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('googleapis.com') && url.pathname.includes('identitytoolkit') ||
    url.hostname.includes('google-analytics.com')
  ) {
    return;
  }

  // Navigation (HTML pages): Network-first with cache fallback
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(async () => {
          console.log('[SmritiCare SW] Network unavailable, serving page from cache:', event.request.url);
          const cached = await caches.match(event.request);
          if (cached) return cached;
          // Fallback to game.html
          return caches.match('/FRONTED/game.html');
        })
    );
    return;
  }

  // Static Assets, Fonts, Scripts, Images: Cache-first with Network fallback & cache update
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        // Return cached and refresh in background if online
        fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, networkResponse));
            }
          })
          .catch(() => {});
        return cachedResponse;
      }

      // If not in cache, fetch from network and cache it
      return fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      });
    })
  );
});
