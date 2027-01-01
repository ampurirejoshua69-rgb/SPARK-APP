import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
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
import { App as CapacitorApp } from '@capacitor/app';
import { triggerBackgroundCloudinaryTransfer } from './lib/cloudinary';
import { isNativeCapacitor } from './lib/nativePlatform';
import { extractDeepLinkedVideoId } from './lib/shareUtils';
import {
  compressVideoTo480p,
  MAX_FEED_VIDEO_DURATION_SEC,
  MAX_STATUS_VIDEO_DURATION_SEC,
  trimAndCompressVideo,
  trimVideoToMaxDuration,
} from './lib/mediaCompression';
import {
  ResumableUploadError,
  uploadImageToServer,
  uploadVideoChunkedResumable,
} from './lib/chunkedUploader';
import {
  clearPendingUpload,
  enqueueOfflineUpload,
  getOfflineUploadQueue,
  getPendingUpload,
  loadOfflineUploadBlob,
  PendingUploadDraft,
  removeOfflineUpload,
  saveOfflineUploadBlob,
} from './lib/uploadResilience';
import {
  getNetworkConnectionInfo,
  getSavedDataSaverChoice,
  isLikelyOffline,
  loadCachedFeedSnapshot,
  NetworkConnectionInfo,
  resolveEffectiveLiteMode,
  RETRY_BACKOFF_SCHEDULE_MS,
  runWithExponentialBackoff,
  saveCachedFeedSnapshot,
  saveDataSaverChoice,
  subscribeNetworkChange,
} from './lib/liteMode';
import { stripSyntheticPhoneEmail } from './lib/phoneAuth';
import {
  api,
  getAdminToken,
  getAuthToken,
  setAdminToken,
  setAuthToken,
  sparkRealtime,
} from './lib/realtime';
import {
  blockUserInSupabase,
  broadcastLiveRoomEvent,
  createNotificationInSupabase,
  createStatusVideoInSupabase,
  createVideoCommentInSupabase,
  decryptBusinessMessageEnvelope,
  decryptInboxNotificationPreview,
  deleteBusinessMessageForEveryoneInSupabase,
  deleteLiveGuestsForLiveInSupabase,
  deleteStatusVideoInSupabase,
  deleteVideoCommentInSupabase,
  editEncryptedBusinessMessageInSupabase,
  encryptBusinessMessagePayload,
  ensureDeviceE2EKeys,
  ensureProfileRowInSupabase,
  fetchActiveStatusVideosFromSupabase,
  fetchAllProfilesFromSupabase,
  fetchBlockedUserIdsFromSupabase,
  fetchCreatorSocialStatsFromSupabase,
  fetchMyFollowingIdsFromSupabase,
  fetchNotificationPreferencesFromSupabase,
  fetchNotificationsFromSupabase,
  fetchProfileFromSupabase,
  fetchUserVideosFromSupabase,
  fetchUserWalletFromSupabase,
  fetchVideoCommentsBatchFromSupabase,
  fetchVideoCommentsFromSupabase,
  fetchVideosFromSupabaseWithStatus,
  formatChatClockTime,
  getSupabaseAuthSession,
  isSupabaseConfigured,
  isValidRemoteVideoUrl,
  loadAppState,
  loadEncryptedBusinessInboxFromSupabase,
  makeBusinessThreadId,
  mapSupabaseAuthUserToSparkUser,
  markAllNotificationsReadInSupabase,
  markNotificationReadInSupabase,
  markSupabaseInboxNotificationRead,
  MAX_VIDEO_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_MB,
  notifyFollowersInSupabase,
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
  silentlyRefreshSupabaseSession,
  subscribeToLiveRoomsRealtime,
  subscribeToNotificationsRealtime,
  subscribeToProfilesRealtime,
  subscribeToStatusVideosRealtime,
  subscribeToSupabaseBusinessRealtime,
  supabase,
  syncProfileMetadataToSupabase,
  toggleFollowUserInSupabase,
  toggleStatusVideoLikeInSupabase,
  toggleVideoCommentLikeInSupabase,
  toggleVideoLikeInSupabase,
  unblockUserInSupabase,
  updateSupabaseBusinessMessageStatus,
  uploadMediaToSupabaseStorageWithError,
  uploadSignupProfilePicture,
  upsertMessageReactionInSupabase,
  validateVideoFileForUpload,
} from './lib/supabase';
import {
  clearAllPendingSocialOps,
  clearPendingCommentOp,
  clearPendingFollowOp,
  clearPendingLikeOp,
  readPendingSocialOps,
  upsertPendingCommentOp,
  upsertPendingFollowOp,
  upsertPendingLikeOp,
} from './lib/pendingSocialOps';
import {
  clearCachedSessionUser,
  evaluateLaunchAuthState,
  hasStoredSupabaseSessionToken,
  markAppAuthCompleted,
  readCachedSessionUser,
  recordInstalledVersionIfUnset,
  writeCachedSessionUser,
} from './lib/appLaunch';
import {
  buildFallbackPersistentUser,
  persistPermanentSession,
  readPersistentAuthSnapshotSync,
} from './lib/persistentAuth';
import {
  handleSparkError,
  reportConnectionWeak,
} from './lib/friendlyErrors';
import { GiftPaymentResult } from './lib/giftPaymentService';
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
  CommentItem,
  CountryCode,
  CreatorReview,
  CropAspect,
  EnquiryAttachment,
  GiftId,
  GiftItem,
  LiveCategory,
  LiveComment,
  LiveStream,
  MediaOverlayItem,
  MessageReaction,
  NavTab,
  NotificationItem,
  NotificationPreferences,
  PaymentReceipt,
  PostSubmitResult,
  PostVideoPayload,
  PrivacySetting,
  PrivacySettings,
  StatusVideoItem,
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
  clearPendingSignupDraft,
  readPendingSignupDraft,
} from './components/AuthScreen';
import {
  isGooglePhotoUrl,
  resolveSupabaseDisplayName,
  UserAvatar,
} from './components/UserAvatar';
import { HomeFeed } from './components/HomeFeed';
import { DiscoverView } from './components/DiscoverView';
import { CreateView } from './components/CreateView';
import { CameraRecordScreen, CapturedMediaPayload } from './components/CameraRecordScreen';
import { MediaPickerModal } from './components/MediaPickerModal';
import { PostEditScreen } from './components/PostEditScreen';
import { ChatView } from './components/ChatView';
import { ProfileView } from './components/ProfileView';
import { CreatorProfileModal } from './components/CreatorProfileModal';
import { LiveStreamView } from './components/LiveStreamView';
import { WalletModal } from './components/WalletModal';
import { isNotificationAllowedByPrefs, NotificationsModal } from './components/NotificationsModal';
import { AdminDashboardModal } from './components/AdminDashboardModal';
import { BoostModal } from './components/BoostModal';
import { EnquiryModal } from './components/EnquiryModal';
import { FlutterwavePaymentResult } from './components/FlutterwavePaymentForm';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ShareFriendTarget } from './components/ShareSheetModal';
import { SharedVideoLanding } from './components/SharedVideoLanding';
import { StatusViewerModal } from './components/StatusViewerModal';
import { VerifiedBadge } from './components/VerifiedBadge';
import { BackgroundUploadStack } from './components/BackgroundUploadStack';
import { PushPromptModal } from './components/PushPromptModal';
import { NamePromptModal } from './components/NamePromptModal';
import { NotFoundPage } from './components/NotFoundPage';
import { SectionErrorBoundary } from './components/SectionErrorBoundary';
import {
  clearPendingSignupPushPrompt,
  disablePushNotificationsForUser,
  enablePushNotificationsForUser,
  hasPendingSignupPushPrompt,
  isSignupPushPromptDismissed,
  markSignupPushPromptDismissed,
} from './lib/pushNotifications';
import {
  enablePushNotifications,
  getPushPermission,
  getResolvedPushPermission,
  PushPermissionState,
} from './lib/push';
import {
  consumePendingNativeNotificationTarget,
  dispatchTikTokSystemNotification,
  getNativeNotificationPermission,
  subscribeNativeNotificationTaps,
} from './lib/tiktokNotifications';

const MAX_INLINE_MEDIA_BYTES = 12 * 1024 * 1024;
const LAST_ACCOUNT_HINT_KEY = 'spark_last_real_account_v1';
const ACTIVE_TAB_STORAGE_KEY = 'spark_active_tab_v1';
const NAME_PROMPT_DISMISSED_PREFIX = 'spark_name_prompt_dismissed_v1:';
const VALID_NAV_TABS: NavTab[] = ['home', 'discover', 'create', 'chat', 'profile'];

function isKnownAppRoute(pathname: string): boolean {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/index.html' || clean === '/notifications') {
    return true;
  }
  return /^\/(?:video|v)\/[^/]+$/i.test(clean);
}

function readStoredActiveTab(): NavTab {
  if (typeof window === 'undefined') return 'home';
  try {
    const raw = window.localStorage.getItem(ACTIVE_TAB_STORAGE_KEY) as NavTab | null;
    if (raw && VALID_NAV_TABS.includes(raw)) return raw;
  } catch {
    // Ignore storage errors
  }
  return 'home';
}

