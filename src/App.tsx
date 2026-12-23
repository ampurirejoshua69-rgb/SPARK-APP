import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  Coins,
  Compass,
  Download,
  Film,
  Home,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageCircle,
  Plus,
  Radio,
  ShieldCheck,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  ADMIN_ALLOWED_EMAILS,
  GIFTS,
  getGifterLevel,
  MAX_COHOST_GUESTS,
  SPARK_LOGO,
} from './data/seedData';
import { downloadBrandedSparkVideo, DownloadProgressInfo } from './lib/videoDownloader';
import { extractDeepLinkedVideoId } from './lib/shareUtils';
import { compressVideoTo480p } from './lib/mediaCompression';
import {
  ResumableUploadError,
  uploadImageToServer,
  uploadVideoChunkedResumable,
} from './lib/chunkedUploader';
import {
  clearPendingUpload,
  getPendingUpload,
  PendingUploadDraft,
  savePendingUpload,
} from './lib/uploadResilience';
import {
  api,
  fireBrowserNotification,
  getAdminToken,
  getAuthToken,
  setAdminToken,
  setAuthToken,
  sparkRealtime,
} from './lib/realtime';
import {
  blockUserInSupabase,
  broadcastLiveRoomEvent,
  decryptBusinessMessageEnvelope,
  decryptInboxNotificationPreview,
  deleteBusinessMessageForEveryoneInSupabase,
  editEncryptedBusinessMessageInSupabase,
  encryptBusinessMessagePayload,
  ensureDeviceE2EKeys,
  fetchBlockedUserIdsFromSupabase,
  fetchNotificationPreferencesFromSupabase,
  fetchUserVideosFromSupabase,
  fetchUserWalletFromSupabase,
  fetchVideosFromSupabaseWithStatus,
  formatChatClockTime,
  getSupabaseAuthSession,
  isSupabaseConfigured,
  isValidRemoteVideoUrl,
  loadAppState,
  loadEncryptedBusinessInboxFromSupabase,
  makeBusinessThreadId,
  mapSupabaseAuthUserToSparkUser,
  markSupabaseInboxNotificationRead,
  onSupabaseAuthChange,
  removeMessageReactionInSupabase,
  reportBusinessMessageInSupabase,
  saveAppState,
  saveNotificationPreferencesToSupabase,
  saveSupabaseUserProfile,
  saveVideoToSupabase,
  sendEncryptedBusinessMessageToSupabase,
  sendGiftInSupabase,
  signOutSupabaseAuth,
  subscribeToLiveRoomsRealtime,
  subscribeToSupabaseBusinessRealtime,
  unblockUserInSupabase,
  updateSupabaseBusinessMessageStatus,
  uploadSignupProfilePicture,
  upsertMessageReactionInSupabase,
} from './lib/supabase';
import {
  AppState,
  BackgroundUploadJob,
  BookingQuote,
  BookingQuoteStatus,
  BoostPackage,
  BusinessEnquiry,
  BusinessServiceItem,
  CashOutRecord,
  ChatAttachment,
  ChatMessage,
  ChatThread,
  CoinPackage,
  CountryCode,
  CreatorReview,
  CropAspect,
  EnquiryAttachment,
  GiftId,
  LiveCategory,
  LiveComment,
  LiveStream,
  MediaOverlayItem,
  MessageReaction,
  NavTab,
  NotificationItem,
  NotificationPreferences,
  PostVideoPayload,
  PrivacySetting,
  PrivacySettings,
  StickerOverlayItem,
  TextOverlayItem,
  User,
  UserRole,
  VideoCategory,
  VideoFilterId,
  VideoPost,
} from './types';
import { SplashScreen } from './components/SplashScreen';
import {
  AuthScreen,
  readAndClearPendingGoogleSignupDraft,
} from './components/AuthScreen';
import {
  resolveSupabaseAvatarUrl,
  resolveSupabaseDisplayName,
  UserAvatar,
} from './components/UserAvatar';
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
import { EnquiryModal } from './components/EnquiryModal';
import { FlutterwavePaymentResult } from './components/FlutterwavePaymentForm';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ShareFriendTarget } from './components/ShareSheetModal';
import { SharedVideoLanding } from './components/SharedVideoLanding';
import { VerifiedBadge } from './components/VerifiedBadge';

const MAX_INLINE_MEDIA_BYTES = 12 * 1024 * 1024;
const LAST_ACCOUNT_HINT_KEY = 'spark_last_real_account_v1';

interface SavedAccountHint {
  name: string;
  handle: string;
  phone: string;
}

function readSavedAccountHint(): SavedAccountHint | null {
  try {
    const raw = window.localStorage.getItem(LAST_ACCOUNT_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedAccountHint;
    if (!parsed?.phone || !parsed?.name) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSavedAccountHint(user: User | null): void {
  if (!user) return;
  try {
    const hint: SavedAccountHint = {
      name: user.name,
      handle: user.handle,
      phone: user.phone,
    };
    window.localStorage.setItem(LAST_ACCOUNT_HINT_KEY, JSON.stringify(hint));
  } catch {
    // Ignore storage errors
  }
}

const fileOrBlobUrlToDataUrl = async (
  mediaUrl: string,
  sourceFile?: File
): Promise<string> => {
  if (!mediaUrl.startsWith('blob:') && !sourceFile) return mediaUrl;
  try {
    const blob = sourceFile || (await (await fetch(mediaUrl)).blob());
    if (blob.size > MAX_INLINE_MEDIA_BYTES) return mediaUrl;
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === 'string' ? reader.result : mediaUrl);
      reader.onerror = () => resolve(mediaUrl);
      reader.readAsDataURL(blob);
    });
  } catch {
    return mediaUrl;
  }
};

