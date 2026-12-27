import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ConnectionWeakToast } from './components/ConnectionWeakToast.tsx';
import { reportConnectionWeak } from './lib/friendlyErrors.ts';
import { initNativeSystemUi, isNativeCapacitor } from './lib/nativePlatform.ts';

class SparkErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[SPARK Render Error]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh w-full bg-black text-white flex flex-col items-center justify-center px-6 text-center gap-4">
          <p className="text-sm font-semibold text-zinc-200">
            Connection weak. Please tap below to refresh Spark.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-5 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold transition-colors"
          >
            Refresh Spark
          </button>
        </div>
      );
    }
    return this.props.children;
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
