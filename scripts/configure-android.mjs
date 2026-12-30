import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = path.join(rootDir, 'android');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
const valuesDir = path.join(resDir, 'values');

const OAUTH_SCHEME = 'com.spark.app';
const OAUTH_HOST = 'auth';
const OAUTH_PATH = '/callback';

const REQUIRED_PERMISSIONS = [
  '<uses-permission android:name="android.permission.INTERNET" />',
  '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
  '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
  '<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
  '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
  '<uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED" />',
  '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
];

const OAUTH_INTENT_FILTER = `            <intent-filter android:autoVerify="false">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data
                    android:scheme="${OAUTH_SCHEME}"
                    android:host="${OAUTH_HOST}"
                    android:pathPrefix="${OAUTH_PATH}" />
            </intent-filter>`;

const CUSTOM_SHARE_INTENT_FILTER = `            <intent-filter android:autoVerify="false">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data
                    android:scheme="${OAUTH_SCHEME}"
                    android:host="video" />
                <data
                    android:scheme="${OAUTH_SCHEME}"
                    android:host="v" />
            </intent-filter>`;

const HARDWARE_FEATURES = [
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
  '<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />',
  '<uses-feature android:name="android.hardware.microphone" android:required="false" />',
];

export function resolveProductionHttpsHost() {
  const candidates = [
    process.env.CAPACITOR_SERVER_URL,
    process.env.VITE_APP_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${String(process.env.VERCEL_PROJECT_PRODUCTION_URL).replace(/^https?:\/\//, '')}`
      : undefined,
    process.env.APP_URL,
  ];
  for (const candidate of candidates) {
    const raw = String(candidate || '').trim().replace(/\/+$/, '');
    if (!raw || raw === 'MY_APP_URL') continue;
    try {
      const parsed = new URL(raw);
      if (
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        parsed.hostname.startsWith('ais-dev-')
      ) {
        continue;
      }
      if (parsed.protocol === 'https:' && parsed.hostname) {
        return parsed.hostname;
      }
    } catch {
      // Ignore malformed env values
    }
  }
  return undefined;
}

function buildShareAppLinksFilter(httpsHost) {
  return `            <!-- SPARK_SHARE_APPLINKS_START -->
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data
                    android:scheme="https"
                    android:host="${httpsHost}"
                    android:pathPrefix="/video/" />
                <data
                    android:scheme="https"
                    android:host="${httpsHost}"
                    android:pathPrefix="/v/" />
            </intent-filter>
            <!-- SPARK_SHARE_APPLINKS_END -->`;
}

export function patchAndroidManifestContent(xml, options = {}) {
  let next = xml;
  const httpsHost =
    typeof options.httpsHost === 'string'
      ? options.httpsHost.trim() || undefined
      : resolveProductionHttpsHost();

  // Remove any previously injected managed HTTPS share App Links block so re-runs stay idempotent
  next = next.replace(/\s*<!-- SPARK_SHARE_APPLINKS_START -->[\s\S]*?<!-- SPARK_SHARE_APPLINKS_END -->/g, '');

  // Enforce secure cleartext=false on <application ...>
  if (/<application\b[^>]*android:usesCleartextTraffic="/.test(next)) {
    next = next.replace(/android:usesCleartextTraffic="[^"]*"/, 'android:usesCleartextTraffic="false"');
  } else {
    next = next.replace(/<application\b/, '<application\n        android:usesCleartextTraffic="false"');
  }

  // Enforce android:launchMode="singleTask" on MainActivity so OAuth & share redirects reuse the app task
  if (/android:name="\.MainActivity"/.test(next)) {
    next = next.replace(
      /(<activity\b[^>]*android:name="\.MainActivity"[^>]*)(>)/,
      (match, opening, close) => {
        if (/android:launchMode="/.test(opening)) {
          return `${opening.replace(/android:launchMode="[^"]*"/, 'android:launchMode="singleTask"')}${close}`;
        }
        return `${opening}\n            android:launchMode="singleTask"${close}`;
      }
    );
  }

  // Inject OAuth deep-link intent filter if not already present inside MainActivity
  if (!next.includes(`android:host="${OAUTH_HOST}"`)) {
    next = next.replace(
      /(<activity\b[^>]*android:name="\.MainActivity"[^>]*>(?:(?!<\/activity>)[\s\S])*?)(<\/activity>)/,
      `$1\n${OAUTH_INTENT_FILTER}\n        $2`
    );
  }

  // Inject custom-scheme share deep links (com.spark.app://video/<id> and com.spark.app://v/<id>)
  if (!next.includes('android:host="video"')) {
    next = next.replace(
      /(<activity\b[^>]*android:name="\.MainActivity"[^>]*>(?:(?!<\/activity>)[\s\S])*?)(<\/activity>)/,
      `$1\n${CUSTOM_SHARE_INTENT_FILTER}\n        $2`
    );
  }

  // Inject verified HTTPS App Links for /video/* and /v/* only when a valid production hostname is set
  if (httpsHost) {
    const shareAppLinks = buildShareAppLinksFilter(httpsHost);
    next = next.replace(
      /(<activity\b[^>]*android:name="\.MainActivity"[^>]*>(?:(?!<\/activity>)[\s\S])*?)(<\/activity>)/,
      `$1\n${shareAppLinks}\n        $2`
    );
  }

  // Inject required permissions safely before </manifest>
  for (const permTag of REQUIRED_PERMISSIONS) {
    const nameMatch = permTag.match(/android:name="([^"]+)"/);
    if (!nameMatch) continue;
    const permName = nameMatch[1];
    if (!next.includes(`android:name="${permName}"`)) {
      next = next.replace('</manifest>', `    ${permTag}\n</manifest>`);
    }
  }

  // Mark camera/mic optional so devices without autofocus still install SPARK
  for (const featTag of HARDWARE_FEATURES) {
    const nameMatch = featTag.match(/android:name="([^"]+)"/);
    if (!nameMatch) continue;
    const featName = nameMatch[1];
    if (!next.includes(`android:name="${featName}"`)) {
      next = next.replace('</manifest>', `    ${featTag}\n</manifest>`);
    }
  }

  return next;
}

