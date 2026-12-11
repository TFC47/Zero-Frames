/* Zero-Frames Offline PWA & Web Share Target Service Worker (#1) */

const CACHE_NAME = "zero-frames-shell-v3";
const SHARE_CACHE = "zero-frames-share-v1";
const MODELS_CACHE = "zero-frames-models-v2";

const PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS).catch(() => undefined))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter(
            (k) => k !== CACHE_NAME && k !== SHARE_CACHE && k !== MODELS_CACHE
          )
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

async function handleShareTarget(request) {
  try {
    const formData = await request.formData();
    const files = formData.getAll("files");
    const cache = await caches.open(SHARE_CACHE);

    // Clear stale entries first
    const oldKeys = await cache.keys();
    await Promise.all(oldKeys.map((k) => cache.delete(k)));

    const manifest = [];
    let index = 0;
    for (const item of files) {
      if (item && typeof item === "object" && "arrayBuffer" in item) {
        const keyUrl = `/__zf_shared__/file_${index++}`;
        const buf = await item.arrayBuffer();
        const res = new Response(buf, {
          headers: {
            "Content-Type": item.type || "application/octet-stream",
            "X-ZF-Filename": encodeURIComponent(item.name || `shared-${index}`),
          },
        });
        await cache.put(keyUrl, res);
        manifest.push(keyUrl);
      }
    }

    await cache.put(
      "/__zf_shared__/manifest.json",
      new Response(JSON.stringify(manifest), {
        headers: { "Content-Type": "application/json" },
      })
    );
  } catch {
    // Redirect gracefully even if share body was empty
  }

  return Response.redirect("/?shared=1", 303);
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Intercept Android/mobile Share Target POSTs
  if (
    event.request.method === "POST" &&
    url.origin === self.location.origin &&
    url.searchParams.get("shared") === "1"
  ) {
    event.respondWith(handleShareTarget(event.request));
    return;
  }

  // Only cache same-origin GET assets/pages; skip /api/* and /sw.js itself
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/sw.js"
  ) {
    return;
  }

  // Persistent cache-first strategy for immutable heavy WASM/worker/font binaries
  if (
    url.pathname.startsWith("/vendor/") ||
    url.pathname.startsWith("/fonts/")
  ) {
    event.respondWith(
      caches.open(MODELS_CACHE).then((cache) =>
        cache.match(event.request).then((cached) => {
          if (cached) return cached;
          return fetch(event.request).then((networkRes) => {
            if (networkRes && networkRes.ok) {
              cache.put(event.request, networkRes.clone());
            }
            return networkRes;
          });
        })
      )
    );
    return;
  }

  // Network-first for HTML navigations with offline shell fallback
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok && networkRes.type === "basic") {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkRes;
        })
        .catch(() =>
          caches
            .match(event.request)
            .then((cached) => cached || caches.match("/"))
            .then((res) => res || Response.error())
        )
    );
    return;
  }

  // Stale-while-revalidate for static assets
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const fetchPromise = fetch(event.request)
        .then((networkRes) => {
          if (networkRes && networkRes.ok && networkRes.type === "basic") {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkRes;
        })
        .catch(() => cached || Response.error());

      return cached || fetchPromise;
    })
  );
});
