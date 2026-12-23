/* Keeps a copy of the game on the device so it also works without Wi-Fi.
   Always tries the internet first, so a newer version is picked up straight away.
   Pictures never change, so those come from the saved copy when there is one. */
const NAME = 'jigsaw-1';
const CORE = ['./', 'index.html', 'style.css', 'puzzle.js', 'pictures.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(NAME).then(c => Promise.all(CORE.map(f => c.add(f).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(all => Promise.all(all.filter(k => k !== NAME).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const q = e.request, u = new URL(q.url);
  if (q.method !== 'GET' || u.origin !== location.origin) return;
  const keep = r => { if (r.ok && r.status === 200) { const copy = r.clone(); caches.open(NAME).then(c => c.put(q, copy)); } return r; };
  if (u.pathname.indexOf('/pictures/') >= 0) e.respondWith(caches.match(q).then(hit => hit || fetch(q).then(keep)));
  else e.respondWith(fetch(q, { cache: 'no-cache' }).then(keep).catch(() => caches.match(q, { ignoreSearch: true }).then(hit => hit || (q.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
