import React from 'react';
import { Home, Sparkles } from 'lucide-react';

interface NotFoundPageProps {
  onGoHome: () => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onGoHome }) => {
  return (
    <div className="min-h-screen w-full bg-black text-white flex items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-8 text-center space-y-5 shadow-2xl">
        <div className="mx-auto h-14 w-14 rounded-2xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 flex items-center justify-center text-[#A78BFA]">
          <Sparkles className="h-7 w-7" />
        </div>

        <div className="space-y-1.5">
          <p className="font-mono text-sm font-bold text-[#A78BFA] tracking-wider">
            404
          </p>
          <h1 className="font-display text-2xl font-extrabold text-white">
            Page not found
          </h1>
          <p className="text-xs text-zinc-400 leading-relaxed">
            The page you&apos;re looking for doesn&apos;t exist or may have been moved.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoHome}
          className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
        >
          <Home className="h-4 w-4" />
          <span>Go home</span>
        </button>
      </div>
    </div>
  );
};
