package com.spark.app;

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
