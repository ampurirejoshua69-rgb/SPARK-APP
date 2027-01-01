// Supabase Edge Function: send-push-notification
// Triggered by a Supabase Database Webhook on INSERT into public.notifications.
//
// Required Supabase Edge Function Secrets (DO NOT commit or put in frontend):
//   VAPID_PUBLIC_KEY          - Your VAPID public key (base64url)
//   VAPID_PRIVATE_KEY         - Your VAPID private key (base64url)
//   VAPID_SUBJECT             - e.g. mailto:support@yourdomain.com
//   SUPABASE_URL              - Automatically provided by Supabase
//   SUPABASE_SERVICE_ROLE_KEY - Automatically provided by Supabase
// Optional recommended secret:
//   PUSH_WEBHOOK_SECRET       - Shared random string sent in header `x-webhook-secret`

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import webpush from 'npm:web-push@3.6.7';

interface NotificationRecord {
  id?: string;
  user_id?: string;
  actor_id?: string;
  actor_name?: string;
  actor_avatar?: string;
  type?: string;
  title?: string;
  body?: string;
  entity_type?: string;
  entity_id?: string;
  is_read?: boolean;
  created_at?: string;
}

interface PushSubscriptionRow {
  id?: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function safeIconUrl(raw?: string | null): string {
  const value = (raw || '').trim();
  if (!value) return '/pwa-192x192.png';
  if (value.startsWith('/')) return value;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    // Fall back to default icon
  }
  return '/pwa-192x192.png';
}

function buildTargetUrl(record: NotificationRecord): {
  url: string;
  openComments: boolean;
} {
  const type = String(record.type || '').toLowerCase();
  const entityType = String(record.entity_type || '').toLowerCase();
  const entityId = String(record.entity_id || '').trim();
  const actorId = String(record.actor_id || '').trim();

  if (
    entityId &&
    (entityType === 'video' ||
      type === 'like' ||
      type === 'comment' ||
      type === 'new_post' ||
      type === 'repost')
  ) {
    const params = new URLSearchParams();
    params.set('video', entityId);
    const openComments = type === 'reply' || type === 'comment';
    if (openComments) params.set('openComments', '1');
    return { url: `/?${params.toString()}`, openComments };
  }

  if (entityId && (entityType === 'live' || type === 'live' || type === 'gift')) {
    const params = new URLSearchParams();
    params.set('live', entityId);
    if (actorId) params.set('profile', actorId);
    return { url: `/?${params.toString()}`, openComments: false };
  }

  if (type === 'enquiry' || entityType === 'enquiry') {
    return { url: '/?tab=chat', openComments: false };
  }

  if (type === 'message' || entityType === 'chat') {
    const params = new URLSearchParams();
    params.set('tab', 'chat');
    if (entityId) params.set('thread', entityId);
    if (actorId) params.set('peer', actorId);
    return { url: `/?${params.toString()}`, openComments: false };
  }

  const profileId = entityType === 'profile' ? entityId || actorId : actorId;
  if (profileId) {
    const params = new URLSearchParams();
    params.set('profile', profileId);
    return { url: `/?${params.toString()}`, openComments: false };
  }

  return { url: '/', openComments: false };
}

