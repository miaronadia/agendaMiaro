/* Service Worker PWA hors ligne — Agenda MIARO */
const CACHE_PREFIX = 'agenda-miaro-pwa-';
const CACHE_NAME = 'agenda-miaro-pwa-v6';
const BASE_PATH = '/agendaMiaro/';
const CORE_ASSETS = [
  BASE_PATH,
  `${BASE_PATH}index.html`,
  `${BASE_PATH}manifest.webmanifest`,
  `${BASE_PATH}icons/icon-192.png`,
  `${BASE_PATH}icons/icon-512.png`,
  `${BASE_PATH}fonts/DejaVuSans.ttf`,
  `${BASE_PATH}fonts/DejaVuSans-Bold.ttf`,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  // Supprime uniquement les anciens caches HTTP du SW : ne touche jamais à IndexedDB ni à localStorage
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Ne jamais intercepter blob:, data:, ou les URL externes (indispensable pour la lecture audio/vidéo locale)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;

  // Toujours vérifier la dernière version du service worker et de version.json
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/version.json')) return;

  // Navigation (index.html) : réseau d'abord pour recevoir les mises à jour immédiatement,
  // repli sur le cache hors ligne si pas de connexion.
  const isNavigation =
    req.mode === 'navigate' || url.pathname === BASE_PATH || url.pathname === `${BASE_PATH}index.html`;

  if (isNavigation) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(`${BASE_PATH}index.html`, clone));
          }
          return resp;
        })
        .catch(() => caches.match(`${BASE_PATH}index.html`)),
    );
    return;
  }

  // Ressources statiques (assets hashés, polices, icônes) : cache d'abord + mise en cache
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return resp;
        })
        .catch(() => caches.match(`${BASE_PATH}index.html`));
    }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) return clients[0].focus();
      return self.clients.openWindow(BASE_PATH);
    }),
  );
});
