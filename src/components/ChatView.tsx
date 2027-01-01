import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Bell,
  Briefcase,
  Calendar,
  Check,
  CheckCheck,
  CheckCircle2,
  FileText,
  Flag,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  MapPin,
  MessageCircle,
  MoreVertical,
  Paperclip,
  Pencil,
  Play,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Smile,
  SmilePlus,
  Trash2,
  User as UserIcon,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import { SPARK_LOGO } from '../data/seedData';
import { UserAvatar } from './UserAvatar';
import { getCountryConfig, getCountryFlag, localAmountToUgx } from '../lib/currency';
import { isTechnicalErrorMessage, reportConnectionWeak } from '../lib/friendlyErrors';
import { sparkRealtime } from '../lib/realtime';
import {
  formatRelativeNotificationTime,
  sendSupabaseTypingBroadcast,
  subscribeToThreadPresenceAndTyping,
} from '../lib/supabase';
import {
  BookingQuote,
  BookingQuoteStatus,
  BusinessEnquiry,
  ChatAttachment,
  ChatMessage,
  ChatThread,
  MessageReaction,
  NotificationItem,
  NotificationPreferences,
  User,
} from '../types';
import {
  formatNotificationActionText,
  isNotificationAllowedByPrefs,
  NotificationActorAvatar,
  resolveNotificationActor,
} from './NotificationsModal';
import { VerifiedBadge } from './VerifiedBadge';

const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'] as const;

const REPORT_REASONS = [
  'Spam or unsolicited promo',
  'Harassment or abuse',
  'Scam or fraud',
  'Inappropriate content',
  'Fake business or impersonation',
  'Other',
] as const;

const DEFAULT_NOTIF_PREFS: Required<NotificationPreferences> = {
  masterEnabled: true,
  likes: true,
  comments: true,
  followers: true,
  enquiries: true,
  messages: true,
  gifts: true,
  live: true,
  payments: true,
  milestones: true,
};

interface ChatViewProps {
  currentUser: User;
  users: User[];
  allUsers?: User[];
  chats: ChatThread[];
  enquiries?: BusinessEnquiry[];
  notifications?: NotificationItem[];
  activeThreadId: string | null;
  typingThreadId: string | null;
  onSelectThread: (threadId: string | null) => void;
  onSendMessage: (
    threadId: string,
    text: string,
    attachments?: ChatAttachment[]
  ) => void;
  onEditMessage?: (
    threadId: string,
    message: ChatMessage,
    newText: string
  ) => Promise<boolean> | boolean;
  onDeleteMessage?: (
    threadId: string,
    message: ChatMessage
  ) => Promise<boolean> | boolean;
  onToggleReaction?: (
    threadId: string,
    message: ChatMessage,
    emoji: string
  ) => Promise<void> | void;
  onToggleBlockUser?: (userId: string, reason?: string) => Promise<void> | void;
  onReportMessage?: (
    threadId: string,
    message: ChatMessage,
    reason: string,
    details?: string
  ) => Promise<boolean> | boolean;
  onUpdateNotificationPrefs?: (
    prefs: NotificationPreferences
  ) => Promise<boolean | { ok: boolean; error?: string; warning?: string }> | boolean | void;
  onSendBookingQuote?: (
    threadId: string,
    bookingQuote: Omit<BookingQuote, 'id' | 'status'>
  ) => Promise<void> | void;
  onUpdateQuoteStatus?: (
    threadId: string,
    quoteId: string,
    status: BookingQuoteStatus
  ) => void;
  onReplyEnquiry?: (enquiryId: string, text: string) => Promise<boolean>;
  onUpdateEnquiryStatus?: (
    enquiryId: string,
    status: 'pending' | 'replied' | 'completed'
  ) => Promise<boolean>;
  onMarkAllNotificationsRead?: () => void;
  pushPermission?: NotificationPermission | 'unsupported';
  pushEnabling?: boolean;
  onEnablePush?: () => void;
  onClickNotification?: (item: NotificationItem) => void;
  onOpenProfile: (userId: string) => void;
}

const compressChatImage = (file: File): Promise<string> =>
  new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        resolve(URL.createObjectURL(file));
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.onerror = () => resolve(URL.createObjectURL(file));
    reader.readAsDataURL(file);
  });

const fileToAttachment = async (file: File, index: number): Promise<ChatAttachment> => {
  const isVideo = file.type.startsWith('video/');
  const id = `att-${Date.now()}-${index}`;
  if (!isVideo && file.type.startsWith('image/')) {
    const compressedUrl = await compressChatImage(file);
    return {
      id,
      type: 'image',
      url: compressedUrl,
      name: file.name,
    };
  }

  return {
    id,
    type: isVideo ? 'video' : 'image',
    url: URL.createObjectURL(file),
    name: file.name,
  };
};