function formatTikTokStyleTitle(record: NotificationRecord): string {
  const actor = String(record.actor_name || '').trim() || 'Someone';
  const type = String(record.type || '').toLowerCase();
  const rawBody = String(record.body || '').trim();

  switch (type) {
    case 'like':
      return `${actor} liked your video`;
    case 'comment':
      return `${actor} commented on your video`;
    case 'reply':
      return record.entity_type === 'video'
        ? `${actor} replied to your comment`
        : `${actor} replied to your message`;
    case 'follow':
      return `${actor} started following you`;
    case 'message':
      return `${actor} sent you a message`;
    case 'new_post':
      return rawBody && /posted|added/i.test(rawBody) ? actor : `${actor} posted a new video`;
    case 'repost':
      return actor;
    case 'live':
      return `${actor} is live now`;
    case 'gift':
      return `${actor} sent you a gift`;
    default:
      return String(record.title || '').trim() || rawBody || `${actor} notified you`;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const webhookSecret = Deno.env.get('PUSH_WEBHOOK_SECRET') || '';
  if (webhookSecret) {
    const provided = req.headers.get('x-webhook-secret') || '';
    if (!provided || !timingSafeEqual(provided, webhookSecret)) {
      return Response.json({ error: 'Unauthorized webhook caller' }, { status: 401 });
    }
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY') || '';
  const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY') || '';
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:support@spark.app';

  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json(
      { error: 'Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY secret.' },
      { status: 500 }
    );
  }

  if (!vapidPublicKey || !vapidPrivateKey) {
    return Response.json(
      { error: 'Missing VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY secret.' },
      { status: 500 }
    );
  }

  let body: { record?: NotificationRecord } & NotificationRecord;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  // Supabase Database Webhooks send { type: 'INSERT', table: 'notifications', record: {...} }
  const record: NotificationRecord =
    body && typeof body.record === 'object' && body.record ? body.record : body;

  const recipientId = String(record.user_id || '').trim();
  const actorId = String(record.actor_id || '').trim();

  if (!recipientId) {
    return Response.json({ skipped: true, reason: 'missing_user_id' }, { status: 200 });
  }

  // Never send a push notification to yourself
  if (actorId && actorId === recipientId) {
    return Response.json({ skipped: true, reason: 'self_action' }, { status: 200 });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Strictly respect profiles.notifications_enabled = false
  const { data: profile, error: profileErr } = await admin
    .from('profiles')
    .select('notifications_enabled')
    .eq('id', recipientId)
    .maybeSingle();

  if (profileErr) {
    return Response.json(
      { error: `Failed to check notifications_enabled: ${profileErr.message}` },
      { status: 500 }
    );
  }

  if (profile && profile.notifications_enabled === false) {
    return Response.json(
      { skipped: true, reason: 'notifications_disabled' },
      { status: 200 }
    );
  }

  const { data: subscriptions, error: subErr } = await admin
    .from('push_subscriptions')
    .select('user_id, endpoint, p256dh, auth')
    .eq('user_id', recipientId);

  if (subErr) {
    return Response.json(
      { error: `Failed to load push_subscriptions: ${subErr.message}` },
      { status: 500 }
    );
  }

  const subs = (subscriptions || []) as PushSubscriptionRow[];
  if (subs.length === 0) {
    return Response.json(
      { skipped: true, reason: 'no_push_subscriptions' },
      { status: 200 }
    );
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  const { url, openComments } = buildTargetUrl(record);
  const title = formatTikTokStyleTitle(record);
  const rawBody = String(record.body || '').trim();
  const payload = JSON.stringify({
    title,
    body: rawBody && rawBody !== title ? rawBody : '',
    url,
    icon: safeIconUrl(record.actor_avatar),
    badge: '/pwa-192x192.png',
    tag: record.id ? `spark-${record.id}` : `spark-${record.type || 'alert'}-${Date.now()}`,
    type: record.type || '',
    actor_id: actorId,
    actor_name: record.actor_name || '',
    actor_avatar: safeIconUrl(record.actor_avatar),
    entity_type: record.entity_type || '',
    entity_id: record.entity_id || '',
    open_comments: openComments,
    data: {
      url,
      type: record.type || '',
      entity_type: record.entity_type || '',
      entity_id: record.entity_id || '',
      actor_id: actorId,
      open_comments: openComments,
    },
  });

  let sent = 0;
  let removed = 0;
  const failures: Array<{ endpoint: string; status?: number; message: string }> = [];

  for (const sub of subs) {
    if (!sub.endpoint || !sub.p256dh || !sub.auth) continue;
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        payload,
        { TTL: 86400 }
      );
      sent += 1;
    } catch (err: unknown) {
      const statusCode =
        typeof err === 'object' && err !== null && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : undefined;
      const message = err instanceof Error ? err.message : 'Push delivery failed';

      // Clean up expired or revoked browser subscriptions automatically
      if (statusCode === 404 || statusCode === 410) {
        await admin
          .from('push_subscriptions')
          .delete()
          .eq('user_id', recipientId)
          .eq('endpoint', sub.endpoint);
        removed += 1;
      } else {
        failures.push({ endpoint: sub.endpoint, status: statusCode, message });
      }
    }
  }

  return Response.json({
    ok: true,
    sent,
    removed,
    failuresCount: failures.length,
    failures,
  });
});
