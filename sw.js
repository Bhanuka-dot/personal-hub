/* Offline cache for Personal Hub. Bump VERSION on every release and list every file in FILES. */
const VERSION = 'hub-v5';
const FILES = [
  './',
  './index.html',
  './app.css',
  './manifest.webmanifest',
  './theme/matte.css',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './vendor/dexie.min.js',
  './vendor/fonts/poppins-latin-400-normal.woff2',
  './vendor/fonts/poppins-latin-500-normal.woff2',
  './vendor/fonts/poppins-latin-600-normal.woff2',
  './vendor/fonts/poppins-latin-700-normal.woff2',
  './js/main.js',
  './js/util.js',
  './js/db.js',
  './js/bus.js',
  './js/ui.js',
  './js/tasks.js',
  './js/capture.js',
  './js/search.js',
  './js/backup.js',
  './js/ics.js',
  './js/callhome.js',
  './js/crypto.js',
  './js/vault.js',
  './js/image.js',
  './views/home.js',
  './views/tasks.js',
  './views/taskui.js',
  './views/search.js',
  './views/more.js',
  './views/vault.js',
  './views/lists.js',
  './views/travel.js',
  './views/family.js',
  './views/notes.js',
  './views/wallet.js',
  './js/wallet.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Cache first, so it opens instantly with no signal. Refresh the copy in the background when online. */
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then(cache =>
      cache.match(req, { ignoreSearch: true }).then(hit => {
        const net = fetch(req).then(res => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        }).catch(() => hit);
        return hit || net;
      })
    )
  );
});