export const ChatView: React.FC<ChatViewProps> = ({
  currentUser,
  users,
  allUsers,
  chats,
  enquiries = [],
  notifications = [],
  activeThreadId,
  typingThreadId,
  onSelectThread,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onToggleReaction,
  onToggleBlockUser,
  onReportMessage,
  onUpdateNotificationPrefs,
  onSendBookingQuote,
  onUpdateQuoteStatus,
  onReplyEnquiry,
  onUpdateEnquiryStatus,
  onMarkAllNotificationsRead,
  pushPermission,
  pushEnabling = false,
  onEnablePush,
  onClickNotification,
  onOpenProfile,
}) => {
  const [inboxSection, setInboxSection] = useState<'messages' | 'enquiries' | 'notifications'>('messages');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyBusyId, setReplyBusyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [showChatEmojiPicker, setShowChatEmojiPicker] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [previewMedia, setPreviewMedia] = useState<ChatAttachment | null>(null);
  const [showQuoteModal, setShowQuoteModal] = useState(false);
  const [quoteTitle, setQuoteTitle] = useState('');
  const [quotePriceLocal, setQuotePriceLocal] = useState('');
  const [quoteDate, setQuoteDate] = useState('');
  const [quoteLocation, setQuoteLocation] = useState('');
  const [quoteDeliverables, setQuoteDeliverables] = useState('');
  const [quoteSubmitting, setQuoteSubmitting] = useState(false);

  // Phase 1 state: reactions/actions, editing, delete confirmation, blocking, reporting, thread presence, notif prefs
  const [actionMessage, setActionMessage] = useState<ChatMessage | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [reportTargetMsg, setReportTargetMsg] = useState<ChatMessage | null>(null);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showBlockedList, setShowBlockedList] = useState(false);
  const [showNotifPrefsModal, setShowNotifPrefsModal] = useState(false);
  const [notifPrefsSaving, setNotifPrefsSaving] = useState(false);
  const [notifPrefsError, setNotifPrefsError] = useState<string | null>(null);
  const [chatNotice, setChatNotice] = useState<string | null>(null);
  const [threadOnlineUserIds, setThreadOnlineUserIds] = useState<string[]>([]);
  const [threadPeerTyping, setThreadPeerTyping] = useState(false);

  const blockedSet = new Set(currentUser.blockedUserIds || []);
  const myNotifPrefs: Required<NotificationPreferences> = {
    ...DEFAULT_NOTIF_PREFS,
    ...(currentUser.notificationPrefs || {}),
  };

  const myEnquiries = enquiries.filter(
    (e) => e.creatorId === currentUser.id || e.senderId === currentUser.id
  );
  const notifEntries =
    currentUser.notificationPrefs?.masterEnabled === false
      ? []
      : notifications
          .filter((n) => isNotificationAllowedByPrefs(n, currentUser.notificationPrefs))
          .map((item) => ({
            item,
            actor: resolveNotificationActor(item, allUsers || users),
          }))
          .filter((entry) => Boolean(entry.actor.name));
  const visibleNotifications = notifEntries.map((e) => e.item);
  const unreadNotifCount = visibleNotifications.filter((n) => !n.read).length;

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messageInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const anyMediaInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const peerTypingTimerRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const longPressTimerRef = useRef<number | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const threadChannelRef = useRef<{
    sendTyping: (isTyping: boolean) => void;
    cleanup: () => void;
  } | null>(null);

  const countryCfg = getCountryConfig(currentUser.country);

  const showTransientNotice = (msg: string) => {
    setChatNotice(msg);
    window.setTimeout(() => {
      setChatNotice((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const resolveParticipant = (participantId: string): User => {
    const found =
      allUsers?.find((u) => u.id === participantId) ||
      users.find((u) => u.id === participantId);
    if (found) return found;
    const notifMatch = notifications.find((n) => n.targetUserId === participantId);
    return {
      id: participantId,
      name: notifMatch?.senderName || 'SPARK Business',
      handle: '@user',
      phone: '',
      role: 'creator',
      country: currentUser.country || 'Uganda',
      avatar: notifMatch?.senderAvatar || '',
      bio: '',
      skills: [],
      rating: 0,
      reviewsCount: 0,
      followersCount: 0,
      followingIds: [],
      savedVideoIds: [],
      coins: 0,
      diamonds: 0,
      totalGiftsReceived: 0,
      online: false,
      lastSeen: 'Offline',
    };
  };

  const activeThread = chats.find((c) => c.id === activeThreadId) || null;
  const activeParticipant = activeThread
    ? resolveParticipant(activeThread.participantId)
    : null;
  const isPeerBlocked = activeParticipant ? blockedSet.has(activeParticipant.id) : false;
  const isBlockedByPeer = Boolean(
    activeParticipant?.blockedUserIds?.includes(currentUser.id)
  );
  const isMessagingBlocked = isPeerBlocked || isBlockedByPeer;
  const isPeerOnline = Boolean(
    activeParticipant && threadOnlineUserIds.includes(activeParticipant.id)
  );
  const isPeerTyping = Boolean(
    activeThread && (threadPeerTyping || typingThreadId === activeThread.id)
  );

  // Supabase Realtime Presence + Broadcast on thread channel (cleaned up on unmount / thread switch)
  useEffect(() => {
    setThreadOnlineUserIds([]);
    setThreadPeerTyping(false);

    if (!activeThread?.id) {
      threadChannelRef.current = null;
      return;
    }

    const sub = subscribeToThreadPresenceAndTyping(activeThread.id, currentUser.id, {
      onOnlineUsersChange: (onlineIds) => {
        setThreadOnlineUserIds(onlineIds);
      },
      onTypingChange: (isTyping) => {
        if (peerTypingTimerRef.current) {
          window.clearTimeout(peerTypingTimerRef.current);
          peerTypingTimerRef.current = null;
        }
        setThreadPeerTyping(isTyping);
        if (isTyping) {
          peerTypingTimerRef.current = window.setTimeout(() => {
            setThreadPeerTyping(false);
          }, 2800);
        }
      },
    });
    threadChannelRef.current = sub;

    return () => {
      if (peerTypingTimerRef.current) {
        window.clearTimeout(peerTypingTimerRef.current);
        peerTypingTimerRef.current = null;
      }
      if (typingTimeoutRef.current) {
        window.clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = null;
      }
      sub.cleanup();
      threadChannelRef.current = null;
    };
  }, [activeThread?.id, currentUser.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, isPeerTyping]);

  useEffect(() => {
    if (activeThreadId) {
      setInboxSection('messages');
    }
    setPendingAttachments([]);
    setShowAttachMenu(false);
    setShowChatEmojiPicker(false);
    setShowQuoteModal(false);
    setActionMessage(null);
    setConfirmDeleteId(null);
    setEditingMessage(null);
    setShowChatMenu(false);
  }, [activeThreadId]);

  const unblockedChats = chats.filter((chat) => !blockedSet.has(chat.participantId));
  const blockedThreadParticipants = (currentUser.blockedUserIds || []).map((id) =>
    resolveParticipant(id)
  );

  const filteredChats = unblockedChats.filter((chat) => {
    const participant = resolveParticipant(chat.participantId);
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (participant.name || '').toLowerCase().includes(q) ||
      (participant.handle || '').toLowerCase().includes(q) ||
      (chat.lastMessage || '').toLowerCase().includes(q)
    );
  });

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerStartRef.current = null;
  };

  const handleMessagePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    msg: ChatMessage
  ) => {
    if (msg.deletedForEveryone) return;
    if (e.button === 2) return;
    clearLongPress();
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      setConfirmDeleteId(null);
      setActionMessage(msg);
      longPressTimerRef.current = null;
    }, 420);
  };

  const handleMessagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerStartRef.current) return;
    const dx = Math.abs(e.clientX - pointerStartRef.current.x);
    const dy = Math.abs(e.clientY - pointerStartRef.current.y);
    if (dx > 10 || dy > 10) {
      clearLongPress();
    }
  };

  const handleFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const added = await Promise.all(
      files.map((file, idx) => fileToAttachment(file, idx))
    );
    setPendingAttachments((prev) => [...prev, ...added]);
    setShowAttachMenu(false);
    e.target.value = '';
  };

  const handleRemovePending = (id: string) => {
    setPendingAttachments((prev) => prev.filter((item) => item.id !== id));
  };

  const stopTypingSignal = () => {
    if (!activeThread) return;
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    threadChannelRef.current?.sendTyping(false);
    sparkRealtime.send('chat:typing', { threadId: activeThread.id, isTyping: false });
    void sendSupabaseTypingBroadcast({
      threadId: activeThread.id,
      senderId: currentUser.id,
      recipientId: activeThread.participantId,
      isTyping: false,
    });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread) return;
    if (isMessagingBlocked) {
      showTransientNotice('Unblock or wait until messaging is allowed to send messages.');
      return;
    }

    if (editingMessage) {
      const trimmed = draft.trim();
      if (!trimmed || !onEditMessage) return;
      setEditSaving(true);
      try {
        const ok = await onEditMessage(activeThread.id, editingMessage, trimmed);
        if (ok) {
          setEditingMessage(null);
          setDraft('');
          stopTypingSignal();
          showTransientNotice('Message updated.');
        } else {
          showTransientNotice('Could not edit message. Ensure the latest SQL patch is applied.');
        }
      } finally {
        setEditSaving(false);
      }
      return;
    }

    if (!draft.trim() && pendingAttachments.length === 0) return;

    onSendMessage(
      activeThread.id,
      draft.trim(),
      pendingAttachments.length > 0 ? pendingAttachments : undefined
    );
    stopTypingSignal();
    setDraft('');
    setPendingAttachments([]);
    setShowAttachMenu(false);
    setShowChatEmojiPicker(false);
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!activeThread || isMessagingBlocked) return;
    const now = Date.now();
    if (value.trim() && now - lastTypingEmitRef.current > 1100) {
      lastTypingEmitRef.current = now;
      threadChannelRef.current?.sendTyping(true);
      sparkRealtime.send('chat:typing', { threadId: activeThread.id, isTyping: true });
      void sendSupabaseTypingBroadcast({
        threadId: activeThread.id,
        senderId: currentUser.id,
        recipientId: activeThread.participantId,
        isTyping: true,
      });
    }
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = window.setTimeout(() => {
      stopTypingSignal();
    }, 2200);
  };

  const handleSubmitQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !onSendBookingQuote) return;
    const amountLocal = Number(quotePriceLocal);
    if (!quoteTitle.trim() || Number.isNaN(amountLocal) || amountLocal <= 0) return;

    setQuoteSubmitting(true);
    try {
      await onSendBookingQuote(activeThread.id, {
        title: quoteTitle.trim(),
        amountLocal,
        amountUgx: localAmountToUgx(amountLocal, currentUser.country),
        currency: countryCfg.currency,
        eventDate: quoteDate.trim() || 'Flexible date',
        location: quoteLocation.trim() || countryCfg.country,
        deliverables: quoteDeliverables.trim() || 'Full creator package as discussed',
      });
      setShowQuoteModal(false);
      setQuoteTitle('');
      setQuotePriceLocal('');
      setQuoteDate('');
      setQuoteLocation('');
      setQuoteDeliverables('');
    } finally {
      setQuoteSubmitting(false);
    }
  };

  return (
    <div className="h-full w-full bg-black text-white flex overflow-hidden">
      {/* Inbox List (Left pane on desktop, full screen on mobile when no active thread) */}
      <div
        className={`w-full lg:w-[390px] lg:border-r lg:border-zinc-900 flex flex-col bg-zinc-950 shrink-0 ${
          activeThread && inboxSection === 'messages' ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="px-4 pt-4 pb-3 border-b border-zinc-900 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="font-display text-xl font-extrabold tracking-tight text-white">
                Inbox
              </h1>
              <p className="text-xs text-zinc-400">
                Conversations, BUSINESS Enquiries &amp; real notifications
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowNotifPrefsModal(true)}
                aria-label="Notification preferences"
                title="Notification Preferences"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#8000FF] text-zinc-300 hover:text-white flex items-center justify-center"
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>
              <span className="text-xs font-semibold text-[#A78BFA] flex items-center gap-1">
                <Lock className="h-3.5 w-3.5" />
                E2E
              </span>
            </div>
          </div>

          {/* Inbox Sub-Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800">
            <button
              type="button"
              onClick={() => setInboxSection('messages')}
              className={`min-h-[36px] rounded-lg text-[11px] font-bold transition-colors ${
                inboxSection === 'messages'
                  ? 'bg-[#8000FF] text-white'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Chats ({unblockedChats.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setInboxSection('enquiries');
                onSelectThread(null);
              }}
              className={`min-h-[36px] rounded-lg text-[11px] font-bold transition-colors ${
                inboxSection === 'enquiries'
                  ? 'bg-[#FF8A00] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Enquiries ({myEnquiries.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setInboxSection('notifications');
                onSelectThread(null);
                if (unreadNotifCount > 0 && onMarkAllNotificationsRead) {
                  onMarkAllNotificationsRead();
                }
              }}
              className={`min-h-[36px] rounded-lg text-[11px] font-bold transition-colors ${
                inboxSection === 'notifications'
                  ? 'bg-white text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Alerts {unreadNotifCount > 0 ? `(${unreadNotifCount})` : ''}
            </button>
          </div>

          {inboxSection === 'messages' && (
            <div className="space-y-2">
              <div className="relative">
                <Search className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search chats or creators..."
                  className="w-full min-h-[42px] bg-zinc-900 border border-zinc-800 rounded-xl pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
                />
              </div>
              {blockedThreadParticipants.length > 0 && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setShowBlockedList((prev) => !prev)}
                    className="text-[11px] font-semibold text-zinc-400 hover:text-white flex items-center gap-1.5"
                  >
                    <Ban className="h-3.5 w-3.5 text-red-400" />
                    <span>
                      {showBlockedList ? 'Hide' : 'Manage'} blocked users ({blockedThreadParticipants.length})
                    </span>
                  </button>
                  {showBlockedList && (
                    <div className="rounded-xl bg-zinc-900/90 border border-zinc-800 divide-y divide-zinc-800/80">
                      {blockedThreadParticipants.map((bu) => (
                        <div
                          key={bu.id}
                          className="px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <UserAvatar
                              src={bu.avatar}
                              name={bu.name}
                              email={bu.email}
                              className="h-7 w-7 rounded-full object-cover shrink-0"
                            />
                            <span className="text-xs font-semibold text-zinc-200 truncate">
                              {bu.name}
                            </span>
                          </div>
                          {onToggleBlockUser && (
                            <button
                              type="button"
                              onClick={() => void onToggleBlockUser(bu.id)}
                              className="min-h-[32px] px-2.5 rounded-lg bg-zinc-800 hover:bg-[#7C3AED] text-[11px] font-semibold text-white flex items-center gap-1 shrink-0"
                            >
                              <UserCheck className="h-3 w-3" />
                              Unblock
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-zinc-900/80">
          {inboxSection === 'messages' ? (
            filteredChats.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No conversations yet. Tap &ldquo;BUSINESS&rdquo; on any creator to start chatting for free!
              </div>
            ) : (
              filteredChats.map((chat) => {
                const participant = resolveParticipant(chat.participantId);
                const isSelected = activeThread?.id === chat.id;
                const isTyping = typingThreadId === chat.id;

                return (
                  <button
                    key={chat.id}
                    type="button"
                    onClick={() => onSelectThread(chat.id)}
                    className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors ${
                      isSelected ? 'bg-[#8000FF]/15' : 'hover:bg-zinc-900/70'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <UserAvatar
                        src={participant.avatar}
                        name={participant.name}
                        email={participant.email}
                        className="h-12 w-12 rounded-full object-cover border border-zinc-800"
                      />
                      {participant.online && (
                        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 border-2 border-zinc-950" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="font-semibold text-sm text-white truncate">
                            {participant.name}
                          </p>
                          <span className="text-xs">{getCountryFlag(participant.country)}</span>
                          <VerifiedBadge
                            followersCount={participant.followersCount}
                            isVerified={participant.isVerified}
                            badgeColor={participant.verificationBadgeColor}
                            size="sm"
                          />
                        </div>
                        <span className="text-[11px] text-zinc-500 shrink-0 tabular-nums">
                          {chat.lastMessageTime}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p
                          className={`text-xs truncate ${
                            isTyping
                              ? 'text-[#A78BFA] font-medium'
                              : chat.unreadCount > 0
                              ? 'text-zinc-200 font-medium'
                              : 'text-zinc-400'
                          }`}
                        >
                          {isTyping ? 'typing...' : chat.lastMessage}
                        </p>
                        {chat.unreadCount > 0 && (
                          <span className="h-5 min-w-[20px] px-1.5 rounded-full bg-[#8000FF] text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                            {chat.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )
          ) : inboxSection === 'enquiries' ? (
            myEnquiries.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Briefcase className="h-8 w-8 text-[#FF8A00] mx-auto" />
                <p className="text-xs font-semibold text-white">No BUSINESS enquiries yet</p>
                <p className="text-[11px] text-zinc-500">
                  Enquiries you send or receive from creator profiles appear here.
                </p>
              </div>
            ) : (
              <div className="p-3 space-y-3 divide-y-0">
                {myEnquiries.map((enq) => {
                  const isIncoming = enq.creatorId === currentUser.id;
                  const peer = users.find(
                    (u) => u.id === (isIncoming ? enq.senderId : enq.creatorId)
                  );
                  const replyText = replyDrafts[enq.id] || '';
                  return (
                    <div
                      key={enq.id}
                      className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => peer && onOpenProfile(peer.id)}
                          className="flex items-center gap-2.5 min-w-0 text-left"
                        >
                          <UserAvatar
                            src={peer?.avatar || enq.senderAvatar}
                            name={peer?.name || enq.senderName}
                            email={peer?.email}
                            className="h-9 w-9 rounded-full object-cover border border-zinc-700 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {isIncoming
                                ? `From ${peer?.name || enq.senderName}`
                                : `To ${peer?.name || 'Provider'}`}
                            </p>
                            <p className="text-[10px] text-zinc-400">{enq.createdAt}</p>
                          </div>
                        </button>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            enq.status === 'completed'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : enq.status === 'replied'
                              ? 'bg-[#8000FF]/20 text-[#C4B5FD] border border-[#8000FF]/40'
                              : 'bg-[#FF8A00]/20 text-[#FF8A00] border border-[#FF8A00]/40'
                          }`}
                        >
                          {enq.status}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs">
                        <p className="font-bold text-white">{enq.whatWanted}</p>
                        <p className="text-[11px] text-[#C4B5FD]">
                          Needed: {enq.whenNeeded}
                        </p>
                        <p className="text-[11px] text-zinc-300 leading-relaxed">
                          {enq.requirements}
                        </p>
                      </div>

                      {enq.attachments && enq.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {enq.attachments.map((att) => (
                            <span
                              key={att.id}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-[10px] text-zinc-300"
                            >
                              <FileText className="h-3 w-3 text-[#A78BFA]" />
                              {att.name}
                            </span>
                          ))}
                        </div>
                      )}

                      {enq.replies.length > 0 && (
                        <div className="space-y-1.5 pt-1 border-t border-zinc-800">
                          {enq.replies.map((rep) => (
                            <div key={rep.id} className="text-[11px] bg-zinc-950 rounded-xl p-2">
                              <span className="font-bold text-white">{rep.senderName}: </span>
                              <span className="text-zinc-300">{rep.text}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      {onReplyEnquiry && enq.status !== 'completed' && (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!replyText.trim()) return;
                            setReplyBusyId(enq.id);
                            const ok = await onReplyEnquiry(enq.id, replyText.trim());
                            setReplyBusyId(null);
                            if (ok) {
                              setReplyDrafts((prev) => ({ ...prev, [enq.id]: '' }));
                            }
                          }}
                          className="flex items-center gap-1.5 pt-1"
                        >
                          <input
                            type="text"
                            value={replyText}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [enq.id]: e.target.value }))
                            }
                            placeholder="Write reply..."
                            className="flex-1 min-h-[36px] rounded-xl bg-zinc-950 border border-zinc-800 px-3 text-xs text-white focus:outline-none focus:border-[#8000FF]"
                          />
                          <button
                            type="submit"
                            disabled={replyBusyId === enq.id || !replyText.trim()}
                            className="min-h-[36px] px-3 rounded-xl bg-[#8000FF] disabled:opacity-40 text-xs font-bold text-white"
                          >
                            Reply
                          </button>
                        </form>
                      )}

                      {onUpdateEnquiryStatus && enq.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => onUpdateEnquiryStatus(enq.id, 'completed')}
                          className="w-full min-h-[34px] rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1.5"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Mark Job Completed
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="divide-y divide-zinc-900/80">
              {pushPermission === 'default' && onEnablePush && (
                <div className="px-4 py-3 bg-[#7C3AED]/12 flex items-center justify-between gap-3">
                  <span className="text-xs text-zinc-200">
                    Turn on browser push alerts
                  </span>
                  <button
                    type="button"
                    disabled={pushEnabling}
                    onClick={onEnablePush}
                    className="min-h-[34px] px-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Bell className="h-3.5 w-3.5 shrink-0" />
                    {pushEnabling ? 'Enabling...' : 'Enable notifications'}
                  </button>
                </div>
              )}
              {pushPermission === 'denied' && (
                <div className="px-4 py-2 bg-zinc-950">
                  <p className="text-[11px] text-zinc-400">
                    Notifications blocked in browser settings
                  </p>
                </div>
              )}
              {currentUser.notificationPrefs?.masterEnabled === false ? (
                <div className="p-8 text-center space-y-2">
                  <Bell className="h-8 w-8 text-zinc-500 mx-auto" />
                  <p className="text-xs font-semibold text-white">Notifications are turned off</p>
                  <p className="text-[11px] text-zinc-500">
                    Enable &ldquo;Allow Spark to send you notifications&rdquo; in Settings to view in-app alerts.
                  </p>
                </div>
              ) : notifEntries.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <Bell className="h-8 w-8 text-[#A78BFA] mx-auto" />
                  <p className="text-xs font-semibold text-white">No notifications yet</p>
                  <p className="text-[11px] text-zinc-500">
                    Likes, comments, follows, messages, live &amp; gifts appear here.
                  </p>
                </div>
              ) : (
                <>
                  {onMarkAllNotificationsRead && (
                    <div className="px-4 py-2 flex items-center justify-between bg-zinc-950">
                      <span className="text-[11px] text-zinc-400">
                        Notifications ({notifEntries.length})
                      </span>
                      <button
                        type="button"
                        onClick={onMarkAllNotificationsRead}
                        className="text-[11px] font-bold text-[#A78BFA] hover:text-white"
                      >
                        Mark all as read
                      </button>
                    </div>
                  )}
                  {notifEntries.map(({ item, actor }) => {
                    const actionText = formatNotificationActionText(item, actor.name);
                    const timeLabel = item.createdAt
                      ? formatRelativeNotificationTime(item.createdAt)
                      : item.time;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onClickNotification?.(item)}
                        className={`w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-zinc-900/70 transition-colors ${
                          !item.read ? 'bg-[#7C3AED]/15 border-l-2 border-[#7C3AED]' : ''
                        }`}
                      >
                        <NotificationActorAvatar
                          name={actor.name}
                          avatar={actor.avatar}
                          type={item.type}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs leading-snug text-zinc-200 break-words">
                            <span className="font-bold text-white">{actor.name}</span>{' '}
                            <span>{actionText}</span>
                          </p>
                          <p className="text-[10px] text-zinc-500 mt-1">{timeLabel}</p>
                        </div>
                        {!item.read && (
                          <span className="h-2 w-2 rounded-full bg-red-500 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Active Conversation Screen (WhatsApp Style) */}
      <div
        className={`flex-1 flex flex-col bg-black relative ${
          activeThread ? 'flex' : 'hidden lg:flex'
        }`}
      >
        {activeThread && activeParticipant ? (
          <>
            {/* Top WhatsApp Business-Style Chat Header */}
            <div className="px-3 py-2.5 bg-zinc-950 border-b border-zinc-900 flex items-center justify-between gap-2 shrink-0 relative">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => onSelectThread(null)}
                  aria-label="Back to chats"
                  className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-300 hover:text-white"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenProfile(activeParticipant.id)}
                  className="flex items-center gap-3 min-w-0 text-left"
                >
                  <div className="relative shrink-0">
                    <UserAvatar
                      src={activeParticipant.avatar}
                      name={activeParticipant.name}
                      email={activeParticipant.email}
                      className="h-10 w-10 rounded-full object-cover border border-[#7C3AED]/60"
                    />
                    {isPeerOnline && (
                      <span
                        title="Online now"
                        className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 border-2 border-zinc-950"
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="font-display font-bold text-sm text-white truncate">
                        {activeParticipant.name}
                      </p>
                      <VerifiedBadge
                        followersCount={activeParticipant.followersCount}
                        isVerified={activeParticipant.isVerified}
                        badgeColor={activeParticipant.verificationBadgeColor}
                        size="sm"
                      />
                    </div>
                    <p
                      className={`text-[11px] truncate ${
                        isPeerTyping
                          ? 'text-emerald-400 font-semibold'
                          : isPeerOnline
                          ? 'text-emerald-400'
                          : 'text-zinc-400'
                      }`}
                    >
                      {isPeerTyping
                        ? 'typing...'
                        : `Business Account · ${isPeerOnline ? 'Online' : activeParticipant.lastSeen || 'Offline'}`}
                    </p>
                  </div>
                </button>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenProfile(activeParticipant.id)}
                  className="min-h-[44px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-200 hover:border-[#7C3AED] flex items-center gap-1.5"
                >
                  <UserIcon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Profile</span>
                </button>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowChatMenu((prev) => !prev)}
                    aria-label="Conversation options"
                    className="min-h-[44px] min-w-[44px] rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:border-[#7C3AED] flex items-center justify-center"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                  {showChatMenu && (
                    <div className="absolute right-0 mt-1.5 w-52 rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl p-1.5 z-30 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowChatMenu(false);
                          onOpenProfile(activeParticipant.id);
                        }}
                        className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-semibold text-zinc-200 hover:bg-zinc-800 flex items-center gap-2"
                      >
                        <UserIcon className="h-4 w-4 text-[#A78BFA]" />
                        View Business Profile
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowChatMenu(false);
                          setShowNotifPrefsModal(true);
                        }}
                        className="w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-semibold text-zinc-200 hover:bg-zinc-800 flex items-center gap-2"
                      >
                        <Bell className="h-4 w-4 text-[#A78BFA]" />
                        Notification Preferences
                      </button>
                      {onToggleBlockUser && (
                        <button
                          type="button"
                          onClick={async () => {
                            setShowChatMenu(false);
                            await onToggleBlockUser(activeParticipant.id);
                            showTransientNotice(
                              isPeerBlocked
                                ? `${activeParticipant.name} unblocked.`
                                : `${activeParticipant.name} blocked. Their messages are hidden.`
                            );
                          }}
                          className={`w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-semibold flex items-center gap-2 ${
                            isPeerBlocked
                              ? 'text-emerald-300 hover:bg-emerald-500/15'
                              : 'text-red-400 hover:bg-red-500/15'
                          }`}
                        >
                          {isPeerBlocked ? (
                            <UserCheck className="h-4 w-4" />
                          ) : (
                            <Ban className="h-4 w-4" />
                          )}
                          {isPeerBlocked ? 'Unblock User' : 'Block User'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* End-to-End Encryption Lock Notice */}
            <div className="px-4 py-2 bg-zinc-950/90 border-b border-zinc-900/70 flex items-center justify-center shrink-0">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-zinc-900/80 border border-zinc-800/80 text-[11px] text-zinc-300">
                <Lock className="h-3 w-3 text-[#A78BFA] shrink-0" />
                <span>Messages are end-to-end encrypted.</span>
              </div>
            </div>

            {chatNotice && (
              <div className="mx-4 mt-2 px-3 py-2 rounded-xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 text-xs text-purple-100 flex items-center justify-between gap-2 shrink-0">
                <span>{chatNotice}</span>
                <button
                  type="button"
                  onClick={() => setChatNotice(null)}
                  className="text-purple-200 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Message Thread */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-gradient-to-b from-black via-zinc-950/60 to-black">
              <div className="mx-auto max-w-sm rounded-2xl bg-zinc-900/70 border border-zinc-800/90 p-3 text-center space-y-1">
                <p className="text-[11px] font-bold text-[#C4B5FD] flex items-center justify-center gap-1.5">
                  <Briefcase className="h-3.5 w-3.5" />
                  SPARK Business Chat · {activeParticipant.name}
                </p>
                <p className="text-[11px] text-zinc-400">
                  {activeParticipant.businessLocation || activeParticipant.country} · Long-press any message to react, edit, delete, or report
                </p>
              </div>

              {isPeerBlocked ? (
                <div className="mx-auto max-w-sm rounded-2xl bg-zinc-900/80 border border-red-500/30 p-4 text-center space-y-2">
                  <Ban className="h-6 w-6 text-red-400 mx-auto" />
                  <p className="text-xs font-bold text-white">
                    You blocked {activeParticipant.name}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Messages from blocked users are hidden and they cannot send you new messages.
                  </p>
                  {onToggleBlockUser && (
                    <button
                      type="button"
                      onClick={() => void onToggleBlockUser(activeParticipant.id)}
                      className="min-h-[40px] px-4 rounded-xl bg-zinc-800 hover:bg-[#7C3AED] text-xs font-bold text-white inline-flex items-center gap-1.5"
                    >
                      <UserCheck className="h-3.5 w-3.5" />
                      Unblock {activeParticipant.name}
                    </button>
                  )}
                </div>
              ) : (
                activeThread.messages
                  .filter((msg) => !blockedSet.has(msg.senderId))
                  .map((msg) => {
                    const isMine = msg.senderId === currentUser.id;
                    const isDeleted = Boolean(msg.deletedForEveryone);
                    const groupedReactions = (msg.reactions || []).reduce<
                      Array<{ emoji: string; count: number; reactedByMe: boolean }>
                    >((acc, r: MessageReaction) => {
                      const existing = acc.find((item) => item.emoji === r.emoji);
                      if (existing) {
                        existing.count += 1;
                        if (r.userId === currentUser.id) existing.reactedByMe = true;
                      } else {
                        acc.push({
                          emoji: r.emoji,
                          count: 1,
                          reactedByMe: r.userId === currentUser.id,
                        });
                      }
                      return acc;
                    }, []);

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div className="group flex items-end gap-1.5 max-w-[88%] sm:max-w-[74%]">
                          {!isMine && !isDeleted && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setActionMessage(msg);
                              }}
                              aria-label="Message actions"
                              className="order-2 opacity-0 group-hover:opacity-100 focus:opacity-100 min-h-[32px] min-w-[32px] rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition-opacity shrink-0"
                            >
                              <SmilePlus className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {isMine && !isDeleted && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                setActionMessage(msg);
                              }}
                              aria-label="Message actions"
                              className="opacity-0 group-hover:opacity-100 focus:opacity-100 min-h-[32px] min-w-[32px] rounded-full bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-white flex items-center justify-center transition-opacity shrink-0"
                            >
                              <SmilePlus className="h-3.5 w-3.5" />
                            </button>
                          )}

                          <div
                            onPointerDown={(e) => handleMessagePointerDown(e, msg)}
                            onPointerMove={handleMessagePointerMove}
                            onPointerUp={clearLongPress}
                            onPointerCancel={clearLongPress}
                            onContextMenu={(e) => {
                              if (!isDeleted) {
                                e.preventDefault();
                                setConfirmDeleteId(null);
                                setActionMessage(msg);
                              }
                            }}
                            className={`select-none sm:select-text rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed space-y-2 transition-transform active:scale-[0.99] ${
                              isDeleted
                                ? 'bg-zinc-900/70 border border-zinc-800 text-zinc-400'
                                : isMine
                                ? 'bg-[#7C3AED] text-white rounded-br-sm'
                                : 'bg-zinc-900 text-zinc-100 border border-zinc-800 rounded-bl-sm'
                            }`}
                          >
                            {isDeleted ? (
                              <p className="italic text-xs text-zinc-400 flex items-center gap-1.5">
                                <Ban className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                                <span>This message was deleted</span>
                              </p>
                            ) : (
                              <>
                                {msg.isHireStarter && (
                                  <p className="text-[10px] font-semibold text-purple-200">
                                    BUSINESS · Free Direct Chat
                                  </p>
                                )}

                                {msg.attachments && msg.attachments.length > 0 && (
                                  <div
                                    className={`grid gap-1.5 ${
                                      msg.attachments.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
                                    }`}
                                  >
                                    {msg.attachments.map((att) =>
                                      att.type === 'image' ? (
                                        <button
                                          key={att.id}
                                          type="button"
                                          onClick={() => setPreviewMedia(att)}
                                          className="block rounded-xl overflow-hidden bg-black/30 focus:outline-none"
                                        >
                                          <img
                                            src={att.url}
                                            alt={att.name}
                                            loading="lazy"
                                            decoding="async"
                                            className="max-h-60 w-full object-cover hover:opacity-95 transition-opacity"
                                          />
                                        </button>
                                      ) : (
                                        <div
                                          key={att.id}
                                          className="rounded-xl overflow-hidden bg-black border border-white/15"
                                        >
                                          <video
                                            src={att.url}
                                            controls
                                            playsInline
                                            preload="metadata"
                                            className="max-h-60 w-full bg-black"
                                          />
                                        </div>
                                      )
                                    )}
                                  </div>
                                )}

                                {msg.bookingQuote && (
                                  <div className="rounded-xl bg-black/35 border border-white/15 p-3 space-y-2.5 text-left">
                                    <div className="flex items-start justify-between gap-2">
                                      <div>
                                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#C4B5FD] flex items-center gap-1">
                                          <Briefcase className="h-3 w-3" />
                                          BUSINESS Booking Quote
                                        </p>
                                        <p className="text-sm font-extrabold text-white mt-0.5">
                                          {msg.bookingQuote.title}
                                        </p>
                                      </div>
                                      <span
                                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                                          msg.bookingQuote.status === 'Accepted'
                                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                            : msg.bookingQuote.status === 'Declined'
                                            ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                                            : msg.bookingQuote.status === 'Completed'
                                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                                            : 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                                        }`}
                                      >
                                        {msg.bookingQuote.status}
                                      </span>
                                    </div>

                                    <p className="font-mono text-base font-extrabold text-emerald-300 tabular-nums">
                                      {(msg.bookingQuote.amountLocal ?? 0).toLocaleString()} {msg.bookingQuote.currency}
                                    </p>

                                    <div className="space-y-1 text-[11px] text-zinc-200">
                                      <p className="flex items-center gap-1.5">
                                        <Calendar className="h-3 w-3 text-[#C4B5FD] shrink-0" />
                                        <span>{msg.bookingQuote.eventDate}</span>
                                      </p>
                                      <p className="flex items-center gap-1.5">
                                        <MapPin className="h-3 w-3 text-[#C4B5FD] shrink-0" />
                                        <span>{msg.bookingQuote.location}</span>
                                      </p>
                                      {msg.bookingQuote.deliverables && (
                                        <p className="text-zinc-300 pt-0.5 leading-snug">
                                          {msg.bookingQuote.deliverables}
                                        </p>
                                      )}
                                    </div>

                                    {onUpdateQuoteStatus && !isMine && msg.bookingQuote.status === 'Pending' && (
                                      <div className="grid grid-cols-2 gap-2 pt-1">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onUpdateQuoteStatus(
                                              activeThread.id,
                                              msg.bookingQuote!.id,
                                              'Accepted'
                                            )
                                          }
                                          className="min-h-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                                        >
                                          Accept Quote
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onUpdateQuoteStatus(
                                              activeThread.id,
                                              msg.bookingQuote!.id,
                                              'Declined'
                                            )
                                          }
                                          className="min-h-[36px] rounded-lg bg-zinc-800 hover:bg-red-600/80 text-zinc-200 text-xs font-semibold"
                                        >
                                          Decline
                                        </button>
                                      </div>
                                    )}

                                    {onUpdateQuoteStatus && msg.bookingQuote.status === 'Accepted' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onUpdateQuoteStatus(
                                            activeThread.id,
                                            msg.bookingQuote!.id,
                                            'Completed'
                                          )
                                        }
                                        className="w-full min-h-[36px] rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                                      >
                                        <CheckCircle2 className="h-3.5 w-3.5" />
                                        Mark Job Completed
                                      </button>
                                    )}
                                  </div>
                                )}

                                {msg.text && <p className="break-words">{msg.text}</p>}
                              </>
                            )}

                            <div
                              className={`flex items-center justify-end gap-1.5 text-[10px] tabular-nums ${
                                isDeleted
                                  ? 'text-zinc-500'
                                  : isMine
                                  ? 'text-purple-200'
                                  : 'text-zinc-500'
                              }`}
                            >
                              {!isDeleted && msg.isEdited && (
                                <span className="italic opacity-80">edited</span>
                              )}
                              <span>{msg.timestamp}</span>
                              {!isDeleted &&
                                isMine &&
                                (msg.status === 'read' ? (
                                  <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="Read" />
                                ) : msg.status === 'delivered' ? (
                                  <CheckCheck className="h-3.5 w-3.5 text-purple-200/85" aria-label="Delivered" />
                                ) : (
                                  <Check className="h-3.5 w-3.5 text-purple-200/75" aria-label="Sent" />
                                ))}
                            </div>
                          </div>
                        </div>

                        {!isDeleted && groupedReactions.length > 0 && (
                          <div
                            className={`mt-1 flex flex-wrap gap-1 ${
                              isMine ? 'justify-end' : 'justify-start'
                            }`}
                          >
                            {groupedReactions.map((r) => (
                              <button
                                key={r.emoji}
                                type="button"
                                onClick={() => onToggleReaction?.(activeThread.id, msg, r.emoji)}
                                className={`min-h-[28px] px-2 py-0.5 rounded-full text-xs border flex items-center gap-1 transition-colors ${
                                  r.reactedByMe
                                    ? 'bg-[#7C3AED]/30 border-[#A78BFA] text-white'
                                    : 'bg-zinc-900 border-zinc-800 text-zinc-200 hover:border-zinc-700'
                                }`}
                              >
                                <span>{r.emoji}</span>
                                {r.count > 1 && (
                                  <span className="text-[10px] font-bold tabular-nums">
                                    {r.count}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
              )}

              {!isPeerBlocked && isPeerTyping && (
                <div className="flex justify-start">
                  <div className="rounded-2xl rounded-bl-sm bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 flex items-center gap-2 text-xs text-zinc-300">
                    <span className="flex items-center gap-1" aria-hidden="true">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce" />
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:300ms]" />
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      {activeParticipant.name} is typing...
                    </span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Editing Banner */}
            {editingMessage && (
              <div className="px-4 py-2 bg-zinc-900 border-t border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#C4B5FD] flex items-center gap-1.5">
                    <Pencil className="h-3 w-3" />
                    Editing message
                  </p>
                  <p className="text-xs text-zinc-400 truncate">{editingMessage.text}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingMessage(null);
                    setDraft('');
                  }}
                  aria-label="Cancel edit"
                  className="min-h-[36px] min-w-[36px] rounded-xl text-zinc-400 hover:text-white flex items-center justify-center shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Attachment Popover Menu */}
            {showAttachMenu && !editingMessage && !isMessagingBlocked && (
              <div className="mx-3 mb-2 p-2 rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl grid grid-cols-3 gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="min-h-[56px] rounded-xl bg-zinc-950 hover:bg-[#7C3AED]/15 border border-zinc-800 hover:border-[#7C3AED]/50 flex flex-col items-center justify-center gap-1 text-xs font-semibold text-white transition-colors"
                >
                  <ImageIcon className="h-5 w-5 text-[#A78BFA]" />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="min-h-[56px] rounded-xl bg-zinc-950 hover:bg-[#7C3AED]/15 border border-zinc-800 hover:border-[#7C3AED]/50 flex flex-col items-center justify-center gap-1 text-xs font-semibold text-white transition-colors"
                >
                  <Video className="h-5 w-5 text-[#A78BFA]" />
                  <span>Video</span>
                </button>
                <button
                  type="button"
                  onClick={() => anyMediaInputRef.current?.click()}
                  className="min-h-[56px] rounded-xl bg-zinc-950 hover:bg-[#7C3AED]/15 border border-zinc-800 hover:border-[#7C3AED]/50 flex flex-col items-center justify-center gap-1 text-xs font-semibold text-white transition-colors"
                >
                  <Paperclip className="h-5 w-5 text-[#A78BFA]" />
                  <span>Photo &amp; Video</span>
                </button>
              </div>
            )}

            {/* Pending Attachments Preview Strip */}
            {pendingAttachments.length > 0 && !editingMessage && (
              <div className="px-3 pt-2.5 pb-1.5 bg-zinc-950 border-t border-zinc-900 flex items-center gap-2.5 overflow-x-auto shrink-0">
                {pendingAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative h-16 w-16 rounded-xl overflow-hidden bg-zinc-900 border border-[#7C3AED]/60 shrink-0"
                  >
                    {att.type === 'image' ? (
                      <img
                        src={att.url}
                        alt={att.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="relative h-full w-full bg-black">
                        <video
                          src={att.url}
                          muted
                          playsInline
                          className="h-full w-full object-cover opacity-80"
                        />
                        <div className="absolute inset-0 flex items-center justify-center">
                          <Play className="h-5 w-5 text-white fill-white drop-shadow" />
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemovePending(att.id)}
                      aria-label={`Remove ${att.name}`}
                      className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/80 text-white flex items-center justify-center hover:bg-red-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Hidden File Inputs for Images & Videos */}
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />
            <input
              ref={videoInputRef}
              type="file"
              accept="video/*"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />
            <input
              ref={anyMediaInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={handleFilesSelected}
              className="hidden"
            />

            {/* Composer Emoji Picker Drawer */}
            {!isMessagingBlocked && showChatEmojiPicker && (
              <div className="px-3 py-2.5 bg-zinc-950 border-t border-zinc-900 shrink-0">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-bold text-zinc-400">
                    Tap an emoji to insert
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowChatEmojiPicker(false)}
                    aria-label="Close emoji picker"
                    className="h-6 w-6 rounded-full bg-zinc-900 text-zinc-400 hover:text-white flex items-center justify-center"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-10 gap-1">
                  {[
                    '❤️', '🔥', '😂', '🙏', '🌹', '🌷', '👏', '🎉', '👑', '⭐',
                    '😍', '🥳', '💯', '✨', '🙌', '😭', '🤝', '😎', '👀', '💎',
                    '🚀', '🦁', '🎶', '🌍', '💃', '💪', '☕', '🎈', '👍', '🥹',
                  ].map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        handleDraftChange(`${draft}${emoji}`);
                        messageInputRef.current?.focus();
                      }}
                      className="h-9 rounded-xl bg-zinc-900 hover:bg-[#7C3AED]/30 active:scale-90 flex items-center justify-center text-lg transition-transform"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Message Input Bar or Blocked Notice */}
            {isMessagingBlocked ? (
              <div className="px-4 py-3.5 bg-zinc-950 border-t border-zinc-900 text-center text-xs text-zinc-400 shrink-0">
                {isPeerBlocked
                  ? `You blocked ${activeParticipant.name}. Unblock to send messages.`
                  : `You cannot send messages to ${activeParticipant.name}.`}
              </div>
            ) : (
              <form
                onSubmit={handleSend}
                className="px-3 py-3 bg-zinc-950 border-t border-zinc-900 flex items-center gap-2 shrink-0"
              >
                {!editingMessage && (
                  <>
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      aria-label="Attach photo from gallery"
                      title="Attach photo from gallery"
                      className={`min-h-[46px] min-w-[46px] rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                        pendingAttachments.length > 0
                          ? 'bg-[#7C3AED]/20 border-[#7C3AED] text-[#C4B5FD]'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white hover:border-[#7C3AED]'
                      }`}
                    >
                      <ImagePlus className="h-5 w-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowAttachMenu((prev) => !prev)}
                      aria-label="More attachment options"
                      title="More attachment options"
                      className={`min-h-[46px] min-w-[46px] rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                        showAttachMenu
                          ? 'bg-[#7C3AED]/20 border-[#7C3AED] text-[#C4B5FD]'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white hover:border-[#7C3AED]'
                      }`}
                    >
                      <Paperclip className="h-4 w-4" />
                    </button>

                    {onSendBookingQuote && (
                      <button
                        type="button"
                        onClick={() => setShowQuoteModal(true)}
                        aria-label="Send BUSINESS Booking Quote"
                        title="Send BUSINESS Quote"
                        className="min-h-[46px] min-w-[46px] rounded-full bg-zinc-900 border border-zinc-800 text-[#A78BFA] hover:border-[#7C3AED] flex items-center justify-center transition-colors shrink-0"
                      >
                        <Briefcase className="h-4 w-4" />
                      </button>
                    )}
                  </>
                )}

                <div className="flex-1 min-h-[46px] bg-zinc-900 border border-zinc-800 focus-within:border-[#7C3AED] rounded-full pl-4 pr-1.5 flex items-center gap-1">
                  <input
                    ref={messageInputRef}
                    type="text"
                    value={draft}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    placeholder={
                      editingMessage
                        ? 'Edit your message...'
                        : pendingAttachments.length > 0
                        ? 'Add a caption (optional)...'
                        : 'Type a message (free)...'
                    }
                    className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowChatEmojiPicker((prev) => !prev)}
                    aria-label="Insert emoji"
                    title="Insert emoji"
                    className={`h-9 w-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                      showChatEmojiPicker
                        ? 'bg-[#7C3AED] text-white'
                        : 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                    }`}
                  >
                    <Smile className="h-4 w-4" />
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={
                    editSaving ||
                    (editingMessage
                      ? !draft.trim()
                      : !draft.trim() && pendingAttachments.length === 0)
                  }
                  aria-label={editingMessage ? 'Save edited message' : 'Send message'}
                  className="min-h-[46px] min-w-[46px] rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
                >
                  {editingMessage ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                </button>
              </form>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="h-16 w-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-4">
              <Lock className="h-7 w-7 text-[#A78BFA]" />
            </div>
            <h2 className="font-display text-lg font-bold text-white">
              SPARK Encrypted Chat
            </h2>
            <p className="text-xs text-zinc-400 mt-1.5 max-w-xs leading-relaxed">
              Select a conversation or tap &ldquo;BUSINESS&rdquo; on any creator profile to start a free WhatsApp-style chat.
            </p>
          </div>
        )}
      </div>

      {/* Send BUSINESS Quote Modal */}
      {showQuoteModal && activeThread && activeParticipant && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Briefcase className="h-4 w-4 text-[#A78BFA]" />
                  Send BUSINESS Booking Quote
                </h3>
                <p className="text-xs text-zinc-400">
                  Zero platform fees · Chat &amp; negotiate directly with {activeParticipant.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowQuoteModal(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitQuote} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Service / Package Title
                </label>
                <input
                  type="text"
                  required
                  value={quoteTitle}
                  onChange={(e) => setQuoteTitle(e.target.value)}
                  placeholder="e.g. Live Dance Set & Promo Reel"
                  className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Price ({countryCfg.currency})
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={quotePriceLocal}
                    onChange={(e) => setQuotePriceLocal(e.target.value)}
                    placeholder="e.g. 250000"
                    className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 font-mono text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Event / Delivery Date
                  </label>
                  <input
                    type="text"
                    value={quoteDate}
                    onChange={(e) => setQuoteDate(e.target.value)}
                    placeholder="e.g. Sat 18:00"
                    className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Location
                </label>
                <input
                  type="text"
                  value={quoteLocation}
                  onChange={(e) => setQuoteLocation(e.target.value)}
                  placeholder="e.g. Kampala / Remote"
                  className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Deliverables
                </label>
                <textarea
                  rows={2}
                  value={quoteDeliverables}
                  onChange={(e) => setQuoteDeliverables(e.target.value)}
                  placeholder="e.g. 2 edited vertical videos + event appearance"
                  className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3 text-xs text-white focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              <button
                type="submit"
                disabled={quoteSubmitting}
                className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-sm font-bold"
              >
                {quoteSubmitting ? 'Sending Quote...' : 'Send BUSINESS Quote'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Fullscreen Media Lightbox */}
      {previewMedia && (
        <div
          onClick={() => setPreviewMedia(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setPreviewMedia(null)}
            aria-label="Close media preview"
            className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-full bg-zinc-900 border border-zinc-700 text-white flex items-center justify-center"
          >
            <X className="h-5 w-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-2xl w-full max-h-[85dvh] flex items-center justify-center"
          >
            {previewMedia.type === 'image' ? (
              <img
                src={previewMedia.url}
                alt={previewMedia.name}
                className="max-h-[85dvh] max-w-full rounded-2xl object-contain"
              />
            ) : (
              <video
                src={previewMedia.url}
                controls
                autoPlay
                playsInline
                className="max-h-[85dvh] max-w-full rounded-2xl bg-black"
              />
            )}
          </div>
        </div>
      )}

      {/* Long-Press Message Action Sheet (Reactions, Edit, Delete for everyone, Report) */}
      {actionMessage && activeThread && (
        <div
          onClick={() => {
            setActionMessage(null);
            setConfirmDeleteId(null);
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-4 space-y-3"
          >
            <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto sm:hidden" />

            {/* Emoji Reaction Bar */}
            <div className="flex items-center justify-between gap-1.5 p-2 rounded-2xl bg-zinc-900 border border-zinc-800">
              {REACTION_EMOJIS.map((emoji) => {
                const alreadyMine = (actionMessage.reactions || []).some(
                  (r) => r.userId === currentUser.id && r.emoji === emoji
                );
                return (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      void onToggleReaction?.(activeThread.id, actionMessage, emoji);
                      setActionMessage(null);
                    }}
                    className={`min-h-[44px] min-w-[44px] rounded-xl text-xl flex items-center justify-center transition-transform active:scale-90 ${
                      alreadyMine
                        ? 'bg-[#7C3AED]/30 border border-[#A78BFA]'
                        : 'hover:bg-zinc-800'
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              {actionMessage.senderId === currentUser.id &&
                !actionMessage.bookingQuote &&
                Boolean(actionMessage.text.trim()) &&
                onEditMessage && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMessage(actionMessage);
                      setDraft(actionMessage.text);
                      setActionMessage(null);
                    }}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-sm font-semibold text-white flex items-center gap-2.5"
                  >
                    <Pencil className="h-4 w-4 text-[#A78BFA]" />
                    Edit message
                  </button>
                )}

              {actionMessage.senderId === currentUser.id && onDeleteMessage && (
                <button
                  type="button"
                  onClick={async () => {
                    if (confirmDeleteId !== actionMessage.id) {
                      setConfirmDeleteId(actionMessage.id);
                      return;
                    }
                    const target = actionMessage;
                    setActionMessage(null);
                    setConfirmDeleteId(null);
                    const ok = await onDeleteMessage(activeThread.id, target);
                    if (!ok) {
                      showTransientNotice('Could not delete message. Ensure SQL patch is applied.');
                    }
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl text-sm font-semibold flex items-center gap-2.5 ${
                    confirmDeleteId === actionMessage.id
                      ? 'bg-red-600 text-white'
                      : 'bg-zinc-900 hover:bg-red-500/15 text-red-400'
                  }`}
                >
                  <Trash2 className="h-4 w-4" />
                  {confirmDeleteId === actionMessage.id
                    ? 'Tap again to delete for everyone'
                    : 'Delete for everyone'}
                </button>
              )}

              {onReportMessage && (
                <button
                  type="button"
                  onClick={() => {
                    setReportTargetMsg(actionMessage);
                    setReportReason(REPORT_REASONS[0]);
                    setReportDetails('');
                    setActionMessage(null);
                  }}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-zinc-900 hover:bg-amber-500/15 text-sm font-semibold text-amber-300 flex items-center gap-2.5"
                >
                  <Flag className="h-4 w-4" />
                  Report message
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setActionMessage(null);
                  setConfirmDeleteId(null);
                }}
                className="w-full min-h-[44px] rounded-xl bg-zinc-900/60 border border-zinc-800 text-xs font-semibold text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Message Modal */}
      {reportTargetMsg && activeThread && (
        <div
          onClick={() => setReportTargetMsg(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (!onReportMessage) return;
              setReportBusy(true);
              try {
                const ok = await onReportMessage(
                  activeThread.id,
                  reportTargetMsg,
                  reportReason,
                  reportDetails
                );
                setReportTargetMsg(null);
                setReportDetails('');
                showTransientNotice(
                  ok
                    ? 'Report submitted. Thank you for keeping SPARK safe.'
                    : 'Could not submit report. Please try again.'
                );
              } finally {
                setReportBusy(false);
              }
            }}
            className="w-full max-w-md rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                Report Message
              </h3>
              <button
                type="button"
                onClick={() => setReportTargetMsg(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-zinc-300">Select reason</p>
              <div className="space-y-1.5">
                {REPORT_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setReportReason(reason)}
                    className={`w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold border flex items-center justify-between ${
                      reportReason === reason
                        ? 'bg-[#7C3AED]/20 border-[#7C3AED] text-white'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <span>{reason}</span>
                    {reportReason === reason && <Check className="h-4 w-4 text-[#A78BFA]" />}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1">
                Details (optional)
              </label>
              <textarea
                rows={2}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Share extra context for our safety team..."
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3 text-xs text-white focus:outline-none focus:border-[#7C3AED]"
              />
            </div>

            <button
              type="submit"
              disabled={reportBusy}
              className="w-full min-h-[46px] rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black text-sm font-bold"
            >
              {reportBusy ? 'Submitting Report...' : 'Submit Report'}
            </button>
          </form>
        </div>
      )}

      {/* Notification Preferences Screen Modal */}
      {showNotifPrefsModal && (
        <div
          onClick={() => setShowNotifPrefsModal(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-zinc-950 border border-zinc-800 max-h-[85dvh] flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-zinc-900 flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[#A78BFA]" />
                  Notification Preferences
                </h3>
                <p className="text-xs text-zinc-400">
                  Saved directly to your account preferences
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNotifPrefsModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              <button
                type="button"
                disabled={notifPrefsSaving}
                onClick={async () => {
                  const nextPrefs: NotificationPreferences = {
                    ...myNotifPrefs,
                    masterEnabled: myNotifPrefs.masterEnabled === false,
                  };
                  setNotifPrefsSaving(true);
                  setNotifPrefsError(null);
                  try {
                    const res = await onUpdateNotificationPrefs?.(nextPrefs);
                    if (res && typeof res === 'object') {
                      if (!res.ok) {
                        reportConnectionWeak('Chat notification preferences', res.error);
                      } else if (res.warning) {
                        if (isTechnicalErrorMessage(res.warning)) {
                          reportConnectionWeak('Chat notification preferences', res.warning);
                        } else {
                          setNotifPrefsError(res.warning);
                        }
                      }
                    }
                  } finally {
                    setNotifPrefsSaving(false);
                  }
                }}
                className="w-full min-h-[54px] px-3.5 py-2.5 rounded-xl bg-zinc-900/90 border border-zinc-700 flex items-center justify-between text-left"
              >
                <div>
                  <span className="text-xs font-bold text-white block">
                    Allow Spark to send you notifications
                  </span>
                  <span className="text-[10px] text-zinc-400">
                    Controls in-app and Web Push notifications
                  </span>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 ${
                    myNotifPrefs.masterEnabled !== false
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {notifPrefsSaving
                    ? '...'
                    : myNotifPrefs.masterEnabled !== false
                      ? 'ON'
                      : 'OFF'}
                </span>
              </button>

              {notifPrefsError && (
                <div className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-700/80">
                  <p className="text-[11px] text-amber-200 leading-relaxed">
                    {notifPrefsError}
                  </p>
                </div>
              )}

              {(
                [
                  { key: 'messages', label: 'Direct & Business Chat Messages' },
                  { key: 'enquiries', label: 'BUSINESS Enquiries & Replies' },
                  { key: 'likes', label: 'Video Likes' },
                  { key: 'comments', label: 'Video Comments & Replies' },
                  { key: 'followers', label: 'New Followers & New Posts' },
                  { key: 'gifts', label: 'Live Gifts' },
                  { key: 'live', label: 'Accounts Going Live' },
                ] as const
              ).map((item) => {
                const allowAll = myNotifPrefs.masterEnabled !== false;
                const enabled = myNotifPrefs[item.key] !== false;
                return (
                  <button
                    key={item.key}
                    type="button"
                    disabled={notifPrefsSaving || !allowAll}
                    onClick={async () => {
                      const nextPrefs: NotificationPreferences = {
                        ...myNotifPrefs,
                        [item.key]: !enabled,
                      };
                      setNotifPrefsSaving(true);
                      try {
                        await onUpdateNotificationPrefs?.(nextPrefs);
                      } finally {
                        setNotifPrefsSaving(false);
                      }
                    }}
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-zinc-900/70 border border-zinc-800 flex items-center justify-between text-left hover:border-zinc-700 ${
                      !allowAll ? 'opacity-45 cursor-not-allowed' : ''
                    }`}
                  >
                    <span className="text-xs font-semibold text-white">{item.label}</span>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                        enabled && allowAll
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {enabled && allowAll ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
