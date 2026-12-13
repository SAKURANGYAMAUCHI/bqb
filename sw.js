/* 单文件版 Service Worker：外壳离线可用，OCR 引擎从 CDN 拉一次后缓存 */
const VERSION = 'bqb-single-v1';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    await Promise.allSettled(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' }))));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    (await caches.keys()).filter((k) => k !== VERSION && k.startsWith('bqb-')).forEach((k) => caches.delete(k));
    self.clients.claim();
  })());
});

async function handleShare(req) {
  const NAME = VERSION + '-share';
  try {
    const form = await req.formData();
    const files = (form.getAll('images') || []).filter((f) => f && typeof f !== 'string' && (f.type || '').startsWith('image/'));
    const cache = await caches.open(NAME);
    for (const k of await cache.keys()) await cache.delete(k);
    const meta = [];
    let i = 0;
    for (const f of files) {
      if (f.size > 25 * 1024 * 1024) continue;
      await cache.put('/__share/' + i, new Response(f, { headers: { 'Content-Type': f.type || 'image/jpeg' } }));
      meta.push({ i, name: f.name || ('image' + i), type: f.type || 'image/jpeg', size: f.size });
      if (++i >= 50) break;
    }
    await cache.put('/__share/meta', new Response(JSON.stringify({ at: Date.now(), files: meta }), { headers: { 'Content-Type': 'application/json' } }));
  } catch (e) { console.warn('[share]', e); }
  return Response.redirect('./?shared=1', 303);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const u = new URL(req.url);
  if (req.method === 'POST' && u.pathname.endsWith('/share-target')) return e.respondWith(handleShare(req));
  if (req.method !== 'GET') return;

  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreSearch: u.origin === location.origin });
    if (hit) {
      fetch(req).then((r) => { if (r && r.ok) cache.put(req, r.clone()); }).catch(() => {});
      return hit;
    }
    try {
      const res = await fetch(req);
      const cacheable = res && res.ok &&
        (u.origin !== location.origin       /* CDN 的引擎/wasm/语言包 */
          ? /jsdelivr|projectnaptha/.test(u.hostname)
          : true);
      if (cacheable) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const off = await cache.match(req);
      if (off) return off;
      return new Response('离线且未缓存', { status: 503 });
    }
  })());
});
