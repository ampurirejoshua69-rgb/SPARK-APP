import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ConnectionWeakToast } from './components/ConnectionWeakToast.tsx';
import { SPARK_LOGO } from './data/seedData.ts';
import { reportConnectionWeak } from './lib/friendlyErrors.ts';
import { initNativeSystemUi, isNativeCapacitor } from './lib/nativePlatform.ts';

const LAST_CRASH_STORAGE_KEY = 'spark_last_crash_v1';

class SparkErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; retryKey: number; errorSummary: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, retryKey: 0, errorSummary: '' };
  }

  static getDerivedStateFromError(error: Error): { hasError: boolean; errorSummary: string } {
    return {
      hasError: true,
      errorSummary: String(error?.message || '').slice(0, 140),
    };
  }

  private hasAutoHealed = false;

  private clearCorruptFeedCache = () => {
    try {
      // Clear only cached feed/UI snapshots; preserve auth session in Capacitor Preferences & Supabase
      window.localStorage.removeItem('spark_cached_feed_v1');
      window.localStorage.removeItem('spark_app_state_v1');
    } catch {
      // Ignore storage errors cleanly
    }
  };

  private handleManualRetry = () => {
    this.setState((prev) => ({
      hasError: false,
      retryKey: prev.retryKey + 1,
      errorSummary: '',
    }));
  };

  private handleResetCacheAndRetry = () => {
    this.clearCorruptFeedCache();
    this.handleManualRetry();
  };

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const msg = String(error?.message || error || 'Unknown error');
    console.error('[SPARK Render Error]', error, info.componentStack);
    try {
      window.localStorage.setItem(
        LAST_CRASH_STORAGE_KEY,
        JSON.stringify({
          message: msg.slice(0, 400),
          stack: String(error?.stack || '').slice(0, 800),
          componentStack: String(info?.componentStack || '').slice(0, 600),
          at: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore storage errors cleanly
    }

    if (
      !this.hasAutoHealed &&
      /reading '(videos|users|map|filter|some|find)'/i.test(msg)
    ) {
      this.hasAutoHealed = true;
      this.clearCorruptFeedCache();
      window.setTimeout(() => {
        this.handleManualRetry();
      }, 60);
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="relative min-h-dvh w-full bg-black overflow-hidden flex flex-col items-center justify-center px-6 text-center">
          <div className="h-28 w-28 rounded-[26px] overflow-hidden bg-zinc-950 flex items-center justify-center">
            <img
              src={SPARK_LOGO}
              alt="SPARK"
              className="h-full w-full object-cover scale-[1.03]"
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
          </div>
          <p className="mt-5 text-sm font-semibold text-zinc-200">
            Something interrupted Spark
          </p>
          <div className="mt-5 flex flex-col items-center gap-2.5 w-full max-w-[220px]">
            <button
              type="button"
              onClick={this.handleManualRetry}
              className="w-full min-h-[44px] px-6 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-95 text-white text-sm font-semibold transition-all"
            >
              Open Spark
            </button>
            <button
              type="button"
              onClick={this.handleResetCacheAndRetry}
              className="w-full min-h-[38px] px-4 rounded-full bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-zinc-300 text-xs font-medium transition-all"
            >
              Refresh cached feed
            </button>
          </div>
          {this.state.errorSummary ? (
            <p className="mt-4 max-w-xs text-[11px] text-zinc-600 break-words">
              {this.state.errorSummary}
            </p>
          ) : null}
        </div>
      );
    }
    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    reportConnectionWeak('Unhandled promise rejection', event.reason, { silent: true });
    event.preventDefault();
  });
  window.addEventListener('error', (event) => {
    console.error('[SPARK Window Error]', event.error || event.message);
  });
  if (isNativeCapacitor()) {
    void initNativeSystemUi();
    // Ensure stale Service Worker shells/caches never intercept APK requests
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((reg) => reg.unregister())))
        .catch(() => {});
    }
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((key) => key !== 'spark-offline-videos-v1')
              .map((key) => caches.delete(key))
          )
        )
        .catch(() => {});
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <SparkErrorBoundary>
    <App />
    <ConnectionWeakToast />
  </SparkErrorBoundary>
);

if (
  typeof window !== 'undefined' &&
  !isNativeCapacitor() &&
  'serviceWorker' in navigator &&
  window.isSecureContext
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  });
}
