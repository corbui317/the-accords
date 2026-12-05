// The Accords service worker: lets the app be installed, shows push notifications and opens the
// right Game when one is tapped. It does not cache anything (Games must always be live).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// The server sends { title, body, url, tag } (supabase/functions/send-notifications).
self.addEventListener('push', (event) => {
  event.waitUntil(showPush(event.data));
});

// The payload is JSON from our server; anything else (a test push from a browser's developer
// tools, a proxy's rewrite) is shown as plain text instead of dropping the notification.
function showPush(data) {
  let note = {};
  if (data) {
    try {
      note = data.json();
      if (!note || typeof note !== 'object') note = { body: String(note ?? '') };
    } catch {
      note = { body: data.text() };
    }
  }
  return self.registration.showNotification(note.title || 'The Accords', {
    body: note.body || '',
    tag: note.tag,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: note.url || '/' },
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(
    (event.notification.data && event.notification.data.url) || '/',
    self.location.origin,
  ).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) {
        open.navigate(target);
        return open.focus();
      }
      return self.clients.openWindow(target);
    }),
  );
});
