// The web edition's service worker (etude.study/app/). It keeps the app itself on the device, so
// the second visit starts from the cache and the app opens with no connection at all. Your
// collection isn't here: it lives in the browser's private storage (OPFS), next to this cache.
//
//  - Built files (/app/assets/…) have their hash in the name: from the cache, else the network.
//  - The page (/app/, /app/study?deck=…): the installed HTML and its matching assets stay
//    together. A new version takes over only after its own install completes.
//  - Everything else (the Market on GitHub, AI providers, Sync) goes straight to the network.
//
// BASE, BUILD, ENTRY, PRECACHE and CATALOGS are filled in by the build (vite.config.ts).
const BASE = "__BASE__";
const CACHE = "etude-web-__BUILD__";
const SHELL = `${BASE}/`;
const ENTRY = "__ENTRY__";
const BOOT = [`${BASE}/csp-boot.js`, `${BASE}/theme-boot.js`, `${BASE}/etude-logo-fold.js`];
const UNHASHED = [...BOOT, `${BASE}/kit/kit.js`];
const PRECACHE = /*__PRECACHE__*/ [];
const CATALOGS = /*__CATALOGS__*/ {};

self.addEventListener("install", (event) => {
  const language = new URL(location.href).searchParams.get("lang");
  const urls = new Set([
    `${BASE}/app.webmanifest`, `${BASE}/favicon.svg`, `${BASE}/apple-touch-icon.png`, `${BASE}/icon-512.png`,
    ...BOOT, ...PRECACHE,
  ]);
  if (language && Object.hasOwn(CATALOGS, language)) {
    for (const url of CATALOGS[language]) urls.add(url);
  }
  // Do not force skipWaiting() on update so open tabs on the previous build keep their controller and cached chunks.
  // On first install (no active controller), the worker activates automatically without skipWaiting().
  event.waitUntil(install(urls));
});

async function install(urls) {
  const shell = await fetch(SHELL, { cache: "reload" });
  // The host may still be deploying, or serving its HTML fallback for a missing script.
  if (!shell.ok || !(await shell.clone().text()).includes(`src="${ENTRY}"`)) throw new Error("Incomplete Etude page");
  // A language change can reuse an active cache. Only discard a failed new build.
  const existing = (await caches.keys()).includes(CACHE);
  try {
    const cache = await caches.open(CACHE);
    await cacheAssets(cache, urls, existing);
    if (!existing || !(await cache.match(SHELL))) await cache.put(SHELL, shell);
  } catch (error) {
    if (!existing) await caches.delete(CACHE);
    throw error;
  }
}

async function cacheAssets(cache, urls, existing) {
  if (existing) {
    await Promise.all([...urls].map(async (url) => {
      if (await cache.match(url, { ignoreVary: true })) urls.delete(url);
    }));
  }
  await cache.addAll([...urls].map((url) => UNHASHED.includes(url)
    ? new Request(new URL(url, location.href), { cache: "reload" })
    : url));
  // An SPA fallback can return 200 for any missing chunk, even a lazy screen.
  await Promise.all([...urls].map(async (url) => {
    const response = await cache.match(url, { ignoreVary: true });
    const type = response?.headers.get("content-type")?.toLowerCase() ?? "";
    if (!response || type.includes("text/html") || (/\.(?:m?js)$/.test(url) && !type.includes("javascript"))) {
      await cache.delete(url);
      throw new Error("Missing Etude asset " + url);
    }
  }));
}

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
  // A prefetch of the root must not overwrite the installed shell via fresh().
  const root = url.pathname === SHELL || url.pathname === SHELL + "index.html";
  const route = url.pathname === BASE || (url.pathname.startsWith(SHELL) && !/\.[a-z\d]+$/i.test(url.pathname));
  if (root || (req.mode === "navigate" && route)) {
    event.respondWith(page(req));
    return;
  }
  if (
    BOOT.includes(url.pathname)
    || url.pathname.startsWith(`${BASE}/assets/`)
    || url.pathname.startsWith(`${BASE}/excalidraw/fonts/`)
    || url.pathname.startsWith(`${BASE}/kit/`)
    || url.pathname.startsWith(`${BASE}/etude-widgets/`)
  ) {
    const allowPrevious = !UNHASHED.includes(url.pathname) && !url.pathname.startsWith(`${BASE}/etude-widgets/`);
    event.respondWith(built(req, allowPrevious));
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
  return (await cache?.match(SHELL).catch(() => null)) ?? fetch(req);
}

async function built(req, allowPrevious) {
  const cache = await caches.open(CACHE).catch(() => null);
  // Module and font requests may include Origin when the install request did not.
  // Boot scripts have no hash and must come from this build.
  const options = { ignoreVary: true };
  const hit = (await cache?.match(req, options).catch(() => null))
    ?? (allowPrevious && await caches.match(req, options).catch(() => null));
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
