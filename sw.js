/* Ob vsaki objavi nove različice povečaj številko, da telefoni prevzamejo nove datoteke. */
const CACHE = "fungalist-dnevnik-v11";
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

/* Obvestila: strežnik pošlje {title, body}; tap odpre aplikacijo. */
self.addEventListener("push", e => {
  let d = {};
  try { d = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.title || "Fungalist dnevnik", { body: d.body || "", icon: "assets/icon-192.png", badge: "assets/icon-192.png", tag: d.title || "dnevnik" }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    const open = cs.find(c => c.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow(self.registration.scope);
  }));
});
