// Bump CACHE when you change any app file so installed copies update.
const CACHE = 'shelfmark-v1.7.0';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'stats.js', 'essays.js', 'firebase-config.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Cache the Firebase SDK files so the app loads offline after first visit.
  const isSdk = url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');
  if (url.origin !== location.origin && !isSdk) return;
  if (url.pathname.startsWith('/__/')) return; // Firebase Hosting auth helpers
  // Share-target launches arrive as ./?title=&text=&url=. Key navigations without the query so shared text never
  // lands in the cache, and so the offline fallback still finds the cached page.
  let key = e.request;
  if (e.request.mode === 'navigate') { url.search = ''; key = url.href; }
  // Network-first for app files (fresh when online), cache fallback offline.
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
      return res;
    }).catch(() => caches.match(key).then((r) => r || caches.match('index.html')))
  );
});