function writeDarkColorsAndStyles() {
  fs.mkdirSync(valuesDir, { recursive: true });
  const colorsPath = path.join(valuesDir, 'colors.xml');
  const colorsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="colorPrimary">#7C3AED</color>
    <color name="colorPrimaryDark">#000000</color>
    <color name="colorAccent">#7C3AED</color>
    <color name="sparkBackground">#000000</color>
</resources>
`;
  fs.writeFileSync(colorsPath, colorsXml, 'utf8');

  const stylesPath = path.join(valuesDir, 'styles.xml');
  if (fs.existsSync(stylesPath)) {
    let styles = fs.readFileSync(stylesPath, 'utf8');
    // Avoid DayNight auto-inversion/ForceDark turning white buttons gray on Android OEM Dark Mode
    styles = styles.replace(
      /parent="Theme\.AppCompat\.DayNight\.NoActionBar"/g,
      'parent="Theme.AppCompat.NoActionBar"'
    );
    if (!styles.includes('android:statusBarColor')) {
      styles = styles.replace(
        /<style name="AppTheme\.NoActionBar"[^>]*>/,
        (tag) =>
          `${tag}\n        <item name="android:statusBarColor">#000000</item>\n        <item name="android:navigationBarColor">#000000</item>\n        <item name="android:windowBackground">#000000</item>`
      );
    }
    fs.writeFileSync(stylesPath, styles, 'utf8');
  }
}

