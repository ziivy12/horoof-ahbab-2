const CACHE = 'horoof-wix-shell-v2';
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/icon.svg', '/manifest.webmanifest'])));
  self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    self.clients.claim(),
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('horoof-wix-') && key !== CACHE).map(key => caches.delete(key))))
  ]));
});
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const shell = request.mode === 'navigate' && url.pathname === '/';
  const asset = url.pathname.startsWith('/_astro/') || /^\/(?:icon(?:-\d+)?\.(?:svg|png)|manifest\.webmanifest|arabic\.ttf|lalezar\.ttf|cairo-arabic\.woff2|licenses\/[^/]+\.txt)$/.test(url.pathname);
  if (!shell && !asset) return;
  event.respondWith(fetch(request).then(response => {
    if (response.ok && response.type !== 'opaqueredirect') caches.open(CACHE).then(cache => cache.put(request, response.clone()));
    return response;
  }).catch(async () => (await caches.match(request)) || Response.error()));
});
