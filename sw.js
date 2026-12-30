// Works offline after the first visit. The network wins when it is there, so updates arrive at once.
const CACHE = 'nazar-1';
const FILES = ['./', 'style.css', 'icon.svg', 'manifest.webmanifest', 'docs/still.webp', 'example/first-try.mp4', 'example/better.mp4', 'fonts/Saira.woff2', 'js/app.js', 'js/core.js', 'js/mp4.js'];
addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => skipWaiting())));
addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== CACHE && n.startsWith('nazar-')).map((n) => caches.delete(n)))).then(() => clients.claim())));
addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
