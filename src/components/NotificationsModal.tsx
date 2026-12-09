import React from 'react';
import {
  CheckCheck,
  Coins,
  Gift,
  Heart,
  MessageCircle,
  Radio,
  UserPlus,
  X,
} from 'lucide-react';
import { NotificationItem, NotificationType } from '../types';

interface NotificationsModalProps {
  notifications: NotificationItem[];
  onClose: () => void;
  onMarkAllRead: () => void;
  onClickNotification: (item: NotificationItem) => void;
}

const iconForType = (type: NotificationType) => {
  switch (type) {
    case 'like':
      return <Heart className="h-4 w-4 text-rose-400" />;
    case 'follower':
      return <UserPlus className="h-4 w-4 text-sky-400" />;
    case 'message':
      return <MessageCircle className="h-4 w-4 text-[#A78BFA]" />;
    case 'gift':
      return <Gift className="h-4 w-4 text-amber-400" />;
    case 'live':
      return <Radio className="h-4 w-4 text-red-500" />;
    case 'payment':
      return <Coins className="h-4 w-4 text-emerald-400" />;
  }
};

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  notifications,
  onClose,
  onMarkAllRead,
  onClickNotification,
}) => {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end lg:items-center justify-center lg:p-6">
      <div className="w-full max-w-md bg-zinc-950 border-t lg:border border-zinc-800 rounded-t-3xl lg:rounded-3xl max-h-[85dvh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Notifications</h2>
            <p className="text-xs text-zinc-400">
              Likes · Followers · Messages · Gifts · Lives · Payments
            </p>
          </div>
          <div className="flex items-center gap-1">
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
          {notifications.length === 0 ? (
            <p className="text-center text-xs text-zinc-500 py-12">
              No notifications yet.
            </p>
          ) : (
            notifications.map((item) => (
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
