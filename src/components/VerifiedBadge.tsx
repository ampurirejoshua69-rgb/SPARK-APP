import React from 'react';

interface VerifiedBadgeProps {
  followersCount: number;
  size?: 'sm' | 'md';
  isVerified?: boolean;
  badgeColor?: string;
}

const SAFE_CSS_COLOR_RE =
  /^(#[0-9a-fA-F]{3,8}|rgb\([\d\s.,%]+\)|rgba\([\d\s.,%]+\)|hsl\([\d\s.,%]+\)|hsla\([\d\s.,%]+\)|var\(--[a-zA-Z0-9-]+\)|currentColor)$/;

export const VerifiedBadge: React.FC<VerifiedBadgeProps> = ({
  followersCount,
  size = 'sm',
  isVerified,
  badgeColor,
}) => {
  const isHighTier = followersCount >= 1_000_000;
  if (!isVerified && !isHighTier) {
    return null;
  }
  const dim = size === 'md' ? 'h-5 w-5' : 'h-4 w-4';
  const sanitizedColor =
    badgeColor && SAFE_CSS_COLOR_RE.test(badgeColor.trim())
      ? badgeColor.trim()
      : undefined;
  const resolvedFill =
    sanitizedColor ||
    (isHighTier
      ? 'var(--spark-verified-high-color)'
      : 'var(--spark-verified-color)');

  return (
    <span
      title={isHighTier ? 'Verified Creator (1M+ Followers)' : 'Verified Account'}
      aria-label={isHighTier ? 'Verified Creator Account' : 'Verified Account'}
      className={`inline-flex items-center justify-center shrink-0 text-white ${dim}`}
    >
      <svg viewBox="0 0 24 24" className="h-full w-full drop-shadow-sm">
        <circle cx="12" cy="12" r="10.5" fill={resolvedFill} />
        <path
          d="M7.8 12.3l2.8 2.8 5.7-5.8"
          fill="none"
          stroke="var(--spark-verified-check, currentColor)"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
};
