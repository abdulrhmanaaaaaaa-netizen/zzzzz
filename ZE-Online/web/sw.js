self.addEventListener("install", event => { self.skipWaiting(); });
self.addEventListener("activate", event => { event.waitUntil(self.clients.claim()); });
self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { title: "ZE", body: event.data?.text() || "إشعار جديد" }; }
  const title = payload.title || "ZE Online";
  const options = {
    body: payload.body || "لديك إشعار جديد من عالم ZE.",
    icon: "./assets/pwa-192.png",
    badge: "./assets/pwa-192.png",
    tag: payload.tag || "ze-global-announcement",
    renotify: true,
    data: { url: payload.url || "/" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const existing = windows.find(client => client.url.startsWith(self.location.origin));
    if (existing) { await existing.focus(); if (existing.navigate) await existing.navigate(target); }
    else await self.clients.openWindow(target);
  })());
});
