import React, { useEffect, useRef, useState } from 'react';
import { Wifi } from 'lucide-react';
import {
  CONNECTION_WEAK_EVENT,
  CONNECTION_WEAK_TOAST_MESSAGE,
} from '../lib/friendlyErrors';

export const ConnectionWeakToast: React.FC = () => {
  const [message, setMessage] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleToast = (ev: Event) => {
      const custom = ev as CustomEvent<string | undefined>;
      const nextMsg =
        typeof custom.detail === 'string' && custom.detail.trim()
          ? custom.detail.trim()
          : CONNECTION_WEAK_TOAST_MESSAGE;
      setMessage(nextMsg);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setMessage(null);
        timerRef.current = null;
      }, 3200);
    };
    window.addEventListener(CONNECTION_WEAK_EVENT, handleToast);
    return () => {
      window.removeEventListener(CONNECTION_WEAK_EVENT, handleToast);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-[200] max-w-[calc(100vw-32px)] px-4 py-2 rounded-full bg-zinc-900/95 backdrop-blur-md border border-white/15 text-zinc-100 text-xs font-semibold shadow-2xl flex items-center gap-2 pointer-events-none"
    >
      <Wifi className="h-3.5 w-3.5 text-amber-300 shrink-0" />
      <span className="whitespace-nowrap">{message}</span>
    </div>
  );
};
