import React, { useEffect } from 'react';
import { SPARK_LOGO } from '../data/seedData';

interface SplashScreenProps {
  onFinish: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onFinish }) => {
  useEffect(() => {
    const timer = setTimeout(() => {
      onFinish();
    }, 1250);
    return () => clearTimeout(timer);
  }, [onFinish]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black text-white px-6">
      <div className="flex flex-col items-center gap-5 animate-fade-in">
        <div className="relative h-24 w-24 rounded-3xl overflow-hidden border border-[#7C3AED]/40 shadow-2xl shadow-[#7C3AED]/30 bg-zinc-950">
          <img
            src={SPARK_LOGO}
            alt="SPARK logo"
            className="h-full w-full object-cover"
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="text-center">
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-white">
            SPARK
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Watch · Go Live · BUSINESS Free
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onFinish}
        className="mt-12 min-h-[44px] px-5 py-2 text-xs font-medium text-zinc-400 hover:text-white transition-colors"
      >
        Tap to continue
      </button>
    </div>
  );
};
