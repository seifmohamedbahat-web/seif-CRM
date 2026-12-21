// Minimal service worker: makes the app installable. It deliberately caches nothing, so private CRM data is never stored offline.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
