/* Presence Service Worker
   App-Dateien werden zwischengespeichert, damit die App auch ohne Netz startet.
   index.html wird immer zuerst aus dem Netz geholt: Neue Versionen kommen beim nächsten Öffnen mit Netz.
   Bei Änderungen an Icons, Manifest oder dieser Datei VERSION erhöhen. */
const VERSION = "presence-v2";
const FONT_CACHE = "presence-fonts-v1";
const CORE = ["./", "index.html", "manifest.webmanifest", "apple-touch-icon.png", "icon-192.png", "icon-512.webp"];
const NET_TIMEOUT = 5000;

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(VERSION)
      .then(c => c.addAll(CORE.map(u => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== FONT_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(r => { clearTimeout(t); resolve(r); }, e => { clearTimeout(t); reject(e); });
  });
}

// Seite: erst Netz (frische Version), sonst Zwischenspeicher
async function pageFirstNetwork(request) {
  const cache = await caches.open(VERSION);
  try {
    const res = await withTimeout(fetch(request, { cache: "no-cache" }), NET_TIMEOUT);
    if (res && res.ok) {
      cache.put("index.html", res.clone());
      return res;
    }
    throw new Error("bad response");
  } catch (e) {
    return (await cache.match("index.html")) || (await cache.match("./")) || Response.error();
  }
}

// Icons, Manifest: Zwischenspeicher zuerst
async function assetFirstCache(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) cache.put(request, res.clone());
  return res;
}

// Schriften von Google: sofort aus dem Speicher, im Hintergrund auffrischen
async function fontStaleWhileRevalidate(request) {
  const cache = await caches.open(FONT_CACHE);
  const hit = await cache.match(request);
  const net = fetch(request).then(res => {
    if (res && (res.ok || res.type === "opaque")) cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  return hit || (await net) || Response.error();
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    const isPage = req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
    if (url.pathname.endsWith("/sw.js")) return;
    event.respondWith(isPage ? pageFirstNetwork(req) : assetFirstCache(req));
  } else if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(fontStaleWhileRevalidate(req));
  }
});
