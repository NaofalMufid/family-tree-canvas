const CACHE_NAME = 'family-tree-v18';
const CORE_ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './manifest.json',
  './icon.svg',
  './assets/css/app.css',
  './assets/css/tailwind.css',
  './assets/vendor/lucide-1.88.0.min.js',
  './assets/js/i18n.js',
  './assets/js/google-config.js',
  './assets/js/app-core.js',
  './assets/js/family-rules.js',
  './assets/js/data-transfer.js',
  './assets/js/google-drive.js',
  './assets/js/ui-interactions.js',
  './assets/js/pwa.js',
  './assets/js/privacy.js'
];

// Dependensi ini diperlukan agar tampilan dan ekspor tetap berfungsi setelah
// halaman pertama kali berhasil dimuat saat online. Kegagalan satu CDN tidak
// boleh menggagalkan pemasangan service worker.
const EXTERNAL_ASSETS = [
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700&display=swap'
];

const CACHEABLE_EXTERNAL_ORIGINS = new Set([
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com'
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(CORE_ASSETS);
        await Promise.all(EXTERNAL_ASSETS.map(async (asset) => {
          try {
            const response = await fetch(asset, { mode: 'cors', credentials: 'omit' });
            if (response.ok) await cache.put(asset, response);
          } catch (error) {
            // CDN bersifat tambahan; aplikasi lokal tetap dapat dipasang.
            console.warn('Tidak dapat menyimpan aset eksternal:', asset, error);
          }
        }));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!url.protocol.startsWith('http')) return;

  const isLocal = url.origin === self.location.origin;
  const isCacheableExternal = CACHEABLE_EXTERNAL_ORIGINS.has(url.origin);

  if (request.mode === 'navigate') {
    // Navigasi harus selalu mempunyai halaman lokal saat perangkat offline.
    event.respondWith(
      fetch(request).catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
    );
  } else if (isLocal) {
    // Network-First with Cache Fallback untuk aset lokal aplikasi
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || new Response('Aset tidak tersedia saat offline.', {
          status: 503,
          statusText: 'Service Unavailable'
        })))
    );
  } else if (isCacheableExternal) {
    // Stale-While-Revalidate untuk font eksternal: sajikan cache, lalu perbarui
    // di latar belakang. Hanya respons CORS yang berhasil (bukan opaque) disimpan.
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request.url, { mode: 'cors', credentials: 'omit' })
          .then((response) => {
            if (response && response.ok) {
              const clone = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
            }
            return response;
          });

        if (cached) {
          event.waitUntil(networkFetch.catch(() => undefined));
          return cached;
        }
        return networkFetch.catch(() => new Response('Aset tidak tersedia saat offline.', {
          status: 503,
          statusText: 'Service Unavailable'
        }));
      })
    );
  } else {
    // API dan data privat (termasuk Google Drive) selalu langsung ke jaringan.
    // Jangan pernah menyimpan respons berotorisasi ke Cache Storage.
    event.respondWith(fetch(request));
  }
});
