// Ascendant offline cache. Bump VERSION on every release so phones pick up the update.
const VERSION = "ascendant-3.6.0";
const CORE = [
  "./", "./index.html", "./manifest.webmanifest", "./css/app.css",
  "./js/config.js", "./js/core.js", "./js/ui.js", "./js/scoring.js", "./js/cloud.js", "./js/fx.js", "./js/hero2d.js", "./js/views.js", "./js/character.js", "./js/account.js", "./js/party.js", "./js/boot.js", "./vendor/qrcode.min.js",
  "./fonts/sora-variable.woff2", "./fonts/inter-variable.woff2", "./fonts/barlow-condensed-600.woff2", "./fonts/barlow-condensed-700.woff2",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/maskable-512.png", "./icons/favicon-64.png",
  ...["male", "female"].flatMap(g => ["signature", "urban", "royal", "signature_s2", "signature_s3", "signature_s4"].map(o => `./assets/hero/${g}_${o}.webp`))
];
// optional fonts are cached on first use instead of at install, so installing stays fast
self.addEventListener("install", e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))));
  self.clients.claim();
});
// app code (pages, scripts, styles) comes from the network first so a new version shows on the first open;
// the cache is the fallback when offline. Images and fonts are cache-first.
self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const url = new URL(req.url); if (url.origin !== location.origin || /\.(mp4|webm)$/.test(url.pathname)) return; // video streams: leave to the browser
  const code = req.mode === "navigate" || /\.(js|css|html|webmanifest)$/.test(url.pathname) || url.pathname.endsWith("/");
  if (code){
    e.respondWith(fetch(req, {cache: "no-cache"}).then(res => {
      if (res.ok){ const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(hit => hit || (req.mode === "navigate" ? caches.match("./index.html") : Response.error()))));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok && /\/fonts\//.test(url.pathname)) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => Response.error())));
});
