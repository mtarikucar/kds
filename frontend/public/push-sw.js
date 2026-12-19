/* HummyTummy guest notifications. Push-only service worker: it has no fetch
 * handler, so it never caches or intercepts the app. Registered per
 * restaurant under /push/<tenantId>/ so each restaurant gets its own
 * subscription. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(d.title || 'Yeni kampanya', {
      body: d.body || '',
      icon: d.icon,
      badge: d.icon,
      tag: d.tag,
      data: { url: d.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  const base = url.split('?')[0];
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (w.url.startsWith(base) && 'focus' in w) return w.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
