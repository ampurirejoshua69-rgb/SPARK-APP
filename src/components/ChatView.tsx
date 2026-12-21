import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Briefcase,
  Calendar,
  CheckCheck,
  CheckCircle2,
  Coins,
  FileText,
  Gift,
  Heart,
  Image as ImageIcon,
  Lock,
  MapPin,
  MessageCircle,
  MessageSquare,
  Paperclip,
  Play,
  Radio,
  Search,
  Send,
  Sparkles,
  User as UserIcon,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { getCountryConfig, getCountryFlag, localAmountToUgx } from '../lib/currency';
import { sparkRealtime } from '../lib/realtime';
import {
  BookingQuote,
  BookingQuoteStatus,
  BusinessEnquiry,
  ChatAttachment,
  ChatThread,
  NotificationItem,
  User,
} from '../types';
import { isNotificationAllowedByPrefs } from './NotificationsModal';
import { VerifiedBadge } from './VerifiedBadge';

interface ChatViewProps {
  currentUser: User;
  users: User[];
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
  chats,
  enquiries = [],
  notifications = [],
  activeThreadId,
  typingThreadId,
  onSelectThread,
  onSendMessage,
  onSendBookingQuote,
  onUpdateQuoteStatus,
  onReplyEnquiry,
  onUpdateEnquiryStatus,
  onMarkAllNotificationsRead,
  onClickNotification,
  onOpenProfile,
}) => {
  const [inboxSection, setInboxSection] = useState<'messages' | 'enquiries' | 'notifications'>('messages');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyBusyId, setReplyBusyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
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

  const myEnquiries = enquiries.filter(
    (e) => e.creatorId === currentUser.id || e.senderId === currentUser.id
  );
  const visibleNotifications = notifications.filter((n) =>
    isNotificationAllowedByPrefs(n, currentUser.notificationPrefs)
  );
  const unreadNotifCount = visibleNotifications.filter((n) => !n.read).length;

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const anyMediaInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);

  const countryCfg = getCountryConfig(currentUser.country);
  const activeThread = chats.find((c) => c.id === activeThreadId) || null;
  const activeParticipant = activeThread
    ? users.find((u) => u.id === activeThread.participantId) || null
    : null;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, typingThreadId]);

  useEffect(() => {
    setPendingAttachments([]);
    setShowAttachMenu(false);
    setShowQuoteModal(false);
  }, [activeThreadId]);

  const filteredChats = chats.filter((chat) => {
    const participant = users.find((u) => u.id === chat.participantId);
    if (!participant) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      participant.name.toLowerCase().includes(q) ||
      participant.handle.toLowerCase().includes(q) ||
      chat.lastMessage.toLowerCase().includes(q)
    );
  });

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

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread) return;
    if (!draft.trim() && pendingAttachments.length === 0) return;

    onSendMessage(
      activeThread.id,
      draft.trim(),
      pendingAttachments.length > 0 ? pendingAttachments : undefined
    );
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    sparkRealtime.send('chat:typing', { threadId: activeThread.id, isTyping: false });
    setDraft('');
    setPendingAttachments([]);
    setShowAttachMenu(false);
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!activeThread) return;
    const now = Date.now();
    if (value.trim() && now - lastTypingEmitRef.current > 1200) {
      lastTypingEmitRef.current = now;
      sparkRealtime.send('chat:typing', { threadId: activeThread.id, isTyping: true });
    }
    if (typingTimeoutRef.current) {
      window.clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = window.setTimeout(() => {
      sparkRealtime.send('chat:typing', { threadId: activeThread.id, isTyping: false });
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
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-xl font-extrabold tracking-tight text-white">
                Inbox
              </h1>
              <p className="text-xs text-zinc-400">
                Conversations, BUSINESS Enquiries &amp; real notifications
              </p>
            </div>
            <span className="text-xs font-semibold text-[#A78BFA] flex items-center gap-1">
              <Lock className="h-3.5 w-3.5" />
              E2E
            </span>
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
              Chats ({chats.length})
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
                const participant = users.find((u) => u.id === chat.participantId);
                if (!participant) return null;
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
                      <img
                        src={participant.avatar}
                        alt={participant.name}
                        className="h-12 w-12 rounded-full object-cover border border-zinc-800"
                        referrerPolicy="no-referrer"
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
                          <img
                            src={peer?.avatar || enq.senderAvatar}
                            alt={peer?.name || enq.senderName}
                            className="h-9 w-9 rounded-full object-cover border border-zinc-700 shrink-0"
                            referrerPolicy="no-referrer"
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
              {visibleNotifications.length > 0 && onMarkAllNotificationsRead && (
                <div className="px-4 py-2 flex items-center justify-between bg-zinc-950">
                  <span className="text-[11px] text-zinc-400">
                    Real DB notifications ({visibleNotifications.length})
                  </span>
                  <button
                    type="button"
                    onClick={onMarkAllNotificationsRead}
                    className="text-[11px] font-bold text-[#A78BFA] hover:text-white"
                  >
                    Mark all read
                  </button>
                </div>
              )}
              {visibleNotifications.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <Bell className="h-8 w-8 text-[#A78BFA] mx-auto" />
                  <p className="text-xs font-semibold text-white">No notifications yet</p>
                  <p className="text-[11px] text-zinc-500">
                    Real likes, comments, enquiries, milestones, and payments appear here.
                  </p>
                </div>
              ) : (
                visibleNotifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onClickNotification?.(item)}
                    className={`w-full px-4 py-3.5 flex items-start gap-3 text-left hover:bg-zinc-900/70 transition-colors ${
                      !item.read ? 'bg-[#8000FF]/10' : ''
                    }`}
                  >
                    <div className="h-8 w-8 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center shrink-0 mt-0.5">
                      {item.type === 'like' ? (
                        <Heart className="h-4 w-4 text-rose-400" />
                      ) : item.type === 'comment' ? (
                        <MessageSquare className="h-4 w-4 text-emerald-400" />
                      ) : item.type === 'follower' ? (
                        <UserPlus className="h-4 w-4 text-sky-400" />
                      ) : item.type === 'enquiry' ? (
                        <Briefcase className="h-4 w-4 text-[#FF8A00]" />
                      ) : item.type === 'gift' ? (
                        <Gift className="h-4 w-4 text-amber-400" />
                      ) : item.type === 'live' ? (
                        <Radio className="h-4 w-4 text-red-500" />
                      ) : item.type === 'payment' ? (
                        <Coins className="h-4 w-4 text-emerald-400" />
                      ) : item.type === 'milestone' ? (
                        <Sparkles className="h-4 w-4 text-[#C4B5FD]" />
                      ) : (
                        <MessageCircle className="h-4 w-4 text-[#A78BFA]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-white truncate">{item.title}</p>
                        <span className="text-[10px] text-zinc-500 shrink-0">{item.time}</span>
                      </div>
                      <p className="text-[11px] text-zinc-300 mt-0.5 leading-relaxed">
                        {item.body}
                      </p>
                    </div>
                  </button>
                ))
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
            {/* Top Chat Header */}
            <div className="px-3 py-2.5 bg-zinc-950 border-b border-zinc-900 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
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
                  <img
                    src={activeParticipant.avatar}
                    alt={activeParticipant.name}
                    className="h-10 w-10 rounded-full object-cover border border-[#7C3AED]/50 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="font-display font-bold text-sm text-white truncate">
                        {activeParticipant.name}
                      </p>
                      <VerifiedBadge followersCount={activeParticipant.followersCount} size="sm" />
                    </div>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {typingThreadId === activeThread.id
                        ? 'typing...'
                        : activeParticipant.online
                        ? 'Online'
                        : activeParticipant.lastSeen}
                    </p>
                  </div>
                </button>
              </div>

              <button
                type="button"
                onClick={() => onOpenProfile(activeParticipant.id)}
                className="min-h-[40px] px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-200 hover:border-[#7C3AED] flex items-center gap-1.5 shrink-0"
              >
                <UserIcon className="h-3.5 w-3.5" />
                Profile
              </button>
            </div>

            {/* End-to-End Encryption Banner (Top of every chat, like WhatsApp) */}
            {/* Connect real E2E encryption later */}
            <div className="px-4 py-2 bg-zinc-950/80 border-b border-zinc-900/60 flex items-center justify-center gap-1.5 text-[11px] text-zinc-400 shrink-0">
              <Lock className="h-3 w-3 text-[#A78BFA] shrink-0" />
              <span>Messages are end-to-end encrypted</span>
            </div>

            {/* Message Thread */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-gradient-to-b from-black via-zinc-950/60 to-black">
              <div className="text-center py-1">
                <span className="text-[11px] text-zinc-500">
                  Chatting and BUSINESS on SPARK is 100% free · Ask price directly in chat
                </span>
              </div>

              {activeThread.messages.map((msg) => {
                const isMine = msg.senderId === currentUser.id;
                return (
                  <div
                    key={msg.id}
                    className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed space-y-2 ${
                        isMine
                          ? 'bg-[#7C3AED] text-white rounded-br-sm'
                          : 'bg-zinc-900 text-zinc-100 border border-zinc-800 rounded-bl-sm'
                      }`}
                    >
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
                            {msg.bookingQuote.amountLocal.toLocaleString()} {msg.bookingQuote.currency}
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

                      <div
                        className={`flex items-center justify-end gap-1 text-[10px] tabular-nums ${
                          isMine ? 'text-purple-200' : 'text-zinc-500'
                        }`}
                      >
                        <span>{msg.timestamp}</span>
                        {isMine && <CheckCheck className="h-3.5 w-3.5" />}
                      </div>
                    </div>
                  </div>
                );
              })}

              {typingThreadId === activeThread.id && (
                <div className="flex justify-start">
                  <div className="rounded-2xl rounded-bl-sm bg-zinc-900 border border-zinc-800 px-4 py-2.5 text-xs text-zinc-400">
                    {activeParticipant.name} is typing...
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Attachment Popover Menu */}
            {showAttachMenu && (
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
            {pendingAttachments.length > 0 && (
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

            {/* Message Input Bar */}
            <form
              onSubmit={handleSend}
              className="px-3 py-3 bg-zinc-950 border-t border-zinc-900 flex items-center gap-2 shrink-0"
            >
              <button
                type="button"
                onClick={() => setShowAttachMenu((prev) => !prev)}
                aria-label="Attach image or video"
                title="Attach photo or video"
                className={`min-h-[46px] min-w-[46px] rounded-full border flex items-center justify-center transition-colors shrink-0 ${
                  showAttachMenu || pendingAttachments.length > 0
                    ? 'bg-[#7C3AED]/20 border-[#7C3AED] text-[#C4B5FD]'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white hover:border-[#7C3AED]'
                }`}
              >
                <Paperclip className="h-5 w-5" />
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

              <input
                type="text"
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                placeholder={
                  pendingAttachments.length > 0
                    ? 'Add a caption (optional)...'
                    : 'Type a message (free)...'
                }
                className="flex-1 min-h-[46px] bg-zinc-900 border border-zinc-800 rounded-full px-4 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
              <button
                type="submit"
                disabled={!draft.trim() && pendingAttachments.length === 0}
                aria-label="Send message"
                className="min-h-[46px] min-w-[46px] rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-40 text-white flex items-center justify-center transition-colors shrink-0"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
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
    </div>
  );
};
