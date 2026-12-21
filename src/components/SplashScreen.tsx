import React, { useEffect } from 'react';
import { SPARK_LOGO } from '../data/seedData';

interface SplashScreenProps {
  onFinish: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onFinish }) => {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      onFinish();
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [onFinish]);

  return (
    <div
      onClick={onFinish}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black"
    >
      <div className="h-44 w-44 sm:h-56 sm:w-56 rounded-[38px] overflow-hidden bg-black animate-fade-in">
        <img
          src={SPARK_LOGO}
          alt="SPARK"
          className="h-full w-full object-cover scale-[1.03]"
          referrerPolicy="no-referrer"
        />
      </div>
    </div>
  );
};
