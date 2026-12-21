// Notification delivery only. Leave navigation, forms and site data to the browser.
self.addEventListener('push', event => {
  let data;
  try { data = event.data?.json(); } catch { /* Show the default website update. */ }
  const body = typeof data?.body === 'string' && data.body.trim() ? data.body.slice(0, 180) : 'See what’s new on DavidSuarezMB.com.';
  let url = self.location.origin + '/';
  try {
    const target = new URL(data?.url || '/', url);
    if (target.origin === self.location.origin && target.protocol === 'https:') url = target.href;
  } catch { /* Invalid links open the homepage. */ }
  event.waitUntil(self.registration.showNotification('David Suarez · Miami Beach', {
    body, icon: '/assets/david-suarez-dark-192.png', data: {url}
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin);
  if (url.origin === self.location.origin) event.waitUntil(self.clients.openWindow(url.href));
});
