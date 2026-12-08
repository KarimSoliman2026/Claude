// كاش للتطبيق عشان يشتغل بدون إنترنت
const CACHE = 'masroufi-v15';
const FILES = ['./', 'index.html', 'styles.css', 'parser.js', 'logic.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'statement.js'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// الشبكة أولاً (عشان التحديثات)، ولو مفيش نت نرجع للكاش
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
