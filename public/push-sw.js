self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('Deck: precisa de você', {
    body: 'Há um novo bloqueio esperando por você.',
    tag: 'deck-blocker',
    renotify: true,
    icon: '/icon-192.png',
    badge: '/favicon-32.png',
  }));
});

self.addEventListener('notificationclick', (event) => {
  if (event.notification.tag !== 'deck-blocker') return;
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => (
    windows.length ? windows[0].focus() : self.clients.openWindow('/')
  )));
});
