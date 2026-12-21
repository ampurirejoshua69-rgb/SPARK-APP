import { useEffect, useState } from 'react';
import {
  Bell,
  Coins,
  Compass,
  Home,
  MessageCircle,
  Plus,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { GIFTS, SPARK_LOGO, UGX_PER_COIN } from './data/seedData';
import { formatMoneyFromUgx } from './lib/currency';
import {
  loadAppState,
  loginUserInDb,
  registerUserInDb,
  saveAppState,
} from './lib/supabase';
import {
  AppState,
  BoostPackage,
  CashOutRecord,
  ChatAttachment,
  ChatMessage,
  ChatThread,
  CoinPackage,
  CountryCode,
  CreatorReview,
  CropAspect,
  GiftId,
  LiveStream,
  MediaOverlayItem,
  NavTab,
  NotificationItem,
  PrivacySetting,
  StickerOverlayItem,
  StoryItem,
  TextOverlayItem,
  UserRole,
  VideoCategory,
  VideoFilterId,
  VideoPost,
} from './types';
import { SplashScreen } from './components/SplashScreen';
import { AuthScreen } from './components/AuthScreen';
import { HomeFeed } from './components/HomeFeed';
import { DiscoverView } from './components/DiscoverView';
import { CreateView } from './components/CreateView';
import { CameraRecordScreen, CapturedMediaPayload } from './components/CameraRecordScreen';
import { PostEditScreen } from './components/PostEditScreen';
import { ChatView } from './components/ChatView';
import { ProfileView } from './components/ProfileView';
import { CreatorProfileModal } from './components/CreatorProfileModal';
import { LiveStreamView } from './components/LiveStreamView';
import { WalletModal } from './components/WalletModal';
import { NotificationsModal } from './components/NotificationsModal';
import { AdminDashboardModal } from './components/AdminDashboardModal';
import { BoostModal } from './components/BoostModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { VerifiedBadge } from './components/VerifiedBadge';

const formatTimeNow = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const buildCreatorReply = (
  creatorName: string,
  userMessage: string,
  hasAttachments?: boolean
): string => {
  const lower = userMessage.toLowerCase();
  if (hasAttachments) {
    return `Thanks for sending the reference media! I can definitely work with this style for ${creatorName}'s booking. Let me know your date and location.`;
  }
  if (lower.includes('business') || lower.includes('hire') || lower.includes('available')) {
    return `Hi! Thanks for reaching out to ${creatorName}. Yes, I am available for BUSINESS! Tell me the date, location, and what you need so I can share a custom quote.`;
  }
  if (lower.includes('price') || lower.includes('how much') || lower.includes('cost') || lower.includes('rate')) {
    return `My rates depend on the shoot duration and deliverables. Let me know your budget range and timeline and we can lock it in right here!`;
  }
  return `Got it! Sounds good — let's coordinate the details right here in chat.`;
};

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [state, setState] = useState<AppState>(() => loadAppState());
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [profileSubTab, setProfileSubTab] = useState<'videos' | 'saved' | 'business' | 'earnings'>('videos');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [typingThreadId, setTypingThreadId] = useState<string | null>(null);
  const [profileModalUserId, setProfileModalUserId] = useState<string | null>(null);
  const [profileModalTab, setProfileModalTab] = useState<'profile' | 'business'>('profile');
  const [activeLiveId, setActiveLiveId] = useState<string | null>(null);
  const [showWallet, setShowWallet] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showAdminDashboard, setShowAdminDashboard] = useState(false);
  const [boostVideoId, setBoostVideoId] = useState<string | null>(null);
  const [discoverInitialQuery, setDiscoverInitialQuery] = useState('');
  const [createInitialMode, setCreateInitialMode] = useState<'video' | 'live'>('video');
  const [createInitialSoundId, setCreateInitialSoundId] = useState<string | undefined>(undefined);
  const [remixDraft, setRemixDraft] = useState<{ source: VideoPost; type: 'duet' | 'stitch' } | null>(null);
  const [studioOverlay, setStudioOverlay] = useState<'none' | 'camera' | 'edit'>('none');
  const [capturedMedia, setCapturedMedia] = useState<CapturedMediaPayload | null>(null);

  useEffect(() => {
    saveAppState(state);
  }, [state]);

  // Automatically expire 24-hour SPARK Stories every minute
  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setState((prev) => {
        const active = prev.stories.filter((s) => s.expiresAt > now);
        if (active.length === prev.stories.length) return prev;
        return { ...prev, stories: active };
      });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const currentUser =
    state.users.find((u) => u.id === state.currentUserId) || null;

  const unreadChatsCount = state.chats.reduce((sum, c) => sum + c.unreadCount, 0);
  const unreadNotificationsCount = state.notifications.filter((n) => !n.read).length;

  // Auth Handlers
  const handleLogin = (phone: string, password: string): string | null => {
    const res = loginUserInDb(state, phone, password);
    if (res.error) return res.error;
    setState(res.nextState);
    return null;
  };

  const handleSignup = (payload: {
    name: string;
    phone: string;
    password: string;
    role: UserRole;
    country: CountryCode;
  }): string | null => {
    const res = registerUserInDb(state, payload);
    if (res.error) return res.error;
    setState(res.nextState);
    return null;
  };

  const handleDemoLogin = () => {
    setState((prev) => ({
      ...prev,
      currentUserId: 'user-demo',
    }));
  };

  const handleLogout = () => {
    setState((prev) => ({
      ...prev,
      currentUserId: null,
    }));
    setActiveTab('home');
    setActiveThreadId(null);
  };

  // Feed Actions
  const handleToggleLike = (videoId: string) => {
    if (!currentUser) return;
    setState((prev) => {
      const target = prev.videos.find((v) => v.id === videoId);
      const willLike = target ? !target.likedByMe : false;
      const nextVideos = prev.videos.map((v) =>
        v.id === videoId
          ? {
              ...v,
              likedByMe: !v.likedByMe,
              likesCount: v.likedByMe ? Math.max(0, v.likesCount - 1) : v.likesCount + 1,
            }
          : v
      );

      const extraNotifications =
        willLike && target && target.creatorId === currentUser.id
          ? [
              {
                id: `notif-${Date.now()}`,
                type: 'like' as const,
                title: 'New Like',
                body: `${currentUser.name} liked "${target.title}".`,
                time: 'Just now',
                read: false,
              },
              ...prev.notifications,
            ]
          : prev.notifications;

      return { ...prev, videos: nextVideos, notifications: extraNotifications };
    });
  };

  const handleAddComment = (videoId: string, text: string) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      videos: prev.videos.map((v) =>
        v.id === videoId
          ? {
              ...v,
              comments: [
                ...v.comments,
                {
                  id: `c-${Date.now()}`,
                  userId: currentUser.id,
                  userName: currentUser.name,
                  userHandle: currentUser.handle,
                  userAvatar: currentUser.avatar,
                  text,
                  createdAt: 'Just now',
                },
              ],
            }
          : v
      ),
    }));
  };

  const handleShareVideo = (videoId: string) => {
    setState((prev) => ({
      ...prev,
      videos: prev.videos.map((v) =>
        v.id === videoId ? { ...v, sharesCount: v.sharesCount + 1 } : v
      ),
    }));
  };

  const handleToggleSaveVideo = (videoId: string) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => {
        if (u.id !== currentUser.id) return u;
        const alreadySaved = u.savedVideoIds.includes(videoId);
        return {
          ...u,
          savedVideoIds: alreadySaved
            ? u.savedVideoIds.filter((id) => id !== videoId)
            : [videoId, ...u.savedVideoIds],
        };
      }),
    }));
  };

  const handleUpdateProfile = (updates: {
    name?: string;
    bio?: string;
    skills?: string[];
    country?: CountryCode;
    avatar?: string;
    businessDescription?: string;
    businessLocation?: string;
    businessPhotos?: string[];
  }) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === currentUser.id
          ? {
              ...u,
              ...updates,
              businessPhotos: updates.businessPhotos
                ? updates.businessPhotos.slice(0, 10)
                : u.businessPhotos,
            }
          : u
      ),
    }));
  };

  const handleOpenBusinessTab = (creatorId: string) => {
    if (!currentUser) return;
    if (creatorId === currentUser.id) {
      setProfileModalUserId(null);
      setProfileSubTab('business');
      setActiveTab('profile');
      return;
    }
    setProfileModalTab('business');
    setProfileModalUserId(creatorId);
  };

  const handleAddCreatorReview = (
    creatorId: string,
    rating: number,
    comment: string
  ) => {
    if (!currentUser) return;
    const newReview: CreatorReview = {
      id: `rev-${Date.now()}`,
      creatorId,
      reviewerId: currentUser.id,
      reviewerName: currentUser.name,
      reviewerAvatar: currentUser.avatar,
      rating,
      comment,
      createdAt: 'Just now',
    };
    setState((prev) => ({
      ...prev,
      reviews: [newReview, ...prev.reviews],
      users: prev.users.map((u) => {
        if (u.id !== creatorId) return u;
        const nextCount = u.reviewsCount + 1;
        const nextRating = Number(
          (((u.rating * u.reviewsCount) + rating) / nextCount).toFixed(1)
        );
        return {
          ...u,
          rating: nextRating,
          reviewsCount: nextCount,
        };
      }),
    }));
  };

  const handleToggleFollow = (creatorId: string) => {
    if (!currentUser || creatorId === currentUser.id) return;
    setState((prev) => {
      const me = prev.users.find((u) => u.id === currentUser.id);
      if (!me) return prev;
      const isFollowing = me.followingIds.includes(creatorId);
      const targetCreator = prev.users.find((u) => u.id === creatorId);

      const nextUsers = prev.users.map((u) => {
        if (u.id === currentUser.id) {
          return {
            ...u,
            followingIds: isFollowing
              ? u.followingIds.filter((id) => id !== creatorId)
              : [...u.followingIds, creatorId],
          };
        }
        if (u.id === creatorId) {
          return {
            ...u,
            followersCount: isFollowing
              ? Math.max(0, u.followersCount - 1)
              : u.followersCount + 1,
          };
        }
        return u;
      });

      const nextNotifications =
        !isFollowing && targetCreator
          ? [
              {
                id: `notif-${Date.now()}`,
                type: 'follower' as const,
                title: 'New Follower',
                body: `You started following ${targetCreator.name}.`,
                time: 'Just now',
                read: false,
                targetUserId: creatorId,
              },
              ...prev.notifications,
            ]
          : prev.notifications;

      return { ...prev, users: nextUsers, notifications: nextNotifications };
    });
  };

  // WhatsApp-style FREE Hire & Chat Actions
  const scheduleCreatorReply = (
    threadId: string,
    creatorId: string,
    userMessage: string,
    hasAttachments = false
  ) => {
    const creator = state.users.find((u) => u.id === creatorId);
    if (!creator) return;
    setTypingThreadId(threadId);
    setTimeout(() => {
      const replyText = buildCreatorReply(creator.name, userMessage, hasAttachments);
      const replyMsg: ChatMessage = {
        id: `msg-reply-${Date.now()}`,
        senderId: creatorId,
        text: replyText,
        timestamp: formatTimeNow(),
        status: 'read',
      };
      setState((prev) => ({
        ...prev,
        chats: prev.chats.map((c) =>
          c.id === threadId
            ? {
                ...c,
                lastMessage: replyText,
                lastMessageTime: replyMsg.timestamp,
                messages: [...c.messages, replyMsg],
              }
            : c
        ),
        notifications: [
          {
            id: `notif-msg-${Date.now()}`,
            type: 'message',
            title: 'New Message',
            body: `${creator.name}: "${replyText.slice(0, 65)}..."`,
            time: 'Just now',
            read: false,
            targetUserId: creatorId,
          },
          ...prev.notifications,
        ],
      }));
      setTypingThreadId((curr) => (curr === threadId ? null : curr));
    }, 1100);
  };

  const openChatWithUser = (creatorId: string, autoHireMessage: boolean) => {
    if (!currentUser) return;
    if (creatorId === currentUser.id) {
      setProfileModalUserId(null);
      setActiveTab('chat');
      return;
    }

    const hireText = 'Hi, I want to do BUSINESS with you. Are you available?';
    const nowTime = formatTimeNow();
    const existingThread = state.chats.find((c) => c.participantId === creatorId);
    const targetThreadId = existingThread
      ? existingThread.id
      : `chat-${creatorId}-${Date.now()}`;

    setState((prev) => {
      const existing = prev.chats.find((c) => c.participantId === creatorId);
      if (existing) {
        if (!autoHireMessage) {
          return {
            ...prev,
            chats: prev.chats.map((c) =>
              c.id === existing.id ? { ...c, unreadCount: 0 } : c
            ),
          };
        }
        const hireMsg: ChatMessage = {
          id: `msg-${Date.now()}`,
          senderId: currentUser.id,
          text: hireText,
          timestamp: nowTime,
          isHireStarter: true,
          status: 'read',
        };
        return {
          ...prev,
          chats: prev.chats.map((c) =>
            c.id === existing.id
              ? {
                  ...c,
                  lastMessage: hireText,
                  lastMessageTime: nowTime,
                  unreadCount: 0,
                  messages: [...c.messages, hireMsg],
                }
              : c
          ),
        };
      }

      const initialMessages: ChatMessage[] = autoHireMessage
        ? [
            {
              id: `msg-${Date.now()}`,
              senderId: currentUser.id,
              text: hireText,
              timestamp: nowTime,
              isHireStarter: true,
              status: 'read',
            },
          ]
        : [];

      const newThread: ChatThread = {
        id: targetThreadId,
        participantId: creatorId,
        lastMessage: autoHireMessage ? hireText : 'Start a free conversation',
        lastMessageTime: nowTime,
        unreadCount: 0,
        messages: initialMessages,
      };

      return {
        ...prev,
        chats: [newThread, ...prev.chats],
      };
    });

    setProfileModalUserId(null);
    setActiveTab('chat');
    setActiveThreadId(targetThreadId);
    if (autoHireMessage) {
      scheduleCreatorReply(targetThreadId, creatorId, hireText);
    }
  };

  const handleSelectThread = (threadId: string | null) => {
    setActiveThreadId(threadId);
    if (!threadId) return;
    setState((prev) => ({
      ...prev,
      chats: prev.chats.map((c) =>
        c.id === threadId ? { ...c, unreadCount: 0 } : c
      ),
    }));
  };

  const handleSendMessage = (
    threadId: string,
    text: string,
    attachments?: ChatAttachment[]
  ) => {
    if (!currentUser) return;
    const thread = state.chats.find((c) => c.id === threadId);
    if (!thread) return;
    const hasAttachments = !!(attachments && attachments.length > 0);
    if (!text.trim() && !hasAttachments) return;

    const nowTime = formatTimeNow();
    const newMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      senderId: currentUser.id,
      text: text.trim(),
      attachments: hasAttachments ? attachments : undefined,
      timestamp: nowTime,
      status: 'read',
    };

    const previewLabel = text.trim()
      ? text.trim()
      : attachments!.length === 1
      ? attachments![0].type === 'video'
        ? 'Video attachment'
        : 'Photo attachment'
      : `${attachments!.length} media attachments`;

    setState((prev) => ({
      ...prev,
      chats: prev.chats.map((c) =>
        c.id === threadId
          ? {
              ...c,
              lastMessage: previewLabel,
              lastMessageTime: nowTime,
              messages: [...c.messages, newMsg],
            }
          : c
      ),
    }));

    scheduleCreatorReply(threadId, thread.participantId, text, hasAttachments);
  };

  // Create Video (Phase 6 & Camera Studio Screen 2)
  const handlePostVideo = (payload: {
    title: string;
    caption: string;
    hashtags: string[];
    category: VideoCategory;
    mediaUrl: string;
    isVideoFile: boolean;
    soundId?: string;
    soundName?: string;
    filterId?: VideoFilterId;
    qualityLabel?: string;
    privacy?: PrivacySetting;
    textOverlays?: TextOverlayItem[];
    stickers?: StickerOverlayItem[];
    overlays?: MediaOverlayItem[];
    cropAspect?: CropAspect;
    playbackRate?: number;
    remixType?: 'duet' | 'stitch';
    remixSourceId?: string;
  }) => {
    if (!currentUser) return;
    const newVideo: VideoPost = {
      id: `vid-${Date.now()}`,
      creatorId: currentUser.id,
      title: payload.title,
      caption: payload.caption,
      hashtags: payload.hashtags,
      category: payload.category,
      mediaUrl: payload.mediaUrl,
      isVideoFile: payload.isVideoFile,
      likesCount: 0,
      likedByMe: false,
      sharesCount: 0,
      comments: [],
      createdAt: 'Just now',
      soundId: payload.soundId,
      soundName: payload.soundName || `Original Audio · ${currentUser.name}`,
      remixType: payload.remixType,
      remixSourceId: payload.remixSourceId,
      filterId: payload.filterId,
      qualityLabel: payload.qualityLabel,
      privacy: payload.privacy,
      textOverlays: payload.textOverlays,
      stickers: payload.stickers,
      overlays: payload.overlays,
      cropAspect: payload.cropAspect,
      playbackRate: payload.playbackRate,
    };

    setState((prev) => ({
      ...prev,
      videos: [newVideo, ...prev.videos],
    }));
    setStudioOverlay('none');
    setCapturedMedia(null);
    setCreateInitialSoundId(undefined);
    setRemixDraft(null);
    setActiveTab('home');
  };

  // Post 24-Hour SPARK Story
  const handlePostStory = (payload: {
    mediaUrl: string;
    isVideoFile: boolean;
    filterId?: VideoFilterId;
    soundId?: string;
    soundName?: string;
    textOverlays: TextOverlayItem[];
    stickers: StickerOverlayItem[];
    overlays?: MediaOverlayItem[];
    cropAspect: CropAspect;
    playbackRate: number;
    privacy: PrivacySetting;
  }) => {
    if (!currentUser) return;
    const createdAt = Date.now();
    const newStory: StoryItem = {
      id: `story-${createdAt}`,
      creatorId: currentUser.id,
      mediaUrl: payload.mediaUrl,
      isVideoFile: payload.isVideoFile,
      filterId: payload.filterId,
      soundId: payload.soundId,
      soundName: payload.soundName,
      textOverlays: payload.textOverlays,
      stickers: payload.stickers,
      overlays: payload.overlays,
      cropAspect: payload.cropAspect,
      playbackRate: payload.playbackRate,
      privacy: payload.privacy,
      createdAt,
      expiresAt: createdAt + 24 * 60 * 60 * 1000,
    };

    setState((prev) => ({
      ...prev,
      stories: [newStory, ...prev.stories],
    }));
    setStudioOverlay('none');
    setCapturedMedia(null);
    setActiveTab('home');
  };

  const handleDeleteStory = (storyId: string) => {
    setState((prev) => ({
      ...prev,
      stories: prev.stories.filter((s) => s.id !== storyId),
    }));
  };

  // Go Live & Live Gifting (Phase 4)
  const handleStartLive = (title: string, category: VideoCategory) => {
    if (!currentUser) return;
    const newLive: LiveStream = {
      id: `live-${Date.now()}`,
      creatorId: currentUser.id,
      title,
      category,
      coverImage: currentUser.avatar,
      isLive: true,
      viewersCount: 18,
      peakViewers: 18,
      heartsCount: 0,
      diamondsEarned: 0,
      sparkEarned: 0,
      giftsCount: 0,
      startedAt: Date.now(),
      comments: [
        { id: `lc-${Date.now()}`, userName: 'Zara K.', text: 'Just joined your live! 💜' },
      ],
    };

    setState((prev) => ({
      ...prev,
      liveStreams: [newLive, ...prev.liveStreams],
      notifications: [
        {
          id: `notif-live-${Date.now()}`,
          type: 'live',
          title: 'Live Started',
          body: `${currentUser.name} started a live stream: "${title}"`,
          time: 'Just now',
          read: false,
          targetLiveId: newLive.id,
        },
        ...prev.notifications,
      ],
    }));
    setActiveLiveId(newLive.id);
  };

  const handleEndLive = (liveId: string) => {
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId ? { ...l, isLive: false } : l
      ),
    }));
  };

  const handleLiveHeart = (liveId: string) => {
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId ? { ...l, heartsCount: l.heartsCount + 1 } : l
      ),
    }));
  };

  const handleLiveComment = (liveId: string, text: string) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId
          ? {
              ...l,
              comments: [
                ...l.comments,
                { id: `lc-${Date.now()}`, userName: currentUser.name, text },
              ],
            }
          : l
      ),
    }));
  };

  const handleSendGiftToLive = (liveId: string, giftId: GiftId): boolean => {
    if (!currentUser) return false;
    const gift = GIFTS.find((g) => g.id === giftId);
    const live = state.liveStreams.find((l) => l.id === liveId);
    if (!gift || !live) return false;
    if (currentUser.coins < gift.coins) return false;

    const creatorShare = Math.floor(gift.coins / 2); // 50% Creator Diamonds
    const sparkShare = gift.coins - creatorShare; // 50% SPARK Earnings
    const creator = state.users.find((u) => u.id === live.creatorId);

    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => {
        // Deduct coins from sender AND add 50% diamonds to creator (even if self-testing!)
        let nextCoins = u.id === currentUser.id ? u.coins - gift.coins : u.coins;
        let nextDiamonds = u.id === live.creatorId ? u.diamonds + creatorShare : u.diamonds;
        let nextGiftsCount =
          u.id === live.creatorId ? u.totalGiftsReceived + 1 : u.totalGiftsReceived;

        return {
          ...u,
          coins: nextCoins,
          diamonds: nextDiamonds,
          totalGiftsReceived: nextGiftsCount,
        };
      }),
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId
          ? {
              ...l,
              diamondsEarned: l.diamondsEarned + creatorShare,
              sparkEarned: l.sparkEarned + sparkShare,
              giftsCount: l.giftsCount + 1,
              comments: [
                ...l.comments,
                {
                  id: `lc-gift-${Date.now()}`,
                  userName: currentUser.name,
                  text: `Sent ${gift.name} ${gift.emoji} (${gift.coins} Coins · +${creatorShare} Creator / +${sparkShare} SPARK)`,
                  isGift: true,
                },
              ],
            }
          : l
      ),
      giftTransactions: [
        {
          id: `gt-${Date.now()}`,
          liveId: live.id,
          liveTitle: live.title,
          senderId: currentUser.id,
          senderName: currentUser.name,
          creatorId: live.creatorId,
          creatorName: creator?.name || 'Creator',
          giftId: gift.id,
          giftName: gift.name,
          giftEmoji: gift.emoji,
          totalCoins: gift.coins,
          creatorDiamonds: creatorShare,
          sparkCoins: sparkShare,
          ugxTotal: gift.coins * UGX_PER_COIN,
          ugxCreator: creatorShare * UGX_PER_COIN,
          ugxSpark: sparkShare * UGX_PER_COIN,
          createdAt: 'Just now',
        },
        ...prev.giftTransactions,
      ],
      notifications: [
        {
          id: `notif-gift-${Date.now()}`,
          type: 'gift',
          title: 'New Gift',
          body: `${gift.emoji} ${gift.name} (${gift.coins} Coins) sent in "${live.title}". Creator +${creatorShare} Diamonds · SPARK +${sparkShare}`,
          time: 'Just now',
          read: false,
          targetLiveId: live.id,
        },
        ...prev.notifications,
      ],
    }));

    return true;
  };

  // Coin Wallet Purchase (Phase 5)
  const handleBuyCoins = (
    pkg: CoinPackage,
    method: string,
    accountRef: string
  ) => {
    if (!currentUser) return;
    const paidLabel = formatMoneyFromUgx(pkg.ugx, currentUser.country);
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === currentUser.id ? { ...u, coins: u.coins + pkg.coins } : u
      ),
      coinPurchases: [
        {
          id: `cp-${Date.now()}`,
          userId: currentUser.id,
          coins: pkg.coins,
          ugx: pkg.ugx,
          method,
          accountRef,
          createdAt: 'Just now',
        },
        ...prev.coinPurchases,
      ],
      notifications: [
        {
          id: `notif-pay-${Date.now()}`,
          type: 'payment',
          title: 'Payment Received',
          body: `${method} payment of ${paidLabel} confirmed. +${pkg.coins.toLocaleString()} Coins added.`,
          time: 'Just now',
          read: false,
        },
        ...prev.notifications,
      ],
    }));
  };

  // Boost Video to For You Page
  const handleActivateBoost = (
    videoId: string,
    pkg: BoostPackage,
    method: string,
    _accountRef: string
  ) => {
    if (!currentUser) return;
    const paidLabel = formatMoneyFromUgx(pkg.ugx, currentUser.country);
    setState((prev) => {
      const target = prev.videos.find((v) => v.id === videoId);
      const updatedVideos = target
        ? [
            { ...target, isBoosted: true, boostDays: pkg.days },
            ...prev.videos.filter((v) => v.id !== videoId),
          ]
        : prev.videos;

      return {
        ...prev,
        videos: updatedVideos,
        notifications: [
          {
            id: `notif-boost-${Date.now()}`,
            type: 'payment',
            title: 'Payment Received',
            body: `Boost Active (${pkg.label}) via ${method} (${paidLabel}). Your video is promoted to For You!`,
            time: 'Just now',
            read: false,
          },
          ...prev.notifications,
        ],
      };
    });
  };

  // Creator Cash Out (MoMo / M-Pesa / Bank)
  const handleCashOut = (payload: {
    ugx: number;
    amountLocal: number;
    currency: string;
    method: string;
    accountNumber: string;
  }) => {
    if (!currentUser) return;
    // Connect real MoMo / M-Pesa / Bank API here later - for now demo success
    const now = new Date();
    const formattedDate =
      now.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }) +
      ' · ' +
      formatTimeNow();

    const record: CashOutRecord = {
      id: `co-${Date.now()}`,
      userId: currentUser.id,
      ugx: payload.ugx,
      amountLocal: payload.amountLocal,
      currency: payload.currency,
      method: payload.method,
      accountNumber: payload.accountNumber,
      status: 'Successful',
      date: formattedDate,
    };

    setState((prev) => ({
      ...prev,
      cashOuts: [record, ...prev.cashOuts],
      notifications: [
        {
          id: `notif-cashout-${Date.now()}`,
          type: 'payment',
          title: 'Cash Out Successful',
          body: `${payload.amountLocal.toLocaleString()} ${payload.currency} sent via ${payload.method} to ${payload.accountNumber}.`,
          time: 'Just now',
          read: false,
        },
        ...prev.notifications,
      ],
    }));
  };

  // Notifications
  const handleMarkAllNotificationsRead = () => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  };

  const handleClickNotification = (item: NotificationItem) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === item.id ? { ...n, read: true } : n
      ),
    }));
    setShowNotifications(false);
    if (item.targetLiveId) {
      const live = state.liveStreams.find((l) => l.id === item.targetLiveId && l.isLive);
      if (live) setActiveLiveId(live.id);
    } else if (item.type === 'message' && item.targetUserId) {
      openChatWithUser(item.targetUserId, false);
    } else if (item.targetUserId) {
      setProfileModalUserId(item.targetUserId);
    }
  };

  if (showSplash) {
    return <SplashScreen onFinish={() => setShowSplash(false)} />;
  }

  if (!currentUser) {
    return (
      <AuthScreen
        onLogin={handleLogin}
        onSignup={handleSignup}
        onDemoLogin={handleDemoLogin}
      />
    );
  }

  const modalCreator = profileModalUserId
    ? state.users.find((u) => u.id === profileModalUserId) || null
    : null;
  const modalCreatorLive = modalCreator
    ? state.liveStreams.find((l) => l.creatorId === modalCreator.id && l.isLive)
    : undefined;

  const activeLive = activeLiveId
    ? state.liveStreams.find((l) => l.id === activeLiveId) || null
    : null;
  const activeLiveCreator = activeLive
    ? state.users.find((u) => u.id === activeLive.creatorId) || null
    : null;

  const boostVideo = boostVideoId
    ? state.videos.find((v) => v.id === boostVideoId) || null
    : null;

  return (
    <div className="h-dvh w-full bg-black text-white flex flex-col lg:flex-row overflow-hidden">
      <OfflineIndicator />
      {/* Desktop Left Sidebar Navigation */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-zinc-950 border-r border-zinc-900 flex-col justify-between p-4">
        <div className="space-y-6">
          {/* Brand */}
          <div className="flex items-center gap-3 px-2 pt-1">
            <img
              src={SPARK_LOGO}
              alt="SPARK"
              className="h-10 w-10 rounded-xl object-cover border border-[#7C3AED]/40"
              referrerPolicy="no-referrer"
            />
            <div>
              <span className="font-display text-xl font-extrabold tracking-tight text-white">
                SPARK
              </span>
              <p className="text-[11px] text-zinc-400">Live &amp; BUSINESS</p>
            </div>
          </div>

          {/* Primary Nav */}
          <nav className="space-y-1">
            {(
              [
                { id: 'home', label: 'Home', icon: Home },
                { id: 'discover', label: 'Discover', icon: Compass },
                { id: 'create', label: '+ Create / Live', icon: Plus },
                { id: 'chat', label: 'Chat', icon: MessageCircle, badge: unreadChatsCount },
                { id: 'profile', label: 'Profile', icon: UserIcon },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'create') {
                      setStudioOverlay('camera');
                    } else {
                      setActiveTab(item.id);
                    }
                  }}
                  className={`w-full min-h-[46px] px-3.5 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#7C3AED] text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="h-5 w-5" />
                    {item.label}
                  </span>
                  {'badge' in item && item.badge ? (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                        isActive ? 'bg-white text-[#7C3AED]' : 'bg-[#7C3AED] text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>

          {/* Utility Actions */}
          <div className="pt-4 border-t border-zinc-900 space-y-1.5">
            <button
              type="button"
              onClick={() => setShowNotifications(true)}
              className="w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between text-sm font-medium text-zinc-300 hover:bg-zinc-900"
            >
              <span className="flex items-center gap-3">
                <Bell className="h-5 w-5 text-zinc-400" />
                Notifications
              </span>
              {unreadNotificationsCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#7C3AED] text-white text-[11px] font-bold tabular-nums">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            {activeTab !== 'home' && (
              <button
                type="button"
                onClick={() => setShowWallet(true)}
                className="w-full min-h-[44px] px-3.5 rounded-xl flex items-center justify-between text-sm font-medium text-zinc-300 hover:bg-zinc-900"
              >
                <span className="flex items-center gap-3">
                  <Coins className="h-5 w-5 text-amber-400" />
                  Live Coins
                </span>
                <span className="font-mono text-xs font-bold text-amber-300 tabular-nums">
                  {currentUser.coins.toLocaleString()}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowAdminDashboard(true)}
              className="w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium text-zinc-300 hover:bg-zinc-900"
            >
              <ShieldCheck className="h-5 w-5 text-[#A78BFA]" />
              SPARK Admin (50%)
            </button>

            <div className="pt-1">
              <PWAInstallButton />
            </div>
          </div>
        </div>

        {/* Signed-in User Card */}
        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className="p-3 rounded-2xl bg-zinc-900/70 border border-zinc-800 flex items-center gap-3 text-left hover:border-[#7C3AED] transition-colors"
        >
          <img
            src={currentUser.avatar}
            alt={currentUser.name}
            className="h-10 w-10 rounded-full object-cover"
            referrerPolicy="no-referrer"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-bold text-white truncate">{currentUser.name}</p>
              <VerifiedBadge followersCount={currentUser.followersCount} size="sm" />
            </div>
            <p className="text-[11px] text-zinc-400 truncate">{currentUser.handle}</p>
          </div>
        </button>
      </aside>

      {/* Main Content Stage */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        {activeTab === 'home' && (
          <HomeFeed
            currentUser={currentUser}
            users={state.users}
            videos={state.videos}
            stories={state.stories}
            liveStreams={state.liveStreams}
            unreadNotificationsCount={unreadNotificationsCount}
            onToggleLike={handleToggleLike}
            onToggleSave={handleToggleSaveVideo}
            onAddComment={handleAddComment}
            onShareVideo={handleShareVideo}
            onToggleFollow={handleToggleFollow}
            onHireCreator={handleOpenBusinessTab}
            onOpenProfile={(creatorId) => {
              setProfileModalTab('profile');
              setProfileModalUserId(creatorId);
            }}
            onJoinLive={(liveId) => setActiveLiveId(liveId)}
            onOpenBoost={(videoId) => setBoostVideoId(videoId)}
            onOpenNotifications={() => setShowNotifications(true)}
            onHashtagClick={(tag) => {
              setDiscoverInitialQuery(tag);
              setActiveTab('discover');
            }}
            onDeleteStory={handleDeleteStory}
            onOpenCamera={() => setStudioOverlay('camera')}
          />
        )}

        {activeTab === 'discover' && (
          <DiscoverView
            currentUser={currentUser}
            users={state.users}
            videos={state.videos}
            liveStreams={state.liveStreams}
            initialSearch={discoverInitialQuery}
            onJoinLive={(liveId) => setActiveLiveId(liveId)}
            onOpenProfile={(userId) => {
              setProfileModalTab('profile');
              setProfileModalUserId(userId);
            }}
            onHireCreator={handleOpenBusinessTab}
            onSelectVideo={() => setActiveTab('home')}
            onUseSound={(soundId) => {
              setCreateInitialMode('video');
              setCreateInitialSoundId(soundId);
              setRemixDraft(null);
              setActiveTab('create');
            }}
            onRemixVideo={(video, type) => {
              setCreateInitialMode('video');
              setRemixDraft({ source: video, type });
              setCreateInitialSoundId(undefined);
              setActiveTab('create');
            }}
          />
        )}

        {activeTab === 'create' && studioOverlay === 'none' && (
          <CreateView
            currentUser={currentUser}
            initialMode={createInitialMode}
            initialSoundId={createInitialSoundId}
            remixSource={remixDraft?.source || null}
            remixType={remixDraft?.type || null}
            remixCreatorName={remixDraft ? state.users.find((user) => user.id === remixDraft.source.creatorId)?.name : undefined}
            onPostVideo={handlePostVideo}
            onStartLive={handleStartLive}
          />
        )}

        {activeTab === 'chat' && (
          <ChatView
            currentUser={currentUser}
            users={state.users}
            chats={state.chats}
            activeThreadId={activeThreadId}
            typingThreadId={typingThreadId}
            onSelectThread={handleSelectThread}
            onSendMessage={handleSendMessage}
            onOpenProfile={(userId) => {
              setProfileModalTab('profile');
              setProfileModalUserId(userId);
            }}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            currentUser={currentUser}
            videos={state.videos}
            cashOuts={state.cashOuts.filter((c) => c.userId === currentUser.id)}
            activeSubTab={profileSubTab}
            onChangeSubTab={setProfileSubTab}
            onOpenWallet={() => setShowWallet(true)}
            onOpenAdminDashboard={() => setShowAdminDashboard(true)}
            onOpenBoost={(videoId) => setBoostVideoId(videoId)}
            onUpdateProfile={handleUpdateProfile}
            onCashOut={handleCashOut}
            onLogout={handleLogout}
            onWatchVideos={() => setActiveTab('home')}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation: Home, Discover, + Create, Chat, Profile */}
      <nav className="lg:hidden h-16 shrink-0 bg-zinc-950/95 backdrop-blur-md border-t border-zinc-900 grid grid-cols-5 items-center px-1 z-40">
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'home' ? 'text-white' : 'text-zinc-500'
          }`}
        >
          <Home className={`h-5 w-5 ${activeTab === 'home' ? 'text-[#7C3AED]' : ''}`} />
          <span className="text-[10px] font-semibold">Home</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('discover')}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'discover' ? 'text-white' : 'text-zinc-500'
          }`}
        >
          <Compass className={`h-5 w-5 ${activeTab === 'discover' ? 'text-[#7C3AED]' : ''}`} />
          <span className="text-[10px] font-semibold">Discover</span>
        </button>

        <button
          type="button"
          onClick={() => setStudioOverlay('camera')}
          aria-label="Open Camera to Record"
          className="min-h-[48px] flex flex-col items-center justify-center"
        >
          <div className="h-10 w-12 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white flex items-center justify-center shadow-lg shadow-[#7C3AED]/30">
            <Plus className="h-5 w-5 stroke-[2.5]" />
          </div>
          <span className="text-[10px] font-semibold text-zinc-300 mt-0.5">Create</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'chat' ? 'text-white' : 'text-zinc-500'
          }`}
        >
          <div className="relative">
            <MessageCircle className={`h-5 w-5 ${activeTab === 'chat' ? 'text-[#7C3AED]' : ''}`} />
            {unreadChatsCount > 0 && (
              <span className="absolute -top-1.5 -right-2.5 h-4 min-w-[16px] px-1 rounded-full bg-[#7C3AED] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                {unreadChatsCount}
              </span>
            )}
          </div>
          <span className="text-[10px] font-semibold">Chat</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'profile' ? 'text-white' : 'text-zinc-500'
          }`}
        >
          <UserIcon className={`h-5 w-5 ${activeTab === 'profile' ? 'text-[#7C3AED]' : ''}`} />
          <span className="text-[10px] font-semibold">Profile</span>
        </button>
      </nav>

      {/* Modals & Overlays */}
      {modalCreator && (
        <CreatorProfileModal
          creator={modalCreator}
          currentUser={currentUser}
          videos={state.videos}
          reviews={state.reviews}
          activeLive={modalCreatorLive}
          initialTab={profileModalTab}
          onClose={() => setProfileModalUserId(null)}
          onHireMe={(creatorId) => openChatWithUser(creatorId, true)}
          onOpenChat={(creatorId) => openChatWithUser(creatorId, false)}
          onToggleFollow={handleToggleFollow}
          onJoinLive={(liveId) => {
            setProfileModalUserId(null);
            setActiveLiveId(liveId);
          }}
          onAddReview={handleAddCreatorReview}
        />
      )}

      {activeLive && activeLiveCreator && (
        <LiveStreamView
          stream={activeLive}
          creator={activeLiveCreator}
          currentUser={currentUser}
          isHost={activeLive.creatorId === currentUser.id}
          onClose={() => setActiveLiveId(null)}
          onEndLive={handleEndLive}
          onSendHeart={handleLiveHeart}
          onSendComment={handleLiveComment}
          onSendGift={handleSendGiftToLive}
          onOpenWallet={() => setShowWallet(true)}
        />
      )}

      {showWallet && (
        <WalletModal
          currentUser={currentUser}
          onClose={() => setShowWallet(false)}
          onBuyCoins={handleBuyCoins}
        />
      )}

      {showNotifications && (
        <NotificationsModal
          notifications={state.notifications}
          onClose={() => setShowNotifications(false)}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onClickNotification={handleClickNotification}
        />
      )}

      {showAdminDashboard && (
        <AdminDashboardModal
          country={currentUser.country}
          giftTransactions={state.giftTransactions}
          coinPurchases={state.coinPurchases}
          liveStreams={state.liveStreams}
          onClose={() => setShowAdminDashboard(false)}
        />
      )}

      {boostVideo && (
        <BoostModal
          video={boostVideo}
          currentUser={currentUser}
          onClose={() => setBoostVideoId(null)}
          onActivateBoost={handleActivateBoost}
        />
      )}

      {/* Screen 1: Full-Screen Camera / Record Studio */}
      {studioOverlay === 'camera' && (
        <CameraRecordScreen
          onClose={() => setStudioOverlay('none')}
          onCaptureComplete={(payload) => {
            setCapturedMedia(payload);
            setStudioOverlay('edit');
          }}
          onOpenGoLive={() => {
            setStudioOverlay('none');
            setCreateInitialMode('live');
            setActiveTab('create');
          }}
        />
      )}

      {/* Screen 2: Story / Post Upload Studio */}
      {studioOverlay === 'edit' && capturedMedia && (
        <PostEditScreen
          currentUser={currentUser}
          captured={capturedMedia}
          onBackToCamera={() => setStudioOverlay('camera')}
          onClose={() => {
            setStudioOverlay('none');
            setCapturedMedia(null);
          }}
          onPostStory={handlePostStory}
          onPostFeed={handlePostVideo}
        />
      )}
    </div>
  );
}
