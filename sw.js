'use strict';
/* HafenCity U12 service worker: Web Push only, no caching of app data. */
self.addEventListener('install', function (event) { self.skipWaiting(); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  var title = data.title || 'HafenCity U12 — Nachricht von Trainer Nader';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'Öffne die Team-App und tippe auf Nachrichten.',
    /* Coach's own alerts carry his avatar (icon + large image);
       kids' notifications keep the club icon. */
    icon: data.icon || '/icon-192.png',
    image: data.image || undefined,
    badge: '/icon-192.png',
    tag: data.tag || 'trainer-nachricht',
    /* renotify+vibrate: a same-tag update must alert again, otherwise
       phone/watch mirroring (Mi Fitness) treats it as a silent update. */
    renotify: true,
    vibrate: [200, 100, 200],
    requireInteraction: false,
    silent: false,
    timestamp: Date.now(),
    lang: data.lang || 'de',
    dir: data.dir || 'ltr',
    actions: [{ action: 'open', title: data.actionLabel || 'Öffnen' }],
    data: { url: data.url || '/?nachrichten=1' }
  }));
});
self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || '/?nachrichten=1';
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clients) {
    for (var i = 0; i < clients.length; i++) {
      if ('focus' in clients[i]) {
        if ('navigate' in clients[i]) clients[i].navigate(target).catch(function () {});
        return clients[i].focus();
      }
    }
    return self.clients.openWindow(target);
  }));
});
