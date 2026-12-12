// The web edition's service worker (etude.study/app/). It keeps the app itself on the device, so
// the second visit starts from the cache and the app opens with no connection at all. Your
// collection isn't here: it lives in the browser's private storage (OPFS), next to this cache.
//
//  - Built files (/app/assets/…) have their hash in the name: from the cache, else the network.
//  - The page (/app/, /app/study?deck=…): the network first, so a new version arrives on the next
//    visit; offline, or when the static host answers 404 for one of the app's screens, the cached
//    copy of the app instead.
//  - Everything else (the Market on GitHub, AI providers, Sync) goes straight to the network.
//
// BASE, BUILD and PRECACHE are filled in by the build (vite.config.ts).
const BASE = "__BASE__";
const CACHE = "etude-web-__BUILD__";
const SHELL = `${BASE}/`;
const PRECACHE = /*__PRECACHE__*/ [];

self.addEventListener("install", (event) => {
  const urls = [...new Set([SHELL, `${BASE}/csp-boot.js`, `${BASE}/theme-boot.js`, `${BASE}/etude-logo-fold.js`, ...PRECACHE])];
  // Do not force skipWaiting() on update so open tabs on the previous build keep their controller and cached chunks.
  // On first install (no active controller), the worker activates automatically without skipWaiting().
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(urls)));
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const old = (await caches.keys()).filter((k) => k.startsWith("etude-web-") && k !== CACHE);
      // Avoid deleting the previous build's cache while window clients are still open and may load lazy chunks from it.
      const toDelete = clients.length === 0 ? old : old.slice(0, Math.max(0, old.length - 1));
      await Promise.all(toDelete.map((k) => caches.delete(k)));
      if (old.length === 0 || clients.length === 0) await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === "navigate" && (url.pathname === BASE || url.pathname.startsWith(`${BASE}/`))) {
    event.respondWith(page(req));
    return;
  }
  if (url.pathname.startsWith(`${BASE}/assets/`)) {
    event.respondWith(built(req));
    return;
  }
  if (url.pathname.startsWith(`${BASE}/`)) event.respondWith(fresh(req));
});

// A cache miss or storage failure must still allow an online visit.
async function remember(cache, key, res) {
  if (cache && res.ok) await cache.put(key, res.clone()).catch(() => {});
}

async function page(req) {
  const cache = await caches.open(CACHE).catch(() => null);
  try {
    const res = await fetch(req);
    if (res.ok) {
      if (new URL(req.url).pathname === SHELL) await remember(cache, SHELL, res);
      return res;
    }
    // One of the app's own screens (/app/study?deck=…): the host has no such file, the app does.
    return (await cache?.match(SHELL).catch(() => null)) ?? res;
  } catch {
    return (await cache?.match(SHELL).catch(() => null)) ?? Response.error();
  }
}

async function built(req) {
  const cache = await caches.open(CACHE).catch(() => null);
  const hit = (await cache?.match(req).catch(() => null)) ?? (await caches.match(req).catch(() => null));
  if (hit) return hit;
  const res = await fetch(req);
  await remember(cache, req, res);
  return res;
}

async function fresh(req) {
  const cache = await caches.open(CACHE).catch(() => null);
  try {
    const res = await fetch(req);
    await remember(cache, req, res);
    return res;
  } catch {
    return (await cache?.match(req).catch(() => null)) ?? Response.error();
  }
}
