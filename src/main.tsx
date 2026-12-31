import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ConnectionWeakToast } from './components/ConnectionWeakToast.tsx';
import { SPARK_LOGO } from './data/seedData.ts';
import { reportConnectionWeak } from './lib/friendlyErrors.ts';
import { initNativeSystemUi, isNativeCapacitor } from './lib/nativePlatform.ts';

const RECOVERY_BACKOFF_MS = [2000, 5000] as const;
const MAX_AUTO_RETRIES = RECOVERY_BACKOFF_MS.length;
const LAST_CRASH_STORAGE_KEY = 'spark_last_crash_v1';

class SparkErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; retryKey: number; retryCount: number; retriesExhausted: boolean }
> {
  private retryTimer: number | null = null;
  private onlineBound = false;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, retryKey: 0, retryCount: 0, retriesExhausted: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  private handleOnline = () => {
    if (this.state.hasError && !this.state.retriesExhausted) {
      this.attemptSilentRecovery();
    }
  };

  private attemptSilentRecovery = () => {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.setState((prev) => ({
      hasError: false,
      retryKey: prev.retryKey + 1,
      retryCount: prev.retryCount + 1,
      retriesExhausted: false,
    }));
  };

  private handleManualRetry = () => {
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.setState((prev) => ({
      hasError: false,
      retryKey: prev.retryKey + 1,
      retryCount: 0,
      retriesExhausted: false,
    }));
  };

  private scheduleSilentRecovery() {
    if (typeof window === 'undefined') return;
    if (this.state.retryCount >= MAX_AUTO_RETRIES) {
      this.setState({ retriesExhausted: true });
      return;
    }
    if (!this.onlineBound) {
      window.addEventListener('online', this.handleOnline);
      this.onlineBound = true;
    }
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
    }
    const delayMs =
      RECOVERY_BACKOFF_MS[Math.min(this.state.retryCount, RECOVERY_BACKOFF_MS.length - 1)];
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.attemptSilentRecovery();
    }, delayMs);
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[SPARK Render Error]', error, info.componentStack);
    try {
      window.localStorage.setItem(
        LAST_CRASH_STORAGE_KEY,
        JSON.stringify({
          message: String(error?.message || error || 'Unknown error').slice(0, 400),
          stack: String(error?.stack || '').slice(0, 800),
          componentStack: String(info?.componentStack || '').slice(0, 600),
          at: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore storage errors cleanly
    }
    this.scheduleSilentRecovery();
  }

  componentWillUnmount(): void {
    if (typeof window === 'undefined') return;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.onlineBound) {
      window.removeEventListener('online', this.handleOnline);
      this.onlineBound = false;
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="relative min-h-dvh w-full bg-black overflow-hidden flex flex-col items-center justify-center px-6">
          <div className="h-32 w-32 rounded-[28px] overflow-hidden bg-zinc-950 flex items-center justify-center">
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
          {this.state.retriesExhausted ? (
            <button
              type="button"
              onClick={this.handleManualRetry}
              className="mt-7 px-6 py-2.5 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-95 text-white text-sm font-semibold transition-all"
            >
              Try again
            </button>
          ) : (
            <div className="mt-6 h-1 w-24 rounded-full bg-zinc-900 overflow-hidden">
              <div className="h-full w-1/2 rounded-full bg-[#7C3AED] animate-pulse" />
            </div>
          )}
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
