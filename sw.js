// オフライン対応。つながるときは最新を、つながらないときは控えを使う。
const CACHE = "pommo-v2";
const FILES = [
  "./", "style.css", "manifest.webmanifest", "fonts/source-serif-4.woff2", "icons/icon.svg", "icons/icon-192.png",
  "js/app.js", "js/methods.js", "js/engine.js", "js/records.js", "js/alerts.js", "js/sync.js", "js/push.js", "js/firebase-config.js", "js/tick-worker.js"
];
const SDK = "https://www.gstatic.com/firebasejs/";

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  // Kalender と同じオリジンなので、自分の控えだけを片付ける
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith("pommo-") && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function store(request, response) {
  if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  if (request.url.startsWith(SDK)) {
    event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(r => store(request, r))));
  } else if (request.url.startsWith(self.registration.scope)) {
    event.respondWith(
      fetch(request).then(r => store(request, r)).catch(async () => (await caches.match(request, { ignoreSearch: true })) || Response.error())
    );
  }
});

// サーバーからの通知（画面が消えていても届く）
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data.json(); } catch (error) { /* 中身がなくても、知らせることはできる */ }
  event.waitUntil(
    self.registration.showNotification(data.title || "Pommo studio", {
      body: data.body || "時間になりました。",
      tag: "pommo", // アプリが出した同じ通知とは1つにまとめる
      renotify: true,
      icon: "icons/icon-192.png"
    })
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then(list => (list[0] ? list[0].focus() : self.clients.openWindow("./")))
  );
});
