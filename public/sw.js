/* SPARK Web Push Service Worker (/public/sw.js -> served at /sw.js) */

const NOTIFICATION_ICON = '/icon-192.png';
const DEFAULT_NOTIFICATION_URL = '/notifications';

function safeTargetPath(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return DEFAULT_NOTIFICATION_URL;
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
  } catch {
    // Fall back to /notifications on malformed URLs
  }
  return DEFAULT_NOTIFICATION_URL;
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json() || {};
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title =
    typeof payload.title === 'string' && payload.title.trim()
      ? payload.title.trim()
      : 'SPARK';
  const body =
    typeof payload.body === 'string' ? payload.body.trim() : '';
  const url = safeTargetPath(payload.url || (payload.data && payload.data.url));

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: NOTIFICATION_ICON,
      badge: NOTIFICATION_ICON,
      data: { url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetPath = safeTargetPath(data.url || DEFAULT_NOTIFICATION_URL);
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        if (
          'focus' in client &&
          client.url &&
          client.url.startsWith(self.location.origin)
        ) {
          await client.focus();
          client.postMessage({
            type: 'SPARK_PUSH_NAVIGATE',
            payload: { url: targetPath },
          });
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
