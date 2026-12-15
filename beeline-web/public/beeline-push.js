function dashboardUrl(path) {
  const url = new URL(typeof path === "string" ? path : "/app", self.location.origin);
  return url.origin === self.location.origin && url.pathname === "/app" ? url.pathname + url.search : "/app";
}
self.addEventListener("push", event => {
  if (!event.data) return;
  let payload;
  try { payload = event.data.json(); } catch { return; }
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body, icon: "/icon-192.png", tag: "beeline-" + payload.id, data: { url: dashboardUrl(payload.url) },
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const url = dashboardUrl(event.notification.data?.url);
    const dashboard = windows.find(client => { const current = new URL(client.url); return current.pathname + current.search === url; });
    if (dashboard) return dashboard.focus();
    return self.clients.openWindow(url);
  })());
});
