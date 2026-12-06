/* Offline shell for the GitHub Pages project site at /health-recipe-app/. */
const CACHE = 'health-recipe-shell-v3';
const BASE = '/health-recipe-app';
const INDEX = `${BASE}/index.html`;

const PRECACHE = [
  `${BASE}/`,
  INDEX,
  `${BASE}/css/app.css`,
  `${BASE}/js/app.js`,
  `${BASE}/manifest.webmanifest`,
  `${BASE}/data/recipes.json`,
  `${BASE}/data/prices_coupang.json`,
  `${BASE}/data/prices_computed.json`,
  `${BASE}/icons/icon-192.png`,
  `${BASE}/icons/icon-512.png`,
  `${BASE}/icons/icon-maskable-192.png`,
  `${BASE}/icons/icon-maskable-512.png`
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(`${BASE}/`) && url.pathname !== BASE) return;

  event.respondWith(handle(event, request, url));
});

async function notifyOffline() {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  await Promise.all(clients.map((client) => client.postMessage({ type: 'offline' })));
}

async function handle(event, request, url) {
  const cache = await caches.open(CACHE);
  const isData = url.pathname.endsWith('.json');

  if (isData) {
    try {
      const fresh = await fetch(request);
      if (fresh && fresh.ok && !fresh.redirected) {
        await cache.put(request, fresh.clone());
      }
      if (fresh) return fresh;
    } catch (err) {
      /* network unavailable; fall back to the cached JSON */
    }
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) {
      await notifyOffline();
      return cached;
    }
    return new Response(JSON.stringify({ error: 'offline' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  const cached = await cache.match(request, { ignoreSearch: true });
  const update = fetch(request)
    .then((response) => {
      if (response && response.ok && !response.redirected) {
        return cache.put(request, response.clone()).then(() => response);
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    event.waitUntil(update.then(() => undefined).catch(() => undefined));
    return cached;
  }

  const fresh = await update;
  if (fresh) return fresh;

  if (request.mode === 'navigate') {
    const shell = (await cache.match(INDEX)) || (await cache.match(`${BASE}/`));
    if (shell) return shell;
  }

  return new Response('오프라인 상태이고 이 파일을 아직 저장하지 않았습니다.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}