function isNamePromptDismissed(userId: string): boolean {
  if (typeof window === 'undefined' || !userId) return true;
  try {
    return window.localStorage.getItem(`${NAME_PROMPT_DISMISSED_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

function markNamePromptDismissed(userId: string): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    window.localStorage.setItem(`${NAME_PROMPT_DISMISSED_PREFIX}${userId}`, '1');
  } catch {
    // Ignore storage errors
  }
}

function needsDisplayNamePrompt(user: User): boolean {
  const name = (user.name || '').trim();
  if (name.length < 2) return true;
  const lower = name.toLowerCase();
  if (user.email && lower === user.email.trim().toLowerCase()) return true;
  if (user.phone && lower === user.phone.trim().toLowerCase()) return true;
  if (lower === 'user' || lower === 'creator' || lower === 'spark creator') return true;
  return false;
}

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
  const initialPersistentSnapRef = useRef(readPersistentAuthSnapshotSync());
  const [authHydrating, setAuthHydrating] = useState(
    () => !initialPersistentSnapRef.current.hasSignedUp
  );
  const [state, setState] = useState<AppState>(() => {
    const local = loadAppState();
    const localUsers = Array.isArray(local?.users) ? local.users : [];
    const localVideos = Array.isArray(local?.videos) ? local.videos : [];
    const cachedFeed = loadCachedFeedSnapshot();
    const mergedVideos =
      cachedFeed.length > 0 && localVideos.length === 0
        ? cachedFeed
        : cachedFeed.length > localVideos.length
        ? cachedFeed
        : localVideos;
    const snap = initialPersistentSnapRef.current;
    const hasPersistedSession =
      snap.hasSignedUp || Boolean(getAuthToken());
    const cachedUser = hasPersistedSession ? (snap.cachedUser || readCachedSessionUser()) : null;
    const restoredUserId = hasPersistedSession
      ? snap.userId || cachedUser?.id || (local.currentUserId !== 'user-demo' ? local.currentUserId : null)
      : null;
    const savedHint = readSavedAccountHint();
    const fallbackPersistentUser =
      restoredUserId &&
      !cachedUser &&
      !localUsers.some((u) => u?.id === restoredUserId)
        ? buildFallbackPersistentUser(restoredUserId, savedHint?.name, savedHint?.phone)
        : null;
    const restoredUsers =
      cachedUser && !localUsers.some((u) => u?.id === cachedUser.id)
        ? [cachedUser, ...localUsers]
        : fallbackPersistentUser
        ? [fallbackPersistentUser, ...localUsers]
        : localUsers;
    return {
      ...local,
      users: restoredUsers,
      videos: mergedVideos,
      currentUserId: restoredUserId,
      adminEmail: getAdminToken() ? local.adminEmail : null,
    };
  });
  const [isUnknownRoute, setIsUnknownRoute] = useState(
    () => typeof window !== 'undefined' && !isKnownAppRoute(window.location.pathname)
  );
  const [activeTab, setActiveTab] = useState<NavTab>(() => readStoredActiveTab());
  const [profileSubTab, setProfileSubTab] = useState<'videos' | 'saved' | 'business' | 'earnings'>('videos');
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [typingThreadId, setTypingThreadId] = useState<string | null>(null);
  const [profileModalUserId, setProfileModalUserId] = useState<string | null>(null);
  const [profileModalTab, setProfileModalTab] = useState<'profile' | 'business'>('profile');
  const [activeLiveId, setActiveLiveId] = useState<string | null>(null);
  const activeLiveIdRef = useRef<string | null>(null);
  activeLiveIdRef.current = activeLiveId;
  const [showWallet, setShowWallet] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showPushPrompt, setShowPushPrompt] = useState(false);
  const [showNamePrompt, setShowNamePrompt] = useState(false);
  const [needsCountryOnboarding, setNeedsCountryOnboarding] = useState(false);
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
  const [cameraInitialTray, setCameraInitialTray] = useState<'none' | 'effects'>('none');
  const [postInitialStep, setPostInitialStep] = useState<'edit' | 'post'>('edit');
  const [showPlusChooser, setShowPlusChooser] = useState(false);
  const [showAddUrlForm, setShowAddUrlForm] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteVideoUrl, setPasteVideoUrl] = useState('');
  const [pasteThumbUrl, setPasteThumbUrl] = useState('');
  const [pasteSaving, setPasteSaving] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [videosLoading, setVideosLoading] = useState(false);
  const [videosError, setVideosError] = useState<string | null>(null);
  const [networkInfo, setNetworkInfo] = useState<NetworkConnectionInfo>(() =>
    getNetworkConnectionInfo()
  );
  const [manualDataSaverChoice, setManualDataSaverChoice] = useState<boolean | null>(() =>
    getSavedDataSaverChoice()
  );
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [statusVideos, setStatusVideos] = useState<StatusVideoItem[]>([]);
  const [statusViewerUserId, setStatusViewerUserId] = useState<string | null>(null);
  const [postBannerToast, setPostBannerToast] = useState<string | null>(null);
  const [pushPermission, setPushPermission] = useState<PushPermissionState>(() =>
    getPushPermission()
  );
  const [pushEnabling, setPushEnabling] = useState(false);
  const [pushToast, setPushToast] = useState<{
    type: 'ok';
    message: string;
  } | null>(null);
  const [backgroundUploads, setBackgroundUploads] = useState<BackgroundUploadJob[]>([]);
  const [pinnedPostedVideoSignal, setPinnedPostedVideoSignal] = useState<{
    videoId: string;
    nonce: number;
  } | null>(null);
  const [openCommentsSignal, setOpenCommentsSignal] = useState<{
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
  const [capturedBatch, setCapturedBatch] = useState<CapturedMediaPayload[] | undefined>(undefined);
  const [duetTargetVideo, setDuetTargetVideo] = useState<{
    video: VideoPost;
    creatorHandle: string;
  } | null>(null);
  const activeDownloadVideoIdsRef = useRef<Set<string>>(new Set());
  const activeUploadIdsRef = useRef<Set<string>>(new Set());
  const pausedUploadIdsRef = useRef<Set<string>>(new Set());
  const uploadAbortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const uploadCompleteTimersRef = useRef<Map<string, number>>(new Map());
  const typingClearTimerRef = useRef<number | null>(null);
  const activeThreadIdRef = useRef<string | null>(null);
  const activeTabRef = useRef<NavTab>('home');
  const currentUserIdRef = useRef<string | null>(null);
  const installedVersionRef = useRef<string>('');
  const explicitSignOutRef = useRef<boolean>(false);
  const sessionRefreshRetryTimerRef = useRef<number | null>(null);
  const sessionRefreshAttemptRef = useRef<number>(0);
  const persistentRefreshTokenRef = useRef<string | null>(
    initialPersistentSnapRef.current.refreshToken
  );
  const hasSignedUpPersistentRef = useRef<boolean>(
    initialPersistentSnapRef.current.hasSignedUp
  );
  const usersRef = useRef<User[]>([]);
  const videosRef = useRef<VideoPost[]>([]);
  const videosCountRef = useRef<number>(0);
  const backgroundUploadsRef = useRef<BackgroundUploadJob[]>([]);
  const dataSaverRef = useRef<boolean>(false);
  const sessionLoggedRef = useRef(false);
  const walletSyncedRef = useRef<{
    userId: string;
    coins: number;
    earnedCoins: number;
    totalCoinsGifted: number;
  } | null>(null);
  activeThreadIdRef.current = activeThreadId;
  activeTabRef.current = activeTab;
  currentUserIdRef.current = state.currentUserId;
  usersRef.current = Array.isArray(state.users) ? state.users : [];
  videosRef.current = Array.isArray(state.videos) ? state.videos : [];
  videosCountRef.current = videosRef.current.length;
  backgroundUploadsRef.current = backgroundUploads;

  useEffect(() => {
    return () => {
      uploadCompleteTimersRef.current.forEach((timerId) => {
        window.clearTimeout(timerId);
      });
      uploadCompleteTimersRef.current.clear();
    };
  }, []);

  useEffect(() => {
    if (authHydrating && !state.currentUserId) return;
    saveAppState(state);
    if (Array.isArray(state.videos) && state.videos.length > 0) {
      saveCachedFeedSnapshot(state.videos);
    }
  }, [state, authHydrating]);

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab);
    } catch {
      // Ignore storage errors
    }
  }, [activeTab]);

  useEffect(() => {
    const handlePop = () => {
      const unknown = !isKnownAppRoute(window.location.pathname);
      setIsUnknownRoute(unknown);
      const id = extractDeepLinkedVideoId();
      setDeepLinkedVideoId(id);
      if (id) setActiveTab('home');
    };
    window.addEventListener('popstate', handlePop);

    let disposed = false;
    let urlListenerHandle: { remove: () => Promise<void> } | null = null;
    if (isNativeCapacitor()) {
      const applyNativeUrl = (url?: string | null) => {
        if (!url || disposed) return;
        const id = extractDeepLinkedVideoId(url);
        if (id) {
          setIsUnknownRoute(false);
          setDeepLinkedVideoId(id);
          setActiveTab('home');
        }
      };
      try {
        Promise.resolve(CapacitorApp.getLaunchUrl())
          .then((res) => applyNativeUrl(res?.url))
          .catch(() => {});
        Promise.resolve(
          CapacitorApp.addListener('appUrlOpen', (event) => {
            applyNativeUrl(event?.url);
          })
        )
          .then((handle) => {
            if (disposed) {
              void handle.remove().catch(() => {});
            } else {
              urlListenerHandle = handle;
            }
          })
          .catch(() => {});
      } catch {
        // Ignore native deep-link plugin errors cleanly
      }
    }

    return () => {
      disposed = true;
      window.removeEventListener('popstate', handlePop);
      if (urlListenerHandle) {
        void urlListenerHandle.remove();
      }
    };
  }, []);

  // Ensure any deep-linked shared video (/video/[id]) is hydrated if not yet in feed
  useEffect(() => {
    if (!deepLinkedVideoId) return;
    if (Array.isArray(state.videos) && state.videos.some((v) => v?.id === deepLinkedVideoId)) return;
    let cancelled = false;
    fetch(`/api/public/videos/${encodeURIComponent(deepLinkedVideoId)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { video?: VideoPost; creator?: User | null } | null) => {
        if (cancelled || !data?.video) return;
        const fetchedVideo = data.video;
        const fetchedCreator = data.creator || null;
        setState((prev) => {
          const prevUsers = Array.isArray(prev.users) ? prev.users : [];
          const prevVideos = Array.isArray(prev.videos) ? prev.videos : [];
          return {
            ...prev,
            users:
              fetchedCreator && !prevUsers.some((u) => u?.id === fetchedCreator.id)
                ? [fetchedCreator, ...prevUsers]
                : prevUsers,
            videos: prevVideos.some((v) => v?.id === fetchedVideo.id)
              ? prevVideos
              : [fetchedVideo, ...prevVideos],
          };
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [deepLinkedVideoId, state.videos]);

  const hydrateFromServer = async () => {
    try {
      const res = await api.bootstrap();
      const serverState = res?.state;
      const userToken = res?.userToken;
      if (
        !serverState ||
        typeof serverState !== 'object' ||
        !Array.isArray(serverState.users) ||
        !Array.isArray(serverState.videos)
      ) {
        return;
      }
      if (userToken && serverState.currentUserId && getAuthToken() !== userToken) {
        setAuthToken(userToken);
      } else if (
        !serverState.currentUserId &&
        getAuthToken() &&
        !hasSignedUpPersistentRef.current &&
        !hasStoredSupabaseSessionToken() &&
        !currentUserIdRef.current
      ) {
        // Only clear stale client token when there is no active persistent session
        setAuthToken(null);
      }
      const seenUserIds = new Set<string>();
      const uniqueUsers = serverState.users
        .filter((u) => {
          if (!u?.id || seenUserIds.has(u.id)) return false;
          seenUserIds.add(u.id);
          return true;
        })
        .map((u) => {
          const normalizedBase: User = {
            ...u,
            name: typeof u.name === 'string' && u.name.trim() ? u.name : 'SPARK User',
            handle: typeof u.handle === 'string' && u.handle.trim() ? u.handle : '@sparkuser',
            bio: typeof u.bio === 'string' ? u.bio : '',
            skills: Array.isArray(u.skills) ? u.skills : [],
            followersCount:
              typeof u.followersCount === 'number' && Number.isFinite(u.followersCount)
                ? u.followersCount
                : 0,
            followingIds: Array.isArray(u.followingIds) ? u.followingIds : [],
            savedVideoIds: Array.isArray(u.savedVideoIds) ? u.savedVideoIds : [],
            blockedUserIds: Array.isArray(u.blockedUserIds) ? u.blockedUserIds : [],
          };
          const synced = walletSyncedRef.current;
          if (synced && synced.userId === normalizedBase.id) {
            return {
              ...normalizedBase,
              coins: synced.coins,
              earnedCoins: synced.earnedCoins,
              totalCoinsGifted: synced.totalCoinsGifted,
            };
          }
          if (normalizedBase.id === serverState.currentUserId) {
            return {
              ...normalizedBase,
              coins: 0,
              earnedCoins: 0,
              totalCoinsGifted: 0,
            };
          }
          return normalizedBase;
        });
      const seenVideoIds = new Set<string>();
      const uniqueVideos = serverState.videos
        .filter((v) => {
          if (!v?.id || seenVideoIds.has(v.id)) return false;
          seenVideoIds.add(v.id);
          return true;
        })
        .map((v) => ({
          ...v,
          title: typeof v.title === 'string' ? v.title : '',
          caption: typeof v.caption === 'string' ? v.caption : '',
          category: (typeof v.category === 'string' && v.category ? v.category : 'Entertainment') as VideoPost['category'],
          soundName: typeof v.soundName === 'string' ? v.soundName : 'Original sound',
          hashtags: Array.isArray(v.hashtags) ? v.hashtags : [],
          comments: Array.isArray(v.comments) ? v.comments : [],
          likesCount:
            typeof v.likesCount === 'number' && Number.isFinite(v.likesCount) ? v.likesCount : 0,
          viewsCount:
            typeof v.viewsCount === 'number' && Number.isFinite(v.viewsCount) ? v.viewsCount : 0,
          sharesCount:
            typeof v.sharesCount === 'number' && Number.isFinite(v.sharesCount) ? v.sharesCount : 0,
          repostedByIds: Array.isArray(v.repostedByIds) ? v.repostedByIds : [],
        }));
      setState((prev) => {
        const mergedById = new Map<string, VideoPost>();
        for (const v of Array.isArray(prev.videos) ? prev.videos : []) {
          if (v?.id) mergedById.set(v.id, v);
        }
        for (const v of uniqueVideos) {
          if (!mergedById.has(v.id)) {
            mergedById.set(v.id, v);
          }
        }
        const prevUsers = Array.isArray(prev.users) ? prev.users : [];
        const prevById = new Map(prevUsers.map((pu) => [pu.id, pu]));
        const mergedUsersMap = new Map<string, User>();
        for (const u of uniqueUsers) {
          const prevUser = prevById.get(u.id);
          const prevFollowing = Array.isArray(prevUser?.followingIds) ? prevUser.followingIds : [];
          mergedUsersMap.set(
            u.id,
            prevUser
              ? {
                  ...u,
                  followersCount: Math.max(u.followersCount ?? 0, prevUser.followersCount ?? 0),
                  isVerified: Boolean(u.isVerified) || Boolean(prevUser.isVerified),
                  followingIds: prevFollowing.length > 0 ? prevFollowing : u.followingIds,
                }
              : u
          );
        }
        for (const prevUser of prevUsers) {
          if (!mergedUsersMap.has(prevUser.id)) {
            mergedUsersMap.set(prevUser.id, prevUser);
          }
        }
        const mergedVideos = Array.from(mergedById.values());
        saveCachedFeedSnapshot(mergedVideos);
        const preservedUserId =
          serverState.currentUserId ||
          (prev.currentUserId && prev.currentUserId !== 'user-demo'
            ? prev.currentUserId
            : null);
        return {
          ...prev,
          ...serverState,
          currentUserId: preservedUserId,
          users: Array.from(mergedUsersMap.values()),
          videos: mergedVideos,
          stories: Array.isArray(serverState.stories) ? serverState.stories : prev.stories || [],
          chats: Array.isArray(serverState.chats) ? serverState.chats : prev.chats || [],
          liveStreams: Array.isArray(serverState.liveStreams)
            ? serverState.liveStreams
            : prev.liveStreams || [],
          giftTransactions: Array.isArray(serverState.giftTransactions)
            ? serverState.giftTransactions
            : prev.giftTransactions || [],
          coinPurchases: Array.isArray(serverState.coinPurchases)
            ? serverState.coinPurchases
            : prev.coinPurchases || [],
          cashOuts: Array.isArray(serverState.cashOuts) ? serverState.cashOuts : prev.cashOuts || [],
          notifications: Array.isArray(serverState.notifications)
            ? serverState.notifications
            : prev.notifications || [],
          reviews: Array.isArray(serverState.reviews) ? serverState.reviews : prev.reviews || [],
          reports: Array.isArray(serverState.reports) ? serverState.reports : prev.reports || [],
          enquiries: Array.isArray(serverState.enquiries) ? serverState.enquiries : prev.enquiries || [],
          paymentReceipts: Array.isArray(serverState.paymentReceipts)
            ? serverState.paymentReceipts
            : prev.paymentReceipts || [],
          analyticsEvents: Array.isArray(serverState.analyticsEvents)
            ? serverState.analyticsEvents
            : prev.analyticsEvents || [],
          uploadedSounds: Array.isArray(serverState.uploadedSounds)
            ? serverState.uploadedSounds
            : prev.uploadedSounds || [],
          dataSaver:
            getSavedDataSaverChoice() ??
            prev.dataSaver ??
            serverState.dataSaver ??
            getNetworkConnectionInfo().isSlow,
          tapToPlayVideos: prev.tapToPlayVideos ?? serverState.tapToPlayVideos ?? false,
        };
      });
      if (serverState.currentUserId && serverState.currentUserId !== 'user-demo') {
        void loadSupabaseProfilesAndFollows(serverState.currentUserId);
      }
    } catch {
      // Offline / standalone APK fallback retains cached feed and active session
    }
  };

  const videoSyncRetryTimerRef = useRef<number | null>(null);
  const videoSyncRetryAttemptRef = useRef(0);
  const loadRemoteVideosFromSupabaseRef = useRef<(userId?: string | null) => Promise<void>>(async () => {});

  const refreshUserWallet = useCallback(async (uidOverride?: string, showToastOnError = false) => {
    const uid = uidOverride || currentUserIdRef.current;
    if (!uid || uid === 'user-demo') {
      setWalletLoading(false);
      setWalletError(null);
      return;
    }
    setWalletLoading(true);
    setWalletError(null);
    let timeoutId: number | null = null;
    try {
      const timeoutPromise = new Promise<{ wallet: null; error: string }>((resolve) => {
        timeoutId = window.setTimeout(() => {
          resolve({ wallet: null, error: 'Balance load timed out.' });
        }, 15000);
      });
      const { wallet, error } = await Promise.race([
        fetchUserWalletFromSupabase(uid),
        timeoutPromise,
      ]);
      if (error) {
        setWalletError(error);
        reportConnectionWeak('Wallet sync', error, { silent: !showToastOnError });
        return;
      }
      if (!wallet) {
        setWalletError('Unable to load balance.');
        return;
      }
      setWalletError(null);
      walletSyncedRef.current = {
        userId: uid,
        coins: wallet.coins,
        earnedCoins: wallet.earnedCoins,
        totalCoinsGifted: wallet.totalCoinsGifted,
      };
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === uid
            ? {
                ...u,
                coins: wallet.coins,
                earnedCoins: wallet.earnedCoins,
                totalCoinsGifted: wallet.totalCoinsGifted,
              }
            : u
        ),
      }));
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Unable to load balance.';
      setWalletError(errMsg);
      reportConnectionWeak('Wallet sync', err, { silent: !showToastOnError });
    } finally {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      setWalletLoading(false);
    }
  }, []);

  const handleRefreshWallet = useCallback(() => {
    if (currentUserIdRef.current) {
      void refreshUserWallet(currentUserIdRef.current, true);
    }
  }, [refreshUserWallet]);

  const flushInFlightRef = useRef(false);
  const flushPendingSocialOpsRef = useRef<(uid?: string | null) => Promise<void>>(async () => {});

  const flushPendingSocialOps = useCallback(async (uidOverride?: string | null) => {
    const uid = uidOverride || currentUserIdRef.current;
    if (!isSupabaseConfigured || !uid || uid === 'user-demo' || isLikelyOffline()) return;
    if (flushInFlightRef.current) return;
    const pending = readPendingSocialOps();
    const likeOps = Object.values(pending.likes);
    const followOps = Object.values(pending.follows);
    const commentOps = pending.comments.filter((c) => c.userId === uid);
    if (likeOps.length === 0 && followOps.length === 0 && commentOps.length === 0) return;

    flushInFlightRef.current = true;
    try {
      for (const likeOp of likeOps) {
        const res = await toggleVideoLikeInSupabase(likeOp.videoId, {
          desiredLiked: likeOp.liked,
          fallbackLikesCount: likeOp.likesCount,
          creatorId: likeOp.creatorId,
          category: likeOp.category,
          hashtags: likeOp.hashtags,
          soundId: likeOp.soundId,
        });
        if (res.ok) {
          clearPendingLikeOp(likeOp.videoId);
          setState((prev) => {
            const nextVideos = prev.videos.map((v) =>
              v.id === likeOp.videoId
                ? {
                    ...v,
                    likedByMe: typeof res.liked === 'boolean' ? res.liked : likeOp.liked,
                    likesCount:
                      typeof res.likesCount === 'number'
                        ? Math.max(res.likesCount, res.liked ? 1 : 0)
                        : v.likesCount,
                  }
                : v
            );
            saveCachedFeedSnapshot(nextVideos);
            return { ...prev, videos: nextVideos };
          });
        }
      }

      for (const followOp of followOps) {
        const res = await toggleFollowUserInSupabase(followOp.targetUserId, followOp.following);
        if (res.ok) {
          clearPendingFollowOp(followOp.targetUserId);
          setState((prev) => ({
            ...prev,
            users: prev.users.map((u) => {
              if (u.id === uid) {
                const curFollowing = Array.isArray(u.followingIds) ? u.followingIds : [];
                return {
                  ...u,
                  followingIds: res.following
                    ? Array.from(new Set([...curFollowing, followOp.targetUserId]))
                    : curFollowing.filter((id) => id !== followOp.targetUserId),
                };
              }
              if (u.id === followOp.targetUserId) {
                return {
                  ...u,
                  followersCount:
                    typeof res.followersCount === 'number' ? res.followersCount : u.followersCount,
                  isVerified:
                    typeof res.isVerified === 'boolean' ? res.isVerified : u.isVerified,
                };
              }
              return u;
            }),
          }));
        }
      }

      for (const commentOp of commentOps) {
        const res = await createVideoCommentInSupabase({
          id: commentOp.id,
          videoId: commentOp.videoId,
          userId: commentOp.userId,
          userName: commentOp.userName,
          userHandle: commentOp.userHandle,
          userAvatar: commentOp.userAvatar,
          text: commentOp.text,
          parentId: commentOp.parentId,
          replyToUserId: commentOp.replyToUserId,
          replyToUsername: commentOp.replyToUsername,
        });
        if (res.ok && res.comment) {
          clearPendingCommentOp(commentOp.id);
          const savedComment = res.comment;
          setState((prev) => ({
            ...prev,
            videos: prev.videos.map((v) => {
              if (v.id !== commentOp.videoId) return v;
              const existingComments = Array.isArray(v.comments) ? v.comments : [];
              const hasId = existingComments.some((c) => c.id === savedComment.id);
              const nextComments = hasId
                ? existingComments.map((c) => (c.id === savedComment.id ? savedComment : c))
                : [...existingComments, savedComment];
              return { ...v, comments: nextComments };
            }),
          }));
        }
      }
    } finally {
      flushInFlightRef.current = false;
    }
  }, []);

  flushPendingSocialOpsRef.current = flushPendingSocialOps;

  const loadRemoteVideosFromSupabase = useCallback(async (userId?: string | null) => {
    if (!isSupabaseConfigured) return;
    if (videoSyncRetryTimerRef.current !== null) {
      window.clearTimeout(videoSyncRetryTimerRef.current);
      videoSyncRetryTimerRef.current = null;
    }

    const viewerId = userId ?? currentUserIdRef.current;
    const hasCachedVideos = () =>
      videosCountRef.current > 0 || loadCachedFeedSnapshot().length > 0;

    // Keep cached videos playable immediately, or show the normal loading skeleton while retrying silently.
    setVideosError(null);
    setVideosLoading(!hasCachedVideos());
    let syncFailed = false;
    try {
      const fetchOnceWithTimeout = async () => {
        let timeoutId: number | null = null;
        try {
          const timeoutPromise = new Promise<never>((_, reject) => {
            timeoutId = window.setTimeout(() => {
              reject(new Error('Feed request timed out after 25s'));
            }, 25_000);
          });
          const result = await Promise.race([
            Promise.all([
              fetchVideosFromSupabaseWithStatus(60, undefined, viewerId),
              viewerId
                ? fetchUserVideosFromSupabase(viewerId, 100)
                : Promise.resolve({ videos: [], error: null }),
            ]),
            timeoutPromise,
          ]);
          const [feedRes, userRes] = result;
          if (feedRes.error && feedRes.videos.length === 0) {
            throw new Error(feedRes.error);
          }
          if (userRes.error) {
            console.warn('[SPARK Video Sync] Secondary user videos query skipped:', userRes.error);
          }
          return result;
        } finally {
          if (timeoutId !== null) window.clearTimeout(timeoutId);
        }
      };

      const [feedRes, userRes] = await runWithExponentialBackoff(fetchOnceWithTimeout, {
        maxRetries: RETRY_BACKOFF_SCHEDULE_MS.length,
        delaysMs: RETRY_BACKOFF_SCHEDULE_MS,
        onRetry: (attempt) => {
          console.warn(
            `[SPARK Video Sync] Retrying feed fetch (${attempt}/${RETRY_BACKOFF_SCHEDULE_MS.length})...`
          );
        },
      });

      videoSyncRetryAttemptRef.current = 0;
      setVideosError(null);

      const mergedRemote: VideoPost[] = [];
      const seenRemoteIds = new Set<string>();
      for (const rv of [...userRes.videos, ...feedRes.videos]) {
        if (!rv?.id || seenRemoteIds.has(rv.id)) continue;
        seenRemoteIds.add(rv.id);
        mergedRemote.push(rv);
      }
      if (mergedRemote.length > 0) {
        const videoIds = mergedRemote.map((rv) => rv.id).filter(Boolean);
        let commentsByVideoId: Record<string, CommentItem[]> | null = null;
        try {
          const batchRes = await fetchVideoCommentsBatchFromSupabase(videoIds, viewerId);
          commentsByVideoId = batchRes.error ? null : batchRes.byVideoId;
        } catch {
          commentsByVideoId = null;
        }
        const pendingOps = readPendingSocialOps();
        const mergeVideoComments = (vid: string, baseComments: CommentItem[]): CommentItem[] => {
          const queued = pendingOps.comments.filter((c) => c.videoId === vid);
          if (queued.length === 0) return baseComments;
          const seenIds = new Set(baseComments.map((c) => c.id));
          const merged = [...baseComments];
          for (const q of queued) {
            if (!seenIds.has(q.id)) {
              seenIds.add(q.id);
              merged.push(q.optimisticComment);
            }
          }
          return merged;
        };

        setState((prev) => {
          const remoteById = new Map(mergedRemote.map((rv) => [rv.id, rv]));
          const prevVideos = Array.isArray(prev.videos) ? prev.videos : [];
          const updatedExisting = prevVideos.map((ev) => {
            const rv = remoteById.get(ev.id);
            if (!rv) return ev;
            remoteById.delete(ev.id);
            const pendingLike = pendingOps.likes[ev.id];
            const resolvedLiked = pendingLike
              ? pendingLike.liked
              : Boolean(rv.likedByMe);
            const resolvedLikesCount = pendingLike
              ? Math.max(0, pendingLike.likesCount)
              : Math.max(0, rv.likesCount || 0);
            const baseComments = commentsByVideoId ? commentsByVideoId[ev.id] || [] : ev.comments;
            const mergedComments = mergeVideoComments(ev.id, baseComments);
            const dbCommentCount = commentsByVideoId
              ? mergedComments.filter((c) => !c.isDeleted).length
              : typeof rv.commentCount === 'number'
              ? rv.commentCount
              : typeof ev.commentCount === 'number'
              ? ev.commentCount
              : mergedComments.filter((c) => !c.isDeleted).length;
            return {
              ...ev,
              title: rv.title || ev.title,
              mediaUrl: rv.mediaUrl || ev.mediaUrl,
              coverUrl: rv.coverUrl || ev.coverUrl,
              creatorId: rv.creatorId || ev.creatorId,
              createdAt: rv.createdAt || ev.createdAt,
              likedByMe: resolvedLiked,
              likesCount: resolvedLikesCount,
              viewsCount: Math.max(ev.viewsCount || 0, rv.viewsCount || 0),
              comments: mergedComments,
              commentCount: Math.max(0, dbCommentCount),
            };
          });
          const freshRemote = Array.from(remoteById.values()).map((rv) => {
            const pendingLike = pendingOps.likes[rv.id];
            const resolvedLiked = pendingLike
              ? pendingLike.liked
              : Boolean(rv.likedByMe);
            const resolvedLikesCount = pendingLike
              ? Math.max(0, pendingLike.likesCount)
              : Math.max(0, rv.likesCount || 0);
            const baseComments = commentsByVideoId ? commentsByVideoId[rv.id] || [] : rv.comments;
            const mergedComments = mergeVideoComments(rv.id, baseComments);
            const dbCommentCount = commentsByVideoId
              ? mergedComments.filter((c) => !c.isDeleted).length
              : typeof rv.commentCount === 'number'
              ? rv.commentCount
              : mergedComments.filter((c) => !c.isDeleted).length;
            return {
              ...rv,
              likedByMe: resolvedLiked,
              likesCount: resolvedLikesCount,
              comments: mergedComments,
              commentCount: Math.max(0, dbCommentCount),
            };
          });
          const nextVideos = [...freshRemote, ...updatedExisting];
          saveCachedFeedSnapshot(nextVideos);
          return {
            ...prev,
            videos: nextVideos,
          };
        });
      }
    } catch (err) {
      syncFailed = true;
      console.error('[SPARK Video Sync] Retrying silently in background:', err);
      // Keep cached feed visible or normal loading skeleton; never show a connection error banner.
      setVideosError(null);
    } finally {
      setVideosLoading(syncFailed && !hasCachedVideos());
      if (syncFailed && typeof window !== 'undefined') {
        const attempt = videoSyncRetryAttemptRef.current;
        videoSyncRetryAttemptRef.current = Math.min(
          RETRY_BACKOFF_SCHEDULE_MS.length - 1,
          attempt + 1
        );
        const delayMs =
          RETRY_BACKOFF_SCHEDULE_MS[Math.min(attempt, RETRY_BACKOFF_SCHEDULE_MS.length - 1)];
        videoSyncRetryTimerRef.current = window.setTimeout(() => {
          videoSyncRetryTimerRef.current = null;
          void loadRemoteVideosFromSupabaseRef.current(currentUserIdRef.current);
        }, delayMs);
      }
    }
  }, []);

  loadRemoteVideosFromSupabaseRef.current = loadRemoteVideosFromSupabase;

  const handleLoadVideoComments = useCallback(
    async (videoId: string): Promise<{ ok: boolean; error?: string }> => {
      if (!videoId) return { ok: false };
      const res = await fetchVideoCommentsFromSupabase(videoId, currentUserIdRef.current);
      if (res.error) {
        reportConnectionWeak('Load comments', res.error);
        return { ok: false };
      }
      setState((prev) => ({
        ...prev,
        videos: prev.videos.map((v) =>
          v.id === videoId
            ? {
                ...v,
                comments: res.comments,
                commentCount: res.comments.filter((c) => !c.isDeleted).length,
              }
            : v
        ),
      }));
      return { ok: true };
    },
    []
  );

  const loadSupabaseProfilesAndFollows = useCallback(async (uid?: string | null) => {
    if (!isSupabaseConfigured) return;
    if (uid) {
      const me = usersRef.current.find((u) => u.id === uid);
      if (me) {
        const safeAvatar =
          me.avatar && !isGooglePhotoUrl(me.avatar) ? me.avatar : undefined;
        await ensureProfileRowInSupabase({
          id: uid,
          name: me.name,
          avatarUrl: safeAvatar,
          country: me.country,
          phone: me.phone,
          email: stripSyntheticPhoneEmail(me.email),
        });
      }
    }
    const [profilesRes, followingRes] = await Promise.all([
      fetchAllProfilesFromSupabase(200),
      uid ? fetchMyFollowingIdsFromSupabase(uid) : Promise.resolve({ followingIds: [], error: null }),
    ]);

    if (profilesRes.error) {
      console.error('[SPARK Profiles Sync]', profilesRes.error);
    }
    if (followingRes.error) {
      console.error('[SPARK Following Sync]', followingRes.error);
    }

    if (uid) {
      const me = usersRef.current.find((u) => u.id === uid);
      const remoteMe = profilesRes.profiles.find((p) => p.id === uid);
      if (me && !needsDisplayNamePrompt(me) && (!remoteMe?.name || !remoteMe?.country)) {
        const safeAvatar =
          me.avatar && !isGooglePhotoUrl(me.avatar) ? me.avatar : undefined;
        void syncProfileMetadataToSupabase(uid, {
          ...(!remoteMe?.name ? { name: me.name.trim(), avatarUrl: safeAvatar } : {}),
          ...(!remoteMe?.country ? { country: me.country || 'Uganda' } : {}),
        });
      }
    }

    if (profilesRes.profiles.length > 0 || (uid && !followingRes.error)) {
      const pendingFollows = readPendingSocialOps().follows;
      const applyPendingFollowOverrides = (baseIds: string[]) => {
        const nextSet = new Set(baseIds);
        for (const op of Object.values(pendingFollows)) {
          if (op.following) nextSet.add(op.targetUserId);
          else nextSet.delete(op.targetUserId);
        }
        return Array.from(nextSet);
      };
      setState((prev) => {
        const profileMap = new Map(profilesRes.profiles.map((p) => [p.id!, p]));
        const nextUsers = prev.users.map((u) => {
          const remote = profileMap.get(u.id);
          profileMap.delete(u.id);
          // Display priority: profiles.avatar_url first, then initials placeholder (never Google photo for business accounts)
          let nextAvatar = u.avatar;
          if (remote) {
            if (remote.avatar) {
              nextAvatar = remote.avatar;
            } else if (u.role === 'hirer' || isGooglePhotoUrl(u.avatar)) {
              nextAvatar = isGooglePhotoUrl(u.avatar) ? '' : u.avatar;
            }
          } else if (u.role === 'hirer' && isGooglePhotoUrl(u.avatar)) {
            nextAvatar = '';
          }
          const resolvedFollowingIds =
            uid && u.id === uid && !followingRes.error
              ? applyPendingFollowOverrides(followingRes.followingIds)
              : u.followingIds;
          const patched: User = {
            ...u,
            ...(remote
              ? {
                  name: remote.name || u.name,
                  handle: remote.handle || u.handle,
                  avatar: nextAvatar,
                  country: remote.country || u.country,
                  followersCount:
                    typeof remote.followersCount === 'number'
                      ? Math.max(0, remote.followersCount)
                      : u.followersCount,
                  ...(typeof remote.followingCount === 'number'
                    ? { followingCount: remote.followingCount }
                    : {}),
                  ...(typeof remote.totalLikes === 'number'
                    ? { totalLikes: remote.totalLikes }
                    : {}),
                  isVerified:
                    typeof remote.isVerified === 'boolean'
                      ? remote.isVerified
                      : u.isVerified,
                  ...(remote.verificationBadgeColor
                    ? { verificationBadgeColor: remote.verificationBadgeColor }
                    : {}),
                }
              : {
                  avatar: nextAvatar,
                }),
            ...(uid && u.id === uid && !followingRes.error
              ? {
                  followingIds: resolvedFollowingIds,
                  followingCount:
                    typeof remote?.followingCount === 'number'
                      ? remote.followingCount
                      : resolvedFollowingIds.length,
                }
              : {}),
            ...(uid && !followingRes.error && u.id !== uid
              ? {
                  isFollowingByMe: applyPendingFollowOverrides(followingRes.followingIds).includes(u.id),
                }
              : {}),
          };
          return patched;
        });

        for (const remote of profileMap.values()) {
          if (!remote.id) continue;
          const displayName = remote.name || 'SPARK User';
          const handleSlug =
            displayName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user';
          const resolvedFollowingIds =
            uid && remote.id === uid && !followingRes.error
              ? applyPendingFollowOverrides(followingRes.followingIds)
              : [];
          nextUsers.push({
            id: remote.id,
            name: displayName,
            handle: `@${handleSlug}`,
            phone: remote.phone || '',
            email: stripSyntheticPhoneEmail(remote.email),
            role: 'creator',
            country: remote.country || 'Uganda',
            avatar: remote.avatar || '',
            bio: '',
            skills: [],
            rating: 0,
            reviewsCount: 0,
            verifiedJobsCount: 0,
            followersCount: Math.max(0, remote.followersCount ?? 0),
            ...(typeof remote.followingCount === 'number'
              ? { followingCount: remote.followingCount }
              : uid && remote.id === uid && !followingRes.error
              ? { followingCount: resolvedFollowingIds.length }
              : {}),
            ...(typeof remote.totalLikes === 'number' ? { totalLikes: remote.totalLikes } : {}),
            ...(uid && !followingRes.error && remote.id !== uid
              ? {
                  isFollowingByMe: applyPendingFollowOverrides(followingRes.followingIds).includes(
                    remote.id
                  ),
                }
              : {}),
            ...(remote.verificationBadgeColor
              ? { verificationBadgeColor: remote.verificationBadgeColor }
              : {}),
            followingIds: resolvedFollowingIds,
            savedVideoIds: [],
            coins: 0,
            earnedCoins: 0,
            diamonds: 0,
            totalGiftsReceived: 0,
            online: false,
            lastSeen: 'Recently',
            isVerified: Boolean(remote.isVerified) || (remote.followersCount ?? 0) >= 1_000_000,
          });
        }

        return { ...prev, users: nextUsers };
      });
    }
  }, []);

  const loadSupabaseStatuses = useCallback(async (uid?: string | null) => {
    if (!isSupabaseConfigured) return;
    const res = await fetchActiveStatusVideosFromSupabase(uid);
    if (res.error) {
      console.error('[SPARK Status Sync]', res.error);
      return;
    }
    setStatusVideos(res.statuses.filter((s) => s.expiresAt > Date.now()));
  }, []);

  const loadSupabaseNotifications = useCallback(async (uid?: string | null) => {
    if (!isSupabaseConfigured || !uid || uid === 'user-demo') return;
    const res = await fetchNotificationsFromSupabase(uid, 100);
    if (res.error) {
      console.error('[SPARK Notifications Sync]', res.error);
      return;
    }
    const meNow = usersRef.current.find((u) => u.id === uid);
    const blockedIds = meNow?.blockedUserIds || [];
    const recentUnreadToPush = res.notifications
      .filter((n) => {
        if (!n?.id || n.read || n.actorId === uid) return false;
        if (n.actorId && blockedIds.includes(n.actorId)) return false;
        const ts = n.createdAt ? Date.parse(n.createdAt) : 0;
        return ts > 0 && Date.now() - ts < 15 * 60 * 1000;
      })
      .slice(0, 2);

    setState((prev) => {
      const mergedById = new Map<string, NotificationItem>();
      for (const n of res.notifications) {
        if (n?.id && n.actorId !== uid) {
          mergedById.set(n.id, n);
        }
      }
      for (const existing of prev.notifications) {
        if (existing?.id && !mergedById.has(existing.id) && existing.actorId !== uid) {
          mergedById.set(existing.id, existing);
        }
      }
      const list = Array.from(mergedById.values());
      list.sort((a, b) => {
        const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
        const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
        return tb - ta;
      });
      return { ...prev, notifications: list };
    });

    for (const fresh of recentUnreadToPush) {
      void dispatchTikTokSystemNotification(fresh, {
        users: usersRef.current,
        followingIds: meNow?.followingIds || [],
        videos: videosRef.current,
        notificationPrefs: meNow?.notificationPrefs,
      });
    }
  }, []);

  // Re-fetch the signed-in user's videos, Supabase coin wallet, real follower counts, active statuses, and notifications
  useEffect(() => {
    if (!state.currentUserId || state.currentUserId === 'user-demo') return;
    const uid = state.currentUserId;
    void flushPendingSocialOpsRef.current(uid).then(() => {
      void loadRemoteVideosFromSupabase(uid);
      void loadSupabaseProfilesAndFollows(uid);
    });
    void refreshUserWallet(uid);
    void loadSupabaseStatuses(uid);
    void loadSupabaseNotifications(uid);

    const unsubNotifications = subscribeToNotificationsRealtime(uid, {
      onInsert: (incoming) => {
        if (!incoming?.id || incoming.actorId === uid) return;
        const meNow = usersRef.current.find((u) => u.id === uid);
        if (incoming.actorId && meNow?.blockedUserIds?.includes(incoming.actorId)) {
          return;
        }
        setState((prev) => {
          const me = prev.users.find((u) => u.id === uid);
          if (incoming.actorId && me?.blockedUserIds?.includes(incoming.actorId)) {
            return prev;
          }
          if (prev.notifications.some((n) => n.id === incoming.id)) {
            return prev;
          }
          return {
            ...prev,
            notifications: [incoming, ...prev.notifications],
          };
        });
        void dispatchTikTokSystemNotification(incoming, {
          users: usersRef.current,
          followingIds: meNow?.followingIds || [],
          videos: videosRef.current,
          notificationPrefs: meNow?.notificationPrefs,
        });
      },
      onUpdate: (updated) => {
        if (!updated?.id) return;
        setState((prev) => ({
          ...prev,
          notifications: prev.notifications.map((n) =>
            n.id === updated.id ? { ...n, ...updated } : n
          ),
        }));
      },
    });

    const unsubProfiles = subscribeToProfilesRealtime((remote) => {
      if (!remote.id) return;
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === remote.id
            ? {
                ...u,
                name: remote.name || u.name,
                avatar: remote.avatar || u.avatar,
                country: remote.country || u.country,
                followersCount:
                  typeof remote.followersCount === 'number'
                    ? remote.followersCount
                    : u.followersCount,
                ...(typeof remote.followingCount === 'number'
                  ? { followingCount: remote.followingCount }
                  : {}),
                ...(typeof remote.totalLikes === 'number'
                  ? { totalLikes: remote.totalLikes }
                  : {}),
                isVerified:
                  typeof remote.isVerified === 'boolean' ? remote.isVerified : u.isVerified,
                ...(remote.verificationBadgeColor
                  ? { verificationBadgeColor: remote.verificationBadgeColor }
                  : {}),
              }
            : u
        ),
      }));
    });

    const unsubStatuses = subscribeToStatusVideosRealtime(() => {
      void loadSupabaseStatuses(currentUserIdRef.current);
    });
    const expireTimer = window.setInterval(() => {
      const now = Date.now();
      setStatusVideos((prev) => {
        const active = prev.filter((s) => s.expiresAt > now);
        return active.length === prev.length ? prev : active;
      });
    }, 15_000);

    return () => {
      unsubNotifications();
      unsubProfiles();
      unsubStatuses();
      window.clearInterval(expireTimer);
    };
  }, [
    state.currentUserId,
    loadRemoteVideosFromSupabase,
    refreshUserWallet,
    loadSupabaseProfilesAndFollows,
    loadSupabaseStatuses,
    loadSupabaseNotifications,
  ]);

  // Always pull fresh DB social counts whenever viewing a creator modal or own profile
  useEffect(() => {
    const viewerId = state.currentUserId || null;
    const refreshTargetId = profileModalUserId || (activeTab === 'profile' ? viewerId : null);
    if (!isSupabaseConfigured || !refreshTargetId) return;
    let cancelled = false;
    void fetchCreatorSocialStatsFromSupabase(refreshTargetId, viewerId).then((stats) => {
      if (cancelled || !stats) return;
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => {
          if (u.id === refreshTargetId) {
            return {
              ...u,
              followersCount: stats.followersCount,
              followingCount: stats.followingCount,
              totalLikes: stats.totalLikes,
              isVerified:
                typeof stats.isVerified === 'boolean' ? stats.isVerified : u.isVerified,
              ...(stats.verificationBadgeColor
                ? { verificationBadgeColor: stats.verificationBadgeColor }
                : {}),
              ...(viewerId && viewerId !== refreshTargetId
                ? { isFollowingByMe: stats.isFollowingByMe }
                : {}),
            };
          }
          if (viewerId && u.id === viewerId && refreshTargetId !== viewerId) {
            const curFollowing = Array.isArray(u.followingIds) ? u.followingIds : [];
            const nextFollowingIds = stats.isFollowingByMe
              ? Array.from(new Set([...curFollowing, refreshTargetId]))
              : curFollowing.filter((id) => id !== refreshTargetId);
            return { ...u, followingIds: nextFollowingIds };
          }
          return u;
        }),
      }));
    });
    return () => {
      cancelled = true;
    };
  }, [profileModalUserId, activeTab, state.currentUserId]);

  // Bootstrap multi-user server state, Supabase Auth session & Supabase `videos` on mount
  useEffect(() => {
    const existingToken = getAuthToken();
    if (existingToken) {
      setAuthToken(existingToken);
    }
    let cancelled = false;
    if (isSupabaseConfigured) {
      void loadSupabaseStatuses(currentUserIdRef.current);
      void loadSupabaseProfilesAndFollows(currentUserIdRef.current);
    }

    const restoreUserIntoStateImmediately = (
      uid: string,
      cachedUser: User | null
    ) => {
      const hint = readSavedAccountHint();
      setState((prev) => {
        const existingUser = prev.users.find((u) => u.id === uid);
        const resolvedUser =
          cachedUser || existingUser || buildFallbackPersistentUser(uid, hint?.name, hint?.phone);
        const nextUsers = existingUser
          ? prev.users.map((u) => (u.id === uid ? { ...u, ...resolvedUser } : u))
          : [resolvedUser, ...prev.users];
        return {
          ...prev,
          users: nextUsers,
          currentUserId: uid,
        };
      });
    };

    const scheduleSilentTokenRefresh = (fallbackRefreshToken?: string | null) => {
      if (cancelled || typeof window === 'undefined' || !isSupabaseConfigured) return;
      if (sessionRefreshRetryTimerRef.current !== null) {
        window.clearTimeout(sessionRefreshRetryTimerRef.current);
        sessionRefreshRetryTimerRef.current = null;
      }
      const attempt = sessionRefreshAttemptRef.current;
      sessionRefreshAttemptRef.current = Math.min(
        RETRY_BACKOFF_SCHEDULE_MS.length - 1,
        attempt + 1
      );
      const delayMs =
        RETRY_BACKOFF_SCHEDULE_MS[Math.min(attempt, RETRY_BACKOFF_SCHEDULE_MS.length - 1)];
      sessionRefreshRetryTimerRef.current = window.setTimeout(() => {
        sessionRefreshRetryTimerRef.current = null;
        if (cancelled) return;
        void runBackgroundSessionSync(fallbackRefreshToken || persistentRefreshTokenRef.current);
      }, delayMs);
    };

    const runBackgroundSessionSync = async (fallbackRefreshToken?: string | null) => {
      if (cancelled || !isSupabaseConfigured) return;
      const { session, transientFailure } = await silentlyRefreshSupabaseSession(
        fallbackRefreshToken || persistentRefreshTokenRef.current
      );
      if (cancelled) return;
      if (session) {
        sessionRefreshAttemptRef.current = 0;
        if (sessionRefreshRetryTimerRef.current !== null) {
          window.clearTimeout(sessionRefreshRetryTimerRef.current);
          sessionRefreshRetryTimerRef.current = null;
        }
        hasSignedUpPersistentRef.current = true;
        if (session.refresh_token) {
          persistentRefreshTokenRef.current = session.refresh_token;
        }
        markAppAuthCompleted(installedVersionRef.current);
        await persistPermanentSession({
          hasSignedUp: true,
          userId: session.user.id,
          refreshToken: session.refresh_token || null,
          accessToken: session.access_token || null,
          session,
        });
        await applySupabaseSession(session, undefined, false);
        return;
      }

      // If refresh failed temporarily due to weak network while hasSignedUp is true,
      // stay inside the feed and keep retrying silently; never send user back to Sign Up/Log In.
      if (hasSignedUpPersistentRef.current || transientFailure) {
        scheduleSilentTokenRefresh(fallbackRefreshToken);
      }
    };

    void (async () => {
      const launch = await evaluateLaunchAuthState();
      if (cancelled) return;
      installedVersionRef.current = launch.currentVersion;
      hasSignedUpPersistentRef.current = launch.hasSignedUp;
      if (launch.refreshToken) {
        persistentRefreshTokenRef.current = launch.refreshToken;
      }

      // TikTok-style open: if hasSignedUp is true on this phone (Capacitor Preferences / localStorage),
      // restore user immediately so feed opens without waiting on network or auth check.
      if (launch.hasSignedUp) {
        if (launch.userId) {
          restoreUserIntoStateImmediately(launch.userId, launch.cachedUser);
        }
        if (!cancelled) setAuthHydrating(false);
        await runBackgroundSessionSync(launch.refreshToken);
        return;
      }

      recordInstalledVersionIfUnset(launch.currentVersion);
      if (!isSupabaseConfigured) {
        if (!cancelled) setAuthHydrating(false);
        return;
      }

      const session = await getSupabaseAuthSession();
      if (cancelled) return;
      if (session) {
        hasSignedUpPersistentRef.current = true;
        persistentRefreshTokenRef.current = session.refresh_token || null;
        markAppAuthCompleted(launch.currentVersion);
        await persistPermanentSession({
          hasSignedUp: true,
          userId: session.user.id,
          refreshToken: session.refresh_token || null,
          accessToken: session.access_token || null,
          session,
        });
        await applySupabaseSession(session, undefined, false);
      } else {
        setAuthToken(null);
        setState((prev) => ({
          ...prev,
          currentUserId: null,
        }));
      }
      if (!cancelled) setAuthHydrating(false);
    })();
    // Hydrate optional server state in parallel without blocking session restoration
    void hydrateFromServer();
    const unsubscribeSupabaseAuth = onSupabaseAuthChange((event, session) => {
      if (cancelled) return;
      if (event === 'SIGNED_IN' && session) {
        explicitSignOutRef.current = false;
        hasSignedUpPersistentRef.current = true;
        if (session.refresh_token) {
          persistentRefreshTokenRef.current = session.refresh_token;
        }
        markAppAuthCompleted(installedVersionRef.current);
        void persistPermanentSession({
          hasSignedUp: true,
          userId: session.user.id,
          refreshToken: session.refresh_token || null,
          accessToken: session.access_token || null,
          session,
        });
        void applySupabaseSession(session, undefined, true);
      } else if (event === 'TOKEN_REFRESHED' && session) {
        hasSignedUpPersistentRef.current = true;
        if (session.refresh_token) {
          persistentRefreshTokenRef.current = session.refresh_token;
        }
        markAppAuthCompleted(installedVersionRef.current);
        void persistPermanentSession({
          hasSignedUp: true,
          userId: session.user.id,
          refreshToken: session.refresh_token || null,
          accessToken: session.access_token || null,
          session,
        });
        void applySupabaseSession(session, undefined, false);
      } else if (event === 'SIGNED_OUT') {
        // Never log out an existing user automatically on transient refresh errors or updates.
        if (!explicitSignOutRef.current && hasSignedUpPersistentRef.current) {
          scheduleSilentTokenRefresh(persistentRefreshTokenRef.current);
          return;
        }
        explicitSignOutRef.current = false;
        hasSignedUpPersistentRef.current = false;
        persistentRefreshTokenRef.current = null;
        clearCachedSessionUser();
        setAuthToken(null);
        setState((prev) => ({
          ...prev,
          currentUserId: null,
        }));
      }
    });
    void loadRemoteVideosFromSupabase(null);
    const resumeWaitingUploadsRef = () => {
      const uid = currentUserIdRef.current;
      if (!uid || uid === 'user-demo' || isLikelyOffline()) {
        return;
      }
      const waitingJobs = backgroundUploadsRef.current.filter(
        (j) => j.status === 'waiting_network' && !activeUploadIdsRef.current.has(j.id)
      );
      waitingJobs.forEach((job) => {
        void handleResumeBackgroundUploadRef.current(job.id);
      });
    };
    const handleOnlineSync = () => {
      setNetworkInfo(getNetworkConnectionInfo());
      setVideosError(null);
      videoSyncRetryAttemptRef.current = 0;
      void flushPendingSocialOpsRef.current(currentUserIdRef.current).then(() => {
        void loadRemoteVideosFromSupabaseRef.current(currentUserIdRef.current);
        void loadSupabaseProfilesAndFollows(currentUserIdRef.current);
      });
      if (hasSignedUpPersistentRef.current) {
        sessionRefreshAttemptRef.current = 0;
        void runBackgroundSessionSync(persistentRefreshTokenRef.current);
      }
      if (currentUserIdRef.current && currentUserIdRef.current !== 'user-demo') {
        void refreshUserWallet(currentUserIdRef.current, false);
      }
      resumeWaitingUploadsRef();
    };
    const handleVisibilityRefresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        setNetworkInfo(getNetworkConnectionInfo());
        void flushPendingSocialOpsRef.current(currentUserIdRef.current);
        if (videosCountRef.current === 0 || videoSyncRetryTimerRef.current !== null) {
          void loadRemoteVideosFromSupabaseRef.current(currentUserIdRef.current);
        }
        if (hasSignedUpPersistentRef.current && sessionRefreshRetryTimerRef.current !== null) {
          void runBackgroundSessionSync(persistentRefreshTokenRef.current);
        }
        resumeWaitingUploadsRef();
      }
    };
    const unsubscribeNet = subscribeNetworkChange(() => {
      const nextNet = getNetworkConnectionInfo();
      setNetworkInfo(nextNet);
      if (nextNet.online) {
        void flushPendingSocialOpsRef.current(currentUserIdRef.current);
        resumeWaitingUploadsRef();
      }
    });
    window.addEventListener('online', handleOnlineSync);
    document.addEventListener('visibilitychange', handleVisibilityRefresh);
    return () => {
      cancelled = true;
      unsubscribeSupabaseAuth();
      unsubscribeNet();
      window.removeEventListener('online', handleOnlineSync);
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
      if (videoSyncRetryTimerRef.current !== null) {
        window.clearTimeout(videoSyncRetryTimerRef.current);
        videoSyncRetryTimerRef.current = null;
      }
      if (sessionRefreshRetryTimerRef.current !== null) {
        window.clearTimeout(sessionRefreshRetryTimerRef.current);
        sessionRefreshRetryTimerRef.current = null;
      }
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
            savedVideoIds: (Array.isArray(u.savedVideoIds) ? u.savedVideoIds : []).filter(
              (id) => id !== videoId
            ),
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
          videos: prev.videos.map((v) => {
            const comments = Array.isArray(v.comments) ? v.comments : [];
            return v.id === videoId && !comments.some((c) => c.id === comment.id)
              ? { ...v, comments: [...comments, comment] }
              : v;
          }),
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
              ? {
                  ...v,
                  comments: (Array.isArray(v.comments) ? v.comments : []).filter(
                    (c) => c.id !== commentId
                  ),
                }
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
        const uid = currentUserIdRef.current;
        if (notif.actorId && uid && notif.actorId === uid) return;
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
            actorId: row.sender_id,
            actorName: row.sender_name,
            actorAvatar: row.sender_avatar || undefined,
          };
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

  const dataSaver = resolveEffectiveLiteMode(manualDataSaverChoice, networkInfo);
  dataSaverRef.current = dataSaver;
  const liteBadgeLabel = null;
  const tapToPlayVideos = false;

  const currentUser =
    state.currentUserId && state.currentUserId !== 'user-demo'
      ? state.users.find((u) => u.id === state.currentUserId) || null
      : null;

  const currentBlockedUserIds = currentUser?.blockedUserIds;
  const publicVideos = useMemo(() => {
    const blocked = new Set(currentBlockedUserIds || []);
    const safeUsers = Array.isArray(state.users) ? state.users : [];
    const safeVideos = Array.isArray(state.videos) ? state.videos : [];
    const bannedIds = new Set(safeUsers.filter((u) => u && u.isBanned).map((u) => u.id));
    return safeVideos.filter(
      (v) => v && v.id && !v.isHidden && !blocked.has(v.creatorId) && !bannedIds.has(v.creatorId)
    );
  }, [state.videos, state.users, currentBlockedUserIds]);

  const publicUsers = useMemo(() => {
    const blocked = new Set(currentBlockedUserIds || []);
    const safeUsers = Array.isArray(state.users) ? state.users : [];
    return safeUsers.filter((u) => u && u.id && !u.isBanned && !blocked.has(u.id));
  }, [state.users, currentBlockedUserIds]);

  const publicLiveStreams = useMemo(() => {
    const blocked = new Set(currentBlockedUserIds || []);
    return (Array.isArray(state.liveStreams) ? state.liveStreams : []).filter(
      (l) => l && !blocked.has(l.creatorId)
    );
  }, [state.liveStreams, currentBlockedUserIds]);

  const publicStories = useMemo(() => {
    const blocked = new Set(currentBlockedUserIds || []);
    return (Array.isArray(state.stories) ? state.stories : []).filter(
      (s) => s && !blocked.has(s.creatorId)
    );
  }, [state.stories, currentBlockedUserIds]);

  const activeStatusVideos = useMemo(() => {
    const blocked = new Set(currentBlockedUserIds || []);
    const now = Date.now();
    return statusVideos.filter((s) => s.expiresAt > now && !blocked.has(s.userId));
  }, [statusVideos, currentBlockedUserIds]);

  const activeStatusUserIds = useMemo(
    () => new Set(activeStatusVideos.map((s) => s.userId)),
    [activeStatusVideos]
  );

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

  const safeNotifications = Array.isArray(state.notifications) ? state.notifications : [];
  const safeChats = Array.isArray(state.chats) ? state.chats : [];
  const unreadMessageNotifsCount =
    currentUser?.notificationPrefs?.masterEnabled === false
      ? 0
      : safeNotifications.filter((n) => n && !n.read && n.type === 'message').length;
  const unreadChatsCount = Math.max(
    safeChats.reduce((sum, c) => sum + (c?.unreadCount ?? 0), 0),
    unreadMessageNotifsCount
  );
  const unreadNotificationsCount =
    currentUser?.notificationPrefs?.masterEnabled === false
      ? 0
      : safeNotifications.filter(
          (n) =>
            n &&
            !n.read &&
            n.actorId !== currentUser?.id &&
            isNotificationAllowedByPrefs(n, currentUser?.notificationPrefs)
        ).length;

  const applySupabaseSession = async (
    session: {
      access_token: string;
      refresh_token?: string;
      user: Parameters<typeof mapSupabaseAuthUserToSparkUser>[0];
    },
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
    let resolvedMeta = metadata;
    const pendingSignupDraft = readPendingSignupDraft();
    let existingProfile: Partial<User> | null = null;

    if (
      pendingSignupDraft &&
      (pendingSignupDraft.name || pendingSignupDraft.avatarDataUrl || pendingSignupDraft.role)
    ) {
      let uploadedDraftAvatar: string | undefined;
      if (pendingSignupDraft.avatarDataUrl) {
        const up = await uploadSignupProfilePicture(
          pendingSignupDraft.avatarDataUrl,
          session.user.id
        );
        if (up) uploadedDraftAvatar = up;
      }
      const saveRes = await saveSupabaseUserProfile({
        name: pendingSignupDraft.name || supaName,
        country: pendingSignupDraft.country || 'Uganda',
        phone: pendingSignupDraft.phone || '',
        role: pendingSignupDraft.role,
        avatarUrl: uploadedDraftAvatar || undefined,
      });
      if (!saveRes.error) {
        clearPendingSignupDraft();
      }
      resolvedMeta = {
        name: pendingSignupDraft.name || undefined,
        country: pendingSignupDraft.country,
        phone: pendingSignupDraft.phone,
        role: pendingSignupDraft.role,
        ...(uploadedDraftAvatar ? { avatarUrl: uploadedDraftAvatar } : {}),
      };
    } else if (isSupabaseConfigured) {
      // Load saved public.profiles row so profiles.avatar_url and profiles.country always win over Google metadata
      existingProfile = await fetchProfileFromSupabase(session.user.id);
      const savedProfileAvatar = (existingProfile?.avatar || '').trim();
      const safeSavedAvatar =
        savedProfileAvatar && !isGooglePhotoUrl(savedProfileAvatar)
          ? savedProfileAvatar
          : '';
      const savedCountry = (existingProfile?.country || '').trim();
      const metaCountry =
        typeof (session.user.user_metadata as Record<string, unknown> | undefined)?.country ===
        'string'
          ? String((session.user.user_metadata as Record<string, unknown>).country).trim()
          : '';
      const resolvedCountry =
        savedCountry || resolvedMeta?.country || metaCountry || 'Uganda';
      if (!savedCountry && !resolvedMeta?.country && !metaCountry) {
        setNeedsCountryOnboarding(true);
      } else {
        setNeedsCountryOnboarding(false);
      }
      if (!savedCountry) {
        // Persist default/detected country into profiles.country when unknown
        void syncProfileMetadataToSupabase(session.user.id, {
          country: resolvedCountry,
        });
      }
      resolvedMeta = {
        ...resolvedMeta,
        ...(existingProfile?.name && !resolvedMeta?.name
          ? { name: existingProfile.name }
          : {}),
        ...(safeSavedAvatar && !resolvedMeta?.avatarUrl
          ? { avatarUrl: safeSavedAvatar }
          : {}),
        country: resolvedCountry,
      };
    } else {
      setNeedsCountryOnboarding(false);
    }

    try {
      const res = await api.supabaseSession(session.access_token, resolvedMeta);
      const serverState = res?.state;
      if (
        !res ||
        typeof res !== 'object' ||
        !res.token ||
        !res.user?.id ||
        !serverState ||
        typeof serverState !== 'object' ||
        !Array.isArray(serverState.users) ||
        !Array.isArray(serverState.videos)
      ) {
        throw new Error('Incomplete backend session response');
      }
      setAuthToken(res.token);
      const savedAvatar =
        (resolvedMeta?.avatarUrl && !isGooglePhotoUrl(resolvedMeta.avatarUrl)
          ? resolvedMeta.avatarUrl
          : '') ||
        (existingProfile?.avatar && !isGooglePhotoUrl(existingProfile.avatar)
          ? existingProfile.avatar
          : '');
      const sanitizedResUser: User = {
        ...res.user,
        avatar:
          savedAvatar ||
          (isGooglePhotoUrl(res.user.avatar) ? '' : res.user.avatar),
      };
      writeCachedSessionUser(sanitizedResUser);
      markAppAuthCompleted(installedVersionRef.current);
      if (session.refresh_token) {
        persistentRefreshTokenRef.current = session.refresh_token;
      }
      hasSignedUpPersistentRef.current = true;
      void persistPermanentSession({
        hasSignedUp: true,
        userId: sanitizedResUser.id,
        refreshToken: session.refresh_token || persistentRefreshTokenRef.current || null,
        accessToken: session.access_token || null,
        user: sanitizedResUser,
      });
      writeSavedAccountHint({
        ...sanitizedResUser,
        phone:
          sanitizedResUser.phone ||
          stripSyntheticPhoneEmail(sanitizedResUser.email) ||
          '',
      });
      setState((prev) => {
        const mergedById = new Map<string, VideoPost>();
        for (const v of Array.isArray(prev.videos) ? prev.videos : []) {
          if (v?.id) mergedById.set(v.id, v);
        }
        for (const v of Array.isArray(serverState.videos) ? serverState.videos : []) {
          if (v?.id && !mergedById.has(v.id)) {
            mergedById.set(v.id, v);
          }
        }
        const synced = walletSyncedRef.current;
        const sanitizedUsers = (Array.isArray(serverState.users) ? serverState.users : [])
          .filter((u): u is User => Boolean(u?.id))
          .map((u) => {
            const isMe = u.id === res.user.id;
            const nextAvatar = isMe
              ? sanitizedResUser.avatar
              : isGooglePhotoUrl(u.avatar)
                ? ''
                : u.avatar;
            if (synced && synced.userId === u.id) {
              return {
                ...u,
                avatar: nextAvatar,
                coins: synced.coins,
                earnedCoins: synced.earnedCoins,
                totalCoinsGifted: synced.totalCoinsGifted,
              };
            }
            if (isMe) {
              return {
                ...u,
                avatar: nextAvatar,
                coins: 0,
                earnedCoins: 0,
                totalCoinsGifted: 0,
              };
            }
            return { ...u, avatar: nextAvatar };
          });
        return {
          ...prev,
          ...serverState,
          users: sanitizedUsers,
          videos: Array.from(mergedById.values()),
          stories: Array.isArray(serverState.stories) ? serverState.stories : prev.stories || [],
          chats: Array.isArray(serverState.chats) ? serverState.chats : prev.chats || [],
          liveStreams: Array.isArray(serverState.liveStreams)
            ? serverState.liveStreams
            : prev.liveStreams || [],
          giftTransactions: Array.isArray(serverState.giftTransactions)
            ? serverState.giftTransactions
            : prev.giftTransactions || [],
          coinPurchases: Array.isArray(serverState.coinPurchases)
            ? serverState.coinPurchases
            : prev.coinPurchases || [],
          cashOuts: Array.isArray(serverState.cashOuts) ? serverState.cashOuts : prev.cashOuts || [],
          notifications: Array.isArray(serverState.notifications)
            ? serverState.notifications
            : prev.notifications || [],
          reviews: Array.isArray(serverState.reviews) ? serverState.reviews : prev.reviews || [],
          reports: Array.isArray(serverState.reports) ? serverState.reports : prev.reports || [],
          enquiries: Array.isArray(serverState.enquiries) ? serverState.enquiries : prev.enquiries || [],
          paymentReceipts: Array.isArray(serverState.paymentReceipts)
            ? serverState.paymentReceipts
            : prev.paymentReceipts || [],
          analyticsEvents: Array.isArray(serverState.analyticsEvents)
            ? serverState.analyticsEvents
            : prev.analyticsEvents || [],
          uploadedSounds: Array.isArray(serverState.uploadedSounds)
            ? serverState.uploadedSounds
            : prev.uploadedSounds || [],
          dataSaver:
            getSavedDataSaverChoice() ??
            prev.dataSaver ??
            getNetworkConnectionInfo().isSlow,
          tapToPlayVideos: prev.tapToPlayVideos ?? false,
        };
      });
      void refreshUserWallet(res.user.id);
      void loadSupabaseProfilesAndFollows(res.user.id);
      if (!isSignupPushPromptDismissed(res.user.id)) {
        const createdAtMs = session.user.created_at ? Date.parse(session.user.created_at) : 0;
        const isFreshSignup =
          hasPendingSignupPushPrompt() ||
          (createdAtMs > 0 && Date.now() - createdAtMs < 15 * 60 * 1000);
        if (isFreshSignup) {
          clearPendingSignupPushPrompt();
          setShowPushPrompt(true);
        }
      }
      if (redirectHome) {
        setActiveTab('home');
        setActiveThreadId(null);
        setForceAuthForDeepLink(false);
      }
      return null;
    } catch {
      // Standalone APK / offline / backend session mismatch fallback:
      // keep the verified Supabase Auth session intact instead of signing the user out.
      const mapped = mapSupabaseAuthUserToSparkUser(session.user, resolvedMeta?.country);
      if (resolvedMeta?.name?.trim()) mapped.name = resolvedMeta.name.trim();
      if (resolvedMeta?.phone?.trim()) mapped.phone = resolvedMeta.phone.trim();
      if (resolvedMeta?.role) mapped.role = resolvedMeta.role;
      if (resolvedMeta?.avatarUrl && !isGooglePhotoUrl(resolvedMeta.avatarUrl)) {
        mapped.avatar = resolvedMeta.avatarUrl;
      } else if (existingProfile?.avatar && !isGooglePhotoUrl(existingProfile.avatar)) {
        mapped.avatar = existingProfile.avatar;
      } else if (isGooglePhotoUrl(mapped.avatar)) {
        mapped.avatar = '';
      }
      writeCachedSessionUser(mapped);
      markAppAuthCompleted(installedVersionRef.current);
      if (session.refresh_token) {
        persistentRefreshTokenRef.current = session.refresh_token;
      }
      hasSignedUpPersistentRef.current = true;
      void persistPermanentSession({
        hasSignedUp: true,
        userId: session.user.id,
        refreshToken: session.refresh_token || persistentRefreshTokenRef.current || null,
        accessToken: session.access_token || null,
        user: mapped,
      });
      writeSavedAccountHint({
        ...mapped,
        phone: mapped.phone || stripSyntheticPhoneEmail(mapped.email) || '',
      });
      setState((prev) => {
        const prevUsers = Array.isArray(prev.users) ? prev.users : [];
        const existing = prevUsers.find(
          (u) =>
            u?.id === mapped.id ||
            (mapped.phone && u?.phone === mapped.phone) ||
            (mapped.email && u?.email?.toLowerCase() === mapped.email.toLowerCase())
        );
        const synced = walletSyncedRef.current;
        const resolvedUser = existing
          ? {
              ...existing,
              coins: synced && synced.userId === existing.id ? synced.coins : 0,
              earnedCoins: synced && synced.userId === existing.id ? synced.earnedCoins : 0,
              totalCoinsGifted:
                synced && synced.userId === existing.id ? synced.totalCoinsGifted : 0,
              name: resolvedMeta?.name?.trim() || mapped.name || existing.name,
              phone: resolvedMeta?.phone?.trim() || mapped.phone || existing.phone,
              email:
                stripSyntheticPhoneEmail(mapped.email) ||
                stripSyntheticPhoneEmail(existing.email),
              country: resolvedMeta?.country || existing.country,
              role: resolvedMeta?.role || existing.role,
              // Never overwrite existing saved avatar with Google photo
              avatar:
                (resolvedMeta?.avatarUrl && !isGooglePhotoUrl(resolvedMeta.avatarUrl)
                  ? resolvedMeta.avatarUrl
                  : '') ||
                (existingProfile?.avatar && !isGooglePhotoUrl(existingProfile.avatar)
                  ? existingProfile.avatar
                  : '') ||
                (existing.avatar && !isGooglePhotoUrl(existing.avatar)
                  ? existing.avatar
                  : ''),
              online: true,
              lastSeen: 'Online',
            }
          : mapped;
        return {
          ...prev,
          videos: Array.isArray(prev.videos) ? prev.videos : [],
          currentUserId: resolvedUser.id,
          users: existing
            ? prevUsers.map((u) => (u?.id === existing.id ? resolvedUser : u))
            : [resolvedUser, ...prevUsers],
        };
      });
      void refreshUserWallet(session.user.id);
      void flushPendingSocialOpsRef.current(session.user.id).then(() => {
        void loadSupabaseProfilesAndFollows(session.user.id);
        void loadRemoteVideosFromSupabaseRef.current(session.user.id);
      });
      if (!isSignupPushPromptDismissed(session.user.id)) {
        const createdAtMs = session.user.created_at ? Date.parse(session.user.created_at) : 0;
        const isFreshSignup =
          hasPendingSignupPushPrompt() ||
          (createdAtMs > 0 && Date.now() - createdAtMs < 15 * 60 * 1000);
        if (isFreshSignup) {
          clearPendingSignupPushPrompt();
          setShowPushPrompt(true);
        }
      }
      if (redirectHome) {
        setActiveTab('home');
        setActiveThreadId(null);
        setForceAuthForDeepLink(false);
      }
      return null;
    }
  };

  const handleLogout = () => {
    explicitSignOutRef.current = true;
    hasSignedUpPersistentRef.current = false;
    persistentRefreshTokenRef.current = null;
    void signOutSupabaseAuth();
    void api.logout().catch(() => {});
    clearCachedSessionUser();
    clearAllPendingSocialOps();
    setAuthToken(null);
    setAdminToken(null);
    setShowAdminDashboard(false);
    setState((prev) => ({
      ...prev,
      currentUserId: null,
      adminEmail: null,
    }));
    try {
      window.localStorage.removeItem(ACTIVE_TAB_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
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
      const bootRes = await api.bootstrap();
      const serverState = bootRes?.state;
      if (
        !serverState ||
        typeof serverState !== 'object' ||
        !Array.isArray(serverState.users) ||
        !Array.isArray(serverState.videos)
      ) {
        throw new Error('Unable to load admin state.');
      }
      setState((prev) => ({
        ...prev,
        ...serverState,
        users: serverState.users,
        videos: serverState.videos,
        stories: Array.isArray(serverState.stories) ? serverState.stories : prev.stories || [],
        chats: Array.isArray(serverState.chats) ? serverState.chats : prev.chats || [],
        liveStreams: Array.isArray(serverState.liveStreams) ? serverState.liveStreams : prev.liveStreams || [],
        giftTransactions: Array.isArray(serverState.giftTransactions) ? serverState.giftTransactions : prev.giftTransactions || [],
        coinPurchases: Array.isArray(serverState.coinPurchases) ? serverState.coinPurchases : prev.coinPurchases || [],
        cashOuts: Array.isArray(serverState.cashOuts) ? serverState.cashOuts : prev.cashOuts || [],
        notifications: Array.isArray(serverState.notifications) ? serverState.notifications : prev.notifications || [],
        reviews: Array.isArray(serverState.reviews) ? serverState.reviews : prev.reviews || [],
        reports: Array.isArray(serverState.reports) ? serverState.reports : prev.reports || [],
        enquiries: Array.isArray(serverState.enquiries) ? serverState.enquiries : prev.enquiries || [],
        paymentReceipts: Array.isArray(serverState.paymentReceipts) ? serverState.paymentReceipts : prev.paymentReceipts || [],
        analyticsEvents: Array.isArray(serverState.analyticsEvents) ? serverState.analyticsEvents : prev.analyticsEvents || [],
        uploadedSounds: Array.isArray(serverState.uploadedSounds) ? serverState.uploadedSounds : prev.uploadedSounds || [],
        adminEmail: res.adminEmail,
        dataSaver: getSavedDataSaverChoice() ?? prev.dataSaver ?? false,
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
      const bootRes = await api.bootstrap();
      const serverState = bootRes?.state;
      if (
        !serverState ||
        typeof serverState !== 'object' ||
        !Array.isArray(serverState.users) ||
        !Array.isArray(serverState.videos)
      ) {
        throw new Error('Unable to load admin state.');
      }
      setState((prev) => ({
        ...prev,
        ...serverState,
        users: serverState.users,
        videos: serverState.videos,
        stories: Array.isArray(serverState.stories) ? serverState.stories : prev.stories || [],
        chats: Array.isArray(serverState.chats) ? serverState.chats : prev.chats || [],
        liveStreams: Array.isArray(serverState.liveStreams) ? serverState.liveStreams : prev.liveStreams || [],
        giftTransactions: Array.isArray(serverState.giftTransactions) ? serverState.giftTransactions : prev.giftTransactions || [],
        coinPurchases: Array.isArray(serverState.coinPurchases) ? serverState.coinPurchases : prev.coinPurchases || [],
        cashOuts: Array.isArray(serverState.cashOuts) ? serverState.cashOuts : prev.cashOuts || [],
        notifications: Array.isArray(serverState.notifications) ? serverState.notifications : prev.notifications || [],
        reviews: Array.isArray(serverState.reviews) ? serverState.reviews : prev.reviews || [],
        reports: Array.isArray(serverState.reports) ? serverState.reports : prev.reports || [],
        enquiries: Array.isArray(serverState.enquiries) ? serverState.enquiries : prev.enquiries || [],
        paymentReceipts: Array.isArray(serverState.paymentReceipts) ? serverState.paymentReceipts : prev.paymentReceipts || [],
        analyticsEvents: Array.isArray(serverState.analyticsEvents) ? serverState.analyticsEvents : prev.analyticsEvents || [],
        uploadedSounds: Array.isArray(serverState.uploadedSounds) ? serverState.uploadedSounds : prev.uploadedSounds || [],
        adminEmail: res.adminEmail,
        dataSaver: getSavedDataSaverChoice() ?? prev.dataSaver ?? false,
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
            savedVideoIds: (Array.isArray(u.savedVideoIds) ? u.savedVideoIds : []).filter(
              (id) => id !== videoId
            ),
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
  const getActorIdentity = () => {
    const actorName =
      currentUser?.name?.trim() ||
      currentUser?.handle?.replace(/^@/, '').trim() ||
      stripSyntheticPhoneEmail(currentUser?.email)?.split('@')[0] ||
      'User';
    return {
      actorId: currentUser?.id || '',
      actorName,
      actorAvatar: currentUser?.avatar || '',
    };
  };

  const handleToggleLike = (videoId: string) => {
    if (!currentUser) return;
    const targetVideo = state.videos.find((v) => v.id === videoId);
    const wasLiked = Boolean(targetVideo?.likedByMe);
    const prevCount = Math.max(0, targetVideo?.likesCount ?? 0);
    const nextLiked = !wasLiked;
    const nextLikesCount = wasLiked ? Math.max(0, prevCount - 1) : prevCount + 1;

    setState((prev) => {
      const nextVideos = prev.videos.map((v) =>
        v.id === videoId
          ? {
              ...v,
              likedByMe: nextLiked,
              likesCount: nextLikesCount,
            }
          : v
      );
      saveCachedFeedSnapshot(nextVideos);
      return {
        ...prev,
        videos: nextVideos,
      };
    });

    upsertPendingLikeOp({
      videoId,
      liked: nextLiked,
      likesCount: nextLikesCount,
      updatedAt: Date.now(),
      creatorId: targetVideo?.creatorId,
      category: targetVideo?.category,
      hashtags: targetVideo?.hashtags,
      soundId: targetVideo?.soundId,
    });

    api.post(`/api/videos/${videoId}/like`).catch(() => {});

    void (async () => {
      const res = await toggleVideoLikeInSupabase(videoId, {
        desiredLiked: nextLiked,
        fallbackLikesCount: nextLikesCount,
        creatorId: targetVideo?.creatorId,
        category: targetVideo?.category,
        hashtags: targetVideo?.hashtags,
        soundId: targetVideo?.soundId,
      });
      if (res.ok) {
        clearPendingLikeOp(videoId);
        const authoritativeLiked = typeof res.liked === 'boolean' ? res.liked : nextLiked;
        const authoritativeCount =
          typeof res.likesCount === 'number'
            ? Math.max(0, res.likesCount)
            : nextLikesCount;
        setState((prev) => {
          const nextVideos = prev.videos.map((v) =>
            v.id === videoId
              ? {
                  ...v,
                  likedByMe: authoritativeLiked,
                  likesCount: authoritativeCount,
                }
              : v
          );
          saveCachedFeedSnapshot(nextVideos);
          return {
            ...prev,
            videos: nextVideos,
          };
        });
      } else if (!res.transient) {
        clearPendingLikeOp(videoId);
        setState((prev) => {
          const nextVideos = prev.videos.map((v) =>
            v.id === videoId
              ? {
                  ...v,
                  likedByMe: wasLiked,
                  likesCount: prevCount,
                }
              : v
          );
          saveCachedFeedSnapshot(nextVideos);
          return {
            ...prev,
            videos: nextVideos,
          };
        });
        reportConnectionWeak('Save like', res.error || 'Could not save like right now.');
      }
    })();

    if (targetVideo && nextLiked && targetVideo.creatorId !== currentUser.id) {
      const actor = getActorIdentity();
      void createNotificationInSupabase({
        userId: targetVideo.creatorId,
        actorId: actor.actorId,
        actorName: actor.actorName,
        actorAvatar: actor.actorAvatar,
        type: 'like',
        title: 'New Like',
        body: `${actor.actorName} liked your video`,
        entityType: 'video',
        entityId: videoId,
      }).then((r) => {
        if (!r.ok && r.error) console.error('[SPARK Like Notification]', r.error);
      });
    }
  };

  const handleAddComment = async (
    videoId: string,
    text: string,
    replyOptions?: {
      parentId: string;
      replyToUserId: string;
      replyToUsername: string;
      targetCommentId: string;
    }
  ): Promise<{ ok: boolean; error?: string }> => {
    const cleanText = text.trim();
    if (!currentUser) {
      return { ok: false, error: 'Please sign in to post a comment.' };
    }
    if (!cleanText) {
      return { ok: false, error: 'Comment text cannot be empty.' };
    }
    const targetVideo = state.videos.find((v) => v.id === videoId);
    const actor = getActorIdentity();
    const commentId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `cmt-${crypto.randomUUID()}`
        : `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimisticComment: CommentItem = {
      id: commentId,
      userId: currentUser.id,
      userName: actor.actorName,
      userHandle: currentUser.handle,
      userAvatar: actor.actorAvatar,
      text: cleanText,
      createdAt: 'Just now',
      createdAtIso: new Date().toISOString(),
      parentId: replyOptions?.parentId || null,
      replyToUserId: replyOptions?.replyToUserId || null,
      replyToUsername: replyOptions?.replyToUsername || null,
      likesCount: 0,
      likedByMe: false,
      isDeleted: false,
    };

    // Show the comment immediately in local state & cache snapshot so posting feels instant
    setState((prev) => {
      const nextVideos = prev.videos.map((v) => {
        const comments = Array.isArray(v.comments) ? v.comments : [];
        if (v.id !== videoId || comments.some((c) => c.id === commentId)) return v;
        const nextComments = [...comments, optimisticComment];
        return {
          ...v,
          comments: nextComments,
          commentCount: nextComments.filter((c) => !c.isDeleted).length,
        };
      });
      saveCachedFeedSnapshot(nextVideos);
      return { ...prev, videos: nextVideos };
    });

    const pendingPayload = {
      id: commentId,
      videoId,
      userId: currentUser.id,
      userName: actor.actorName,
      userHandle: currentUser.handle,
      userAvatar: actor.actorAvatar,
      text: cleanText,
      parentId: replyOptions?.parentId || null,
      replyToUserId: replyOptions?.replyToUserId || null,
      replyToUsername: replyOptions?.replyToUsername || null,
      updatedAt: Date.now(),
      optimisticComment,
    };
    upsertPendingCommentOp(pendingPayload);

    if (isLikelyOffline()) {
      return { ok: true };
    }

    const res = await createVideoCommentInSupabase({
      id: commentId,
      videoId,
      userId: currentUser.id,
      userName: actor.actorName,
      userHandle: currentUser.handle,
      userAvatar: actor.actorAvatar,
      text: cleanText,
      parentId: replyOptions?.parentId || null,
      replyToUserId: replyOptions?.replyToUserId || null,
      replyToUsername: replyOptions?.replyToUsername || null,
    });
    if (!res.ok || !res.comment) {
      if (res.transient !== false) {
        // Keep optimistic comment queued cleanly for automatic background sync
        return { ok: true };
      }
      clearPendingCommentOp(commentId);
      setState((prev) => ({
        ...prev,
        videos: prev.videos.map((v) =>
          v.id === videoId
            ? { ...v, comments: (v.comments || []).filter((c) => c.id !== commentId) }
            : v
        ),
      }));
      reportConnectionWeak('Save comment', res.error);
      return { ok: false, error: res.error };
    }

    clearPendingCommentOp(commentId);
    const savedComment = res.comment;
    setState((prev) => {
      const nextVideos = prev.videos.map((v) => {
        if (v.id !== videoId) return v;
        const comments = Array.isArray(v.comments) ? v.comments : [];
        const hasId = comments.some((c) => c.id === savedComment.id);
        const nextComments = hasId
          ? comments.map((c) => (c.id === savedComment.id ? savedComment : c))
          : [...comments, savedComment];
        return {
          ...v,
          comments: nextComments,
          commentCount: nextComments.filter((c) => !c.isDeleted).length,
        };
      });
      saveCachedFeedSnapshot(nextVideos);
      return { ...prev, videos: nextVideos };
    });

    if (replyOptions) {
      if (replyOptions.replyToUserId && replyOptions.replyToUserId !== currentUser.id) {
        void createNotificationInSupabase({
          userId: replyOptions.replyToUserId,
          actorId: actor.actorId,
          actorName: actor.actorName,
          actorAvatar: actor.actorAvatar,
          type: 'reply',
          title: 'New Reply',
          body: `${actor.actorName} replied to your comment`,
          entityType: 'video',
          entityId: videoId,
          dedupKey: savedComment.id,
        }).then((r) => {
          if (!r.ok && r.error) console.error('[SPARK Reply Notification]', r.error);
        });
      }
    } else if (targetVideo && targetVideo.creatorId !== currentUser.id) {
      const snippet = cleanText.length > 80 ? `${cleanText.slice(0, 77)}...` : cleanText;
      void createNotificationInSupabase({
        userId: targetVideo.creatorId,
        actorId: actor.actorId,
        actorName: actor.actorName,
        actorAvatar: actor.actorAvatar,
        type: 'comment',
        title: 'New Comment',
        body: `${actor.actorName} commented: ${snippet}`,
        entityType: 'video',
        entityId: videoId,
        dedupKey: savedComment.id,
      }).then((r) => {
        if (!r.ok && r.error) console.error('[SPARK Comment Notification]', r.error);
      });
    }

    return { ok: true };
  };

  const handleToggleCommentLike = async (
    videoId: string,
    commentId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) {
      return { ok: false, error: 'Please sign in to like comments.' };
    }
    const targetVideo = state.videos.find((v) => v.id === videoId);
    const targetComment = targetVideo?.comments.find((c) => c.id === commentId);
    if (!targetComment) {
      return { ok: false, error: 'Comment not found.' };
    }
    const prevLiked = Boolean(targetComment.likedByMe);
    const prevCount = Math.max(0, targetComment.likesCount || 0);
    const nextLiked = !prevLiked;
    const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

    setState((prev) => ({
      ...prev,
      videos: prev.videos.map((v) =>
        v.id === videoId
          ? {
              ...v,
              comments: (Array.isArray(v.comments) ? v.comments : []).map((c) =>
                c.id === commentId
                  ? { ...c, likedByMe: nextLiked, likesCount: nextCount }
                  : c
              ),
            }
          : v
      ),
    }));

    const res = await toggleVideoCommentLikeInSupabase(commentId);
    if (!res.ok) {
      setState((prev) => ({
        ...prev,
        videos: prev.videos.map((v) =>
          v.id === videoId
            ? {
                ...v,
                comments: (Array.isArray(v.comments) ? v.comments : []).map((c) =>
                  c.id === commentId
                    ? { ...c, likedByMe: prevLiked, likesCount: prevCount }
                    : c
                ),
              }
            : v
        ),
      }));
      reportConnectionWeak('Toggle comment like', res.error);
      return { ok: false };
    }

    setState((prev) => ({
      ...prev,
      videos: prev.videos.map((v) =>
        v.id === videoId
          ? {
              ...v,
              comments: (Array.isArray(v.comments) ? v.comments : []).map((c) =>
                c.id === commentId
                  ? {
                      ...c,
                      likedByMe: typeof res.liked === 'boolean' ? res.liked : nextLiked,
                      likesCount:
                        typeof res.likesCount === 'number' ? res.likesCount : nextCount,
                    }
                  : c
              ),
            }
          : v
      ),
    }));
    return { ok: true };
  };

  const handleDeleteComment = async (
    videoId: string,
    commentId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) {
      return { ok: false, error: 'Please sign in to delete comments.' };
    }
    const targetVideo = state.videos.find((v) => v.id === videoId);
    const hasReplies = Boolean(
      targetVideo?.comments.some((c) => c.parentId === commentId)
    );
    const res = await deleteVideoCommentInSupabase(commentId, hasReplies);
    if (!res.ok) {
      reportConnectionWeak('Delete comment', res.error);
      return { ok: false };
    }
    setState((prev) => ({
      ...prev,
      videos: prev.videos.map((v) => {
        if (v.id !== videoId) return v;
        if (res.softDeleted) {
          const nextComments = (Array.isArray(v.comments) ? v.comments : []).map((c) =>
            c.id === commentId
              ? {
                  ...c,
                  isDeleted: true,
                  userName: 'Deleted',
                  userAvatar: '',
                  text: 'Comment deleted',
                }
              : c
          );
          return {
            ...v,
            comments: nextComments,
            commentCount: nextComments.filter((c) => !c.isDeleted).length,
          };
        }
        const nextComments = (Array.isArray(v.comments) ? v.comments : []).filter(
          (c) => c.id !== commentId
        );
        return {
          ...v,
          comments: nextComments,
          commentCount: nextComments.filter((c) => !c.isDeleted).length,
        };
      }),
    }));
    return { ok: true };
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
          savedVideoIds: (Array.isArray(u.savedVideoIds) ? u.savedVideoIds : []).filter(
            (id) => id !== videoId
          ),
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

  const handleDownloadVideo = async (video: VideoPost) => {
    // Prevent duplicate concurrent exports for the same video while allowing free app browsing
    if (activeDownloadVideoIdsRef.current.has(video.id)) return;
    activeDownloadVideoIdsRef.current.add(video.id);

    const creator =
      state.users.find((u) => u.id === video.creatorId) ||
      (currentUser?.id === video.creatorId ? currentUser : undefined);

    let creatorHandle = creator?.handle || '@spark';
    let creatorName = creator?.name || 'Creator';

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
        message: 'Preparing watermark & video...',
      },
    ]);

    if (!creator && video.creatorId) {
      try {
        const fetched = await Promise.race([
          fetchProfileFromSupabase(video.creatorId),
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1500)),
        ]);
        if (fetched) {
          if (fetched.handle) creatorHandle = fetched.handle;
          if (fetched.name) creatorName = fetched.name;
        }
      } catch {
        // Proceed with fallback handle/name if network is slow
      }
    }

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
          const errMsg =
            result.error || 'Could not complete download. Please try again.';
          reportConnectionWeak('Download video export', errMsg);
          setBackgroundDownloads((prev) =>
            prev.map((d) =>
              d.id === taskId
                ? {
                    ...d,
                    stage: 'error',
                    message: errMsg,
                    error: errMsg,
                  }
                : d
            )
          );
        }
      })
      .catch((err) => {
        reportConnectionWeak('Download video export', err);
        const errMsg =
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : 'Could not complete download. Please try again.';
        setBackgroundDownloads((prev) =>
          prev.map((d) =>
            d.id === taskId
              ? {
                  ...d,
                  stage: 'error',
                  message: errMsg,
                  error: errMsg,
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
    const targetVideo = state.videos.find((v) => v.id === videoId);
    const wasReposted = Boolean(targetVideo?.repostedByIds?.includes(currentUser.id));

    setState((prev) => {
      const nextVideos = prev.videos.map((v) => {
        if (v.id !== videoId) return v;
        const curIds = Array.isArray(v.repostedByIds) ? v.repostedByIds : [];
        const nextIds = wasReposted
          ? curIds.filter((id) => id !== currentUser.id)
          : Array.from(new Set([...curIds, currentUser.id]));
        return { ...v, repostedByIds: nextIds };
      });
      saveCachedFeedSnapshot(nextVideos);
      return { ...prev, videos: nextVideos };
    });

    if (targetVideo && !wasReposted) {
      const actor = getActorIdentity();
      const rawTitle = (targetVideo.caption || targetVideo.title || '').replace(/\s+/g, ' ').trim();
      const snippet = rawTitle.length > 72 ? `${rawTitle.slice(0, 69).trimEnd()}…` : rawTitle;
      const repostBody = snippet ? `Reposted a video about "${snippet}"` : 'Reposted a video';

      if (targetVideo.creatorId && targetVideo.creatorId !== currentUser.id) {
        void createNotificationInSupabase({
          userId: targetVideo.creatorId,
          actorId: actor.actorId,
          actorName: actor.actorName,
          actorAvatar: actor.actorAvatar,
          type: 'repost',
          title: actor.actorName,
          body: repostBody,
          entityType: 'video',
          entityId: videoId,
        });
      }

      void notifyFollowersInSupabase({
        actorId: actor.actorId,
        actorName: actor.actorName,
        actorAvatar: actor.actorAvatar,
        type: 'repost',
        title: actor.actorName,
        body: repostBody,
        entityType: 'video',
        entityId: videoId,
      });
    }

    api
      .post<{ video: VideoPost }>(`/api/videos/${videoId}/repost`)
      .then((res) => {
        if (!res?.video) return;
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
        const savedIds = Array.isArray(u.savedVideoIds) ? u.savedVideoIds : [];
        const alreadySaved = savedIds.includes(videoId);
        return {
          ...u,
          savedVideoIds: alreadySaved
            ? savedIds.filter((id) => id !== videoId)
            : [videoId, ...savedIds],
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
      void saveNotificationPreferencesToSupabase(currentUser.id, updates.notificationPrefs).then(
        (res) => {
          if (!res.ok && res.error) {
            reportConnectionWeak('Save notification preferences', res.error);
          }
        }
      );
    }
    if (
      updates.name !== undefined ||
      updates.avatar !== undefined ||
      updates.country !== undefined
    ) {
      void syncProfileMetadataToSupabase(currentUser.id, {
        name: updates.name,
        avatarUrl: updates.avatar,
        country: updates.country,
      }).then((res) => {
        if (!res.ok && res.error) {
          reportConnectionWeak('Sync profile metadata', res.error);
        }
      });
      if (updates.country !== undefined && supabase) {
        void supabase.auth
          .updateUser({ data: { country: updates.country } })
          .catch(() => {});
      }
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
      await api.del('/api/profile').catch(() => {});
      explicitSignOutRef.current = true;
      hasSignedUpPersistentRef.current = false;
      persistentRefreshTokenRef.current = null;
      void signOutSupabaseAuth();
      clearCachedSessionUser();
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
    if (!currentUser || !creatorId) return;
    handleAnalyticsEvent('business_visit', creatorId);
    if (creatorId === currentUser.id) {
      setProfileModalUserId(null);
      setProfileSubTab('business');
      setActiveTab('profile');
      return;
    }
    setProfileModalTab('business');
    setProfileModalUserId(creatorId);
    if (!state.users.some((u) => u.id === creatorId)) {
      void fetchProfileFromSupabase(creatorId).then((remoteProfile) => {
        if (!remoteProfile) return;
        setState((prev) => {
          if (prev.users.some((u) => u.id === creatorId)) return prev;
          const hydrated: User = {
            id: creatorId,
            name: remoteProfile.name || 'SPARK Creator',
            handle: remoteProfile.handle || '@creator',
            phone: remoteProfile.phone || '',
            email: stripSyntheticPhoneEmail(remoteProfile.email),
            role: 'creator',
            country: remoteProfile.country || currentUser.country || 'Uganda',
            avatar: remoteProfile.avatar || '',
            bio: '',
            skills: [],
            rating: 0,
            reviewsCount: 0,
            verifiedJobsCount: 0,
            followersCount: 0,
            followingIds: [],
            savedVideoIds: [],
            coins: 0,
            diamonds: 0,
            totalGiftsReceived: 0,
            online: false,
            lastSeen: 'Recently',
          };
          return { ...prev, users: [...prev.users, hydrated] };
        });
      });
    }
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
    const cleanReply = text.trim();
    if (!currentUser || !cleanReply) return false;
    try {
      const res = await api.post<{ enquiry: BusinessEnquiry }>(
        `/api/enquiries/${enquiryId}/reply`,
        { text: cleanReply }
      );
      setState((prev) => ({
        ...prev,
        enquiries: (prev.enquiries || []).map((eq) =>
          eq.id === enquiryId ? res.enquiry : eq
        ),
      }));
      const receiverId =
        res.enquiry.creatorId === currentUser.id ? res.enquiry.senderId : res.enquiry.creatorId;
      if (receiverId && receiverId !== currentUser.id) {
        const actor = getActorIdentity();
        const snippet = cleanReply.length > 80 ? `${cleanReply.slice(0, 77)}...` : cleanReply;
        void createNotificationInSupabase({
          userId: receiverId,
          actorId: actor.actorId,
          actorName: actor.actorName,
          actorAvatar: actor.actorAvatar,
          type: 'reply',
          title: 'New Reply',
          body: `${actor.actorName} replied: ${snippet}`,
          entityType: 'enquiry',
          entityId: enquiryId,
          dedupKey: cleanReply,
        }).then((r) => {
          if (!r.ok && r.error) console.error('[SPARK Enquiry Notification]', r.error);
        });
      }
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
    const meNow = usersRef.current.find((u) => u.id === currentUser.id);
    const wasFollowing = Boolean(
      (Array.isArray(meNow?.followingIds) ? meNow.followingIds : []).includes(creatorId)
    );
    const nextFollowing = !wasFollowing;

    setState((prev) => {
      const me = prev.users.find((u) => u.id === currentUser.id);
      if (!me) return prev;
      const meFollowing = Array.isArray(me.followingIds) ? me.followingIds : [];
      const isFollowing = meFollowing.includes(creatorId);
      return {
        ...prev,
        users: prev.users.map((u) => {
          if (u.id === currentUser.id) {
            const curFollowing = Array.isArray(u.followingIds) ? u.followingIds : [];
            return {
              ...u,
              followingIds: isFollowing
                ? curFollowing.filter((id) => id !== creatorId)
                : [...curFollowing, creatorId],
            };
          }
          if (u.id === creatorId) {
            const nextCount = isFollowing
              ? Math.max(0, (u.followersCount ?? 0) - 1)
              : (u.followersCount ?? 0) + 1;
            return {
              ...u,
              followersCount: nextCount,
              isVerified: nextCount >= 1_000_000 ? true : u.isVerified,
            };
          }
          return u;
        }),
      };
    });

    upsertPendingFollowOp({
      targetUserId: creatorId,
      following: nextFollowing,
      updatedAt: Date.now(),
    });

    void (async () => {
      const res = await toggleFollowUserInSupabase(creatorId, nextFollowing);
      if (!res.ok) {
        if (res.transient) {
          // Keep optimistic follow queued for automatic sync when connection recovers
          return;
        }
        clearPendingFollowOp(creatorId);
        reportConnectionWeak('Toggle follow', res.error);
        // Revert optimistic toggle only on explicit non-transient rejection
        setState((prev) => ({
          ...prev,
          users: prev.users.map((u) => {
            if (u.id === currentUser.id) {
              const curFollowing = Array.isArray(u.followingIds) ? u.followingIds : [];
              return {
                ...u,
                followingIds: wasFollowing
                  ? Array.from(new Set([...curFollowing, creatorId]))
                  : curFollowing.filter((id) => id !== creatorId),
              };
            }
            if (u.id === creatorId) {
              const reverted = wasFollowing
                ? (u.followersCount ?? 0) + 1
                : Math.max(0, (u.followersCount ?? 0) - 1);
              return {
                ...u,
                followersCount: reverted,
              };
            }
            return u;
          }),
        }));
        return;
      }

      clearPendingFollowOp(creatorId);
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => {
          if (u.id === currentUser.id) {
            const curFollowing = Array.isArray(u.followingIds) ? u.followingIds : [];
            const nextFollowingIds = res.following
              ? Array.from(new Set([...curFollowing, creatorId]))
              : curFollowing.filter((id) => id !== creatorId);
            return {
              ...u,
              followingIds: nextFollowingIds,
              followingCount:
                typeof res.followingCount === 'number'
                  ? res.followingCount
                  : nextFollowingIds.length,
            };
          }
          if (u.id === creatorId) {
            return {
              ...u,
              followersCount:
                typeof res.followersCount === 'number' ? res.followersCount : u.followersCount,
              isFollowingByMe: Boolean(res.following),
              isVerified:
                typeof res.isVerified === 'boolean' ? res.isVerified : u.isVerified,
            };
          }
          return u;
        }),
      }));

      if (res.following && creatorId !== currentUser.id) {
        const actor = getActorIdentity();
        void createNotificationInSupabase({
          userId: creatorId,
          actorId: actor.actorId,
          actorName: actor.actorName,
          actorAvatar: actor.actorAvatar,
          type: 'follow',
          title: 'New Follower',
          body: `${actor.actorName} started following you`,
          entityType: 'profile',
          entityId: currentUser.id,
        }).then((r) => {
          if (!r.ok && r.error) console.error('[SPARK Follow Notification]', r.error);
        });
      }
    })();
    api.post(`/api/users/${creatorId}/follow`).catch(() => {});
  };

  const handleUploadStatusVideo = async (
    file: File,
    durationSec: number,
    caption: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: 'Please log in first.' };
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      return { ok: false, error: 'Please choose a valid video file.' };
    }

    let uploadFile = file;
    let finalDurationSec = durationSec;

    if (durationSec > MAX_STATUS_VIDEO_DURATION_SEC) {
      const formatCheck = validateVideoFileForUpload(file);
      if (!formatCheck.ok) {
        const errMsg = formatCheck.error || 'Please choose an MP4, WebM, or MOV video.';
        console.error('[SPARK Status Video Validation]', errMsg, file);
        return { ok: false, error: errMsg };
      }

      const trimmed = await trimVideoToMaxDuration(file, MAX_STATUS_VIDEO_DURATION_SEC).catch(
        (err) => {
          console.error('[SPARK Status Video Trim Error]', err);
          return null;
        }
      );
      if (!trimmed?.file) {
        reportConnectionWeak('Trim status video', 'Browser trim failed');
        return { ok: false };
      }
      uploadFile = trimmed.file;
      finalDurationSec = MAX_STATUS_VIDEO_DURATION_SEC;
    }

    const validation = validateVideoFileForUpload(uploadFile);
    if (!validation.ok) {
      const errMsg = validation.error || 'Please choose a smaller MP4, WebM, or MOV video.';
      console.error('[SPARK Status Video Validation]', errMsg, uploadFile);
      return { ok: false, error: errMsg };
    }

    const uploaded = await uploadMediaToSupabaseStorageWithError(uploadFile, currentUser.id, 'videos');
    if (!uploaded.url) {
      reportConnectionWeak('Status video upload', uploaded.error || uploaded);
      return { ok: false };
    }

    const created = await createStatusVideoInSupabase({
      userId: currentUser.id,
      videoUrl: uploaded.url,
      caption,
      durationSec: finalDurationSec,
    });
    if (!created.ok || !created.status) {
      reportConnectionWeak('Status video save', created.error || created);
      return { ok: false };
    }

    setStatusVideos((prev) => [
      created.status!,
      ...prev.filter((s) => s.id !== created.status!.id),
    ]);
    setPostBannerToast(
      durationSec > MAX_STATUS_VIDEO_DURATION_SEC
        ? 'Status video trimmed to 6 minutes and posted! Visible to everyone for 24h.'
        : 'Status video posted! Visible to everyone for 24h.'
    );
    window.setTimeout(() => setPostBannerToast(null), 2600);
    return { ok: true };
  };

  const handleToggleStatusLike = async (
    statusId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: 'Please log in first.' };
    const res = await toggleStatusVideoLikeInSupabase(statusId);
    if (!res.ok) {
      reportConnectionWeak('Toggle status like', res.error);
      return { ok: false };
    }
    setStatusVideos((prev) =>
      prev.map((s) =>
        s.id === statusId
          ? {
              ...s,
              likedByMe: Boolean(res.liked),
              likesCount: typeof res.likesCount === 'number' ? res.likesCount : s.likesCount,
            }
          : s
      )
    );
    return { ok: true };
  };

  const handleDeleteStatusVideo = async (
    statusId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await deleteStatusVideoInSupabase(statusId);
    if (!res.ok) {
      reportConnectionWeak('Delete status video', res.error);
      return { ok: false };
    }
    setStatusVideos((prev) => prev.filter((s) => s.id !== statusId));
    return { ok: true };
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
                ? Array.isArray(u.followingIds)
                  ? u.followingIds
                  : []
                : (Array.isArray(u.followingIds) ? u.followingIds : []).filter(
                    (id) => id !== targetId
                  ),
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
                  blockedUserIds: Array.isArray(res.blockedUserIds) ? res.blockedUserIds : [],
                  followingIds: (Array.isArray(u.followingIds) ? u.followingIds : []).filter(
                    (id) => !(Array.isArray(res.blockedUserIds) ? res.blockedUserIds : []).includes(id)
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

    if (peerId && peerId !== currentUser.id) {
      const actor = getActorIdentity();
      void createNotificationInSupabase({
        userId: peerId,
        actorId: actor.actorId,
        actorName: actor.actorName,
        actorAvatar: actor.actorAvatar,
        type: 'message',
        title: 'New Message',
        body: `${actor.actorName} sent you a message`,
        entityType: 'chat',
        entityId: threadId,
        dedupKey: messageId,
      }).then((r) => {
        if (!r.ok && r.error) console.error('[SPARK Message Notification]', r.error);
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

  const handleToggleMasterNotifications = useCallback(
    async (
      enabled: boolean
    ): Promise<{ ok: boolean; error?: string; warning?: string }> => {
      if (!currentUser) {
        return { ok: false, error: 'Please sign in to change notification settings.' };
      }
      const existingPrefs: NotificationPreferences = currentUser.notificationPrefs || {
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
      const nextPrefs: NotificationPreferences = {
        ...existingPrefs,
        masterEnabled: enabled,
      };

      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === currentUser.id ? { ...u, notificationPrefs: nextPrefs } : u
        ),
      }));

      const prefRes = await saveNotificationPreferencesToSupabase(currentUser.id, nextPrefs);
      if (!prefRes.ok) {
        reportConnectionWeak('Save notification preferences', prefRes.error);
        return { ok: false };
      }

      if (enabled) {
        const pushRes = await enablePushNotificationsForUser(currentUser.id);
        setPushPermission(await getResolvedPushPermission());
        if (!pushRes.ok) {
          console.error('[SPARK Push Enable]', pushRes.error);
          return { ok: true };
        }
        return { ok: true };
      } else {
        const pushRes = await disablePushNotificationsForUser(currentUser.id);
        setPushPermission(await getResolvedPushPermission());
        if (!pushRes.ok) {
          console.error('[SPARK Push Disable]', pushRes.error);
          return { ok: true };
        }
        return { ok: true };
      }
    },
    [currentUser]
  );

  const handleUpdateNotificationPrefs = async (
    prefs: NotificationPreferences
  ): Promise<{ ok: boolean; error?: string; warning?: string }> => {
    if (!currentUser) {
      return { ok: false, error: 'Please sign in to update notification preferences.' };
    }
    const prevMaster = currentUser.notificationPrefs?.masterEnabled !== false;
    const nextMaster = prefs.masterEnabled !== false;

    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === currentUser.id ? { ...u, notificationPrefs: prefs } : u
      ),
    }));
    const res = await saveNotificationPreferencesToSupabase(currentUser.id, prefs);
    if (!res.ok) {
      reportConnectionWeak('Update notification preferences', res.error);
      return { ok: false };
    }

    if (prevMaster !== nextMaster) {
      const pushRes = nextMaster
        ? await enablePushNotificationsForUser(currentUser.id)
        : await disablePushNotificationsForUser(currentUser.id);
      setPushPermission(await getResolvedPushPermission());
      if (!pushRes.ok) {
        console.error('[SPARK Push Toggle]', pushRes.error);
        return { ok: true };
      }
    }
    return { ok: true };
  };

  // Handle navigation when a push notification is tapped (both fresh open & already-open tab)
  const navigateFromPushData = useCallback(
    (payload: {
      url?: string;
      type?: string;
      entity_type?: string;
      entity_id?: string;
      actor_id?: string;
      open_comments?: boolean | string;
    }) => {
      let videoId = '';
      let openComments = false;
      let liveId = '';
      let profileId = '';
      let tab = '';
      let threadId = '';
      let peerId = '';

      if (payload.url) {
        try {
          const parsed = new URL(payload.url, window.location.origin);
          if (parsed.origin === window.location.origin) {
            videoId = parsed.searchParams.get('video') || '';
            openComments = parsed.searchParams.get('openComments') === '1';
            liveId = parsed.searchParams.get('live') || '';
            profileId = parsed.searchParams.get('profile') || '';
            tab = parsed.searchParams.get('tab') || '';
            threadId = parsed.searchParams.get('thread') || '';
            peerId = parsed.searchParams.get('peer') || '';
          }
        } catch {
          // Ignore malformed URL
        }
      }

      const type = String(payload.type || '').toLowerCase();
      const entityType = String(payload.entity_type || '').toLowerCase();
      const entityId = String(payload.entity_id || '').trim();
      const actorId = String(payload.actor_id || '').trim();

      if (!videoId && entityId && (entityType === 'video' || type === 'like' || type === 'comment' || type === 'new_post' || type === 'repost')) {
        videoId = entityId;
        openComments =
          openComments ||
          Boolean(payload.open_comments) ||
          type === 'reply' ||
          type === 'comment';
      }
      if (!liveId && entityId && (entityType === 'live' || type === 'live' || type === 'gift')) {
        liveId = entityId;
      }
      if (!tab && (type === 'message' || entityType === 'chat' || type === 'enquiry' || entityType === 'enquiry')) {
        tab = 'chat';
        if (!threadId && entityId && entityType === 'chat') threadId = entityId;
        if (!peerId && actorId) peerId = actorId;
      }
      if (!profileId && (entityType === 'profile' || type === 'follow')) {
        profileId = entityId || actorId;
      }

      if (videoId) {
        setDeepLinkedVideoId(videoId);
        if (openComments) {
          setOpenCommentsSignal({ videoId, nonce: Date.now() });
        }
        setActiveTab('home');
        return;
      }

      if (liveId) {
        const live = state.liveStreams.find((l) => l.id === liveId);
        if (live && live.isLive) {
          setActiveLiveId(live.id);
          return;
        }
        if (profileId || actorId) {
          setProfileModalTab('profile');
          setProfileModalUserId(profileId || actorId);
        }
        return;
      }

      if (tab === 'chat') {
        const existingThread = threadId
          ? state.chats.find((c) => c.id === threadId)
          : undefined;
        if (existingThread) {
          setActiveTab('chat');
          setActiveThreadId(existingThread.id);
        } else if (peerId && peerId !== currentUser?.id) {
          void openChatWithUser(peerId, false);
        } else {
          setActiveTab('chat');
        }
        return;
      }

      if (tab === 'notifications') {
        setShowNotifications(true);
        return;
      }

      if (profileId) {
        setProfileModalTab('profile');
        setProfileModalUserId(profileId);
      }
    },
    [currentUser?.id, state.chats, state.liveStreams]
  );

  const showPushToastMessage = useCallback(
    (type: 'ok', message: string) => {
      setPushToast({ type, message });
      window.setTimeout(() => {
        setPushToast((prev) => (prev?.message === message ? null : prev));
      }, 3000);
    },
    []
  );

  const handleEnablePushClick = useCallback(async () => {
    if (!currentUser || pushEnabling) return;
    setPushEnabling(true);
    try {
      const res = await enablePushNotifications(supabase, currentUser.id);
      setPushPermission(await getResolvedPushPermission());
      if (res.ok) {
        const existingPrefs: NotificationPreferences = currentUser.notificationPrefs || {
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
        if (existingPrefs.masterEnabled === false) {
          const updatedPrefs: NotificationPreferences = {
            ...existingPrefs,
            masterEnabled: true,
          };
          setState((prev) => ({
            ...prev,
            users: prev.users.map((u) =>
              u.id === currentUser.id ? { ...u, notificationPrefs: updatedPrefs } : u
            ),
          }));
          void saveNotificationPreferencesToSupabase(currentUser.id, updatedPrefs);
        }
        showPushToastMessage('ok', 'Notifications enabled');
      } else {
        console.error('[SPARK Push Enable]', res.reason, res.error);
      }
    } finally {
      setPushEnabling(false);
    }
  }, [currentUser, pushEnabling, showPushToastMessage]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncPermission = () => {
      void getResolvedPushPermission().then((perm) => setPushPermission(perm));
    };
    syncPermission();
    window.addEventListener('focus', syncPermission);
    return () => window.removeEventListener('focus', syncPermission);
  }, []);

  useEffect(() => {
    if (!isNativeCapacitor() || authHydrating || !currentUser || currentUser.id === 'user-demo') return;
    if (isSignupPushPromptDismissed(currentUser.id)) return;
    let cancelled = false;
    void getNativeNotificationPermission().then((perm) => {
      if (cancelled) return;
      if (perm === 'prompt') {
        setShowPushPrompt(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authHydrating, currentUser?.id]);

  const pushDeepLinkHandledRef = useRef(false);
  useEffect(() => {
    if (!currentUser || pushDeepLinkHandledRef.current) return;
    if (typeof window === 'undefined') return;
    const isNotificationsPath =
      window.location.pathname.replace(/\/+$/, '') === '/notifications';
    const params = new URLSearchParams(window.location.search);
    const hasPushParams =
      isNotificationsPath ||
      params.has('video') ||
      params.has('live') ||
      params.has('profile') ||
      params.has('tab') ||
      params.has('thread') ||
      params.has('peer');
    if (!hasPushParams) return;
    pushDeepLinkHandledRef.current = true;
    if (isNotificationsPath) {
      setShowNotifications(true);
      try {
        window.history.replaceState({}, '', '/');
      } catch {
        // Ignore history API errors
      }
      return;
    }
    navigateFromPushData({ url: `${window.location.pathname}${window.location.search}` });
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // Ignore history API errors
    }
  }, [currentUser, navigateFromPushData]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleCustomPushNavigate = (event: Event) => {
      const custom = event as CustomEvent<{ url?: string }>;
      if (custom?.detail?.url) {
        navigateFromPushData({ url: custom.detail.url });
      }
    };
    window.addEventListener('spark:push-navigate', handleCustomPushNavigate);

    let removeNativeListener = () => {};
    if (isNativeCapacitor()) {
      void consumePendingNativeNotificationTarget().then((pendingUrl) => {
        if (pendingUrl) {
          navigateFromPushData({ url: pendingUrl });
        }
      });
      void subscribeNativeNotificationTaps((payload) => {
        navigateFromPushData(payload);
      }).then((unsub) => {
        removeNativeListener = unsub;
      });
      return () => {
        window.removeEventListener('spark:push-navigate', handleCustomPushNavigate);
        removeNativeListener();
      };
    }

    if (
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      typeof navigator.serviceWorker?.addEventListener !== 'function'
    ) {
      return () => {
        window.removeEventListener('spark:push-navigate', handleCustomPushNavigate);
      };
    }
    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string; payload?: Record<string, unknown> } | null;
      if (msg?.type === 'SPARK_PUSH_NAVIGATE' && msg.payload) {
        const navPayload = msg.payload as Parameters<typeof navigateFromPushData>[0];
        if (navPayload.url && navPayload.url.replace(/\/+$/, '') === '/notifications') {
          setShowNotifications(true);
          return;
        }
        navigateFromPushData(navPayload);
      }
    };
    try {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    } catch {
      return () => {
        window.removeEventListener('spark:push-navigate', handleCustomPushNavigate);
      };
    }
    return () => {
      window.removeEventListener('spark:push-navigate', handleCustomPushNavigate);
      try {
        navigator.serviceWorker?.removeEventListener?.('message', handleSwMessage);
      } catch {
        // Ignore cleanup errors on restricted WebViews
      }
    };
  }, [navigateFromPushData]);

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

  const clearJobTimer = (jobId: string) => {
    const existing = uploadCompleteTimersRef.current.get(jobId);
    if (existing !== undefined) {
      window.clearTimeout(existing);
      uploadCompleteTimersRef.current.delete(jobId);
    }
  };

  const handleResumeBackgroundUploadRef = useRef<(jobId: string) => Promise<void>>(
    async () => {}
  );

  // Hydrate offline upload queue when a user logs in (if online, auto-start them)
  useEffect(() => {
    const uid = state.currentUserId;
    if (!uid || uid === 'user-demo') return;
    const queued = getOfflineUploadQueue().filter((d) => !d.userId || d.userId === uid);
    if (queued.length === 0) return;
    setBackgroundUploads((prev) => {
      const existingIds = new Set(prev.map((j) => j.id));
      const hydrated: BackgroundUploadJob[] = queued
        .filter((d) => !existingIds.has(d.id))
        .map((d) => ({
          id: d.id,
          videoId: d.id.startsWith('vid-') ? d.id : `vid-${d.id}`,
          title: d.title || 'Pending SPARK video',
          mediaUrl: d.mediaUrl,
          isVideoFile: d.isVideoFile,
          progress: 5,
          stageLabel: 'Uploading...',
          status: 'waiting_network' as const,
          fileSizeBytes: d.fileSizeBytes,
          retryPayload: {
            videoId: d.id.startsWith('vid-') ? d.id : `vid-${d.id}`,
            title: d.title,
            caption: d.caption,
            hashtags: d.hashtags,
            category: d.category,
            mediaUrl: d.mediaUrl,
            isVideoFile: d.isVideoFile,
            soundId: d.soundId,
            soundName: d.soundName,
            soundPreviewUrl: d.soundPreviewUrl,
            soundDurationSec: d.soundDurationSec,
            soundVolume: d.soundVolume,
            originalVolume: d.originalVolume,
            soundStartSec: d.soundStartSec,
            qualityLabel: d.qualityLabel,
            liteMode: d.liteMode,
          },
          createdAt: d.savedAt || Date.now(),
        }));
      return hydrated.length > 0 ? [...hydrated, ...prev] : prev;
    });
    if (!isLikelyOffline()) {
      window.setTimeout(() => {
        queued.forEach((d) => {
          void handleResumeBackgroundUploadRef.current(d.id);
        });
      }, 600);
    }
  }, [state.currentUserId]);

  // Silently retry any queued uploads whenever the network comes back or improves
  useEffect(() => {
    const uid = state.currentUserId;
    if (!uid || uid === 'user-demo') return;
    if (!networkInfo.online) return;

    const retryQueued = () => {
      if (isLikelyOffline()) return;
      const queuedJobs = backgroundUploadsRef.current.filter(
        (j) =>
          (j.status === 'waiting_network' || j.status === 'error') &&
          !activeUploadIdsRef.current.has(j.id) &&
          !pausedUploadIdsRef.current.has(j.id)
      );
      queuedJobs.forEach((job) => {
        void handleResumeBackgroundUploadRef.current(job.id);
      });
    };

    const immediateTimer = window.setTimeout(retryQueued, 1200);
    const intervalId = window.setInterval(retryQueued, 20_000);
    return () => {
      window.clearTimeout(immediateTimer);
      window.clearInterval(intervalId);
    };
  }, [state.currentUserId, networkInfo.online, networkInfo.effectiveType]);

  const runBackgroundUploadJob = async (
    jobId: string,
    payload: PostVideoPayload,
    uploaderUserId: string,
    resumeCheckpoint?: {
      videoId?: string;
      preUploadedVideoUrl?: string;
      preUploadedCoverUrl?: string;
      preUploadedPublicId?: string;
      durationSec?: number;
      videoWidth?: number;
      videoHeight?: number;
      uploadSessionId?: string;
      resumeFile?: File;
      compressedReady?: boolean;
      progress?: number;
    },
    options?: { foreground?: boolean }
  ): Promise<PostSubmitResult> => {
    const isForeground = Boolean(options?.foreground);
    const stableVideoId =
      resumeCheckpoint?.videoId ||
      payload.videoId ||
      `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let knownUploadedVideoUrl = resumeCheckpoint?.preUploadedVideoUrl || payload.preUploadedVideoUrl;
    let knownUploadedCoverUrl = resumeCheckpoint?.preUploadedCoverUrl || payload.preUploadedCoverUrl;
    let knownUploadedPublicId = resumeCheckpoint?.preUploadedPublicId || payload.preUploadedPublicId;
    let knownDurationSec = resumeCheckpoint?.durationSec ?? payload.durationSec;
    let knownWidth = resumeCheckpoint?.videoWidth ?? payload.videoWidth;
    let knownHeight = resumeCheckpoint?.videoHeight ?? payload.videoHeight;
    let latestProgress = resumeCheckpoint?.progress ?? (knownUploadedVideoUrl ? 88 : 4);
    let latestStageLabel = knownUploadedVideoUrl ? 'Saving post...' : `Uploading ${latestProgress}%`;
    const abortController = new AbortController();
    uploadAbortControllersRef.current.set(jobId, abortController);
    pausedUploadIdsRef.current.delete(jobId);

    const isStillActive = () =>
      activeUploadIdsRef.current.has(jobId) && !pausedUploadIdsRef.current.has(jobId);

    const isDurableUrl = (url?: string) =>
      Boolean(
        url &&
          !url.startsWith('blob:') &&
          !url.startsWith('data:') &&
          !url.includes('/uploads/') &&
          isValidRemoteVideoUrl(url)
      );

    const updateJob = (patch: Partial<BackgroundUploadJob>) => {
      if (!activeUploadIdsRef.current.has(jobId)) return;
      if (pausedUploadIdsRef.current.has(jobId) && patch.status !== 'paused') return;
      if (typeof patch.progress === 'number') {
        latestProgress = Math.max(latestProgress, patch.progress);
      }
      if (patch.stageLabel) {
        latestStageLabel = patch.stageLabel;
      }
      if (typeof patch.progress === 'number' || patch.stageLabel) {
        payload.onProgress?.(latestProgress, latestStageLabel);
      }
      if (!isForeground) {
        setBackgroundUploads((prev) =>
          prev.map((job) => {
            if (job.id !== jobId) return job;
            const mergedProgress =
              typeof patch.progress === 'number'
                ? Math.max(job.progress, patch.progress)
                : job.progress;
            return { ...job, ...patch, progress: mergedProgress };
          })
        );
      }
    };

    const queueWaitingForNetwork = (
      sourceFileForQueue?: File,
      mediaUrlForQueue?: string,
      coverUrlForQueue?: string
    ): PostSubmitResult => {
      if (sourceFileForQueue) {
        void saveOfflineUploadBlob(jobId, sourceFileForQueue);
      }
      const useLite = payload.liteMode ?? dataSaverRef.current;
      enqueueOfflineUpload({
        id: jobId,
        title: payload.title || 'New SPARK video',
        caption: payload.caption || '',
        hashtags: payload.hashtags || [],
        category: payload.category,
        mediaUrl: mediaUrlForQueue || payload.mediaUrl,
        isVideoFile: payload.isVideoFile,
        soundId: payload.soundId,
        soundName: payload.soundName || 'No music',
        soundPreviewUrl: payload.soundPreviewUrl,
        soundDurationSec: payload.soundDurationSec,
        soundVolume: payload.soundVolume,
        originalVolume: payload.originalVolume,
        soundStartSec: payload.soundStartSec,
        qualityLabel: payload.qualityLabel || (useLite ? '360p Lite' : '720p'),
        savedAt: Date.now(),
        attempts: 1,
        waitingNetwork: true,
        liteMode: useLite,
        fileSizeBytes: sourceFileForQueue?.size,
        userId: uploaderUserId,
      });
      const durableVideoUrl = isDurableUrl(knownUploadedVideoUrl) ? knownUploadedVideoUrl : undefined;
      const durableCoverUrl = isDurableUrl(coverUrlForQueue || knownUploadedCoverUrl)
        ? coverUrlForQueue || knownUploadedCoverUrl
        : undefined;
      setBackgroundUploads((prev) =>
        prev.map((job) =>
          job.id === jobId
            ? {
                ...job,
                status: 'waiting_network',
                stageLabel: 'Uploading...',
                errorMessage: undefined,
                paused: false,
                resumeFile: sourceFileForQueue || job.resumeFile,
                preUploadedVideoUrl: durableVideoUrl,
                preUploadedCoverUrl: durableCoverUrl,
                retryPayload: {
                  ...payload,
                  videoId: stableVideoId,
                  preUploadedVideoUrl: durableVideoUrl,
                  preUploadedCoverUrl: durableCoverUrl,
                  sourceFile: durableVideoUrl
                    ? undefined
                    : sourceFileForQueue || job.resumeFile || payload.sourceFile,
                },
              }
            : job
        )
      );
      return {
        ok: true,
        stage: durableVideoUrl ? 'insert' : 'storage',
        videoId: stableVideoId,
        uploadedVideoUrl: durableVideoUrl,
        uploadedCoverUrl: durableCoverUrl,
      };
    };

    const failJob = (msg: string, extra?: Partial<BackgroundUploadJob>): PostSubmitResult => {
      if (pausedUploadIdsRef.current.has(jobId)) {
        return { ok: false, stage: 'storage', error: 'Paused' };
      }

      // Only surface validation errors (e.g. unsupported format or >100 MB).
      // All upload/network/configuration failures stay in the silent retry queue
      // and auto-retry when network improves, with no error toast.
      if (extra?.stage === 'validation') {
        console.error('[SPARK Validation Error]', msg);
        return { ok: false, stage: 'validation', error: msg, videoId: stableVideoId };
      }

      console.warn('[SPARK Background Upload Queued For Retry]', msg);
      handleAnalyticsEvent('upload_fail');
      return queueWaitingForNetwork(
        extra?.resumeFile || resumeCheckpoint?.resumeFile || payload.sourceFile,
        payload.mediaUrl,
        extra?.preUploadedCoverUrl || knownUploadedCoverUrl
      );
    };

    try {
      let postMediaUrl = knownUploadedVideoUrl || payload.mediaUrl;
      let postSourceFile = knownUploadedVideoUrl
        ? undefined
        : resumeCheckpoint?.resumeFile || payload.sourceFile;
      if (!postSourceFile && !knownUploadedVideoUrl) {
        const storedFile = await loadOfflineUploadBlob(jobId);
        if (storedFile) {
          postSourceFile = storedFile;
          if (!postMediaUrl || postMediaUrl.startsWith('blob:')) {
            postMediaUrl = URL.createObjectURL(storedFile);
          }
        }
      }
      let postCoverUrl = knownUploadedCoverUrl || payload.coverUrl;
      let isCompressedReady = Boolean(resumeCheckpoint?.compressedReady || knownUploadedVideoUrl);
      let trimmedInClientFile = false;

      // Extract a quick thumbnail immediately so the floating top-left card shows the real frame
      if (!postCoverUrl && payload.isVideoFile && !knownUploadedCoverUrl && postMediaUrl) {
        void extractQuickThumbnail(postMediaUrl)
          .then((thumb) => {
            if (thumb && isStillActive()) {
              updateJob({ thumbnailUrl: thumb });
            }
          })
          .catch(() => undefined);
      }

      // Keep validated MP4 uploads untouched so MediaRecorder never re-encodes them into WebM
      // before direct browser -> Cloudinary upload. Only trim when explicit trim bounds are set.
      const useLiteCompression = payload.liteMode ?? dataSaverRef.current;
      const hasExplicitTrim = Boolean(
        (payload.trimStartSec && payload.trimStartSec > 0.1) ||
          (payload.trimEndSec && payload.trimEndSec > 0)
      );
      const isOver100Mb = Boolean(postSourceFile && postSourceFile.size > MAX_VIDEO_UPLOAD_BYTES);
      const shouldRunClientProcess =
        payload.isVideoFile &&
        postSourceFile &&
        !knownUploadedVideoUrl &&
        !isCompressedReady &&
        hasExplicitTrim;
      if (shouldRunClientProcess) {
        const isTrimming = hasExplicitTrim;
        updateJob({
          progress: Math.max(latestProgress, 6),
          stageLabel: isTrimming
            ? 'Trimming video...'
            : useLiteCompression
            ? 'Compressing (360p)...'
            : 'Optimizing (720p)...',
        });
        const processed = await trimAndCompressVideo({
          mediaUrl: postMediaUrl,
          sourceFile: postSourceFile,
          trimStartSec: payload.trimStartSec ?? 0,
          trimEndSec: payload.trimEndSec ?? (isOver100Mb ? MAX_FEED_VIDEO_DURATION_SEC : 0),
          compressDataSaver: Boolean(payload.compressDataSaver || isOver100Mb || useLiteCompression),
          liteMode: useLiteCompression,
          maxResolution: useLiteCompression ? 360 : 720,
          target480p: Boolean(payload.compressDataSaver || isOver100Mb),
          forceCompress: Boolean(payload.forceCompress || isOver100Mb),
          hdrInfo: payload.hdrInfo,
          onProgress: (pct) => {
            updateJob({
              progress: Math.max(6, Math.min(24, Math.round(6 + pct * 0.18))),
              stageLabel: isTrimming
                ? 'Trimming video...'
                : useLiteCompression
                ? 'Compressing (360p)...'
                : 'Optimizing (720p)...',
            });
          },
        }).catch((err) => {
          console.error('[SPARK Client Video Process Warning]', err);
          return null;
        });

        if (pausedUploadIdsRef.current.has(jobId)) {
          return { ok: false, stage: 'storage', error: 'Paused' };
        }
        if (!isStillActive()) return { ok: false, stage: 'storage', error: 'Upload cancelled.' };
        if (processed?.file) {
          trimmedInClientFile = true;
          postMediaUrl = processed.objectUrl;
          postSourceFile = processed.file;
          isCompressedReady = true;
          updateJob({
            resumeFile: processed.file,
            compressedReady: true,
            fileSizeBytes: processed.file.size,
          });
        }
      }

      if (payload.isVideoFile && postSourceFile && !knownUploadedVideoUrl) {
        const finalValidation = validateVideoFileForUpload(postSourceFile);
        if (!finalValidation.ok) {
          return failJob(finalValidation.error || 'Invalid video file.', { stage: 'validation' });
        }
      }

      // If offline now (after saving/compressing locally), store in offline queue & retry automatically
      if (isLikelyOffline()) {
        if (!isForeground) {
          return queueWaitingForNetwork(postSourceFile, postMediaUrl, postCoverUrl);
        }
        return failJob('Uploading...', {
          stage: knownUploadedVideoUrl ? 'insert' : 'storage',
        });
      }

      if (!postCoverUrl && payload.isVideoFile && !knownUploadedCoverUrl && postMediaUrl) {
        postCoverUrl = await extractQuickThumbnail(postMediaUrl).catch(() => undefined);
        if (postCoverUrl && isStillActive()) {
          updateJob({ thumbnailUrl: postCoverUrl });
        }
      }

      if (!isStillActive()) return { ok: false, stage: 'storage', error: 'Upload cancelled.' };

      const uploaderCountry =
        usersRef.current.find((u) => u.id === uploaderUserId)?.country ||
        currentUser?.country ||
        'Uganda';

      const baseVideo: VideoPost = {
        id: stableVideoId,
        creatorId: uploaderUserId,
        country: uploaderCountry,
        title: payload.title,
        caption: payload.caption,
        hashtags: payload.hashtags,
        category: payload.category,
        mediaUrl: postMediaUrl,
        coverUrl: postCoverUrl,
        isVideoFile: payload.isVideoFile,
        fileSizeBytes: postSourceFile?.size,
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
        qualityLabel:
          payload.qualityLabel || (useLiteCompression ? '360p Lite' : '720p'),
        privacy: payload.privacy,
        textOverlays: payload.textOverlays,
        stickers: payload.stickers,
        overlays: payload.overlays,
        cropAspect: payload.cropAspect,
        playbackRate: payload.playbackRate,
        duetFromCreatorHandle: payload.duetFromCreatorHandle,
      };

      let finalVideo: VideoPost = baseVideo;

      if (isSupabaseConfigured) {
        updateJob({
          progress: Math.max(latestProgress, knownUploadedVideoUrl ? 90 : 8),
          stageLabel: 'Uploading...',
        });

        const remoteRes = await saveVideoToSupabase(baseVideo, postSourceFile, {
          preUploadedVideoUrl: knownUploadedVideoUrl,
          preUploadedCoverUrl: knownUploadedCoverUrl,
          preUploadedPublicId: knownUploadedPublicId,
          durationSec: knownDurationSec,
          videoWidth: knownWidth,
          videoHeight: knownHeight,
          signal: abortController.signal,
          onProgress: (pct, stageLabel) => {
            const clamped = Math.max(latestProgress, Math.min(96, Math.round(pct)));
            updateJob({
              progress: clamped,
              stageLabel: clamped >= 100 ? 'Posted' : stageLabel || 'Uploading...',
            });
          },
        });

        if (isDurableUrl(remoteRes.videoUrl)) {
          knownUploadedVideoUrl = remoteRes.videoUrl;
        }
        if (isDurableUrl(remoteRes.coverUrl)) {
          knownUploadedCoverUrl = remoteRes.coverUrl;
        }
        if (remoteRes.publicId) {
          knownUploadedPublicId = remoteRes.publicId;
        }
        if (remoteRes.durationSec !== undefined) knownDurationSec = remoteRes.durationSec;
        if (remoteRes.videoWidth !== undefined) knownWidth = remoteRes.videoWidth;
        if (remoteRes.videoHeight !== undefined) knownHeight = remoteRes.videoHeight;

        if (remoteRes.aborted || pausedUploadIdsRef.current.has(jobId)) {
          return { ok: false, stage: 'storage', error: 'Paused' };
        }
        if (!isStillActive()) return { ok: false, stage: 'storage', error: 'Upload cancelled.' };

        if (!remoteRes.savedRemote || !remoteRes.savedVideo) {
          const errMsg = remoteRes.error || 'Could not save post.';
          const failStage =
            remoteRes.stage ||
            (remoteRes.storageSucceeded || knownUploadedVideoUrl ? 'insert' : 'storage');
          return failJob(errMsg, {
            stage: failStage,
            preUploadedVideoUrl: knownUploadedVideoUrl,
            preUploadedCoverUrl: knownUploadedCoverUrl,
            preUploadedPublicId: knownUploadedPublicId,
            durationSec: knownDurationSec,
            videoWidth: knownWidth,
            videoHeight: knownHeight,
            thumbnailUrl: knownUploadedCoverUrl || postCoverUrl,
            resumeFile: postSourceFile,
          });
        }

        finalVideo = {
          ...baseVideo,
          ...remoteRes.savedVideo,
          creatorId: remoteRes.savedVideo.creatorId || uploaderUserId,
          country: remoteRes.savedVideo.country || uploaderCountry,
          mediaUrl: remoteRes.videoUrl,
          coverUrl: remoteRes.coverUrl || postCoverUrl,
          cloudinaryPublicId: remoteRes.publicId || knownUploadedPublicId,
          durationSec: remoteRes.durationSec ?? knownDurationSec,
          videoWidth: remoteRes.videoWidth ?? knownWidth,
          videoHeight: remoteRes.videoHeight ?? knownHeight,
          fileSizeBytes: postSourceFile?.size ?? baseVideo.fileSizeBytes,
        };
      } else {
        const needsServerUpload = Boolean(
          postSourceFile || postMediaUrl.startsWith('blob:') || postMediaUrl.startsWith('data:')
        );
        if (payload.isVideoFile && needsServerUpload && !knownUploadedVideoUrl) {
          const chunkRes = await uploadVideoChunkedResumable({
            fileOrUrl: postSourceFile || postMediaUrl,
            authToken: getAuthToken(),
            existingSessionId: resumeCheckpoint?.uploadSessionId,
            initialProgressPct: latestProgress,
            progressBasePct: 12,
            progressCeilingPct: 92,
            signal: abortController.signal,
            shouldAbort: () => !isStillActive(),
            onSessionCreated: ({ uploadSessionId, totalChunks, resumeFile }) => {
              postSourceFile = resumeFile;
              isCompressedReady = true;
              updateJob({
                uploadSessionId,
                totalChunks,
                resumeFile,
                compressedReady: true,
              });
            },
            onProgress: (pct, info) => {
              const clamped = Math.min(92, Math.max(latestProgress, Math.round(pct)));
              updateJob({
                progress: clamped,
                stageLabel: `Uploading ${clamped}%`,
                ...(info
                  ? {
                      nextChunkIndex: info.nextChunkIndex,
                      totalChunks: info.totalChunks,
                    }
                  : {}),
              });
            },
          });
          if (pausedUploadIdsRef.current.has(jobId)) {
            return { ok: false, stage: 'storage', error: 'Paused' };
          }
          if (!isStillActive()) return { ok: false, stage: 'storage', error: 'Upload cancelled.' };
          knownUploadedVideoUrl = chunkRes.url;
          finalVideo.mediaUrl = chunkRes.url;
          if (chunkRes.fallbackMediaUrl) finalVideo.fallbackMediaUrl = chunkRes.fallbackMediaUrl;
          if (!finalVideo.coverUrl && chunkRes.coverUrl) {
            finalVideo.coverUrl = chunkRes.coverUrl;
            knownUploadedCoverUrl = chunkRes.coverUrl;
            updateJob({ thumbnailUrl: chunkRes.coverUrl });
          }
        } else if (!payload.isVideoFile && needsServerUpload && !knownUploadedVideoUrl) {
          updateJob({ progress: 50, stageLabel: 'Uploading photo...' });
          const imgRes = await uploadImageToServer(postSourceFile || postMediaUrl, getAuthToken());
          if (!isStillActive()) return { ok: false, stage: 'storage', error: 'Upload cancelled.' };
          if (!imgRes?.url) {
            return failJob('Failed to upload photo to server.', { stage: 'storage' });
          }
          knownUploadedVideoUrl = imgRes.url;
          finalVideo.mediaUrl = imgRes.url;
        }
      }

      updateJob({ progress: 97, stageLabel: 'Publishing...' });
      try {
        const serverRes = await api.post<{ video: VideoPost }>('/api/videos', finalVideo);
        if (!isStillActive()) return { ok: false, stage: 'insert', error: 'Upload cancelled.' };
        if (serverRes?.video && !isSupabaseConfigured) {
          finalVideo = {
            ...finalVideo,
            ...serverRes.video,
            creatorId: finalVideo.creatorId,
          };
        }
      } catch (apiErr) {
        if (!isSupabaseConfigured) {
          throw apiErr;
        }
      }

      clearPendingUpload();
      removeOfflineUpload(jobId);
      setPendingUploadDraft(null);
      handleAnalyticsEvent('upload_success', finalVideo.id);

      // Kick off non-blocking background transfer to Cloudinary after Supabase Storage upload succeeds.
      // Never blocks posting, never shows errors, and video plays immediately from Supabase Storage.
      if (finalVideo.isVideoFile && finalVideo.mediaUrl) {
        void getSupabaseAuthSession()
          .then((session) => {
            triggerBackgroundCloudinaryTransfer({
              videoId: finalVideo.id,
              sourceUrl: finalVideo.mediaUrl,
              coverUrl: finalVideo.coverUrl,
              authToken: getAuthToken(),
              supabaseAccessToken: session?.access_token || null,
            });
          })
          .catch(() => {
            triggerBackgroundCloudinaryTransfer({
              videoId: finalVideo.id,
              sourceUrl: finalVideo.mediaUrl,
              coverUrl: finalVideo.coverUrl,
              authToken: getAuthToken(),
            });
          });
      }

      const uploadActor = getActorIdentity();
      const rawPostDesc = (finalVideo.caption || finalVideo.title || '').replace(/\s+/g, ' ').trim();
      const postSnippet =
        rawPostDesc.length > 72 ? `${rawPostDesc.slice(0, 69).trimEnd()}…` : rawPostDesc;
      void notifyFollowersInSupabase({
        actorId: uploaderUserId,
        actorName: uploadActor.actorName,
        actorAvatar: uploadActor.actorAvatar,
        type: 'new_post',
        title: uploadActor.actorName,
        body: postSnippet ? `Posted a new video: "${postSnippet}"` : 'Added a new video you might like',
        entityType: 'video',
        entityId: finalVideo.id,
      }).then((r) => {
        if (!r.ok && r.error) console.error('[SPARK Upload Notification]', r.error);
      });

      setState((prev) => ({
        ...prev,
        videos: [finalVideo, ...prev.videos.filter((v) => v.id !== finalVideo.id)],
      }));

      updateJob({
        progress: 100,
        status: 'complete',
        stageLabel: 'Posted',
        savedVideo: finalVideo,
        thumbnailUrl: finalVideo.coverUrl || postCoverUrl || knownUploadedCoverUrl,
      });

      if (isForeground) {
        activeUploadIdsRef.current.delete(jobId);
      } else {
        setDeepLinkedVideoId(null);
        if (!activeLiveIdRef.current) {
          setStudioOverlay('none');
          setActiveTab('home');
        }
        setPinnedPostedVideoSignal({ videoId: finalVideo.id, nonce: Date.now() });

        clearJobTimer(jobId);
        const timerId = window.setTimeout(() => {
          activeUploadIdsRef.current.delete(jobId);
          uploadCompleteTimersRef.current.delete(jobId);
          setBackgroundUploads((prev) => prev.filter((j) => j.id !== jobId));
        }, 2600);
        uploadCompleteTimersRef.current.set(jobId, timerId);
      }

      return {
        ok: true,
        videoId: finalVideo.id,
        uploadedVideoUrl: finalVideo.mediaUrl,
        uploadedCoverUrl: finalVideo.coverUrl,
      };
    } catch (err) {
      if (pausedUploadIdsRef.current.has(jobId)) {
        return { ok: false, stage: 'storage', error: 'Paused' };
      }
      if (err instanceof ResumableUploadError) {
        return failJob(err.message || 'Upload interrupted. Tap Retry.', {
          stage: knownUploadedVideoUrl ? 'insert' : 'storage',
          progress: Math.max(latestProgress, err.lastProgressPct),
          uploadSessionId: err.uploadSessionId,
          nextChunkIndex: err.nextChunkIndex,
          totalChunks: err.totalChunks,
          resumeFile: err.resumeFile,
          compressedReady: true,
        });
      }
      const errMsg = err instanceof Error && err.message ? err.message : 'Upload interrupted.';
      return failJob(errMsg, {
        stage: knownUploadedVideoUrl ? 'insert' : 'storage',
      });
    } finally {
      uploadAbortControllersRef.current.delete(jobId);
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
        country: currentUser.country || 'Uganda',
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
        reportConnectionWeak('Save pasted video', res.error);
        return;
      }

      const persistedVideo: VideoPost = res.savedVideo;
      setState((prev) => ({
        ...prev,
        videos: [persistedVideo, ...prev.videos.filter((v) => v.id !== persistedVideo.id)],
      }));

      // Best-effort sync to backend API only after permanent Supabase save succeeds
      api.post('/api/videos', persistedVideo).catch(() => {});

      const pasteActor = getActorIdentity();
      void notifyFollowersInSupabase({
        actorId: currentUser.id,
        actorName: pasteActor.actorName,
        actorAvatar: pasteActor.actorAvatar,
        type: 'new_post',
        title: 'New Video',
        body: `${pasteActor.actorName} who you follow posted a new video.`,
        entityType: 'video',
        entityId: persistedVideo.id,
      }).then((r) => {
        if (!r.ok && r.error) console.error('[SPARK Post Notification]', r.error);
      });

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
      reportConnectionWeak('Save pasted video', err);
    } finally {
      setPasteSaving(false);
    }
  };

  // Create & Post Video or Photo — immediately returns to Home feed and runs
  // compression (max 720p normal, 360p Lite) + upload in the background with pause/resume & offline queue.
  const handlePostVideo = async (payload: PostVideoPayload): Promise<PostSubmitResult> => {
    if (!currentUser) {
      return { ok: false, error: 'Please log in first.' };
    }

    // Strictly validate MP4 only and max 100 MB before creating an upload job.
    if (payload.isVideoFile && payload.sourceFile && !payload.preUploadedVideoUrl) {
      const validation = validateVideoFileForUpload(payload.sourceFile);
      if (!validation.ok) {
        const valMsg = validation.error || 'Invalid video file.';
        console.error('[SPARK Video Validation Error]', valMsg, payload.sourceFile);
        return { ok: false, stage: 'validation', error: valMsg };
      }
    }

    const videoId =
      payload.videoId || `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const isDuplicateFileUploading = Boolean(
      payload.sourceFile &&
        backgroundUploads.some(
          (j) =>
            (j.status === 'uploading' || j.status === 'waiting_network') &&
            activeUploadIdsRef.current.has(j.id) &&
            j.retryPayload.sourceFile &&
            j.retryPayload.sourceFile.name === payload.sourceFile!.name &&
            j.retryPayload.sourceFile.size === payload.sourceFile!.size &&
            j.retryPayload.sourceFile.lastModified === payload.sourceFile!.lastModified
        )
    );
    if (
      isDuplicateFileUploading ||
      (payload.videoId &&
        backgroundUploads.some(
          (j) =>
            j.videoId === payload.videoId &&
            (j.status === 'uploading' || j.status === 'waiting_network') &&
            activeUploadIdsRef.current.has(j.id)
        ))
    ) {
      return { ok: false, stage: 'validation', error: 'This video is already uploading.' };
    }
    const jobId = `upload-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const useLiteMode = payload.liteMode ?? dataSaverRef.current;
    const isBigVideo = false;
    const hasExplicitTrim = Boolean(
      (payload.trimStartSec && payload.trimStartSec > 0.1) ||
        (payload.trimEndSec && payload.trimEndSec > 0)
    );
    const normalizedPayload: PostVideoPayload = {
      ...payload,
      videoId,
      liteMode: useLiteMode,
      needsClientProcess: hasExplicitTrim,
      compressDataSaver: Boolean(payload.compressDataSaver),
      forceCompress: Boolean(payload.forceCompress),
    };

    const isCurrentlyOffline = isLikelyOffline();
    const initialProgress = normalizedPayload.preUploadedVideoUrl ? 88 : 4;
    const initialStageLabel = 'Uploading...';

    const newJob: BackgroundUploadJob = {
      id: jobId,
      videoId,
      title: normalizedPayload.title || 'New SPARK video',
      thumbnailUrl: normalizedPayload.coverUrl,
      mediaUrl: normalizedPayload.mediaUrl,
      isVideoFile: normalizedPayload.isVideoFile,
      progress: initialProgress,
      stageLabel: initialStageLabel,
      status: isCurrentlyOffline ? 'waiting_network' : 'uploading',
      fileSizeBytes: normalizedPayload.sourceFile?.size,
      preUploadedVideoUrl: normalizedPayload.preUploadedVideoUrl,
      preUploadedCoverUrl: normalizedPayload.preUploadedCoverUrl,
      retryPayload: normalizedPayload,
      createdAt: Date.now(),
    };

    activeUploadIdsRef.current.add(jobId);
    setBackgroundUploads((prev) => [newJob, ...prev]);

    // Immediately close Post Video / Studio screens and return to Home feed showing upper-left progress
    setStudioOverlay('none');
    setCapturedMedia(null);
    setDuetTargetVideo(null);
    setDeepLinkedVideoId(null);
    setActiveTab('home');

    if (isCurrentlyOffline) {
      if (normalizedPayload.sourceFile) {
        void saveOfflineUploadBlob(jobId, normalizedPayload.sourceFile);
      }
      enqueueOfflineUpload({
        id: jobId,
        title: normalizedPayload.title || 'New SPARK video',
        caption: normalizedPayload.caption || '',
        hashtags: normalizedPayload.hashtags || [],
        category: normalizedPayload.category,
        mediaUrl: normalizedPayload.mediaUrl,
        isVideoFile: normalizedPayload.isVideoFile,
        soundId: normalizedPayload.soundId,
        soundName: normalizedPayload.soundName || 'No music',
        soundPreviewUrl: normalizedPayload.soundPreviewUrl,
        soundDurationSec: normalizedPayload.soundDurationSec,
        soundVolume: normalizedPayload.soundVolume,
        originalVolume: normalizedPayload.originalVolume,
        soundStartSec: normalizedPayload.soundStartSec,
        qualityLabel: normalizedPayload.qualityLabel || (useLiteMode ? '360p Lite' : '720p'),
        savedAt: Date.now(),
        attempts: 1,
        waitingNetwork: true,
        liteMode: useLiteMode,
        fileSizeBytes: normalizedPayload.sourceFile?.size,
        userId: currentUser.id,
      });
      activeUploadIdsRef.current.delete(jobId);
      return { ok: true, videoId };
    }

    void runBackgroundUploadJob(
      jobId,
      normalizedPayload,
      currentUser.id,
      {
        videoId,
        preUploadedVideoUrl: normalizedPayload.preUploadedVideoUrl,
        preUploadedCoverUrl: normalizedPayload.preUploadedCoverUrl,
        progress: initialProgress,
      },
      { foreground: false }
    ).finally(() => {
      activeUploadIdsRef.current.delete(jobId);
    });

    return { ok: true, videoId };
  };

  const handlePauseBackgroundUpload = (jobId: string) => {
    const job = backgroundUploadsRef.current.find((j) => j.id === jobId);
    if (!job || job.status !== 'uploading') return;
    pausedUploadIdsRef.current.add(jobId);
    const ctrl = uploadAbortControllersRef.current.get(jobId);
    if (ctrl) {
      try {
        ctrl.abort();
      } catch {
        // Ignore abort errors
      }
      uploadAbortControllersRef.current.delete(jobId);
    }
    activeUploadIdsRef.current.delete(jobId);
    setBackgroundUploads((prev) =>
      prev.map((item) =>
        item.id === jobId
          ? {
              ...item,
              status: 'paused',
              paused: true,
              stageLabel: `Paused ${item.progress}%`,
            }
          : item
      )
    );
  };

  const handleResumeBackgroundUpload = async (jobId: string) => {
    const uid = currentUserIdRef.current;
    if (!uid || uid === 'user-demo') return;
    const job = backgroundUploadsRef.current.find((j) => j.id === jobId);
    if (!job || (job.status !== 'paused' && job.status !== 'waiting_network' && job.status !== 'error')) {
      return;
    }
    if (isLikelyOffline()) {
      return;
    }

    clearJobTimer(jobId);
    pausedUploadIdsRef.current.delete(jobId);
    activeUploadIdsRef.current.add(jobId);

    let storedFile = job.resumeFile || job.retryPayload.sourceFile;
    if (!storedFile && !job.preUploadedVideoUrl) {
      storedFile = (await loadOfflineUploadBlob(jobId)) || undefined;
    }
    const resumeProgress = job.preUploadedVideoUrl ? 88 : Math.max(4, job.progress);
    const retryPayload: PostVideoPayload = {
      ...job.retryPayload,
      videoId: job.videoId || job.retryPayload.videoId,
      preUploadedVideoUrl: job.preUploadedVideoUrl || job.retryPayload.preUploadedVideoUrl,
      preUploadedCoverUrl: job.preUploadedCoverUrl || job.retryPayload.preUploadedCoverUrl,
      preUploadedPublicId: job.preUploadedPublicId || job.retryPayload.preUploadedPublicId,
      durationSec: job.durationSec ?? job.retryPayload.durationSec,
      videoWidth: job.videoWidth ?? job.retryPayload.videoWidth,
      videoHeight: job.videoHeight ?? job.retryPayload.videoHeight,
      sourceFile: job.preUploadedVideoUrl ? undefined : storedFile,
    };

    setBackgroundUploads((prev) =>
      prev.map((item) =>
        item.id === jobId
          ? {
              ...item,
              progress: resumeProgress,
              stageLabel: 'Uploading...',
              status: 'uploading',
              paused: false,
              errorMessage: undefined,
              retryPayload,
            }
          : item
      )
    );

    void runBackgroundUploadJob(jobId, retryPayload, uid, {
      videoId: job.videoId,
      preUploadedVideoUrl: job.preUploadedVideoUrl,
      preUploadedCoverUrl: job.preUploadedCoverUrl,
      preUploadedPublicId: job.preUploadedPublicId,
      durationSec: job.durationSec,
      videoWidth: job.videoWidth,
      videoHeight: job.videoHeight,
      uploadSessionId: job.uploadSessionId,
      resumeFile: job.preUploadedVideoUrl ? undefined : storedFile,
      compressedReady: job.compressedReady || Boolean(job.preUploadedVideoUrl),
      progress: resumeProgress,
    }).finally(() => {
      activeUploadIdsRef.current.delete(jobId);
    });
  };
  handleResumeBackgroundUploadRef.current = handleResumeBackgroundUpload;

  const handleRetryBackgroundUpload = (jobId: string) => {
    void handleResumeBackgroundUpload(jobId);
  };

  const handleOpenUploadedVideo = (jobId: string) => {
    const job = backgroundUploads.find((j) => j.id === jobId);
    if (!job) return;
    const targetVideo = job.savedVideo;
    const targetId = targetVideo?.id || job.videoId;
    if (targetVideo) {
      setState((prev) => ({
        ...prev,
        videos: [targetVideo, ...prev.videos.filter((v) => v.id !== targetVideo.id)],
      }));
    }
    clearJobTimer(jobId);
    activeUploadIdsRef.current.delete(jobId);
    removeOfflineUpload(jobId);
    setBackgroundUploads((prev) => prev.filter((item) => item.id !== jobId));
    if (targetId) {
      setDeepLinkedVideoId(null);
      setActiveTab('home');
      setPinnedPostedVideoSignal({ videoId: targetId, nonce: Date.now() });
    }
  };

  const handleDismissBackgroundUpload = (jobId: string) => {
    const ctrl = uploadAbortControllersRef.current.get(jobId);
    if (ctrl) {
      try {
        ctrl.abort();
      } catch {
        // Ignore
      }
      uploadAbortControllersRef.current.delete(jobId);
    }
    pausedUploadIdsRef.current.delete(jobId);
    activeUploadIdsRef.current.delete(jobId);
    clearJobTimer(jobId);
    removeOfflineUpload(jobId);
    setBackgroundUploads((prev) => prev.filter((item) => item.id !== jobId));
  };

  // Post 24-Hour SPARK Story (always visible to everyone)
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
        privacy: 'Everyone',
        mediaUrl: shareableUrl,
      });
      setState((prev) => ({
        ...prev,
        stories: prev.stories.some((s) => s.id === res.story.id)
          ? prev.stories
          : [{ ...res.story, privacy: 'Everyone' }, ...prev.stories],
      }));
    } catch (err) {
      console.error('[SPARK Post Story Error]', err);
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
      const liveActor = getActorIdentity();
      void notifyFollowersInSupabase({
        actorId: currentUser.id,
        actorName: liveActor.actorName,
        actorAvatar: liveActor.actorAvatar,
        type: 'live',
        title: 'Live Now',
        body: `${liveActor.actorName} is live now.`,
        entityType: 'live',
        entityId: createdLive.id,
      }).then((r) => {
        if (!r.ok && r.error) console.error('[SPARK Live Notification]', r.error);
      });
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
      const liveActor = getActorIdentity();
      void notifyFollowersInSupabase({
        actorId: currentUser.id,
        actorName: liveActor.actorName,
        actorAvatar: liveActor.actorAvatar,
        type: 'live',
        title: 'Live Now',
        body: `${liveActor.actorName} is live now.`,
        entityType: 'live',
        entityId: fallbackLive.id,
      }).then((r) => {
        if (!r.ok && r.error) console.error('[SPARK Live Fallback Notification]', r.error);
      });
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
    void deleteLiveGuestsForLiveInSupabase(liveId);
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
        const existingComments = Array.isArray(l.comments) ? l.comments : [];
        if (existingComments.some((c) => c.id === id)) return l;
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
          comments: [...existingComments, newComment],
        };
      }),
    }));
    api.post(`/api/live/${liveId}/comment`, { id, text: trimmed }).catch(() => {});
  };

  const handlePinLiveComment = (
    liveId: string,
    commentId: string | null,
    commentObj?: LiveComment
  ) => {
    let updatedStream: LiveStream | null = null;
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) => {
        if (l.id !== liveId) return l;
        const existingComments = Array.isArray(l.comments) ? l.comments : [];
        const found = commentId
          ? existingComments.find((c) => c.id === commentId) || commentObj || null
          : null;
        const nextPinned =
          !commentId || l.pinnedComment?.id === commentId ? null : found;
        updatedStream = {
          ...l,
          pinnedComment: nextPinned,
        };
        return updatedStream;
      }),
    }));
    if (updatedStream) {
      void broadcastLiveRoomEvent({ action: 'update', stream: updatedStream });
    }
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
    let updatedStream: LiveStream | null = null;
    const optimisticGuest = {
      id: `lg-${Date.now()}-${guest.userId}`,
      userId: guest.userId,
      name: guest.name,
      avatar: guest.avatar,
      isMuted: false,
      isSpeaking: false,
      joinedAt: Date.now(),
      status: 'joined' as const,
      mode: 'video' as const,
    };
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) => {
        if (l.id !== liveId) return l;
        const existing = l.guests || [];
        if (existing.some((g) => g.userId === guest.userId)) return l;
        updatedStream = {
          ...l,
          guests: [...existing, optimisticGuest],
        };
        return updatedStream;
      }),
    }));
    if (updatedStream) {
      void broadcastLiveRoomEvent({ action: 'update', stream: updatedStream });
    }
    api.post(`/api/live/${liveId}/cohost/invite`, guest).catch(() => {});
    return true;
  };

  const handleToggleMuteLiveGuest = (liveId: string, guestId: string) => {
    let updatedStream: LiveStream | null = null;
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) => {
        if (l.id !== liveId) return l;
        updatedStream = {
          ...l,
          guests: (l.guests || []).map((g) =>
            g.id === guestId
              ? { ...g, isMuted: !g.isMuted, isSpeaking: !g.isMuted ? false : g.isSpeaking }
              : g
          ),
        };
        return updatedStream;
      }),
    }));
    if (updatedStream) {
      void broadcastLiveRoomEvent({ action: 'update', stream: updatedStream });
    }
    api.post(`/api/live/${liveId}/cohost/mute`, { guestId }).catch(() => {});
  };

  const handleRemoveLiveGuest = (liveId: string, guestId: string) => {
    let updatedStream: LiveStream | null = null;
    setState((prev) => ({
      ...prev,
      liveStreams: prev.liveStreams.map((l) => {
        if (l.id !== liveId) return l;
        updatedStream = {
          ...l,
          guests: (l.guests || []).filter((g) => g.id !== guestId),
        };
        return updatedStream;
      }),
    }));
    if (updatedStream) {
      void broadcastLiveRoomEvent({ action: 'update', stream: updatedStream });
    }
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

    const res = await sendGiftInSupabase({
      receiverId: live.creatorId,
      liveId,
      giftName: gift.name,
      coins: gift.coins,
    });

    if (!res.ok) {
      return {
        ok: false,
        error: res.error || 'Could not send gift. Please try again.',
      };
    }

    const nextCoins =
      typeof res.newCoins === 'number' ? res.newCoins : currentUser.coins;
    const nextEarnedCoins =
      typeof res.newEarnedCoins === 'number'
        ? res.newEarnedCoins
        : (currentUser.earnedCoins ?? 0);
    const nextTotalGifted =
      typeof res.totalCoinsGifted === 'number'
        ? res.totalCoinsGifted
        : (currentUser.totalCoinsGifted || 0) + gift.coins;
    const gifterLv = getGifterLevel(nextTotalGifted).level;

    walletSyncedRef.current = {
      userId: currentUser.id,
      coins: nextCoins,
      earnedCoins: nextEarnedCoins,
      totalCoinsGifted: nextTotalGifted,
    };

    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) => ({
        ...u,
        coins: u.id === currentUser.id ? nextCoins : u.coins,
        earnedCoins: u.id === currentUser.id ? nextEarnedCoins : u.earnedCoins,
        totalCoinsGifted: u.id === currentUser.id ? nextTotalGifted : u.totalCoinsGifted,
        totalGiftsReceived:
          u.id === live.creatorId ? u.totalGiftsReceived + 1 : u.totalGiftsReceived,
      })),
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId
          ? {
              ...l,
              giftsCount: l.giftsCount + 1,
              roseGoalCount:
                gift.id === 'rose' ? (l.roseGoalCount || 0) + 1 : l.roseGoalCount,
              comments: [
                ...(Array.isArray(l.comments) ? l.comments : []),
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

    if (live.creatorId !== currentUser.id) {
      const giftActor = getActorIdentity();
      void createNotificationInSupabase({
        userId: live.creatorId,
        actorId: giftActor.actorId,
        actorName: giftActor.actorName,
        actorAvatar: giftActor.actorAvatar,
        type: 'gift',
        title: 'Gift Received',
        body: `${giftActor.actorName} sent you ${gift.emoji} ${gift.name}`,
        entityType: 'live',
        entityId: liveId,
        dedupKey: res.gift?.id || `${giftId}-${Date.now()}`,
      }).then((r) => {
        if (!r.ok && r.error) console.error('[SPARK Gift Notification]', r.error);
      });
    }

    void refreshUserWallet(currentUser.id, false);
    return { ok: true, giftId: res.gift?.id };
  };

  const handlePaidLiveGiftSuccess = ({
    liveId,
    gift,
    payment,
  }: {
    liveId: string;
    gift: GiftItem;
    payment: GiftPaymentResult;
  }) => {
    if (!currentUser || !payment.ok || payment.status !== 'successful') return;
    const live = state.liveStreams.find((l) => l.id === liveId);
    if (!live) return;

    const receipt: PaymentReceipt = {
      id: `rcpt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      txRef: payment.txRef,
      payerId: currentUser.id,
      payerName: currentUser.name,
      recipientId: live.creatorId,
      recipientName:
        state.users.find((u) => u.id === live.creatorId)?.name || 'Creator',
      purpose: 'gift',
      targetId: liveId,
      targetLabel: `${gift.emoji} ${gift.name} Live Gift`,
      method: payment.method,
      country: payment.country,
      currency: payment.currency,
      amountLocal: payment.amountLocal,
      ugxAmount: payment.amountUgx,
      feeUgx: payment.feeUgx,
      netUgx: payment.netUgx,
      status: 'successful',
      provider: payment.provider,
      createdAt: payment.paidAt,
    };

    setState((prev) => ({
      ...prev,
      paymentReceipts: [receipt, ...(prev.paymentReceipts || [])],
      users: prev.users.map((u) => {
        if (u.id === live.creatorId && u.id === currentUser.id) {
          return {
            ...u,
            earnedCoins: (u.earnedCoins ?? 0) + payment.creatorCoinsEarned,
            diamonds: (u.diamonds || 0) + payment.creatorCoinsEarned,
            realEarningsUgx: (u.realEarningsUgx || 0) + payment.creatorEarningsUgx,
            totalGiftsReceived: (u.totalGiftsReceived || 0) + 1,
            totalCoinsGifted: (u.totalCoinsGifted || 0) + gift.coins,
          };
        }
        if (u.id === live.creatorId) {
          return {
            ...u,
            earnedCoins: (u.earnedCoins ?? 0) + payment.creatorCoinsEarned,
            diamonds: (u.diamonds || 0) + payment.creatorCoinsEarned,
            realEarningsUgx: (u.realEarningsUgx || 0) + payment.creatorEarningsUgx,
            totalGiftsReceived: (u.totalGiftsReceived || 0) + 1,
          };
        }
        if (u.id === currentUser.id) {
          return {
            ...u,
            totalCoinsGifted: (u.totalCoinsGifted || 0) + gift.coins,
          };
        }
        return u;
      }),
      liveStreams: prev.liveStreams.map((l) =>
        l.id === liveId
          ? {
              ...l,
              giftsCount: l.giftsCount + 1,
              diamondsEarned: l.diamondsEarned + payment.creatorCoinsEarned,
              roseGoalCount:
                gift.id === 'rose' ? (l.roseGoalCount || 0) + 1 : l.roseGoalCount,
              comments: [
                ...(Array.isArray(l.comments) ? l.comments : []),
                {
                  id: `lc-gift-${payment.txRef}`,
                  userId: currentUser.id,
                  userName: currentUser.name,
                  userAvatar: currentUser.avatar,
                  text: `sent ${gift.emoji} ${gift.name} (${payment.amountUgx.toLocaleString()} UGX via ${payment.method})`,
                  isGift: true,
                },
              ],
            }
          : l
      ),
    }));

    if (live.creatorId !== currentUser.id) {
      const giftActor = getActorIdentity();
      void createNotificationInSupabase({
        userId: live.creatorId,
        actorId: giftActor.actorId,
        actorName: giftActor.actorName,
        actorAvatar: giftActor.actorAvatar,
        type: 'gift',
        title: 'Gift Received',
        body: `${giftActor.actorName} sent you ${gift.emoji} ${gift.name} (${payment.amountUgx.toLocaleString()} UGX)`,
        entityType: 'live',
        entityId: liveId,
        dedupKey: payment.txRef,
      }).catch(() => {});
    }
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
      reportConnectionWeak('Coin purchase', err);
      return { ok: false };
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
      reportConnectionWeak('Boost payment', err);
      return { ok: false };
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
    if (currentUser) {
      void markAllNotificationsReadInSupabase(currentUser.id).then((res) => {
        if (!res.ok && res.error) console.error('[SPARK Notifications Mark All]', res.error);
      });
    }
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  };

  useEffect(() => {
    if (!showNotifications || unreadNotificationsCount === 0) return;
    handleMarkAllNotificationsRead();
  }, [showNotifications]);

  useEffect(() => {
    if (authHydrating || !currentUser || showPushPrompt) return;
    if (isNamePromptDismissed(currentUser.id)) return;
    if (needsDisplayNamePrompt(currentUser) || needsCountryOnboarding) {
      setShowNamePrompt(true);
    }
  }, [authHydrating, currentUser?.id, currentUser?.name, showPushPrompt, needsCountryOnboarding]);

  const handleSavePromptedName = async (
    trimmedName: string,
    selectedCountry: CountryCode
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: 'Please sign in first.' };
    const cleanCountry = (selectedCountry || currentUser.country || 'Uganda').trim() || 'Uganda';
    const syncRes = await syncProfileMetadataToSupabase(currentUser.id, {
      name: trimmedName,
      country: cleanCountry,
    });
    if (!syncRes.ok && syncRes.error) {
      const safeErr = handleSparkError('Save profile name', syncRes.error);
      return { ok: false, error: safeErr || undefined };
    }
    if (supabase) {
      try {
        await supabase.auth.updateUser({
          data: { name: trimmedName, full_name: trimmedName, country: cleanCountry },
        });
      } catch {
        // Non-blocking metadata sync
      }
    }
    setState((prev) => ({
      ...prev,
      users: prev.users.map((u) =>
        u.id === currentUser.id
          ? { ...u, name: trimmedName, country: cleanCountry }
          : u
      ),
    }));
    writeSavedAccountHint({
      ...currentUser,
      name: trimmedName,
      phone:
        currentUser.phone ||
        stripSyntheticPhoneEmail(currentUser.email) ||
        '',
    });
    void api.patch('/api/profile', { name: trimmedName, country: cleanCountry }).catch(() => {});
    markNamePromptDismissed(currentUser.id);
    setNeedsCountryOnboarding(false);
    setShowNamePrompt(false);
    return { ok: true };
  };

  const handleClickNotification = (item: NotificationItem) => {
    if (currentUser) {
      void markNotificationReadInSupabase(item.id, currentUser.id).then((res) => {
        if (!res.ok && res.error) console.error('[SPARK Notification Mark Read]', res.error);
      });
      void markSupabaseInboxNotificationRead(item.id, currentUser.id);
    }
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === item.id ? { ...n, read: true } : n
      ),
    }));
    setShowNotifications(false);

    const videoTargetId =
      item.entityType === 'video'
        ? item.entityId || item.targetVideoId
        : item.targetVideoId;
    const liveTargetId =
      item.entityType === 'live'
        ? item.entityId || item.targetLiveId
        : item.targetLiveId;
    const threadTargetId =
      item.entityType === 'chat'
        ? item.entityId || item.targetThreadId
        : item.targetThreadId;
    const profileTargetId =
      item.entityType === 'profile'
        ? item.entityId || item.actorId || item.targetUserId
        : item.actorId || item.targetUserId;

    if (videoTargetId && (item.entityType === 'video' || item.type === 'like' || item.type === 'comment' || item.type === 'new_post')) {
      setDeepLinkedVideoId(videoTargetId);
      if (item.type === 'reply' || item.type === 'comment') {
        setOpenCommentsSignal({ videoId: videoTargetId, nonce: Date.now() });
      }
      setActiveTab('home');
      return;
    }

    if (liveTargetId && (item.entityType === 'live' || item.type === 'live' || item.type === 'gift')) {
      const live = state.liveStreams.find((l) => l.id === liveTargetId);
      if (live && live.isLive) {
        setActiveLiveId(live.id);
        return;
      }
      if (profileTargetId) {
        setProfileModalTab('profile');
        setProfileModalUserId(profileTargetId);
      }
      return;
    }

    if (item.type === 'enquiry' || item.type === 'reply' || item.entityType === 'enquiry' || item.targetEnquiryId) {
      setActiveTab('chat');
      return;
    }

    if (item.type === 'message' || item.entityType === 'chat') {
      const existingByThread = threadTargetId
        ? state.chats.find((c) => c.id === threadTargetId)
        : undefined;
      if (existingByThread) {
        markThreadMessagesAsRead(existingByThread);
        setActiveTab('chat');
        setActiveThreadId(existingByThread.id);
      } else if (profileTargetId && profileTargetId !== currentUser?.id) {
        void openChatWithUser(profileTargetId, false);
      } else {
        setActiveTab('chat');
      }
      return;
    }

    if (profileTargetId) {
      setProfileModalTab('profile');
      setProfileModalUserId(profileTargetId);
    }
  };

  if (isUnknownRoute) {
    return (
      <NotFoundPage
        onGoHome={() => {
          try {
            window.history.pushState({}, '', '/');
          } catch {
            // Ignore history API errors
          }
          setIsUnknownRoute(false);
          setDeepLinkedVideoId(null);
          setActiveTab('home');
        }}
      />
    );
  }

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
    return (
      <AuthScreen
        savedAccountHint={readSavedAccountHint()}
      />
    );
  }

  const buildFallbackUser = (userId: string): User => {
    const matchedLive = state.liveStreams.find((l) => l.creatorId === userId);
    const name = matchedLive?.creatorName || 'SPARK Creator';
    const handleSlug =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 14) || 'creator';
    return {
      id: userId,
      name,
      handle: `@${handleSlug}`,
      phone: '',
      role: 'creator',
      country: currentUser.country || 'Uganda',
      avatar: matchedLive?.creatorAvatar || matchedLive?.coverImage || '',
      bio: '',
      skills: [],
      rating: 0,
      reviewsCount: 0,
      verifiedJobsCount: 0,
      followersCount: 0,
      followingIds: [],
      savedVideoIds: [],
      coins: 0,
      diamonds: matchedLive?.diamondsEarned || 0,
      totalGiftsReceived: matchedLive?.giftsCount || 0,
      online: Boolean(matchedLive?.isLive),
      lastSeen: matchedLive?.isLive ? 'Live now' : 'Recently',
    };
  };

  const modalCreator = profileModalUserId
    ? state.users.find((u) => u.id === profileModalUserId) || buildFallbackUser(profileModalUserId)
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

  const enquiryCreator = enquiryCreatorId
    ? state.users.find((u) => u.id === enquiryCreatorId) || buildFallbackUser(enquiryCreatorId)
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
                      setShowAddUrlForm(false);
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
                <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[11px] font-bold tabular-nums">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            {currentUser && pushPermission === 'default' && (
              <button
                type="button"
                disabled={pushEnabling}
                onClick={() => void handleEnablePushClick()}
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 flex items-center gap-2.5 text-xs font-bold text-white transition-colors"
              >
                <Bell className="h-4 w-4 shrink-0" />
                {pushEnabling ? 'Enabling...' : 'Enable notifications'}
              </button>
            )}

            {currentUser && pushPermission === 'denied' && (
              <p className="px-3.5 text-[11px] text-zinc-500">
                Notifications blocked in browser settings
              </p>
            )}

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
                  {(currentUser.coins ?? 0).toLocaleString()}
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
                badgeColor={currentUser.verificationBadgeColor}
                size="sm"
              />
            </div>
            <p className="text-[11px] text-zinc-400 truncate">{currentUser.handle}</p>
          </div>
        </button>
      </aside>

      {/* Main Content Stage */}
      <main className="flex-1 min-h-0 relative overflow-hidden">
        {pendingUploadDraft && backgroundUploads.length === 0 && activeTab !== 'create' && studioOverlay === 'none' && (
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

        {/* Global floating upload stack stays visible when switching Discover, Inbox, Business, Me */}
        {backgroundUploads.length > 0 && activeTab !== 'home' && studioOverlay === 'none' && (
          <SectionErrorBoundary silent label="Uploads">
            <BackgroundUploadStack
              jobs={backgroundUploads}
              positionClassName="left-3 sm:left-4 top-3"
              onRetry={handleRetryBackgroundUpload}
              onPause={handlePauseBackgroundUpload}
              onResume={handleResumeBackgroundUpload}
              onDismiss={handleDismissBackgroundUpload}
              onOpenVideo={handleOpenUploadedVideo}
            />
          </SectionErrorBoundary>
        )}

        {activeTab === 'home' && (
          <SectionErrorBoundary label="Feed">
          <HomeFeed
            currentUser={currentUser}
            users={publicUsers}
            videos={publicVideos}
            uploadedSounds={state.uploadedSounds || []}
            stories={publicStories}
            liveStreams={publicLiveStreams}
            unreadNotificationsCount={unreadNotificationsCount}
            activeVideoId={deepLinkedVideoId}
            backgroundUploads={backgroundUploads}
            onRetryBackgroundUpload={handleRetryBackgroundUpload}
            onPauseBackgroundUpload={handlePauseBackgroundUpload}
            onResumeBackgroundUpload={handleResumeBackgroundUpload}
            onDismissBackgroundUpload={handleDismissBackgroundUpload}
            onOpenUploadedVideo={handleOpenUploadedVideo}
            pinnedPostedVideoSignal={pinnedPostedVideoSignal}
            openCommentsSignal={openCommentsSignal}
            onToggleLike={handleToggleLike}
            onToggleSave={handleToggleSaveVideo}
            onAddComment={handleAddComment}
            onToggleCommentLike={handleToggleCommentLike}
            onDeleteComment={handleDeleteComment}
            onLoadVideoComments={handleLoadVideoComments}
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
            pushPermission={pushPermission}
            pushEnabling={pushEnabling}
            onEnablePush={() => void handleEnablePushClick()}
            onHashtagClick={(tag) => {
              setDiscoverInitialQuery(tag);
              setActiveTab('discover');
            }}
            onDeleteStory={handleDeleteStory}
            onOpenCamera={() => {
              setDuetTargetVideo(null);
              setCameraInitialTray('none');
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
            onVideoReady={() => setVideosError(null)}
            activeStatusVideos={activeStatusVideos}
            activeStatusUserIds={activeStatusUserIds}
            onOpenStatus={(uid) => setStatusViewerUserId(uid)}
            dataSaver={dataSaver}
            liteBadgeLabel={liteBadgeLabel}
            tapToPlayVideos={tapToPlayVideos}
            isSplashVisible={showSplash}
          />
          </SectionErrorBoundary>
        )}

        {activeTab === 'discover' && (
          <SectionErrorBoundary label="Explore">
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
            activeStatusUserIds={activeStatusUserIds}
            onOpenStatus={(uid) => setStatusViewerUserId(uid)}
            dataSaver={dataSaver}
          />
          </SectionErrorBoundary>
        )}

        {activeTab === 'create' && studioOverlay === 'none' && (
          <SectionErrorBoundary label="Create">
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
          </SectionErrorBoundary>
        )}

        {activeTab === 'chat' && (
          <SectionErrorBoundary label="Inbox">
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
            pushPermission={pushPermission}
            pushEnabling={pushEnabling}
            onEnablePush={() => void handleEnablePushClick()}
            onClickNotification={handleClickNotification}
            onOpenProfile={(userId) => {
              setProfileModalTab('profile');
              setProfileModalUserId(userId);
            }}
          />
          </SectionErrorBoundary>
        )}

        {activeTab === 'profile' && (
          <SectionErrorBoundary label="Profile">
          <ProfileView
            currentUser={currentUser}
            videos={publicVideos}
            allUsers={state.users}
            cashOuts={(Array.isArray(state.cashOuts) ? state.cashOuts : []).filter(
              (c) => c && c.userId === currentUser.id
            )}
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
            onToggleMasterNotifications={handleToggleMasterNotifications}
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
            walletLoading={walletLoading}
            walletError={walletError}
            onRefreshWallet={handleRefreshWallet}
            onRetryLoadVideos={() => void loadRemoteVideosFromSupabase(currentUser.id)}
            onOpenAddVideoUrl={() => {
              setPasteError(null);
              setShowAddUrlForm(true);
            }}
            dataSaver={dataSaver}
            liteBadgeLabel={liteBadgeLabel}
            isDataSaverAuto={manualDataSaverChoice === null}
            onResetDataSaverAuto={() => {
              saveDataSaverChoice(null);
              setManualDataSaverChoice(null);
              setState((prev) => ({
                ...prev,
                dataSaver: getNetworkConnectionInfo().isSlow,
              }));
            }}
            tapToPlayVideos={tapToPlayVideos}
            onToggleDataSaver={() => {
              const next = !dataSaver;
              saveDataSaverChoice(next);
              setManualDataSaverChoice(next);
              setState((prev) => ({
                ...prev,
                dataSaver: next,
              }));
            }}
            onToggleTapToPlay={() =>
              setState((prev) => ({
                ...prev,
                tapToPlayVideos: !prev.tapToPlayVideos,
              }))
            }
            activeStatuses={activeStatusVideos}
            activeStatusUserIds={activeStatusUserIds}
            onOpenStatus={(uid) => setStatusViewerUserId(uid)}
            onOpenCamera={() => {
              setCapturedMedia(null);
              setCapturedBatch(undefined);
              setDuetTargetVideo(null);
              setCameraInitialTray('none');
              setStudioOverlay('camera');
            }}
            onUploadStatusVideo={handleUploadStatusVideo}
          />
          </SectionErrorBoundary>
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

        {/* Big + Button -> Full-Screen Media Picker */}
        <button
          type="button"
          onClick={() => {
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
          hasActiveStatus={activeStatusUserIds.has(modalCreator.id)}
          onOpenStatus={(uid) => setStatusViewerUserId(uid)}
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
          activeStatusUserIds={activeStatusUserIds}
          onOpenStatus={(uid) => setStatusViewerUserId(uid)}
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
          onPaidGiftSuccess={handlePaidLiveGiftSuccess}
          onToggleFollow={handleToggleFollow}
          onUpdateLiveVideo={handleUpdateLiveVideo}
          onPaymentReceiptConfirmed={handlePaymentReceiptConfirmed}
          onOpenWallet={() => setShowWallet(true)}
          walletLoading={walletLoading}
          walletError={walletError}
          onRefreshWallet={handleRefreshWallet}
          dataSaver={dataSaver}
          liteBadgeLabel={liteBadgeLabel}
        />
      )}

      {statusViewerUserId && (() => {
        const userStatuses = activeStatusVideos.filter((s) => s.userId === statusViewerUserId);
        if (userStatuses.length === 0) return null;
        const statusOwner =
          state.users.find((u) => u.id === statusViewerUserId) ||
          buildFallbackUser(statusViewerUserId);
        return (
          <StatusViewerModal
            user={statusOwner}
            statuses={userStatuses}
            currentUserId={currentUser.id}
            onClose={() => setStatusViewerUserId(null)}
            onToggleLike={handleToggleStatusLike}
            onDeleteStatus={
              statusOwner.id === currentUser.id ? handleDeleteStatusVideo : undefined
            }
          />
        );
      })()}

      {showWallet && (
        <WalletModal
          currentUser={currentUser}
          walletLoading={walletLoading}
          walletError={walletError}
          onRefreshWallet={handleRefreshWallet}
          paymentReceipts={state.paymentReceipts || []}
          onClose={() => setShowWallet(false)}
          onBuyCoins={handleBuyCoins}
          onPaymentReceiptConfirmed={handlePaymentReceiptConfirmed}
        />
      )}

      {showNotifications && (
        <NotificationsModal
          notifications={state.notifications}
          users={state.users}
          notificationPrefs={currentUser.notificationPrefs}
          onClose={() => setShowNotifications(false)}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onClickNotification={handleClickNotification}
          pushPermission={pushPermission}
          pushEnabling={pushEnabling}
          onEnablePush={() => void handleEnablePushClick()}
        />
      )}

      {showPushPrompt && currentUser && (
        <PushPromptModal
          onAllow={async () => {
            const res = await handleToggleMasterNotifications(true);
            markSignupPushPromptDismissed(currentUser.id);
            if (res.ok && !res.warning) {
              setShowPushPrompt(false);
            }
            return res;
          }}
          onSkip={() => {
            markSignupPushPromptDismissed(currentUser.id);
            setShowPushPrompt(false);
          }}
        />
      )}

      {showNamePrompt && currentUser && !showPushPrompt && (
        <NamePromptModal
          role={currentUser.role}
          initialName={
            needsDisplayNamePrompt(currentUser) ? '' : currentUser.name
          }
          initialCountry={currentUser.country || 'Uganda'}
          onSave={handleSavePromptedName}
          onDismiss={() => {
            markNamePromptDismissed(currentUser.id);
            setNeedsCountryOnboarding(false);
            setShowNamePrompt(false);
          }}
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
          initialTray={cameraInitialTray}
          onClose={() => {
            setStudioOverlay('none');
            setCameraInitialTray('none');
            setDuetTargetVideo(null);
          }}
          onCaptureComplete={(payload) => {
            setCapturedMedia(payload);
            setCapturedBatch(undefined);
            setCameraInitialTray('none');
            setPostInitialStep('edit');
            setStudioOverlay('edit');
          }}
          onOpenGoLive={() => {
            setStudioOverlay('none');
            setCameraInitialTray('none');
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
          batchItems={capturedBatch}
          initialStep={postInitialStep}
          dataSaver={dataSaver}
          onBackToCamera={() => {
            setCameraInitialTray('none');
            setStudioOverlay('camera');
          }}
          onClose={() => {
            setStudioOverlay('none');
            setCapturedMedia(null);
            setCapturedBatch(undefined);
            setDuetTargetVideo(null);
          }}
          onPostStory={handlePostStory}
          onPostFeed={handlePostVideo}
        />
      )}

      {/* Full-Screen Media Picker (opened by + button) */}
      {showPlusChooser && (
        <MediaPickerModal
          onClose={() => setShowPlusChooser(false)}
          onOpenCamera={(initialTray = 'none') => {
            setShowPlusChooser(false);
            setDuetTargetVideo(null);
            setCameraInitialTray(initialTray);
            setPostInitialStep('edit');
            setStudioOverlay('camera');
          }}
          onConfirmSelection={(items) => {
            if (!items || items.length === 0) return;
            setShowPlusChooser(false);
            setDuetTargetVideo(null);
            setCapturedMedia(items[0]);
            setCapturedBatch(items.length > 1 ? items : undefined);
            setPostInitialStep('edit');
            setStudioOverlay('edit');
          }}
        />
      )}

      {/* Add Video Link Modal (triggered from Profile) */}
      {showAddUrlForm && (
        <div
          onClick={() => setShowAddUrlForm(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-zinc-950 border-t sm:border border-zinc-800 p-5 pb-7 space-y-4 animate-slide-up"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-extrabold text-white">
                  Add Video Link
                </h3>
                <p className="text-xs text-zinc-400">
                  Paste a direct video link to save it to your account
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddUrlForm(false)}
                aria-label="Close"
                className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSavePastedVideo} className="space-y-2.5">
              {pasteError && (
                <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3 py-2 text-xs font-medium text-zinc-200">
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
                    Saving video...
                  </>
                ) : (
                  'Save Video'
                )}
              </button>
            </form>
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

      {pushToast && (
        <div
          role="status"
          className="fixed top-16 left-1/2 -translate-x-1/2 z-[130] max-w-[calc(100%-32px)] px-4 py-2.5 rounded-full text-white text-xs font-bold shadow-2xl flex items-center gap-2 bg-emerald-600 border border-emerald-400/40"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span className="truncate">{pushToast.message}</span>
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
                      ? 'bg-amber-500/15 border border-amber-400/30 text-amber-300'
                      : 'bg-[#7C3AED]/20 border border-[#7C3AED]/40 text-[#A78BFA]'
                  }`}
                >
                  {dl.stage === 'complete' ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : dl.stage === 'error' ? (
                    <Download className="h-4 w-4" />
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
                        : dl.videoTitle}
                    </p>
                    <span className="font-mono text-[11px] font-bold text-zinc-200 tabular-nums shrink-0">
                      {dl.progress}%
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 truncate">
                    {dl.stage === 'error'
                      ? dl.error || 'Could not complete download. Please try again.'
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
                      ? 'bg-amber-400/70'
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
