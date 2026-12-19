// Schneller Start: gespeicherte Version sofort zeigen, im Hintergrund aktualisieren
// ("stale-while-revalidate"). Wird eine neue Version gefunden, meldet der Service Worker das
// der Seite, die dann einen Hinweis „Neue Version verfügbar“ zeigt.
const CACHE_NAME = "padel-manager-v2";
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./firebase-config.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];
const CDN_HOSTS = ["cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function changed(oldRes, newRes){
  const a = oldRes.headers.get("etag"), b = newRes.headers.get("etag");
  if(a && b) return a !== b;
  const la = oldRes.headers.get("last-modified"), lb = newRes.headers.get("last-modified");
  if(la && lb) return la !== lb;
  const ca = oldRes.headers.get("content-length"), cb = newRes.headers.get("content-length");
  return !!(ca && cb && ca !== cb);
}

async function notifyUpdate(){
  const clients = await self.clients.matchAll({ type: "window" });
  clients.forEach((c) => c.postMessage({ type: "update" }));
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Bibliotheken und Schriften: einmal laden, danach aus dem Speicher.
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
          return res;
        } catch (e) {
          return cached || Response.error();
        }
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Eigene Dateien: sofort aus dem Speicher, im Hintergrund erneuern.
  const isPage = req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("index.html");
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: isPage });
      const refresh = fetch(req).then(async (res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          if (cached && isPage && changed(cached, res)) { await cache.put(req, clone); notifyUpdate(); }
          else await cache.put(req, clone);
        }
        return res;
      }).catch(() => null);
      event.waitUntil(refresh);
      if (cached) return cached;
      const res = await refresh;
      return res || (await cache.match("./index.html")) || Response.error();
    })
  );
});
