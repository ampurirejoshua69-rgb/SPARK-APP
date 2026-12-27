import { Capacitor, PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

export const SPARK_APP_ID = 'com.spark.app';
export const SPARK_OAUTH_SCHEME = 'com.spark.app';
export const SPARK_OAUTH_HOST = 'auth';
export const SPARK_OAUTH_PATH = '/callback';
export const SPARK_OAUTH_REDIRECT_URL = `${SPARK_OAUTH_SCHEME}://${SPARK_OAUTH_HOST}${SPARK_OAUTH_PATH}`;

export interface ParsedOAuthCallback {
  isAuthCallback: boolean;
  code: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  error: string | null;
  errorDescription: string | null;
}

export function isNativeCapacitor(): boolean {
  try {
    return typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getAuthRedirectUrl(): string | undefined {
  if (isNativeCapacitor()) {
    return SPARK_OAUTH_REDIRECT_URL;
  }
  return typeof window !== 'undefined' ? window.location.origin : undefined;
}

/**
 * Pure parser for OAuth / Magic Link callback URLs (supports custom scheme deep links
 * like `com.spark.app://auth/callback?code=...` as well as standard https callbacks).
 */
export function parseOAuthCallbackUrl(rawUrl: string): ParsedOAuthCallback {
  const empty: ParsedOAuthCallback = {
    isAuthCallback: false,
    code: null,
    accessToken: null,
    refreshToken: null,
    error: null,
    errorDescription: null,
  };

  if (!rawUrl || typeof rawUrl !== 'string') return empty;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return empty;
  }

  const normalizedScheme = parsed.protocol.replace(/:$/, '').toLowerCase();
  const normalizedHost = parsed.hostname.toLowerCase();
  const normalizedPath = parsed.pathname.toLowerCase();

  const matchesCustomScheme =
    normalizedScheme === SPARK_OAUTH_SCHEME &&
    normalizedHost === SPARK_OAUTH_HOST &&
    normalizedPath.startsWith(SPARK_OAUTH_PATH);

  const hashRaw = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
  const hashParams = new URLSearchParams(hashRaw);
  const queryParams = parsed.searchParams;

  const code = queryParams.get('code') || hashParams.get('code');
  const accessToken = hashParams.get('access_token') || queryParams.get('access_token');
  const refreshToken = hashParams.get('refresh_token') || queryParams.get('refresh_token');
  const error = queryParams.get('error') || hashParams.get('error');
  const errorDescription =
    queryParams.get('error_description') || hashParams.get('error_description');

  const hasAuthPayload = Boolean(code || accessToken || error);
  if (!matchesCustomScheme && !hasAuthPayload) {
    return empty;
  }

  return {
    isAuthCallback: true,
    code: code ? code.trim() : null,
    accessToken: accessToken ? accessToken.trim() : null,
    refreshToken: refreshToken ? refreshToken.trim() : null,
    error: error ? error.trim() : null,
    errorDescription: errorDescription ? errorDescription.trim() : null,
  };
}

export async function openNativeAuthBrowser(url: string): Promise<boolean> {
  if (!url || !/^https:\/\//i.test(url)) {
    return false;
  }
  try {
    await Browser.open({
      url,
      presentationStyle: 'popover',
      toolbarColor: '#000000',
    });
    return true;
  } catch (err) {
    console.error('[SPARK Native Auth Browser] Failed to open browser:', err);
    return false;
  }
}

export async function closeNativeAuthBrowser(): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    await Browser.close();
  } catch {
    // Ignore when browser overlay is already closed
  }
}

export function onNativeAuthBrowserFinished(callback: () => void): () => void {
  if (!isNativeCapacitor()) return () => {};
  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  void Browser.addListener('browserFinished', () => {
    if (!disposed) callback();
  })
    .then((h) => {
      if (disposed) {
        void h.remove();
      } else {
        handle = h;
      }
    })
    .catch(() => {
      // Ignore listener setup error on unsupported platform
    });

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}

export function registerNativeAppUrlListener(onUrl: (url: string) => void): () => void {
  if (!isNativeCapacitor()) return () => {};
  let disposed = false;
  let handle: PluginListenerHandle | null = null;

  // Handle cold-start deep link (app opened directly from OAuth redirect)
  void App.getLaunchUrl()
    .then((res) => {
      if (!disposed && res?.url) {
        onUrl(res.url);
      }
    })
    .catch(() => {
      // Ignore when launch URL is unavailable
    });

  // Handle warm-start deep link (app resumed from Chrome Custom Tab)
  void App.addListener('appUrlOpen', ({ url }) => {
    if (!disposed && url) {
      onUrl(url);
    }
  })
    .then((h) => {
      if (disposed) {
        void h.remove();
      } else {
        handle = h;
      }
    })
    .catch(() => {
      // Ignore listener setup error
    });

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
      handle = null;
    }
  };
}

export async function initNativeSystemUi(): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#000000' });
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch {
    // Ignore on platforms that do not expose full StatusBar control
  }
  try {
    await SplashScreen.hide();
  } catch {
    // Ignore when splash screen is already hidden
  }
}
