// Простой service worker: игра работает офлайн после первого открытия.
const CACHE = 'wtp-v1';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './styles/main.css',
  './src/app/main.js',
  './src/app/renderer.js',
  './src/app/audio.js',
  './src/app/thumbnails.js',
  './src/core/data.js',
  './src/core/util.js',
  './src/core/input.js',
  './src/core/world.js',
  './src/core/tank.js',
  './src/core/combat.js',
  './src/core/ai.js',
  './src/core/battle.js',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Стратегия: сеть → кэш (клон на телефоне часто без интернета).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
  );
});
