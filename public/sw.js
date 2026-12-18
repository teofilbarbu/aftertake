/* Cache only the public offline page and its icon. Private API data and uploads
   never enter Cache Storage, including authenticated responses. */
const CACHE = 'aftertake-offline-v2-en';
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(['/offline.html', '/favicon.svg'])));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith('aftertake-offline-') && key !== CACHE).map((key) => caches.delete(key)),
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(async () =>
      (await caches.match('/offline.html')) || new Response('You’re offline.', { status: 503 }),
    ));
  } else if (url.pathname === '/favicon.svg') {
    event.respondWith(fetch(event.request).catch(() => caches.match('/favicon.svg')));
  }
});
