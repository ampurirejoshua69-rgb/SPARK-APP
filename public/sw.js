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

const SHELL_CACHE = 'spark-shell-v4';
const SHELL_ASSETS = [
  '/',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname.startsWith('/ws') ||
    url.pathname.startsWith('/.well-known/')
  ) {
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(async () => {
        const cached = await caches.match('/');
        return cached || Response.error();
      })
    );
    return;
  }

  event.respondWith(
    fetch(req).catch(async () => {
      const cached = await caches.match(req);
      return cached || Response.error();
    })
  );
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
  const icon =
    typeof payload.icon === 'string' && payload.icon.trim()
      ? payload.icon.trim()
      : NOTIFICATION_ICON;
  const badge =
    typeof payload.badge === 'string' && payload.badge.trim()
      ? payload.badge.trim()
      : '/pwa-192x192.png';
  const tag =
    typeof payload.tag === 'string' && payload.tag.trim()
      ? payload.tag.trim()
      : `spark-${Date.now()}`;
  const url = safeTargetPath(payload.url || (payload.data && payload.data.url));
  const notifOptions = {
    body,
    icon,
    badge,
    tag,
    renotify: true,
    data: { url },
  };
  if (typeof payload.image === 'string' && payload.image.trim()) {
    notifOptions.image = payload.image.trim();
  }

  event.waitUntil(
    self.registration.showNotification(title, notifOptions)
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
