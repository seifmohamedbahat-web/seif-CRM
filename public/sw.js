// Makes the app installable and shows notifications. It deliberately caches nothing, so private CRM data is never stored offline.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('push', (e) => {
  let n = {};
  try { n = e.data.json(); } catch { /* an empty message still has to show something */ }
  e.waitUntil(self.registration.showNotification(n.title || 'Seifo CRM', { body: n.body || '', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { href: n.href || '/dashboard' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.href, self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (all) => {
    const open = all.find((c) => 'navigate' in c);
    if (open) { await open.focus(); return open.navigate(url.href); }
    return self.clients.openWindow(url.href);
  }));
});
