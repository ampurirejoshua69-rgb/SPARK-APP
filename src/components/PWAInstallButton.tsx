import React from 'react';
import { Download, Share, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  showIosHint?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact,
  showIosHint = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          void install();
        }}
        className={
          compact
            ? 'min-h-[38px] px-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors'
            : 'w-full min-h-[44px] px-3.5 rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 hover:bg-[#7C3AED]/25 text-[#C4B5FD] text-xs font-semibold flex items-center justify-center gap-2 transition-colors'
        }
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>Install Spark</span>
      </button>
    );
  }

  if (isIOS && showIosHint) {
    return (
      <div className="w-full rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-zinc-300">
        <Share className="h-4 w-4 text-[#A78BFA] shrink-0" />
        <span>Tap Share, then Add to Home Screen</span>
      </div>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-full bg-amber-500 text-black text-xs font-bold flex items-center gap-1.5 shadow-xl">
      <WifiOff className="h-3.5 w-3.5" />
      <span>Offline mode — cached data active</span>
    </div>
  );
};
