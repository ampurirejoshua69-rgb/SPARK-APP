import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

export const SPARK_APP_ID = 'com.spark.app';

declare const __SPARK_APP_VERSION__: string | undefined;

export function getWebAppVersion(): string {
  return (
    (typeof __SPARK_APP_VERSION__ !== 'undefined' && __SPARK_APP_VERSION__) ||
    '1.0.0'
  );
}

/**
 * Returns the installed app version identifier.
 * On native Android/iOS (Play Store / App Store builds), reads `versionName:versionCode`
 * via Capacitor App.getInfo() so any store update triggers a version change.
 * On web/PWA, returns the bundled app version string.
 */
export async function getInstalledAppVersion(): Promise<string> {
  if (isNativeCapacitor()) {
    try {
      const info = await Promise.race([
        App.getInfo(),
        new Promise<null>((resolve) => globalThis.setTimeout(() => resolve(null), 1500)),
      ]);
      if (info && (info.version || info.build)) {
        return `${String(info.version || '1.0').trim()}:${String(info.build || '1').trim()}`;
      }
    } catch {
      // Fall back to bundled web version if native info is unavailable
    }
  }
  return getWebAppVersion();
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
    return `${SPARK_APP_ID}://auth/callback`;
  }
  return typeof window !== 'undefined' ? window.location.origin : undefined;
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
