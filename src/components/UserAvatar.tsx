import React, { useEffect, useState } from 'react';
import { stripSyntheticPhoneEmail } from '../lib/phoneAuth';

export function getUserInitials(name?: string | null, email?: string | null): string {
  const safeEmail = stripSyntheticPhoneEmail(email);
  const source = (name || '').trim() || (safeEmail ? safeEmail.split('@')[0].trim() : '');
  if (!source) return 'U';
  const cleaned = source.replace(/^@+/, '').trim();
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function resolveSupabaseDisplayName(
  user?: {
    email?: string | null;
    user_metadata?: Record<string, unknown> | null;
  } | null
): string {
  const meta = (user?.user_metadata || {}) as Record<string, unknown>;
  const fullName =
    typeof meta.full_name === 'string' ? meta.full_name.trim() : '';
  if (fullName) return fullName;
  const metaName = typeof meta.name === 'string' ? meta.name.trim() : '';
  if (metaName) return metaName;
  const displayName =
    typeof meta.display_name === 'string' ? meta.display_name.trim() : '';
  if (displayName) return displayName;
  const safeEmail = stripSyntheticPhoneEmail(user?.email);
  if (safeEmail && safeEmail.includes('@')) {
    const prefix = safeEmail.split('@')[0].trim();
    if (prefix) return prefix;
  }
  return 'User';
}

export function isGooglePhotoUrl(url?: string | null): boolean {
  const trimmed = (url || '').trim().toLowerCase();
  if (!trimmed) return false;
  return (
    trimmed.includes('googleusercontent.com') ||
    trimmed.includes('ggpht.com')
  );
}

export function resolveSupabaseAvatarUrl(
  user?: {
    user_metadata?: Record<string, unknown> | null;
  } | null
): string {
  const meta = (user?.user_metadata || {}) as Record<string, unknown>;
  // Never return Google photo metadata for business accounts
  if (meta.role === 'hirer') return '';
  if (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) {
    return meta.avatar_url.trim();
  }
  if (typeof meta.picture === 'string' && meta.picture.trim()) {
    return meta.picture.trim();
  }
  return '';
}

interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  email?: string | null;
  alt?: string;
  className?: string;
  textClassName?: string;
  hasActiveStatus?: boolean;
  onStatusClick?: () => void;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  email,
  alt,
  className = 'h-10 w-10 rounded-full object-cover',
  textClassName,
  hasActiveStatus = false,
  onStatusClick,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const trimmedSrc = (src || '').trim();

  useEffect(() => {
    setImgFailed(false);
  }, [trimmedSrc]);

  const statusRingClass = hasActiveStatus
    ? 'ring-[3px] ring-[#8000FF] ring-offset-2 ring-offset-black'
    : '';
  const combinedClassName = `${className} ${statusRingClass}${
    hasActiveStatus && onStatusClick ? ' cursor-pointer' : ''
  }`.trim();

  const wrapStatusClick = (node: React.ReactNode) => {
    if (!hasActiveStatus || !onStatusClick) return node;
    return (
      <span
        role="button"
        tabIndex={0}
        aria-label={`View ${name || 'user'} status videos`}
        onClick={(e) => {
          e.stopPropagation();
          onStatusClick();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onStatusClick();
          }
        }}
        className="inline-flex shrink-0 rounded-full cursor-pointer"
      >
        {node}
      </span>
    );
  };

  if (trimmedSrc && !imgFailed) {
    return wrapStatusClick(
      <img
        src={trimmedSrc}
        alt={alt || name || 'User avatar'}
        className={combinedClassName}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
      />
    );
  }

  const initials = getUserInitials(name, email);
  const isSmall =
    className.includes('h-5') ||
    className.includes('h-6') ||
    className.includes('h-7') ||
    className.includes('h-8');
  const isLarge =
    className.includes('h-20') ||
    className.includes('h-24') ||
    className.includes('h-28');
  const resolvedTextClass =
    textClassName || (isSmall ? 'text-[10px]' : isLarge ? 'text-2xl' : 'text-xs');

  return wrapStatusClick(
    <div
      role="img"
      aria-label={alt || name || 'User initials'}
      className={`${combinedClassName} flex items-center justify-center bg-[#7C3AED]/25 text-[#E9D5FF] font-bold select-none shrink-0 ${resolvedTextClass}`}
    >
      {initials}
    </div>
  );
};
