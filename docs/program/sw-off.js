/**
 * @file
 * Off switch for the offline support in web/sw.js.
 *
 * Replace the contents of web/sw.js with this file and deploy. Each browser
 * picks it up on its next visit (within a day at most), deletes the saved
 * pages and removes the service worker. Keep it deployed: deleting web/sw.js
 * or rolling back leaves the old one running in visitors' browsers.
 */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('dac-offline-')) await caches.delete(name);
      }
      await self.registration.unregister();
    })(),
  );
});
