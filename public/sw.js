// Tycoon Table service worker. The build writes every file of the game into PRECACHE (vite.config.ts),
// so after the first visit the whole game — engine, 3D board, sounds, icons — plays with no connection.
// Pages are network-first (a new deploy shows up on the next load); hashed assets are cache-first.
const VERSION = '__VERSION__';
const CACHE = `tycoon-${VERSION}`;
const PRECACHE = /*__PRECACHE__*/[];
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.length ? PRECACHE : ['/'])));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('tycoon') && k !== CACHE && k !== 'tycoon-fonts').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const fonts = url.host.endsWith('fonts.googleapis.com') || url.host.endsWith('fonts.gstatic.com');
  if (url.origin !== location.origin && !fonts) return; // Firebase, the account SDK etc. go straight to the network
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put('/', c)); } return r; })
      .catch(() => caches.match('/', { ignoreSearch: true }).then((r) => r || caches.match('/index.html'))));
    return;
  }
  const bucket = fonts ? 'tycoon-fonts' : CACHE;
  e.respondWith(caches.match(req, { ignoreSearch: url.origin === location.origin && !url.pathname.startsWith('/assets/') }).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok || r.type === 'opaque') { const c = r.clone(); caches.open(bucket).then((x) => x.put(req, c)); }
    return r;
  })));
});
