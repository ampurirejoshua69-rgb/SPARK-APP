import React from 'react';
import { SPARK_DOWNLOAD_LOGO } from '../data/seedData';

interface SparkOutroOverlayProps {
  visible: boolean;
}

export const SparkOutroOverlay: React.FC<SparkOutroOverlayProps> = ({ visible }) => {
  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 z-25 bg-black flex flex-col items-center justify-center pointer-events-none animate-spark-outro-bg"
    >
      <div className="flex flex-col items-center gap-3 animate-spark-outro-pop">
        <img
          src={SPARK_DOWNLOAD_LOGO}
          alt="SPARK"
          className="w-28 h-28 sm:w-32 sm:h-32 rounded-3xl object-cover shadow-2xl shadow-[#7C3AED]/45 ring-1 ring-white/15"
        />
        <span className="font-display text-2xl sm:text-3xl font-black tracking-[0.18em] text-white drop-shadow">
          SPARK
        </span>
      </div>
    </div>
  );
};
