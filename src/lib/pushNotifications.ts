import {
  deletePushSubscriptionFromSupabase,
  savePushSubscriptionToSupabase,
} from './supabase';
import { VAPID_PUBLIC_KEY } from './push';
import { isNativeCapacitor } from './nativePlatform';
import { requestNativeNotificationPermission } from './tiktokNotifications';

const PENDING_SIGNUP_PROMPT_KEY = 'spark_pending_push_prompt_v1';
const DISMISSED_PROMPT_PREFIX = 'spark_push_prompt_dismissed_v1:';
const SERVICE_WORKER_URL = '/sw.js';

export interface PushEnvironmentStatus {
  supported: boolean;
  isIframe: boolean;
  isSecureContext: boolean;
  hasVapidKey: boolean;
  permission: NotificationPermission | 'unsupported';
  reason: string | null;
}

export interface PushActionResult {
  ok: boolean;
  error?: string;
  endpoint?: string;
  permission?: NotificationPermission | 'unsupported';
  unavailableInPreview?: boolean;
}

function readVapidPublicKey(): string {
  const raw = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || '';
  return raw.trim() || VAPID_PUBLIC_KEY;
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getPushEnvironmentStatus(): PushEnvironmentStatus {
  if (isNativeCapacitor()) {
    return {
      supported: true,
      isIframe: false,
      isSecureContext: true,
      hasVapidKey: true,
      permission: 'default',
      reason: null,
    };
  }

  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      supported: false,
      isIframe: false,
      isSecureContext: false,
      hasVapidKey: false,
      permission: 'unsupported',
      reason: 'Notifications are unavailable in this environment.',
    };
  }

  const isIframe = isRunningInIframe();
  const isSecure = Boolean(window.isSecureContext);
  const hasNotification = typeof Notification !== 'undefined';
  const hasSW = 'serviceWorker' in navigator;
  const hasPushManager = 'PushManager' in window;
  const hasVapidKey = Boolean(readVapidPublicKey());
  let permission: NotificationPermission | 'unsupported' = 'unsupported';
  if (hasNotification) {
    try {
      permission = Notification.permission;
    } catch {
      permission = 'unsupported';
    }
  }

  if (!isSecure) {
    return {
      supported: false,
      isIframe,
      isSecureContext: false,
      hasVapidKey,
      permission,
      reason: 'Push notifications require HTTPS hosting.',
    };
  }

  if (!hasNotification || !hasSW || !hasPushManager) {
    return {
      supported: false,
      isIframe,
      isSecureContext: true,
      hasVapidKey,
      permission,
      reason:
        'This browser does not support Web Push notifications. On iPhone/iPad, install SPARK to your Home Screen first.',
    };
  }

  if (isIframe) {
    return {
      supported: false,
      isIframe: true,
      isSecureContext: true,
      hasVapidKey,
      permission,
      reason:
        'This preview runs inside an iframe where browsers block service workers and push notification prompts. Open your deployed HTTPS site directly in its own browser tab to enable push.',
    };
  }

  if (!hasVapidKey) {
    return {
      supported: false,
      isIframe: false,
      isSecureContext: true,
      hasVapidKey: false,
      permission,
      reason:
        'Missing VITE_VAPID_PUBLIC_KEY environment variable. Add your VAPID public key to your hosting environment and rebuild.',
    };
  }

  return {
    supported: true,
    isIframe: false,
    isSecureContext: true,
    hasVapidKey: true,
    permission,
    reason: null,
  };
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

function waitForServiceWorkerReady(timeoutMs = 8000): Promise<ServiceWorkerRegistration> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(
        new Error('Timed out waiting for the service worker (/sw.js) to become active.')
      );
    }, timeoutMs);
    navigator.serviceWorker.ready
      .then((reg) => {
        window.clearTimeout(timer);
        resolve(reg);
      })
      .catch((err) => {
        window.clearTimeout(timer);
        reject(err);
      });
  });
}

