import React, { useState } from 'react';
import { AlertCircle, Bell, Loader2, X } from 'lucide-react';
import { getPushEnvironmentStatus } from '../lib/pushNotifications';
import { isTechnicalErrorMessage, reportConnectionWeak } from '../lib/friendlyErrors';

interface PushPromptModalProps {
  onAllow: () => Promise<{ ok: boolean; error?: string; warning?: string }>;
  onSkip: () => void;
}

export const PushPromptModal: React.FC<PushPromptModalProps> = ({
  onAllow,
  onSkip,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const env = getPushEnvironmentStatus();

  const handleAllow = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await onAllow();
      if (!res.ok) {
        reportConnectionWeak('Push prompt', res.error);
        return;
      }
      if (res.warning) {
        if (isTechnicalErrorMessage(res.warning)) {
          reportConnectionWeak('Push prompt', res.warning);
        } else {
          setError(res.warning);
        }
        return;
      }
    } catch (err) {
      reportConnectionWeak('Push prompt', err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spark-push-prompt-title"
    >
      <div className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-6 shadow-2xl space-y-5 relative">
        <button
          type="button"
          onClick={onSkip}
          aria-label="Skip notifications prompt"
          className="absolute top-4 right-4 h-9 w-9 rounded-full bg-zinc-900 text-zinc-400 hover:text-white flex items-center justify-center"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="h-14 w-14 rounded-2xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center text-[#C4B5FD]">
          <Bell className="h-7 w-7" />
        </div>

        <div className="space-y-2">
          <h2
            id="spark-push-prompt-title"
            className="text-lg font-extrabold text-white tracking-tight"
          >
            Allow Spark to send you notifications
          </h2>
          <p className="text-sm text-zinc-400 leading-relaxed">
            Get alerts when creators you follow post or repost videos, or when someone
            likes, comments, replies, follows you, sends a message, or goes live.
          </p>
        </div>

        {!env.supported && env.reason && !error && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-200 leading-relaxed">{env.reason}</p>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 p-3 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
            <p className="text-xs text-zinc-200 leading-relaxed">{error}</p>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAllow()}
            className="w-full min-h-[48px] rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Enabling...
              </>
            ) : (
              'Allow'
            )}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onSkip}
            className="w-full min-h-[46px] rounded-2xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 text-sm font-semibold transition-colors"
          >
            {error ? 'Close (Ask later in Settings)' : 'Skip'}
          </button>
        </div>

        <p className="text-[11px] text-zinc-500 text-center">
          If you skip, we won&apos;t ask again. You can change this anytime in Profile &rarr; Settings &rarr; Notifications.
        </p>
      </div>
    </div>
  );
};
