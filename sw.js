/* Ob vsaki objavi nove različice povečaj številko, da telefoni prevzamejo nove datoteke. */
const CACHE = "fungalist-dnevnik-v2";
const SHELL = [
  "./", "index.html", "app.css", "app.js", "programs.js", "manifest.webmanifest",
  "assets/NeueMachina-Light.woff2", "assets/NeueMachina-Bold.woff2",
  "assets/logo-black.png", "assets/gradient-laguna.jpg",
  "assets/icon-180.png", "assets/icon-192.png", "assets/icon-512.png"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
/* Najprej omrežje (da pridejo posodobitve), brez povezave iz predpomnilnika. */
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("index.html")))
  );
});
