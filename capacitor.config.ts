import type { CapacitorConfig } from '@capacitor/cli';

function resolveProductionServerUrl(): string | undefined {
  const candidates = [
    process.env.CAPACITOR_SERVER_URL,
    process.env.VITE_APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/^https?:\/\//, '')}`
      : undefined,
    process.env.APP_URL,
  ];
  for (const candidate of candidates) {
    const raw = (candidate || '').trim().replace(/\/+$/, '');
    if (!raw || raw === 'MY_APP_URL') continue;
    try {
      const parsed = new URL(raw);
      // Never embed ephemeral local/dev preview hostnames inside shipped APKs
      if (
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname.startsWith('ais-dev-')
      ) {
        continue;
      }
      if (parsed.protocol === 'https:') {
        return raw;
      }
    } catch {
      // Ignore malformed env values
    }
  }
  return undefined;
}

const productionServerUrl = resolveProductionServerUrl();
const productionHost = productionServerUrl ? new URL(productionServerUrl).hostname : undefined;

const allowNavigationHosts = Array.from(
  new Set([
    ...(productionHost ? [productionHost] : []),
    '*.vercel.app',
    '*.supabase.co',
    '*.cloudinary.com',
    'res.cloudinary.com',
    '*.audius.co',
  ])
);

const config: CapacitorConfig = {
  appId: 'com.spark.app',
  appName: 'Spark',
  webDir: 'dist',
  backgroundColor: '#000000',
  server: {
    androidScheme: 'https',
    cleartext: false,
    ...(productionServerUrl ? { url: productionServerUrl } : {}),
    allowNavigation: allowNavigationHosts,
  },
  android: {
    allowMixedContent: true,
    resolveServiceWorkerRequests: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#000000',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_INSIDE',
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#000000',
      overlaysWebView: false,
    },
    Browser: {
      // Uses Chrome Custom Tabs on Android for Google OAuth compliance
    },
  },
};

export default config;