function configureMainActivityWebView() {
  const mainActivityPath = path.join(
    androidDir,
    'app',
    'src',
    'main',
    'java',
    'com',
    'spark',
    'app',
    'MainActivity.java'
  );
  if (!fs.existsSync(mainActivityPath)) {
    console.warn('[configure-android] MainActivity.java not found; skipping WebView dark-mode opt-out.');
    return;
  }

  const desiredMainActivity = `package com.spark.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    private static final long[] RETRY_BACKOFF_MS = new long[] { 2000L, 5000L, 10000L, 20000L };
    private static final long SLOW_LOAD_WATCHDOG_MS = 35000L;
    private static final String CACHE_PREFS_NAME = "spark_webview_cache_state";
    private static final String KEY_LAST_VERSION_CODE = "last_version_code";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private FrameLayout loadingOverlay;
    private int retryAttemptIndex = 0;
    private boolean mainFrameErrorOccurred = false;
    private boolean awaitingNetworkRecovery = false;
    private Runnable pendingRetryRunnable;
    private Runnable slowLoadWatchdogRunnable;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(DeviceMediaPlugin.class);
        super.onCreate(savedInstanceState);
        try {
            final Bridge bridge = getBridge();
            final WebView webView = bridge != null ? bridge.getWebView() : null;
            if (webView != null) {
                configureWebSettings(webView);
                clearStaleCacheOnAppUpgrade(webView);
                installLoadingOverlay(webView);
                bridge.setWebViewClient(new SparkWebViewClient(bridge));
                registerConnectivityRecovery(webView);
                scheduleSlowLoadWatchdog(webView);
            }
        } catch (Exception ignored) {
            // Preserve startup even if OEM WebView omits optional settings
        }
    }

    private void configureWebSettings(WebView webView) {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            settings.setAlgorithmicDarkeningAllowed(false);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }
    }

    private void clearStaleCacheOnAppUpgrade(WebView webView) {
        try {
            PackageInfo pkgInfo = getPackageManager().getPackageInfo(getPackageName(), 0);
            long currentCode =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? pkgInfo.getLongVersionCode()
                    : pkgInfo.versionCode;
            SharedPreferences prefs = getSharedPreferences(CACHE_PREFS_NAME, Context.MODE_PRIVATE);
            long previousCode = prefs.getLong(KEY_LAST_VERSION_CODE, -1L);
            if (previousCode != currentCode) {
                // Clear stale HTTP disk cache on APK update without clearing localStorage auth session
                webView.clearCache(true);
                prefs.edit().putLong(KEY_LAST_VERSION_CODE, currentCode).apply();
            }
        } catch (Exception ignored) {
            // Ignore package lookup issues
        }
    }

    private void installLoadingOverlay(WebView webView) {
        if (!(webView.getParent() instanceof ViewGroup)) {
            return;
        }
        ViewGroup parent = (ViewGroup) webView.getParent();
        loadingOverlay = new FrameLayout(this);
        loadingOverlay.setBackgroundColor(Color.BLACK);
        loadingOverlay.setClickable(false);
        loadingOverlay.setFocusable(false);

        LinearLayout centerBox = new LinearLayout(this);
        centerBox.setOrientation(LinearLayout.VERTICAL);
        centerBox.setGravity(Gravity.CENTER);

        ImageView logo = new ImageView(this);
        int iconSizePx = Math.round(96f * getResources().getDisplayMetrics().density);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(iconSizePx, iconSizePx);
        logo.setLayoutParams(logoParams);
        logo.setImageResource(R.mipmap.ic_launcher);
        logo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        centerBox.addView(logo);

        ProgressBar spinner = new ProgressBar(this, null, android.R.attr.progressBarStyleSmall);
        int spinnerMarginPx = Math.round(20f * getResources().getDisplayMetrics().density);
        LinearLayout.LayoutParams spinnerParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        spinnerParams.topMargin = spinnerMarginPx;
        spinner.setLayoutParams(spinnerParams);
        spinner.setIndeterminateTintList(ColorStateList.valueOf(Color.parseColor("#7C3AED")));
        centerBox.addView(spinner);

        FrameLayout.LayoutParams centerParams = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.CENTER
        );
        loadingOverlay.addView(centerBox, centerParams);
        loadingOverlay.setVisibility(View.VISIBLE);

        parent.addView(
            loadingOverlay,
            new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );
    }

    private void showLoadingOverlay() {
        mainHandler.post(() -> {
            if (loadingOverlay != null) {
                loadingOverlay.setVisibility(View.VISIBLE);
            }
        });
    }

    private void hideLoadingOverlay() {
        mainHandler.post(() -> {
            if (loadingOverlay != null) {
                loadingOverlay.setVisibility(View.GONE);
            }
        });
    }

    private String resolveAppEntryUrl() {
        Bridge bridge = getBridge();
        if (bridge != null && bridge.getAppUrl() != null && !bridge.getAppUrl().isEmpty()) {
            return bridge.getAppUrl();
        }
        return "https://localhost";
    }

    private void cancelPendingRetry() {
        if (pendingRetryRunnable != null) {
            mainHandler.removeCallbacks(pendingRetryRunnable);
            pendingRetryRunnable = null;
        }
    }

    private void cancelSlowLoadWatchdog() {
        if (slowLoadWatchdogRunnable != null) {
            mainHandler.removeCallbacks(slowLoadWatchdogRunnable);
            slowLoadWatchdogRunnable = null;
        }
    }

    private void scheduleSlowLoadWatchdog(WebView webView) {
        cancelSlowLoadWatchdog();
        slowLoadWatchdogRunnable = () -> {
            if (isFinishing() || isDestroyed()) return;
            if (webView.getProgress() < 100 || mainFrameErrorOccurred) {
                scheduleSilentRetry(webView);
            }
        };
        mainHandler.postDelayed(slowLoadWatchdogRunnable, SLOW_LOAD_WATCHDOG_MS);
    }

    private void scheduleSilentRetry(WebView webView) {
        awaitingNetworkRecovery = true;
        showLoadingOverlay();
        cancelPendingRetry();

        long delayMs = RETRY_BACKOFF_MS[Math.min(retryAttemptIndex, RETRY_BACKOFF_MS.length - 1)];
        retryAttemptIndex = Math.min(retryAttemptIndex + 1, RETRY_BACKOFF_MS.length - 1);

        pendingRetryRunnable = () -> {
            pendingRetryRunnable = null;
            if (isFinishing() || isDestroyed()) return;
            mainFrameErrorOccurred = false;
            scheduleSlowLoadWatchdog(webView);
            webView.loadUrl(resolveAppEntryUrl());
        };
        mainHandler.postDelayed(pendingRetryRunnable, delayMs);
    }

    private void registerConnectivityRecovery(WebView webView) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    mainHandler.post(() -> {
                        if (isFinishing() || isDestroyed() || !awaitingNetworkRecovery) return;
                        cancelPendingRetry();
                        retryAttemptIndex = 0;
                        mainFrameErrorOccurred = false;
                        scheduleSlowLoadWatchdog(webView);
                        webView.loadUrl(resolveAppEntryUrl());
                    });
                }
            };
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
        } catch (Exception ignored) {
            // Ignore on devices restricting background network callbacks
        }
    }

    @Override
    public void onDestroy() {
        cancelPendingRetry();
        cancelSlowLoadWatchdog();
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {
                // Already unregistered
            }
            networkCallback = null;
        }
        super.onDestroy();
    }

    private final class SparkWebViewClient extends BridgeWebViewClient {
        SparkWebViewClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            mainFrameErrorOccurred = false;
            scheduleSlowLoadWatchdog(view);
            super.onPageStarted(view, url, favicon);
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request != null && request.isForMainFrame()) {
                mainFrameErrorOccurred = true;
                scheduleSilentRetry(view);
                return;
            }
            super.onReceivedError(view, request, error);
        }

        @Override
        public void onReceivedHttpError(
            WebView view,
            WebResourceRequest request,
            WebResourceResponse errorResponse
        ) {
            if (request != null && request.isForMainFrame() && errorResponse != null && errorResponse.getStatusCode() >= 500) {
                mainFrameErrorOccurred = true;
                scheduleSilentRetry(view);
                return;
            }
            super.onReceivedHttpError(view, request, errorResponse);
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            if (
                !mainFrameErrorOccurred &&
                view != null &&
                view.getProgress() == 100 &&
                url != null &&
                !"about:blank".equals(url) &&
                !url.startsWith("data:")
            ) {
                awaitingNetworkRecovery = false;
                retryAttemptIndex = 0;
                cancelPendingRetry();
                cancelSlowLoadWatchdog();
                hideLoadingOverlay();
            }
        }
    }
}
`;
  fs.writeFileSync(mainActivityPath, desiredMainActivity, 'utf8');
}