export default function App() {
  const [deepLinkedVideoId, setDeepLinkedVideoId] = useState<string | null>(() =>
    extractDeepLinkedVideoId()
  );
  const [forceAuthForDeepLink, setForceAuthForDeepLink] = useState(false);
  const [showSplash, setShowSplash] = useState(() => !extractDeepLinkedVideoId());
  const [authHydrating, setAuthHydrating] = useState(true);
  const [state, setState] = useState<AppState>(() => {
    const local = loadAppState();
    return {
      ...local,
      currentUserId:
        getAuthToken() && local.currentUserId !== 'user-demo'
          ? local.currentUserId
          : null,
      adminEmail: getAdminToken() ? local.adminEmail : null,
    };
  });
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
  const [enquiryCreatorId, setEnquiryCreatorId] = useState<string | null>(null);
  const [pendingUploadDraft, setPendingUploadDraft] = useState<PendingUploadDraft | null>(() =>
    getPendingUpload()
  );
  const [discoverInitialQuery, setDiscoverInitialQuery] = useState('');
  const [createInitialMode, setCreateInitialMode] = useState<'video' | 'live'>('video');
  const [createInitialSoundId, setCreateInitialSoundId] = useState<string | undefined>(undefined);
  const [remixDraft, setRemixDraft] = useState<{ source: VideoPost; type: 'duet' | 'stitch' } | null>(null);
  const [studioOverlay, setStudioOverlay] = useState<'none' | 'camera' | 'edit'>('none');
  const [postInitialStep, setPostInitialStep] = useState<'edit' | 'post'>('edit');
  const [showPlusChooser, setShowPlusChooser] = useState(false);
  const [plusUploadError, setPlusUploadError] = useState<string | null>(null);
  const [showAddUrlForm, setShowAddUrlForm] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteVideoUrl, setPasteVideoUrl] = useState('');
  const [pasteThumbUrl, setPasteThumbUrl] = useState('');
  const [pasteSaving, setPasteSaving] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [videosLoading, setVideosLoading] = useState(false);
  const [videosError, setVideosError] = useState<string | null>(null);
  const [postBannerToast, setPostBannerToast] = useState<string | null>(null);
  const [backgroundUpload, setBackgroundUpload] = useState<BackgroundUploadJob | null>(null);
  const [pinnedPostedVideoSignal, setPinnedPostedVideoSignal] = useState<{
    videoId: string;
    nonce: number;
  } | null>(null);
  const [backgroundDownloads, setBackgroundDownloads] = useState<
    Array<{
      id: string;
      videoId: string;
      videoTitle: string;
      progress: number;
      stage: DownloadProgressInfo['stage'] | 'error';
      message: string;
      filename?: string;
      error?: string;
    }>
  >([]);
  const [capturedMedia, setCapturedMedia] = useState<CapturedMediaPayload | null>(null);
  const [duetTargetVideo, setDuetTargetVideo] = useState<{
    video: VideoPost;
    creatorHandle: string;
  } | null>(null);
  const galleryPickerRef = useRef<HTMLInputElement | null>(null);
  const galleryVideoPickerRef = useRef<HTMLInputElement | null>(null);
  const galleryPhotoPickerRef = useRef<HTMLInputElement | null>(null);
  const activeDownloadVideoIdsRef = useRef<Set<string>>(new Set());
  const uploadRunIdRef = useRef<string | null>(null);
  const uploadCompleteTimerRef = useRef<number | null>(null);
  const typingClearTimerRef = useRef<number | null>(null);
  const activeThreadIdRef = useRef<string | null>(null);
  const activeTabRef = useRef<NavTab>('home');
  const currentUserIdRef = useRef<string | null>(null);
  const usersRef = useRef<User[]>([]);
  const sessionLoggedRef = useRef(false);
  activeThreadIdRef.current = activeThreadId;
  activeTabRef.current = activeTab;
  currentUserIdRef.current = state.currentUserId;
  usersRef.current = state.users;

  useEffect(() => {
    return () => {
      if (uploadCompleteTimerRef.current !== null) {
        window.clearTimeout(uploadCompleteTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    saveAppState(state);
  }, [state]);

  useEffect(() => {
    const handlePop = () => {
      const id = extractDeepLinkedVideoId();
      setDeepLinkedVideoId(id);
      if (id) setActiveTab('home');
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, []);

  // Ensure any deep-linked shared video (/video/[id]) is hydrated if not yet in feed
  useEffect(() => {
    if (!deepLinkedVideoId) return;
    if (state.videos.some((v) => v.id === deepLinkedVideoId)) return;
    let cancelled = false;
    fetch(`/api/public/videos/${encodeURIComponent(deepLinkedVideoId)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { video?: VideoPost; creator?: User | null } | null) => {
        if (cancelled || !data?.video) return;
        const fetchedVideo = data.video;
        const fetchedCreator = data.creator || null;
        setState((prev) => ({
          ...prev,
          users:
            fetchedCreator && !prev.users.some((u) => u.id === fetchedCreator.id)
              ? [fetchedCreator, ...prev.users]
              : prev.users,
          videos: prev.videos.some((v) => v.id === fetchedVideo.id)
            ? prev.videos
            : [fetchedVideo, ...prev.videos],
        }));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [deepLinkedVideoId, state.videos]);

  const hydrateFromServer = async () => {
    try {
      const res = await api.bootstrap();
      const { state: serverState, userToken } = res;
      if (userToken && serverState.currentUserId && getAuthToken() !== userToken) {
        setAuthToken(userToken);
      } else if (!serverState.currentUserId && getAuthToken()) {
        // Token expired or invalid on server; clear stale client session
        setAuthToken(null);
      }
      const seenUserIds = new Set<string>();
      const uniqueUsers = (serverState.users || []).filter((u) => {
        if (!u?.id || seenUserIds.has(u.id)) return false;
        seenUserIds.add(u.id);
        return true;
      });
      const seenVideoIds = new Set<string>();
      const uniqueVideos = (serverState.videos || []).filter((v) => {
        if (!v?.id || seenVideoIds.has(v.id)) return false;
        seenVideoIds.add(v.id);
        return true;
      });
      setState((prev) => {
        const mergedById = new Map<string, VideoPost>();
        for (const v of prev.videos) {
          if (v?.id) mergedById.set(v.id, v);
        }
        for (const v of uniqueVideos) {
          if (!mergedById.has(v.id)) {
            mergedById.set(v.id, v);
          }
        }
        return {
          ...serverState,
          users: uniqueUsers,
          videos: Array.from(mergedById.values()),
          dataSaver: prev.dataSaver ?? serverState.dataSaver ?? false,
          tapToPlayVideos: prev.tapToPlayVideos ?? serverState.tapToPlayVideos ?? false,
        };
      });
    } catch {
      // Offline / sandbox fallback retains cached feed
    } finally {
      setAuthHydrating(false);
    }
  };

  const loadRemoteVideosFromSupabase = useCallback(async (userId?: string | null) => {
    if (!isSupabaseConfigured) return;
    setVideosLoading(true);
    setVideosError(null);
    try {
      const [feedRes, userRes] = await Promise.all([
        fetchVideosFromSupabaseWithStatus(60),
        userId ? fetchUserVideosFromSupabase(userId, 100) : Promise.resolve({ videos: [], error: null }),
      ]);
      const combinedError = userRes.error || feedRes.error || null;
      if (combinedError) {
        setVideosError(combinedError);
      }
      const mergedRemote: VideoPost[] = [];
      const seenRemoteIds = new Set<string>();
      for (const rv of [...userRes.videos, ...feedRes.videos]) {
        if (!rv?.id || seenRemoteIds.has(rv.id)) continue;
        seenRemoteIds.add(rv.id);
        mergedRemote.push(rv);
      }
      if (mergedRemote.length > 0) {
        setState((prev) => {
          const remoteById = new Map(mergedRemote.map((rv) => [rv.id, rv]));
          const updatedExisting = prev.videos.map((ev) => {
            const rv = remoteById.get(ev.id);
            if (!rv) return ev;
            remoteById.delete(ev.id);
            return {
              ...ev,
              title: rv.title || ev.title,
              mediaUrl: rv.mediaUrl || ev.mediaUrl,
              coverUrl: rv.coverUrl || ev.coverUrl,
              creatorId: rv.creatorId || ev.creatorId,
              createdAt: rv.createdAt || ev.createdAt,
              likesCount: Math.max(ev.likesCount || 0, rv.likesCount || 0),
              viewsCount: Math.max(ev.viewsCount || 0, rv.viewsCount || 0),
            };
          });
          const freshRemote = Array.from(remoteById.values());
          return {
            ...prev,
            videos: [...freshRemote, ...updatedExisting],
          };
        });
      }
    } catch (err) {
      setVideosError(err instanceof Error ? err.message : 'Failed to load videos from Supabase.');
    } finally {
      setVideosLoading(false);
    }
  }, []);

  // Re-fetch the signed-in user's videos and Supabase coin wallet after login / session restore
  useEffect(() => {
    if (!state.currentUserId || state.currentUserId === 'user-demo') return;
    const uid = state.currentUserId;
    void loadRemoteVideosFromSupabase(uid);
    void fetchUserWalletFromSupabase(uid).then(({ wallet }) => {
      if (!wallet) return;
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === uid
            ? {
                ...u,
                coins: wallet.coins,
                totalCoinsGifted: wallet.totalCoinsGifted,
              }
            : u
        ),
      }));
    });
  }, [state.currentUserId, loadRemoteVideosFromSupabase]);

  // Bootstrap multi-user server state, Supabase Auth session & Supabase `videos` on mount
  useEffect(() => {
    const existingToken = getAuthToken();
    if (existingToken) {
      setAuthToken(existingToken);
    }
    let cancelled = false;
    void hydrateFromServer().then(async () => {
      if (cancelled || !isSupabaseConfigured) return;
      const session = await getSupabaseAuthSession();
      if (cancelled) return;
      if (session) {
        await applySupabaseSession(session, undefined, false);
      } else {
        // Require a real Supabase Auth session to enter the app
        setAuthToken(null);
        setState((prev) => ({
          ...prev,
          currentUserId: null,
        }));
      }
    });
    const unsubscribeSupabaseAuth = onSupabaseAuthChange((event, session) => {
      if (cancelled) return;
      if (event === 'SIGNED_IN' && session) {
        void applySupabaseSession(session, undefined, true);
      } else if (event === 'TOKEN_REFRESHED' && session) {
        void applySupabaseSession(session, undefined, false);
      } else if (event === 'SIGNED_OUT') {
        setAuthToken(null);
        setState((prev) => ({
          ...prev,
          currentUserId: null,
        }));
      }
    });
    void loadRemoteVideosFromSupabase(null);
    return () => {
      cancelled = true;
      unsubscribeSupabaseAuth();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subscribe to real-time WebSocket updates
  useEffect(() => {
    const unsubscribe = sparkRealtime.subscribe((event, rawPayload) => {
      const payload = (rawPayload || {}) as Record<string, unknown>;

      if (event === 'ws:reconnected') {
        hydrateFromServer();
        return;
      }

      if (event === 'admin:sync') {
        hydrateFromServer();
        return;
      }

      if (event === 'user:created') {
        const usr = payload as unknown as User;
        if (!usr?.id) return;
        setState((prev) => {
          if (prev.users.some((u) => u.id === usr.id)) return prev;
          return { ...prev, users: [usr, ...prev.users] };
        });
        return;
      }

      if (event === 'user:updated') {
        const usr = payload as unknown as User;
        if (!usr?.id) return;
        setState((prev) => ({
          ...prev,
          users: prev.users.some((u) => u.id === usr.id)
            ? prev.users.map((u) => (u.id === usr.id ? { ...u, ...usr } : u))
            : [usr, ...prev.users],
        }));
        return;
      }

      if (event === 'user:presence') {
        const userId = String(payload.userId || '');
        const online = Boolean(payload.online);
        const lastSeen = String(payload.lastSeen || 'Online');
        if (!userId) return;
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === userId ? { ...u, online, lastSeen } : u
          ),
        }));
        return;
      }

      if (event === 'video:created') {
        const vid = payload as unknown as VideoPost;
        if (!vid?.id) return;
        setState((prev) => {
          const me = prev.users.find((u) => u.id === prev.currentUserId);
          if (me?.blockedUserIds?.includes(vid.creatorId)) return prev;
          if (prev.videos.some((v) => v.id === vid.id)) return prev;
          return { ...prev, videos: [vid, ...prev.videos] };
        });
        return;
      }

      if (event === 'video:updated') {
        const vid = payload as unknown as VideoPost;
        if (!vid?.id) return;
        setState((prev) => ({
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === vid.id
              ? {
                  ...vid,
                  likedByMe: prev.currentUserId
                    ? Boolean(vid.likedByUserIds?.includes(prev.currentUserId))
                    : false,
                }
              : v
          ),
        }));
        return;
      }

      if (event === 'video:deleted') {
        const videoId = String(payload.videoId || '');
        if (!videoId) return;
        setState((prev) => ({
          ...prev,
          videos: prev.videos.filter((v) => v.id !== videoId),
          users: prev.users.map((u) => ({
            ...u,
            savedVideoIds: u.savedVideoIds.filter((id) => id !== videoId),
          })),
          reports: prev.reports.filter((r) => r.targetId !== videoId),
        }));
        return;
      }

      if (event === 'video:liked') {
        const videoId = String(payload.videoId || '');
        const likesCount = Number(payload.likesCount || 0);
        const likedByUserIds = Array.isArray(payload.likedByUserIds)
          ? (payload.likedByUserIds as string[])
          : [];
        setState((prev) => ({
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === videoId
              ? {
                  ...v,
                  likesCount,
                  likedByUserIds,
                  likedByMe: prev.currentUserId
                    ? likedByUserIds.includes(prev.currentUserId)
                    : false,
                }
              : v
          ),
        }));
        return;
      }

      if (event === 'video:metrics') {
        const videoId = String(payload.videoId || '');
        setState((prev) => ({
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === videoId
              ? {
                  ...v,
                  viewsCount: Number(payload.viewsCount ?? v.viewsCount),
                  watchTimeSec: Number(payload.watchTimeSec ?? v.watchTimeSec ?? 0),
                  completionsCount: Number(
                    payload.completionsCount ?? v.completionsCount ?? 0
                  ),
                }
              : v
          ),
        }));
        return;
      }

      if (event === 'comment:added') {
        const videoId = String(payload.videoId || '');
        const comment = payload.comment as VideoPost['comments'][number] | undefined;
        if (!videoId || !comment?.id) return;
        setState((prev) => ({
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === videoId && !v.comments.some((c) => c.id === comment.id)
              ? { ...v, comments: [...v.comments, comment] }
              : v
          ),
        }));
        return;
      }

      if (event === 'comment:deleted') {
        const videoId = String(payload.videoId || '');
        const commentId = String(payload.commentId || '');
        setState((prev) => ({
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === videoId
              ? { ...v, comments: v.comments.filter((c) => c.id !== commentId) }
              : v
          ),
        }));
        return;
      }

      if (event === 'story:created') {
        const story = payload as unknown as AppState['stories'][number];
        if (!story?.id) return;
        setState((prev) =>
          prev.stories.some((s) => s.id === story.id)
            ? prev
            : { ...prev, stories: [story, ...prev.stories] }
        );
        return;
      }

      if (event === 'story:deleted') {
        const storyId = String(payload.storyId || '');
        setState((prev) => ({
          ...prev,
          stories: prev.stories.filter((s) => s.id !== storyId),
        }));
        return;
      }

      if (event === 'chat:thread') {
        const thread = payload as unknown as ChatThread;
        if (!thread?.id) return;
        setState((prev) => {
          const exists = prev.chats.some((c) => c.id === thread.id);
          return {
            ...prev,
            chats: exists
              ? prev.chats.map((c) => (c.id === thread.id ? thread : c))
              : [thread, ...prev.chats],
          };
        });
        return;
      }

      if (event === 'chat:message') {
        const threadId = String(payload.threadId || '');
        const rawMessage = payload.message as ChatMessage | undefined;
        if (!threadId || !rawMessage?.id) return;
        const lastMessageTime = String(payload.lastMessageTime || rawMessage.timestamp || '');
        const unreadIncrement = Number(payload.unreadIncrement || 0);
        const participantId = String(payload.participantId || '');

        void (async () => {
          let resolvedMsg = rawMessage;
          const uid = currentUserIdRef.current;
          if (rawMessage.isEncrypted && rawMessage.encryptedEnvelope && uid) {
            const dec = await decryptBusinessMessageEnvelope({
              myUserId: uid,
              senderId: rawMessage.senderId,
              recipientId: rawMessage.recipientId || (rawMessage.senderId === uid ? participantId : uid),
              envelope: rawMessage.encryptedEnvelope,
              usersHint: usersRef.current,
            });
            resolvedMsg = {
              ...rawMessage,
              text: dec.text,
              attachments: dec.attachments,
              bookingQuote: dec.bookingQuote || rawMessage.bookingQuote,
              isHireStarter: dec.isHireStarter ?? rawMessage.isHireStarter,
            };
          }
          const isOpenThread =
            activeTabRef.current === 'chat' && activeThreadIdRef.current === threadId;
          const finalMsg: ChatMessage =
            isOpenThread && uid && resolvedMsg.senderId !== uid
              ? { ...resolvedMsg, status: 'read' }
              : resolvedMsg;

          if (isOpenThread && uid && resolvedMsg.senderId !== uid) {
            void api.post(`/api/chats/${threadId}/read`).catch(() => {});
          }

          const previewLabel =
            finalMsg.text ||
            (finalMsg.attachments?.length ? 'Photo attachment' : String(payload.lastMessage || ''));

          setState((prev) => {
            const exists = prev.chats.some((c) => c.id === threadId);
            if (!exists && participantId) {
              const created: ChatThread = {
                id: threadId,
                participantId,
                lastMessage: previewLabel,
                lastMessageTime,
                unreadCount: isOpenThread ? 0 : unreadIncrement,
                isBusinessChat: true,
                messages: [finalMsg],
              };
              return { ...prev, chats: [created, ...prev.chats] };
            }
            return {
              ...prev,
              chats: prev.chats.map((c) => {
                if (c.id !== threadId) return c;
                const existingIdx = c.messages.findIndex((m) => m.id === finalMsg.id);
                const nextMessages =
                  existingIdx >= 0
                    ? c.messages.map((m) => (m.id === finalMsg.id ? { ...m, ...finalMsg } : m))
                    : [...c.messages, finalMsg];
                return {
                  ...c,
                  lastMessage: previewLabel || c.lastMessage,
                  lastMessageTime,
                  unreadCount: isOpenThread
                    ? 0
                    : c.unreadCount + (existingIdx >= 0 ? 0 : unreadIncrement),
                  messages: nextMessages,
                };
              }),
            };
          });
        })();
        return;
      }

      if (event === 'chat:status') {
        const threadId = String(payload.threadId || '');
        const messageIds = Array.isArray(payload.messageIds)
          ? (payload.messageIds as string[])
          : [];
        const status = payload.status === 'read' ? 'read' : 'delivered';
        if (!threadId || messageIds.length === 0) return;
        setState((prev) => ({
          ...prev,
          chats: prev.chats.map((c) =>
            c.id === threadId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    messageIds.includes(m.id) ? { ...m, status } : m
                  ),
                }
              : c
          ),
        }));
        return;
      }

      if (event === 'chat:typing') {
        const threadId = String(payload.threadId || '');
        const isTyping = Boolean(payload.isTyping);
        if (typingClearTimerRef.current !== null) {
          window.clearTimeout(typingClearTimerRef.current);
          typingClearTimerRef.current = null;
        }
        if (isTyping && threadId) {
          setTypingThreadId(threadId);
          typingClearTimerRef.current = window.setTimeout(() => {
            setTypingThreadId((curr) => (curr === threadId ? null : curr));
          }, 2600);
        } else {
          setTypingThreadId((curr) => (curr === threadId ? null : curr));
        }
        return;
      }

      if (event === 'chat:quote-updated') {
        const threadId = String(payload.threadId || '');
        const quoteId = String(payload.quoteId || '');
        const status = payload.status as BookingQuoteStatus;
        setState((prev) => ({
          ...prev,
          chats: prev.chats.map((c) =>
            c.id === threadId
              ? {
                  ...c,
                  messages: c.messages.map((m) =>
                    m.bookingQuote?.id === quoteId
                      ? { ...m, bookingQuote: { ...m.bookingQuote, status } }
                      : m
                  ),
                }
              : c
          ),
        }));
        return;
      }

      if (event === 'live:started') {
        const live = payload as unknown as LiveStream;
        if (!live?.id) return;
        setState((prev) =>
          prev.liveStreams.some((l) => l.id === live.id)
            ? prev
            : { ...prev, liveStreams: [live, ...prev.liveStreams] }
        );
        return;
      }

      if (event === 'live:update') {
        const live = payload as unknown as LiveStream;
        if (!live?.id) return;
        setState((prev) => ({
          ...prev,
          liveStreams: prev.liveStreams.some((l) => l.id === live.id)
            ? prev.liveStreams.map((l) => (l.id === live.id ? live : l))
            : [live, ...prev.liveStreams],
        }));
        return;
      }

      if (event === 'cashout:updated') {
        const record = payload as unknown as CashOutRecord;
        if (!record?.id) return;
        setState((prev) => ({
          ...prev,
          cashOuts: prev.cashOuts.some((c) => c.id === record.id)
            ? prev.cashOuts.map((c) => (c.id === record.id ? record : c))
            : [record, ...prev.cashOuts],
        }));
        return;
      }

      if (event === 'notification:new') {
        const notif = payload as unknown as NotificationItem;
        if (!notif?.id) return;
        fireBrowserNotification(notif.title, notif.body);
        setState((prev) =>
          prev.notifications.some((n) => n.id === notif.id)
            ? prev
            : { ...prev, notifications: [notif, ...prev.notifications] }
        );
        return;
      }

      if (event === 'review:added') {
        const review = payload.review as CreatorReview | undefined;
        const creator = payload.creator as User | undefined;
        if (!review?.id) return;
        setState((prev) => ({
          ...prev,
          reviews: prev.reviews.some((r) => r.id === review.id)
            ? prev.reviews
            : [review, ...prev.reviews],
          users: creator
            ? prev.users.map((u) => (u.id === creator.id ? { ...u, ...creator } : u))
            : prev.users,
        }));
        return;
      }

      if (event === 'enquiry:updated') {
        const enquiry = payload as unknown as BusinessEnquiry;
        if (!enquiry?.id) return;
        setState((prev) => {
          const list = prev.enquiries || [];
          const exists = list.some((eq) => eq.id === enquiry.id);
          return {
            ...prev,
            enquiries: exists
              ? list.map((eq) => (eq.id === enquiry.id ? enquiry : eq))
              : [enquiry, ...list],
          };
        });
      }
    });

    const unsubLiveRooms = subscribeToLiveRoomsRealtime((evt) => {
      if ((evt.action === 'start' || evt.action === 'update') && evt.stream?.id) {
        const incoming = evt.stream;
        setState((prev) => ({
          ...prev,
          liveStreams: prev.liveStreams.some((l) => l.id === incoming.id)
            ? prev.liveStreams.map((l) => (l.id === incoming.id ? { ...l, ...incoming } : l))
            : [incoming, ...prev.liveStreams],
        }));
      } else if (evt.action === 'end' && evt.liveId) {
        const endedId = evt.liveId;
        setState((prev) => ({
          ...prev,
          liveStreams: prev.liveStreams.map((l) =>
            l.id === endedId ? { ...l, isLive: false, guests: [] } : l
          ),
        }));
      }
    });

    return () => {
      unsubscribe();
      unsubLiveRooms();
      sparkRealtime.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Device E2E keys + Supabase Business Chat & Real-Time Inbox Notifications
  useEffect(() => {
    const uid = state.currentUserId;
    if (!uid) return;
    let active = true;

    void ensureDeviceE2EKeys(uid, getAuthToken());

    void Promise.all([
      fetchBlockedUserIdsFromSupabase(uid),
      fetchNotificationPreferencesFromSupabase(uid),
    ]).then(([remoteBlockedIds, remotePrefs]) => {
      if (!active) return;
      if (remoteBlockedIds.length === 0 && !remotePrefs) return;
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => {
          if (u.id !== uid) return u;
          const mergedBlocked = Array.from(
            new Set([...(u.blockedUserIds || []), ...remoteBlockedIds])
          );
          return {
            ...u,
            blockedUserIds: mergedBlocked,
            notificationPrefs: remotePrefs || u.notificationPrefs,
          };
        }),
      }));
    });

    void loadEncryptedBusinessInboxFromSupabase(uid, usersRef.current).then(
      ({ threads, notifications }) => {
        if (!active || (threads.length === 0 && notifications.length === 0)) return;
        setState((prev) => {
          const mergedChats = [...prev.chats];
          for (const remoteThread of threads) {
            const idx = mergedChats.findIndex(
              (c) =>
                c.id === remoteThread.id ||
                c.participantId === remoteThread.participantId
            );
            if (idx < 0) {
              mergedChats.unshift(remoteThread);
            } else {
              const localThread = mergedChats[idx];
              const existingIds = new Set(localThread.messages.map((m) => m.id));
              const combinedMsgs = [...localThread.messages];
              for (const rm of remoteThread.messages) {
                if (!existingIds.has(rm.id)) {
                  combinedMsgs.push(rm);
                } else {
                  const pos = combinedMsgs.findIndex((m) => m.id === rm.id);
                  if (pos >= 0) combinedMsgs[pos] = { ...combinedMsgs[pos], ...rm };
                }
              }
              mergedChats[idx] = {
                ...localThread,
                isBusinessChat: localThread.isBusinessChat ?? remoteThread.isBusinessChat,
                lastMessage: remoteThread.lastMessage || localThread.lastMessage,
                lastMessageTime: remoteThread.lastMessageTime || localThread.lastMessageTime,
                unreadCount: Math.max(localThread.unreadCount, remoteThread.unreadCount),
                messages: combinedMsgs,
              };
            }
          }

          const existingNotifIds = new Set(prev.notifications.map((n) => n.id));
          const newNotifs = notifications.filter((n) => !existingNotifIds.has(n.id));
          return {
            ...prev,
            chats: mergedChats,
            notifications:
              newNotifs.length > 0 ? [...newNotifs, ...prev.notifications] : prev.notifications,
          };
        });
      }
    );

    const unsubscribeSupa = subscribeToSupabaseBusinessRealtime(uid, {
      onEncryptedMessage: (row) => {
        if (!active) return;
        const me = usersRef.current.find((u) => u.id === uid);
        if (row.sender_id !== uid && me?.blockedUserIds?.includes(row.sender_id)) {
          return;
        }
        void (async () => {
          const isDeleted = Boolean(row.deleted_for_everyone);
          const envelope = {
            ciphertext: row.ciphertext || '',
            iv: row.iv || '',
            senderPublicKey: row.sender_public_key || ({} as JsonWebKey),
            recipientPublicKey: row.recipient_public_key || null,
            keyMode: row.key_mode || ('ecdh' as const),
            encryptedAttachments: isDeleted
              ? []
              : Array.isArray(row.encrypted_attachments)
              ? row.encrypted_attachments
              : [],
          };
          const dec = isDeleted
            ? {
                text: 'This message was deleted',
                isHireStarter: false,
                bookingQuote: undefined,
                attachments: undefined,
                decrypted: true,
              }
            : await decryptBusinessMessageEnvelope({
                myUserId: uid,
                senderId: row.sender_id,
                recipientId: row.recipient_id,
                envelope,
                usersHint: usersRef.current,
              });
          if (!active) return;

          const peerId = row.sender_id === uid ? row.recipient_id : row.sender_id;
          const canonicalThreadId =
            row.thread_id || makeBusinessThreadId(row.sender_id, row.recipient_id);
          const timeStr = formatChatClockTime(row.created_at);
          const preview = isDeleted
            ? 'This message was deleted'
            : dec.text || (dec.attachments?.length ? 'Photo attachment' : 'Encrypted message');

          const isViewingThread =
            activeTabRef.current === 'chat' &&
            (activeThreadIdRef.current === canonicalThreadId ||
              activeThreadIdRef.current === makeBusinessThreadId(uid, peerId));

          const nextStatus: 'sent' | 'delivered' | 'read' =
            row.recipient_id === uid
              ? isViewingThread
                ? 'read'
                : 'delivered'
              : row.status;

          if (row.recipient_id === uid) {
            void updateSupabaseBusinessMessageStatus({
              messageIds: [row.id],
              threadId: canonicalThreadId,
              senderId: row.sender_id,
              recipientId: uid,
              status: isViewingThread ? 'read' : 'delivered',
            });
          }

          const newMsg: ChatMessage = {
            id: row.id,
            senderId: row.sender_id,
            recipientId: row.recipient_id,
            text: dec.text,
            attachments: dec.attachments,
            bookingQuote: dec.bookingQuote,
            timestamp: timeStr,
            isHireStarter: dec.isHireStarter,
            isEncrypted: true,
            encryptedEnvelope: envelope,
            isEdited: Boolean(row.is_edited),
            editedAt: row.edited_at || undefined,
            deletedForEveryone: isDeleted,
            deletedAt: row.deleted_at || undefined,
            deletedBy: row.deleted_by || undefined,
            reactions: [],
            status: nextStatus,
          };

          setState((prev) => {
            const idx = prev.chats.findIndex(
              (c) => c.id === canonicalThreadId || c.participantId === peerId
            );
            if (idx < 0) {
              const created: ChatThread = {
                id: canonicalThreadId,
                participantId: peerId,
                participantIds: [uid, peerId],
                lastMessage: preview,
                lastMessageTime: timeStr,
                unreadCount: row.recipient_id === uid && !isViewingThread ? 1 : 0,
                isBusinessChat: true,
                messages: [newMsg],
              };
              return { ...prev, chats: [created, ...prev.chats] };
            }
            const existing = prev.chats[idx];
            const alreadyHas = existing.messages.some((m) => m.id === newMsg.id);
            const updatedThread: ChatThread = {
              ...existing,
              lastMessage: preview,
              lastMessageTime: timeStr,
              isBusinessChat: true,
              unreadCount:
                isViewingThread || row.sender_id === uid
                  ? existing.unreadCount
                  : existing.unreadCount + (alreadyHas ? 0 : 1),
              messages: alreadyHas
                ? existing.messages.map((m) => (m.id === newMsg.id ? { ...m, ...newMsg } : m))
                : [...existing.messages, newMsg],
            };
            const others = prev.chats.filter((_, i) => i !== idx);
            return { ...prev, chats: [updatedThread, ...others] };
          });
        })();
      },
      onMessageUpdated: (row) => {
        if (!active) return;
        void (async () => {
          const isDeleted = Boolean(row.deleted_for_everyone);
          if (isDeleted) {
            setState((prev) => ({
              ...prev,
              chats: prev.chats.map((c) => {
                if (c.id !== row.thread_id && !c.messages.some((m) => m.id === row.id)) {
                  return c;
                }
                const updatedMessages = c.messages.map((m) =>
                  m.id === row.id
                    ? {
                        ...m,
                        text: 'This message was deleted',
                        attachments: undefined,
                        bookingQuote: undefined,
                        deletedForEveryone: true,
                        deletedAt: row.deleted_at || new Date().toISOString(),
                        deletedBy: row.deleted_by || row.sender_id,
                        encryptedEnvelope: m.encryptedEnvelope
                          ? { ...m.encryptedEnvelope, ciphertext: '', iv: '' }
                          : undefined,
                      }
                    : m
                );
                const lastMsg = updatedMessages[updatedMessages.length - 1];
                return {
                  ...c,
                  lastMessage:
                    lastMsg?.id === row.id ? 'This message was deleted' : c.lastMessage,
                  messages: updatedMessages,
                };
              }),
            }));
            return;
          }

          if (row.is_edited && row.ciphertext && row.iv) {
            const envelope = {
              ciphertext: row.ciphertext,
              iv: row.iv,
              senderPublicKey: row.sender_public_key || ({} as JsonWebKey),
              recipientPublicKey: row.recipient_public_key || null,
              keyMode: row.key_mode || ('ecdh' as const),
              encryptedAttachments: Array.isArray(row.encrypted_attachments)
                ? row.encrypted_attachments
                : [],
            };
            const dec = await decryptBusinessMessageEnvelope({
              myUserId: uid,
              senderId: row.sender_id,
              recipientId: row.recipient_id,
              envelope,
              usersHint: usersRef.current,
            });
            if (!active || !dec.decrypted) return;

            setState((prev) => ({
              ...prev,
              chats: prev.chats.map((c) => {
                if (c.id !== row.thread_id && !c.messages.some((m) => m.id === row.id)) {
                  return c;
                }
                const updatedMessages = c.messages.map((m) =>
                  m.id === row.id
                    ? {
                        ...m,
                        text: dec.text,
                        isEdited: true,
                        editedAt: row.edited_at || new Date().toISOString(),
                        encryptedEnvelope: m.encryptedEnvelope
                          ? { ...m.encryptedEnvelope, ciphertext: row.ciphertext, iv: row.iv }
                          : envelope,
                      }
                    : m
                );
                const lastMsg = updatedMessages[updatedMessages.length - 1];
                return {
                  ...c,
                  lastMessage: lastMsg?.id === row.id ? dec.text || c.lastMessage : c.lastMessage,
                  messages: updatedMessages,
                };
              }),
            }));
          }
        })();
      },
      onReactionUpsert: (row) => {
        if (!active) return;
        const incoming: MessageReaction = {
          id: row.id,
          messageId: row.message_id,
          threadId: row.thread_id,
          userId: row.user_id,
          emoji: row.emoji,
          createdAt: row.created_at,
        };
        setState((prev) => ({
          ...prev,
          chats: prev.chats.map((c) => {
            if (c.id !== row.thread_id && !c.messages.some((m) => m.id === row.message_id)) {
              return c;
            }
            return {
              ...c,
              messages: c.messages.map((m) => {
                if (m.id !== row.message_id) return m;
                const filtered = (m.reactions || []).filter(
                  (r) => r.userId !== incoming.userId
                );
                return { ...m, reactions: [...filtered, incoming] };
              }),
            };
          }),
        }));
      },
      onReactionDelete: (oldRow) => {
        if (!active) return;
        setState((prev) => ({
          ...prev,
          chats: prev.chats.map((c) => ({
            ...c,
            messages: c.messages.map((m) => {
              if (!m.reactions || m.reactions.length === 0) return m;
              const nextReactions = m.reactions.filter((r) => {
                if (oldRow.id && r.id === oldRow.id) return false;
                if (
                  oldRow.message_id &&
                  oldRow.user_id &&
                  r.messageId === oldRow.message_id &&
                  r.userId === oldRow.user_id
                ) {
                  return false;
                }
                return true;
              });
              return nextReactions.length === m.reactions.length
                ? m
                : { ...m, reactions: nextReactions };
            }),
          })),
        }));
      },
      onMessageStatus: ({ threadId, messageIds, status }) => {
        if (!active || messageIds.length === 0) return;
        setState((prev) => ({
          ...prev,
          chats: prev.chats.map((c) => {
            if (c.id !== threadId && !c.messages.some((m) => messageIds.includes(m.id))) {
              return c;
            }
            return {
              ...c,
              messages: c.messages.map((m) =>
                messageIds.includes(m.id) ? { ...m, status } : m
              ),
            };
          }),
        }));
      },
      onInboxNotification: (row) => {
        if (!active || row.recipient_id !== uid) return;
        const me = usersRef.current.find((u) => u.id === uid);
        if (me?.blockedUserIds?.includes(row.sender_id)) return;
        void (async () => {
          const body = await decryptInboxNotificationPreview({ myUserId: uid, row });
          if (!active) return;
          const notif: NotificationItem = {
            id: row.id,
            type: 'message',
            title: row.title || 'New Business Message',
            body,
            time: 'Just now',
            read: Boolean(row.read),
            recipientUserId: row.recipient_id,
            targetUserId: row.sender_id,
            targetThreadId: row.thread_id,
            senderName: row.sender_name,
            senderAvatar: row.sender_avatar || undefined,
          };
          fireBrowserNotification(notif.title, notif.body);
          setState((prev) =>
            prev.notifications.some((n) => n.id === notif.id)
              ? prev
              : { ...prev, notifications: [notif, ...prev.notifications] }
          );
        })();
      },
      onTyping: ({ threadId, isTyping }) => {
        if (!active) return;
        if (typingClearTimerRef.current !== null) {
          window.clearTimeout(typingClearTimerRef.current);
          typingClearTimerRef.current = null;
        }
        if (isTyping && threadId) {
          setTypingThreadId(threadId);
          typingClearTimerRef.current = window.setTimeout(() => {
            setTypingThreadId((curr) => (curr === threadId ? null : curr));
          }, 2600);
        } else {
          setTypingThreadId((curr) => (curr === threadId ? null : curr));
        }
      },
    });

    return () => {
      active = false;
      unsubscribeSupa();
    };
  }, [state.currentUserId]);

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

  const dataSaver = state.dataSaver ?? false;
  const tapToPlayVideos = false;

  const currentUser =
    state.currentUserId && state.currentUserId !== 'user-demo'
      ? state.users.find((u) => u.id === state.currentUserId) || null
      : null;

  const handleAnalyticsEvent = useCallback((
    eventType:
      | 'session'
      | 'watch'
      | 'completion'
      | 'upload_success'
      | 'upload_fail'
      | 'playback_success'
      | 'playback_fail'
      | 'business_visit'
      | 'crash',
    targetId?: string,
    durationSec?: number
  ) => {
    api
      .post('/api/analytics/event', { eventType, targetId, durationSec })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!currentUser || sessionLoggedRef.current) return;
    sessionLoggedRef.current = true;
    handleAnalyticsEvent('session', currentUser.id);
  }, [currentUser]);

  useEffect(() => {
    const onErr = () => {
      handleAnalyticsEvent('crash');
    };
    window.addEventListener('error', onErr);
    return () => window.removeEventListener('error', onErr);
  }, []);

  const unreadMessageNotifsCount = state.notifications.filter(
    (n) => !n.read && n.type === 'message'
  ).length;
  const unreadChatsCount = Math.max(
    state.chats.reduce((sum, c) => sum + c.unreadCount, 0),
    unreadMessageNotifsCount
  );
  const unreadNotificationsCount = state.notifications.filter((n) => !n.read).length;

  const applySupabaseSession = async (
    session: { access_token: string; user: Parameters<typeof mapSupabaseAuthUserToSparkUser>[0] },
    metadata?: {
      country?: CountryCode;
      role?: UserRole;
      name?: string;
      phone?: string;
      avatarUrl?: string;
    },
    redirectHome = false
  ): Promise<string | null> => {
    const supaName = resolveSupabaseDisplayName(session.user);
    const supaAvatar = resolveSupabaseAvatarUrl(session.user);
    let resolvedMeta = metadata;
    const pendingGoogleDraft = readAndClearPendingGoogleSignupDraft();
    if (pendingGoogleDraft && !resolvedMeta?.name) {
      let uploadedDraftAvatar: string | undefined;
      if (pendingGoogleDraft.avatarDataUrl) {
        const up = await uploadSignupProfilePicture(
          pendingGoogleDraft.avatarDataUrl,
          session.user.id
        );
        if (up) uploadedDraftAvatar = up;
      }
      await saveSupabaseUserProfile({
        name: pendingGoogleDraft.name || supaName,
        country: pendingGoogleDraft.country || 'Uganda',
        phone: pendingGoogleDraft.phone || '',
        role: pendingGoogleDraft.role,
        avatarUrl: uploadedDraftAvatar || supaAvatar || undefined,
      });
      resolvedMeta = {
        name: pendingGoogleDraft.name || undefined,
        country: pendingGoogleDraft.country,
        phone: pendingGoogleDraft.phone,
        role: pendingGoogleDraft.role,
        avatarUrl: uploadedDraftAvatar || supaAvatar || undefined,
      };
    }

    try {
      const res = await api.supabaseSession(session.access_token, resolvedMeta);
      setAuthToken(res.token);
      writeSavedAccountHint({
        ...res.user,
        phone: res.user.email || res.user.phone,
      });
      setState((prev) => {
        const mergedById = new Map<string, VideoPost>();
        for (const v of prev.videos) {
          if (v?.id) mergedById.set(v.id, v);
        }
        for (const v of res.state.videos || []) {
          if (v?.id && !mergedById.has(v.id)) {
            mergedById.set(v.id, v);
          }
        }
        return {
          ...res.state,
          videos: Array.from(mergedById.values()),
          dataSaver: prev.dataSaver ?? true,
          tapToPlayVideos: prev.tapToPlayVideos ?? false,
        };
      });
      if (redirectHome) {
        setActiveTab('home');
        setActiveThreadId(null);
        setForceAuthForDeepLink(false);
      }
      return null;
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403) {
        void signOutSupabaseAuth();
        return err instanceof Error ? err.message : 'Unable to verify Supabase session.';
      }
      // Static deployment fallback when Express /api/auth/supabase-session is absent
      const mapped = mapSupabaseAuthUserToSparkUser(session.user, resolvedMeta?.country);
      if (resolvedMeta?.name?.trim()) mapped.name = resolvedMeta.name.trim();
      if (resolvedMeta?.phone?.trim()) mapped.phone = resolvedMeta.phone.trim();
      if (resolvedMeta?.role) mapped.role = resolvedMeta.role;
      if (resolvedMeta?.avatarUrl) mapped.avatar = resolvedMeta.avatarUrl;
      writeSavedAccountHint({
        ...mapped,
        phone: mapped.email || mapped.phone,
      });
      setState((prev) => {
        const existing = prev.users.find(
          (u) =>
            u.id === mapped.id ||
            (mapped.email && u.email?.toLowerCase() === mapped.email.toLowerCase())
        );
        const resolvedUser = existing
          ? {
              ...existing,
              name: resolvedMeta?.name?.trim() || mapped.name || existing.name,
              phone: resolvedMeta?.phone?.trim() || existing.phone,
              email: mapped.email || existing.email,
              country: resolvedMeta?.country || existing.country,
              avatar: resolvedMeta?.avatarUrl || supaAvatar || existing.avatar || '',
              online: true,
              lastSeen: 'Online',
            }
          : mapped;
        return {
          ...prev,
          currentUserId: resolvedUser.id,
          users: existing
            ? prev.users.map((u) => (u.id === existing.id ? resolvedUser : u))
            : [resolvedUser, ...prev.users],
        };
      });
      if (redirectHome) {
        setActiveTab('home');
        setActiveThreadId(null);
        setForceAuthForDeepLink(false);
      }
      return null;
    }
  };

  const handleLogout = () => {
    void signOutSupabaseAuth();
    void api.logout().catch(() => {});
    setAuthToken(null);
    setAdminToken(null);
    setShowAdminDashboard(false);
    setState((prev) => ({
      ...prev,
      currentUserId: null,
      adminEmail: null,
    }));
    setActiveTab('home');
    setActiveThreadId(null);
  };

  // Hidden Admin Login (Server-Verified, First-Run Claim Flow)
  const isAdmin = Boolean(
    getAdminToken() &&
      state.adminEmail &&
      (ADMIN_ALLOWED_EMAILS as readonly string[]).includes(state.adminEmail.toLowerCase())
  );

  const handleAdminLogin = async (
    email: string,
    password: string
  ): Promise<{ error: string | null; canClaimFirstRun?: boolean }> => {
    try {
      const res = await api.adminLogin(email, password);
      setAdminToken(res.adminToken);
      const { state: serverState } = await api.bootstrap();
      setState((prev) => ({
        ...serverState,
        adminEmail: res.adminEmail,
        dataSaver: prev.dataSaver ?? true,
        tapToPlayVideos: prev.tapToPlayVideos ?? false,
      }));
      setShowAdminDashboard(true);
      return { error: null };
    } catch (err) {
      const e = err as Error & { canClaimFirstRun?: boolean };
      return {
        error: e.message || 'Incorrect Admin Password.',
        canClaimFirstRun: e.canClaimFirstRun,
      };
    }
  };

  const handleAdminClaim = async (
    email: string,
    password: string
  ): Promise<string | null> => {
    try {
      const res = await api.adminClaim(email, password);
      setAdminToken(res.adminToken);
      const { state: serverState } = await api.bootstrap();
      setState((prev) => ({
        ...serverState,
        adminEmail: res.adminEmail,
        dataSaver: prev.dataSaver ?? true,
        tapToPlayVideos: prev.tapToPlayVideos ?? false,
      }));
      setShowAdminDashboard(true);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Unable to claim Admin access.';
    }
  };

  const handleAdminLogout = () => {
    setAdminToken(null);
    setShowAdminDashboard(false);
    setState((prev) => ({
      ...prev,
      adminEmail: null,
    }));
  };

  // Admin Moderation Handlers (Server-Backed)
  const handleToggleBanUser = (userId: string) => {
    if (!isAdmin) return;
    api
      .post<{ user: User }>(`/api/admin/users/${userId}/ban`)
      .then((res) => {
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === userId ? { ...u, ...res.user } : u)),
        }));
      })
      .catch(() => {});
  };

  const handleToggleVerifyUser = (userId: string) => {
    if (!isAdmin) return;
    api
      .post<{ user: User }>(`/api/admin/users/${userId}/verify`)
      .then((res) => {
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) => (u.id === userId ? { ...u, ...res.user } : u)),
        }));
      })
      .catch(() => {});
  };

  const handleDeleteUser = (userId: string) => {
    if (!isAdmin) return;
    api
      .del(`/api/admin/users/${userId}`)
      .then(() => {
        setState((prev) => ({
          ...prev,
          users: prev.users.filter((u) => u.id !== userId),
          videos: prev.videos.filter((v) => v.creatorId !== userId),
          stories: prev.stories.filter((s) => s.creatorId !== userId),
          reports: prev.reports.filter(
            (r) => r.targetId !== userId && r.targetUserId !== userId
          ),
        }));
      })
      .catch(() => {});
  };

  const handleToggleHideVideo = (videoId: string) => {
    if (!isAdmin) return;
    api
      .post<{ video: VideoPost }>(`/api/admin/videos/${videoId}/hide`)
      .then((res) => {
        setState((prev) => ({
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === videoId ? { ...v, isHidden: res.video.isHidden } : v
          ),
        }));
      })
      .catch(() => {});
  };

  const handleDeleteVideo = (videoId: string) => {
    if (!isAdmin) return;
    api
      .del(`/api/admin/videos/${videoId}`)
      .then(() => {
        setState((prev) => ({
          ...prev,
          videos: prev.videos.filter((v) => v.id !== videoId),
          users: prev.users.map((u) => ({
            ...u,
            savedVideoIds: u.savedVideoIds.filter((id) => id !== videoId),
          })),
          reports: prev.reports.filter((r) => r.targetId !== videoId),
        }));
      })
      .catch(() => {});
  };

  const handleApproveCashOut = (cashOutId: string) => {
    if (!isAdmin) return;
    api
      .post<{ record: CashOutRecord }>(`/api/admin/cashouts/${cashOutId}/approve`)
      .then((res) => {
        setState((prev) => ({
          ...prev,
          cashOuts: prev.cashOuts.map((c) => (c.id === cashOutId ? res.record : c)),
        }));
      })
      .catch(() => {});
  };

  const handleRejectCashOut = (cashOutId: string) => {
    if (!isAdmin) return;
    api
      .post<{ record: CashOutRecord }>(`/api/admin/cashouts/${cashOutId}/reject`)
      .then((res) => {
        setState((prev) => ({
          ...prev,
          cashOuts: prev.cashOuts.map((c) => (c.id === cashOutId ? res.record : c)),
        }));
      })
      .catch(() => {});
  };

  const handleDeleteReportTarget = (reportId: string) => {
    if (!isAdmin) return;
    api
      .post(`/api/admin/reports/${reportId}/enforce`)
      .then(() => hydrateFromServer())
      .catch(() => {});
  };

  const handleIgnoreReport = (reportId: string) => {
    if (!isAdmin) return;
    api
      .del(`/api/admin/reports/${reportId}`)
      .then(() => {
        setState((prev) => ({
          ...prev,
          reports: prev.reports.filter((r) => r.id !== reportId),
        }));
      })
      .catch(() => {});
  };

  const handleSubmitReport = (payload: {
    targetType: 'video' | 'user';
    targetId: string;
    reason: string;
  }) => {
    if (!currentUser) return;
    api.post('/api/reports', payload).catch(() => {});
  };

  // Feed Actions & Creator Moderation
  const handleToggleLike = (videoId: string) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      videos: prev.videos.map((v) =>
        v.id === videoId
          ? {
              ...v,
              likedByMe: !v.likedByMe,
              likesCount: v.likedByMe ? Math.max(0, v.likesCount - 1) : v.likesCount + 1,
            }
          : v
      ),
    }));
    api.post(`/api/videos/${videoId}/like`).catch(() => {});
  };

  const handleAddComment = (videoId: string, text: string) => {
    if (!currentUser || !text.trim()) return;
    api
      .post<{ comment: VideoPost['comments'][number] }>(
        `/api/videos/${videoId}/comments`,
        { text }
      )
      .then((res) => {
        setState((prev) => ({
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === videoId && !v.comments.some((c) => c.id === res.comment.id)
              ? { ...v, comments: [...v.comments, res.comment] }
              : v
          ),
        }));
      })
      .catch(() => {});
  };

  const handleDeleteComment = (videoId: string, commentId: string) => {
    if (!currentUser) return;
    setState((prev) => ({
      ...prev,
      videos: prev.videos.map((v) =>
        v.id === videoId
          ? { ...v, comments: v.comments.filter((c) => c.id !== commentId) }
          : v
      ),
    }));
    api.del(`/api/videos/${videoId}/comments/${commentId}`).catch(() => {});
  };

  const handleEditVideo = async (
    videoId: string,
    updates: {
      caption: string;
      hashtags: string[];
      category: VideoCategory;
      privacy: PrivacySetting;
    }
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const res = await api.patch<{ video: VideoPost }>(
        `/api/videos/${videoId}`,
        updates
      );
      setState((prev) => ({
        ...prev,
        videos: prev.videos.map((v) =>
          v.id === videoId ? { ...v, ...res.video } : v
        ),
      }));
      return true;
    } catch {
      return false;
    }
  };

  const handleDeleteOwnVideo = async (videoId: string): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      await api.del(`/api/videos/${videoId}`);
      setState((prev) => ({
        ...prev,
        videos: prev.videos.filter((v) => v.id !== videoId),
        users: prev.users.map((u) => ({
          ...u,
          savedVideoIds: u.savedVideoIds.filter((id) => id !== videoId),
        })),
      }));
      return true;
    } catch {
      return false;
    }
  };

  const handleTrackVideoView = (
    videoId: string,
    opts: { incrementView?: boolean; watchTimeDeltaSec?: number; completed?: boolean }
  ) => {
    if (!currentUser) return;
    api
      .post<{
        viewsCount: number;
        watchTimeSec: number;
        completionsCount: number;
      }>(`/api/videos/${videoId}/view`, opts)
      .then((res) => {
        setState((prev) => ({
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === videoId
              ? {
                  ...v,
                  viewsCount: res.viewsCount,
                  watchTimeSec: res.watchTimeSec,
                  completionsCount: res.completionsCount,
                }
              : v
          ),
        }));
      })
      .catch(() => {});
  };

  const handleShareVideo = (videoId: string) => {
    setState((prev) => ({
      ...prev,
      videos: prev.videos.map((v) =>
        v.id === videoId ? { ...v, sharesCount: v.sharesCount + 1 } : v
      ),
    }));
    api.post(`/api/videos/${videoId}/share`).catch(() => {});
  };

  const handleDownloadVideo = (video: VideoPost) => {
    // Prevent duplicate concurrent exports for the same video while allowing free app browsing
    if (activeDownloadVideoIdsRef.current.has(video.id)) return;
    activeDownloadVideoIdsRef.current.add(video.id);

    const creator = state.users.find((u) => u.id === video.creatorId);
    const creatorHandle = creator?.handle || '@spark';
    const creatorName = creator?.name || 'Creator';
    const taskId = `dl-${video.id}-${Date.now()}`;
    const videoTitle = video.title || video.caption || 'SPARK Video';

    setBackgroundDownloads((prev) => [
      ...prev.filter((d) => d.videoId !== video.id),
      {
        id: taskId,
        videoId: video.id,
        videoTitle,
        progress: 0,
        stage: 'fetching',
        message: 'Downloading in background...',
      },
    ]);

    void downloadBrandedSparkVideo(
      video,
      creatorHandle,
      (info) => {
        setBackgroundDownloads((prev) =>
          prev.map((d) =>
            d.id === taskId
              ? {
                  ...d,
                  progress: info.progress,
                  stage: info.stage,
                  message: info.message,
                }
              : d
          )
        );
      },
      creatorName
    )
      .then((result) => {
        if (result.ok) {
          setBackgroundDownloads((prev) =>
            prev.map((d) =>
              d.id === taskId
                ? {
                    ...d,
                    progress: 100,
                    stage: 'complete',
                    message: 'Download Complete',
                    filename: result.filename,
                  }
                : d
            )
          );
          window.setTimeout(() => {
            setBackgroundDownloads((prev) => prev.filter((d) => d.id !== taskId));
          }, 6000);
        } else {
          setBackgroundDownloads((prev) =>
            prev.map((d) =>
              d.id === taskId
                ? {
                    ...d,
                    stage: 'error',
                    message: 'Could not complete download.',
                    error: 'Could not export complete video right now.',
                  }
                : d
            )
          );
        }
      })
      .catch((err) => {
        setBackgroundDownloads((prev) =>
          prev.map((d) =>
            d.id === taskId
              ? {
                  ...d,
                  stage: 'error',
                  message: 'Download failed.',
                  error:
                    err instanceof Error
                      ? err.message
                      : 'Download interrupted. Please try again.',
                }
              : d
          )
        );
      })
      .finally(() => {
        activeDownloadVideoIdsRef.current.delete(video.id);
      });
  };

  const handleSendVideoToFriend = async (
    video: VideoPost,
    friend: ShareFriendTarget
  ) => {
    if (!currentUser) return;
    const creator = state.users.find((u) => u.id === video.creatorId);
    const shareAttachment: ChatAttachment = {
      id: `att-share-${Date.now()}`,
      type: video.isVideoFile ? 'video' : 'image',
      url: video.mediaUrl,
      name: video.title || 'SPARK Video',
    };
    const msgText = `Shared a SPARK video by ${creator?.name || 'Creator'}: "${video.title}"`;
    try {
      const opened = await api.post<{ thread: ChatThread }>('/api/chats/open', {
        participantId: friend.id,
        autoHireMessage: false,
      });
      await api.post(`/api/chats/${opened.thread.id}/message`, {
        text: msgText,
        attachments: [shareAttachment],
      });
      api.post(`/api/videos/${video.id}/share`).catch(() => {});
    } catch {
      // Ignore transient share error
    }
  };

  const handleRepostVideo = (videoId: string) => {
    if (!currentUser) return;
    api
      .post<{ video: VideoPost }>(`/api/videos/${videoId}/repost`)
      .then((res) => {
        setState((prev) => ({
          ...prev,
          videos: prev.videos.map((v) =>
            v.id === videoId ? { ...v, ...res.video } : v
          ),
        }));
      })
      .catch(() => {});
  };

  const handleAddVideoToStory = (video: VideoPost) => {
    if (!currentUser) return;
    api
      .post('/api/stories', {
        mediaUrl: video.mediaUrl,
        isVideoFile: Boolean(video.isVideoFile),
        filterId: video.filterId,
        soundId: video.soundId,
        soundName: video.soundName,
        soundPreviewUrl: video.soundPreviewUrl,
        textOverlays: video.textOverlays,
        stickers: video.stickers,
        overlays: video.overlays,
        cropAspect: video.cropAspect,
        playbackRate: video.playbackRate,
        privacy: 'Everyone',
      })
      .catch(() => {});
    api.post(`/api/videos/${video.id}/share`).catch(() => {});
  };

  const handleStartDuet = (video: VideoPost) => {
    const creator = state.users.find((u) => u.id === video.creatorId);
    setDuetTargetVideo({
      video,
      creatorHandle: creator?.handle || '@creator',
    });
    setCapturedMedia(null);
    setStudioOverlay('camera');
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
    api.post(`/api/videos/${videoId}/save`).catch(() => {});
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
    services?: BusinessServiceItem[];
    notificationPrefs?: NotificationPreferences;
    privacySettings?: PrivacySettings;
    preferredInterests?: string[];
    appearanceTheme?: 'dark' | 'amoled' | 'purple';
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
    if (updates.notificationPrefs) {
      void saveNotificationPreferencesToSupabase(currentUser.id, updates.notificationPrefs);
    }
    api.patch('/api/profile', updates).catch(() => {});
  };

  const handleChangePassword = async (
    oldPassword: string,
    newPassword: string
  ): Promise<string | null> => {
    try {
      await api.post('/api/profile/password', { oldPassword, newPassword });
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Unable to update password.';
    }
  };

  const handleDeleteAccount = async (): Promise<string | null> => {
    if (!currentUser) return 'Not signed in.';
    try {
      await api.del('/api/profile');
      setAuthToken(null);
      setAdminToken(null);
      setShowAdminDashboard(false);
      setState((prev) => ({
        ...prev,
        currentUserId: null,
        adminEmail: null,
        users: prev.users.filter((u) => u.id !== currentUser.id),
      }));
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Unable to delete account.';
    }
  };

  const handleOpenBusinessTab = (creatorId: string) => {
    if (!currentUser) return;
    handleAnalyticsEvent('business_visit', creatorId);
    if (creatorId === currentUser.id) {
      setProfileModalUserId(null);
      setProfileSubTab('business');
      setActiveTab('profile');
      return;
    }
    setProfileModalTab('business');
    setProfileModalUserId(creatorId);
  };

  const handleSubmitEnquiry = async (payload: {
    creatorId: string;
    whatWanted: string;
    whenNeeded: string;
    requirements: string;
    attachments: EnquiryAttachment[];
  }): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const res = await api.post<{ enquiry: BusinessEnquiry }>('/api/enquiries', payload);
      setState((prev) => {
        const list = prev.enquiries || [];
        return {
          ...prev,
          enquiries: list.some((eq) => eq.id === res.enquiry.id)
            ? list
            : [res.enquiry, ...list],
        };
      });
      return true;
    } catch {
      return false;
    }
  };

  const handleReplyEnquiry = async (enquiryId: string, text: string): Promise<boolean> => {
    if (!currentUser || !text.trim()) return false;
    try {
      const res = await api.post<{ enquiry: BusinessEnquiry }>(
        `/api/enquiries/${enquiryId}/reply`,
        { text: text.trim() }
      );
      setState((prev) => ({
        ...prev,
        enquiries: (prev.enquiries || []).map((eq) =>
          eq.id === enquiryId ? res.enquiry : eq
        ),
      }));
      return true;
    } catch {
      return false;
    }
  };

  const handleUpdateEnquiryStatus = async (
    enquiryId: string,
    status: 'pending' | 'replied' | 'completed'
  ): Promise<boolean> => {
    if (!currentUser) return false;
    try {
      const res = await api.patch<{ enquiry: BusinessEnquiry }>(
        `/api/enquiries/${enquiryId}/status`,
        { status }
      );
      setState((prev) => ({
        ...prev,
        enquiries: (prev.enquiries || []).map((eq) =>
          eq.id === enquiryId ? res.enquiry : eq
        ),
      }));
      if (status === 'completed') {
        void hydrateFromServer();
      }
      return true;
    } catch {
      return false;
    }
  };

  const handleAddCreatorReview = (
    creatorId: string,
    rating: number,
    comment: string
  ) => {
    if (!currentUser) return;
    api
      .post<{ review: CreatorReview; creator: User }>(
        `/api/users/${creatorId}/review`,
        { rating, comment }
      )
      .then((res) => {
        setState((prev) => ({
          ...prev,
          reviews: prev.reviews.some((r) => r.id === res.review.id)
            ? prev.reviews
            : [res.review, ...prev.reviews],
          users: prev.users.map((u) =>
            u.id === creatorId ? { ...u, ...res.creator } : u
          ),
        }));
      })
      .catch(() => {});
  };

  const handleToggleFollow = (creatorId: string) => {
    if (!currentUser || creatorId === currentUser.id) return;
    setState((prev) => {
      const me = prev.users.find((u) => u.id === currentUser.id);
      if (!me) return prev;
      const isFollowing = me.followingIds.includes(creatorId);
      return {
        ...prev,
        users: prev.users.map((u) => {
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
        }),
      };
    });
    api.post(`/api/users/${creatorId}/follow`).catch(() => {});
  };

  const handleToggleBlockUser = async (targetId: string, reason?: string) => {
    if (!currentUser || targetId === currentUser.id) return;
    const currentlyBlocked = (currentUser.blockedUserIds || []).includes(targetId);
    const nextBlocked = currentlyBlocked
      ? (currentUser.blockedUserIds || []).filter((id) => id !== targetId)
      : [...(currentUser.blockedUserIds || []), targetId];

    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === currentUser.id
          ? {
              ...u,
              blockedUserIds: nextBlocked,
              followingIds: currentlyBlocked
                ? u.followingIds
                : u.followingIds.filter((id) => id !== targetId),
            }
          : u
      ),
    }));
    if (profileModalUserId === targetId && !currentlyBlocked) {
      setProfileModalUserId(null);
    }

    if (currentlyBlocked) {
      await unblockUserInSupabase({ blockerId: currentUser.id, blockedId: targetId });
    } else {
      await blockUserInSupabase({
        blockerId: currentUser.id,
        blockedId: targetId,
        reason,
      });
    }

    api
      .post<{ blockedUserIds: string[] }>(`/api/users/${targetId}/block`)
      .then((res) => {
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) =>
            u.id === currentUser.id
              ? {
                  ...u,
                  blockedUserIds: res.blockedUserIds,
                  followingIds: u.followingIds.filter(
                    (id) => !res.blockedUserIds.includes(id)
                  ),
                }
              : u
          ),
        }));
      })
      .catch(() => {});
  };

  const markThreadMessagesAsRead = (thread: ChatThread) => {
    if (!currentUser) return;
    const unreadIncomingIds = thread.messages
      .filter((m) => m.senderId !== currentUser.id && m.status !== 'read')
      .map((m) => m.id);
    if (unreadIncomingIds.length > 0) {
      void updateSupabaseBusinessMessageStatus({
        messageIds: unreadIncomingIds,
        threadId: thread.id,
        senderId: thread.participantId,
        recipientId: currentUser.id,
        status: 'read',
      });
      void api.post(`/api/chats/${thread.id}/read`).catch(() => {});
    }
    setState((prev) => ({
      ...prev,
      chats: prev.chats.map((c) =>
        c.id === thread.id
          ? {
              ...c,
              unreadCount: 0,
              messages: c.messages.map((m) =>
                m.senderId !== currentUser.id ? { ...m, status: 'read' } : m
              ),
            }
          : c
      ),
      notifications: prev.notifications.map((n) =>
        n.type === 'message' &&
        (n.targetThreadId === thread.id || n.targetUserId === thread.participantId)
          ? { ...n, read: true }
          : n
      ),
    }));
  };

  // Real-Time Multi-User Business Chat & Booking Quotes (E2E Encrypted)
  const openChatWithUser = async (
    creatorId: string,
    autoHireMessage: boolean
  ) => {
    if (!currentUser) return;
    if (creatorId === currentUser.id) {
      setProfileModalUserId(null);
      setActiveTab('chat');
      return;
    }

    const existing = state.chats.find(
      (c) =>
        c.participantId === creatorId ||
        c.id === makeBusinessThreadId(currentUser.id, creatorId)
    );
    const fallbackThreadId =
      existing?.id || makeBusinessThreadId(currentUser.id, creatorId);

    try {
      const res = await api.post<{ thread: ChatThread }>('/api/chats/open', {
        participantId: creatorId,
        autoHireMessage,
        isBusinessChat: true,
      });
      setState((prev) => {
        const exists = prev.chats.some((c) => c.id === res.thread.id);
        return {
          ...prev,
          chats: exists
            ? prev.chats.map((c) =>
                c.id === res.thread.id
                  ? { ...res.thread, isBusinessChat: true, unreadCount: 0 }
                  : c
              )
            : [{ ...res.thread, isBusinessChat: true, unreadCount: 0 }, ...prev.chats],
        };
      });
      markThreadMessagesAsRead(res.thread);
      setProfileModalUserId(null);
      setActiveTab('chat');
      setActiveThreadId(res.thread.id);
    } catch {
      // Static Vercel / Supabase-only fallback: open deterministic E2E thread directly
      const threadToOpen: ChatThread = existing || {
        id: fallbackThreadId,
        participantId: creatorId,
        participantIds: [currentUser.id, creatorId],
        lastMessage: 'End-to-end encrypted chat',
        lastMessageTime: formatChatClockTime(),
        unreadCount: 0,
        isBusinessChat: true,
        messages: [],
      };
      if (!existing) {
        setState((prev) => ({
          ...prev,
          chats: [threadToOpen, ...prev.chats],
        }));
      }
      markThreadMessagesAsRead(threadToOpen);
      setProfileModalUserId(null);
      setActiveTab('chat');
      setActiveThreadId(threadToOpen.id);
    }
  };

  const handleSelectThread = (threadId: string | null) => {
    setActiveThreadId(threadId);
    if (!threadId) return;
    const found = state.chats.find((c) => c.id === threadId);
    if (found) {
      markThreadMessagesAsRead(found);
      return;
    }
    setState((prev) => ({
      ...prev,
      chats: prev.chats.map((c) =>
        c.id === threadId ? { ...c, unreadCount: 0 } : c
      ),
    }));
  };

  const handleSendMessage = async (
    threadId: string,
    text: string,
    attachments?: ChatAttachment[]
  ) => {
    if (!currentUser) return;
    const hasAttachments = !!(attachments && attachments.length > 0);
    if (!text.trim() && !hasAttachments) return;

    const targetThread = state.chats.find((c) => c.id === threadId);
    const peerId = targetThread?.participantId || '';
    const peerUser = state.users.find((u) => u.id === peerId);
    if (
      peerId &&
      ((currentUser.blockedUserIds || []).includes(peerId) ||
        Boolean(peerUser?.blockedUserIds?.includes(currentUser.id)))
    ) {
      return;
    }
    const cleanText = text.trim();

    const preparedAttachments = attachments
      ? await Promise.all(
          attachments.map(async (att) => ({
            ...att,
            url: await fileOrBlobUrlToDataUrl(att.url),
          }))
        )
      : undefined;

    const messageId = `bmsg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const nowTime = formatChatClockTime();
    const previewLabel = cleanText || (hasAttachments ? 'Photo attachment' : 'Message');

    // Device-side E2E encryption before anything leaves this device
    const encrypted = peerId
      ? await encryptBusinessMessagePayload({
          myUserId: currentUser.id,
          peerUserId: peerId,
          text: cleanText,
          attachments: preparedAttachments,
          usersHint: state.users,
          authToken: getAuthToken(),
        })
      : null;

    const localOptimisticMsg: ChatMessage = {
      id: messageId,
      senderId: currentUser.id,
      recipientId: peerId,
      text: cleanText,
      attachments: preparedAttachments,
      timestamp: nowTime,
      isEncrypted: Boolean(encrypted),
      encryptedEnvelope: encrypted?.envelope,
      status: 'sent',
    };

    // Immediate local UI update
    setState((prev) => ({
      ...prev,
      chats: prev.chats.map((c) => {
        if (c.id !== threadId) return c;
        const exists = c.messages.some((m) => m.id === messageId);
        return {
          ...c,
          lastMessage: previewLabel,
          lastMessageTime: nowTime,
          messages: exists ? c.messages : [...c.messages, localOptimisticMsg],
        };
      }),
    }));

    // 1) Persist ONLY ciphertext + encrypted attachments to Supabase & emit Realtime notification
    if (encrypted && peerId) {
      await sendEncryptedBusinessMessageToSupabase({
        messageId,
        threadId,
        senderId: currentUser.id,
        senderName: currentUser.name,
        senderAvatar: currentUser.avatar,
        recipientId: peerId,
        envelope: encrypted.envelope,
        previewCiphertext: encrypted.previewCiphertext,
        previewIv: encrypted.previewIv,
        hasAttachment: hasAttachments,
        isBusinessStarter: Boolean(targetThread && targetThread.messages.length === 0),
      });
    }

    // 2) Also sync ciphertext-only envelope via Express server when running full-stack
    try {
      const res = await api.post<{ message: ChatMessage }>(
        `/api/chats/${threadId}/message`,
        encrypted
          ? {
              messageId,
              isEncrypted: true,
              encryptedEnvelope: encrypted.envelope,
              hasAttachment: hasAttachments,
            }
          : {
              messageId,
              text: cleanText,
              attachments: preparedAttachments,
            }
      );
      setState((prev) => ({
        ...prev,
        chats: prev.chats.map((c) => {
          if (c.id !== threadId) return c;
          return {
            ...c,
            lastMessage: previewLabel,
            lastMessageTime: res.message.timestamp || nowTime,
            messages: c.messages.map((m) =>
              m.id === messageId
                ? {
                    ...m,
                    status: m.status === 'read' ? 'read' : res.message.status || 'delivered',
                  }
                : m
            ),
          };
        }),
      }));
      sparkRealtime.send('chat:typing', { threadId, isTyping: false });
    } catch {
      // Static Vercel deployment runs cleanly via Supabase Realtime above
    }
  };

  const handleEditMessage = async (
    threadId: string,
    message: ChatMessage,
    newText: string
  ): Promise<boolean> => {
    if (!currentUser || message.senderId !== currentUser.id || message.deletedForEveryone) {
      return false;
    }
    const cleanText = newText.trim();
    if (!cleanText) return false;
    const targetThread = state.chats.find((c) => c.id === threadId);
    const peerId = message.recipientId || targetThread?.participantId || '';
    if (!peerId) return false;

    const res = await editEncryptedBusinessMessageInSupabase({
      messageId: message.id,
      threadId,
      myUserId: currentUser.id,
      peerUserId: peerId,
      newText: cleanText,
      previousEnvelope: message.encryptedEnvelope,
      isHireStarter: message.isHireStarter,
      bookingQuote: message.bookingQuote,
      usersHint: state.users,
    });
    if (!res.ok) return false;

    setState((prev) => ({
      ...prev,
      chats: prev.chats.map((c) => {
        if (c.id !== threadId) return c;
        const updatedMsgs = c.messages.map((m) =>
          m.id === message.id
            ? {
                ...m,
                text: cleanText,
                isEdited: true,
                editedAt: res.editedAt,
                encryptedEnvelope: res.newEnvelope || m.encryptedEnvelope,
              }
            : m
        );
        const lastMsg = updatedMsgs[updatedMsgs.length - 1];
        return {
          ...c,
          lastMessage: lastMsg?.id === message.id ? cleanText : c.lastMessage,
          messages: updatedMsgs,
        };
      }),
    }));
    return true;
  };

  const handleDeleteMessage = async (
    threadId: string,
    message: ChatMessage
  ): Promise<boolean> => {
    if (!currentUser || message.senderId !== currentUser.id || message.deletedForEveryone) {
      return false;
    }
    const targetThread = state.chats.find((c) => c.id === threadId);
    const peerId = message.recipientId || targetThread?.participantId || '';
    if (!peerId) return false;

    const res = await deleteBusinessMessageForEveryoneInSupabase({
      messageId: message.id,
      threadId,
      myUserId: currentUser.id,
      peerUserId: peerId,
    });
    if (!res.ok) return false;

    setState((prev) => ({
      ...prev,
      chats: prev.chats.map((c) => {
        if (c.id !== threadId) return c;
        const updatedMsgs = c.messages.map((m) =>
          m.id === message.id
            ? {
                ...m,
                text: 'This message was deleted',
                attachments: undefined,
                bookingQuote: undefined,
                deletedForEveryone: true,
                deletedAt: res.deletedAt,
                deletedBy: currentUser.id,
                encryptedEnvelope: m.encryptedEnvelope
                  ? { ...m.encryptedEnvelope, ciphertext: '', iv: '' }
                  : undefined,
              }
            : m
        );
        const lastMsg = updatedMsgs[updatedMsgs.length - 1];
        return {
          ...c,
          lastMessage:
            lastMsg?.id === message.id ? 'This message was deleted' : c.lastMessage,
          messages: updatedMsgs,
        };
      }),
    }));
    return true;
  };

  const handleToggleReaction = async (
    threadId: string,
    message: ChatMessage,
    emoji: string
  ): Promise<void> => {
    if (!currentUser || message.deletedForEveryone) return;
    const myExisting = (message.reactions || []).find(
      (r) => r.userId === currentUser.id
    );
    const isRemoving = myExisting?.emoji === emoji;

    if (isRemoving) {
      setState((prev) => ({
        ...prev,
        chats: prev.chats.map((c) =>
          c.id !== threadId
            ? c
            : {
                ...c,
                messages: c.messages.map((m) =>
                  m.id !== message.id
                    ? m
                    : {
                        ...m,
                        reactions: (m.reactions || []).filter(
                          (r) => r.userId !== currentUser.id
                        ),
                      }
                ),
              }
        ),
      }));
      await removeMessageReactionInSupabase({
        messageId: message.id,
        userId: currentUser.id,
      });
      return;
    }

    const optimisticReaction: MessageReaction = {
      id: `mreact-${Date.now()}`,
      messageId: message.id,
      threadId,
      userId: currentUser.id,
      emoji,
      createdAt: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      chats: prev.chats.map((c) =>
        c.id !== threadId
          ? c
          : {
              ...c,
              messages: c.messages.map((m) =>
                m.id !== message.id
                  ? m
                  : {
                      ...m,
                      reactions: [
                        ...(m.reactions || []).filter((r) => r.userId !== currentUser.id),
                        optimisticReaction,
                      ],
                    }
              ),
            }
      ),
    }));

    const { reaction } = await upsertMessageReactionInSupabase({
      messageId: message.id,
      threadId,
      userId: currentUser.id,
      emoji,
    });
    if (reaction) {
      setState((prev) => ({
        ...prev,
        chats: prev.chats.map((c) =>
          c.id !== threadId
            ? c
            : {
                ...c,
                messages: c.messages.map((m) =>
                  m.id !== message.id
                    ? m
                    : {
                        ...m,
                        reactions: [
                          ...(m.reactions || []).filter((r) => r.userId !== currentUser.id),
                          reaction,
                        ],
                      }
                ),
              }
        ),
      }));
    }
  };

  const handleReportMessage = async (
    threadId: string,
    message: ChatMessage,
    reason: string,
    details?: string
  ): Promise<boolean> => {
    if (!currentUser) return false;
    const res = await reportBusinessMessageInSupabase({
      messageId: message.id,
      threadId,
      reporterId: currentUser.id,
      reportedUserId: message.senderId,
      reason,
      details,
    });
    return res.ok;
  };

  const handleUpdateNotificationPrefs = async (
    prefs: NotificationPreferences
  ): Promise<boolean> => {
    if (!currentUser) return false;
    handleUpdateProfile({ notificationPrefs: prefs });
    const res = await saveNotificationPreferencesToSupabase(currentUser.id, prefs);
    return res.ok;
  };

  const handleSendBookingQuote = async (
    threadId: string,
    bookingQuote: Omit<BookingQuote, 'id' | 'status'>
  ) => {
    if (!currentUser) return;
    try {
      const res = await api.post<{ message: ChatMessage }>(
        `/api/chats/${threadId}/message`,
        {
          text: '',
          bookingQuote,
        }
      );
      setState((prev) => ({
        ...prev,
        chats: prev.chats.map((c) => {
          if (c.id !== threadId) return c;
          const exists = c.messages.some((m) => m.id === res.message.id);
          return {
            ...c,
            lastMessage: `BUSINESS Quote: ${bookingQuote.title}`,
            lastMessageTime: res.message.timestamp,
            messages: exists ? c.messages : [...c.messages, res.message],
          };
        }),
      }));
    } catch {
      // Ignore quote failure
    }
  };

  const handleUpdateBookingQuoteStatus = (
    threadId: string,
    quoteId: string,
    status: BookingQuoteStatus
  ) => {
    if (!currentUser) return;
    api
      .patch(`/api/chats/${threadId}/quotes/${quoteId}`, { status })
      .catch(() => {});
  };

  const handlePlusGalleryChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPlusUploadError(null);

    const url = URL.createObjectURL(file);
    const detectedVideo =
      file.type.startsWith('video/') ||
      /\.(mp4|mov|webm|m4v|3gp|mkv|avi|ogg)$/i.test(file.name);

    const openPreviewAndPost = () => {
      setShowPlusChooser(false);
      setDuetTargetVideo(null);
      setCapturedMedia({
        mediaUrl: url,
        sourceFile: file,
        isVideoFile: detectedVideo,
        filterId: 'none',
        playbackRate: 1,
        qualityLabel: 'Original',
        overlays: [],
      });
      setPostInitialStep('post');
      setStudioOverlay('edit');
    };

    if (!detectedVideo) {
      openPreviewAndPost();
      return;
    }

    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 360) {
        URL.revokeObjectURL(url);
        setPlusUploadError('Video is longer than 6 minutes. Please choose a video up to 6:00.');
        return;
      }
      openPreviewAndPost();
    };
    probe.onerror = () => {
      openPreviewAndPost();
    };
    probe.src = url;
  };

  const extractQuickThumbnail = (mediaUrl: string): Promise<string | undefined> =>
    new Promise((resolve) => {
      if (typeof document === 'undefined' || !mediaUrl) {
        resolve(undefined);
        return;
      }
      const probe = document.createElement('video');
      probe.crossOrigin = 'anonymous';
      probe.muted = true;
      probe.playsInline = true;
      probe.preload = 'metadata';

      let settled = false;
      const done = (val?: string) => {
        if (settled) return;
        settled = true;
        probe.src = '';
        resolve(val);
      };

      const timeout = window.setTimeout(() => done(undefined), 1800);
      probe.onloadeddata = () => {
        try {
          probe.currentTime = Math.min(0.25, Math.max(0, (probe.duration || 1) * 0.1));
        } catch {
          window.clearTimeout(timeout);
          done(undefined);
        }
      };
      probe.onseeked = () => {
        window.clearTimeout(timeout);
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 180;
          canvas.height = 320;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            done(undefined);
            return;
          }
          const vw = probe.videoWidth || 180;
          const vh = probe.videoHeight || 320;
          const scale = Math.max(180 / vw, 320 / vh);
          const dw = vw * scale;
          const dh = vh * scale;
          ctx.drawImage(probe, (180 - dw) / 2, (320 - dh) / 2, dw, dh);
          done(canvas.toDataURL('image/jpeg', 0.8));
        } catch {
          done(undefined);
        }
      };
      probe.onerror = () => {
        window.clearTimeout(timeout);
        done(undefined);
      };
      probe.src = mediaUrl;
    });

  const runBackgroundUploadJob = async (
    jobId: string,
    payload: PostVideoPayload,
    uploaderUserId: string,
    resumeCheckpoint?: {
      uploadSessionId?: string;
      resumeFile?: File;
      compressedReady?: boolean;
      progress?: number;
    }
  ) => {
    let latestProgress = resumeCheckpoint?.progress ?? 4;

    const updateJob = (patch: Partial<BackgroundUploadJob>) => {
      if (uploadRunIdRef.current !== jobId) return;
      if (typeof patch.progress === 'number') {
        latestProgress = Math.max(latestProgress, patch.progress);
      }
      setBackgroundUpload((prev) => {
        if (!prev || prev.id !== jobId) return prev;
        const mergedProgress =
          typeof patch.progress === 'number'
            ? Math.max(prev.progress, patch.progress)
            : prev.progress;
        return { ...prev, ...patch, progress: mergedProgress };
      });
    };

    const failJob = (msg: string, extra?: Partial<BackgroundUploadJob>) => {
      handleAnalyticsEvent('upload_fail');
      updateJob({
        status: 'error',
        errorMessage: msg,
        ...extra,
      });
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      failJob('Tap to Resume');
      return;
    }

    try {
      let postMediaUrl = payload.mediaUrl;
      let postSourceFile = resumeCheckpoint?.resumeFile || payload.sourceFile;
      let isCompressedReady = Boolean(resumeCheckpoint?.compressedReady);
      let trimmedInClientFile = false;

      // Step 1: Compress video to 480p BEFORE chunked upload (skip if resuming already-compressed file)
      if (payload.isVideoFile && !isCompressedReady) {
        const compressed480 = await compressVideoTo480p({
          mediaUrl: payload.mediaUrl,
          sourceFile: postSourceFile,
          trimStartSec: payload.trimStartSec ?? 0,
          trimEndSec: payload.trimEndSec ?? 0,
          hdrInfo: payload.hdrInfo,
          onProgress: (pct) => {
            updateJob({ progress: Math.max(4, Math.min(18, Math.round(4 + pct * 0.14))) });
          },
        }).catch(() => null);

        if (compressed480) {
          trimmedInClientFile = compressed480.file !== postSourceFile && compressed480.objectUrl !== payload.mediaUrl;
          postMediaUrl = compressed480.objectUrl;
          postSourceFile = compressed480.file;
          isCompressedReady = true;
          updateJob({
            resumeFile: compressed480.file,
            compressedReady: true,
          });
        } else if (postSourceFile) {
          isCompressedReady = true;
          updateJob({
            resumeFile: postSourceFile,
            compressedReady: true,
          });
        }
      }

      if (uploadRunIdRef.current !== jobId) return;

      const baseVideo: VideoPost = {
        id: `vid-${Date.now()}`,
        creatorId: uploaderUserId,
        title: payload.title,
        caption: payload.caption,
        hashtags: payload.hashtags,
        category: payload.category,
        mediaUrl: postMediaUrl,
        coverUrl: payload.coverUrl,
        isVideoFile: payload.isVideoFile,
        likesCount: 0,
        viewsCount: 0,
        watchTimeSec: 0,
        completionsCount: 0,
        trimStartSec: trimmedInClientFile ? undefined : payload.trimStartSec,
        trimEndSec: trimmedInClientFile ? undefined : payload.trimEndSec,
        likedByMe: false,
        sharesCount: 0,
        comments: [],
        createdAt: 'Just now',
        soundId: payload.soundId,
        soundName: payload.soundName || 'No music',
        soundPreviewUrl: payload.soundPreviewUrl,
        soundDurationSec: payload.soundDurationSec,
        soundVolume: payload.soundVolume,
        originalVolume: payload.originalVolume,
        soundStartSec: payload.soundStartSec,
        filterId: payload.filterId,
        qualityLabel: payload.isVideoFile ? '480p' : payload.qualityLabel,
        privacy: payload.privacy,
        textOverlays: payload.textOverlays,
        stickers: payload.stickers,
        overlays: payload.overlays,
        cropAspect: payload.cropAspect,
        playbackRate: payload.playbackRate,
        duetFromCreatorHandle: payload.duetFromCreatorHandle,
      };

      const needsServerUpload = Boolean(
        postSourceFile ||
          postMediaUrl.startsWith('blob:') ||
          postMediaUrl.startsWith('data:')
      );

      let normalizedSourceFile = postSourceFile;
      let normalizedCoverUrl = payload.coverUrl;
      let serverUploadSucceeded = !needsServerUpload;

      // Step 2: 5MB Chunked / Resumable Upload (auto-retries 3x with 3s wait per chunk)
      if (payload.isVideoFile && needsServerUpload) {
        const chunkRes = await uploadVideoChunkedResumable({
          fileOrUrl: postSourceFile || postMediaUrl,
          authToken: getAuthToken(),
          existingSessionId: resumeCheckpoint?.uploadSessionId,
          initialProgressPct: latestProgress,
          progressBasePct: 18,
          progressCeilingPct: 92,
          shouldAbort: () => uploadRunIdRef.current !== jobId,
          onSessionCreated: ({ uploadSessionId, totalChunks, resumeFile }) => {
            postSourceFile = resumeFile;
            normalizedSourceFile = resumeFile;
            isCompressedReady = true;
            updateJob({
              uploadSessionId,
              totalChunks,
              resumeFile,
              compressedReady: true,
            });
          },
          onProgress: (pct, info) => {
            updateJob({
              progress: Math.min(98, Math.max(latestProgress, pct)),
              ...(info
                ? {
                    nextChunkIndex: info.nextChunkIndex,
                    totalChunks: info.totalChunks,
                  }
                : {}),
            });
          },
        });

        if (uploadRunIdRef.current !== jobId) return;
        serverUploadSucceeded = true;
        baseVideo.mediaUrl = chunkRes.url;
        if (chunkRes.fallbackMediaUrl) {
          baseVideo.fallbackMediaUrl = chunkRes.fallbackMediaUrl;
        }
        if (!normalizedCoverUrl && chunkRes.coverUrl) {
          normalizedCoverUrl = chunkRes.coverUrl;
          baseVideo.coverUrl = chunkRes.coverUrl;
          updateJob({ thumbnailUrl: chunkRes.coverUrl });
        }
        if (chunkRes.file) {
          normalizedSourceFile = chunkRes.file;
        }
      } else if (!payload.isVideoFile && needsServerUpload) {
        updateJob({ progress: 55 });
        const imgRes = await uploadImageToServer(
          postSourceFile || postMediaUrl,
          getAuthToken()
        );
        if (uploadRunIdRef.current !== jobId) return;
        if (imgRes?.url) {
          serverUploadSucceeded = true;
          baseVideo.mediaUrl = imgRes.url;
        }
      }

      if (normalizedCoverUrl && (normalizedCoverUrl.startsWith('blob:') || normalizedCoverUrl.startsWith('data:'))) {
        const covRes = await uploadImageToServer(normalizedCoverUrl, getAuthToken());
        if (uploadRunIdRef.current !== jobId) return;
        if (covRes?.url) {
          normalizedCoverUrl = covRes.url;
          baseVideo.coverUrl = covRes.url;
          updateJob({ thumbnailUrl: covRes.url });
        }
      }

      updateJob({ progress: 98 });
      const remoteRes = await saveVideoToSupabase(baseVideo, normalizedSourceFile);
      if (uploadRunIdRef.current !== jobId) return;

      // A server-local /uploads path is temporary on serverless hosts. Never publish it
      // unless the storage layer has replaced it with a durable public URL.
      if (remoteRes.videoUrl.startsWith('/uploads/')) {
        failJob('SPARK could not save this video to permanent storage. Please try again.');
        return;
      }

      if (isSupabaseConfigured && !remoteRes.savedRemote) {
        failJob(remoteRes.error || 'Could not save this video to Supabase. Please try again.');
        return;
      }

      if (needsServerUpload && !serverUploadSucceeded && !remoteRes.savedRemote) {
        failJob(remoteRes.error || 'Tap to Resume');
        return;
      }

      let sharedMediaUrl = remoteRes.videoUrl;
      if (sharedMediaUrl.startsWith('blob:')) {
        sharedMediaUrl = await fileOrBlobUrlToDataUrl(sharedMediaUrl, normalizedSourceFile);
      }

      if (sharedMediaUrl.startsWith('blob:')) {
        failJob('Tap to Resume');
        return;
      }

      let finalVideo: VideoPost = {
        ...baseVideo,
        ...(remoteRes.savedVideo ? { creatorId: remoteRes.savedVideo.creatorId } : {}),
        mediaUrl: sharedMediaUrl,
        coverUrl: remoteRes.coverUrl || normalizedCoverUrl,
      };

      updateJob({ progress: 99 });
      try {
        const serverRes = await api.post<{ video: VideoPost }>('/api/videos', finalVideo);
        if (uploadRunIdRef.current !== jobId) return;
        if (serverRes?.video) {
          finalVideo = {
            ...finalVideo,
            ...serverRes.video,
            creatorId: finalVideo.creatorId,
          };
        }
      } catch {
        // Already saved permanently in Supabase; keep Supabase record as source of truth
      }

      clearPendingUpload();
      setPendingUploadDraft(null);
      handleAnalyticsEvent('upload_success', finalVideo.id);

      updateJob({
        progress: 100,
        status: 'complete',
        thumbnailUrl: finalVideo.coverUrl || normalizedCoverUrl,
      });

      if (uploadCompleteTimerRef.current !== null) {
        window.clearTimeout(uploadCompleteTimerRef.current);
      }
      uploadCompleteTimerRef.current = window.setTimeout(() => {
        if (uploadRunIdRef.current !== jobId) return;
        setBackgroundUpload(null);
        setDeepLinkedVideoId(null);
        setState((prev) => ({
          ...prev,
          videos: [finalVideo, ...prev.videos.filter((v) => v.id !== finalVideo.id)],
        }));
        setActiveTab('home');
        setPinnedPostedVideoSignal({ videoId: finalVideo.id, nonce: Date.now() });
      }, 1000);
    } catch (err) {
      if (err instanceof ResumableUploadError) {
        failJob('Tap to Resume', {
          progress: Math.max(latestProgress, err.lastProgressPct),
          uploadSessionId: err.uploadSessionId,
          nextChunkIndex: err.nextChunkIndex,
          totalChunks: err.totalChunks,
          resumeFile: err.resumeFile,
          compressedReady: true,
        });
        return;
      }
      failJob('Tap to Resume');
    }
  };

  const handleSavePastedVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      setPasteError('Please log in first to save a video.');
      return;
    }
    const cleanTitle = pasteTitle.trim();
    const cleanVideoUrl = pasteVideoUrl.trim();
    const cleanThumbUrl = pasteThumbUrl.trim();
    if (!cleanTitle) {
      setPasteError('Please enter a video title.');
      return;
    }
    if (!isValidRemoteVideoUrl(cleanVideoUrl)) {
      setPasteError('Please enter a valid video URL starting with https:// or http://.');
      return;
    }
    if (cleanThumbUrl && !isValidRemoteVideoUrl(cleanThumbUrl)) {
      setPasteError('Thumbnail URL must start with https:// or http://.');
      return;
    }

    setPasteSaving(true);
    setPasteError(null);
    try {
      const newVideo: VideoPost = {
        id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        creatorId: currentUser.id,
        title: cleanTitle,
        caption: cleanTitle,
        hashtags: ['#spark'],
        category: 'Dance',
        mediaUrl: cleanVideoUrl,
        coverUrl: cleanThumbUrl || undefined,
        soundName: 'Original Sound',
        isVideoFile: true,
        likesCount: 0,
        likedByMe: false,
        sharesCount: 0,
        comments: [],
        createdAt: new Date().toISOString(),
      };

      const res = await saveVideoToSupabase(newVideo);
      if (!res.savedRemote || !res.savedVideo) {
        setPasteError(res.error || 'Could not save video to Supabase. Please try again.');
        return;
      }

      const persistedVideo: VideoPost = res.savedVideo;
      setState((prev) => ({
        ...prev,
        videos: [persistedVideo, ...prev.videos.filter((v) => v.id !== persistedVideo.id)],
      }));

      // Best-effort sync to backend API only after permanent Supabase save succeeds
      api.post('/api/videos', persistedVideo).catch(() => {});

      setPasteTitle('');
      setPasteVideoUrl('');
      setPasteThumbUrl('');
      setShowAddUrlForm(false);
      setShowPlusChooser(false);
      setPostBannerToast('Video saved to your account!');
      window.setTimeout(() => setPostBannerToast(null), 3000);
      setActiveTab('home');
      setPinnedPostedVideoSignal({ videoId: persistedVideo.id, nonce: Date.now() });
    } catch (err) {
      setPasteError(err instanceof Error ? err.message : 'Failed to save video to Supabase.');
    } finally {
      setPasteSaving(false);
    }
  };

  // Create & Post Video (TikTok-style immediate return to feed + background upload)
  const handlePostVideo = async (
    payload: PostVideoPayload
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) {
      return { ok: false, error: 'Please log in first.' };
    }

    const jobId = `upload-${Date.now()}`;
    uploadRunIdRef.current = jobId;
    if (uploadCompleteTimerRef.current !== null) {
      window.clearTimeout(uploadCompleteTimerRef.current);
      uploadCompleteTimerRef.current = null;
    }

    savePendingUpload({
      id: jobId,
      title: payload.title || payload.caption.slice(0, 40),
      caption: payload.caption,
      hashtags: payload.hashtags,
      category: payload.category,
      mediaUrl: payload.mediaUrl,
      isVideoFile: payload.isVideoFile,
      soundId: payload.soundId,
      soundName: payload.soundName || 'Original sound',
      soundPreviewUrl: payload.soundPreviewUrl,
      soundDurationSec: payload.soundDurationSec,
      soundVolume: payload.soundVolume ?? 85,
      originalVolume: payload.originalVolume ?? 100,
      soundStartSec: payload.soundStartSec ?? 0,
      qualityLabel: payload.isVideoFile ? '480p' : payload.qualityLabel || 'Original',
      savedAt: Date.now(),
      attempts: 1,
    });
    setPendingUploadDraft(null);

    const initialThumb =
      payload.coverUrl || (!payload.isVideoFile ? payload.mediaUrl : undefined);

    setBackgroundUpload({
      id: jobId,
      title: payload.title || payload.caption.slice(0, 40) || 'New video',
      thumbnailUrl: initialThumb,
      mediaUrl: payload.mediaUrl,
      isVideoFile: payload.isVideoFile,
      progress: 4,
      status: 'uploading',
      retryPayload: payload,
      resumeFile: payload.sourceFile,
    });

    // Immediately return user to Following / For You feed without blocking
    setStudioOverlay('none');
    setCapturedMedia(null);
    setDuetTargetVideo(null);
    setActiveTab('home');

    if (!initialThumb && payload.isVideoFile) {
      void extractQuickThumbnail(payload.mediaUrl).then((thumb) => {
        if (!thumb || uploadRunIdRef.current !== jobId) return;
        setBackgroundUpload((prev) =>
          prev && prev.id === jobId && !prev.thumbnailUrl
            ? { ...prev, thumbnailUrl: thumb }
            : prev
        );
      });
    }

    void runBackgroundUploadJob(jobId, payload, currentUser.id);
    return { ok: true };
  };

  const handleRetryBackgroundUpload = () => {
    if (!currentUser || !backgroundUpload || backgroundUpload.status !== 'error') return;
    const jobId = backgroundUpload.id;
    uploadRunIdRef.current = jobId;
    const retryPayload = backgroundUpload.retryPayload;
    const resumeProgress = Math.max(4, backgroundUpload.progress);
    setBackgroundUpload({
      ...backgroundUpload,
      progress: resumeProgress,
      status: 'uploading',
      errorMessage: undefined,
    });
    void runBackgroundUploadJob(jobId, retryPayload, currentUser.id, {
      uploadSessionId: backgroundUpload.uploadSessionId,
      resumeFile: backgroundUpload.resumeFile,
      compressedReady: backgroundUpload.compressedReady,
      progress: resumeProgress,
    });
  };

  const handleDismissBackgroundUpload = () => {
    uploadRunIdRef.current = null;
    if (uploadCompleteTimerRef.current !== null) {
      window.clearTimeout(uploadCompleteTimerRef.current);
      uploadCompleteTimerRef.current = null;
    }
    setBackgroundUpload(null);
  };

  // Post 24-Hour SPARK Story
  const handlePostStory = async (payload: {
    mediaUrl: string;
    isVideoFile: boolean;
    filterId?: VideoFilterId;
    soundId?: string;
    soundName?: string;
    soundPreviewUrl?: string;
    textOverlays: TextOverlayItem[];
    stickers: StickerOverlayItem[];
    overlays?: MediaOverlayItem[];
    cropAspect: CropAspect;
    playbackRate: number;
    privacy: PrivacySetting;
  }) => {
    if (!currentUser) return;
    const shareableUrl = await fileOrBlobUrlToDataUrl(payload.mediaUrl);
    try {
      const res = await api.post<{ story: AppState['stories'][number] }>('/api/stories', {
        ...payload,
        mediaUrl: shareableUrl,
      });
      setState((prev) => ({
        ...prev,
        stories: prev.stories.some((s) => s.id === res.story.id)
          ? prev.stories
          : [res.story, ...prev.stories],
      }));
    } catch {
      // Ignore error cleanly
    }
    setStudioOverlay('none');
    setCapturedMedia(null);
    setActiveTab('home');
  };

  const handleDeleteStory = (storyId: string) => {
    setState((prev) => ({
      ...prev,
      stories: prev.stories.filter((s) => s.id !== storyId),
    }));
    api.del(`/api/stories/${storyId}`).catch(() => {});
  };

  // Go Live & Live Gifting (Real-Time Server + Supabase Synced)
  const handleStartLive = async (
    title: string,
    category: LiveCategory,
    options?: { videoUrl?: string; coverImage?: string }
  ) => {
    if (!currentUser) return;
    const cleanTitle = title.trim() || `${currentUser.name} Live`;
    const videoUrl = options?.videoUrl?.trim() || undefined;
    const coverImage = options?.coverImage?.trim() || currentUser.avatar;
    try {
      const res = await api.post<{ live: LiveStream }>('/api/live', {
        title: cleanTitle,
        category,
        videoUrl,
        coverImage,
      });
      const createdLive: LiveStream = {
        ...res.live,
        creatorName: res.live.creatorName || currentUser.name,
        creatorAvatar: res.live.creatorAvatar || currentUser.avatar,
        videoUrl: res.live.videoUrl || videoUrl,
        coverImage: res.live.coverImage || coverImage,
      };
      setState((prev) => ({
        ...prev,
        liveStreams: prev.liveStreams.some((l) => l.id === createdLive.id)
          ? prev.liveStreams
          : [createdLive, ...prev.liveStreams],
      }));
      void broadcastLiveRoomEvent({ action: 'start', stream: createdLive });
      setActiveLiveId(createdLive.id);
    } catch {
      const fallbackLive: LiveStream = {
        id: `live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        creatorId: currentUser.id,
        creatorName: currentUser.name,
        creatorAvatar: currentUser.avatar,
        title: cleanTitle,
        category,
        coverImage,
        videoUrl,
        isLive: true,
        viewersCount: 1,
        peakViewers: 1,
        heartsCount: 0,
        diamondsEarned: 0,
        sparkEarned: 0,
        giftsCount: 0,
        startedAt: Date.now(),
        comments: [],
        pinnedComment: null,
        guests: [],
      };
      setState((prev) => ({
        ...prev,
        liveStreams: [fallbackLive, ...prev.liveStreams],
      }));
      void broadcastLiveRoomEvent({ action: 'start', stream: fallbackLive });
      setActiveLiveId(fallbackLive.id);
    }
  };

  const handleUpdateLiveVideo = (
    liveId: string,
    videoUrl: string,
    coverImage?: string
  ) => {
    const trimmedUrl = videoUrl.trim() || undefined;
    let updatedStream: LiveStream | null = null;
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) => {
        if (l.id !== liveId) return l;
        updatedStream = {
          ...l,
          videoUrl: trimmedUrl,
          coverImage: coverImage?.trim() || l.coverImage,
        };
        return updatedStream;
      }),
    }));
    if (updatedStream) {
      void broadcastLiveRoomEvent({ action: 'update', stream: updatedStream });
    }
    api.post(`/api/live/${liveId}/video`, { videoUrl: trimmedUrl, coverImage }).catch(() => {});
  };

  const handleEndLive = (liveId: string) => {
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId ? { ...l, isLive: false, guests: [] } : l
      ),
    }));
    void broadcastLiveRoomEvent({ action: 'end', liveId });
    api.post(`/api/live/${liveId}/end`).catch(() => {});
  };

  const handleLiveHeart = (liveId: string) => {
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId ? { ...l, heartsCount: l.heartsCount + 1 } : l
      ),
    }));
    api.post(`/api/live/${liveId}/heart`).catch(() => {});
  };

  const handleLiveComment = (liveId: string, text: string, commentId?: string) => {
    const trimmed = text.trim();
    if (!currentUser || !trimmed) return;
    const id =
      commentId || `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) => {
        if (l.id !== liveId) return l;
        if (l.comments.some((c) => c.id === id)) return l;
        const role: LiveComment['role'] =
          l.creatorId === currentUser.id
            ? 'host'
            : (l.guests || []).some((g) => g.userId === currentUser.id)
            ? 'guest'
            : 'viewer';
        const newComment: LiveComment = {
          id,
          userId: currentUser.id,
          userName: currentUser.name,
          userAvatar: currentUser.avatar,
          role,
          text: trimmed,
        };
        return {
          ...l,
          comments: [...l.comments, newComment],
        };
      }),
    }));
    api.post(`/api/live/${liveId}/comment`, { id, text: trimmed }).catch(() => {});
  };

  const handlePinLiveComment = (liveId: string, commentId: string | null) => {
    api.post(`/api/live/${liveId}/pin`, { commentId }).catch(() => {});
  };

  const handleInviteLiveGuest = (
    liveId: string,
    guest: { userId: string; name: string; avatar: string }
  ): boolean => {
    const targetLive = state.liveStreams.find((l) => l.id === liveId);
    if (!targetLive) return false;
    const currentGuests = targetLive.guests || [];
    if (currentGuests.length >= MAX_COHOST_GUESTS) return false;
    if (
      guest.userId === targetLive.creatorId ||
      currentGuests.some((g) => g.userId === guest.userId)
    ) {
      return false;
    }
    api.post(`/api/live/${liveId}/cohost/invite`, guest).catch(() => {});
    return true;
  };

  const handleToggleMuteLiveGuest = (liveId: string, guestId: string) => {
    api.post(`/api/live/${liveId}/cohost/mute`, { guestId }).catch(() => {});
  };

  const handleRemoveLiveGuest = (liveId: string, guestId: string) => {
    api.post(`/api/live/${liveId}/cohost/remove`, { guestId }).catch(() => {});
  };

  const handleSetLiveGuestSpeaking = (
    liveId: string,
    guestId: string,
    speaking: boolean
  ) => {
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId
          ? {
              ...l,
              guests: (l.guests || []).map((g) =>
                g.id === guestId
                  ? { ...g, isSpeaking: g.isMuted ? false : speaking }
                  : g
              ),
            }
          : l
      ),
    }));
  };

  const handleSendGiftToLive = async (
    liveId: string,
    giftId: GiftId
  ): Promise<{ ok: boolean; giftId?: string; error?: string }> => {
    if (!currentUser) {
      return { ok: false, error: 'Please log in before sending a gift.' };
    }
    const gift = GIFTS.find((g) => g.id === giftId);
    const live = state.liveStreams.find((l) => l.id === liveId);
    if (!gift || !live) {
      return { ok: false, error: 'Gift or live room not found.' };
    }
    if (currentUser.coins < gift.coins) {
      return { ok: false, error: `Not enough coins. You need ${gift.coins} Coins.` };
    }

    const res = await sendGiftInSupabase({
      receiverId: live.creatorId,
      liveId,
      giftName: gift.name,
      coins: gift.coins,
    });

    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'Could not save gift in Supabase. Please try again.',
      };
    }

    const creatorShare = Math.floor(gift.coins / 2);
    const sparkShare = gift.coins - creatorShare;
    const nextCoins =
      typeof res.newCoins === 'number'
        ? res.newCoins
        : Math.max(0, currentUser.coins - gift.coins);
    const nextTotalGifted =
      typeof res.totalCoinsGifted === 'number'
        ? res.totalCoinsGifted
        : (currentUser.totalCoinsGifted || 0) + gift.coins;
    const gifterLv = getGifterLevel(nextTotalGifted).level;

    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => ({
        ...u,
        coins: u.id === currentUser.id ? nextCoins : u.coins,
        totalCoinsGifted: u.id === currentUser.id ? nextTotalGifted : u.totalCoinsGifted,
        diamonds: u.id === live.creatorId ? u.diamonds + creatorShare : u.diamonds,
        totalGiftsReceived:
          u.id === live.creatorId ? u.totalGiftsReceived + 1 : u.totalGiftsReceived,
      })),
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId
          ? {
              ...l,
              diamondsEarned: l.diamondsEarned + creatorShare,
              sparkEarned: l.sparkEarned + sparkShare,
              giftsCount: l.giftsCount + 1,
              roseGoalCount:
                gift.id === 'rose' ? (l.roseGoalCount || 0) + 1 : l.roseGoalCount,
              comments: [
                ...l.comments,
                {
                  id: `lc-gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  userName: `Lv.${gifterLv} ${currentUser.name}`,
                  text: `sent ${gift.emoji} ${gift.name} (${gift.coins.toLocaleString()} ${
                    gift.coins === 1 ? 'Coin' : 'Coins'
                  })`,
                  isGift: true,
                },
              ],
            }
          : l
      ),
    }));

    return { ok: true, giftId: res.gift?.id };
  };

  // Coin Wallet Purchase (Server Payment API)
  const handleBuyCoins = async (
    pkg: CoinPackage,
    method: string,
    accountRef: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: 'Please log in first' };
    try {
      const res = await api.post<{
        user: User;
        purchase: AppState['coinPurchases'][number];
      }>('/api/payments/coins', {
        packageId: pkg.id,
        method,
        accountRef,
      });
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === res.user.id ? { ...u, ...res.user } : u
        ),
        coinPurchases: prev.coinPurchases.some((c) => c.id === res.purchase.id)
          ? prev.coinPurchases
          : [res.purchase, ...prev.coinPurchases],
      }));
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Coin purchase failed',
      };
    }
  };

  // Boost Video (Server Payment API)
  const handleActivateBoost = async (
    videoId: string,
    pkg: BoostPackage,
    method: string,
    accountRef: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: 'Please log in first' };
    try {
      const res = await api.post<{ video: VideoPost }>('/api/payments/boost', {
        videoId,
        packageId: pkg.id,
        method,
        accountRef,
      });
      setState((prev) => ({
        ...prev,
        videos: [
          res.video,
          ...prev.videos.filter((v) => v.id !== res.video.id),
        ],
      }));
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Boost payment failed',
      };
    }
  };

  // Creator Cash Out (Server Payout API)
  const handleCashOut = async (payload: {
    ugx: number;
    amountLocal: number;
    currency: string;
    method: string;
    accountNumber: string;
  }) => {
    if (!currentUser) return;
    const res = await api.post<{ record: CashOutRecord }>(
      '/api/payments/cashout',
      payload
    );
    setState((prev) => ({
      ...prev,
      cashOuts: prev.cashOuts.some((c) => c.id === res.record.id)
        ? prev.cashOuts
        : [res.record, ...prev.cashOuts],
    }));
  };

  // Flutterwave Payment Confirmation Handler (Live Gifts, Coin Purchases, Boost)
  const handlePaymentReceiptConfirmed = (res: FlutterwavePaymentResult) => {
    setState((prev) => {
      const receipts = prev.paymentReceipts || [];
      const nextReceipts = receipts.some((r) => r.id === res.receipt.id)
        ? receipts.map((r) => (r.id === res.receipt.id ? res.receipt : r))
        : [res.receipt, ...receipts];

      const nextUsers = res.user
        ? prev.users.map((u) => (u.id === res.user!.id ? { ...u, ...res.user } : u))
        : prev.users;

      const nextLives = res.live
        ? prev.liveStreams.map((l) => (l.id === res.live!.id ? res.live! : l))
        : prev.liveStreams;

      const nextVideos = res.video
        ? [res.video, ...prev.videos.filter((v) => v.id !== res.video!.id)]
        : prev.videos;

      return {
        ...prev,
        paymentReceipts: nextReceipts,
        users: nextUsers,
        liveStreams: nextLives,
        videos: nextVideos,
      };
    });
    void hydrateFromServer();
  };

  // Notifications
  const handleMarkAllNotificationsRead = () => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  };

  const handleClickNotification = (item: NotificationItem) => {
    if (currentUser) {
      void markSupabaseInboxNotificationRead(item.id, currentUser.id);
    }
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
    } else if (item.type === 'enquiry' || item.targetEnquiryId) {
      setActiveTab('chat');
    } else if (item.type === 'message') {
      const existingByThread = item.targetThreadId
        ? state.chats.find((c) => c.id === item.targetThreadId)
        : undefined;
      if (existingByThread) {
        markThreadMessagesAsRead(existingByThread);
        setActiveTab('chat');
        setActiveThreadId(existingByThread.id);
      } else if (item.targetUserId && item.targetUserId !== currentUser?.id) {
        void openChatWithUser(item.targetUserId, false);
      } else {
        setActiveTab('chat');
      }
    } else if (item.targetUserId) {
      setProfileModalUserId(item.targetUserId);
    }
  };

  if (!currentUser && (showSplash || (authHydrating && !deepLinkedVideoId))) {
    return <SplashScreen onFinish={() => setShowSplash(false)} />;
  }

  if (!currentUser) {
    if (deepLinkedVideoId && !forceAuthForDeepLink) {
      return (
        <SharedVideoLanding
          videoId={deepLinkedVideoId}
          initialVideos={state.videos}
          initialUsers={state.users}
          onOpenAppAuth={() => setForceAuthForDeepLink(true)}
        />
      );
    }
    return <AuthScreen savedAccountHint={readSavedAccountHint()} />;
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
  const activeLiveCreator: User | null = activeLive
    ? state.users.find((u) => u.id === activeLive.creatorId) || {
        id: activeLive.creatorId,
        name: activeLive.creatorName || 'SPARK Creator',
        handle: `@${(activeLive.creatorName || 'creator').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'creator'}`,
        phone: '',
        role: 'creator',
        country: 'Uganda',
        avatar: activeLive.creatorAvatar || activeLive.coverImage || '',
        bio: '',
        skills: [],
        rating: 0,
        reviewsCount: 0,
        followersCount: 0,
        followingIds: [],
        savedVideoIds: [],
        coins: 0,
        diamonds: activeLive.diamondsEarned || 0,
        totalGiftsReceived: activeLive.giftsCount || 0,
        online: true,
        lastSeen: 'Live now',
      }
    : null;

  const boostVideo = boostVideoId
    ? state.videos.find((v) => v.id === boostVideoId) || null
    : null;

  // Filter out hidden videos, banned creators, and blocked users from public feeds
  const blockedSet = new Set(currentUser.blockedUserIds || []);
  const publicVideos = state.videos.filter((v) => {
    if (v.isHidden) return false;
    if (blockedSet.has(v.creatorId)) return false;
    const creator = state.users.find((u) => u.id === v.creatorId);
    return !creator?.isBanned;
  });

  const publicUsers = state.users.filter(
    (u) => !u.isBanned && !blockedSet.has(u.id)
  );
  const publicLiveStreams = state.liveStreams.filter(
    (l) => !blockedSet.has(l.creatorId)
  );

  const enquiryCreator = enquiryCreatorId
    ? state.users.find((u) => u.id === enquiryCreatorId) || null
    : null;

  const themeClass =
    currentUser.appearanceTheme === 'purple'
      ? 'bg-[#0B0418]'
      : currentUser.appearanceTheme === 'amoled'
      ? 'bg-black'
      : 'bg-zinc-950';

  return (
    <div className={`h-dvh w-full ${themeClass} text-white flex flex-col lg:flex-row overflow-hidden`}>
      {showSplash && <SplashScreen onFinish={() => setShowSplash(false)} />}
      <OfflineIndicator />
      {/* Desktop Left Sidebar Navigation */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-zinc-950 border-r border-zinc-900 flex-col justify-between p-4">
        <div className="space-y-6">
          {/* Brand */}
          <div className="flex items-center gap-3 px-2 pt-1">
            <img
              src={SPARK_LOGO}
              alt="SPARK"
              className="h-10 w-10 rounded-[10px] object-cover scale-[1.03]"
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
                { id: 'discover', label: 'Explore', icon: Compass },
                { id: 'create', label: '+ Create / Live', icon: Plus },
                { id: 'chat', label: 'Inbox', icon: MessageCircle, badge: unreadChatsCount },
                { id: 'profile', label: 'Me', icon: UserIcon },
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
                      setPlusUploadError(null);
                      setShowPlusChooser(true);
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

            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowAdminDashboard(true)}
                className="w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium text-[#C4B5FD] bg-[#7C3AED]/15 hover:bg-[#7C3AED]/25 border border-[#7C3AED]/30"
              >
                <ShieldCheck className="h-5 w-5 text-[#A78BFA]" />
                SPARK Admin
              </button>
            )}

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
          <UserAvatar
            src={currentUser.avatar}
            name={currentUser.name}
            email={currentUser.email}
            className="h-10 w-10 rounded-full object-cover"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-xs font-bold text-white truncate">{currentUser.name}</p>
              <VerifiedBadge
                followersCount={currentUser.followersCount}
                isVerified={currentUser.isVerified}
                size="sm"
              />
            </div>
            <p className="text-[11px] text-zinc-400 truncate">{currentUser.handle}</p>
          </div>
        </button>
      </aside>

      {/* Main Content Stage */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        {pendingUploadDraft && !backgroundUpload && activeTab !== 'create' && studioOverlay === 'none' && (
          <div className="absolute top-3 left-3 right-3 z-30 rounded-2xl bg-zinc-950/95 border border-[#FF8A00]/50 px-3.5 py-2.5 flex items-center justify-between gap-3 shadow-xl">
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">
                Interrupted upload saved: {pendingUploadDraft.title}
              </p>
              <p className="text-[11px] text-zinc-400">
                Resume posting when connection is ready
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCreateInitialMode('video');
                  setActiveTab('create');
                }}
                className="px-3 py-1.5 rounded-lg bg-[#FF8A00] text-black text-xs font-extrabold"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => {
                  clearPendingUpload();
                  setPendingUploadDraft(null);
                }}
                aria-label="Discard interrupted upload"
                className="h-7 w-7 rounded-lg bg-zinc-900 text-zinc-400 hover:text-white flex items-center justify-center"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'home' && (
          <HomeFeed
            currentUser={currentUser}
            users={publicUsers}
            videos={publicVideos}
            uploadedSounds={state.uploadedSounds || []}
            stories={state.stories.filter((s) => !blockedSet.has(s.creatorId))}
            liveStreams={publicLiveStreams}
            unreadNotificationsCount={unreadNotificationsCount}
            activeVideoId={deepLinkedVideoId}
            backgroundUpload={backgroundUpload}
            onRetryBackgroundUpload={handleRetryBackgroundUpload}
            onDismissBackgroundUpload={handleDismissBackgroundUpload}
            pinnedPostedVideoSignal={pinnedPostedVideoSignal}
            onToggleLike={handleToggleLike}
            onToggleSave={handleToggleSaveVideo}
            onAddComment={handleAddComment}
            onDeleteComment={handleDeleteComment}
            onEditVideo={handleEditVideo}
            onDeleteOwnVideo={handleDeleteOwnVideo}
            onTrackVideoView={handleTrackVideoView}
            onBlockUser={handleToggleBlockUser}
            onShareVideo={handleShareVideo}
            onToggleFollow={handleToggleFollow}
            onHireCreator={handleOpenBusinessTab}
            onOpenProfile={(creatorId) => {
              setProfileModalTab('profile');
              setProfileModalUserId(creatorId);
            }}
            onJoinLive={(liveId) => setActiveLiveId(liveId)}
            onStartLive={handleStartLive}
            onOpenBoost={(videoId) => setBoostVideoId(videoId)}
            onOpenNotifications={() => setShowNotifications(true)}
            onHashtagClick={(tag) => {
              setDiscoverInitialQuery(tag);
              setActiveTab('discover');
            }}
            onDeleteStory={handleDeleteStory}
            onOpenCamera={() => {
              setDuetTargetVideo(null);
              setPostInitialStep('edit');
              setStudioOverlay('camera');
            }}
            onReportVideo={(videoId, reason) =>
              handleSubmitReport({ targetType: 'video', targetId: videoId, reason })
            }
            onSendVideoToFriend={handleSendVideoToFriend}
            onRepostVideo={handleRepostVideo}
            onAddVideoToStory={handleAddVideoToStory}
            onStartDuet={handleStartDuet}
            onDownloadVideo={handleDownloadVideo}
            onOpenMe={() => setActiveTab('profile')}
            onOpenDiscoverSearch={(q) => {
              setDiscoverInitialQuery(q);
              setActiveTab('discover');
            }}
            onAnalyticsEvent={handleAnalyticsEvent}
            videosLoading={videosLoading}
            videosError={videosError}
            onRetryLoadVideos={() => void loadRemoteVideosFromSupabase(currentUser.id)}
            dataSaver={dataSaver}
            tapToPlayVideos={tapToPlayVideos}
            isSplashVisible={showSplash}
          />
        )}

        {activeTab === 'discover' && (
          <DiscoverView
            currentUser={currentUser}
            users={publicUsers}
            videos={publicVideos}
            liveStreams={publicLiveStreams}
            initialSearch={discoverInitialQuery}
            onJoinLive={(liveId) => setActiveLiveId(liveId)}
            onOpenProfile={(userId) => {
              setProfileModalTab('profile');
              setProfileModalUserId(userId);
            }}
            onHireCreator={handleOpenBusinessTab}
            onSendEnquiry={(userId) => setEnquiryCreatorId(userId)}
            onSelectVideo={(videoId) => {
              if (videoId) setDeepLinkedVideoId(videoId);
              setActiveTab('home');
            }}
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
            dataSaver={dataSaver}
          />
        )}

        {activeTab === 'create' && studioOverlay === 'none' && (
          <CreateView
            currentUser={currentUser}
            userVideos={publicVideos.filter((v) => v.creatorId === currentUser.id)}
            initialMode={createInitialMode}
            initialSoundId={createInitialSoundId}
            remixSource={remixDraft?.source || null}
            remixType={remixDraft?.type || null}
            remixCreatorName={remixDraft ? state.users.find((user) => user.id === remixDraft.source.creatorId)?.name : undefined}
            onPostVideo={handlePostVideo}
            onStartLive={handleStartLive}
            dataSaver={dataSaver}
          />
        )}

        {activeTab === 'chat' && (
          <ChatView
            currentUser={currentUser}
            users={publicUsers}
            allUsers={state.users}
            chats={state.chats}
            enquiries={state.enquiries || []}
            notifications={state.notifications}
            activeThreadId={activeThreadId}
            typingThreadId={typingThreadId}
            onSelectThread={handleSelectThread}
            onSendMessage={handleSendMessage}
            onEditMessage={handleEditMessage}
            onDeleteMessage={handleDeleteMessage}
            onToggleReaction={handleToggleReaction}
            onToggleBlockUser={handleToggleBlockUser}
            onReportMessage={handleReportMessage}
            onUpdateNotificationPrefs={handleUpdateNotificationPrefs}
            onSendBookingQuote={handleSendBookingQuote}
            onUpdateQuoteStatus={handleUpdateBookingQuoteStatus}
            onReplyEnquiry={handleReplyEnquiry}
            onUpdateEnquiryStatus={handleUpdateEnquiryStatus}
            onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
            onClickNotification={handleClickNotification}
            onOpenProfile={(userId) => {
              setProfileModalTab('profile');
              setProfileModalUserId(userId);
            }}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            currentUser={currentUser}
            videos={publicVideos}
            allUsers={state.users}
            cashOuts={state.cashOuts.filter((c) => c.userId === currentUser.id)}
            enquiries={state.enquiries || []}
            paymentReceipts={state.paymentReceipts || []}
            isAdmin={isAdmin}
            adminEmail={state.adminEmail}
            activeSubTab={profileSubTab}
            onChangeSubTab={setProfileSubTab}
            onOpenWallet={() => setShowWallet(true)}
            onOpenAdminDashboard={() => setShowAdminDashboard(true)}
            onAdminLogin={handleAdminLogin}
            onAdminClaim={handleAdminClaim}
            onAdminLogout={handleAdminLogout}
            onOpenBoost={(videoId) => setBoostVideoId(videoId)}
            onEditVideo={handleEditVideo}
            onDeleteOwnVideo={handleDeleteOwnVideo}
            onToggleBlockUser={handleToggleBlockUser}
            onToggleFollow={handleToggleFollow}
            onOpenCreatorProfile={(userId) => {
              setProfileModalTab('profile');
              setProfileModalUserId(userId);
            }}
            onUpdateProfile={handleUpdateProfile}
            onChangePassword={handleChangePassword}
            onDeleteAccount={handleDeleteAccount}
            onCashOut={handleCashOut}
            onLogout={handleLogout}
            onWatchVideos={(videoId) => {
              if (videoId) setDeepLinkedVideoId(videoId);
              setActiveTab('home');
            }}
            videosLoading={videosLoading}
            videosError={videosError}
            onRetryLoadVideos={() => void loadRemoteVideosFromSupabase(currentUser.id)}
            onOpenAddVideoUrl={() => {
              setPlusUploadError(null);
              setPasteError(null);
              setShowAddUrlForm(true);
              setShowPlusChooser(true);
            }}
            dataSaver={dataSaver}
            tapToPlayVideos={tapToPlayVideos}
            onToggleDataSaver={() =>
              setState((prev) => ({
                ...prev,
                dataSaver: !(prev.dataSaver ?? true),
              }))
            }
            onToggleTapToPlay={() =>
              setState((prev) => ({
                ...prev,
                tapToPlayVideos: !prev.tapToPlayVideos,
              }))
            }
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation with 5 Tabs (Home, Explore, Create, Inbox, Me) */}
      <nav className="lg:hidden h-[64px] shrink-0 bg-zinc-950/95 backdrop-blur-md border-t border-zinc-900 grid grid-cols-5 items-center px-1 z-40">
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          aria-label="Home"
          className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'home' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Home className={`h-6 w-6 ${activeTab === 'home' ? 'text-white fill-white/15' : ''}`} />
          <span className="text-[10px] font-semibold">Home</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('discover')}
          aria-label="Explore"
          className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'discover' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Compass className={`h-6 w-6 ${activeTab === 'discover' ? 'text-white' : ''}`} />
          <span className="text-[10px] font-semibold">Explore</span>
        </button>

        {/* Big TikTok-style + Button */}
        <button
          type="button"
          onClick={() => {
            setPlusUploadError(null);
            setPasteError(null);
            setShowAddUrlForm(false);
            setShowPlusChooser(true);
          }}
          aria-label="Upload or Record Video"
          className="min-h-[50px] flex items-center justify-center"
        >
          <div className="relative h-9 w-13 flex items-center justify-center active:scale-95 transition-transform">
            <span className="absolute left-0 inset-y-0 w-9 rounded-xl bg-cyan-400" />
            <span className="absolute right-0 inset-y-0 w-9 rounded-xl bg-[#7C3AED]" />
            <span className="relative h-9 w-11 rounded-xl bg-white text-black flex items-center justify-center shadow-lg">
              <Plus className="h-6 w-6 stroke-[2.8]" />
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('chat')}
          aria-label="Inbox"
          className={`relative min-h-[50px] flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'chat' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <div className="relative">
            <MessageCircle className={`h-6 w-6 ${activeTab === 'chat' ? 'text-white' : ''}`} />
            {unreadChatsCount > 0 && (
              <span className="absolute -top-1.5 -right-2 h-4 min-w-[16px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                {unreadChatsCount}
              </span>
            )}
          </div>
          <span className="text-[10px] font-semibold">Inbox</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          aria-label="Me"
          className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 ${
            activeTab === 'profile' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <UserAvatar
            src={currentUser.avatar}
            name={currentUser.name}
            email={currentUser.email}
            className={`h-6 w-6 rounded-full object-cover ${
              activeTab === 'profile' ? 'ring-2 ring-white' : 'opacity-85'
            }`}
          />
          <span className="text-[10px] font-bold">Me</span>
        </button>
      </nav>

      {/* Modals & Overlays */}
      {modalCreator && (
        <CreatorProfileModal
          creator={modalCreator}
          currentUser={currentUser}
          videos={publicVideos}
          reviews={state.reviews}
          enquiries={state.enquiries || []}
          chats={state.chats}
          activeLive={modalCreatorLive}
          initialTab={profileModalTab}
          onClose={() => setProfileModalUserId(null)}
          onHireMe={(creatorId) => openChatWithUser(creatorId, true)}
          onSendEnquiry={(creatorId) => {
            setProfileModalUserId(null);
            setEnquiryCreatorId(creatorId);
          }}
          onOpenChat={(creatorId) => openChatWithUser(creatorId, false)}
          onToggleFollow={handleToggleFollow}
          onToggleBlockUser={handleToggleBlockUser}
          onJoinLive={(liveId) => {
            setProfileModalUserId(null);
            setActiveLiveId(liveId);
          }}
          onSelectVideo={(videoId) => {
            setProfileModalUserId(null);
            if (videoId) setDeepLinkedVideoId(videoId);
            setActiveTab('home');
          }}
          onAddReview={handleAddCreatorReview}
          onReportCreator={(creatorId, reason) =>
            handleSubmitReport({ targetType: 'user', targetId: creatorId, reason })
          }
          dataSaver={dataSaver}
        />
      )}

      {enquiryCreator && (
        <EnquiryModal
          creator={enquiryCreator}
          onClose={() => setEnquiryCreatorId(null)}
          onSubmit={handleSubmitEnquiry}
        />
      )}

      {activeLive && activeLiveCreator && (
        <LiveStreamView
          stream={activeLive}
          creator={activeLiveCreator}
          currentUser={currentUser}
          users={publicUsers}
          userVideos={publicVideos.filter((v) => v.creatorId === currentUser.id)}
          paymentReceipts={state.paymentReceipts || []}
          isHost={activeLive.creatorId === currentUser.id}
          onClose={() => setActiveLiveId(null)}
          onEndLive={handleEndLive}
          onSendHeart={handleLiveHeart}
          onSendComment={handleLiveComment}
          onPinComment={handlePinLiveComment}
          onInviteGuest={handleInviteLiveGuest}
          onToggleMuteGuest={handleToggleMuteLiveGuest}
          onRemoveGuest={handleRemoveLiveGuest}
          onSetGuestSpeaking={handleSetLiveGuestSpeaking}
          onSendGift={handleSendGiftToLive}
          onToggleFollow={handleToggleFollow}
          onUpdateLiveVideo={handleUpdateLiveVideo}
          onPaymentReceiptConfirmed={handlePaymentReceiptConfirmed}
          onOpenWallet={() => setShowWallet(true)}
          dataSaver={dataSaver}
        />
      )}

      {showWallet && (
        <WalletModal
          currentUser={currentUser}
          paymentReceipts={state.paymentReceipts || []}
          onClose={() => setShowWallet(false)}
          onBuyCoins={handleBuyCoins}
          onPaymentReceiptConfirmed={handlePaymentReceiptConfirmed}
        />
      )}

      {showNotifications && (
        <NotificationsModal
          notifications={state.notifications}
          notificationPrefs={currentUser.notificationPrefs}
          onClose={() => setShowNotifications(false)}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onClickNotification={handleClickNotification}
        />
      )}

      {showAdminDashboard && isAdmin && (
        <AdminDashboardModal
          adminEmail={state.adminEmail || ADMIN_ALLOWED_EMAILS[0]}
          currentUserId={currentUser.id}
          country={currentUser.country}
          users={state.users}
          videos={state.videos}
          cashOuts={state.cashOuts}
          giftTransactions={state.giftTransactions}
          coinPurchases={state.coinPurchases}
          liveStreams={state.liveStreams}
          reports={state.reports}
          paymentReceipts={state.paymentReceipts || []}
          enquiries={state.enquiries || []}
          onClose={() => setShowAdminDashboard(false)}
          onAdminLogout={handleAdminLogout}
          onToggleBanUser={handleToggleBanUser}
          onToggleVerifyUser={handleToggleVerifyUser}
          onDeleteUser={handleDeleteUser}
          onToggleHideVideo={handleToggleHideVideo}
          onDeleteVideo={handleDeleteVideo}
          onApproveCashOut={handleApproveCashOut}
          onRejectCashOut={handleRejectCashOut}
          onDeleteReportTarget={handleDeleteReportTarget}
          onIgnoreReport={handleIgnoreReport}
        />
      )}

      {boostVideo && (
        <BoostModal
          video={boostVideo}
          currentUser={currentUser}
          onClose={() => setBoostVideoId(null)}
          onActivateBoost={handleActivateBoost}
          onPaymentReceiptConfirmed={handlePaymentReceiptConfirmed}
        />
      )}

      {/* Screen 1: Full-Screen Camera / Record Studio */}
      {studioOverlay === 'camera' && (
        <CameraRecordScreen
          duetSourceVideo={duetTargetVideo}
          dataSaver={dataSaver}
          onClose={() => {
            setStudioOverlay('none');
            setDuetTargetVideo(null);
          }}
          onCaptureComplete={(payload) => {
            setCapturedMedia(payload);
            setPostInitialStep('edit');
            setStudioOverlay('edit');
          }}
          onOpenGoLive={() => {
            setStudioOverlay('none');
            setDuetTargetVideo(null);
            setCreateInitialMode('live');
            setActiveTab('create');
          }}
        />
      )}

      {/* Screen 2: Preview, Edit & Post Video Screen */}
      {studioOverlay === 'edit' && capturedMedia && (
        <PostEditScreen
          currentUser={currentUser}
          captured={capturedMedia}
          initialStep={postInitialStep}
          dataSaver={dataSaver}
          onBackToCamera={() => setStudioOverlay('camera')}
          onClose={() => {
            setStudioOverlay('none');
            setCapturedMedia(null);
            setDuetTargetVideo(null);
          }}
          onPostStory={handlePostStory}
          onPostFeed={handlePostVideo}
        />
      )}

      {/* Big + Chooser Bottom Sheet: Gallery (Videos & Photos) / Camera / Go Live */}
      <input
        ref={galleryPickerRef}
        type="file"
        accept="image/*,video/*"
        onChange={handlePlusGalleryChange}
        className="hidden"
      />
      <input
        ref={galleryVideoPickerRef}
        type="file"
        accept="video/*"
        onChange={handlePlusGalleryChange}
        className="hidden"
      />
      <input
        ref={galleryPhotoPickerRef}
        type="file"
        accept="image/*"
        onChange={handlePlusGalleryChange}
        className="hidden"
      />

      {showPlusChooser && (
        <div
          onClick={() => setShowPlusChooser(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-zinc-950 border-t sm:border border-zinc-800 p-5 pb-7 space-y-4 animate-slide-up"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-extrabold text-white">
                  Post to SPARK
                </h3>
                <p className="text-xs text-zinc-400">
                  Choose a video or photo from your phone gallery, or record live
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPlusChooser(false)}
                aria-label="Close"
                className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {plusUploadError && (
              <div className="rounded-xl bg-red-500/15 border border-red-500/40 px-3.5 py-2.5 text-xs font-semibold text-red-300">
                {plusUploadError}
              </div>
            )}

            <div className="space-y-2.5">
              <div className="rounded-2xl bg-[#7C3AED] p-2 space-y-2 shadow-lg shadow-[#7C3AED]/25">
                <button
                  type="button"
                  onClick={() => galleryPickerRef.current?.click()}
                  className="w-full min-h-[52px] px-3 rounded-xl hover:bg-white/10 text-white flex items-center gap-3.5 text-left transition-colors"
                >
                  <div className="h-10 w-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <Upload className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold">Upload from Gallery</p>
                    <p className="text-[11px] text-purple-100">
                      Open all Videos &amp; Photos from your phone gallery
                    </p>
                  </div>
                </button>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => galleryVideoPickerRef.current?.click()}
                    className="min-h-[42px] px-3 rounded-xl bg-black/25 hover:bg-black/40 border border-white/15 text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Film className="h-4 w-4 text-purple-200" />
                    Gallery Videos
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryPhotoPickerRef.current?.click()}
                    className="min-h-[42px] px-3 rounded-xl bg-black/25 hover:bg-black/40 border border-white/15 text-xs font-bold text-white flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ImageIcon className="h-4 w-4 text-purple-200" />
                    Gallery Photos
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowPlusChooser(false);
                  setDuetTargetVideo(null);
                  setPostInitialStep('edit');
                  setStudioOverlay('camera');
                }}
                className="w-full min-h-[56px] px-4 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-white flex items-center gap-3.5 text-left transition-colors"
              >
                <div className="h-10 w-10 rounded-xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center shrink-0">
                  <Camera className="h-5 w-5 text-[#A78BFA]" />
                </div>
                <div>
                  <p className="text-sm font-bold">Record Video with Camera</p>
                  <p className="text-[11px] text-zinc-400">15s, 60s, or 3m · Filters, Effects &amp; Music</p>
                </div>
              </button>

              <div className="rounded-2xl bg-zinc-900/80 border border-zinc-800 overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setPasteError(null);
                    setShowAddUrlForm((prev) => !prev);
                  }}
                  className="w-full min-h-[52px] px-4 hover:bg-zinc-800/80 text-white flex items-center gap-3.5 text-left transition-colors"
                >
                  <div className="h-9 w-9 rounded-xl bg-cyan-500/20 border border-cyan-500/40 flex items-center justify-center shrink-0">
                    <Link2 className="h-4 w-4 text-cyan-300" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">Add Video Link (URL)</p>
                    <p className="text-[11px] text-zinc-400">
                      Paste a direct video link &amp; save it to your account
                    </p>
                  </div>
                </button>

                {showAddUrlForm && (
                  <form
                    onSubmit={handleSavePastedVideo}
                    className="px-4 pb-4 pt-2 space-y-2.5 border-t border-zinc-800/80"
                  >
                    {pasteError && (
                      <div className="rounded-xl bg-red-500/15 border border-red-500/40 px-3 py-2 text-xs font-semibold text-red-300">
                        {pasteError}
                      </div>
                    )}
                    <input
                      type="text"
                      value={pasteTitle}
                      onChange={(e) => setPasteTitle(e.target.value)}
                      placeholder="Video title"
                      disabled={pasteSaving}
                      className="w-full h-10 px-3 rounded-xl bg-zinc-950 border border-zinc-700 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                    />
                    <input
                      type="url"
                      value={pasteVideoUrl}
                      onChange={(e) => setPasteVideoUrl(e.target.value)}
                      placeholder="Video URL (https://...)"
                      disabled={pasteSaving}
                      className="w-full h-10 px-3 rounded-xl bg-zinc-950 border border-zinc-700 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                    />
                    <input
                      type="url"
                      value={pasteThumbUrl}
                      onChange={(e) => setPasteThumbUrl(e.target.value)}
                      placeholder="Thumbnail URL (optional)"
                      disabled={pasteSaving}
                      className="w-full h-10 px-3 rounded-xl bg-zinc-950 border border-zinc-700 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                    />
                    <button
                      type="submit"
                      disabled={pasteSaving}
                      className="w-full h-10 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                      {pasteSaving ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Saving to Supabase...
                        </>
                      ) : (
                        'Save Video'
                      )}
                    </button>
                  </form>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowPlusChooser(false);
                  setDuetTargetVideo(null);
                  setCreateInitialMode('live');
                  setActiveTab('create');
                }}
                className="w-full min-h-[50px] px-4 rounded-2xl bg-zinc-900/70 hover:bg-zinc-800 border border-zinc-800 text-white flex items-center gap-3.5 text-left transition-colors"
              >
                <div className="h-9 w-9 rounded-xl bg-red-600/20 border border-red-500/40 flex items-center justify-center shrink-0">
                  <Radio className="h-4 w-4 text-red-400" />
                </div>
                <div>
                  <p className="text-sm font-bold">Go Live</p>
                  <p className="text-[11px] text-zinc-400">Stream live &amp; receive gifts</p>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Posted Successfully Toast */}
      {postBannerToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-full bg-emerald-600 text-white text-xs font-bold shadow-2xl flex items-center gap-2 pointer-events-none animate-slide-up">
          <CheckCircle2 className="h-4 w-4" />
          <span>{postBannerToast}</span>
        </div>
      )}

      {/* Non-blocking Floating Background Video Download Banner (0% -> 100%) */}
      {backgroundDownloads.length > 0 && (
        <div className="fixed top-[96px] left-1/2 -translate-x-1/2 lg:top-5 lg:left-auto lg:right-5 lg:translate-x-0 z-[70] w-[calc(100%-24px)] max-w-sm space-y-2 pointer-events-none">
          {backgroundDownloads.map((dl) => (
            <div
              key={dl.id}
              className="pointer-events-auto rounded-2xl bg-zinc-950/95 backdrop-blur-md border border-zinc-800 px-3.5 py-3 shadow-2xl space-y-2"
            >
              <div className="flex items-center gap-2.5">
                <div
                  className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 ${
                    dl.stage === 'complete'
                      ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-400'
                      : dl.stage === 'error'
                      ? 'bg-red-500/20 border border-red-500/40 text-red-400'
                      : 'bg-[#7C3AED]/20 border border-[#7C3AED]/40 text-[#A78BFA]'
                  }`}
                >
                  {dl.stage === 'complete' ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : dl.stage === 'error' ? (
                    <X className="h-4 w-4" />
                  ) : dl.stage === 'fetching' ? (
                    <Download className="h-4 w-4 animate-pulse" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-white truncate">
                      {dl.stage === 'complete'
                        ? 'Download Complete'
                        : dl.stage === 'error'
                        ? 'Download Failed'
                        : dl.videoTitle}
                    </p>
                    <span className="font-mono text-[11px] font-bold text-zinc-200 tabular-nums shrink-0">
                      {dl.progress}%
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {dl.stage === 'error'
                      ? dl.error || dl.message
                      : dl.stage === 'complete'
                      ? `Saved ${dl.filename || 'MP4'} to your device`
                      : dl.message}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setBackgroundDownloads((prev) => prev.filter((item) => item.id !== dl.id))
                  }
                  aria-label="Dismiss download status"
                  className="h-7 w-7 rounded-full bg-zinc-900 hover:bg-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="h-1.5 w-full rounded-full bg-zinc-900 overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 rounded-full ${
                    dl.stage === 'complete'
                      ? 'bg-emerald-500'
                      : dl.stage === 'error'
                      ? 'bg-red-500'
                      : 'bg-gradient-to-r from-[#7C3AED] to-[#A78BFA]'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, dl.progress))}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
