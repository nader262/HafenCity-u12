'use strict';
/* Hamburg HafenCity FC service worker: Web Push only, no caching of app data.
   Fallback texts stay club-generic; the server payload carries the
   sender's own team/coach wording. */
self.addEventListener('install', function (event) { self.skipWaiting(); });
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });
function safeAsset(v) {
  if (!v || typeof v !== 'string') return null;
  try {
    var u = new URL(v, self.location.origin);
    return u.origin === self.location.origin ? u.href : null;
  } catch (e) { return null; }
}
self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  var title = data.title || 'Hamburg HafenCity FC — Nachricht von deinem Trainer';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'Öffne die Team-App und tippe auf Nachrichten.',
    /* Coach's own alerts carry his avatar (icon + large image);
       kids' notifications keep the club icon. */
    icon: safeAsset(data.icon) || '/icon-192.png',
    image: safeAsset(data.image) || undefined,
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
  var target = '/?nachrichten=1';
  try {
    var u = new URL((event.notification.data && event.notification.data.url) || target,
      self.location.origin);
    if (u.origin === self.location.origin) target = u.pathname + u.search + u.hash;
  } catch (e) { /* keep the same-origin fallback */ }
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
