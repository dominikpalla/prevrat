// Nejdřív síť, při výpadku uložená kopie. Nová verze se tak ukáže hned po načtení.
const CACHE = 'prevrat-v1';
const SHELL = ['./', './style.css', './app.js', './art.js', './engine.js', './bots.js', './hub.js', './net.js', './vendor/peerjs.min.js', './icon.svg', './manifest.webmanifest', './icons/192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('prevrat-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const fresh = await fetch(request, { signal: AbortSignal.timeout(5000) });
      if (fresh.ok) e.waitUntil(cache.put(request, fresh.clone()));
      return fresh;
    } catch (err) {
      const kept = await cache.match(request, { ignoreSearch: true }) ?? (request.mode === 'navigate' && await cache.match('./'));
      if (kept) return kept;
      throw err;
    }
  })());
});
