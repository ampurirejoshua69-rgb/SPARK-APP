import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Camera,
  Check,
  Coins,
  CreditCard,
  Film,
  Gem,
  Gift,
  Headphones,
  Heart,
  Link2,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Pin,
  PinOff,
  Radio,
  Receipt,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Smile,
  Sparkles,
  Upload,
  UserMinus,
  UserPlus,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DEFAULT_LIVE_ROSE_GOAL,
  GIFTS,
  getGifterLevel,
  MAX_COHOST_GUESTS,
  UGX_PER_COIN,
} from '../data/seedData';
import { convertUgxAmount, formatMoneyFromUgx, getCountryConfig, getCountryFlag } from '../lib/currency';
import { reportConnectionWeak } from '../lib/friendlyErrors';
import {
  getGiftPaymentMethodsForCountry,
  GiftPaymentResult,
  isBankPaymentMethod,
  isCardPaymentMethod,
  processGiftPayment,
  validateBankAccountDetails,
  validateGiftPaymentPhone,
  validateMobileMoneyNumber,
} from '../lib/giftPaymentService';
import { sparkRealtime } from '../lib/realtime';
import {
  getCloudinaryAudioOnlyUrl,
  getLiteImageUrl,
  getNetworkConnectionInfo,
} from '../lib/liteMode';
import {
  deleteLiveGuestInSupabase,
  fetchLiveGiftsFromSupabase,
  fetchLiveGuestsFromSupabase,
  isValidRemoteVideoUrl,
  saveVideoToSupabase,
  subscribeToLiveGiftsRealtime,
  subscribeToLiveGuestsRealtime,
  subscribeToLiveRoomChat,
  subscribeToLiveRtcSignaling,
  updateLiveGuestInSupabase,
  upsertLiveGuestInSupabase,
} from '../lib/supabase';
import {
  GiftId,
  GiftItem,
  LiveComment,
  LiveGuest,
  LiveGuestMode,
  LiveStream,
  PaymentReceipt,
  User,
  VideoPost,
} from '../types';
import {
  FlutterwavePaymentForm,
  FlutterwavePaymentResult,
} from './FlutterwavePaymentForm';
import { VerifiedBadge } from './VerifiedBadge';
import { UserAvatar } from './UserAvatar';

const REQUEST_JOIN_TIMEOUT_SEC = 30;

const LIVE_CHAT_EMOJIS = [
  '❤️', '🔥', '😂', '🙏', '🌹', '🌷', '👏', '🎉', '👑', '⭐',
  '😍', '🥳', '💯', '✨', '🙌', '😭', '🤝', '😎', '👀', '💎',
  '🚀', '🦁', '🎶', '🌍', '💃', '💪', '☕', '🎈', '👍', '🥹',
];

const isEmojiOnlyText = (value: string): boolean => {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const withoutEmoji = trimmed
    .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}\u200d\ufe0f\s]/gu, '')
    .trim();
  return withoutEmoji.length === 0 && trimmed.length <= 16;
};

interface LiveStreamViewProps {
  stream: LiveStream;
  creator: User;
  currentUser: User;
  users: User[];
  userVideos?: VideoPost[];
  isHost: boolean;
  onClose: () => void;
  onEndLive: (liveId: string) => void;
  onSendHeart: (liveId: string) => void;
  onSendComment: (liveId: string, text: string, commentId?: string) => void;
  onPinComment: (liveId: string, commentId: string | null, commentObj?: LiveComment) => void;
  onInviteGuest: (
    liveId: string,
    guest: { userId: string; name: string; avatar: string }
  ) => boolean;
  onToggleMuteGuest: (liveId: string, guestId: string) => void;
  onRemoveGuest: (liveId: string, guestId: string) => void;
  onSetGuestSpeaking: (liveId: string, guestId: string, speaking: boolean) => void;
  onSendGift: (
    liveId: string,
    giftId: GiftId
  ) => Promise<{ ok: boolean; giftId?: string; error?: string }> | boolean;
  onPaidGiftSuccess?: (payload: {
    liveId: string;
    gift: GiftItem;
    payment: GiftPaymentResult;
  }) => void;
  onToggleFollow?: (creatorId: string) => void;
  onUpdateLiveVideo?: (liveId: string, videoUrl: string, coverImage?: string) => void;
  onOpenWallet: () => void;
  walletLoading?: boolean;
  walletError?: string | null;
  onRefreshWallet?: () => Promise<void> | void;
  paymentReceipts?: PaymentReceipt[];
  onPaymentReceiptConfirmed?: (res: FlutterwavePaymentResult) => void;
  dataSaver?: boolean;
  liteBadgeLabel?: string | null;
  activeStatusUserIds?: Set<string>;
  onOpenStatus?: (userId: string) => void;
}

interface FloatingHeart {
  id: number;
  offsetX: number;
  color: string;
}

interface GiftBurst {
  id: number;
  emoji: string;
  name: string;
  totalCoins: number;
  senderName: string;
}

