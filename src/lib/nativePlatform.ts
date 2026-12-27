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

export interface NativeAuthDiagnostics {
  hasWindowCapacitor: boolean;
  isNative: boolean;
  platform: string;
  isBrowserPluginAvailable: boolean;
  isAppPluginAvailable: boolean;
  isSecureContext: boolean;
  hasCryptoSubtle: boolean;
  origin: string;
}

export function getNativeAuthDiagnostics(): NativeAuthDiagnostics {
  let hasWindowCapacitor = false;
  let isNative = false;
  let platform = 'web';
  let isBrowserPluginAvailable = false;
  let isAppPluginAvailable = false;

  try {
    hasWindowCapacitor =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { Capacitor?: unknown }).Capacitor);
    isNative =
      typeof Capacitor?.isNativePlatform === 'function' && Capacitor.isNativePlatform();
    platform =
      typeof Capacitor?.getPlatform === 'function' ? Capacitor.getPlatform() : 'unknown';
    isBrowserPluginAvailable =
      typeof Capacitor?.isPluginAvailable === 'function'
        ? Capacitor.isPluginAvailable('Browser')
        : false;
    isAppPluginAvailable =
      typeof Capacitor?.isPluginAvailable === 'function'
        ? Capacitor.isPluginAvailable('App')
        : false;
  } catch (err) {
    console.error('[SPARK Google Auth] Failed reading Capacitor diagnostics:', err);
  }

  return {
    hasWindowCapacitor,
    isNative,
    platform,
    isBrowserPluginAvailable,
    isAppPluginAvailable,
    isSecureContext: typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false,
    hasCryptoSubtle:
      typeof globalThis !== 'undefined' && Boolean(globalThis.crypto?.subtle),
    origin: typeof window !== 'undefined' ? window.location.origin : '',
  };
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

export interface OpenNativeAuthBrowserResult {
  ok: boolean;
  error?: string;
  stage?: 'validate_url' | 'plugin_check' | 'browser_open' | 'timeout';
  timedOut?: boolean;
}

const BROWSER_OPEN_TIMEOUT_MS = 8000;

export async function openNativeAuthBrowser(url: string): Promise<OpenNativeAuthBrowserResult> {
  const diag = getNativeAuthDiagnostics();
  console.log('[SPARK Google Auth] openNativeAuthBrowser() entered', {
    isNative: diag.isNative,
    platform: diag.platform,
    isBrowserPluginAvailable: diag.isBrowserPluginAvailable,
    hasUrl: Boolean(url),
  });

  if (!url || !/^https:\/\//i.test(url)) {
    const msg = 'Unable to open Google sign-in: invalid authorization URL (must be https).';
    console.error('[SPARK Google Auth] Invalid auth URL', { hasUrl: Boolean(url) });
    return { ok: false, stage: 'validate_url', error: msg };
  }

  try {
    const parsedHost = new URL(url).host;
    console.log('[SPARK Google Auth] Valid authorization URL host:', parsedHost);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Malformed authorization URL.';
    console.error('[SPARK Google Auth] URL parse error:', err);
    return { ok: false, stage: 'validate_url', error: `Invalid Google sign-in URL: ${msg}` };
  }

  if (!diag.isBrowserPluginAvailable) {
    const msg =
      'Google sign-in browser plugin (@capacitor/browser) is not registered in this Android build. Please rebuild and sync the APK.';
    console.error('[SPARK Google Auth] Browser plugin unavailable', diag);
    return { ok: false, stage: 'plugin_check', error: msg };
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  try {
    console.log('[SPARK Google Auth] Invoking Capacitor Browser.open()...');
    const openPromise = Browser.open({
      url,
      toolbarColor: '#000000',
    }).then(
      () => ({ status: 'resolved' as const }),
      (err: unknown) => ({ status: 'rejected' as const, err })
    );

    const timeoutPromise = new Promise<{ status: 'timeout' }>((resolve) => {
      timeoutHandle = globalThis.setTimeout(() => {
        resolve({ status: 'timeout' });
      }, BROWSER_OPEN_TIMEOUT_MS);
    });

    const outcome = await Promise.race([openPromise, timeoutPromise]);
    if (timeoutHandle !== null) {
      globalThis.clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }

    if (outcome.status === 'timeout') {
      const msg =
        'Chrome Custom Tab did not respond within 8 seconds. Please ensure Google Chrome is enabled and try again.';
      console.error('[SPARK Google Auth] Browser.open() timed out after', BROWSER_OPEN_TIMEOUT_MS, 'ms');
      return { ok: false, stage: 'timeout', timedOut: true, error: msg };
    }

    if (outcome.status === 'rejected') {
      throw outcome.err;
    }

    console.log('[SPARK Google Auth] Capacitor Browser.open() resolved successfully');
    return { ok: true };
  } catch (err) {
    if (timeoutHandle !== null) {
      globalThis.clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }
    const rawMsg =
      err instanceof Error && err.message
        ? err.message
        : typeof err === 'string'
        ? err
        : JSON.stringify(err);
    const msg = `Unable to open browser for Google sign-in: ${rawMsg || 'Unknown native plugin error.'}`;
    console.error('[SPARK Google Auth] Browser.open() rejected:', rawMsg, err);
    return { ok: false, stage: 'browser_open', error: msg };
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
