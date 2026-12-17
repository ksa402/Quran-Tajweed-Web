const CACHE_NAME = "quran-tajweed-offline-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("quran-tajweed-offline-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // The voice models and their list: the app keeps the files itself, and the list must be fresh.
  if (url.pathname.includes("/model/")) return;

  // Navigation requests (HTML): Network first, fallback to cached index.html when offline
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const netRes = await fetch(req);
          if (netRes && netRes.ok) {
            const cache = await caches.open(CACHE_NAME);
            cache.put(req, netRes.clone());
            const basePath = new URL("./", self.registration.scope).href;
            cache.put(basePath, netRes.clone());
          }
          return netRes;
        } catch {
          const cache = await caches.open(CACHE_NAME);
          const scopeUrl = new URL("./", self.registration.scope).href;
          const indexUrl = new URL("./index.html", self.registration.scope).href;
          return (
            (await cache.match(req)) ||
            (await cache.match(scopeUrl)) ||
            (await cache.match(indexUrl)) ||
            new Response("Offline", { status: 503, statusText: "Offline" })
          );
        }
      })()
    );
    return;
  }

  // Static assets (fonts, TSV/BIN data, JS/CSS bundles, ORT WASM/MJS, icons): Cache first, then network
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req, { ignoreSearch: false });
      if (cached) return cached;

      try {
        const netRes = await fetch(req);
        if (netRes && netRes.ok) {
          cache.put(req, netRes.clone());
        }
        return netRes;
      } catch {
        return (
          (await cache.match(req, { ignoreSearch: true })) ||
          new Response("", { status: 503, statusText: "Offline" })
        );
      }
    })()
  );
});