export async function enablePushNotificationsForUser(
  userId: string
): Promise<PushActionResult> {
  if (!userId) {
    return { ok: false, error: 'Please sign in before enabling push notifications.' };
  }

  if (isNativeCapacitor()) {
    const nativeRes = await requestNativeNotificationPermission();
    if (!nativeRes.granted) {
      return {
        ok: false,
        permission: 'denied',
        error: 'Allow notifications for SPARK in Android settings to receive alerts.',
      };
    }
    return { ok: true, permission: 'granted' };
  }

  const status = getPushEnvironmentStatus();
  if (!status.supported) {
    return {
      ok: false,
      permission: status.permission,
      unavailableInPreview: status.isIframe,
      error: status.reason || 'Push notifications are not available in this environment.',
    };
  }

  const vapidPublicKey = readVapidPublicKey();
  let applicationServerKey: Uint8Array<ArrayBuffer>;
  try {
    applicationServerKey = urlBase64ToUint8Array(vapidPublicKey);
    if (applicationServerKey.length !== 65) {
      return {
        ok: false,
        error:
          'VITE_VAPID_PUBLIC_KEY appears invalid (expected a 65-byte uncompressed P-256 base64url key).',
      };
    }
  } catch {
    return {
      ok: false,
      error: 'VITE_VAPID_PUBLIC_KEY could not be decoded. Check that it is valid base64url.',
    };
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch (err) {
      return {
        ok: false,
        permission: Notification.permission,
        error:
          err instanceof Error
            ? `Could not request notification permission: ${err.message}`
            : 'Browser blocked the notification permission request.',
      };
    }
  }

  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      error:
        permission === 'denied'
          ? 'Notification permission is blocked in your browser. Allow notifications for this site in your browser settings and try again.'
          : 'Notification permission was not granted.',
    };
  }

  let registration: ServiceWorkerRegistration;
  try {
    registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
      scope: '/',
    });
    if (!registration.active) {
      registration = await waitForServiceWorkerReady(8000);
    }
  } catch (err) {
    return {
      ok: false,
      permission,
      error:
        err instanceof Error
          ? `Service worker registration failed (/sw.js): ${err.message}`
          : 'Service worker registration failed (/sw.js).',
    };
  }

  let subscription: PushSubscription;
  try {
    const existing = await registration.pushManager.getSubscription();
    subscription =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      }));
  } catch (err) {
    return {
      ok: false,
      permission,
      error:
        err instanceof Error
          ? `Push subscription failed: ${err.message}`
          : 'Could not subscribe this device with PushManager.',
    };
  }

  const json = subscription.toJSON();
  const endpoint = (json.endpoint || subscription.endpoint || '').trim();
  const p256dh = (json.keys?.p256dh || '').trim();
  const auth = (json.keys?.auth || '').trim();

  if (!endpoint || !p256dh || !auth) {
    return {
      ok: false,
      permission,
      error: 'Browser returned an incomplete push subscription (missing endpoint or encryption keys).',
    };
  }

  const saveRes = await savePushSubscriptionToSupabase({
    userId,
    endpoint,
    p256dh,
    auth,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  });

  if (!saveRes.ok) {
    return {
      ok: false,
      permission,
      error: saveRes.error || 'Could not enable notifications right now.',
    };
  }

  return { ok: true, endpoint, permission };
}

export async function disablePushNotificationsForUser(
  userId: string
): Promise<PushActionResult> {
  if (!userId) {
    return { ok: false, error: 'Missing user ID.' };
  }

  let unsubscribedEndpoint: string | undefined;

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL);
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        unsubscribedEndpoint = sub.endpoint;
        await sub.unsubscribe();
      }
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Could not unsubscribe device from push: ${err.message}`
            : 'Could not unsubscribe device from push.',
      };
    }
  }

  const delRes = await deletePushSubscriptionFromSupabase(userId, unsubscribedEndpoint);
  if (!delRes.ok) {
    return {
      ok: false,
      error: delRes.error || 'Failed to delete push subscription from Supabase.',
    };
  }

  return { ok: true, endpoint: unsubscribedEndpoint };
}

export async function hasActivePushSubscription(): Promise<boolean> {
  if (isNativeCapacitor() || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL);
    const sub = await reg?.pushManager?.getSubscription();
    return Boolean(sub);
  } catch {
    return false;
  }
}

export function markPendingSignupPushPrompt(): void {
  try {
    window.localStorage.setItem(PENDING_SIGNUP_PROMPT_KEY, '1');
  } catch {
    // Ignore storage errors
  }
}

export function hasPendingSignupPushPrompt(): boolean {
  try {
    return window.localStorage.getItem(PENDING_SIGNUP_PROMPT_KEY) === '1';
  } catch {
    return false;
  }
}

export function clearPendingSignupPushPrompt(): void {
  try {
    window.localStorage.removeItem(PENDING_SIGNUP_PROMPT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function isSignupPushPromptDismissed(userId: string): boolean {
  if (!userId) return true;
  try {
    return window.localStorage.getItem(`${DISMISSED_PROMPT_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

export function markSignupPushPromptDismissed(userId: string): void {
  if (!userId) return;
  try {
    window.localStorage.setItem(`${DISMISSED_PROMPT_PREFIX}${userId}`, '1');
    window.localStorage.removeItem(PENDING_SIGNUP_PROMPT_KEY);
  } catch {
    // Ignore storage errors
  }
}
