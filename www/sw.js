const CACHE_NAME = 'mercado-checklist-v2.9.1';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './css/styles.css',
  './manifest.webmanifest',
  './icons/icon.svg',
  './vendor/jspdf.umd.min.js',
  './js/app.js',
  './js/utils/formatters.js',
  './js/config/runtimeConfig.js',
  './js/models/ShoppingItem.js',
  './js/models/ShoppingList.js',
  './js/models/ListStrategy.js',
  './js/models/ListPermissions.js',
  './js/services/UnitPriceComparator.js',
  './js/services/BbqCalculator.js',
  './js/services/WakeLockService.js',
  './js/services/IntelligenceService.js',
  './js/services/DashboardAnalyticsService.js',
  './js/services/ListTextParserService.js',
  './js/repositories/StorageRepository.js',
  './js/repositories/SupabaseRepository.js',
  './js/adapters/ExportAdapter.js',
  './js/adapters/WhatsAppAdapter.js',
  './js/adapters/PdfAdapter.js',
  './js/ui/DrawerMenu.js',
  './js/ui/DashboardUI.js',
  './js/ui/ChecklistUI.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
      .catch((error) => {
        console.error('Erro ao pré-cachear ativos no Service Worker:', error);
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request)
        .then((networkResponse) => {
          if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
            return networkResponse;
          }

          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseClone);
          });

          return networkResponse;
        })
        .catch(() => {
          if (request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return new Response('Offline', { status: 503, statusText: 'Offline' });
        });
    })
  );
});
