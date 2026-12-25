/**
 * TrueSpend Service Worker (Web Push + Deep-Link Routing)
 *
 * Responsibilities:
 * 1. Render TrueSpend Morning / Midday / Afternoon rotating Web Push notifications
 * 2. Deep-link notification taps directly into the active TrueSpend tab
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
    title: 'TrueSpend',
    body: '',
    icon: '/icon-192.png',
    url: '/',
    actionTab: 'overview',
    slot: null,
    pillar: 'system',
    priority: 'info',
    tag: 'truespend-daily',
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
    tag: payload.tag || 'truespend-daily',
    renotify: payload.priority === 'urgent',
    requireInteraction: payload.priority === 'urgent',
    data: {
      url: payload.url || '/',
      actionTab: payload.actionTab || 'overview',
      slot: payload.slot || null,
      pillar: payload.pillar || 'system',
      priority: payload.priority || 'info',
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title || 'TrueSpend', options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  const data = event.notification.data || {};
  const actionTab = typeof data.actionTab === 'string' && data.actionTab ? data.actionTab : 'overview';
  const fallbackUrl =
    typeof data.url === 'string' && data.url.startsWith('/')
      ? data.url
      : `/?tab=${encodeURIComponent(actionTab)}`;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          client.postMessage({
            type: 'TRUESPEND_NOTIFICATION_CLICK',
            actionTab,
          });
          return client.focus();
        }
      }
      return self.clients.openWindow(fallbackUrl);
    })
  );
});
