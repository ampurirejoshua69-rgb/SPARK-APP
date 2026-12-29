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

const HARDWARE_FEATURES = [
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
  '<uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />',
  '<uses-feature android:name="android.hardware.microphone" android:required="false" />',
];

export function patchAndroidManifestContent(xml) {
  let next = xml;

  // Enforce secure cleartext=false on <application ...>
  if (/<application\b[^>]*android:usesCleartextTraffic="/.test(next)) {
    next = next.replace(/android:usesCleartextTraffic="[^"]*"/, 'android:usesCleartextTraffic="false"');
  } else {
    next = next.replace(/<application\b/, '<application\n        android:usesCleartextTraffic="false"');
  }

  // Enforce android:launchMode="singleTask" on MainActivity so OAuth redirects reuse the app task
  if (/android:name="\.MainActivity"/.test(next)) {
    next = next.replace(
      /(<activity\b[\s\S]*?android:name="\.MainActivity"[\s\S]*?)(>)/,
      (match, opening, close) => {
        if (/android:launchMode="/.test(opening)) {
          return `${opening.replace(/android:launchMode="[^"]*"/, 'android:launchMode="singleTask"')}${close}`;
        }
        return `${opening}\n            android:launchMode="singleTask"${close}`;
      }
    );
  }

  // Inject OAuth deep-link intent filter if not already present
  if (!next.includes(`android:scheme="${OAUTH_SCHEME}"`)) {
    next = next.replace(
      /(<activity\b[\s\S]*?android:name="\.MainActivity"[\s\S]*?)(<\/activity>)/,
      `$1\n${OAUTH_INTENT_FILTER}\n        $2`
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

import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                WebSettings settings = webView.getSettings();
                settings.setMediaPlaybackRequiresUserGesture(false);
                settings.setDomStorageEnabled(true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    settings.setAlgorithmicDarkeningAllowed(false);
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    settings.setForceDark(WebSettings.FORCE_DARK_OFF);
                }
            }
        } catch (Exception ignored) {
            // Preserve startup even if OEM WebView omits optional settings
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
