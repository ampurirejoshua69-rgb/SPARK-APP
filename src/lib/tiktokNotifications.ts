import { PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { isNativeCapacitor } from './nativePlatform';
import type { NotificationItem, NotificationPreferences, User, VideoPost } from '../types';
import { isNotificationAllowedByPrefs, resolveNotificationActor } from '../components/NotificationsModal';

export interface SparkPushTapPayload {
  url?: string;
  notificationId?: string;
  type?: string;
  entity_type?: string;
  entity_id?: string;
  actor_id?: string;
  open_comments?: boolean | string;
}

interface SparkNotificationsPluginInterface {
  checkPermission(): Promise<{ granted: boolean; state: 'granted' | 'denied' | 'prompt' }>;
  requestPermission(): Promise<{ granted: boolean; state: 'granted' | 'denied' | 'prompt' }>;
  showNotification(options: {
    id: string;
    title: string;
    body: string;
    avatarUrl?: string;
    imageUrl?: string;
    targetUrl: string;
    groupKey?: string;
  }): Promise<{ ok: boolean }>;
  getLaunchTarget(): Promise<{ url?: string; notificationId?: string }>;
  addListener(
    eventName: 'notificationTap',
    listenerFunc: (data: SparkPushTapPayload) => void
  ): Promise<PluginListenerHandle>;
}

const SparkNotifications = registerPlugin<SparkNotificationsPluginInterface>('SparkNotifications');

const SHOWN_SYSTEM_NOTIF_IDS_KEY = 'spark_shown_sys_notifs_v1';
const MAX_STORED_NOTIF_IDS = 160;
const inMemoryShownIds = new Set<string>();

function readShownNotifIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SHOWN_SYSTEM_NOTIF_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function hasAlreadyShownSystemNotification(id: string): boolean {
  if (!id) return true;
  if (inMemoryShownIds.has(id)) return true;
  return readShownNotifIds().includes(id);
}

export function markSystemNotificationShown(id: string): void {
  if (!id) return;
  inMemoryShownIds.add(id);
  if (typeof window === 'undefined') return;
  try {
    const existing = readShownNotifIds().filter((x) => x !== id);
    existing.push(id);
    window.localStorage.setItem(
      SHOWN_SYSTEM_NOTIF_IDS_KEY,
      JSON.stringify(existing.slice(-MAX_STORED_NOTIF_IDS))
    );
  } catch {
    // Ignore storage errors
  }
}

export async function getNativeNotificationPermission(): Promise<'granted' | 'denied' | 'prompt'> {
  if (!isNativeCapacitor()) return 'prompt';
  try {
    const res = await SparkNotifications.checkPermission();
    return res?.granted ? 'granted' : res?.state || 'prompt';
  } catch {
    return 'prompt';
  }
}

export async function requestNativeNotificationPermission(): Promise<{
  granted: boolean;
  state: 'granted' | 'denied' | 'prompt';
}> {
  if (!isNativeCapacitor()) return { granted: false, state: 'prompt' };
  try {
    const res = await SparkNotifications.requestPermission();
    return {
      granted: Boolean(res?.granted),
      state: res?.granted ? 'granted' : res?.state || 'denied',
    };
  } catch {
    return { granted: false, state: 'denied' };
  }
}

export function buildNotificationTargetUrl(item: NotificationItem): string {
  const type = String(item.type || '').toLowerCase();
  const entityType = String(item.entityType || '').toLowerCase();
  const videoId = item.targetVideoId || (entityType === 'video' ? item.entityId : '');
  const liveId = item.targetLiveId || (entityType === 'live' ? item.entityId : '');
  const threadId = item.targetThreadId || (entityType === 'chat' ? item.entityId : '');
  const profileId = item.targetUserId || item.actorId || '';

  if (
    videoId &&
    (entityType === 'video' ||
      type === 'like' ||
      type === 'comment' ||
      type === 'reply' ||
      type === 'new_post' ||
      type === 'repost')
  ) {
    const params = new URLSearchParams();
    params.set('video', videoId);
    if (type === 'comment' || type === 'reply') {
      params.set('openComments', '1');
    }
    return `/?${params.toString()}`;
  }

  if (liveId && (entityType === 'live' || type === 'live' || type === 'gift')) {
    const params = new URLSearchParams();
    params.set('live', liveId);
    if (item.actorId) params.set('profile', item.actorId);
    return `/?${params.toString()}`;
  }

  if (type === 'message' || type === 'enquiry' || entityType === 'chat' || entityType === 'enquiry') {
    const params = new URLSearchParams();
    params.set('tab', 'chat');
    if (threadId) params.set('thread', threadId);
    if (item.actorId) params.set('peer', item.actorId);
    return `/?${params.toString()}`;
  }

  if (profileId) {
    const params = new URLSearchParams();
    params.set('profile', profileId);
    return `/?${params.toString()}`;
  }

  return '/notifications';
}

function cleanSnippet(raw: string, maxLen = 72): string {
  const single = raw.replace(/\s+/g, ' ').trim();
  if (!single) return '';
  return single.length > maxLen ? `${single.slice(0, maxLen - 1).trimEnd()}…` : single;
}

export function formatTikTokSystemNotification(
  item: NotificationItem,
  options?: {
    users?: User[];
    followingIds?: string[];
    videos?: VideoPost[];
  }
): {
  title: string;
  body: string;
  avatarUrl: string;
  imageUrl?: string;
  targetUrl: string;
  groupKey: string;
} {
  const resolvedActor = resolveNotificationActor(item, options?.users || []);
  const actorName = resolvedActor.name || item.actorName || item.senderName || 'SPARK Creator';
  const actorAvatar = resolvedActor.avatar || item.actorAvatar || item.senderAvatar || '';
  const actorId = item.actorId || item.targetUserId || '';
  const isFollowing = Boolean(actorId && options?.followingIds?.includes(actorId));
  const followingSuffix = isFollowing ? ' · Following' : '';

  const videoId = item.targetVideoId || (item.entityType === 'video' ? item.entityId : '');
  const matchedVideo = videoId
    ? (options?.videos || []).find((v) => v.id === videoId)
    : undefined;
  const videoCaption = cleanSnippet(matchedVideo?.caption || matchedVideo?.title || '');
  const imageUrl = matchedVideo?.coverUrl || undefined;

  const rawBody = (item.body || '').trim();
  const strippedActorBody =
    actorName && rawBody.toLowerCase().startsWith(`${actorName.toLowerCase()} `)
      ? rawBody.slice(actorName.length + 1).trim()
      : rawBody;
  const cleanBody = cleanSnippet(strippedActorBody, 110);

  let title = actorName;
  let body = cleanBody;

  switch (item.type) {
    case 'repost':
      title = `${actorName}${followingSuffix}`;
      body =
        cleanBody && /reposted/i.test(cleanBody)
          ? cleanBody
          : videoCaption
          ? `Reposted a video about "${videoCaption}"`
          : 'Reposted a video';
      break;
    case 'new_post':
      title = `${actorName}${followingSuffix}`;
      body =
        cleanBody && /posted|added/i.test(cleanBody)
          ? cleanBody
          : videoCaption
          ? `Posted a new video: "${videoCaption}"`
          : 'Added a new video you interacted with';
      break;
    case 'live':
      title = `${actorName}${followingSuffix}`;
      body = cleanBody || 'LIVE now · Tap to watch';
      break;
    case 'like':
      title = actorName;
      body = videoCaption
        ? `Liked your video "${cleanSnippet(videoCaption, 52)}"`
        : cleanBody || 'Liked your video';
      break;
    case 'comment':
      title = actorName;
      body = cleanBody || 'Commented on your video';
      break;
    case 'reply':
      title = actorName;
      body = cleanBody || 'Replied to your comment';
      break;
    case 'follow':
    case 'follower':
      title = actorName;
      body = 'Started following you';
      break;
    case 'message':
    case 'enquiry':
      title = actorName;
      body = cleanBody || 'Sent you a message';
      break;
    case 'gift':
      title = actorName;
      body = cleanBody || 'Sent you a gift';
      break;
    default:
      title = item.title?.trim() || actorName || 'SPARK';
      body = cleanBody || 'You have a new activity update on SPARK';
      break;
  }

  return {
    title,
    body,
    avatarUrl: actorAvatar,
    imageUrl,
    targetUrl: buildNotificationTargetUrl(item),
    groupKey: `spark-${item.type || 'social'}`,
  };
}

export async function dispatchTikTokSystemNotification(
  item: NotificationItem,
  options?: {
    users?: User[];
    followingIds?: string[];
    videos?: VideoPost[];
    notificationPrefs?: NotificationPreferences;
    force?: boolean;
  }
): Promise<boolean> {
  if (!item?.id) return false;
  if (!isNotificationAllowedByPrefs(item, options?.notificationPrefs)) {
    return false;
  }
  if (!options?.force && hasAlreadyShownSystemNotification(item.id)) {
    return false;
  }

  const formatted = formatTikTokSystemNotification(item, {
    users: options?.users,
    followingIds: options?.followingIds,
    videos: options?.videos,
  });

  if (isNativeCapacitor()) {
    try {
      const perm = await getNativeNotificationPermission();
      if (perm !== 'granted') return false;
      markSystemNotificationShown(item.id);
      const res = await SparkNotifications.showNotification({
        id: item.id,
        title: formatted.title,
        body: formatted.body,
        avatarUrl: formatted.avatarUrl || '',
        imageUrl: formatted.imageUrl || '',
        targetUrl: formatted.targetUrl,
        groupKey: formatted.groupKey,
      });
      return Boolean(res?.ok);
    } catch {
      return false;
    }
  }

  if (
    typeof window === 'undefined' ||
    typeof Notification === 'undefined' ||
    Notification.permission !== 'granted'
  ) {
    return false;
  }

  markSystemNotificationShown(item.id);
  const icon = formatted.avatarUrl || '/pwa-192x192.png';
  const notifOptions: NotificationOptions & { image?: string; renotify?: boolean } = {
    body: formatted.body,
    icon,
    badge: '/pwa-192x192.png',
    tag: `spark-${item.id}`,
    renotify: true,
    data: {
      url: formatted.targetUrl,
      type: item.type,
      entity_type: item.entityType,
      entity_id: item.entityId,
      actor_id: item.actorId,
      open_comments: item.type === 'comment' || item.type === 'reply',
    },
    ...(formatted.imageUrl ? { image: formatted.imageUrl } : {}),
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(formatted.title, notifOptions);
        return true;
      }
    }
    const n = new Notification(formatted.title, notifOptions);
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore
      }
      window.dispatchEvent(
        new CustomEvent('spark:push-navigate', {
          detail: { url: formatted.targetUrl },
        })
      );
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

export async function consumePendingNativeNotificationTarget(): Promise<string | null> {
  if (!isNativeCapacitor()) return null;
  try {
    const res = await SparkNotifications.getLaunchTarget();
    return res?.url ? String(res.url) : null;
  } catch {
    return null;
  }
}

export async function subscribeNativeNotificationTaps(
  onTap: (payload: SparkPushTapPayload) => void
): Promise<() => void> {
  if (!isNativeCapacitor()) return () => {};
  try {
    const handle = await SparkNotifications.addListener('notificationTap', onTap);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}
