import React, { useId } from 'react';

interface VerifiedBadgeProps {
  followersCount: number;
  size?: 'sm' | 'md';
  isVerified?: boolean;
}

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  followersCount,
  size = 'sm',
  isVerified,
}) => {
  const gradientId = useId();
  const isGold = followersCount >= 1_000_000;
  if (isVerified === false && !isGold) {
    return null;
  }
  const dim = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';

  return (
    <span
      title={
        isGold
          ? 'Gold Verified (1M+ Followers)'
          : 'Blue Verified Account'
      }
      aria-label={
        isGold
          ? 'Gold Verified Account'
          : 'Blue Verified Account'
      }
      className={`inline-flex items-center justify-center shrink-0 ${dim}`}
    >
      {isGold ? (
        <svg viewBox="0 0 24 24" className="h-full w-full drop-shadow-sm">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="55%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="10.5" fill={`url(#${gradientId})`} />
          <path
            d="M7.8 12.3l2.8 2.8 5.7-5.8"
            fill="none"
            stroke="#18181B"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-full w-full drop-shadow-sm">
          <circle cx="12" cy="12" r="10.5" fill="#1D9BF0" />
          <path
            d="M7.8 12.3l2.8 2.8 5.7-5.8"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );
};
