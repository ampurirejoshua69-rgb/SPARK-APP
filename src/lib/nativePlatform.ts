import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

export const SPARK_APP_ID = 'com.spark.app';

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
