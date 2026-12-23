import React, { useState } from 'react';
import {
  Bell,
  Briefcase,
  CheckCheck,
  Coins,
  Gift,
  Heart,
  MessageCircle,
  MessageSquare,
  Radio,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { requestBrowserNotifications } from '../lib/realtime';
import { NotificationItem, NotificationPreferences, NotificationType } from '../types';

interface NotificationsModalProps {
  notifications: NotificationItem[];
  notificationPrefs?: NotificationPreferences;
  onClose: () => void;
  onMarkAllRead: () => void;
  onClickNotification: (item: NotificationItem) => void;
}

const iconForType = (type: NotificationType) => {
  switch (type) {
    case 'like':
      return <Heart className="h-4 w-4 text-rose-400" />;
    case 'comment':
      return <MessageSquare className="h-4 w-4 text-emerald-400" />;
    case 'follower':
      return <UserPlus className="h-4 w-4 text-sky-400" />;
    case 'message':
      return <MessageCircle className="h-4 w-4 text-[#A78BFA]" />;
    case 'enquiry':
      return <Briefcase className="h-4 w-4 text-[#FF8A00]" />;
    case 'gift':
      return <Gift className="h-4 w-4 text-amber-400" />;
    case 'live':
      return <Radio className="h-4 w-4 text-red-500" />;
    case 'payment':
      return <Coins className="h-4 w-4 text-emerald-400" />;
    case 'milestone':
      return <Sparkles className="h-4 w-4 text-[#C4B5FD]" />;
  }
};

export const isNotificationAllowedByPrefs = (
  item: NotificationItem,
  prefs?: NotificationPreferences
): boolean => {
  if (!prefs) return true;
  switch (item.type) {
    case 'like':
      return prefs.likes !== false;
    case 'comment':
      return prefs.comments !== false;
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
    case 'payment':
      return prefs.payments !== false;
    case 'milestone':
      return prefs.milestones !== false;
    default:
      return true;
  }
};

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  notifications,
  notificationPrefs,
  onClose,
  onMarkAllRead,
  onClickNotification,
}) => {
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const visibleNotifications = notifications.filter((n) =>
    isNotificationAllowedByPrefs(n, notificationPrefs)
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end lg:items-center justify-center lg:p-6">
      <div className="w-full max-w-md bg-zinc-950 border-t lg:border border-zinc-800 rounded-t-3xl lg:rounded-3xl max-h-[85dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Notifications</h2>
            <p className="text-xs text-zinc-400">
              Real activity · Likes, Comments, Enquiries, Milestones &amp; Payments
            </p>
          </div>
          <div className="flex items-center gap-1">
            {notifPerm === 'default' && (
              <button
                type="button"
                onClick={async () => {
                  const res = await requestBrowserNotifications();
                  setNotifPerm(res);
                }}
                className="min-h-[36px] px-2.5 rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 text-[11px] font-semibold text-[#C4B5FD] hover:bg-[#7C3AED]/25 flex items-center gap-1"
              >
                <Bell className="h-3.5 w-3.5" />
                Alerts
              </button>
            )}
            <button
              type="button"
              onClick={onMarkAllRead}
              className="min-h-[40px] px-2.5 rounded-xl text-xs font-semibold text-[#A78BFA] hover:bg-zinc-900 flex items-center gap-1"
            >
              <CheckCheck className="h-4 w-4" />
              Read all
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-900">
          {visibleNotifications.length === 0 ? (
            <p className="text-center text-xs text-zinc-500 py-12">
              No notifications yet.
            </p>
          ) : (
            visibleNotifications.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onClickNotification(item)}
                className={`w-full px-5 py-3.5 flex items-start gap-3 text-left transition-colors hover:bg-zinc-900/70 ${
                  !item.read ? 'bg-[#7C3AED]/10' : ''
                }`}
              >
                <div className="h-9 w-9 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0 mt-0.5">
                  {iconForType(item.type)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-white">{item.title}</p>
                    <span className="text-[11px] text-zinc-500 shrink-0">{item.time}</span>
                  </div>
                  <p className="text-xs text-zinc-300 mt-0.5 leading-relaxed">
                    {item.body}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
