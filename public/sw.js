/**
 * TrueSpend Pulse Service Worker (Web Push + Deep-Link Routing)
 *
 * Responsibilities:
 * 1. Render rich TrueSpend Pulse Web Push notifications with category/priority metadata
 * 2. Deep-link notification taps directly into the active SPA tab via postMessage or URL params
 * 3. Keep the SW ready for foreground showNotification() calls
 */

self.addEventListener('install', function () {
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', function (event) {
  if (!event.data) return;

  let payload = {
    title: 'TrueSpend Pulse',
    body: '',
    icon: '/icon-192.png',
    url: '/',
    actionTab: 'overview',
    notificationId: null,
    pillar: 'system',
    priority: 'info',
    tag: 'truespend-pulse',
  };

  try {
    const parsed = event.data.json();
    payload = { ...payload, ...parsed };
  } catch {
    payload.body = event.data.text();
  }

  const options = {
    body: payload.body || '',
    icon: payload.icon || '/icon-192.png',
    badge: '/icon-192.png',
    tag: payload.tag || 'truespend-pulse',
    renotify: payload.priority === 'urgent',
    requireInteraction: payload.priority === 'urgent',
    data: {
      url: payload.url || '/',
      actionTab: payload.actionTab || 'overview',
      notificationId: payload.notificationId || null,
      pillar: payload.pillar || 'system',
      priority: payload.priority || 'info',
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title || 'TrueSpend Pulse', options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  const data = event.notification.data || {};
  const actionTab = typeof data.actionTab === 'string' && data.actionTab ? data.actionTab : 'overview';
  const notificationId = typeof data.notificationId === 'string' ? data.notificationId : null;
  const fallbackUrl =
    typeof data.url === 'string' && data.url.startsWith('/')
      ? data.url
      : `/?tab=${encodeURIComponent(actionTab)}${notificationId ? `&notifId=${encodeURIComponent(notificationId)}` : ''}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          client.postMessage({
            type: 'TRUESPEND_NOTIFICATION_CLICK',
            actionTab,
            notificationId,
          });
          return client.focus();
        }
      }
      return self.clients.openWindow(fallbackUrl);
    })
  );
});
