import type { SupabaseClient } from '@supabase/supabase-js';
import { isNativeCapacitor } from './nativePlatform';
import {
  getNativeNotificationPermission,
  requestNativeNotificationPermission,
} from './tiktokNotifications';

export const VAPID_PUBLIC_KEY =
  'BJ7LqE7n0lYAMpxgNmzWWPFFkXZJaxejOfx9r00TGh0zOl01BrKGTPBGhc1hNbWGHeXE28v5DIF8VFjSBIT7vvQ';

export type PushPermissionState = NotificationPermission | 'unsupported';

export interface EnablePushResult {
  ok: boolean;
  reason?: 'unsupported' | 'denied' | 'error';
  error?: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getPushPermission(): PushPermissionState {
  if (isNativeCapacitor()) {
    return 'default';
  }
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('Notification' in window)
  ) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function getResolvedPushPermission(): Promise<PushPermissionState> {
  if (isNativeCapacitor()) {
    const nativeState = await getNativeNotificationPermission();
    return nativeState === 'granted' ? 'granted' : nativeState === 'denied' ? 'denied' : 'default';
  }
  return getPushPermission();
}

export async function enablePushNotifications(
  supabase: SupabaseClient | null,
  userId: string
): Promise<EnablePushResult> {
  if (isNativeCapacitor()) {
    const nativeRes = await requestNativeNotificationPermission();
    if (!nativeRes.granted) {
      return { ok: false, reason: 'denied' };
    }
    return { ok: true };
  }

  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return { ok: false, reason: 'unsupported' };
  }

  let permission: NotificationPermission;
  try {
    permission = await Notification.requestPermission();
  } catch (err) {
    return {
      ok: false,
      reason: 'denied',
      error:
        err instanceof Error
          ? err.message
          : 'Notification permission request was blocked.',
    };
  }

  if (permission !== 'granted') {
    return { ok: false, reason: 'denied' };
  }

  if (!supabase || !userId) {
    return {
      ok: false,
      reason: 'error',
      error: 'Please sign in to save your push subscription.',
    };
  }

  try {
    await navigator.serviceWorker.register('/sw.js');
    const registration = await navigator.serviceWorker.ready;
    const applicationServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }

    const keys = subscription.toJSON().keys;
    if (!subscription.endpoint || !keys?.p256dh || !keys?.auth) {
      return {
        ok: false,
        reason: 'error',
        error: 'Browser returned an incomplete push subscription.',
      };
    }

    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint: subscription.endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
      },
      { onConflict: 'endpoint' }
    );

    if (error) {
      return {
        ok: false,
        reason: 'error',
        error: error.message || 'Could not save push subscription.',
      };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: 'error',
      error:
        err instanceof Error
          ? err.message
          : 'Failed to enable push notifications.',
    };
  }
}