function copyIconsAndSplash() {
  const icon512 = path.join(rootDir, 'public', 'icon-512.png');
  const icon192 = path.join(rootDir, 'public', 'icon-192.png');
  const maskable512 = path.join(rootDir, 'public', 'pwa-maskable-512x512.png');
  const bestRound = fs.existsSync(icon512) ? icon512 : icon192;
  const bestFg = fs.existsSync(maskable512) ? maskable512 : bestRound;

  if (!fs.existsSync(bestRound)) {
    console.warn('[configure-android] public/icon-512.png not found; keeping default Capacitor icon.');
    return;
  }

  const mipmapDirs = [
    'mipmap-mdpi',
    'mipmap-hdpi',
    'mipmap-xhdpi',
    'mipmap-xxhdpi',
    'mipmap-xxxhdpi',
  ];
  for (const dir of mipmapDirs) {
    const targetDir = path.join(resDir, dir);
    if (!fs.existsSync(targetDir)) continue;
    fs.copyFileSync(bestRound, path.join(targetDir, 'ic_launcher.png'));
    fs.copyFileSync(bestRound, path.join(targetDir, 'ic_launcher_round.png'));
    if (fs.existsSync(bestFg)) {
      fs.copyFileSync(bestFg, path.join(targetDir, 'ic_launcher_foreground.png'));
    }
  }

  const drawableDir = path.join(resDir, 'drawable');
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.copyFileSync(bestRound, path.join(drawableDir, 'splash.png'));

  const splashDirs = [
    'drawable-port-mdpi',
    'drawable-port-hdpi',
    'drawable-port-xhdpi',
    'drawable-port-xxhdpi',
    'drawable-port-xxxhdpi',
    'drawable-land-mdpi',
    'drawable-land-hdpi',
    'drawable-land-xhdpi',
    'drawable-land-xxhdpi',
    'drawable-land-xxxhdpi',
  ];
  for (const dir of splashDirs) {
    const targetDir = path.join(resDir, dir);
    if (!fs.existsSync(targetDir)) continue;
    fs.copyFileSync(bestRound, path.join(targetDir, 'splash.png'));
  }

  const launcherBgPath = path.join(valuesDir, 'ic_launcher_background.xml');
  fs.writeFileSync(
    launcherBgPath,
    `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#000000</color>
</resources>
`,
    'utf8'
  );
}

