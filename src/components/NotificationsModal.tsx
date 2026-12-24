import React, { useState } from 'react';
import {
  AlertCircle,
  Bell,
  BellOff,
  Briefcase,
  CheckCheck,
  Coins,
  CornerDownRight,
  Gift,
  Heart,
  MessageCircle,
  MessageSquare,
  Radio,
  Sparkles,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { formatRelativeNotificationTime } from '../lib/supabase';
import { NotificationItem, NotificationPreferences, NotificationType, User } from '../types';

interface NotificationsModalProps {
  notifications: NotificationItem[];
  users?: User[];
  notificationPrefs?: NotificationPreferences;
  errorMessage?: string | null;
  onClose: () => void;
  onMarkAllRead: () => void;
  onClickNotification: (item: NotificationItem) => void;
  pushPermission?: NotificationPermission | 'unsupported';
  pushEnabling?: boolean;
  onEnablePush?: () => void;
}

export const badgeIconForType = (type: NotificationType) => {
  switch (type) {
    case 'like':
      return {
        bg: 'bg-rose-500',
        icon: <Heart className="h-2.5 w-2.5 text-white fill-white" />,
      };
    case 'comment':
      return {
        bg: 'bg-emerald-500',
        icon: <MessageSquare className="h-2.5 w-2.5 text-white" />,
      };
    case 'reply':
      return {
        bg: 'bg-sky-500',
        icon: <CornerDownRight className="h-2.5 w-2.5 text-white" />,
      };
    case 'follow':
    case 'follower':
      return {
        bg: 'bg-[#7C3AED]',
        icon: <UserPlus className="h-2.5 w-2.5 text-white" />,
      };
    case 'new_post':
      return {
        bg: 'bg-indigo-500',
        icon: <Video className="h-2.5 w-2.5 text-white" />,
      };
    case 'message':
      return {
        bg: 'bg-[#7C3AED]',
        icon: <MessageCircle className="h-2.5 w-2.5 text-white" />,
      };
    case 'enquiry':
      return {
        bg: 'bg-[#FF8A00]',
        icon: <Briefcase className="h-2.5 w-2.5 text-white" />,
      };
    case 'gift':
      return {
        bg: 'bg-amber-500',
        icon: <Gift className="h-2.5 w-2.5 text-white" />,
      };
    case 'live':
      return {
        bg: 'bg-red-600',
        icon: <Radio className="h-2.5 w-2.5 text-white" />,
      };
    case 'payment':
      return {
        bg: 'bg-emerald-600',
        icon: <Coins className="h-2.5 w-2.5 text-white" />,
      };
    case 'milestone':
    default:
      return {
        bg: 'bg-fuchsia-600',
        icon: <Sparkles className="h-2.5 w-2.5 text-white" />,
      };
  }
};

export const isNotificationAllowedByPrefs = (
  item: NotificationItem,
  prefs?: NotificationPreferences
): boolean => {
  if (!prefs) return true;
  if (prefs.masterEnabled === false) return false;
  switch (item.type) {
    case 'like':
      return prefs.likes !== false;
    case 'comment':
    case 'reply':
      return prefs.comments !== false;
    case 'follow':
    case 'follower':
      return prefs.followers !== false;
    case 'enquiry':
      return prefs.enquiries !== false;
    case 'message':
      return prefs.messages !== false;
    case 'gift':
      return prefs.gifts !== false;
    case 'live':
      return prefs.live !== false;
    case 'new_post':
      return prefs.followers !== false;
    case 'payment':
      return prefs.payments !== false;
    case 'milestone':
      return prefs.milestones !== false;
    default:
      return true;
  }
};

export function resolveNotificationActor(
  item: NotificationItem,
  users: User[] = []
): { name: string; avatar: string } {
  const actorId = item.actorId || item.targetUserId;
  const matched = actorId ? users.find((u) => u.id === actorId) : undefined;
  const name = (item.actorName || item.senderName || matched?.name || '').trim();
  const avatar = (item.actorAvatar || item.senderAvatar || matched?.avatar || '').trim();
  return { name, avatar };
}

export function formatNotificationActionText(
  item: NotificationItem,
  actorName: string
): string {
  const rawBody = (item.body || '').trim();
  if (rawBody) {
    const prefix = `${actorName} `;
    if (actorName && rawBody.toLowerCase().startsWith(prefix.toLowerCase())) {
      return rawBody.slice(prefix.length).trim();
    }
    return rawBody;
  }
  switch (item.type) {
    case 'like':
      return 'liked your video';
    case 'comment':
      return 'commented on your video';
    case 'reply':
      return 'replied to you';
    case 'follow':
    case 'follower':
      return 'started following you';
    case 'message':
      return 'sent you a message';
    case 'new_post':
      return 'who you follow posted a new video. Tap to watch.';
    case 'live':
      return 'is live now. Tap to watch.';
    case 'gift':
      return 'sent you a gift';
    default:
      return item.title || 'interacted with you';
  }
}

export const NotificationActorAvatar: React.FC<{
  name: string;
  avatar?: string;
  type: NotificationType;
}> = ({ name, avatar, type }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const firstLetter = name.trim().charAt(0).toUpperCase() || 'U';
  const showImage = Boolean(avatar && avatar.trim() && !imgFailed);
  const badge = badgeIconForType(type);

  return (
    <div className="relative h-11 w-11 shrink-0">
      {showImage ? (
        <img
          src={avatar}
          alt={name}
          onError={() => setImgFailed(true)}
          className="h-11 w-11 rounded-full object-cover border border-zinc-800 bg-zinc-900"
          referrerPolicy="no-referrer"
        />
      ) : (
        <div
          aria-label={name}
          className="h-11 w-11 rounded-full bg-gradient-to-br from-[#7C3AED] to-fuchsia-600 border border-white/15 text-white font-bold text-base flex items-center justify-center select-none"
        >
          {firstLetter}
        </div>
      )}
      <span
        className={`absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full ${badge.bg} border-2 border-zinc-950 flex items-center justify-center`}
      >
        {badge.icon}
      </span>
    </div>
  );
};

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  notifications,
  users = [],
  notificationPrefs,
  errorMessage,
  onClose,
  onMarkAllRead,
  onClickNotification,
  pushPermission,
  pushEnabling = false,
  onEnablePush,
}) => {
  const masterDisabled = notificationPrefs?.masterEnabled === false;
  const visibleNotifications = masterDisabled
    ? []
    : notifications
        .filter((n) => isNotificationAllowedByPrefs(n, notificationPrefs))
        .map((item) => ({
          item,
          actor: resolveNotificationActor(item, users),
        }))
        .filter((entry) => Boolean(entry.actor.name));

  const unreadCount = visibleNotifications.filter((e) => !e.item.read).length;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end lg:items-center justify-center lg:p-6">
      <div className="w-full max-w-md bg-zinc-950 border-t lg:border border-zinc-800 rounded-t-3xl lg:rounded-3xl max-h-[86dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-bold text-white">Notifications</h2>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold tabular-nums">
                  {unreadCount}
                </span>
              )}
            </div>
            <p className="text-xs text-zinc-400">
              Likes, comments, follows, messages, live &amp; gifts
            </p>
          </div>
          <div className="flex items-center gap-1">
            {!masterDisabled && visibleNotifications.length > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="min-h-[38px] px-2.5 rounded-xl text-xs font-semibold text-[#A78BFA] hover:bg-zinc-900 flex items-center gap-1"
              >
                <CheckCheck className="h-4 w-4" />
                Mark all as read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {pushPermission === 'default' && onEnablePush && (
          <div className="mx-4 mt-3 rounded-2xl bg-[#7C3AED]/15 border border-[#7C3AED]/35 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <span className="text-xs text-zinc-200 leading-snug">
              Get instant alerts for likes, comments &amp; messages
            </span>
            <button
              type="button"
              disabled={pushEnabling}
              onClick={onEnablePush}
              className="min-h-[34px] px-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Bell className="h-3.5 w-3.5 shrink-0" />
              {pushEnabling ? 'Enabling...' : 'Enable notifications'}
            </button>
          </div>
        )}

        {pushPermission === 'denied' && (
          <p className="mx-4 mt-2.5 text-[11px] text-zinc-400">
            Notifications blocked in browser settings
          </p>
        )}

        {errorMessage && (
          <div className="mx-4 mt-3 rounded-xl bg-red-500/15 border border-red-500/40 px-3 py-2 text-xs text-red-200 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
            <span className="break-words">{errorMessage}</span>
          </div>
        )}

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-900/80">
          {masterDisabled ? (
            <div className="px-6 py-12 text-center space-y-2">
              <BellOff className="h-8 w-8 text-zinc-500 mx-auto" />
              <p className="text-sm font-bold text-white">Notifications are turned off</p>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Turn on &ldquo;Allow Spark to send you notifications&rdquo; in Profile &rarr; Settings &rarr; Notifications to receive in-app alerts.
              </p>
            </div>
          ) : visibleNotifications.length === 0 ? (
            <p className="text-center text-xs text-zinc-500 py-12">
              No notifications yet.
            </p>
          ) : (
            visibleNotifications.map(({ item, actor }) => {
              const actionText = formatNotificationActionText(item, actor.name);
              const timeLabel = item.createdAt
                ? formatRelativeNotificationTime(item.createdAt)
                : item.time;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onClickNotification(item)}
                  className={`w-full px-5 py-3.5 flex items-center gap-3 text-left transition-colors hover:bg-zinc-900/80 ${
                    !item.read
                      ? 'bg-[#7C3AED]/15 border-l-2 border-[#7C3AED]'
                      : ''
                  }`}
                >
                  <NotificationActorAvatar
                    name={actor.name}
                    avatar={actor.avatar}
                    type={item.type}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs leading-snug text-zinc-200 break-words">
                      <span className="font-bold text-white">{actor.name}</span>{' '}
                      <span>{actionText}</span>
                    </p>
                    <p className="text-[11px] text-zinc-500 mt-1">{timeLabel}</p>
                  </div>
                  {!item.read && (
                    <span
                      aria-label="Unread"
                      className="h-2 w-2 rounded-full bg-red-500 shrink-0"
                    />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
