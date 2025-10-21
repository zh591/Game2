// 简易 PWA Service Worker：预缓存 + network-first for HTML
const CACHE_NAME = 'touch-demo-v1';
const PRECACHE = [
  '/', './', 'index.html', 'styles.css', 'main.js',
  'manifest.json', 'assets/icon-192.png', 'assets/icon-512.png'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE))
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// 对 HTML 走网络优先，其他静态资源走缓存优先
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.mode === 'navigate' || (req.destination === 'document')) {
    // HTML: network first
    event.respondWith((async () => {
      try {
        const net = await fetch(req);
        const cache = await caches.open(CACHE_NAME);
        cache.put(req, net.clone());
        return net;
      } catch (err) {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match(req)) || (await cache.match('index.html'));
      }
    })());
  } else {
    // assets: cache first
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);
      if (cached) return cached;
      const net = await fetch(req);
      cache.put(req, net.clone());
      return net;
    })());
  }
});