export function patchBrowserPluginRaceCondition(javaSource) {
  const buggyBlock = `        getContext().startActivity(intent);

        Integer finalToolbarColor = toolbarColor;
        setBrowserControllerListener((activity) -> {
            try {
                activity.open(implementation, url, finalToolbarColor);
                browserControllerActivityInstance = activity;
                call.resolve();
            } catch (ActivityNotFoundException ex) {
                Logger.error(getLogTag(), ex.getLocalizedMessage(), null);
                call.reject("Unable to display URL");
            }
        });`;

  const fixedBlock = `        Integer finalToolbarColor = toolbarColor;
        setBrowserControllerListener((activity) -> {
            try {
                activity.open(implementation, url, finalToolbarColor);
                browserControllerActivityInstance = activity;
                call.resolve();
            } catch (ActivityNotFoundException ex) {
                Logger.error(getLogTag(), ex.getLocalizedMessage(), null);
                call.reject("Unable to display URL");
            } catch (Exception ex) {
                Logger.error(getLogTag(), ex.getLocalizedMessage(), null);
                call.reject("Unable to display URL: " + ex.getLocalizedMessage());
            }
        });

        try {
            getContext().startActivity(intent);
        } catch (Exception ex) {
            setBrowserControllerListener(null);
            Logger.error(getLogTag(), ex.getLocalizedMessage(), null);
            call.reject("Unable to launch browser activity: " + ex.getLocalizedMessage());
        }`;

  if (javaSource.includes(buggyBlock)) {
    return javaSource.replace(buggyBlock, fixedBlock);
  }
  return javaSource;
}

function applyBrowserPluginPatch() {
  const browserPluginPath = path.join(
    rootDir,
    'node_modules',
    '@capacitor',
    'browser',
    'android',
    'src',
    'main',
    'java',
    'com',
    'capacitorjs',
    'plugins',
    'browser',
    'BrowserPlugin.java'
  );
  if (!fs.existsSync(browserPluginPath)) {
    console.warn('[configure-android] BrowserPlugin.java not found; skipping race-condition patch.');
    return;
  }
  const raw = fs.readFileSync(browserPluginPath, 'utf8');
  const next = patchBrowserPluginRaceCondition(raw);
  if (next !== raw) {
    fs.writeFileSync(browserPluginPath, next, 'utf8');
    console.log('[configure-android] Patched BrowserPlugin.java to register controller listener before startActivity().');
  } else {
    console.log('[configure-android] BrowserPlugin.java already patched or uses updated listener ordering.');
  }
}

function main() {
  if (!fs.existsSync(manifestPath)) {
    console.error(`[configure-android] AndroidManifest.xml not found at ${manifestPath}`);
    process.exit(1);
  }

  const rawManifest = fs.readFileSync(manifestPath, 'utf8');
  const patchedManifest = patchAndroidManifestContent(rawManifest);
  fs.writeFileSync(manifestPath, patchedManifest, 'utf8');

  writeDarkColorsAndStyles();
  configureMainActivityWebView();
  copyIconsAndSplash();
  applyBrowserPluginPatch();

  console.log('[configure-android] Successfully configured AndroidManifest.xml, deep links, permissions, theme colors, MainActivity WebView, app icons, and BrowserPlugin.');
}

// Run when executed directly from CLI
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main();
}