export const LiveStreamView: React.FC<LiveStreamViewProps> = ({
  stream,
  creator,
  currentUser,
  users,
  userVideos = [],
  isHost,
  onClose,
  onEndLive,
  onSendHeart,
  onSendComment,
  onPinComment,
  onInviteGuest,
  onToggleMuteGuest,
  onRemoveGuest,
  onSetGuestSpeaking,
  onSendGift,
  onPaidGiftSuccess,
  onToggleFollow,
  onUpdateLiveVideo,
  onOpenWallet,
  walletLoading = false,
  walletError = null,
  onRefreshWallet,
  paymentReceipts = [],
  onPaymentReceiptConfirmed,
  dataSaver = false,
  liteBadgeLabel = null,
  activeStatusUserIds,
  onOpenStatus,
}) => {
  const [liveGuestRows, setLiveGuestRows] = useState<LiveGuest[]>([]);
  const [hasLoadedRemoteGuests, setHasLoadedRemoteGuests] = useState(false);
  const [liveRoomFullNotice, setLiveRoomFullNotice] = useState<string | null>(null);
  const [liveGuestBusyId, setLiveGuestBusyId] = useState<string | null>(null);
  const [showRequestModeModal, setShowRequestModeModal] = useState(false);
  const [requestDeadlineAt, setRequestDeadlineAt] = useState<number | null>(null);
  const [requestSecondsLeft, setRequestSecondsLeft] = useState<number>(REQUEST_JOIN_TIMEOUT_SEC);
  const [requestOutcomeNotice, setRequestOutcomeNotice] = useState<string | null>(null);
  const [inviteSearchQuery, setInviteSearchQuery] = useState('');

  const guests = useMemo(() => {
    if (hasLoadedRemoteGuests) {
      return liveGuestRows.filter((g) => g.status === 'joined');
    }
    return (stream.guests || []).filter((g) => !g.status || g.status === 'joined');
  }, [hasLoadedRemoteGuests, liveGuestRows, stream.guests]);

  const pendingRequests = useMemo(
    () => liveGuestRows.filter((g) => g.status === 'requested'),
    [liveGuestRows]
  );
  const pendingInvites = useMemo(
    () => liveGuestRows.filter((g) => g.status === 'invited'),
    [liveGuestRows]
  );
  const myPendingInvite = useMemo(
    () =>
      !isHost
        ? liveGuestRows.find((g) => g.userId === currentUser.id && g.status === 'invited') || null
        : null,
    [isHost, liveGuestRows, currentUser.id]
  );
  const myPendingRequest = useMemo(
    () =>
      !isHost
        ? liveGuestRows.find((g) => g.userId === currentUser.id && g.status === 'requested') || null
        : null,
    [isHost, liveGuestRows, currentUser.id]
  );

  const isRoomFull = guests.length >= MAX_COHOST_GUESTS;
  const selfGuest = guests.find((g) => g.userId === currentUser.id) || null;
  const isSelfGuest = Boolean(selfGuest);
  const isFollowingCreator = (Array.isArray(currentUser.followingIds) ? currentUser.followingIds : []).includes(creator.id);

  const [commentText, setCommentText] = useState('');
  const [showLiveEmojiPicker, setShowLiveEmojiPicker] = useState(false);
  const [remoteChatComments, setRemoteChatComments] = useState<LiveComment[]>([]);
  const [postedVideoMuted, setPostedVideoMuted] = useState(true);
  const [showPostVideoModal, setShowPostVideoModal] = useState(false);
  const [liveVideoDraftUrl, setLiveVideoDraftUrl] = useState(stream.videoUrl || '');
  const [liveVideoUploading, setLiveVideoUploading] = useState(false);
  const [liveVideoModalError, setLiveVideoModalError] = useState<string | null>(null);
  const [remoteGiftCoins, setRemoteGiftCoins] = useState(0);
  const [remoteGiftCount, setRemoteGiftCount] = useState(0);
  const [topGifters, setTopGifters] = useState<
    Array<{ userId: string; name: string; avatar: string; coins: number }>
  >([]);
  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const [giftBurst, setGiftBurst] = useState<GiftBurst | null>(null);
  const [notEnoughCoinsInfo, setNotEnoughCoinsInfo] = useState<{
    giftName: string;
    needed: number;
  } | null>(null);
  const [showGiftPanel, setShowGiftPanel] = useState(false);
  const [selectedGiftId, setSelectedGiftId] = useState<GiftId>(GIFTS[0]?.id || 'rose');
  const [giftSendingId] = useState<GiftId | null>(null);
  const [liveRoseCount, setLiveRoseCount] = useState<number>(stream.roseGoalCount || 0);
  const roseGoalTarget = stream.roseGoalTarget || DEFAULT_LIVE_ROSE_GOAL;
  const gifterInfo = getGifterLevel(currentUser.totalCoinsGifted || 0);
  const selectedGift = useMemo(
    () => GIFTS.find((g) => g.id === selectedGiftId) || GIFTS[0],
    [selectedGiftId]
  );
  const [paymentGiftTarget, setPaymentGiftTarget] = useState<GiftItem | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<string>(
    () => getGiftPaymentMethodsForCountry(currentUser.country)[0] || 'MTN MoMo'
  );
  const [paymentPhone, setPaymentPhone] = useState<string>('');
  const [momoStep, setMomoStep] = useState<'phone' | 'pin'>('phone');
  const [verifiedPhoneForPin, setVerifiedPhoneForPin] = useState<string>('');
  const [paymentPin, setPaymentPin] = useState<string>('');
  const [bankName, setBankName] = useState<string>('');
  const [bankAccountNumber, setBankAccountNumber] = useState<string>('');
  const [bankAccountName, setBankAccountName] = useState<string>('');
  const [paymentProgressLabel, setPaymentProgressLabel] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<'idle' | 'processing' | 'failed'>('idle');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [flwGiftTarget, setFlwGiftTarget] = useState<GiftItem | null>(null);
  const [showLiveReceipts, setShowLiveReceipts] = useState(false);
  const [endedSummary, setEndedSummary] = useState<LiveStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraRetryTick, setCameraRetryTick] = useState(0);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [hostSpeaking, setHostSpeaking] = useState(true);
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  const [audioOnlyMode, setAudioOnlyMode] = useState<boolean>(() =>
    Boolean(dataSaver && getNetworkConnectionInfo().isSlow)
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const postedLiveVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const liveVideoUploadRef = useRef<HTMLInputElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const selfGuestVideoRef = useRef<HTMLVideoElement | null>(null);
  const selfGuestStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Record<string, RTCPeerConnection>>({});
  const seenGiftIdsRef = useRef<Set<string>>(new Set());
  const liveChatChannelRef = useRef<ReturnType<typeof subscribeToLiveRoomChat> | null>(null);
  const seenChatIdsRef = useRef<Set<string>>(new Set());
  const liveChatListRef = useRef<HTMLDivElement | null>(null);
  const commentInputRef = useRef<HTMLInputElement | null>(null);
  const viewerCancelledRef = useRef(false);
  const requestTimedOutRef = useRef(false);
  const prevPendingRequestIdRef = useRef<string | null>(null);
  const paymentAbortRef = useRef<AbortController | null>(null);
  const usersRef = useRef(users);
  const currentUserRef = useRef(currentUser);
  const isHostRef = useRef(isHost);
  const onRefreshWalletRef = useRef(onRefreshWallet);
  usersRef.current = users;
  currentUserRef.current = currentUser;
  isHostRef.current = isHost;
  onRefreshWalletRef.current = onRefreshWallet;

  const refreshLiveGuests = async () => {
    const res = await fetchLiveGuestsFromSupabase(stream.id);
    if (res.error) {
      reportConnectionWeak('Live guests', res.error, { silent: true });
      return;
    }
    setLiveRoomFullNotice(null);
    setLiveGuestRows(res.guests);
    setHasLoadedRemoteGuests(true);
  };

  useEffect(() => {
    let active = true;
    const sync = async () => {
      const res = await fetchLiveGuestsFromSupabase(stream.id);
      if (!active) return;
      if (res.error) {
        reportConnectionWeak('Live guests sync', res.error, { silent: true });
        return;
      }
      setLiveRoomFullNotice(null);
      setLiveGuestRows(res.guests);
      setHasLoadedRemoteGuests(true);
    };
    void sync();
    const unsub = subscribeToLiveGuestsRealtime(stream.id, () => {
      void sync();
    });
    const poll = window.setInterval(() => {
      void sync();
    }, 5000);
    return () => {
      active = false;
      unsub();
      window.clearInterval(poll);
    };
  }, [stream.id]);

  // Real Supabase users eligible to invite (no demo/hardcoded viewers)
  const invitableCandidates = useMemo(() => {
    const occupiedIds = new Set(liveGuestRows.map((g) => g.userId));
    const q = inviteSearchQuery.trim().toLowerCase();
    const seen = new Set<string>();
    return users
      .filter((u) => {
        if (!u?.id || u.id === stream.creatorId || occupiedIds.has(u.id) || seen.has(u.id)) {
          return false;
        }
        seen.add(u.id);
        if (!q) return true;
        return (
          u.name.toLowerCase().includes(q) ||
          (u.handle || '').toLowerCase().includes(q)
        );
      })
      .map((u) => ({
        userId: u.id,
        name: u.name,
        avatar: u.avatar,
        subtitle: u.handle || `@${u.name.toLowerCase().replace(/\s+/g, '')}`,
        followersCount: u.followersCount,
        isVerified: u.isVerified,
        verificationBadgeColor: u.verificationBadgeColor,
      }));
  }, [inviteSearchQuery, liveGuestRows, stream.creatorId, users]);

  const handleHostInviteViewer = async (cand: {
    userId: string;
    name: string;
    avatar: string;
  }) => {
    if (isRoomFull) return;
    setLiveRoomFullNotice(null);
    setLiveGuestBusyId(cand.userId);
    try {
      const res = await upsertLiveGuestInSupabase({
        liveId: stream.id,
        hostId: currentUser.id,
        userId: cand.userId,
        name: cand.name,
        avatar: cand.avatar,
        mode: 'video',
        status: 'invited',
      });
      if (!res.ok) {
        reportConnectionWeak('Invite live guest', res.error);
        return;
      }
      await refreshLiveGuests();
    } finally {
      setLiveGuestBusyId(null);
    }
  };

  const handleViewerRequestJoin = async (mode: LiveGuestMode) => {
    if (isRoomFull) return;
    setLiveRoomFullNotice(null);
    setRequestOutcomeNotice(null);
    viewerCancelledRef.current = false;
    requestTimedOutRef.current = false;
    setLiveGuestBusyId(currentUser.id);
    try {
      const res = await upsertLiveGuestInSupabase({
        liveId: stream.id,
        hostId: stream.creatorId,
        userId: currentUser.id,
        name: currentUser.name,
        avatar: currentUser.avatar,
        mode,
        status: 'requested',
      });
      if (!res.ok) {
        reportConnectionWeak('Request join live', res.error);
        return;
      }
      const deadline = Date.now() + REQUEST_JOIN_TIMEOUT_SEC * 1000;
      setRequestDeadlineAt(deadline);
      setRequestSecondsLeft(REQUEST_JOIN_TIMEOUT_SEC);
      if (res.guest) {
        prevPendingRequestIdRef.current = res.guest.id;
        setLiveGuestRows((prev) => {
          const filtered = prev.filter((g) => g.id !== res.guest!.id && g.userId !== currentUser.id);
          return [...filtered, res.guest!];
        });
      }
      setShowRequestModeModal(false);
      await refreshLiveGuests();
    } finally {
      setLiveGuestBusyId(null);
    }
  };

  const handleViewerCancelRequest = async (guest: LiveGuest) => {
    viewerCancelledRef.current = true;
    requestTimedOutRef.current = false;
    prevPendingRequestIdRef.current = null;
    setRequestDeadlineAt(null);
    setRequestSecondsLeft(REQUEST_JOIN_TIMEOUT_SEC);
    setRequestOutcomeNotice(null);
    setLiveRoomFullNotice(null);
    setLiveGuestRows((prev) => prev.filter((g) => g.id !== guest.id));
    setLiveGuestBusyId(guest.id);
    try {
      const res = await deleteLiveGuestInSupabase(guest.id);
      if (!res.ok) {
        reportConnectionWeak('Cancel join request', res.error, { silent: true });
      }
    } finally {
      setLiveGuestBusyId(null);
    }
  };

  // Track active viewer request lifecycle (detect host decline or stale >30s row)
  useEffect(() => {
    if (isHost) return;
    if (myPendingRequest) {
      prevPendingRequestIdRef.current = myPendingRequest.id;
      if (requestDeadlineAt === null) {
        const ageMs = Date.now() - (myPendingRequest.joinedAt || Date.now());
        if (ageMs >= REQUEST_JOIN_TIMEOUT_SEC * 1000) {
          requestTimedOutRef.current = true;
          setLiveGuestRows((prev) => prev.filter((g) => g.id !== myPendingRequest.id));
          void deleteLiveGuestInSupabase(myPendingRequest.id);
        } else {
          const remainingMs = REQUEST_JOIN_TIMEOUT_SEC * 1000 - Math.max(0, ageMs);
          setRequestDeadlineAt(Date.now() + remainingMs);
          setRequestSecondsLeft(Math.max(1, Math.ceil(remainingMs / 1000)));
        }
      }
      return;
    }

    if (prevPendingRequestIdRef.current) {
      const wasCancelled = viewerCancelledRef.current;
      const wasTimedOut = requestTimedOutRef.current;
      prevPendingRequestIdRef.current = null;
      viewerCancelledRef.current = false;
      requestTimedOutRef.current = false;
      setRequestDeadlineAt(null);
      setRequestSecondsLeft(REQUEST_JOIN_TIMEOUT_SEC);
      if (!isSelfGuest && !wasCancelled && !wasTimedOut) {
        setRequestOutcomeNotice("Host didn't accept, try again");
      }
    }
  }, [isHost, myPendingRequest, isSelfGuest, requestDeadlineAt]);

  // 30-second countdown & auto-reset when host doesn't accept
  useEffect(() => {
    if (isHost || !myPendingRequest || requestDeadlineAt === null) return;
    const reqId = myPendingRequest.id;

    const tick = () => {
      const secs = Math.max(0, Math.ceil((requestDeadlineAt - Date.now()) / 1000));
      setRequestSecondsLeft(secs);
      if (secs <= 0) {
        requestTimedOutRef.current = true;
        prevPendingRequestIdRef.current = null;
        setRequestDeadlineAt(null);
        setRequestSecondsLeft(REQUEST_JOIN_TIMEOUT_SEC);
        setLiveGuestRows((prev) => prev.filter((g) => g.id !== reqId));
        setRequestOutcomeNotice("Host didn't accept, try again");
        void deleteLiveGuestInSupabase(reqId);
      }
    };

    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [isHost, myPendingRequest, requestDeadlineAt]);

  const handleViewerRespondInvite = async (
    guest: LiveGuest,
    accept: boolean,
    mode: LiveGuestMode = 'video'
  ) => {
    setLiveRoomFullNotice(null);
    setLiveGuestBusyId(guest.id);
    try {
      if (!accept) {
        const res = await deleteLiveGuestInSupabase(guest.id);
        if (!res.ok) {
          reportConnectionWeak('Decline invite', res.error);
          return;
        }
      } else {
        if (isRoomFull) {
          setLiveRoomFullNotice('Room is full.');
          return;
        }
        const res = await updateLiveGuestInSupabase(guest.id, {
          status: 'joined',
          mode,
          isSpeaking: true,
        });
        if (!res.ok) {
          reportConnectionWeak('Join live', res.error);
          return;
        }
      }
      await refreshLiveGuests();
    } finally {
      setLiveGuestBusyId(null);
    }
  };

  const handleHostAcceptRequest = async (guest: LiveGuest) => {
    if (isRoomFull) {
      setLiveRoomFullNotice(`Room is Full (${MAX_COHOST_GUESTS}/${MAX_COHOST_GUESTS}). Remove a guest first.`);
      return;
    }
    setLiveRoomFullNotice(null);
    setLiveGuestBusyId(guest.id);
    try {
      const res = await updateLiveGuestInSupabase(guest.id, {
        status: 'joined',
        isSpeaking: true,
      });
      if (!res.ok) {
        reportConnectionWeak('Accept guest request', res.error);
        return;
      }
      await refreshLiveGuests();
    } finally {
      setLiveGuestBusyId(null);
    }
  };

  const handleToggleGuestMuteSupabase = async (guest: LiveGuest) => {
    setLiveRoomFullNotice(null);
    setLiveGuestBusyId(guest.id);
    const nextMuted = !guest.isMuted;
    setLiveGuestRows((prev) =>
      prev.map((g) =>
        g.id === guest.id
          ? { ...g, isMuted: nextMuted, isSpeaking: nextMuted ? false : g.isSpeaking }
          : g
      )
    );
    try {
      const res = await updateLiveGuestInSupabase(guest.id, {
        isMuted: nextMuted,
        isSpeaking: nextMuted ? false : guest.isSpeaking,
      });
      if (!res.ok) {
        reportConnectionWeak('Update guest mute', res.error);
        await refreshLiveGuests();
        return;
      }
      onToggleMuteGuest(stream.id, guest.id);
    } finally {
      setLiveGuestBusyId(null);
    }
  };

  const handleRemoveOrLeaveGuestSupabase = async (guest: LiveGuest) => {
    setLiveRoomFullNotice(null);
    setLiveGuestBusyId(guest.id);
    setLiveGuestRows((prev) => prev.filter((g) => g.id !== guest.id));
    try {
      const res = await deleteLiveGuestInSupabase(guest.id);
      if (!res.ok) {
        reportConnectionWeak('Remove guest', res.error);
        await refreshLiveGuests();
        return;
      }
      onRemoveGuest(stream.id, guest.id);
    } finally {
      setLiveGuestBusyId(null);
    }
  };

  // Host camera capture
  useEffect(() => {
    if (!isHost) return;
    let cancelled = false;
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraActive(false);
      setCameraError('Camera API unavailable in this browser.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: dataSaver ? 854 : 1280 },
          height: { ideal: dataSaver ? 480 : 720 },
          frameRate: { ideal: dataSaver ? 24 : 30 },
        },
        audio: true,
      })
      .catch(() =>
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode } },
          audio: false,
        })
      )
      .catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }))
      .then((mediaStream) => {
        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = mediaStream;
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          videoRef.current.defaultMuted = true;
          videoRef.current.muted = true;
          videoRef.current.playsInline = true;
          videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
        setCameraError(null);
      })
      .catch(() => {
        if (!cancelled) {
          setCameraActive(false);
          setCameraError('Camera access blocked. Allow camera permission to go live.');
        }
      });

    return () => {
      cancelled = true;
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    };
  }, [isHost, facingMode, cameraRetryTick]);

  // Re-attach host camera video when layout switches between full-screen and Co-Host top stage
  useEffect(() => {
    if (isHost && cameraActive && videoRef.current && mediaStreamRef.current) {
      if (videoRef.current.srcObject !== mediaStreamRef.current) {
        videoRef.current.srcObject = mediaStreamRef.current;
      }
      videoRef.current.muted = true;
      videoRef.current.play().catch(() => {});
    }
  }, [isHost, cameraActive, guests.length, audioOnlyMode]);

  // Toggle video track in Audio Only mode so low-bandwidth hosts save data while keeping mic live
  useEffect(() => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = !audioOnlyMode;
      });
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = !audioOnlyMode;
      });
    }
    if (!isHost && audioOnlyMode && hasRemoteStream && remoteAudioRef.current && remoteStreamRef.current) {
      if (remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
        remoteAudioRef.current.srcObject = remoteStreamRef.current;
      }
      remoteAudioRef.current.play().catch(() => {});
    }
  }, [audioOnlyMode, isHost, hasRemoteStream]);

  // Re-attach viewer remote WebRTC stream when layout switches between 0 and >0 guests
  useEffect(() => {
    if (!isHost && !audioOnlyMode && hasRemoteStream && remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
      }
      remoteVideoRef.current.play().catch(() => {
        if (remoteVideoRef.current) {
          remoteVideoRef.current.muted = true;
          remoteVideoRef.current.play().catch(() => {});
        }
      });
    }
  }, [isHost, hasRemoteStream, guests.length, audioOnlyMode]);

  // Real WebRTC Live Room Signaling (Host broadcasts camera stream over Express WS + Supabase Realtime fallback)
  useEffect(() => {
    const rtcConfig: RTCConfiguration = {
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    };
    const supabaseClientId = `sb-${currentUser.id}-${Math.random().toString(36).slice(2, 8)}`;

    const cleanupPeers = () => {
      Object.values(peerConnectionsRef.current).forEach((pc) => {
        try {
          pc.close();
        } catch {
          // Ignore close errors
        }
      });
      peerConnectionsRef.current = {};
      remoteStreamRef.current = null;
      setHasRemoteStream(false);
    };

    const getOrCreatePeer = (
      remoteClientId: string,
      transport: 'ws' | 'sb' = 'ws'
    ): RTCPeerConnection => {
      const existing = peerConnectionsRef.current[remoteClientId];
      if (existing) return existing;

      const pc = new RTCPeerConnection(rtcConfig);
      peerConnectionsRef.current[remoteClientId] = pc;

      pc.onicecandidate = (ev) => {
        if (!ev.candidate) return;
        if (transport === 'sb') {
          void sbRtc.send({
            kind: 'ice',
            fromUserId: currentUser.id,
            targetClientId: remoteClientId,
            candidate: ev.candidate.toJSON(),
          });
        } else {
          sparkRealtime.send('rtc:ice', {
            targetClientId: remoteClientId,
            candidate: ev.candidate,
          });
        }
      };

      pc.ontrack = (ev) => {
        const incoming = ev.streams?.[0] || new MediaStream([ev.track]);
        remoteStreamRef.current = incoming;
        setHasRemoteStream(true);
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = incoming;
          remoteVideoRef.current.play().catch(() => {
            if (remoteVideoRef.current) {
              remoteVideoRef.current.muted = true;
              remoteVideoRef.current.play().catch(() => {});
            }
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          delete peerConnectionsRef.current[remoteClientId];
        }
      };

      return pc;
    };

    const sbRtc = subscribeToLiveRtcSignaling(stream.id, supabaseClientId, async (sig) => {
      if (sig.kind === 'join') {
        if (isHost) {
          if (sig.fromUserId === currentUser.id) return;
          const localStream = mediaStreamRef.current;
          if (!localStream) return;
          if (peerConnectionsRef.current[sig.fromClientId]) return;
          try {
            const pc = getOrCreatePeer(sig.fromClientId, 'sb');
            localStream.getTracks().forEach((track) => {
              pc.addTrack(track, localStream);
            });
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await sbRtc.send({
              kind: 'offer',
              fromUserId: currentUser.id,
              targetClientId: sig.fromClientId,
              sdp: offer,
            });
          } catch {
            // Ignore offer failure for disconnected peer
          }
        } else if (sig.fromUserId === stream.creatorId && !remoteStreamRef.current) {
          // Host camera started/restarted — request an offer from the host
          void sbRtc.send({
            kind: 'join',
            fromUserId: currentUser.id,
            targetClientId: sig.fromClientId,
          });
        }
        return;
      }

      if (sig.kind === 'offer' && sig.sdp) {
        try {
          const pc = getOrCreatePeer(sig.fromClientId, 'sb');
          await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
          const localGuestStream = selfGuestStreamRef.current;
          if (localGuestStream) {
            localGuestStream.getTracks().forEach((t) => pc.addTrack(t, localGuestStream));
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sbRtc.send({
            kind: 'answer',
            fromUserId: currentUser.id,
            targetClientId: sig.fromClientId,
            sdp: answer,
          });
        } catch {
          // Ignore malformed offer
        }
        return;
      }

      if (sig.kind === 'answer' && sig.sdp) {
        const pc = peerConnectionsRef.current[sig.fromClientId];
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
        } catch {
          // Ignore invalid answer state
        }
        return;
      }

      if (sig.kind === 'ice' && sig.candidate) {
        const pc = peerConnectionsRef.current[sig.fromClientId];
        if (!pc) return;
        try {
          await pc.addIceCandidate(new RTCIceCandidate(sig.candidate));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    });

    const offPeers = sparkRealtime.on(
      'rtc:peers',
      async (data: {
        liveId: string;
        peers: { clientId: string; userId: string; name: string }[];
      }) => {
        if (data.liveId !== stream.id || !isHost) return;
        const localStream = mediaStreamRef.current;
        if (!localStream) return;

        for (const peer of data.peers) {
          if (peer.userId === currentUser.id) continue;
          if (peerConnectionsRef.current[peer.clientId]) continue;

          try {
            const pc = getOrCreatePeer(peer.clientId, 'ws');
            localStream.getTracks().forEach((track) => {
              pc.addTrack(track, localStream);
            });
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sparkRealtime.send('rtc:offer', {
              targetClientId: peer.clientId,
              sdp: offer,
            });
          } catch {
            // Ignore offer failure for disconnected peer
          }
        }
      }
    );

    const offOffer = sparkRealtime.on(
      'rtc:offer',
      async (data: {
        liveId: string;
        fromClientId: string;
        sdp: RTCSessionDescriptionInit;
      }) => {
        if (data.liveId !== stream.id || !data.fromClientId || !data.sdp) return;
        try {
          const pc = getOrCreatePeer(data.fromClientId, 'ws');
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
          const localGuestStream = selfGuestStreamRef.current;
          if (localGuestStream) {
            localGuestStream.getTracks().forEach((t) => pc.addTrack(t, localGuestStream));
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sparkRealtime.send('rtc:answer', {
            targetClientId: data.fromClientId,
            sdp: answer,
          });
        } catch {
          // Ignore malformed offer
        }
      }
    );

    const offAnswer = sparkRealtime.on(
      'rtc:answer',
      async (data: {
        liveId: string;
        fromClientId: string;
        sdp: RTCSessionDescriptionInit;
      }) => {
        if (data.liveId !== stream.id || !data.fromClientId || !data.sdp) return;
        const pc = peerConnectionsRef.current[data.fromClientId];
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        } catch {
          // Ignore invalid answer state
        }
      }
    );

    const offIce = sparkRealtime.on(
      'rtc:ice',
      async (data: {
        liveId: string;
        fromClientId: string;
        candidate: RTCIceCandidateInit;
      }) => {
        if (data.liveId !== stream.id || !data.fromClientId || !data.candidate) return;
        const pc = peerConnectionsRef.current[data.fromClientId];
        if (!pc) return;
        try {
          await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    );

    sparkRealtime.send('live:join-room', { liveId: stream.id });
    void sbRtc.send({ kind: 'join', fromUserId: currentUser.id });
    const offWsReconnect = sparkRealtime.on('ws:reconnected', () => {
      sparkRealtime.send('live:join-room', { liveId: stream.id });
    });

    return () => {
      offPeers();
      offOffer();
      offAnswer();
      offIce();
      offWsReconnect();
      sbRtc.unsubscribe();
      sparkRealtime.send('live:leave-room', { liveId: stream.id });
      cleanupPeers();
    };
  }, [stream.id, stream.creatorId, isHost, currentUser.id, cameraActive]);

  // Self Co-Host webcam/mic (honors guest.mode: 'voice' | 'video' and guest.isMuted)
  useEffect(() => {
    if (!isSelfGuest || isHost || !selfGuest) {
      selfGuestStreamRef.current?.getTracks().forEach((t) => t.stop());
      selfGuestStreamRef.current = null;
      return;
    }

    let cancelled = false;
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let pollTimer: number | null = null;
    const isVideoMode = selfGuest.mode === 'video';

    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia(
          isVideoMode
            ? {
                video: {
                  facingMode: { ideal: 'user' },
                  width: { ideal: dataSaver ? 480 : 640 },
                  height: { ideal: dataSaver ? 480 : 640 },
                  frameRate: { ideal: dataSaver ? 20 : 30 },
                },
                audio: true,
              }
            : { video: false, audio: true }
        )
        .catch(() =>
          isVideoMode
            ? navigator.mediaDevices.getUserMedia({ video: true, audio: false })
            : Promise.reject(new Error('Mic unavailable'))
        )
        .then((guestStream) => {
          if (cancelled) {
            guestStream.getTracks().forEach((t) => t.stop());
            return;
          }
          selfGuestStreamRef.current = guestStream;
          guestStream.getAudioTracks().forEach((t) => {
            t.enabled = !selfGuest.isMuted;
          });
          if (isVideoMode && selfGuestVideoRef.current) {
            selfGuestVideoRef.current.srcObject = guestStream;
            selfGuestVideoRef.current.muted = true;
            selfGuestVideoRef.current.play().catch(() => {});
          }

          if (guestStream.getAudioTracks().length > 0) {
            try {
              const AudioContextCtor =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
              audioCtx = new AudioContextCtor();
              const source = audioCtx.createMediaStreamSource(guestStream);
              analyser = audioCtx.createAnalyser();
              analyser.fftSize = 256;
              source.connect(analyser);
              const data = new Uint8Array(analyser.frequencyBinCount);
              pollTimer = window.setInterval(() => {
                if (!analyser) return;
                analyser.getByteFrequencyData(data);
                const avg = data.reduce((sum, v) => sum + v, 0) / data.length;
                onSetGuestSpeaking(stream.id, selfGuest.id, avg > 14);
              }, 450);
            } catch {
              // Audio analyser unavailable
            }
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (audioCtx) audioCtx.close().catch(() => {});
      selfGuestStreamRef.current?.getTracks().forEach((t) => t.stop());
      selfGuestStreamRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSelfGuest, isHost, selfGuest?.id, selfGuest?.mode]);

  useEffect(() => {
    if (!selfGuestStreamRef.current || !selfGuest) return;
    selfGuestStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = !selfGuest.isMuted;
    });
  }, [selfGuest?.isMuted, selfGuest]);

  // Clear insufficient coins warning automatically once user tops up enough coins
  useEffect(() => {
    if (notEnoughCoinsInfo && currentUser.coins >= notEnoughCoinsInfo.needed) {
      setNotEnoughCoinsInfo(null);
    }
  }, [currentUser.coins, notEnoughCoinsInfo]);

  const spawnFloatingHeart = () => {
    onSendHeart(stream.id);
    const id = Date.now() + Math.random();
    const colors = ['#FB7185', '#7C3AED', '#A78BFA', '#F43F5E'];
    const color = colors[Math.floor(Math.random() * colors.length)];
    const offsetX = Math.floor(Math.random() * 54) - 27;
    setFloatingHearts((prev) => [...prev, { id, offsetX, color }]);
    setTimeout(() => {
      setFloatingHearts((prev) => prev.filter((h) => h.id !== id));
    }, 1900);
  };

  // Refresh coin balance from Supabase user_wallets when entering Live or opening the Gift Panel
  useEffect(() => {
    void onRefreshWalletRef.current?.();
  }, [stream.id, showGiftPanel]);

  useEffect(() => {
    setLiveRoseCount((prev) => Math.max(prev, stream.roseGoalCount || 0));
  }, [stream.roseGoalCount]);

  // Load live room gift goal & top gifters from Supabase `public.gifts` & subscribe in real time
  useEffect(() => {
    let active = true;
    seenGiftIdsRef.current = new Set();
    setRemoteGiftCoins(0);
    setRemoteGiftCount(0);
    void fetchLiveGiftsFromSupabase(stream.id, stream.creatorId).then((res) => {
      if (!active) return;
      if (res.error) {
        reportConnectionWeak('Live gifts sync', res.error, { silent: true });
        return;
      }
      res.gifts.forEach((g) => seenGiftIdsRef.current.add(g.id));
      setLiveRoseCount(res.roseCount);

      const totals = new Map<string, number>();
      for (const g of res.gifts) {
        totals.set(g.sender_id, (totals.get(g.sender_id) || 0) + Number(g.coins || 0));
      }
      const curUsers = usersRef.current;
      const me = currentUserRef.current;
      const ranked = Array.from(totals.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([uid, coins]) => {
          const u = curUsers.find((usr) => usr.id === uid) || (uid === me.id ? me : undefined);
          return {
            userId: uid,
            name: u?.name || 'Supporter',
            avatar: u?.avatar || '',
            coins,
          };
        });
      setTopGifters(ranked);
    });

    const unsub = subscribeToLiveGiftsRealtime(stream.id, (giftRow) => {
      if (seenGiftIdsRef.current.has(giftRow.id)) return;
      seenGiftIdsRef.current.add(giftRow.id);
      const isRose = String(giftRow.gift_name || '').toLowerCase() === 'rose';
      if (isRose) {
        setLiveRoseCount((prev) => prev + 1);
      }
      const matched = GIFTS.find(
        (g) => g.name.toLowerCase() === String(giftRow.gift_name || '').toLowerCase()
      );
      const coins = Number(giftRow.coins || matched?.coins || 0);
      const curUsers = usersRef.current;
      const me = currentUserRef.current;
      const sender =
        curUsers.find((u) => u.id === giftRow.sender_id) ||
        (giftRow.sender_id === me.id ? me : undefined);

      setTopGifters((prev) => {
        const nextMap = new Map(prev.map((p) => [p.userId, p]));
        const existing = nextMap.get(giftRow.sender_id);
        nextMap.set(giftRow.sender_id, {
          userId: giftRow.sender_id,
          name: existing?.name || sender?.name || 'Supporter',
          avatar: existing?.avatar || sender?.avatar || '',
          coins: (existing?.coins || 0) + coins,
        });
        return Array.from(nextMap.values())
          .sort((a, b) => b.coins - a.coins)
          .slice(0, 3);
      });

      if (giftRow.sender_id !== me.id) {
        const senderName = sender?.name || 'A viewer';
        setRemoteGiftCoins((prev) => prev + coins);
        setRemoteGiftCount((prev) => prev + 1);
        setGiftBurst({
          id: Date.now(),
          emoji: matched?.emoji || '🎁',
          name: giftRow.gift_name,
          totalCoins: coins,
          senderName,
        });
        window.setTimeout(() => setGiftBurst(null), 3200);
        if (isHostRef.current) {
          void onRefreshWalletRef.current?.();
        }

        const giftCommentId = `lc-gift-rt-${giftRow.id}`;
        if (!seenChatIdsRef.current.has(giftCommentId)) {
          seenChatIdsRef.current.add(giftCommentId);
          setRemoteChatComments((prev) => [
            ...prev,
            {
              id: giftCommentId,
              userId: giftRow.sender_id,
              userName: senderName,
              userAvatar: sender?.avatar || '',
              role: giftRow.sender_id === stream.creatorId ? 'host' : 'viewer',
              text: `sent ${matched?.emoji || '🎁'} ${giftRow.gift_name} (${coins.toLocaleString()} ${
                coins === 1 ? 'Coin' : 'Coins'
              })`,
              isGift: true,
            },
          ]);
        }
      }
    });

    return () => {
      active = false;
      unsub();
    };
  }, [stream.id, stream.creatorId, currentUser.id]);

  // Subscribe to real-time live room chat & emojis for both people on stage and viewers
  useEffect(() => {
    setRemoteChatComments([]);
    const initialIds = new Set<string>();
    (stream.comments || []).forEach((c) => initialIds.add(c.id));
    seenChatIdsRef.current = initialIds;

    const channel = subscribeToLiveRoomChat(stream.id, (msg) => {
      if (seenChatIdsRef.current.has(msg.id)) return;
      seenChatIdsRef.current.add(msg.id);
      setRemoteChatComments((prev) => {
        if (prev.some((c) => c.id === msg.id)) return prev;
        return [...prev, msg];
      });
    });
    liveChatChannelRef.current = channel;

    return () => {
      channel.unsubscribe();
      if (liveChatChannelRef.current === channel) {
        liveChatChannelRef.current = null;
      }
    };
  }, [stream.id]);

  const mergedComments = useMemo(() => {
    const byId = new Map<string, LiveComment>();
    for (const c of stream.comments || []) {
      byId.set(c.id, c);
    }
    for (const c of remoteChatComments) {
      const existing = byId.get(c.id);
      byId.set(c.id, existing ? { ...existing, ...c } : c);
    }
    return Array.from(byId.values());
  }, [stream.comments, remoteChatComments]);

  useEffect(() => {
    const el = liveChatListRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [mergedComments.length]);

  const submitLiveChatMessage = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    const cid = `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const role: 'host' | 'guest' | 'viewer' = isHost
      ? 'host'
      : isSelfGuest
      ? 'guest'
      : 'viewer';
    seenChatIdsRef.current.add(cid);
    onSendComment(stream.id, trimmed, cid);
    void liveChatChannelRef.current?.send({
      id: cid,
      userId: currentUser.id,
      userName: currentUser.name,
      userAvatar: currentUser.avatar,
      role,
      text: trimmed,
    });
    setCommentText('');
    setShowLiveEmojiPicker(false);
  };

  const handleAppendLiveEmoji = (emoji: string) => {
    setCommentText((prev) => `${prev}${emoji}`);
    commentInputRef.current?.focus();
  };

  const openGiftPaymentSheet = (giftOrId: GiftItem | GiftId) => {
    const gift =
      typeof giftOrId === 'string'
        ? GIFTS.find((g) => g.id === giftOrId)
        : giftOrId;
    if (!gift) return;
    const methods = getGiftPaymentMethodsForCountry(currentUser.country);
    setSelectedGiftId(gift.id);
    setNotEnoughCoinsInfo(null);
    setPaymentMethod(methods[0] || 'MTN MoMo');
    setMomoStep('phone');
    setVerifiedPhoneForPin('');
    setPaymentPin('');
    setPaymentProgressLabel(null);
    setPaymentStatus('idle');
    setPaymentError(null);
    setPaymentGiftTarget(gift);
  };

  const handleCancelGiftPayment = () => {
    if (paymentAbortRef.current) {
      paymentAbortRef.current.abort();
      paymentAbortRef.current = null;
    }
    setPaymentPin('');
    setMomoStep('phone');
    setVerifiedPhoneForPin('');
    setPaymentProgressLabel(null);
    setPaymentStatus('idle');
    setPaymentError(null);
    setPaymentGiftTarget(null);
  };

  const handleContinueToMomoPin = () => {
    const check = validateMobileMoneyNumber(paymentPhone, paymentMethod, currentUser.country);
    if (!check.ok || !check.normalized) {
      setPaymentError(check.error || `Enter a valid ${paymentMethod} mobile number.`);
      return;
    }
    setVerifiedPhoneForPin(check.normalized);
    setPaymentPin('');
    setPaymentError(null);
    setMomoStep('pin');
  };

  const handleSubmitGiftPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentGiftTarget || paymentStatus === 'processing') return;

    const isBank = isBankPaymentMethod(paymentMethod);
    const isCard = isCardPaymentMethod(paymentMethod);
    const isMoMo = !isBank && !isCard;

    if (isMoMo && momoStep === 'phone') {
      handleContinueToMomoPin();
      return;
    }

    let resolvedPhone = paymentPhone.trim();
    if (isBank) {
      const bankCheck = validateBankAccountDetails({
        bankName,
        accountNumber: bankAccountNumber,
        accountName: bankAccountName,
      });
      if (!bankCheck.ok || !bankCheck.normalized) {
        setPaymentError(bankCheck.error || 'Enter valid bank account details.');
        return;
      }
      resolvedPhone = `${bankCheck.normalized.bankName} · ${bankCheck.normalized.accountNumber} · ${bankCheck.normalized.accountName}`;
    } else if (isCard) {
      const validationErr = validateGiftPaymentPhone(paymentPhone, paymentMethod);
      if (validationErr) {
        setPaymentError(validationErr);
        return;
      }
    } else {
      const numberCheck = validateMobileMoneyNumber(paymentPhone, paymentMethod, currentUser.country);
      if (!numberCheck.ok || !numberCheck.normalized || numberCheck.normalized !== verifiedPhoneForPin) {
        setMomoStep('phone');
        setVerifiedPhoneForPin('');
        setPaymentPin('');
        setPaymentError(numberCheck.error || 'Re-verify your mobile number before entering PIN.');
        return;
      }
      if (!/^\d{4,6}$/.test(paymentPin.trim())) {
        setPaymentError(`Enter your 4 to 6-digit ${paymentMethod} PIN for ${verifiedPhoneForPin}.`);
        return;
      }
      resolvedPhone = verifiedPhoneForPin;
    }

    const paidGift = paymentGiftTarget;
    const submittedPin = isMoMo ? paymentPin.trim() : undefined;
    setPaymentError(null);
    setPaymentProgressLabel(
      isMoMo
        ? `Verifying PIN for ${resolvedPhone}...`
        : isBank
        ? 'Verifying bank account...'
        : 'Authorizing payment...'
    );
    setPaymentStatus('processing');

    const controller = new AbortController();
    paymentAbortRef.current = controller;

    try {
      const result = await processGiftPayment(
        {
          gift: paidGift,
          liveId: stream.id,
          senderId: currentUser.id,
          senderName: currentUser.name,
          recipientId: creator.id,
          recipientName: creator.name,
          country: currentUser.country,
          method: paymentMethod,
          phoneNumber: resolvedPhone,
          pin: submittedPin,
          bankName: isBank ? bankName.trim() : undefined,
          accountNumber: isBank ? bankAccountNumber.trim() : undefined,
          accountName: isBank ? bankAccountName.trim() : undefined,
          onProgressStage: (label) => setPaymentProgressLabel(label),
        },
        controller.signal
      );

      setPaymentPin('');
      setPaymentProgressLabel(null);

      if (!result.ok || result.status !== 'successful') {
        if (result.status === 'cancelled') {
          setPaymentStatus('idle');
          return;
        }
        setPaymentStatus('failed');
        setPaymentError(result.error || 'Payment failed. Gift was not sent.');
        return;
      }

      // Payment succeeded: ONLY NOW send gift animation, add to chat, update roses progress & credit creator earnings
      paymentAbortRef.current = null;
      setPaymentStatus('idle');
      setPaymentError(null);
      setMomoStep('phone');
      setVerifiedPhoneForPin('');
      setPaymentGiftTarget(null);
      setShowGiftPanel(false);

      onPaidGiftSuccess?.({
        liveId: stream.id,
        gift: paidGift,
        payment: result,
      });

      const chatId = `lc-gift-${result.txRef}`;
      seenChatIdsRef.current.add(chatId);
      const chatText = `sent ${paidGift.emoji} ${paidGift.name} (${result.amountUgx.toLocaleString()} UGX via ${result.method})`;
      setRemoteChatComments((prev) => [
        ...prev,
        {
          id: chatId,
          userId: currentUser.id,
          userName: currentUser.name,
          userAvatar: currentUser.avatar,
          role: isHost ? 'host' : isSelfGuest ? 'guest' : 'viewer',
          text: chatText,
          isGift: true,
        },
      ]);
      void liveChatChannelRef.current?.send({
        id: chatId,
        userId: currentUser.id,
        userName: currentUser.name,
        userAvatar: currentUser.avatar,
        role: isHost ? 'host' : isSelfGuest ? 'guest' : 'viewer',
        text: chatText,
      });

      if (paidGift.id === 'rose') {
        setLiveRoseCount((prev) => prev + 1);
      }

      setTopGifters((prev) => {
        const nextMap = new Map(prev.map((p) => [p.userId, p]));
        const existing = nextMap.get(currentUser.id);
        nextMap.set(currentUser.id, {
          userId: currentUser.id,
          name: currentUser.name,
          avatar: currentUser.avatar,
          coins: (existing?.coins || 0) + paidGift.coins,
        });
        return Array.from(nextMap.values())
          .sort((a, b) => b.coins - a.coins)
          .slice(0, 3);
      });

      setGiftBurst({
        id: Date.now(),
        emoji: paidGift.emoji,
        name: paidGift.name,
        totalCoins: paidGift.coins,
        senderName: currentUser.name,
      });
      window.setTimeout(() => {
        setGiftBurst(null);
      }, 3200);
    } catch (err) {
      setPaymentPin('');
      setPaymentProgressLabel(null);
      setPaymentStatus('failed');
      setPaymentError(
        err instanceof Error && err.message
          ? err.message
          : 'Payment failed. Gift was not sent.'
      );
    } finally {
      if (paymentAbortRef.current === controller) {
        paymentAbortRef.current = null;
      }
    }
  };

  useEffect(() => {
    return () => {
      paymentAbortRef.current?.abort();
    };
  }, []);

  const handleFinishLive = () => {
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    selfGuestStreamRef.current?.getTracks().forEach((t) => t.stop());
    setEndedSummary({ ...stream, isLive: false, guests: [] });
    onEndLive(stream.id);
  };

  const formatDuration = (startedAt: number) => {
    const seconds = Math.max(12, Math.floor((Date.now() - startedAt) / 1000));
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  if (endedSummary) {
    const myEarnedCoins = currentUser.earnedCoins ?? 0;

    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center p-5">
        <div className="w-full max-w-md rounded-3xl bg-zinc-950 border border-zinc-800 p-6 space-y-6">
          <div className="text-center space-y-1.5">
            <div className="h-14 w-14 rounded-2xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center mx-auto mb-3">
              <Sparkles className="h-7 w-7 text-[#A78BFA]" />
            </div>
            <h2 className="font-display text-2xl font-extrabold text-white">Live Ended</h2>
            <p className="text-xs text-zinc-400">
              {endedSummary.category} · {endedSummary.title}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5">
              <p className="text-xs text-zinc-400">Duration</p>
              <p className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
                {formatDuration(endedSummary.startedAt)}
              </p>
            </div>
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5">
              <p className="text-xs text-zinc-400">Peak Viewers</p>
              <p className="font-mono text-xl font-bold text-white mt-1 tabular-nums">
                {endedSummary.peakViewers.toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5">
              <p className="text-xs text-zinc-400">Hearts</p>
              <p className="font-mono text-xl font-bold text-rose-400 mt-1 tabular-nums">
                {endedSummary.heartsCount.toLocaleString()}
              </p>
            </div>
            <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-3.5">
              <p className="text-xs text-zinc-400">Total Gifts</p>
              <p className="font-mono text-xl font-bold text-amber-400 mt-1 tabular-nums">
                {endedSummary.giftsCount.toLocaleString()}
              </p>
            </div>
          </div>

          {isHost && (
            <div className="rounded-2xl bg-[#7C3AED]/10 border border-[#7C3AED]/30 p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#C4B5FD]">
                  Your Earnings
                </p>
                <p className="font-mono text-lg font-bold text-white tabular-nums mt-0.5">
                  {myEarnedCoins.toLocaleString()} Coins
                </p>
              </div>
              <p className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                {formatMoneyFromUgx(myEarnedCoins * UGX_PER_COIN, currentUser.country)}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm transition-colors"
          >
            Back to SPARK
          </button>
        </div>
      </div>
    );
  }

  // Host + Guests screen closed if Host ended live while viewer was watching
  if (!stream.isLive && !isHost) {
    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center p-5">
        <div className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-6 text-center space-y-4">
          <Radio className="h-9 w-9 text-[#A78BFA] mx-auto" />
          <h2 className="font-display text-xl font-extrabold text-white">
            Host Ended the Live
          </h2>
          <p className="text-xs text-zinc-400">
            {creator.name} ended &ldquo;{stream.title}&rdquo; for everyone.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-bold"
          >
            Back to SPARK
          </button>
        </div>
      </div>
    );
  }

  const viewerLabel = `${stream.viewersCount.toLocaleString()} ${
    stream.viewersCount === 1 ? 'viewer' : 'viewers'
  }`;

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center">
      <div className="relative h-full w-full lg:max-w-[460px] lg:h-[calc(100dvh-28px)] lg:rounded-3xl overflow-hidden bg-zinc-950 lg:border lg:border-zinc-800 flex flex-col">
        {/* Background Host Stage when 0 Guests (Co-Host stage takes top slot when guests > 0) */}
        {guests.length === 0 && (
          <div className="absolute inset-0">
            {audioOnlyMode ? (
              <div className="h-full w-full bg-gradient-to-b from-zinc-900 via-zinc-950 to-black flex flex-col items-center justify-center px-6 text-center gap-3">
                {stream.videoUrl && (
                  <audio
                    src={getCloudinaryAudioOnlyUrl(stream.videoUrl) || stream.videoUrl}
                    autoPlay
                    loop
                    muted={postedVideoMuted}
                  />
                )}
                {!isHost && !stream.videoUrl && hasRemoteStream && (
                  <audio ref={remoteAudioRef} autoPlay playsInline />
                )}
                <div className="relative">
                  <div className="absolute -inset-3 rounded-full bg-[#7C3AED]/25 animate-ping" />
                  <UserAvatar
                    src={getLiteImageUrl(creator.avatar, dataSaver)}
                    name={creator.name}
                    className="relative h-24 w-24 rounded-full object-cover border-2 border-[#A78BFA] shadow-2xl"
                  />
                </div>
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-xs font-bold">
                    <Headphones className="h-3.5 w-3.5" />
                    Audio Only Mode
                  </span>
                  <p className="text-xs text-zinc-400">
                    {stream.videoUrl
                      ? 'Low-data audio stream active'
                      : isHost
                      ? 'Camera paused to save data · Mic active'
                      : 'Listening to live audio'}
                  </p>
                </div>
                {stream.videoUrl && (
                  <button
                    type="button"
                    onClick={() => setPostedVideoMuted((prev) => !prev)}
                    className="px-3.5 py-1.5 rounded-full bg-zinc-900 border border-white/15 text-xs font-bold text-white flex items-center gap-1.5"
                  >
                    {postedVideoMuted ? (
                      <>
                        <VolumeX className="h-3.5 w-3.5 text-zinc-300" />
                        <span>Unmute Audio</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Mute Audio</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            ) : stream.videoUrl ? (
              <>
                <video
                  ref={postedLiveVideoRef}
                  key={stream.videoUrl}
                  src={stream.videoUrl}
                  poster={getLiteImageUrl(stream.coverImage, dataSaver)}
                  autoPlay
                  loop
                  muted={postedVideoMuted}
                  playsInline
                  onLoadedMetadata={(e) => {
                    e.currentTarget.play().catch(() => {});
                  }}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPostedVideoMuted((prev) => {
                      const next = !prev;
                      if (postedLiveVideoRef.current) {
                        postedLiveVideoRef.current.muted = next;
                        postedLiveVideoRef.current.play().catch(() => {});
                      }
                      return next;
                    });
                  }}
                  aria-label={postedVideoMuted ? 'Unmute live video' : 'Mute live video'}
                  className="absolute top-28 right-3.5 z-20 h-9 w-9 rounded-full bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/80"
                >
                  {postedVideoMuted ? (
                    <VolumeX className="h-4 w-4 text-zinc-300" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-white" />
                  )}
                </button>
              </>
            ) : isHost ? (
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                onLoadedMetadata={(e) => {
                  e.currentTarget.muted = true;
                  e.currentTarget.play().catch(() => {});
                }}
                className={`h-full w-full object-cover ${
                  facingMode === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />
            ) : hasRemoteStream ? (
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="h-full w-full object-cover"
              />
            ) : (
              <img
                src={getLiteImageUrl(stream.coverImage, dataSaver)}
                alt={stream.title}
                loading="lazy"
                className="h-full w-full object-cover animate-video-motion"
                referrerPolicy="no-referrer"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/45 pointer-events-none" />

            {isHost && !stream.videoUrl && cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-black/75 z-10 space-y-3">
                <Camera className="h-9 w-9 text-[#A78BFA]" />
                <p className="text-sm font-bold text-white">Live Camera Paused</p>
                <p className="text-xs text-zinc-300 max-w-xs">{cameraError}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCameraRetryTick((n) => n + 1)}
                    className="min-h-[40px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold"
                  >
                    Retry Camera
                  </button>
                  {onUpdateLiveVideo && (
                    <button
                      type="button"
                      onClick={() => setShowPostVideoModal(true)}
                      className="min-h-[40px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/15 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <Video className="h-3.5 w-3.5 text-[#A78BFA]" />
                      Post Video Live
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Top Live Header */}
        <div className="relative z-20 px-3.5 pt-3 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            {/* Creator Info + Likes + Follow + LIVE badge */}
            <div className="flex items-center gap-2 min-w-0">
              <UserAvatar
                src={creator.avatar}
                name={creator.name}
                email={creator.email}
                hasActiveStatus={Boolean(activeStatusUserIds?.has(creator.id))}
                onStatusClick={
                  activeStatusUserIds?.has(creator.id) && onOpenStatus
                    ? () => onOpenStatus(creator.id)
                    : undefined
                }
                className="h-9 w-9 rounded-full object-cover border-2 border-[#7C3AED] shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-display text-sm font-bold text-white truncate">
                    {creator.name}
                  </p>
                  <VerifiedBadge
                    followersCount={creator.followersCount}
                    isVerified={creator.isVerified}
                    badgeColor={creator.verificationBadgeColor}
                    size="sm"
                  />
                  {!isHost && onToggleFollow && (
                    <button
                      type="button"
                      onClick={() => onToggleFollow(creator.id)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 transition-colors ${
                        isFollowingCreator
                          ? 'bg-white/15 text-zinc-200 border border-white/20'
                          : 'bg-rose-500 hover:bg-rose-600 text-white'
                      }`}
                    >
                      {isFollowingCreator ? 'Following' : '+ Follow'}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-300 truncate">
                  <span className="tabular-nums font-semibold">
                    {stream.heartsCount.toLocaleString()} likes
                  </span>
                  <span>·</span>
                  <span className="truncate">{stream.title}</span>
                </div>
              </div>
            </div>

            {/* Top Gifters + Viewers + Post Video / Flip + End/Close */}
            <div className="flex items-center gap-1.5 shrink-0">
              {topGifters.slice(0, 2).map((tg, idx) => (
                <div
                  key={tg.userId}
                  title={`${tg.name}: ${tg.coins.toLocaleString()} coins`}
                  className="relative hidden sm:block"
                >
                  <UserAvatar
                    src={tg.avatar}
                    name={tg.name}
                    className={`h-7 w-7 rounded-full border ${
                      idx === 0 ? 'border-amber-400' : 'border-zinc-400'
                    }`}
                    textClassName="text-[10px]"
                  />
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-1 rounded bg-amber-400 text-black text-[8px] font-extrabold leading-tight">
                    {tg.coins >= 1000 ? `${Math.floor(tg.coins / 1000)}k` : tg.coins}
                  </span>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setAudioOnlyMode((prev) => !prev)}
                aria-label={audioOnlyMode ? 'Switch to video mode' : 'Switch to audio only mode'}
                className={`min-h-[30px] px-2.5 rounded-full backdrop-blur-md border flex items-center gap-1 text-[10px] font-bold whitespace-nowrap transition-colors ${
                  audioOnlyMode
                    ? 'bg-amber-500/25 border-amber-400/50 text-amber-200'
                    : 'bg-black/65 border-white/15 text-zinc-200 hover:text-white'
                }`}
              >
                <Headphones className="h-3 w-3 shrink-0" />
                <span>{audioOnlyMode ? 'Audio Only' : 'Audio'}</span>
              </button>
              <div className="px-2 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 flex items-center gap-1 text-[11px] font-semibold tabular-nums whitespace-nowrap">
                <Users className="h-3 w-3 text-zinc-300" />
                {viewerLabel}
              </div>
              {isHost && onUpdateLiveVideo && (
                <button
                  type="button"
                  onClick={() => {
                    setLiveVideoDraftUrl(stream.videoUrl || '');
                    setLiveVideoModalError(null);
                    setShowPostVideoModal(true);
                  }}
                  aria-label="Post video on live"
                  title="Post or change video on live"
                  className={`min-h-[34px] min-w-[34px] rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                    stream.videoUrl
                      ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                      : 'bg-black/65 border-white/15 text-white hover:border-[#7C3AED]'
                  }`}
                >
                  <Video className="h-3.5 w-3.5" />
                </button>
              )}
              {isHost && !stream.videoUrl && (
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))
                  }
                  aria-label="Flip live camera"
                  className="min-h-[34px] min-w-[34px] rounded-full bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              )}
              {isHost ? (
                <button
                  type="button"
                  onClick={handleFinishLive}
                  className="min-h-[34px] px-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-xs font-bold text-white whitespace-nowrap"
                >
                  End Live
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Leave live"
                  className="min-h-[36px] min-w-[36px] rounded-full bg-black/65 backdrop-blur-md flex items-center justify-center text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          {/* Gift Count + Co-Host Action Strip + User Coin Balance */}
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 text-[11px]">
              <Gem className="h-3 w-3 text-sky-400 shrink-0" />
              {isHost && (
                <>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {(currentUser.earnedCoins ?? 0).toLocaleString()}
                  </span>
                  <span className="text-zinc-300">Earned</span>
                  <span className="text-zinc-500">·</span>
                </>
              )}
              <span className="font-mono font-semibold text-[#C4B5FD] tabular-nums">
                {(stream.giftsCount + remoteGiftCount).toLocaleString()} gifts
              </span>
              {remoteGiftCoins > 0 && !isHost && (
                <>
                  <span className="text-zinc-500">·</span>
                  <span className="font-mono font-semibold text-amber-300 tabular-nums">
                    {remoteGiftCoins.toLocaleString()} Coins
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Host Guest Manager / Viewer Request-to-Join or Leave Button */}
              {isHost ? (
                <button
                  type="button"
                  onClick={() => setShowInviteModal(true)}
                  className={`relative min-h-[32px] px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1 border whitespace-nowrap transition-colors ${
                    isRoomFull
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-[#7C3AED] border-[#A78BFA]/60 text-white hover:bg-[#6D28D9]'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>
                    {isRoomFull
                      ? `Full (${guests.length}/${MAX_COHOST_GUESTS})`
                      : `Guests (${guests.length})`}
                  </span>
                  {pendingRequests.length > 0 && (
                    <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[9px] font-extrabold tabular-nums">
                      {pendingRequests.length}
                    </span>
                  )}
                </button>
              ) : isSelfGuest && selfGuest ? (
                <button
                  type="button"
                  disabled={liveGuestBusyId === selfGuest.id}
                  onClick={() => void handleRemoveOrLeaveGuestSupabase(selfGuest)}
                  className="min-h-[32px] px-2.5 rounded-full bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap"
                >
                  <UserMinus className="h-3.5 w-3.5" />
                  Leave Chat
                </button>
              ) : myPendingRequest ? (
                <button
                  type="button"
                  disabled={liveGuestBusyId === myPendingRequest.id}
                  onClick={() => void handleViewerCancelRequest(myPendingRequest)}
                  className="min-h-[32px] px-2.5 rounded-full bg-amber-500/25 border border-amber-400/50 hover:bg-amber-500/35 text-amber-200 text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Waiting for host... {requestSecondsLeft}s</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-black/40 text-white text-[10px] font-extrabold">
                    Cancel
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isRoomFull}
                  onClick={() => {
                    setRequestOutcomeNotice(null);
                    setShowRequestModeModal(true);
                  }}
                  className={`min-h-[32px] px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1 border whitespace-nowrap transition-colors ${
                    isRoomFull
                      ? 'bg-zinc-900 border-amber-500/40 text-amber-300 cursor-not-allowed'
                      : 'bg-[#7C3AED] border-[#A78BFA]/50 text-white hover:bg-[#6D28D9]'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>
                    {isRoomFull ? 'Room Full' : 'Request to Join'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowLiveReceipts(true)}
                className="min-h-[32px] px-2.5 rounded-full bg-black/65 backdrop-blur-md border border-emerald-400/35 flex items-center gap-1 text-[11px] font-bold text-emerald-300 hover:border-emerald-400 transition-colors shrink-0"
                title="Creator real balance & gift receipts"
              >
                <Receipt className="h-3 w-3 text-emerald-400" />
                <span className="font-mono tabular-nums">
                  {formatMoneyFromUgx(creator.realEarningsUgx || 0, currentUser.country)}
                </span>
              </button>

              {walletError && !walletLoading ? (
                <div className="min-h-[32px] pl-2.5 pr-1 rounded-full bg-black/65 backdrop-blur-md border border-amber-400/35 text-amber-300 flex items-center gap-1.5 text-[11px] font-bold shrink-0">
                  <Coins className="h-3 w-3 text-amber-400" />
                  <span className="font-mono tabular-nums">0 Coins</span>
                  {onRefreshWallet && (
                    <button
                      type="button"
                      onClick={() => void onRefreshWallet()}
                      className="px-2 py-0.5 rounded-full bg-amber-400 hover:bg-amber-300 text-black text-[10px] font-extrabold"
                    >
                      Retry
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenWallet}
                  title="Coin balance"
                  className="min-h-[32px] px-2.5 rounded-full bg-black/65 backdrop-blur-md border border-amber-400/35 text-amber-300 hover:border-amber-400 flex items-center gap-1 text-[11px] font-bold transition-colors shrink-0"
                >
                  <Coins className="h-3 w-3 text-amber-400" />
                  <span className="font-mono tabular-nums">
                    {walletLoading ? '...' : (currentUser.coins ?? 0).toLocaleString()}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Live Rose Gift Goal Counter */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setShowGiftPanel(true);
              }}
              className="rounded-full bg-black/65 backdrop-blur-md border border-rose-400/35 px-3 py-1 flex items-center gap-2 hover:border-rose-400 transition-colors"
            >
              <span className="text-sm leading-none">🌹</span>
              <div className="text-left">
                <div className="flex items-center gap-1.5 text-[10px] font-extrabold text-white leading-none tabular-nums">
                  <span>
                    {liveRoseCount}/{roseGoalTarget} roses
                  </span>
                </div>
                <div className="mt-1 h-1 w-24 rounded-full bg-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((liveRoseCount / Math.max(1, roseGoalTarget)) * 100)
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </button>

            <span
              className={`px-2.5 py-1 rounded-full bg-gradient-to-r ${gifterInfo.badgeColor} text-[10px] font-extrabold text-white shadow`}
            >
              Lv.{gifterInfo.level}
            </span>
          </div>

          {(liveRoomFullNotice || requestOutcomeNotice) && (
            <div className="rounded-xl bg-zinc-950/90 border border-amber-400/40 px-3 py-1.5 text-[11px] font-semibold text-amber-200 flex items-center justify-between gap-2">
              <span className="truncate">{requestOutcomeNotice || liveRoomFullNotice}</span>
              <button
                type="button"
                onClick={() => {
                  setLiveRoomFullNotice(null);
                  setRequestOutcomeNotice(null);
                }}
                className="text-zinc-300 hover:text-white shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Viewer Prompt: Host Invited You — Choose Voice Chat Only or Video Chat */}
          {!isHost && myPendingInvite && (
            <div className="rounded-2xl bg-[#2E1065]/95 backdrop-blur-md border-2 border-[#A78BFA] p-3 space-y-2.5 shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <UserAvatar
                    src={creator.avatar}
                    name={creator.name}
                    className="h-8 w-8 rounded-full object-cover border border-white/40 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-white truncate">
                      {creator.name} invited you to Live Guest Chat
                    </p>
                    <p className="text-[11px] text-purple-200">
                      Choose Voice Chat Only or Video Chat
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleViewerRespondInvite(myPendingInvite, false)}
                  className="px-2 py-1 rounded-lg bg-black/40 text-[11px] font-semibold text-zinc-200 hover:text-white shrink-0"
                >
                  Decline
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={liveGuestBusyId === myPendingInvite.id}
                  onClick={() => void handleViewerRespondInvite(myPendingInvite, true, 'voice')}
                  className="min-h-[36px] px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-bold text-white flex items-center justify-center gap-1.5"
                >
                  <Mic className="h-3.5 w-3.5 text-emerald-300" />
                  Voice Chat Only
                </button>
                <button
                  type="button"
                  disabled={liveGuestBusyId === myPendingInvite.id}
                  onClick={() => void handleViewerRespondInvite(myPendingInvite, true, 'video')}
                  className="min-h-[36px] px-3 rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] text-xs font-bold text-white flex items-center justify-center gap-1.5"
                >
                  <Video className="h-3.5 w-3.5" />
                  Video Chat
                </button>
              </div>
            </div>
          )}

          {/* Pinned Chat Message Card */}
          {stream.pinnedComment && (() => {
            const pinnedUser = stream.pinnedComment.userId
              ? users.find((u) => u.id === stream.pinnedComment?.userId)
              : undefined;
            return (
              <div className="rounded-xl bg-[#7C3AED]/85 backdrop-blur-md border border-[#C4B5FD]/40 px-3 py-1.5 flex items-start justify-between gap-2 shadow-lg">
                <div className="flex items-start gap-1.5 min-w-0">
                  <Pin className="h-3.5 w-3.5 text-amber-300 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold text-amber-200 uppercase tracking-wide">
                      Pinned by Host
                    </p>
                    <p className="text-xs text-white break-words flex items-center gap-1 flex-wrap">
                      <span className="font-bold">{stream.pinnedComment.userName}</span>
                      <VerifiedBadge
                        followersCount={
                          pinnedUser?.followersCount ?? stream.pinnedComment.followersCount ?? 0
                        }
                        isVerified={pinnedUser?.isVerified ?? stream.pinnedComment.isVerified}
                        badgeColor={pinnedUser?.verificationBadgeColor}
                        size="sm"
                      />
                      <span>: {stream.pinnedComment.text}</span>
                    </p>
                  </div>
                </div>
                {isHost && (
                  <button
                    type="button"
                    onClick={() => onPinComment(stream.id, null)}
                    className="px-2 py-1 rounded-lg bg-black/35 text-[10px] font-bold text-white shrink-0 flex items-center gap-1"
                  >
                    <PinOff className="h-3 w-3" />
                    Unpin
                  </button>
                )}
              </div>
            );
          })()}
        </div>

        {/* SIDE-BY-SIDE LIVE STAGE: HOST NEXT TO GUEST(S) WITH PROFILE PHOTO & NAME */}
        {guests.length > 0 ? (
          <div className="relative z-10 flex-1 min-h-0 flex flex-col px-3 pt-2 gap-2">
            {/* Guest Stage Controls Header */}
            <div className="flex items-center justify-between gap-2 px-0.5 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <p className="text-[11px] font-bold text-zinc-200 whitespace-nowrap">
                  Live Stage · Host + {guests.length} {guests.length === 1 ? 'Guest' : 'Guests'}
                </p>
                {isRoomFull && (
                  <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[10px] font-extrabold text-amber-200 whitespace-nowrap">
                    Full
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {isSelfGuest && selfGuest && (
                  <>
                    <button
                      type="button"
                      disabled={liveGuestBusyId === selfGuest.id}
                      onClick={() => void handleToggleGuestMuteSupabase(selfGuest)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 ${
                        selfGuest.isMuted
                          ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                          : 'bg-[#7C3AED] text-white'
                      }`}
                    >
                      {selfGuest.isMuted ? (
                        <>
                          <MicOff className="h-3 w-3" />
                          Muted
                        </>
                      ) : (
                        <>
                          <Mic className="h-3 w-3" />
                          Mic On
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={liveGuestBusyId === selfGuest.id}
                      onClick={() => void handleRemoveOrLeaveGuestSupabase(selfGuest)}
                      className="px-2 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[10px] font-bold flex items-center gap-1"
                    >
                      <UserMinus className="h-3 w-3" />
                      Leave
                    </button>
                  </>
                )}
                {isHost && !isRoomFull && (
                  <button
                    type="button"
                    onClick={() => setShowInviteModal(true)}
                    className="px-2.5 py-1 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-[10px] font-bold text-white flex items-center gap-1"
                  >
                    <UserPlus className="h-3 w-3" />
                    Invite
                  </button>
                )}
              </div>
            </div>

            {/* Responsive Side-by-Side Grid: Host Tile + Guest Tiles Next to Host */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
              <div className="grid grid-cols-2 gap-2">
                {/* HOST TILE */}
                <div
                  className={`relative aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-900 transition-all ${
                    hostSpeaking
                      ? 'border-2 border-[#7C3AED] shadow-lg shadow-[#7C3AED]/30'
                      : 'border border-zinc-800'
                  }`}
                >
                  {isHost ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      muted
                      playsInline
                      onLoadedMetadata={(e) => {
                        e.currentTarget.muted = true;
                        e.currentTarget.play().catch(() => {});
                      }}
                      className={`h-full w-full object-cover ${
                        facingMode === 'user' ? 'scale-x-[-1]' : ''
                      }`}
                    />
                  ) : hasRemoteStream ? (
                    <video
                      ref={remoteVideoRef}
                      autoPlay
                      playsInline
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <img
                      src={stream.coverImage}
                      alt={creator.name}
                      className="h-full w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 pointer-events-none" />

                  <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                    <span className="px-2 py-0.5 rounded-md bg-[#7C3AED] text-[10px] font-extrabold text-white">
                      HOST
                    </span>
                    {isHost && cameraError && (
                      <button
                        type="button"
                        onClick={() => setCameraRetryTick((n) => n + 1)}
                        className="px-2 py-0.5 rounded-md bg-black/75 text-[10px] font-bold text-[#C4B5FD] border border-white/15"
                      >
                        Retry Cam
                      </button>
                    )}
                  </div>

                  <div className="absolute bottom-2 left-2 right-2 flex items-center gap-1.5 min-w-0">
                    <UserAvatar
                      src={creator.avatar}
                      name={creator.name}
                      email={creator.email}
                      hasActiveStatus={Boolean(activeStatusUserIds?.has(creator.id))}
                      onStatusClick={
                        activeStatusUserIds?.has(creator.id) && onOpenStatus
                          ? () => onOpenStatus(creator.id)
                          : undefined
                      }
                      className="h-6 w-6 rounded-full object-cover border border-white/40 shrink-0"
                    />
                    <span className="text-xs font-extrabold text-white truncate drop-shadow">
                      {creator.name}
                    </span>
                    <VerifiedBadge
                      followersCount={creator.followersCount}
                      isVerified={creator.isVerified}
                      badgeColor={creator.verificationBadgeColor}
                      size="sm"
                    />
                  </div>
                </div>

                {/* GUEST TILES NEXT TO THE HOST (WITH PROFILE PHOTO, NAME, VOICE/VIDEO MODE, MUTE/REMOVE) */}
                {guests.map((guest) => {
                  const isSelf = guest.userId === currentUser.id;
                  const guestUser = users.find((u) => u.id === guest.userId);
                  const speakingActive = guest.isSpeaking && !guest.isMuted;
                  const isVideoGuest = guest.mode === 'video';
                  return (
                    <div
                      key={guest.id}
                      className={`relative aspect-[3/4] rounded-2xl overflow-hidden bg-zinc-900 transition-all ${
                        speakingActive
                          ? 'border-2 border-[#7C3AED] ring-2 ring-[#A78BFA]/60 shadow-[0_0_16px_rgba(124,58,237,0.45)]'
                          : 'border border-zinc-800'
                      }`}
                    >
                      {isVideoGuest && isSelf && !isHost ? (
                        <video
                          ref={selfGuestVideoRef}
                          autoPlay
                          muted
                          playsInline
                          className="h-full w-full object-cover scale-x-[-1]"
                        />
                      ) : (
                        <div className="h-full w-full bg-gradient-to-br from-[#2E1065]/70 via-zinc-950 to-zinc-900 flex flex-col items-center justify-center p-3">
                          <UserAvatar
                            src={guest.avatar || guestUser?.avatar}
                            name={guest.name}
                            email={guestUser?.email}
                            hasActiveStatus={Boolean(activeStatusUserIds?.has(guest.userId))}
                            onStatusClick={
                              activeStatusUserIds?.has(guest.userId) && onOpenStatus
                                ? () => onOpenStatus(guest.userId)
                                : undefined
                            }
                            className={`h-20 w-20 rounded-full object-cover border-2 ${
                              speakingActive ? 'border-[#A78BFA]' : 'border-white/25'
                            }`}
                          />
                        </div>
                      )}

                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/35 pointer-events-none" />

                      {/* Top Row: Mode badge + Host Mute/Remove or Mute Indicator */}
                      <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1 ${
                            isVideoGuest
                              ? 'bg-black/65 text-[#C4B5FD] border border-white/15'
                              : 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/35'
                          }`}
                        >
                          {isVideoGuest ? (
                            <>
                              <Video className="h-2.5 w-2.5" />
                              Video
                            </>
                          ) : (
                            <>
                              <Mic className="h-2.5 w-2.5" />
                              Voice Only
                            </>
                          )}
                        </span>

                        <div className="flex items-center gap-1">
                          {isHost ? (
                            <>
                              <button
                                type="button"
                                disabled={liveGuestBusyId === guest.id}
                                onClick={() => void handleToggleGuestMuteSupabase(guest)}
                                aria-label={guest.isMuted ? `Unmute ${guest.name}` : `Mute ${guest.name}`}
                                className={`h-6 w-6 rounded-full flex items-center justify-center ${
                                  guest.isMuted
                                    ? 'bg-red-600 text-white'
                                    : 'bg-black/70 text-zinc-100 hover:bg-[#7C3AED]'
                                }`}
                              >
                                {guest.isMuted ? (
                                  <MicOff className="h-3 w-3" />
                                ) : (
                                  <Mic className="h-3 w-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={liveGuestBusyId === guest.id}
                                onClick={() => void handleRemoveOrLeaveGuestSupabase(guest)}
                                aria-label={`Remove ${guest.name}`}
                                className="h-6 w-6 rounded-full bg-black/75 hover:bg-red-600 text-white flex items-center justify-center"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </>
                          ) : (
                            <span
                              className={`h-5 px-1.5 rounded-full flex items-center justify-center ${
                                guest.isMuted
                                  ? 'bg-red-600 text-white'
                                  : speakingActive
                                  ? 'bg-[#7C3AED] text-white'
                                  : 'bg-black/65 text-zinc-200'
                              }`}
                            >
                              {guest.isMuted ? (
                                <MicOff className="h-2.5 w-2.5" />
                              ) : (
                                <Mic className="h-2.5 w-2.5" />
                              )}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Bottom Row: Guest Profile Photo + Name + Verified Badge */}
                      <div className="absolute bottom-2 left-2 right-2 flex items-center gap-1.5 min-w-0">
                        <UserAvatar
                          src={guest.avatar || guestUser?.avatar}
                          name={guest.name}
                          email={guestUser?.email}
                          className="h-6 w-6 rounded-full object-cover border border-white/40 shrink-0"
                        />
                        <span className="text-xs font-extrabold text-white truncate drop-shadow">
                          {isSelf ? `${guest.name} (You)` : guest.name}
                        </span>
                        <VerifiedBadge
                          followersCount={guestUser?.followersCount ?? 0}
                          isVerified={guestUser?.isVerified}
                          badgeColor={guestUser?.verificationBadgeColor}
                          size="sm"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1" />
        )}

        {/* Big Gift Celebration Animation Overlay */}
        {giftBurst && (
          <div className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center px-6">
            <div className="rounded-3xl bg-black/85 backdrop-blur-xl border-2 border-[#7C3AED] px-6 py-6 text-center shadow-2xl shadow-[#7C3AED]/50 animate-bounce max-w-xs w-full">
              <div className="text-7xl mb-2">{giftBurst.emoji}</div>
              <p className="font-display text-xl font-extrabold text-white">
                {giftBurst.senderName} sent a {giftBurst.name}!
              </p>
              <p className="font-mono text-sm font-bold text-amber-400 mt-1 tabular-nums">
                {giftBurst.totalCoins.toLocaleString()} {giftBurst.totalCoins === 1 ? 'Coin' : 'Coins'}
              </p>
            </div>
          </div>
        )}

        {/* Live Chat Messages & Floating Hearts */}
        <div className="relative z-20 px-3.5 flex items-end justify-between gap-2 pb-2 shrink-0">
          <div
            ref={liveChatListRef}
            className={`flex-1 overflow-y-auto no-scrollbar space-y-1.5 pr-1 ${
              guests.length > 0 ? 'max-h-32' : 'max-h-48'
            }`}
          >
            {mergedComments.length === 0 ? (
              <div className="inline-block rounded-2xl px-3 py-1.5 text-[11px] bg-black/45 text-zinc-300 backdrop-blur-md">
                Welcome to Live Chat! Anyone in or outside chat can send messages &amp; emojis.
              </div>
            ) : (
              mergedComments.slice(-30).map((c) => {
                const isPinned = stream.pinnedComment?.id === c.id;
                const matchedUser =
                  (c.userId ? users.find((u) => u.id === c.userId) : undefined) ||
                  users.find((u) => u.name === c.userName);
                const resolvedAvatar =
                  c.userAvatar ||
                  matchedUser?.avatar ||
                  (c.userId === creator.id || c.userName === creator.name ? creator.avatar : '');
                const resolvedRole: 'host' | 'guest' | 'viewer' =
                  c.role ||
                  (c.userId === stream.creatorId || c.userName === creator.name
                    ? 'host'
                    : guests.some((g) => g.userId === c.userId || g.name === c.userName)
                    ? 'guest'
                    : 'viewer');
                const emojiOnly = isEmojiOnlyText(c.text);
                return (
                  <div key={c.id} className="flex items-start gap-1.5 max-w-full">
                    <div
                      className={`inline-flex items-start gap-2 max-w-full rounded-2xl px-2.5 py-1.5 text-xs backdrop-blur-md ${
                        c.isGift
                          ? 'bg-[#7C3AED]/75 border border-[#A78BFA]/50 text-white font-semibold'
                          : isPinned
                          ? 'bg-[#7C3AED]/55 border border-amber-300/40 text-white'
                          : 'bg-black/55 text-zinc-100'
                      }`}
                    >
                      {!c.isSystem && (
                        <UserAvatar
                          src={resolvedAvatar}
                          name={c.userName}
                          hasActiveStatus={Boolean(c.userId && activeStatusUserIds?.has(c.userId))}
                          onStatusClick={
                            c.userId && activeStatusUserIds?.has(c.userId) && onOpenStatus
                              ? () => onOpenStatus(c.userId!)
                              : undefined
                          }
                          className="h-6 w-6 rounded-full shrink-0 mt-0.5 border border-white/15"
                          textClassName="text-[10px]"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-[#C4B5FD] leading-tight">
                            {c.userName}
                          </span>
                          <VerifiedBadge
                            followersCount={matchedUser?.followersCount ?? c.followersCount ?? 0}
                            isVerified={matchedUser?.isVerified ?? c.isVerified}
                            badgeColor={matchedUser?.verificationBadgeColor}
                            size="sm"
                          />
                          {resolvedRole === 'host' && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/25 border border-emerald-400/35 text-[9px] font-extrabold text-emerald-300 leading-none">
                              Host
                            </span>
                          )}
                          {resolvedRole === 'guest' && (
                            <span className="px-1.5 py-0.5 rounded bg-[#7C3AED]/35 border border-[#A78BFA]/35 text-[9px] font-bold text-[#C4B5FD] leading-none">
                              In Chat
                            </span>
                          )}
                        </div>
                        <p
                          className={`break-words leading-snug ${
                            emojiOnly ? 'text-xl leading-tight pt-0.5' : 'text-xs text-white'
                          }`}
                        >
                          {c.text}
                        </p>
                      </div>
                    </div>
                    {isHost && !c.isSystem && (
                      <button
                        type="button"
                        onClick={() =>
                          onPinComment(stream.id, isPinned ? null : c.id, isPinned ? undefined : c)
                        }
                        aria-label={isPinned ? 'Unpin message' : 'Pin message'}
                        className={`min-h-[26px] px-2 rounded-full text-[10px] font-bold flex items-center gap-1 shrink-0 mt-1 transition-colors ${
                          isPinned
                            ? 'bg-amber-400 text-black'
                            : 'bg-black/60 text-zinc-200 hover:bg-[#7C3AED] border border-white/15'
                        }`}
                      >
                        <Pin className="h-2.5 w-2.5" />
                        {isPinned ? 'Pinned' : 'Pin'}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Floating Hearts Anchor */}
          <div className="relative w-10 h-24 pointer-events-none shrink-0">
            {floatingHearts.map((heart) => (
              <div
                key={heart.id}
                style={{ left: `calc(50% + ${heart.offsetX}px)` }}
                className="absolute bottom-0 animate-float-heart"
              >
                <Heart
                  className="h-6 w-6"
                  style={{ color: heart.color, fill: heart.color }}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Not Enough Coins Alert Banner + Open Wallet Button */}
        {notEnoughCoinsInfo && (
          <div className="relative z-20 mx-3 mb-1.5 rounded-2xl bg-amber-500/20 border border-amber-400/50 backdrop-blur-md px-3 py-2 flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-amber-200">
                Not enough Coins. Buy Coins
              </p>
              <p className="text-[11px] text-zinc-200">
                {notEnoughCoinsInfo.giftName} needs {notEnoughCoinsInfo.needed.toLocaleString()} Coins (You have {currentUser.coins.toLocaleString()}).
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenWallet}
                className="min-h-[34px] px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-extrabold whitespace-nowrap"
              >
                Buy Coins
              </button>
              <button
                type="button"
                onClick={() => setNotEnoughCoinsInfo(null)}
                aria-label="Dismiss"
                className="h-7 w-7 rounded-lg bg-black/40 flex items-center justify-center text-zinc-300 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Bottom Live Gift Panel (opens when user taps the Gift button) */}
        {showGiftPanel && (
          <div className="relative z-30 mx-2.5 mb-2 rounded-3xl bg-zinc-950/95 backdrop-blur-xl border border-white/15 p-3.5 space-y-2.5 shadow-2xl shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Gift className="h-4 w-4 text-rose-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white truncate">
                    Spark Gifts · {GIFTS.length} Gifts
                  </p>
                  <p className="text-[10px] text-zinc-400 tabular-nums">
                    Goal: {liveRoseCount}/{roseGoalTarget} roses
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void onRefreshWallet?.()}
                  aria-label="Refresh coin balance"
                  title="Refresh coin balance"
                  className="h-7 w-7 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <RefreshCw className={`h-3 w-3 ${walletLoading ? 'animate-spin' : ''}`} />
                </button>
                {walletError && !walletLoading ? (
                  <div className="px-2 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 flex items-center gap-1.5">
                    <Coins className="h-3 w-3" />
                    <span className="text-white/80">Balance:</span>
                    <span className="font-mono tabular-nums">0 Coins</span>
                    {onRefreshWallet && (
                      <button
                        type="button"
                        onClick={() => void onRefreshWallet()}
                        className="px-2 py-0.5 rounded-full bg-amber-400 hover:bg-amber-300 text-black text-[9px] font-extrabold"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenWallet}
                    className="px-2.5 py-1 rounded-full bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-[10px] font-extrabold text-amber-300 flex items-center gap-1"
                  >
                    <Coins className="h-3 w-3" />
                    <span className="text-white/80">Balance:</span>
                    <span className="font-mono tabular-nums">
                      {walletLoading ? '...' : (currentUser.coins ?? 0).toLocaleString()}
                    </span>
                    <span className="text-white/90">Coins</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowGiftPanel(false)}
                  aria-label="Close gift panel"
                  className="h-7 w-7 rounded-full bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Gifter Level Progress */}
            <div className="rounded-xl bg-zinc-900/90 border border-zinc-800 px-3 py-2 flex items-center gap-2.5">
              <span
                className={`px-2 py-0.5 rounded-full bg-gradient-to-r ${gifterInfo.badgeColor} text-[10px] font-extrabold text-white shrink-0`}
              >
                Lv.{gifterInfo.level}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between text-[10px] text-zinc-300 font-semibold tabular-nums">
                  <span>Gifter Level</span>
                  <span>
                    {(currentUser.totalCoinsGifted || 0).toLocaleString()}
                    {gifterInfo.nextThreshold ? ` / ${gifterInfo.nextThreshold.toLocaleString()}` : ' MAX'}
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${gifterInfo.badgeColor} transition-all duration-300`}
                    style={{ width: `${gifterInfo.progressPct}%` }}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5" />
                {getCountryFlag(currentUser.country)} {getCountryConfig(currentUser.country).country} · Tap any gift to pay
              </span>
              <span className="text-[10px] text-zinc-400">Payment confirms first</span>
            </div>

            <div className="grid grid-cols-4 gap-2 max-h-48 overflow-y-auto pr-0.5 no-scrollbar">
              {GIFTS.map((gift) => {
                const isSelected = selectedGift.id === gift.id;
                const priceUgx = gift.coins * UGX_PER_COIN;
                return (
                  <button
                    key={gift.id}
                    type="button"
                    disabled={giftSendingId !== null}
                    onClick={() => openGiftPaymentSheet(gift)}
                    className={`py-2 px-1 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all active:scale-95 border disabled:opacity-60 ${
                      isSelected
                        ? 'bg-[#8000FF]/25 border-[#A78BFA] ring-2 ring-[#8000FF]/60'
                        : 'bg-zinc-900 border-white/10 hover:border-[#8000FF]'
                    }`}
                  >
                    <span className="text-2xl leading-none">{gift.emoji}</span>
                    <span className="text-[10px] font-bold text-white leading-tight text-center line-clamp-1 max-w-full">
                      {gift.name}
                    </span>
                    <span className="font-mono text-[9px] font-extrabold text-amber-400 tabular-nums leading-none">
                      {priceUgx.toLocaleString()} UGX
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Selected Gift Preview + Explicit Pay Button */}
            <div className="rounded-2xl bg-zinc-900/95 border border-white/10 p-2.5 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="text-2xl leading-none shrink-0">{selectedGift.emoji}</span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-white truncate">
                    {selectedGift.name}
                  </p>
                  <p className="font-mono text-[11px] font-bold text-amber-300 tabular-nums truncate">
                    {(selectedGift.coins * UGX_PER_COIN).toLocaleString()} UGX
                    {' · '}
                    <span className="font-sans font-normal text-zinc-400">
                      To {creator.name}
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={giftSendingId !== null}
                onClick={() => openGiftPaymentSheet(selectedGift)}
                className="min-h-[40px] px-4 rounded-xl text-xs font-extrabold text-white flex items-center gap-1.5 shrink-0 transition-all active:scale-95 disabled:opacity-60 bg-gradient-to-r from-[#7C3AED] to-rose-500 hover:brightness-110 shadow-lg shadow-[#7C3AED]/30"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Pay &amp; Send</span>
              </button>
            </div>
          </div>
        )}

        {/* Live Emoji Picker Drawer */}
        {showLiveEmojiPicker && (
          <div className="relative z-30 mx-3 mb-1.5 rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-white/15 p-3 shadow-2xl shrink-0">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-bold text-zinc-300">
                Tap an emoji to add to your message
              </span>
              <div className="flex items-center gap-1.5">
                {commentText.trim() && (
                  <button
                    type="button"
                    onClick={() => submitLiveChatMessage(commentText)}
                    className="px-2.5 py-1 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] text-[10px] font-extrabold text-white"
                  >
                    Send now
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowLiveEmojiPicker(false)}
                  aria-label="Close emoji picker"
                  className="h-6 w-6 rounded-full bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-10 gap-1">
              {LIVE_CHAT_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleAppendLiveEmoji(emoji)}
                  className="h-9 rounded-xl bg-zinc-900/90 hover:bg-[#7C3AED]/30 active:scale-90 flex items-center justify-center text-lg transition-transform"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Bottom Chat Input + Quick Rose + Gift Button + Heart Row */}
        <div className="relative z-20 px-2.5 sm:px-3 pb-3 pt-0.5 flex items-center gap-1 sm:gap-1.5 shrink-0 max-w-full overflow-hidden">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitLiveChatMessage(commentText);
            }}
            className="flex-1 flex items-center gap-1 sm:gap-1.5 min-w-0"
          >
            <div className="flex-1 min-h-[40px] rounded-full bg-black/65 backdrop-blur-md border border-white/15 focus-within:border-[#7C3AED] flex items-center pl-3 pr-1 gap-1 min-w-0">
              <input
                ref={commentInputRef}
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Add comment..."
                className="w-full bg-transparent text-xs text-white placeholder:text-zinc-400 focus:outline-none min-w-0"
              />
              <button
                type="button"
                onClick={() => setShowLiveEmojiPicker((prev) => !prev)}
                aria-label="Open emoji picker"
                className={`h-8 w-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                  showLiveEmojiPicker
                    ? 'bg-[#7C3AED] text-white'
                    : 'text-zinc-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <Smile className="h-4 w-4" />
              </button>
            </div>
            {commentText.trim() && (
              <button
                type="submit"
                aria-label="Send live comment"
                className="min-h-[40px] min-w-[38px] sm:min-w-[40px] rounded-full bg-[#7C3AED] text-white flex items-center justify-center shrink-0"
              >
                <Send className="h-4 w-4" />
              </button>
            )}
          </form>

          {/* Quick 1-Tap Rose Button (Opens Payment Sheet First) */}
          <button
            type="button"
            disabled={giftSendingId !== null}
            onClick={() => openGiftPaymentSheet('rose')}
            aria-label="Send Rose"
            title="Send Rose"
            className="min-h-[40px] px-2 sm:px-2.5 rounded-full bg-black/70 backdrop-blur-md border border-rose-400/35 hover:border-rose-400 flex items-center gap-1 text-xs font-bold text-white active:scale-95 transition-all shrink-0"
          >
            <span className="text-base leading-none">🌹</span>
            <span className="hidden sm:inline text-[11px]">Rose</span>
          </button>

          {/* Gift Panel Toggle Button */}
          <button
            type="button"
            onClick={() => {
              setShowGiftPanel((prev) => !prev);
            }}
            aria-label="Open gifts panel"
            className={`min-h-[40px] px-2.5 sm:px-3 rounded-full backdrop-blur-md border flex items-center gap-1 text-xs font-extrabold transition-all active:scale-95 shrink-0 ${
              showGiftPanel
                ? 'bg-gradient-to-r from-[#7C3AED] to-rose-500 border-white/30 text-white shadow-lg shadow-[#7C3AED]/40'
                : 'bg-black/70 border-rose-400/45 text-rose-300 hover:border-rose-400'
            }`}
          >
            <Gift className="h-4 w-4" />
            <span>Gift</span>
          </button>

          {/* FREE Floating Heart Button */}
          <button
            type="button"
            onClick={spawnFloatingHeart}
            aria-label="Send free heart"
            className="min-h-[40px] min-w-[38px] sm:min-w-[40px] rounded-full bg-black/65 backdrop-blur-md border border-white/15 flex items-center justify-center text-rose-500 active:scale-125 transition-transform shrink-0"
          >
            <Heart className="h-5 w-5 fill-rose-500" />
          </button>
        </div>

        {/* Host Post / Swap Video on Live Modal */}
        {showPostVideoModal && isHost && onUpdateLiveVideo && (
          <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm flex items-end">
            <div className="w-full max-h-[80dvh] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 flex flex-col gap-4 overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                    <Film className="h-4 w-4 text-[#A78BFA]" />
                    Post Video on Live
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Stream a video live so viewers can watch, comment &amp; send gifts
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPostVideoModal(false)}
                  aria-label="Close live video picker"
                  className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <input
                ref={liveVideoUploadRef}
                type="file"
                accept="video/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setLiveVideoModalError(null);
                  setLiveVideoUploading(true);
                  try {
                    const res = await saveVideoToSupabase(
                      {
                        id: `vid-live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        creatorId: currentUser.id,
                        title: stream.title || 'Live Video',
                        caption: stream.title || 'Live Video',
                        hashtags: ['#spark', '#live'],
                        category: 'Dance',
                        mediaUrl: URL.createObjectURL(file),
                        soundName: 'Original Sound',
                        isVideoFile: true,
                        likesCount: 0,
                        likedByMe: false,
                        sharesCount: 0,
                        comments: [],
                        createdAt: new Date().toISOString(),
                      },
                      file
                    );
                    if (res.savedRemote && res.videoUrl) {
                      setLiveVideoDraftUrl(res.videoUrl);
                      onUpdateLiveVideo(stream.id, res.videoUrl, res.coverUrl);
                      setShowPostVideoModal(false);
                    } else {
                      reportConnectionWeak('Live video upload', res.error);
                    }
                  } catch (err) {
                    reportConnectionWeak('Live video upload', err);
                  } finally {
                    setLiveVideoUploading(false);
                  }
                }}
              />

              <button
                type="button"
                disabled={liveVideoUploading}
                onClick={() => liveVideoUploadRef.current?.click()}
                className="w-full min-h-[44px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                {liveVideoUploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Uploading video...
                  </>
                ) : (
                  <>
                    <Upload className="h-4 w-4" />
                    Upload Video from Device
                  </>
                )}
              </button>

              <div className="space-y-2">
                <div className="relative">
                  <Link2 className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={liveVideoDraftUrl}
                    onChange={(e) => {
                      setLiveVideoModalError(null);
                      setLiveVideoDraftUrl(e.target.value);
                    }}
                    placeholder="Or paste video URL (https://...)"
                    className="w-full h-10 rounded-xl bg-zinc-900 border border-zinc-800 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = liveVideoDraftUrl.trim();
                      if (!trimmed || !isValidRemoteVideoUrl(trimmed)) {
                        setLiveVideoModalError('Enter a valid http(s) video URL.');
                        return;
                      }
                      onUpdateLiveVideo(stream.id, trimmed);
                      setShowPostVideoModal(false);
                    }}
                    className="flex-1 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                  >
                    Play Video on Live
                  </button>
                  {stream.videoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateLiveVideo(stream.id, '');
                        setLiveVideoDraftUrl('');
                        setShowPostVideoModal(false);
                      }}
                      className="px-3 min-h-[40px] rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-bold text-zinc-200 hover:text-white"
                    >
                      Switch to Camera
                    </button>
                  )}
                </div>
              </div>

              {userVideos.filter((v) => v.isVideoFile).length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-zinc-300">Pick from your videos</p>
                  <div className="grid grid-cols-4 gap-2">
                    {userVideos
                      .filter((v) => v.isVideoFile)
                      .slice(0, 8)
                      .map((v) => {
                        const selected = stream.videoUrl === v.mediaUrl;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => {
                              onUpdateLiveVideo(stream.id, v.mediaUrl, v.coverUrl);
                              setShowPostVideoModal(false);
                            }}
                            className={`relative aspect-[3/4] rounded-xl overflow-hidden border-2 ${
                              selected ? 'border-[#7C3AED]' : 'border-zinc-800'
                            }`}
                          >
                            <video
                              src={v.mediaUrl}
                              poster={v.coverUrl}
                              muted
                              playsInline
                              preload="metadata"
                              className="h-full w-full object-cover"
                            />
                            {selected && (
                              <span className="absolute top-1 right-1 h-4 w-4 rounded-full bg-[#7C3AED] text-white flex items-center justify-center">
                                <Check className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              {liveVideoModalError && (
                <p className="text-xs font-medium text-zinc-300">{liveVideoModalError}</p>
              )}
            </div>
          </div>
        )}

        {/* Co-Host Invite & Guest Management Modal (Max 15 Guests = 16 Total) */}
        {showInviteModal && isHost && (
          <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm flex items-end">
            <div className="w-full max-h-[85dvh] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 flex flex-col gap-4 overflow-hidden">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <div>
                  <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#A78BFA]" />
                    Co-Host Stage ({guests.length}/{MAX_COHOST_GUESTS})
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Host + up to 15 Guests = 16 people total on screen
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  aria-label="Close co-host manager"
                  className="min-h-[40px] min-w-[40px] rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {isRoomFull && (
                <div className="rounded-2xl bg-amber-500/15 border border-amber-400/50 px-4 py-3 flex items-center justify-between gap-2 shrink-0">
                  <div>
                    <p className="text-xs font-extrabold text-amber-200">
                      Room is Full - 15/15
                    </p>
                    <p className="text-[11px] text-zinc-300">
                      Remove a Guest below to free up a Co-Host slot.
                    </p>
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto space-y-4 pr-1">
                {liveRoomFullNotice && (
                  <div className="rounded-xl bg-zinc-900 border border-amber-400/40 px-3 py-2 text-xs font-semibold text-amber-200">
                    {liveRoomFullNotice}
                  </div>
                )}

                {/* Pending Requests from Viewers */}
                {pendingRequests.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-amber-300">
                      Requests to Join ({pendingRequests.length})
                    </p>
                    <div className="space-y-2">
                      {pendingRequests.map((req) => (
                        <div
                          key={req.id}
                          className="rounded-2xl bg-zinc-900 border border-[#7C3AED]/50 p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar
                              src={req.avatar}
                              name={req.name}
                              className="h-9 w-9 rounded-full object-cover shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{req.name}</p>
                              <p className="text-[11px] text-[#C4B5FD]">
                                Requested {req.mode === 'voice' ? 'Voice Chat Only' : 'Video Chat'}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={liveGuestBusyId === req.id}
                              onClick={() => void handleHostAcceptRequest(req)}
                              className="min-h-[34px] px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              disabled={liveGuestBusyId === req.id}
                              onClick={() => void handleRemoveOrLeaveGuestSupabase(req)}
                              className="min-h-[34px] px-2.5 rounded-xl bg-zinc-800 hover:bg-red-600 text-zinc-200 hover:text-white text-[11px] font-bold"
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Pending Invites Sent */}
                {pendingInvites.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-zinc-300">
                      Invited ({pendingInvites.length})
                    </p>
                    <div className="space-y-2">
                      {pendingInvites.map((inv) => (
                        <div
                          key={inv.id}
                          className="rounded-2xl bg-zinc-900/70 border border-zinc-800 p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar
                              src={inv.avatar}
                              name={inv.name}
                              className="h-9 w-9 rounded-full object-cover shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">{inv.name}</p>
                              <p className="text-[11px] text-zinc-400">Waiting for guest to choose Voice or Video</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={liveGuestBusyId === inv.id}
                            onClick={() => void handleRemoveOrLeaveGuestSupabase(inv)}
                            className="min-h-[34px] px-2.5 rounded-xl bg-zinc-800 hover:bg-red-600 text-zinc-200 hover:text-white text-[11px] font-bold shrink-0"
                          >
                            Cancel
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Active Guests on Stage (Host Mute & Remove controls) */}
                {guests.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-zinc-300">
                      On Stage ({guests.length}/{MAX_COHOST_GUESTS})
                    </p>
                    <div className="space-y-2">
                      {guests.map((guest) => (
                        <div
                          key={guest.id}
                          className="rounded-2xl bg-zinc-900/90 border border-zinc-800 p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar
                              src={guest.avatar}
                              name={guest.name}
                              className={`h-9 w-9 rounded-full object-cover shrink-0 ${
                                guest.isSpeaking && !guest.isMuted
                                  ? 'border-2 border-[#7C3AED]'
                                  : 'border border-zinc-700'
                              }`}
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-white truncate">
                                {guest.name}
                              </p>
                              <p className="text-[11px] text-zinc-400">
                                {guest.mode === 'voice' ? 'Voice Only' : 'Video Chat'} ·{' '}
                                {guest.isMuted ? 'Muted by Host' : 'Mic On'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={liveGuestBusyId === guest.id}
                              onClick={() => void handleToggleGuestMuteSupabase(guest)}
                              className={`min-h-[34px] px-2.5 rounded-xl text-[11px] font-bold flex items-center gap-1 ${
                                guest.isMuted
                                  ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                                  : 'bg-zinc-800 text-white hover:bg-zinc-700'
                              }`}
                            >
                              {guest.isMuted ? (
                                <>
                                  <MicOff className="h-3 w-3" />
                                  Unmute
                                </>
                              ) : (
                                <>
                                  <Mic className="h-3 w-3" />
                                  Mute
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={liveGuestBusyId === guest.id}
                              onClick={() => void handleRemoveOrLeaveGuestSupabase(guest)}
                              className="min-h-[34px] px-2.5 rounded-xl bg-red-600/20 hover:bg-red-600 text-red-200 hover:text-white border border-red-500/30 text-[11px] font-bold flex items-center gap-1 transition-colors"
                            >
                              <UserMinus className="h-3 w-3" />
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Invite Real Users from Supabase */}
                <div className="space-y-2">
                  <p className="text-xs font-bold text-zinc-300">
                    Invite Users to Join Live ({MAX_COHOST_GUESTS - guests.length} slots open)
                  </p>
                  <input
                    type="text"
                    value={inviteSearchQuery}
                    onChange={(e) => setInviteSearchQuery(e.target.value)}
                    placeholder="Search SPARK users by name..."
                    className="w-full h-9 px-3 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                  {invitableCandidates.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-4 text-center">
                      No other users available to invite right now.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {invitableCandidates.map((cand) => (
                        <div
                          key={cand.userId}
                          className="rounded-2xl bg-zinc-900/60 border border-zinc-800 p-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar
                              src={cand.avatar}
                              name={cand.name}
                              className="h-9 w-9 rounded-full object-cover shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1">
                                <p className="text-xs font-bold text-white truncate">
                                  {cand.name}
                                </p>
                                <VerifiedBadge
                                  followersCount={cand.followersCount}
                                  isVerified={cand.isVerified}
                                  badgeColor={cand.verificationBadgeColor}
                                  size="sm"
                                />
                              </div>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {cand.subtitle}
                              </p>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={isRoomFull || liveGuestBusyId === cand.userId}
                            onClick={() => void handleHostInviteViewer(cand)}
                            className={`min-h-[36px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                              isRoomFull
                                ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                                : 'bg-[#7C3AED] hover:bg-[#6D28D9] text-white'
                            }`}
                          >
                            <UserPlus className="h-3.5 w-3.5" />
                            Invite
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Viewer Modal: Choose Voice Chat Only or Video Chat before Sending Request */}
        {showRequestModeModal && !isHost && (
          <div className="absolute inset-0 z-40 bg-black/80 backdrop-blur-sm flex items-end">
            <div className="w-full bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-extrabold text-white">
                    Request to Join Live
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Choose how you want to join {creator.name}&apos;s live
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRequestModeModal(false)}
                  aria-label="Close join request modal"
                  className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {liveRoomFullNotice && (
                <div className="rounded-xl bg-zinc-900 border border-amber-400/40 px-3 py-2 text-xs font-semibold text-amber-200">
                  {liveRoomFullNotice}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5">
                <button
                  type="button"
                  disabled={liveGuestBusyId === currentUser.id}
                  onClick={() => void handleViewerRequestJoin('voice')}
                  className="min-h-[54px] px-4 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-left flex items-center gap-3"
                >
                  <div className="h-10 w-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
                    <Mic className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white">Voice Chat Only</p>
                    <p className="text-xs text-zinc-400">
                      Show your name and profile photo next to the host with mic audio
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={liveGuestBusyId === currentUser.id}
                  onClick={() => void handleViewerRequestJoin('video')}
                  className="min-h-[54px] px-4 rounded-2xl bg-[#7C3AED] hover:bg-[#6D28D9] text-left flex items-center gap-3"
                >
                  <div className="h-10 w-10 rounded-xl bg-white/15 flex items-center justify-center text-white shrink-0">
                    <Video className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white">Video Chat</p>
                    <p className="text-xs text-purple-100">
                      Join next to the host with your camera, profile photo, and name
                    </p>
                  </div>
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Host Accept / Decline Popup for Incoming Viewer Request */}
        {isHost && pendingRequests.length > 0 && (
          <div className="absolute inset-0 z-40 bg-black/65 backdrop-blur-sm flex items-center justify-center p-5">
            <div className="w-full max-w-xs rounded-3xl bg-zinc-950 border border-[#A78BFA]/60 p-5 shadow-2xl space-y-4">
              <div className="flex items-center gap-3">
                <UserAvatar
                  src={pendingRequests[0].avatar}
                  name={pendingRequests[0].name}
                  className="h-12 w-12 rounded-full object-cover border-2 border-[#7C3AED] shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#C4B5FD]">
                    Live Join Request
                  </p>
                  <p className="text-sm font-extrabold text-white truncate">
                    {pendingRequests[0].name}
                  </p>
                  <p className="text-xs text-zinc-300">
                    Wants to join with{' '}
                    {pendingRequests[0].mode === 'voice' ? 'Voice Only' : 'Video Chat'}
                  </p>
                </div>
              </div>

              {pendingRequests.length > 1 && (
                <p className="text-[11px] text-[#C4B5FD]">
                  +{pendingRequests.length - 1} more pending request waiting
                </p>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={liveGuestBusyId === pendingRequests[0].id}
                  onClick={() => void handleRemoveOrLeaveGuestSupabase(pendingRequests[0])}
                  className="min-h-[44px] rounded-xl bg-zinc-800 hover:bg-red-600 disabled:opacity-60 text-zinc-100 hover:text-white text-xs font-bold transition-colors"
                >
                  Decline
                </button>
                <button
                  type="button"
                  disabled={liveGuestBusyId === pendingRequests[0].id}
                  onClick={() => void handleHostAcceptRequest(pendingRequests[0])}
                  className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold transition-colors"
                >
                  Accept
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Gift Payment First Sheet (Country Payment Methods + Phone + 2s Simulated MoMo/Flutterwave Hook) */}
        {paymentGiftTarget && (() => {
          const countryCfg = getCountryConfig(currentUser.country);
          const methods = getGiftPaymentMethodsForCountry(currentUser.country);
          const priceUgx = paymentGiftTarget.coins * UGX_PER_COIN;
          const localAmount = convertUgxAmount(priceUgx, currentUser.country);
          const isProcessing = paymentStatus === 'processing';
          const isBank = isBankPaymentMethod(paymentMethod);
          const isCard = isCardPaymentMethod(paymentMethod);
          const isMoMo = !isBank && !isCard;
          return (
            <div className="absolute inset-0 z-40 bg-black/85 backdrop-blur-sm flex items-end">
              <div className="w-full max-h-[88dvh] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 overflow-y-auto space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-3xl shrink-0">{paymentGiftTarget.emoji}</span>
                    <div className="min-w-0">
                      <h3 className="font-display text-base font-extrabold text-white truncate">
                        {paymentGiftTarget.name}
                      </h3>
                      <p className="text-xs text-zinc-400 truncate">
                        Send to {creator.name} · {getCountryFlag(currentUser.country)} {countryCfg.country}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelGiftPayment}
                    aria-label="Close gift payment"
                    className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Price Banner */}
                <div className="rounded-2xl bg-zinc-900/90 border border-zinc-800 px-4 py-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-400">Gift Price</span>
                  <div className="text-right">
                    <p className="font-mono text-base font-extrabold text-amber-300 tabular-nums">
                      {priceUgx.toLocaleString()} UGX
                    </p>
                    {countryCfg.currency !== 'UGX' && (
                      <p className="font-mono text-[11px] text-zinc-400 tabular-nums">
                        ≈ {localAmount.toLocaleString()} {countryCfg.currency}
                      </p>
                    )}
                  </div>
                </div>

                <form onSubmit={handleSubmitGiftPayment} className="space-y-4">
                  {/* Payment Methods based on User's Profile Country */}
                  <div>
                    <p className="text-xs font-semibold text-zinc-300 mb-2">
                      Payment Method ({getCountryFlag(currentUser.country)} {countryCfg.country})
                    </p>
                    <div className={`grid gap-2 ${methods.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
                      {methods.map((m) => {
                        const active = paymentMethod === m;
                        const mCard = isCardPaymentMethod(m);
                        const mBank = isBankPaymentMethod(m);
                        return (
                          <button
                            key={m}
                            type="button"
                            disabled={isProcessing}
                            onClick={() => {
                              setPaymentMethod(m);
                              setMomoStep('phone');
                              setVerifiedPhoneForPin('');
                              setPaymentPin('');
                              setPaymentError(null);
                            }}
                            className={`min-h-[46px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-2 transition-colors disabled:opacity-60 ${
                              active
                                ? 'border-[#7C3AED] bg-[#7C3AED]/20 text-white'
                                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                            }`}
                          >
                            {mCard ? (
                              <CreditCard className="h-4 w-4 text-[#A78BFA] shrink-0" />
                            ) : mBank ? (
                              <Building2 className="h-4 w-4 text-[#A78BFA] shrink-0" />
                            ) : (
                              <Smartphone className="h-4 w-4 text-[#A78BFA] shrink-0" />
                            )}
                            <span className="truncate">{m}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step / Method Inputs */}
                  {isBank ? (
                    <div>
                      <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                        Bank Account Details (Bank · Account No. · Account Name)
                      </label>
                      <div className="grid grid-cols-[1fr_1.25fr_1.25fr] gap-1.5">
                        <input
                          type="text"
                          disabled={isProcessing}
                          value={bankName}
                          onChange={(e) => {
                            setBankName(e.target.value);
                            if (paymentError) setPaymentError(null);
                          }}
                          placeholder="Bank Name"
                          aria-label="Bank Name"
                          className="w-full min-h-[44px] bg-zinc-900 border border-zinc-800 rounded-xl px-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED] disabled:opacity-60"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          disabled={isProcessing}
                          value={bankAccountNumber}
                          onChange={(e) => {
                            setBankAccountNumber(e.target.value.replace(/[^\d\s-]/g, '').slice(0, 20));
                            if (paymentError) setPaymentError(null);
                          }}
                          placeholder="Account No."
                          aria-label="Account Number"
                          className="w-full min-h-[44px] bg-zinc-900 border border-zinc-800 rounded-xl px-2.5 text-xs font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED] disabled:opacity-60"
                        />
                        <input
                          type="text"
                          disabled={isProcessing}
                          value={bankAccountName}
                          onChange={(e) => {
                            setBankAccountName(e.target.value);
                            if (paymentError) setPaymentError(null);
                          }}
                          placeholder="Account Name"
                          aria-label="Account Name"
                          className="w-full min-h-[44px] bg-zinc-900 border border-zinc-800 rounded-xl px-2.5 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED] disabled:opacity-60"
                        />
                      </div>
                    </div>
                  ) : isCard ? (
                    <div>
                      <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                        Card Number
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        disabled={isProcessing}
                        value={paymentPhone}
                        onChange={(e) => {
                          setPaymentPhone(e.target.value);
                          if (paymentError) setPaymentError(null);
                        }}
                        placeholder="0000 0000 0000 0000"
                        className="w-full min-h-[46px] bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED] disabled:opacity-60"
                      />
                    </div>
                  ) : momoStep === 'phone' ? (
                    <div>
                      <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                        {paymentMethod} Mobile Number
                      </label>
                      <input
                        type="tel"
                        disabled={isProcessing}
                        value={paymentPhone}
                        onChange={(e) => {
                          setPaymentPhone(e.target.value);
                          setVerifiedPhoneForPin('');
                          setPaymentPin('');
                          if (paymentError) setPaymentError(null);
                        }}
                        placeholder={countryCfg.phonePlaceholder}
                        className="w-full min-h-[46px] bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED] disabled:opacity-60"
                      />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                          <div className="min-w-0">
                            <p className="text-[10px] text-zinc-400">Connected {paymentMethod} Number</p>
                            <p className="text-xs font-mono font-bold text-white truncate">
                              {verifiedPhoneForPin}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isProcessing}
                          onClick={() => {
                            setMomoStep('phone');
                            setVerifiedPhoneForPin('');
                            setPaymentPin('');
                            setPaymentError(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] font-semibold text-zinc-200 disabled:opacity-50 shrink-0"
                        >
                          Change
                        </button>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                          Enter {paymentMethod} PIN for {verifiedPhoneForPin}
                        </label>
                        <input
                          type="password"
                          inputMode="numeric"
                          maxLength={6}
                          autoComplete="off"
                          disabled={isProcessing}
                          value={paymentPin}
                          onChange={(e) => {
                            setPaymentPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                            if (paymentError) setPaymentError(null);
                          }}
                          placeholder="Enter 4–6 digit PIN"
                          className="w-full min-h-[46px] bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 text-sm font-mono tracking-widest text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED] disabled:opacity-60"
                        />
                        <p className="mt-1 text-[10px] text-zinc-500 flex items-center gap-1">
                          <Lock className="h-3 w-3 shrink-0" />
                          Verified against {verifiedPhoneForPin} · PIN is never saved
                        </p>
                      </div>
                    </div>
                  )}

                  {paymentError && (
                    <div className="rounded-xl bg-red-500/15 border border-red-500/40 px-3.5 py-2.5 text-xs font-medium text-red-200 flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
                      <span>{paymentError}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={handleCancelGiftPayment}
                      className="min-h-[48px] rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-zinc-200"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isProcessing}
                      className="min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-80 text-white text-sm font-extrabold flex items-center justify-center gap-2 transition-colors px-3"
                    >
                      {isProcessing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                          <span className="truncate text-xs">
                            {paymentProgressLabel || 'Processing...'}
                          </span>
                        </>
                      ) : isMoMo && momoStep === 'phone' ? (
                        <span>Continue</span>
                      ) : (
                        <span>Pay {priceUgx.toLocaleString()} UGX</span>
                      )}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          );
        })()}

        {/* Real-Money Flutterwave Live Gift Checkout Modal */}
        {flwGiftTarget && (
          <div className="absolute inset-0 z-40 bg-black/85 backdrop-blur-sm flex items-end">
            <div className="w-full max-h-[88dvh] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 overflow-y-auto space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="text-3xl">{flwGiftTarget.emoji}</span>
                  <div>
                    <h3 className="font-display text-base font-extrabold text-white">
                      Send {flwGiftTarget.name} to {creator.name}
                    </h3>
                    <p className="text-xs text-zinc-400">
                      Real-money Live Gift ({getCountryFlag(currentUser.country)}{' '}
                      {currentUser.country})
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setFlwGiftTarget(null)}
                  aria-label="Close gift payment"
                  className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <FlutterwavePaymentForm
                key={flwGiftTarget.id}
                purpose="gift"
                country={currentUser.country}
                amountUgx={flwGiftTarget.coins * UGX_PER_COIN}
                targetLabel={`${flwGiftTarget.emoji} ${flwGiftTarget.name} Live Gift`}
                targetId={stream.id}
                giftId={flwGiftTarget.id}
                accentColor="purple"
                onResult={(res) => {
                  onPaymentReceiptConfirmed?.(res);
                  if (res.ok && flwGiftTarget) {
                    setGiftBurst({
                      id: Date.now(),
                      emoji: flwGiftTarget.emoji,
                      name: flwGiftTarget.name,
                      totalCoins: flwGiftTarget.coins,
                      senderName: currentUser.name,
                    });
                    setTimeout(() => setGiftBurst(null), 3200);
                  }
                }}
                onCancel={() => setFlwGiftTarget(null)}
              />
            </div>
          </div>
        )}

        {/* Creator Real Balance & Live Gift Transactions Sheet */}
        {showLiveReceipts && (
          <div className="absolute inset-0 z-40 bg-black/85 backdrop-blur-sm flex items-end">
            <div className="w-full max-h-[82dvh] bg-zinc-950 border-t border-zinc-800 rounded-t-3xl p-5 flex flex-col gap-3 overflow-hidden">
              <div className="flex items-center justify-between shrink-0">
                <div>
                  <h3 className="font-display text-base font-extrabold text-white">
                    {creator.name}&apos;s Real Gift Earnings
                  </h3>
                  <p className="text-xs text-emerald-400 font-mono font-bold">
                    Real Balance: {formatMoneyFromUgx(creator.realEarningsUgx || 0, currentUser.country)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLiveReceipts(false)}
                  aria-label="Close receipts"
                  className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto space-y-2">
                {paymentReceipts.filter((r) => r.targetId === stream.id && r.purpose === 'gift').length === 0 ? (
                  <p className="text-xs text-zinc-400 text-center py-6">
                    No real-money gifts recorded in this live yet.
                  </p>
                ) : (
                  paymentReceipts
                    .filter((r) => r.targetId === stream.id && r.purpose === 'gift')
                    .map((rcpt) => (
                      <div
                        key={rcpt.id}
                        className="rounded-xl bg-zinc-900 border border-zinc-800 p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">
                            {rcpt.payerName} · {rcpt.targetLabel}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {rcpt.method} · {rcpt.status} · {rcpt.txRef}
                          </p>
                        </div>
                        <span className="font-mono font-bold text-emerald-400 shrink-0">
                          {rcpt.amountLocal.toLocaleString()} {rcpt.currency}
                        </span>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
