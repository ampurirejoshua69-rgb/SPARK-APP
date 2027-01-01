import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bookmark,
  Check,
  Download,
  EyeOff,
  Film,
  Flag,
  Heart,
  Link2,
  Loader2,
  MessageCircle,
  MoreVertical,
  Music2,
  Play,
  Radio,
  RotateCw,
  Rocket,
  Share2,
  ThumbsDown,
  Upload,
  Video,
  X,
  Send,
  Briefcase,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Edit3,
  UserX,
  Search,
  Users,
} from 'lucide-react';
import { CATEGORIES, LIVE_CATEGORIES, TRENDING_SOUNDS } from '../data/seedData';
import {
  isValidRemoteVideoUrl,
  saveVideoToSupabase,
  subscribeToVideoCommentsRealtime,
  validateVideoFileForUpload,
} from '../lib/supabase';
import {
  MAX_FEED_VIDEO_DURATION_SEC,
  trimVideoToMaxDuration,
} from '../lib/mediaCompression';
import { UserAvatar } from './UserAvatar';
import { ensureHttpsMediaUrl, isCloudinaryUrl, isImageMediaUrl } from '../lib/cloudinary';
import { getCountryFlag } from '../lib/currency';
import { reportConnectionWeak } from '../lib/friendlyErrors';
import {
  buildInfiniteFeedList,
  getBlockedAndHiddenIds,
  hideCreator,
  markNotInterested,
  rankVideosForYou,
  recordInteraction,
  recordSearchInterest,
  recordWatchEvent,
  rerankUpcomingFeed,
  blockCreator,
} from '../lib/recommendationAlgorithm';
import { getFilterClassName, soundEngine } from '../lib/soundPlayer';
import { triggerNativeShare } from '../lib/shareUtils';
import { downloadBrandedSparkVideo } from '../lib/videoDownloader';
import {
  cacheVideoForOfflinePlayback,
  getCachedVideoBlobUrlSync,
  isSlowNetworkConnection,
  lookupCachedVideoUrl,
  warmFeedVideosBatch,
} from '../lib/videoPreloader';
import {
  getCloudinaryH264FallbackUrl,
  getCloudinaryQualityVideoUrl,
  getLiteImageUrl,
  getNetworkConnectionInfo,
  getPreferredVideoQuality,
  getVideoSourceForQuality,
  isLikelyOffline,
  NetworkConnectionInfo,
  subscribeNetworkChange,
  VideoQualityTier,
} from '../lib/liteMode';
import {
  BackgroundUploadJob,
  FeedTab,
  LiveCategory,
  LiveStream,
  PrivacySetting,
  SoundTrack,
  StatusVideoItem,
  StoryItem,
  User,
  VideoCategory,
  VideoPost,
} from '../types';
import { OverlayStaticRenderer } from './OverlayStudioLayer';
import { getCropFrameClass } from './PostEditScreen';
import { ShareFriendTarget, ShareSheetModal } from './ShareSheetModal';
import { VerifiedBadge } from './VerifiedBadge';
import { BackgroundUploadStack } from './BackgroundUploadStack';

interface HomeFeedProps {
  currentUser: User;
  users: User[];
  videos: VideoPost[];
  stories: StoryItem[];
  liveStreams: LiveStream[];
  unreadNotificationsCount: number;
  activeVideoId?: string | null;
  backgroundUploads?: BackgroundUploadJob[];
  onRetryBackgroundUpload?: (jobId: string) => void;
  onPauseBackgroundUpload?: (jobId: string) => void;
  onResumeBackgroundUpload?: (jobId: string) => void;
  onDismissBackgroundUpload?: (jobId: string) => void;
  onOpenUploadedVideo?: (jobId: string) => void;
  pinnedPostedVideoSignal?: { videoId: string; nonce: number } | null;
  openCommentsSignal?: { videoId: string; nonce: number } | null;
  onToggleLike: (videoId: string) => void;
  onToggleSave: (videoId: string) => void;
  onAddComment: (
    videoId: string,
    text: string,
    replyOptions?: {
      parentId: string;
      replyToUserId: string;
      replyToUsername: string;
      targetCommentId: string;
    }
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onToggleCommentLike?: (
    videoId: string,
    commentId: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onDeleteComment?: (
    videoId: string,
    commentId: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onLoadVideoComments?: (
    videoId: string
  ) => Promise<{ ok: boolean; error?: string }> | void;
  onEditVideo?: (
    videoId: string,
    updates: {
      caption: string;
      hashtags: string[];
      category: VideoCategory;
      privacy: PrivacySetting;
    }
  ) => Promise<boolean>;
  onDeleteOwnVideo?: (videoId: string) => Promise<boolean>;
  onTrackVideoView?: (
    videoId: string,
    opts: { incrementView?: boolean; watchTimeDeltaSec?: number; completed?: boolean }
  ) => void;
  onBlockUser?: (userId: string) => void;
  onShareVideo: (videoId: string) => void;
  onToggleFollow: (creatorId: string) => void;
  onHireCreator: (creatorId: string) => void;
  onOpenProfile: (creatorId: string) => void;
  onJoinLive: (liveId: string) => void;
  onStartLive?: (
    title: string,
    category: LiveCategory,
    options?: { videoUrl?: string; coverImage?: string }
  ) => void;
  onOpenBoost: (videoId: string) => void;
  onOpenNotifications: () => void;
  onHashtagClick: (tag: string) => void;
  onDeleteStory?: (storyId: string) => void;
  onOpenCamera?: () => void;
  onReportVideo?: (videoId: string, reason: string) => void;
  onSendVideoToFriend: (video: VideoPost, friend: ShareFriendTarget) => void;
  onRepostVideo: (videoId: string) => void;
  onAddVideoToStory: (video: VideoPost) => void;
  onStartDuet: (video: VideoPost) => void;
  onDownloadVideo?: (video: VideoPost) => void;
  onOpenMe?: () => void;
  onOpenDiscoverSearch?: (query: string) => void;
  onAnalyticsEvent?: (eventType: 'playback_success' | 'playback_fail', targetId?: string) => void;
  videosLoading?: boolean;
  videosError?: string | null;
  onRetryLoadVideos?: () => void;
  onVideoReady?: () => void;
  dataSaver?: boolean;
  liteBadgeLabel?: string | null;
  tapToPlayVideos?: boolean;
  isSplashVisible?: boolean;
  uploadedSounds?: SoundTrack[];
  activeStatusVideos?: StatusVideoItem[];
  activeStatusUserIds?: Set<string>;
  onOpenStatus?: (userId: string) => void;
  pushPermission?: NotificationPermission | 'unsupported';
  pushEnabling?: boolean;
  onEnablePush?: () => void;
}

const getBaseVideoId = (id: string) => id.replace(/-cyc\d+$/, '');

interface BurstHeart {
  id: number;
  x: number;
  y: number;
}

export const HomeFeed: React.FC<HomeFeedProps> = ({
  currentUser,
  users,
  videos,
  stories,
  liveStreams,
  unreadNotificationsCount,
  activeVideoId: deepLinkedVideoId,
  backgroundUploads = [],
  onRetryBackgroundUpload,
  onPauseBackgroundUpload,
  onResumeBackgroundUpload,
  onDismissBackgroundUpload,
  onOpenUploadedVideo,
  pinnedPostedVideoSignal = null,
  openCommentsSignal = null,
  onToggleLike,
  onToggleSave,
  onAddComment,
  onToggleCommentLike,
  onDeleteComment,
  onLoadVideoComments,
  onEditVideo,
  onDeleteOwnVideo,
  onTrackVideoView,
  onBlockUser,
  onShareVideo,
  onToggleFollow,
  onHireCreator,
  onOpenProfile,
  onJoinLive,
  onStartLive,
  onOpenBoost,
  onOpenNotifications,
  onHashtagClick,
  onDeleteStory,
  onOpenCamera,
  onReportVideo,
  onSendVideoToFriend,
  onRepostVideo,
  onAddVideoToStory,
  onStartDuet,
  onDownloadVideo,
  onOpenMe,
  onOpenDiscoverSearch,
  onAnalyticsEvent,
  videosLoading = false,
  videosError = null,
  onRetryLoadVideos,
  onVideoReady,
  dataSaver = false,
  liteBadgeLabel = null,
  tapToPlayVideos = false,
  isSplashVisible = false,
  uploadedSounds = [],
  activeStatusVideos = [],
  activeStatusUserIds,
  onOpenStatus,
  pushPermission,
  pushEnabling = false,
  onEnablePush,
}) => {
  const [feedTab, setFeedTab] = useState<FeedTab>('for-you');
  // Autoplay muted for reliable playback on mobile and poor networks.
  const [feedMuted, setFeedMuted] = useState(true);
  const [pausedIds, setPausedIds] = useState<Record<string, boolean>>({});
  const [networkInfo, setNetworkInfo] = useState<NetworkConnectionInfo>(() =>
    getNetworkConnectionInfo()
  );
  const [cardQualityMap, setCardQualityMap] = useState<Record<string, VideoQualityTier>>({});
  const [bufferingIds, setBufferingIds] = useState<Record<string, boolean>>({});
  const [retryingIds, setRetryingIds] = useState<Record<string, boolean>>({});
  const [retrySrcMap, setRetrySrcMap] = useState<Record<string, string>>({});
  const [cachedSrcMap, setCachedSrcMap] = useState<Record<string, string>>({});
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [activeReadyId, setActiveReadyId] = useState<string | null>(null);
  const [burstHearts, setBurstHearts] = useState<Record<string, BurstHeart[]>>({});
  const [commentVideoId, setCommentVideoId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<{
    rootParentId: string;
    targetCommentId: string;
    replyToUserId: string;
    replyToUsername: string;
  } | null>(null);
  const [expandedReplyParentIds, setExpandedReplyParentIds] = useState<Record<string, boolean>>({});
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const commentInputRef = useRef<HTMLInputElement | null>(null);
  const lastOpenCommentsNonceRef = useRef<number | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [shareSheetVideoId, setShareSheetVideoId] = useState<string | null>(null);
  const [moreMenuVideoId, setMoreMenuVideoId] = useState<string | null>(null);
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [editHashtags, setEditHashtags] = useState('');
  const [editCategory, setEditCategory] = useState<VideoCategory>('Dance');
  const [editPrivacy, setEditPrivacy] = useState<PrivacySetting>('Everyone');
  const [editSaving, setEditSaving] = useState(false);
  const [deleteConfirmVideoId, setDeleteConfirmVideoId] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [activeStoryIndex, setActiveStoryIndex] = useState<number | null>(null);
  const [reportVideoId, setReportVideoId] = useState<string | null>(null);
  const [showGoLiveModal, setShowGoLiveModal] = useState(false);
  const [goLiveTitle, setGoLiveTitle] = useState('');
  const [goLiveCategory, setGoLiveCategory] = useState<LiveCategory>('Chat');
  const [goLiveSourceType, setGoLiveSourceType] = useState<'camera' | 'video'>('camera');
  const [goLiveVideoUrl, setGoLiveVideoUrl] = useState('');
  const [goLiveCoverUrl, setGoLiveCoverUrl] = useState('');
  const [goLiveUploading, setGoLiveUploading] = useState(false);
  const [goLiveError, setGoLiveError] = useState<string | null>(null);
  const goLiveFileInputRef = useRef<HTMLInputElement | null>(null);
  const [outroVideoId] = useState<string | null>(null);
  const [topSearchQuery, setTopSearchQuery] = useState('');
  const [topSearchOpen, setTopSearchOpen] = useState(false);
  const [topSearchTab, setTopSearchTab] = useState<'all' | 'accounts' | 'videos'>('all');
  const [showFollowingSheet, setShowFollowingSheet] = useState(false);
  const [followingFilter, setFollowingFilter] = useState('');
  const [forYouCycles, setForYouCycles] = useState(10);
  const [prefRevision, setPrefRevision] = useState(0);
  const [rerankedOverride, setRerankedOverride] = useState<VideoPost[] | null>(null);
  const [pinnedTopIds, setPinnedTopIds] = useState<string[]>([]);
  const topSearchContainerRef = useRef<HTMLDivElement | null>(null);

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const progressBarRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lastTapRef = useRef<Record<string, number>>({});
  const prevTopVideoIdRef = useRef<string | null>(videos[0]?.id ?? null);
  const handledDeepLinkRef = useRef<string | null>(null);
  const lastPinnedNonceRef = useRef<number | null>(null);
  const pendingPinnedAutoPlayRef = useRef<string | null>(null);
  const viewedIdsRef = useRef<Set<string>>(new Set());
  const completedIdsRef = useRef<Set<string>>(new Set());
  const activeWatchRef = useRef<{ cardId: string; baseVideo: VideoPost; startedAt: number } | null>(null);
  const fiveSecTriggeredRef = useRef<Set<string>>(new Set());
  const tenSecTriggeredRef = useRef<Set<string>>(new Set());
  const pausedIdsRef = useRef<Record<string, boolean>>({});
  const feedMutedRef = useRef<boolean>(true);
  const lastVideoTimeRef = useRef<Record<string, number>>({});
  const activeVideoIdRef = useRef<string | null>(activeVideoId);
  const modalBlockingRef = useRef<boolean>(false);
  const retryAttemptsRef = useRef<Record<string, number>>({});
  const retryTimersRef = useRef<Record<string, number>>({});
  const abortRetryTimersRef = useRef<Record<string, number>>({});
  const bufferingTimersRef = useRef<Record<string, number>>({});
  const stallDowngradeTimersRef = useRef<Record<string, number>>({});
  const singleTapTimersRef = useRef<Record<string, number>>({});
  const manualPauseTsRef = useRef<Record<string, number>>({});
  const recentUnmuteAttemptTsRef = useRef<Record<string, number>>({});
  const inFlightPlayRef = useRef<Record<string, boolean>>({});
  const committedSrcRef = useRef<Record<string, string>>({});
  const lastPlaybackAdvanceRef = useRef<{
    cardId: string;
    src: string;
    time: number;
    stalledMs: number;
  } | null>(null);
  const scrollSettleTimerRef = useRef<number | null>(null);
  const lastScrollTimeRef = useRef<number>(0);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const touchMovedRef = useRef<boolean>(false);
  const cardRefSettersRef = useRef<Record<string, (el: HTMLDivElement | null) => void>>({});
  const videoRefSettersRef = useRef<Record<string, (el: HTMLVideoElement | null) => void>>({});
  const progressRefSettersRef = useRef<Record<string, (el: HTMLDivElement | null) => void>>({});
  const onAnalyticsEventRef = useRef(onAnalyticsEvent);
  const uploadedSoundsRef = useRef(uploadedSounds);
  const visibleVideosRef = useRef<VideoPost[]>([]);
  const pendingSeekTimeRef = useRef<Record<string, number>>({});
  const tapToPlayRef = useRef<boolean>(tapToPlayVideos);
  tapToPlayRef.current = tapToPlayVideos;
  pausedIdsRef.current = pausedIds;
  feedMutedRef.current = feedMuted;
  activeVideoIdRef.current = activeVideoId;
  onAnalyticsEventRef.current = onAnalyticsEvent;
  uploadedSoundsRef.current = uploadedSounds;

  const isCardPaused = (videoId: string): boolean => {
    const val = pausedIdsRef.current[videoId];
    return typeof val === 'boolean' ? val : tapToPlayRef.current;
  };

  const getCardRefSetter = (id: string) => {
    if (!cardRefSettersRef.current[id]) {
      cardRefSettersRef.current[id] = (el: HTMLDivElement | null) => {
        cardRefs.current[id] = el;
      };
    }
    return cardRefSettersRef.current[id];
  };

  const getVideoRefSetter = (id: string) => {
    if (!videoRefSettersRef.current[id]) {
      videoRefSettersRef.current[id] = (el: HTMLVideoElement | null) => {
        videoRefs.current[id] = el;
        if (!el) {
          delete committedSrcRef.current[id];
        }
      };
    }
    return videoRefSettersRef.current[id];
  };

  const getProgressRefSetter = (id: string) => {
    if (!progressRefSettersRef.current[id]) {
      progressRefSettersRef.current[id] = (el: HTMLDivElement | null) => {
        progressBarRefs.current[id] = el;
      };
    }
    return progressRefSettersRef.current[id];
  };

  const resolveSoundTrack = (vid?: VideoPost): SoundTrack | null => {
    if (!vid) return null;
    const soundsList = uploadedSoundsRef.current;
    const cleanName = vid.soundName?.trim();
    const matchedById: SoundTrack | undefined = vid.soundId
      ? soundsList.find((s) => s.id === vid.soundId) ||
        TRENDING_SOUNDS.find((s) => s.id === vid.soundId)
      : undefined;
    if (vid.soundPreviewUrl) {
      return {
        ...(matchedById || {
          id: vid.soundId || `ext-${vid.id}`,
          title: cleanName || 'Music',
          artist: '',
          duration: '3:00',
          durationSec: vid.soundDurationSec || 180,
          bpm: 110,
          notes: [],
          isFullSong: true,
        }),
        id: vid.soundId || matchedById?.id || `ext-${vid.id}`,
        title: cleanName || matchedById?.title || 'Music',
        previewUrl: vid.soundPreviewUrl,
        durationSec: vid.soundDurationSec || matchedById?.durationSec || 180,
        isFullSong: true,
      };
    }
    if (matchedById) return matchedById;
    if (
      cleanName &&
      cleanName.toLowerCase() !== 'no music' &&
      cleanName.toLowerCase() !== 'original sound'
    ) {
      const lower = cleanName.toLowerCase();
      const byName =
        soundsList.find((s) => (s.title || '').toLowerCase() === lower) ||
        TRENDING_SOUNDS.find(
          (s) =>
            (s.title || '').toLowerCase() === lower ||
            `${s.title || ''} - ${s.artist || ''}`.toLowerCase() === lower
        );
      if (byName) return byName;
    }
    return null;
  };

  const startOrSyncMusicForVideo = (
    vid: VideoPost,
    videoEl?: HTMLVideoElement | null,
    isMutedOverride?: boolean
  ): boolean => {
    const track = resolveSoundTrack(vid);
    if (!track) {
      soundEngine.stop();
      return false;
    }
    const trimSpan =
      typeof vid.trimEndSec === 'number' && vid.trimEndSec > 0
        ? Math.min(360, Math.max(1, vid.trimEndSec - (vid.trimStartSec || 0)))
        : undefined;
    const effectiveMuted = isMutedOverride ?? feedMutedRef.current;
    soundEngine.playLoop(track, {
      volume: (vid.soundVolume ?? 85) / 100,
      muted: effectiveMuted,
      startSec: vid.soundStartSec || 0,
      maxSegmentSec: trimSpan,
      loop: true,
      preserveIfSame: true,
    });
    if (videoEl) {
      const videoOffsetSec = Math.max(0, videoEl.currentTime - (vid.trimStartSec || 0));
      soundEngine.syncToVideoTime(videoOffsetSec, vid.soundStartSec || 0, videoEl.paused);
    }
    return true;
  };

  const myFollowingIds = useMemo(
    () => (Array.isArray(currentUser.followingIds) ? currentUser.followingIds : []),
    [currentUser.followingIds]
  );
  const mySavedVideoIds = useMemo(
    () => (Array.isArray(currentUser.savedVideoIds) ? currentUser.savedVideoIds : []),
    [currentUser.savedVideoIds]
  );

  const canViewByPrivacy = (creatorId: string, privacy?: PrivacySetting) => {
    if (!privacy || privacy === 'Everyone') return true;
    if (creatorId === currentUser.id) return true;
    if (privacy === 'Followers' || privacy === 'Friends') {
      return myFollowingIds.includes(creatorId);
    }
    return false;
  };

  const blockedSet = new Set(currentUser.blockedUserIds || []);
  const algoHidden = getBlockedAndHiddenIds();

  const privacyFilteredVideos = useMemo(() => {
    const seen = new Set<string>();
    return videos.filter((v) => {
      if (seen.has(v.id)) return false;
      seen.add(v.id);
      return (
        !v.isHidden &&
        !blockedSet.has(v.creatorId) &&
        !algoHidden.blockedCreatorIds.includes(v.creatorId) &&
        !algoHidden.hiddenCreatorIds.includes(v.creatorId) &&
        !algoHidden.notInterestedVideoIds.includes(v.id) &&
        canViewByPrivacy(v.creatorId, v.privacy)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videos, currentUser.id, currentUser.followingIds, currentUser.blockedUserIds, prefRevision]);

  const creatorCountryById = useMemo(() => {
    const map: Record<string, string | undefined> = {};
    for (const u of users) {
      if (u?.id && u.country) map[u.id] = u.country;
    }
    return map;
  }, [users]);

  const feedCountryContext = useMemo(
    () => ({
      viewerCountry: currentUser.country || 'Uganda',
      creatorCountryById,
    }),
    [currentUser.country, creatorCountryById]
  );

  const baseRankedForYou = useMemo(
    () =>
      rankVideosForYou(
        privacyFilteredVideos,
        currentUser.id,
        undefined,
        myFollowingIds,
        feedCountryContext
      ),
    [privacyFilteredVideos, currentUser.id, myFollowingIds, feedCountryContext]
  );

  const defaultInfiniteForYou = useMemo(
    () => buildInfiniteFeedList(baseRankedForYou, forYouCycles),
    [baseRankedForYou, forYouCycles]
  );

  // Sync latest live counts/comments into rerankedOverride cards and keep newly uploaded pinned videos at top
  const visibleVideos = useMemo(() => {
    const pinnedSet = new Set(pinnedTopIds);
    const pinnedCards = pinnedTopIds
      .map((id) => privacyFilteredVideos.find((v) => v.id === id))
      .filter((v): v is VideoPost => Boolean(v));

    if (feedTab === 'following') {
      const followingBase = privacyFilteredVideos.filter(
        (v) => myFollowingIds.includes(v.creatorId) || v.creatorId === currentUser.id
      );
      const followingPinned = pinnedCards.filter((v) =>
        followingBase.some((fb) => fb.id === v.id)
      );
      const followingRest = followingBase.filter((v) => !pinnedSet.has(v.id));
      const baseOrdered = [...followingPinned, ...followingRest];
      return baseOrdered.length > 1
        ? [
            ...followingPinned,
            ...buildInfiniteFeedList(baseOrdered, forYouCycles).filter(
              (card, idx) => idx >= followingPinned.length || !pinnedSet.has(getBaseVideoId(card.id))
            ),
          ]
        : baseOrdered;
    }

    if (rerankedOverride && rerankedOverride.length > 0) {
      const videoMap = new Map(privacyFilteredVideos.map((v) => [v.id, v]));
      const seenCardIds = new Set<string>();
      const synced = rerankedOverride
        .map((card) => {
          if (seenCardIds.has(card.id)) return null;
          seenCardIds.add(card.id);
          const fresh = videoMap.get(getBaseVideoId(card.id));
          return fresh ? { ...fresh, id: card.id } : null;
        })
        .filter((x): x is VideoPost => x !== null);
      if (synced.length > 0) return synced;
    }

    if (pinnedCards.length > 0) {
      const restInfinite = defaultInfiniteForYou.filter(
        (card) => !pinnedSet.has(card.id)
      );
      return [...pinnedCards, ...restInfinite];
    }

    return defaultInfiniteForYou;
  }, [feedTab, privacyFilteredVideos, currentUser.followingIds, currentUser.id, forYouCycles, rerankedOverride, defaultInfiniteForYou, pinnedTopIds]);

  // Only clear instant re-rank override when user preferences change explicitly;
  // never reshuffle the active feed underneath the user's scroll position when uploads finish.
  useEffect(() => {
    setRerankedOverride(null);
  }, [prefRevision]);

  const nowMs = Date.now();
  const blockedStatusSet = new Set(currentUser.blockedUserIds || []);
  const visibleStories = stories.filter(
    (s) => s.expiresAt > nowMs && !blockedStatusSet.has(s.creatorId)
  );
  const activeLiveStreams = liveStreams.filter((l) => l.isLive);

  const getUserById = (id: string) => users.find((u) => u.id === id);

  // Close top search dropdown when clicking outside
  useEffect(() => {
    if (!topSearchOpen) return;
    const handlePointerDown = (ev: MouseEvent) => {
      if (
        topSearchContainerRef.current &&
        !topSearchContainerRef.current.contains(ev.target as Node)
      ) {
        setTopSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [topSearchOpen]);

  const jumpToSearchVideo = (videoId: string) => {
    setTopSearchOpen(false);
    if (feedTab !== 'for-you') {
      setFeedTab('for-you');
    }
    setActiveVideoId(videoId);
    setPausedIds((prev) => ({ ...prev, [videoId]: false }));
    window.requestAnimationFrame(() => {
      const cardEl = cardRefs.current[videoId];
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'smooth' });
      }
    });
  };

  // Navigate straight to a shared/deep-linked video (/video/[id])
  useEffect(() => {
    if (!deepLinkedVideoId) {
      handledDeepLinkRef.current = null;
      return;
    }
    if (handledDeepLinkRef.current === deepLinkedVideoId) {
      return;
    }
    const targetExists = privacyFilteredVideos.some((v) => v.id === deepLinkedVideoId);
    if (!targetExists) return;

    handledDeepLinkRef.current = deepLinkedVideoId;
    if (feedTab !== 'for-you') {
      setFeedTab('for-you');
    }
    setActiveVideoId(deepLinkedVideoId);
    setPausedIds((prev) => ({ ...prev, [deepLinkedVideoId]: false }));
    window.requestAnimationFrame(() => {
      const cardEl = cardRefs.current[deepLinkedVideoId];
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'auto' });
      }
    });
  }, [deepLinkedVideoId, privacyFilteredVideos, feedTab]);

  // Auto-insert newly uploaded video at the top of the feed and auto-play immediately with sound on
  useEffect(() => {
    if (!pinnedPostedVideoSignal) return;
    if (lastPinnedNonceRef.current === pinnedPostedVideoSignal.nonce) return;
    lastPinnedNonceRef.current = pinnedPostedVideoSignal.nonce;

    const targetId = pinnedPostedVideoSignal.videoId;
    pendingPinnedAutoPlayRef.current = targetId;
    setPinnedTopIds((prev) => [targetId, ...prev.filter((id) => id !== targetId)]);
    setRerankedOverride(null);
    setShowFollowingSheet(false);
    setTopSearchOpen(false);
    if (feedTab === 'live') {
      setFeedTab('for-you');
    }
    pausedIdsRef.current = { ...pausedIdsRef.current, [targetId]: false };
    manualPauseTsRef.current[targetId] = 0;
    setPausedIds((prev) => ({ ...prev, [targetId]: false }));
    setActiveVideoId(targetId);
  }, [pinnedPostedVideoSignal, feedTab]);

  // Open comments sheet when navigated from a reply/comment notification
  useEffect(() => {
    if (!openCommentsSignal) return;
    if (lastOpenCommentsNonceRef.current === openCommentsSignal.nonce) return;
    lastOpenCommentsNonceRef.current = openCommentsSignal.nonce;
    const targetId = openCommentsSignal.videoId;
    if (!targetId) return;
    if (feedTab !== 'for-you') {
      setFeedTab('for-you');
    }
    setActiveVideoId(targetId);
    setCommentVideoId(targetId);
    window.requestAnimationFrame(() => {
      const cardEl = cardRefs.current[targetId];
      if (cardEl) {
        cardEl.scrollIntoView({ behavior: 'auto' });
      }
    });
  }, [openCommentsSignal, feedTab]);

  // Hydrate latest comments/replies from Supabase & subscribe Realtime when comments sheet is open
  useEffect(() => {
    if (!commentVideoId) return;
    setReplyTarget(null);
    let cancelled = false;
    if (onLoadVideoComments) {
      setCommentsLoading(true);
      void Promise.resolve(onLoadVideoComments(commentVideoId))
        .then((res) => {
          if (!cancelled && res && !res.ok && res.error) {
            reportConnectionWeak('Load comments', res.error);
          }
        })
        .finally(() => {
          if (!cancelled) setCommentsLoading(false);
        });
    }
    const unsub = subscribeToVideoCommentsRealtime(commentVideoId, () => {
      if (onLoadVideoComments) {
        void onLoadVideoComments(commentVideoId);
      }
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [commentVideoId, onLoadVideoComments]);

  // Jump to newly posted / top video when a new post is added
  useEffect(() => {
    const pendingDeepLink =
      Boolean(deepLinkedVideoId) && handledDeepLinkRef.current !== deepLinkedVideoId;
    const topId = visibleVideos[0]?.id ?? null;

    if (pendingPinnedAutoPlayRef.current && topId === pendingPinnedAutoPlayRef.current) {
      const targetId = pendingPinnedAutoPlayRef.current;
      pendingPinnedAutoPlayRef.current = null;
      prevTopVideoIdRef.current = topId;

      setActiveVideoId(targetId);
      pausedIdsRef.current = { ...pausedIdsRef.current, [targetId]: false };
      manualPauseTsRef.current[targetId] = 0;
      setPausedIds((prev) => ({ ...prev, [targetId]: false }));
      feedContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      window.requestAnimationFrame(() => {
        feedContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
        const el = videoRefs.current[targetId];
        if (el) {
          try {
            el.currentTime = 0;
          } catch {
            // Ignore seek before ready
          }
          const topVid = visibleVideos[0];
          el.muted = feedMutedRef.current;
          el.volume = Math.max(0, Math.min(1, (topVid?.originalVolume ?? 100) / 100));
          el.play().catch((err) => {
            if (err?.name === 'AbortError') return;
            el.muted = true;
            feedMutedRef.current = true;
            setFeedMuted(true);
            soundEngine.setMuted(true);
            el.play().catch(() => {});
          });
        }
      });
      return;
    }

    // Keep top ranked card active while user is still at top of feed so background
    // Supabase fetches never leave an off-screen seed card as activeVideoId.
    const scrollTop = feedContainerRef.current?.scrollTop ?? 0;
    if (topId && !pendingDeepLink && !deepLinkedVideoId && pinnedTopIds.length === 0) {
      if (!activeVideoId || (scrollTop < 40 && prevTopVideoIdRef.current !== topId)) {
        prevTopVideoIdRef.current = topId;
        if (activeVideoId !== topId) {
          setActiveVideoId(topId);
        }
      }
    }
  }, [visibleVideos, activeVideoId, deepLinkedVideoId, pinnedTopIds.length]);

  visibleVideosRef.current = visibleVideos;
  const visibleVideoIdsKey = visibleVideos.map((v) => v.id).join('|');
  const resolvedActiveId = activeVideoId || visibleVideos[0]?.id || null;
  const resolvedActiveVideo = resolvedActiveId
    ? visibleVideos.find((v) => v.id === resolvedActiveId)
    : undefined;
  const resolvedActivePaused = resolvedActiveId
    ? (pausedIds[resolvedActiveId] ?? tapToPlayVideos)
    : false;
  const resolvedActiveQuality = resolvedActiveId
    ? cardQualityMap[resolvedActiveId] || getPreferredVideoQuality(dataSaver, networkInfo)
    : 'original';
  const resolvedActiveSrc = resolvedActiveId
    ? retrySrcMap[resolvedActiveId] ||
      cachedSrcMap[resolvedActiveId] ||
      (resolvedActiveVideo
        ? getVideoSourceForQuality(resolvedActiveVideo, resolvedActiveQuality)
        : '')
    : '';
  const modalBlocking =
    Boolean(isSplashVisible) ||
    Boolean(commentVideoId) ||
    Boolean(shareSheetVideoId) ||
    Boolean(moreMenuVideoId) ||
    Boolean(editingVideoId) ||
    Boolean(reportVideoId) ||
    showGoLiveModal ||
    activeStoryIndex !== null;
  modalBlockingRef.current = modalBlocking;

  const syncSettledActiveCard = () => {
    const root = feedContainerRef.current;
    const list = visibleVideosRef.current;
    if (!root || list.length === 0 || feedTab === 'live') return;
    const cardHeight = root.clientHeight || 1;
    const approxIdx = Math.max(0, Math.min(list.length - 1, Math.round(root.scrollTop / cardHeight)));
    const candidate = list[approxIdx];
    if (candidate && candidate.id !== activeVideoIdRef.current) {
      setActiveVideoId(candidate.id);
      return;
    }
    if (candidate && !isCardPaused(candidate.id) && !modalBlockingRef.current && !document.hidden) {
      const el = videoRefs.current[candidate.id];
      if (el && el.paused) {
        el.muted = feedMutedRef.current;
        el.play().catch((err) => {
          if (err?.name === 'AbortError') return;
          el.muted = true;
          setFeedMuted(true);
          soundEngine.setMuted(true);
          el.play().catch(() => {});
        });
      }
    }
  };

  const handleFeedScroll = () => {
    lastScrollTimeRef.current = Date.now();
    if (scrollSettleTimerRef.current !== null) {
      window.clearTimeout(scrollSettleTimerRef.current);
    }
    scrollSettleTimerRef.current = window.setTimeout(() => {
      scrollSettleTimerRef.current = null;
      syncSettledActiveCard();
    }, 40);
  };

  // Observe which video card is currently in view (keyed on stable video ID list)
  useEffect(() => {
    if (feedTab === 'live') return;
    if (typeof IntersectionObserver === 'undefined') return;
    const root = feedContainerRef.current;
    if (!root) return;

    let observer: IntersectionObserver | null = null;
    try {
      observer = new IntersectionObserver(
        (entries) => {
          let bestId: string | null = null;
          let bestRatio = 0;
          entries.forEach((entry) => {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.55 && entry.intersectionRatio >= bestRatio) {
              const id = entry.target.getAttribute('data-video-id');
              if (id) {
                bestId = id;
                bestRatio = entry.intersectionRatio;
              }
            }
          });
          if (bestId) {
            setActiveVideoId((prev) => (prev === bestId ? prev : bestId));
          }
        },
        { root, threshold: [0.55, 0.75] }
      );

      visibleVideosRef.current.forEach((v) => {
        const el = cardRefs.current[v.id];
        if (el) observer?.observe(el);
      });
    } catch {
      return;
    }

    return () => observer?.disconnect();
  }, [feedTab, visibleVideoIdsKey]);

  // Subscribe to network updates for adaptive quality & Lite badge
  useEffect(() => {
    return subscribeNetworkChange(() => {
      setNetworkInfo(getNetworkConnectionInfo());
    });
  }, []);

  // Eagerly resolve locally cached videos ONLY before playback starts so background cache writes never hot-swap an active playing video
  useEffect(() => {
    const list = visibleVideosRef.current;
    if (list.length === 0) return;
    const activeIdx = Math.max(
      0,
      list.findIndex((v) => v.id === (resolvedActiveId || list[0]?.id))
    );
    const windowVideos = list.slice(activeIdx, activeIdx + 3);
    let cancelled = false;
    windowVideos.forEach((v) => {
      if (!v?.id || !v.isVideoFile || !v.mediaUrl || isImageMediaUrl(v.mediaUrl)) return;
      const existingEl = videoRefs.current[v.id];
      if (
        committedSrcRef.current[v.id] ||
        (existingEl && (!existingEl.paused || existingEl.currentTime > 0.15 || existingEl.readyState >= 2))
      ) {
        return;
      }
      const tier = cardQualityMap[v.id] || getPreferredVideoQuality(dataSaver, networkInfo);
      const qSrc = getVideoSourceForQuality(v, tier);
      const c360 = getCloudinaryQualityVideoUrl(v.mediaUrl, '360p');
      const raw = ensureHttpsMediaUrl(v.mediaUrl);
      void Promise.all([
        lookupCachedVideoUrl(qSrc),
        c360 && c360 !== qSrc ? lookupCachedVideoUrl(c360) : Promise.resolve(null),
        raw !== qSrc ? lookupCachedVideoUrl(raw) : Promise.resolve(null),
      ]).then(([a, b, c]) => {
        if (cancelled) return;
        const elNow = videoRefs.current[v.id];
        if (
          committedSrcRef.current[v.id] ||
          (elNow && (!elNow.paused || elNow.currentTime > 0.15 || elNow.readyState >= 2))
        ) {
          return;
        }
        const hit = a || b || c;
        if (hit) {
          setCachedSrcMap((prev) => (prev[v.id] === hit ? prev : { ...prev, [v.id]: hit }));
        }
      });
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedActiveId, visibleVideoIdsKey, dataSaver, networkInfo, cardQualityMap]);

  // Adaptive quality adjusts cleanly before start or when struggling without interrupting healthy playback
  useEffect(() => {
    if (!resolvedActiveId) return;
    const preferred = getPreferredVideoQuality(dataSaver, networkInfo);
    setCardQualityMap((prev) => {
      const current = prev[resolvedActiveId];
      if (!current) {
        return { ...prev, [resolvedActiveId]: preferred };
      }
      const rank: Record<VideoQualityTier, number> = {
        '240p': 0,
        '360p': 1,
        '480p': 2,
        original: 3,
      };
      const el = videoRefs.current[resolvedActiveId];
      const hasStarted = Boolean(el && (el.currentTime > 0.2 || !el.paused || el.readyState >= 2));
      // Only upgrade quality BEFORE playback starts so smooth playback never reloads or pauses
      if (
        !hasStarted &&
        !dataSaver &&
        networkInfo.online &&
        !networkInfo.isSlow &&
        rank[preferred] > rank[current]
      ) {
        return { ...prev, [resolvedActiveId]: preferred };
      }
      // Step down if Lite Mode is enabled or network dropped to slow while video is struggling/not buffered
      if (
        (dataSaver || networkInfo.isSlow) &&
        rank[preferred] < rank[current] &&
        (!hasStarted || (el && el.readyState < 3))
      ) {
        if (el && el.currentTime > 0.2) {
          pendingSeekTimeRef.current[resolvedActiveId] = el.currentTime;
        }
        delete committedSrcRef.current[resolvedActiveId];
        return { ...prev, [resolvedActiveId]: preferred };
      }
      return prev;
    });
  }, [resolvedActiveId, dataSaver, networkInfo]);

  // TikTok-style two-phase preloading:
  // Active video gets 100% of initial bandwidth; as soon as it is ready (or after a short fallback),
  // immediately warm and cache the next 1-2 videos so swiping starts in milliseconds.
  useEffect(() => {
    const list = visibleVideosRef.current;
    if (feedTab === 'live' || list.length === 0) return;
    const idx = Math.max(
      0,
      resolvedActiveId ? list.findIndex((v) => v.id === resolvedActiveId) : 0
    );
    const activeCard = list[idx];
    const lowBandwidth = dataSaver || isSlowNetworkConnection();
    const isActiveReady =
      Boolean(resolvedActiveId && activeReadyId === resolvedActiveId) ||
      Boolean(activeCard && (!activeCard.isVideoFile || isImageMediaUrl(activeCard.mediaUrl)));
    const delayMs = isActiveReady ? 0 : 1200;
    const warmTimer = window.setTimeout(() => {
      warmFeedVideosBatch(list, idx, lowBandwidth ? 1 : 3, lowBandwidth);
    }, delayMs);
    return () => {
      window.clearTimeout(warmTimer);
    };
  }, [feedTab, visibleVideoIdsKey, resolvedActiveId, activeReadyId, dataSaver]);

  // Auto-append infinite feed cycles well before reaching bottom
  useEffect(() => {
    if (!activeVideoId || visibleVideos.length <= 1) return;
    const idx = visibleVideos.findIndex((v) => v.id === activeVideoId);
    if (idx >= Math.max(0, visibleVideos.length - 6)) {
      setForYouCycles((c) => c + 8);
      if (rerankedOverride && rerankedOverride.length > 0) {
        setRerankedOverride((prev) => {
          if (!prev || prev.length === 0) return prev;
          const existingIds = new Set(prev.map((v) => v.id));
          const extra = rerankUpcomingFeed(
            prev,
            currentUser.id,
            undefined,
            existingIds,
            currentUser.followingIds,
            feedCountryContext
          );
          return [...prev, ...extra];
        });
      }
    }
  }, [activeVideoId, visibleVideos, rerankedOverride, currentUser.id, currentUser.followingIds, feedCountryContext]);

  // Pause active video and sound engine when page goes background / hidden
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        soundEngine.stop();
        Object.values(videoRefs.current).forEach((el) => el?.pause());
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      soundEngine.stop();
      Object.values(videoRefs.current).forEach((el) => el?.pause());
    };
  }, []);

  const clearCardStallTimers = (cardId: string) => {
    if (bufferingTimersRef.current[cardId]) {
      window.clearTimeout(bufferingTimersRef.current[cardId]);
      delete bufferingTimersRef.current[cardId];
    }
    if (stallDowngradeTimersRef.current[cardId]) {
      window.clearTimeout(stallDowngradeTimersRef.current[cardId]);
      delete stallDowngradeTimersRef.current[cardId];
    }
    setBufferingIds((prev) => (prev[cardId] ? { ...prev, [cardId]: false } : prev));
  };

  const attemptPlayVideo = (
    cardId: string,
    videoEl: HTMLVideoElement,
    videoObj?: VideoPost
  ) => {
    const activeNow = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
    if (
      activeNow !== cardId ||
      isCardPaused(cardId) ||
      Date.now() - (manualPauseTsRef.current[cardId] || 0) < 600 ||
      modalBlockingRef.current ||
      document.hidden
    ) {
      return;
    }

    const scheduleRecoveryPlay = (forceMute = false) => {
      if (abortRetryTimersRef.current[cardId]) {
        window.clearTimeout(abortRetryTimersRef.current[cardId]);
      }
      abortRetryTimersRef.current[cardId] = window.setTimeout(() => {
        delete abortRetryTimersRef.current[cardId];
        const elNow = videoRefs.current[cardId];
        const currentActive = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
        if (
          !elNow ||
          !elNow.paused ||
          currentActive !== cardId ||
          isCardPaused(cardId) ||
          Date.now() - (manualPauseTsRef.current[cardId] || 0) < 600 ||
          modalBlockingRef.current ||
          document.hidden
        ) {
          return;
        }
        const shouldMute = forceMute || feedMutedRef.current;
        if (elNow.muted && !shouldMute) {
          recentUnmuteAttemptTsRef.current[cardId] = Date.now();
        }
        elNow.muted = shouldMute;
        elNow.play().catch((retryErr) => {
          if (retryErr?.name === 'AbortError') return;
          elNow.muted = true;
          feedMutedRef.current = true;
          setFeedMuted(true);
          soundEngine.setMuted(true);
          elNow.play().catch(() => {});
        });
      }, 70);
    };

    const targetMuted = feedMutedRef.current;
    if (videoEl.muted && !targetMuted) {
      recentUnmuteAttemptTsRef.current[cardId] = Date.now();
    }
    videoEl.muted = targetMuted;

    // Avoid firing overlapping play() promises (causes AbortError and spurious pauses on Android WebView)
    if (!videoEl.paused || inFlightPlayRef.current[cardId]) {
      return;
    }

    inFlightPlayRef.current[cardId] = true;
    const playPromise = videoEl.play();
    if (playPromise !== undefined) {
      playPromise
        .then(() => {
          delete inFlightPlayRef.current[cardId];
          setRetryingIds((prev) => (prev[cardId] ? { ...prev, [cardId]: false } : prev));
          const activeCheck = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
          if (videoObj && activeCheck === cardId && !isCardPaused(cardId)) {
            startOrSyncMusicForVideo(videoObj, videoEl, videoEl.muted || feedMutedRef.current);
          }
          onAnalyticsEventRef.current?.('playback_success', getBaseVideoId(cardId));
        })
        .catch((err) => {
          delete inFlightPlayRef.current[cardId];
          if (err?.name === 'AbortError') {
            scheduleRecoveryPlay(false);
            return;
          }
          if (!videoEl.muted) {
            videoEl.muted = true;
            feedMutedRef.current = true;
            setFeedMuted(true);
            soundEngine.setMuted(true);
            inFlightPlayRef.current[cardId] = true;
            videoEl
              .play()
              .then(() => {
                delete inFlightPlayRef.current[cardId];
                setRetryingIds((prev) => (prev[cardId] ? { ...prev, [cardId]: false } : prev));
                const activeCheck = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
                if (videoObj && activeCheck === cardId && !isCardPaused(cardId)) {
                  startOrSyncMusicForVideo(videoObj, videoEl, true);
                }
                onAnalyticsEventRef.current?.('playback_success', getBaseVideoId(cardId));
              })
              .catch(() => {
                delete inFlightPlayRef.current[cardId];
                scheduleRecoveryPlay(true);
              });
          } else {
            scheduleRecoveryPlay(true);
          }
        });
    } else {
      delete inFlightPlayRef.current[cardId];
    }
  };

  const handleVideoBufferingOrStall = (cardId: string, videoObj: VideoPost) => {
    if (
      activeVideoIdRef.current !== cardId ||
      isCardPaused(cardId) ||
      modalBlockingRef.current ||
      document.hidden
    ) {
      return;
    }
    if (!bufferingTimersRef.current[cardId]) {
      bufferingTimersRef.current[cardId] = window.setTimeout(() => {
        delete bufferingTimersRef.current[cardId];
        const elNow = videoRefs.current[cardId];
        if (
          activeVideoIdRef.current === cardId &&
          !isCardPaused(cardId) &&
          elNow &&
          elNow.readyState < 3
        ) {
          setBufferingIds((prev) => (prev[cardId] ? prev : { ...prev, [cardId]: true }));
        }
      }, 1100);
    }

    if (!stallDowngradeTimersRef.current[cardId]) {
      stallDowngradeTimersRef.current[cardId] = window.setTimeout(() => {
        delete stallDowngradeTimersRef.current[cardId];
        const elNow = videoRefs.current[cardId];
        if (!elNow || activeVideoIdRef.current !== cardId || isCardPaused(cardId)) return;
        if (elNow.readyState >= 3 && !elNow.paused) {
          clearCardStallTimers(cardId);
          return;
        }
        const curTier =
          cardQualityMap[cardId] || getPreferredVideoQuality(dataSaver, getNetworkConnectionInfo());
        const nextLowerTier: VideoQualityTier | null =
          curTier === 'original'
            ? '480p'
            : curTier === '480p'
            ? '360p'
            : curTier === '360p'
            ? '240p'
            : null;
        if (
          nextLowerTier &&
          (isCloudinaryUrl(videoObj.mediaUrl) ||
            (nextLowerTier === '480p' && videoObj.fallbackMediaUrl))
        ) {
          if (elNow.currentTime > 0.25) {
            pendingSeekTimeRef.current[cardId] = elNow.currentTime;
          }
          delete committedSrcRef.current[cardId];
          setCardQualityMap((prev) => ({ ...prev, [cardId]: nextLowerTier }));
        } else if (elNow.paused && !modalBlockingRef.current && !document.hidden) {
          attemptPlayVideo(cardId, elNow, videoObj);
        } else if (
          elNow.readyState < 3 &&
          (elNow.error || elNow.networkState === 3) &&
          !isLikelyOffline()
        ) {
          // Only force-reload when the source actually errored; never abort an actively buffering MP4 download
          triggerVideoRetry(cardId, videoObj, { fromWatchdog: true, forceMidPlayback: true });
        }
      }, 8000);
    }
  };

  const clearCardRecoveryTimers = (cardId: string) => {
    clearCardStallTimers(cardId);
    if (retryTimersRef.current[cardId]) {
      window.clearTimeout(retryTimersRef.current[cardId]);
      delete retryTimersRef.current[cardId];
    }
  };

  const triggerVideoRetry = (
    cardId: string,
    videoObj: VideoPost,
    options?: { fromWatchdog?: boolean; forceMidPlayback?: boolean }
  ) => {
    const rawUrl = videoObj.mediaUrl;
    if (!rawUrl || isImageMediaUrl(rawUrl)) return;

    const existingEl = videoRefs.current[cardId];
    // Skip retry only if the video is genuinely playing with plenty of buffer and retry wasn't forced by error/freeze
    if (
      !options?.forceMidPlayback &&
      existingEl &&
      !existingEl.paused &&
      existingEl.readyState >= 3 &&
      !existingEl.error
    ) {
      return;
    }

    // Preserve current timestamp so mid-video recovery continues from where it stopped
    if (existingEl && existingEl.currentTime > 0.25) {
      pendingSeekTimeRef.current[cardId] = existingEl.currentTime;
    }

    const activeTier =
      cardQualityMap[cardId] || getPreferredVideoQuality(dataSaver, getNetworkConnectionInfo());
    const optimizedCurrent = getVideoSourceForQuality(videoObj, activeTier);
    const optimized360Url = getCloudinaryQualityVideoUrl(rawUrl, '360p');
    const h264FallbackUrl = getCloudinaryH264FallbackUrl(rawUrl);

    const activePlayingSrc = existingEl?.currentSrc || existingEl?.src || '';
    const failingOnBlob = activePlayingSrc.startsWith('blob:');

    if (failingOnBlob) {
      setCachedSrcMap((prev) => {
        if (!prev[cardId]) return prev;
        const next = { ...prev };
        delete next[cardId];
        return next;
      });
    } else {
      // Try local offline cache when failing on remote URL
      void Promise.all([
        lookupCachedVideoUrl(optimizedCurrent),
        optimized360Url ? lookupCachedVideoUrl(optimized360Url) : Promise.resolve(null),
        lookupCachedVideoUrl(ensureHttpsMediaUrl(rawUrl)),
      ]).then(([cachedCurrent, cached360, cachedRaw]) => {
        const hit = cachedCurrent || cached360 || cachedRaw;
        if (hit) {
          clearCardRecoveryTimers(cardId);
          setRetryingIds((prev) => (prev[cardId] ? { ...prev, [cardId]: false } : prev));
          setCachedSrcMap((prev) => (prev[cardId] === hit ? prev : { ...prev, [cardId]: hit }));
        }
      });
    }

    if (isLikelyOffline()) {
      setRetryingIds((prev) => (prev[cardId] ? { ...prev, [cardId]: false } : prev));
      return;
    }

    // If triggered automatically by initial buffering while actively downloading without error, wait once before resetting stream
    if (
      options?.fromWatchdog &&
      !options?.forceMidPlayback &&
      existingEl &&
      existingEl.networkState === 2 &&
      !existingEl.error
    ) {
      return;
    }

    const attempt = (retryAttemptsRef.current[cardId] || 0) + 1;
    const maxAttempts = isSlowNetworkConnection() ? 5 : 4;
    if (attempt > maxAttempts) {
      clearCardRecoveryTimers(cardId);
      setRetryingIds((prev) => (prev[cardId] ? { ...prev, [cardId]: false } : prev));
      onAnalyticsEventRef.current?.('playback_fail', getBaseVideoId(cardId));
      return;
    }

    retryAttemptsRef.current[cardId] = attempt;
    setRetryingIds((prev) => ({ ...prev, [cardId]: true }));
    if (retryTimersRef.current[cardId]) {
      window.clearTimeout(retryTimersRef.current[cardId]);
    }

    const delayMs = attempt === 1 ? 500 : attempt === 2 ? 1200 : 2200;
    retryTimersRef.current[cardId] = window.setTimeout(() => {
      delete retryTimersRef.current[cardId];
      const elCheck = videoRefs.current[cardId];
      if (
        !options?.forceMidPlayback &&
        elCheck &&
        !elCheck.paused &&
        elCheck.readyState >= 3 &&
        !elCheck.error
      ) {
        setRetryingIds((prev) => (prev[cardId] ? { ...prev, [cardId]: false } : prev));
        return;
      }

      if (isLikelyOffline()) {
        setRetryingIds((prev) => (prev[cardId] ? { ...prev, [cardId]: false } : prev));
        return;
      }

      if (elCheck && elCheck.currentTime > 0.25) {
        pendingSeekTimeRef.current[cardId] = elCheck.currentTime;
      }
      delete committedSrcRef.current[cardId];

      const rawSafeUrl = ensureHttpsMediaUrl(rawUrl);
      const fallbackUrl = videoObj.fallbackMediaUrl
        ? ensureHttpsMediaUrl(videoObj.fallbackMediaUrl)
        : null;
      const currentSrc =
        retrySrcMap[cardId] || (!failingOnBlob ? cachedSrcMap[cardId] : '') || optimizedCurrent || rawSafeUrl;
      let nextSrc = currentSrc;

      // Clean fallback ladder:
      // 1) Compact 360p Cloudinary
      // 2) Forced H.264/AAC MP4 (fixes WebM/AV1/HEVC codec stalls on Android WebView)
      // 3) Secondary upload fallbackMediaUrl
      // 4) Original HTTPS mediaUrl
      // 5) Cache-busted retry URL
      if (optimized360Url && currentSrc !== optimized360Url && !currentSrc.includes('w_360')) {
        nextSrc = optimized360Url;
      } else if (
        h264FallbackUrl &&
        currentSrc !== h264FallbackUrl &&
        !currentSrc.includes('vc_h264')
      ) {
        nextSrc = h264FallbackUrl;
      } else if (fallbackUrl && currentSrc !== fallbackUrl && attempt <= 3) {
        nextSrc = fallbackUrl;
      } else if (rawSafeUrl && currentSrc !== rawSafeUrl && attempt <= 4) {
        nextSrc = rawSafeUrl;
      } else {
        const baseForRetry =
          h264FallbackUrl || optimized360Url || fallbackUrl || optimizedCurrent || rawSafeUrl;
        if (baseForRetry && !baseForRetry.startsWith('blob:') && !baseForRetry.startsWith('data:')) {
          const cleanBase = baseForRetry.replace(/([?&])_r=\d+(&?)/, (_, p1, p2) =>
            p2 ? p1 : ''
          );
          const sep = cleanBase.includes('?') ? '&' : '?';
          nextSrc = `${cleanBase}${sep}_r=${attempt}`;
        }
      }

      if (nextSrc !== currentSrc) {
        setRetrySrcMap((prev) => ({
          ...prev,
          [cardId]: nextSrc,
        }));
      }

      const el = videoRefs.current[cardId];
      if (el && !isCardPaused(cardId) && !modalBlockingRef.current && !document.hidden) {
        try {
          if (nextSrc === currentSrc) {
            el.load();
          }
          attemptPlayVideo(cardId, el, videoObj);
        } catch {
          // Ignore transient retry error
        }
      }
    }, delayMs);
  };

  // Reset retry count when navigating to a card while online so a transient error recovers
  useEffect(() => {
    if (!resolvedActiveId || isLikelyOffline()) return;
    retryAttemptsRef.current[resolvedActiveId] = 0;
  }, [resolvedActiveId]);

  // Continuous 2-second playback heartbeat watchdog:
  // Catches unexpected WebView pauses, initial buffering stalls, and mid-video freezes while active.
  useEffect(() => {
    const currentId = resolvedActiveId;
    if (!currentId || feedTab === 'live' || isSplashVisible) return;
    if (resolvedActivePaused || modalBlocking || outroVideoId === currentId) {
      lastPlaybackAdvanceRef.current = null;
      return;
    }

    const targetVideo = visibleVideosRef.current.find((v) => v.id === currentId);
    if (!targetVideo || !targetVideo.isVideoFile || isImageMediaUrl(targetVideo.mediaUrl)) {
      lastPlaybackAdvanceRef.current = null;
      return;
    }

    const heartbeat = window.setInterval(() => {
      if (modalBlockingRef.current || document.hidden || isCardPaused(currentId)) {
        lastPlaybackAdvanceRef.current = null;
        return;
      }
      const el = videoRefs.current[currentId];
      if (!el) return;

      // 1. If the browser/WebView silently paused a video that should be playing, resume immediately
      if (el.paused) {
        if (Date.now() - (manualPauseTsRef.current[currentId] || 0) >= 800) {
          if (el.error) {
            triggerVideoRetry(currentId, targetVideo, { fromWatchdog: true, forceMidPlayback: true });
          } else {
            attemptPlayVideo(currentId, el, targetVideo);
          }
        }
        return;
      }

      // 2. Track whether currentTime is actually advancing
      const activeSrcNow = el.currentSrc || el.src || '';
      const prev = lastPlaybackAdvanceRef.current;
      const curTime = el.currentTime;
      if (!prev || prev.cardId !== currentId || prev.src !== activeSrcNow) {
        lastPlaybackAdvanceRef.current = {
          cardId: currentId,
          src: activeSrcNow,
          time: curTime,
          stalledMs: 0,
        };
        return;
      }

      if (Math.abs(curTime - prev.time) > 0.05) {
        prev.time = curTime;
        prev.stalledMs = 0;
        clearCardStallTimers(currentId);
        return;
      }

      prev.stalledMs += 2000;

      // If actively downloading without error, let the buffer fill without seeking/aborting the HTTP range request
      if (el.networkState === 2 && !el.error && prev.stalledMs < 14000) {
        return;
      }

      // Only nudge play() gently if paused/stuck without an active download error
      if (prev.stalledMs === 6000 && el.readyState >= 3 && !el.error) {
        attemptPlayVideo(currentId, el, targetVideo);
        return;
      }

      // Escalate to fallback stream / recovery only after a genuine freeze (14s while downloading, 10s otherwise)
      const thresholdMs = el.networkState === 2 && !el.error ? 14000 : 10000;
      if (prev.stalledMs >= thresholdMs) {
        prev.stalledMs = 0;
        triggerVideoRetry(currentId, targetVideo, {
          fromWatchdog: true,
          forceMidPlayback: true,
        });
      }
    }, 2000);

    return () => {
      window.clearInterval(heartbeat);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedActiveId, resolvedActivePaused, feedTab, isSplashVisible, modalBlocking, outroVideoId]);

  // Clean up retry/stall/scroll timers on unmount
  useEffect(() => {
    return () => {
      Object.values(retryTimersRef.current).forEach((t) => window.clearTimeout(t));
      Object.values(abortRetryTimersRef.current).forEach((t) => window.clearTimeout(t));
      Object.values(bufferingTimersRef.current).forEach((t) => window.clearTimeout(t));
      Object.values(stallDowngradeTimersRef.current).forEach((t) => window.clearTimeout(t));
      Object.values(singleTapTimersRef.current).forEach((t) => window.clearTimeout(t));
      if (scrollSettleTimerRef.current !== null) {
        window.clearTimeout(scrollSettleTimerRef.current);
      }
    };
  }, []);

  // Sync audio state across active video and background music; auto-unlock sound on first user gesture
  // without allowing WebView autoplay policy to leave the video paused.
  useEffect(() => {
    soundEngine.setMuted(feedMuted);
    const currentId = resolvedActiveId;
    if (currentId) {
      const el = videoRefs.current[currentId];
      if (el) {
        if (el.muted && !feedMuted) {
          recentUnmuteAttemptTsRef.current[currentId] = Date.now();
        }
        el.muted = feedMuted;
        if (!feedMuted && !isCardPaused(currentId) && !modalBlockingRef.current && !document.hidden) {
          window.setTimeout(() => {
            const elNow = videoRefs.current[currentId];
            if (
              elNow &&
              elNow.paused &&
              activeVideoIdRef.current === currentId &&
              !isCardPaused(currentId) &&
              !modalBlockingRef.current &&
              !document.hidden &&
              Date.now() - (manualPauseTsRef.current[currentId] || 0) >= 600
            ) {
              elNow.muted = true;
              feedMutedRef.current = true;
              setFeedMuted(true);
              soundEngine.setMuted(true);
              elNow.play().catch(() => {});
            }
          }, 140);
        }
      }
    }
  }, [feedMuted, resolvedActiveId]);

  useEffect(() => {
    if (!feedMuted) return;
    const unlockAudio = () => {
      feedMutedRef.current = false;
      setFeedMuted(false);
      soundEngine.setMuted(false);
      const currentId = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
      if (currentId) {
        const el = videoRefs.current[currentId];
        if (el) {
          recentUnmuteAttemptTsRef.current[currentId] = Date.now();
          el.muted = false;
          if (!isCardPaused(currentId) && !modalBlockingRef.current && !document.hidden) {
            const ensurePlaying = () => {
              if (!el.paused || isCardPaused(currentId) || modalBlockingRef.current || document.hidden) return;
              el.play().catch(() => {
                el.muted = true;
                feedMutedRef.current = true;
                setFeedMuted(true);
                soundEngine.setMuted(true);
                el.play().catch(() => {});
              });
            };
            if (el.paused) {
              ensurePlaying();
            } else {
              window.setTimeout(ensurePlaying, 60);
              window.setTimeout(ensurePlaying, 180);
            }
          }
        }
      }
    };
    window.addEventListener('click', unlockAudio, { once: true, passive: true });
    window.addEventListener('touchend', unlockAudio, { once: true, passive: true });
    window.addEventListener('pointerup', unlockAudio, { once: true, passive: true });
    window.addEventListener('keydown', unlockAudio, { once: true, passive: true });
    return () => {
      window.removeEventListener('click', unlockAudio);
      window.removeEventListener('touchend', unlockAudio);
      window.removeEventListener('pointerup', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, [feedMuted]);

  // Single centralized playback controller:
  // - Ensures ONLY ONE video plays at a time.
  // - Never disturbs or calls .play()/.load() on a video that is already playing.
  // - Never pauses the active video on unrelated re-renders.
  useEffect(() => {
    const currentId = resolvedActiveId;
    const list = visibleVideosRef.current;
    const activeCard = currentId ? list.find((v) => v.id === currentId) : undefined;
    const activeShouldPlay =
      Boolean(activeCard) &&
      feedTab !== 'live' &&
      !modalBlocking &&
      !document.hidden &&
      !resolvedActivePaused &&
      outroVideoId !== currentId;

    Object.entries(videoRefs.current).forEach(([id, videoEl]) => {
      if (!videoEl) return;
      const shouldPlay =
        feedTab !== 'live' &&
        !modalBlocking &&
        !document.hidden &&
        id === currentId &&
        !resolvedActivePaused &&
        outroVideoId !== id;

      if (!shouldPlay) {
        if (!videoEl.paused) {
          videoEl.pause();
        }
        return;
      }

      const targetVideo = list.find((v) => v.id === id);
      const desiredRate = targetVideo?.playbackRate || 1;
      if (videoEl.playbackRate !== desiredRate) {
        videoEl.playbackRate = desiredRate;
      }
      const origVol = typeof targetVideo?.originalVolume === 'number' ? targetVideo.originalVolume / 100 : 1;
      const clampedVol = Math.max(0, Math.min(1, origVol));
      if (Math.abs(videoEl.volume - clampedVol) > 0.01) {
        videoEl.volume = clampedVol;
      }

      // Critical: if the active video is already playing, leave it undisturbed BEFORE mutating muted!
      if (!videoEl.paused) {
        return;
      }

      attemptPlayVideo(id, videoEl, targetVideo);
    });

    if (!activeCard || feedTab === 'live') {
      soundEngine.stop();
    } else if (!activeShouldPlay) {
      const track = resolveSoundTrack(activeCard);
      if (track && resolvedActivePaused) {
        soundEngine.pause();
      } else {
        soundEngine.stop();
      }
    } else {
      const activeVideoEl = videoRefs.current[activeCard.id] || null;
      if (!activeVideoEl || !activeVideoEl.paused) {
        startOrSyncMusicForVideo(activeCard, activeVideoEl, activeVideoEl?.muted ?? feedMutedRef.current);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    resolvedActiveId,
    resolvedActivePaused,
    resolvedActiveSrc,
    feedTab,
    outroVideoId,
    modalBlocking,
    visibleVideoIdsKey,
  ]);

  // Sync bottom white video progress bar left-to-right with active video playback
  useEffect(() => {
    const list = visibleVideosRef.current;
    const currentId = activeVideoId || list[0]?.id;
    Object.entries(progressBarRefs.current).forEach(([id, barEl]) => {
      if (barEl && id !== currentId) {
        barEl.style.width = '0%';
      }
    });

    if (!currentId || feedTab === 'live' || isSplashVisible) return;

    const currentVideo = list.find((v) => v.id === currentId);
    let rafId = 0;
    let lastPhotoTick = performance.now();
    let photoElapsedMs = 0;

    const updateProgress = (now: number) => {
      const barEl = progressBarRefs.current[currentId];
      if (barEl) {
        const videoEl = videoRefs.current[currentId];
        if (videoEl) {
          const rawDuration = Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
          const trimStart =
            typeof currentVideo?.trimStartSec === 'number' && currentVideo.trimStartSec > 0
              ? currentVideo.trimStartSec
              : 0;
          const trimEnd =
            typeof currentVideo?.trimEndSec === 'number' && currentVideo.trimEndSec > trimStart
              ? Math.min(currentVideo.trimEndSec, rawDuration || currentVideo.trimEndSec)
              : rawDuration;
          const span = trimEnd - trimStart;

          if (videoEl.ended) {
            barEl.style.width = '100%';
          } else if (span > 0) {
            const elapsed = Math.max(0, videoEl.currentTime - trimStart);
            const pct = Math.max(0, Math.min(100, (elapsed / span) * 100));
            barEl.style.width = `${pct.toFixed(2)}%`;
          } else {
            barEl.style.width = '0%';
          }
        } else if (currentVideo && !currentVideo.isVideoFile) {
          const isPaused = Boolean(pausedIdsRef.current[currentId]);
          if (!isPaused) {
            photoElapsedMs = (photoElapsedMs + (now - lastPhotoTick)) % 8000;
          }
          lastPhotoTick = now;
          const pct = Math.max(0, Math.min(100, (photoElapsedMs / 8000) * 100));
          barEl.style.width = `${pct.toFixed(2)}%`;
        }
      }
      rafId = window.requestAnimationFrame(updateProgress);
    };

    rafId = window.requestAnimationFrame(updateProgress);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeVideoId, resolvedActivePaused, feedTab, visibleVideoIdsKey, isSplashVisible]);

  // Real view count + TikTok 5-second rule + fast-swipe signal tracking
  useEffect(() => {
    if (feedTab === 'live') return;
    const list = visibleVideosRef.current;
    const currentId = activeVideoId || list[0]?.id;
    if (!currentId) return;
    const currentCard = list.find((v) => v.id === currentId);
    if (!currentCard) return;
    const baseId = getBaseVideoId(currentId);
    const baseCard = { ...currentCard, id: baseId };

    // Record watch duration for previous card when switching
    const prev = activeWatchRef.current;
    if (prev && prev.cardId !== currentId) {
      const elapsedSec = (Date.now() - prev.startedAt) / 1000;
      if (elapsedSec > 0.2) {
        // Treat every For You swipe under 2 seconds as a quick-skip signal.
        recordWatchEvent(prev.baseVideo, elapsedSec < 2 ? Math.min(elapsedSec, 1.4) : elapsedSec, false);
      }
    }

    if (pausedIdsRef.current[currentId]) {
      activeWatchRef.current = null;
      return;
    }

    activeWatchRef.current = {
      cardId: currentId,
      baseVideo: baseCard,
      startedAt: Date.now(),
    };

    const viewTimer = window.setTimeout(() => {
      if (!viewedIdsRef.current.has(baseId)) {
        viewedIdsRef.current.add(baseId);
        onTrackVideoView?.(baseId, { incrementView: true });
      }
    }, 2000);

    const triggerInstantQueueRerank = (anchorCardId: string) => {
      if (feedTab !== 'for-you') return;
      const curList = visibleVideosRef.current;
      const idx = curList.findIndex((v) => v.id === anchorCardId);
      if (idx >= 0 && idx + 1 < curList.length) {
        const head = curList.slice(0, idx + 1);
        const headIds = new Set(head.map((v) => v.id));
        const upcoming = rerankUpcomingFeed(
          curList.slice(idx + 1),
          currentUser.id,
          undefined,
          headIds,
          currentUser.followingIds,
          feedCountryContext
        );
        setRerankedOverride([...head, ...upcoming]);
      }
    };

    // 5-second watch: light interest nudge
    const fiveSecTimer = window.setTimeout(() => {
      recordWatchEvent(baseCard, 5, false);
      if (feedTab === 'for-you' && !fiveSecTriggeredRef.current.has(currentId)) {
        fiveSecTriggeredRef.current.add(currentId);
        triggerInstantQueueRerank(currentId);
      }
    }, 5000);

    // TIKTOK >10-SECOND ADDICTION RULE: strong lock on watched video type + followed creators
    const tenSecTimer = window.setTimeout(() => {
      recordWatchEvent(baseCard, 10.5, false);
      if (feedTab === 'for-you' && !tenSecTriggeredRef.current.has(currentId)) {
        tenSecTriggeredRef.current.add(currentId);
        triggerInstantQueueRerank(currentId);
      }
    }, 10000);

    const watchInterval = window.setInterval(() => {
      onTrackVideoView?.(baseId, { watchTimeDeltaSec: 5 });
    }, 5000);

    return () => {
      window.clearTimeout(viewTimer);
      window.clearTimeout(fiveSecTimer);
      window.clearTimeout(tenSecTimer);
      window.clearInterval(watchInterval);
    };
  }, [
    activeVideoId,
    resolvedActivePaused,
    feedTab,
    onTrackVideoView,
    currentUser.id,
    currentUser.followingIds,
    feedCountryContext,
  ]);

  const toggleVideoPause = (videoId: string) => {
    const nextPaused = !isCardPaused(videoId);
    pausedIdsRef.current = { ...pausedIdsRef.current, [videoId]: nextPaused };
    manualPauseTsRef.current[videoId] = nextPaused ? Date.now() : 0;

    if (abortRetryTimersRef.current[videoId]) {
      window.clearTimeout(abortRetryTimersRef.current[videoId]);
      delete abortRetryTimersRef.current[videoId];
    }
    if (retryTimersRef.current[videoId]) {
      window.clearTimeout(retryTimersRef.current[videoId]);
      delete retryTimersRef.current[videoId];
    }

    const videoEl = videoRefs.current[videoId];
    const targetVideo = visibleVideosRef.current.find((v) => v.id === videoId);
    if (nextPaused) {
      soundEngine.pause();
      if (videoEl && !videoEl.paused) {
        videoEl.pause();
      }
    } else if (videoEl) {
      retryAttemptsRef.current[videoId] = 0;
      if (videoEl.error || videoEl.networkState === 3) {
        try {
          videoEl.load();
        } catch {
          // Ignore reload error
        }
      }
      feedMutedRef.current = false;
      setFeedMuted(false);
      soundEngine.setMuted(false);
      recentUnmuteAttemptTsRef.current[videoId] = Date.now();
      videoEl.muted = false;
      videoEl
        .play()
        .then(() => {
          if (targetVideo && activeVideoIdRef.current === videoId && !isCardPaused(videoId)) {
            startOrSyncMusicForVideo(targetVideo, videoEl, false);
          }
        })
        .catch(() => {
          videoEl.muted = true;
          feedMutedRef.current = true;
          setFeedMuted(true);
          soundEngine.setMuted(true);
          videoEl.play().catch(() => {
            if (targetVideo) {
              triggerVideoRetry(videoId, targetVideo, { forceMidPlayback: true });
            }
          });
        });
    } else if (targetVideo && activeVideoIdRef.current === videoId) {
      feedMutedRef.current = false;
      setFeedMuted(false);
      soundEngine.setMuted(false);
      startOrSyncMusicForVideo(targetVideo, null, false);
    }

    setPausedIds((prev) => ({ ...prev, [videoId]: nextPaused }));
  };

  const handleVideoStageTap = (
    videoId: string,
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    if (touchMovedRef.current) {
      touchMovedRef.current = false;
      return;
    }
    if (Date.now() - lastScrollTimeRef.current < 180) {
      return;
    }
    const baseId = getBaseVideoId(videoId);
    const tappedVideo = videos.find((v) => v.id === baseId);

    const now = Date.now();
    const lastTap = lastTapRef.current[videoId] || 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (singleTapTimersRef.current[videoId]) {
      window.clearTimeout(singleTapTimersRef.current[videoId]);
      delete singleTapTimersRef.current[videoId];
    }

    if (now - lastTap < 300) {
      // Double-tap to like
      if (tappedVideo && !tappedVideo.likedByMe) {
        onToggleLike(baseId);
        recordInteraction(tappedVideo, 'like');
        if (feedTab === 'for-you') {
          const idx = visibleVideos.findIndex((v) => v.id === videoId);
          if (idx >= 0 && idx + 1 < visibleVideos.length) {
            const head = visibleVideos.slice(0, idx + 1);
            const headIds = new Set(head.map((v) => v.id));
            const upcoming = rerankUpcomingFeed(
              visibleVideos.slice(idx + 1),
              currentUser.id,
              undefined,
              headIds,
              currentUser.followingIds,
              feedCountryContext
            );
            setRerankedOverride([...head, ...upcoming]);
          }
        }
      }
      const burstId = now;
      setBurstHearts((prev) => ({
        ...prev,
        [videoId]: [...(prev[videoId] || []), { id: burstId, x, y }],
      }));
      setTimeout(() => {
        setBurstHearts((prev) => ({
          ...prev,
          [videoId]: (prev[videoId] || []).filter((h) => h.id !== burstId),
        }));
      }, 900);
      lastTapRef.current[videoId] = 0;
    } else {
      lastTapRef.current[videoId] = now;
      singleTapTimersRef.current[videoId] = window.setTimeout(() => {
        delete singleTapTimersRef.current[videoId];
        if (lastTapRef.current[videoId] === now) {
          toggleVideoPause(videoId);
        }
      }, 190);
    }
  };

  const handleShare = async (videoId: string) => {
    const baseId = getBaseVideoId(videoId);
    const targetVideo = videos.find((v) => v.id === baseId);
    if (!targetVideo) {
      setShareSheetVideoId(baseId);
      return;
    }
    const creator = getUserById(targetVideo.creatorId) || null;
    const outcome = await triggerNativeShare(targetVideo, creator);
    if (outcome === 'shared') {
      onShareVideo(baseId);
      recordInteraction(targetVideo, 'share');
      showToast('Shared video link!');
      return;
    }
    if (outcome === 'cancelled') {
      return;
    }
    setShareSheetVideoId(baseId);
  };

  const showToast = (msg: string) => {
    setShareToast(msg);
    setTimeout(() => setShareToast(null), 2200);
  };

  const handleDownload = (video: VideoPost) => {
    const baseVideo = { ...video, id: getBaseVideoId(video.id) };
    if (onDownloadVideo) {
      onDownloadVideo(baseVideo);
      return;
    }
    const creator =
      getUserById(baseVideo.creatorId) ||
      (currentUser.id === baseVideo.creatorId ? currentUser : undefined);
    const creatorHandle = creator?.handle || '@spark';
    const creatorName = creator?.name || 'Creator';
    void downloadBrandedSparkVideo(baseVideo, creatorHandle, undefined, creatorName).then((res) => {
      if (res.ok) {
        showToast('Download Complete');
      } else {
        showToast('Could not complete download');
      }
    });
  };

  const scrollFeedBy = (direction: 1 | -1) => {
    const el = feedContainerRef.current;
    if (!el) return;
    el.scrollBy({ top: direction * el.clientHeight, behavior: 'smooth' });
  };

  const commentVideo = videos.find((v) => v.id === commentVideoId) || null;

  const trimmedSearch = topSearchQuery.trim().toLowerCase();
  const cleanSearch = trimmedSearch.replace(/^@+/, '');
  const compactSearch = cleanSearch.replace(/\s+/g, '');

  const matchesSearchUser = (u: User): boolean => {
    const nameLower = (u.name || '').toLowerCase();
    const handleLower = (u.handle || '').toLowerCase();
    const handleBare = handleLower.replace(/^@+/, '');
    const skills = Array.isArray(u.skills) ? u.skills : [];
    const bioLower = (u.bio || '').toLowerCase();
    return (
      nameLower.includes(trimmedSearch) ||
      nameLower.includes(cleanSearch) ||
      nameLower.replace(/\s+/g, '').includes(compactSearch) ||
      handleLower.includes(trimmedSearch) ||
      handleBare.includes(cleanSearch) ||
      handleBare.includes(compactSearch) ||
      skills.some((s) => (s || '').toLowerCase().includes(cleanSearch)) ||
      bioLower.includes(cleanSearch)
    );
  };

  const searchedAccounts = trimmedSearch
    ? users.filter(matchesSearchUser)
    : users.filter((u) => u.id !== currentUser.id).slice(0, 5);

  const searchedVideos = trimmedSearch
    ? privacyFilteredVideos.filter((v) => {
        const creator = getUserById(v.creatorId);
        const hashtags = Array.isArray(v.hashtags) ? v.hashtags : [];
        return (
          (v.title || '').toLowerCase().includes(trimmedSearch) ||
          (v.caption || '').toLowerCase().includes(trimmedSearch) ||
          (v.category || '').toLowerCase().includes(trimmedSearch) ||
          (v.soundName || '').toLowerCase().includes(trimmedSearch) ||
          hashtags.some((h) => (h || '').toLowerCase().includes(trimmedSearch)) ||
          (creator ? matchesSearchUser(creator) : false)
        );
      })
    : privacyFilteredVideos.slice(0, 4);

  const followedAccounts = users.filter(
    (u) => myFollowingIds.includes(u.id) && !u.isBanned && u.id !== currentUser.id
  );
  const filteredFollowedAccounts = followingFilter.trim()
    ? followedAccounts.filter((u) => {
        const q = followingFilter.trim().toLowerCase().replace(/^@+/, '');
        return (
          (u.name || '').toLowerCase().includes(q) ||
          (u.handle || '').toLowerCase().replace(/^@+/, '').includes(q)
        );
      })
    : followedAccounts;

  return (
    <div className="relative h-full w-full bg-black flex flex-col items-center justify-center overflow-hidden">
      {/* Top Overlay Navigation Bar + Interactive Search */}
      <div
        ref={topSearchContainerRef}
        className="absolute top-0 left-0 right-0 z-35 px-3 sm:px-4 pt-2.5 pb-2 bg-gradient-to-b from-black/80 via-black/45 to-transparent pointer-events-none"
      >
        {/* Row 1: Top Search Bar · Notifications */}
        <div className="pointer-events-auto flex items-center gap-2 max-w-2xl mx-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setTopSearchOpen(true);
              if (topSearchQuery.trim()) {
                recordSearchInterest(topSearchQuery.trim());
              }
            }}
            className="relative flex-1 min-w-0"
          >
            <Search className="h-4 w-4 text-zinc-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={topSearchQuery}
              onFocus={() => setTopSearchOpen(true)}
              onChange={(e) => {
                setTopSearchQuery(e.target.value);
                if (!topSearchOpen) setTopSearchOpen(true);
                if (e.target.value.trim().length >= 3) {
                  recordSearchInterest(e.target.value.trim());
                }
              }}
              placeholder="Search workers & skills"
              aria-label="Search workers and skills"
              className="w-full min-h-[38px] rounded-xl bg-black/60 backdrop-blur-md border border-white/15 pl-9 pr-8 text-xs sm:text-sm text-white placeholder:text-zinc-300 focus:outline-none focus:border-[#8000FF]"
            />
            {(topSearchQuery || topSearchOpen) && (
              <button
                type="button"
                onClick={() => {
                  if (topSearchQuery) {
                    setTopSearchQuery('');
                  } else {
                    setTopSearchOpen(false);
                  }
                }}
                aria-label="Clear or close search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-7 w-7 rounded-lg flex items-center justify-center text-zinc-300 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          {currentUser && pushPermission === 'default' && onEnablePush && (
            <button
              type="button"
              disabled={pushEnabling}
              onClick={onEnablePush}
              className="min-h-[38px] px-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 border border-[#A78BFA]/40 text-white text-[10px] sm:text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors"
            >
              <Bell className="h-3.5 w-3.5 shrink-0" />
              <span className="whitespace-nowrap">
                {pushEnabling ? 'Enabling...' : 'Enable notifications'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Notifications"
            className="relative min-h-[38px] min-w-[38px] rounded-xl bg-black/60 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:border-white/30 shrink-0 transition-colors"
          >
            <Bell className="h-5 w-5 stroke-[1.9]" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotificationsCount}
              </span>
            )}
          </button>
        </div>

        {currentUser && pushPermission === 'denied' && (
          <p className="pointer-events-none mt-1 max-w-2xl mx-auto text-right text-[10px] text-zinc-300 drop-shadow">
            Notifications blocked in browser settings
          </p>
        )}

        {/* Row 2: Feed Tabs (For You · Following · GO LIVE) */}
        <div className="pointer-events-auto mt-1 flex items-center justify-center gap-5 sm:gap-6">
          {(['for-you', 'following', 'live'] as FeedTab[]).map((tab) => {
            const label =
              tab === 'for-you' ? 'For You' : tab === 'following' ? 'Following' : 'GO LIVE';
            const isActive = feedTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setTopSearchOpen(false);
                  if (tab === 'following') {
                    if (feedTab === 'following') {
                      setShowFollowingSheet((prev) => !prev);
                    } else {
                      setFeedTab('following');
                      setShowFollowingSheet(true);
                    }
                  } else {
                    setShowFollowingSheet(false);
                    setFeedTab(tab);
                  }
                }}
                className={`relative min-h-[34px] px-1 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors flex items-center gap-1.5 ${
                  isActive ? 'text-white' : 'text-zinc-300 hover:text-white'
                }`}
              >
                {tab === 'live' && (
                  <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                )}
                <span>{label}</span>
                {tab === 'following' && (
                  <span className="px-1.5 py-0.5 rounded-md bg-white/15 text-[10px] font-bold text-white tabular-nums leading-none">
                    {followedAccounts.length}
                  </span>
                )}
                {tab === 'live' && activeLiveStreams.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-red-600/85 text-[10px] font-bold text-white tabular-nums leading-none">
                    {activeLiveStreams.length}
                  </span>
                )}
                {isActive && (
                  <span className="absolute bottom-0.5 left-0 right-0 h-0.5 rounded-full bg-[#7C3AED]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Accounts You Follow Dropdown (with Unfollow button) */}
        {feedTab === 'following' && showFollowingSheet && !topSearchOpen && (
          <div className="pointer-events-auto mt-2 max-w-2xl mx-auto rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-zinc-800 shadow-2xl max-h-[64dvh] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-800/90 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="h-4 w-4 text-[#A78BFA] shrink-0" />
                <p className="text-xs sm:text-sm font-bold text-white truncate">
                  Accounts You Follow ({followedAccounts.length})
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {visibleVideos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowFollowingSheet(false)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-[11px] font-bold text-white"
                  >
                    Watch Videos
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowFollowingSheet(false)}
                  aria-label="Close following list"
                  className="h-8 w-8 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {followedAccounts.length > 3 && (
              <div className="px-3.5 pt-3">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={followingFilter}
                    onChange={(e) => setFollowingFilter(e.target.value)}
                    placeholder="Filter accounts you follow..."
                    className="w-full min-h-[36px] rounded-xl bg-zinc-900 border border-zinc-800 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
              </div>
            )}

            <div className="p-3.5 overflow-y-auto space-y-2">
              {followedAccounts.length === 0 ? (
                <div className="py-6 text-center space-y-2.5">
                  <p className="text-xs font-semibold text-white">
                    You are not following any accounts yet
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Follow creators from For You or Search to see them here.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    {onOpenDiscoverSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowFollowingSheet(false);
                          onOpenDiscoverSearch('');
                        }}
                        className="min-h-[36px] px-3.5 rounded-xl bg-[#7C3AED] text-white text-xs font-bold"
                      >
                        Find Accounts
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setShowFollowingSheet(false);
                        setFeedTab('for-you');
                      }}
                      className="min-h-[36px] px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-200 text-xs font-semibold"
                    >
                      Explore For You
                    </button>
                  </div>
                </div>
              ) : filteredFollowedAccounts.length === 0 ? (
                <p className="text-xs text-zinc-400 text-center py-4">
                  No followed account matched &ldquo;{followingFilter}&rdquo;.
                </p>
              ) : (
                filteredFollowedAccounts.map((usr) => (
                  <div
                    key={usr.id}
                    className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-zinc-900/80 border border-zinc-800/90"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowFollowingSheet(false);
                        onOpenProfile(usr.id);
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      <UserAvatar
                        src={usr.avatar}
                        name={usr.name}
                        email={usr.email}
                        hasActiveStatus={Boolean(activeStatusUserIds?.has(usr.id))}
                        onStatusClick={
                          activeStatusUserIds?.has(usr.id) && onOpenStatus
                            ? () => {
                                setShowFollowingSheet(false);
                                onOpenStatus(usr.id);
                              }
                            : undefined
                        }
                        className="h-10 w-10 rounded-full object-cover border border-zinc-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-bold text-white truncate">
                            {usr.name}
                          </span>
                          <VerifiedBadge
                            followersCount={usr.followersCount}
                            isVerified={usr.isVerified}
                            badgeColor={usr.verificationBadgeColor}
                            size="sm"
                          />
                        </div>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {usr.handle} · {(usr.followersCount ?? 0).toLocaleString()} followers
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleFollow(usr.id)}
                      className="min-h-[34px] px-3 rounded-xl bg-zinc-800 hover:bg-red-600/20 border border-zinc-700 hover:border-red-500/50 text-[11px] font-bold text-zinc-100 hover:text-red-300 shrink-0 transition-colors"
                    >
                      Unfollow
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Instant Search Results Dropdown (Accounts + Videos) */}
        {topSearchOpen && (
          <div className="pointer-events-auto mt-2 max-w-2xl mx-auto rounded-2xl bg-zinc-950/95 backdrop-blur-xl border border-zinc-800 shadow-2xl max-h-[65dvh] overflow-y-auto p-3.5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'accounts', label: `Accounts (${searchedAccounts.length})` },
                    { id: 'videos', label: `Videos (${searchedVideos.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTopSearchTab(t.id)}
                    className={`min-h-[32px] px-3 rounded-xl text-[11px] font-bold transition-colors ${
                      topSearchTab === t.id
                        ? 'bg-[#7C3AED] text-white'
                        : 'bg-zinc-900 text-zinc-300 border border-zinc-800 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                {onOpenDiscoverSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setTopSearchOpen(false);
                      onOpenDiscoverSearch(topSearchQuery.trim());
                    }}
                    className="text-[11px] font-bold text-[#A78BFA] hover:text-white"
                  >
                    Full Search
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTopSearchOpen(false)}
                  className="min-h-[28px] px-2.5 rounded-lg bg-zinc-900 text-[11px] font-semibold text-zinc-300 hover:text-white"
                >
                  Done
                </button>
              </div>
            </div>

            {/* Accounts Section */}
            {(topSearchTab === 'all' || topSearchTab === 'accounts') && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5 text-[#A78BFA]" />
                  {trimmedSearch ? 'Matching Accounts' : 'People on SPARK'}
                </p>
                {searchedAccounts.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-2">No accounts matched &ldquo;{topSearchQuery}&rdquo;.</p>
                ) : (
                  <div className="space-y-1.5">
                    {searchedAccounts.slice(0, 8).map((usr) => {
                      const isMe = usr.id === currentUser.id;
                      const isFollowing = myFollowingIds.includes(usr.id);
                      return (
                        <div
                          key={usr.id}
                          className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-zinc-900/75 hover:bg-zinc-900 border border-zinc-800/80"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setTopSearchOpen(false);
                              if (isMe && onOpenMe) {
                                onOpenMe();
                              } else {
                                onOpenProfile(usr.id);
                              }
                            }}
                            className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                          >
                            <UserAvatar
                              src={usr.avatar}
                              name={usr.name}
                              email={usr.email}
                              hasActiveStatus={Boolean(activeStatusUserIds?.has(usr.id))}
                              onStatusClick={
                                activeStatusUserIds?.has(usr.id) && onOpenStatus
                                  ? () => {
                                      setTopSearchOpen(false);
                                      onOpenStatus(usr.id);
                                    }
                                  : undefined
                              }
                              className="h-10 w-10 rounded-full object-cover border border-zinc-700 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1">
                                <span className="text-xs font-bold text-white truncate">
                                  {usr.name}
                                </span>
                                <VerifiedBadge
                                  followersCount={usr.followersCount}
                                  isVerified={usr.isVerified}
                                  badgeColor={usr.verificationBadgeColor}
                                  size="sm"
                                />
                              </div>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {usr.handle} · {(usr.followersCount ?? 0).toLocaleString()} followers
                              </p>
                            </div>
                          </button>

                          {!isMe && (
                            <button
                              type="button"
                              onClick={() => onToggleFollow(usr.id)}
                              className={`min-h-[32px] px-3 rounded-xl text-[11px] font-bold shrink-0 ${
                                isFollowing
                                  ? 'bg-zinc-800 text-zinc-200 border border-zinc-700'
                                  : 'bg-[#7C3AED] text-white'
                              }`}
                            >
                              {isFollowing ? 'Following' : 'Follow'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Videos Section */}
            {(topSearchTab === 'all' || topSearchTab === 'videos') && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  {trimmedSearch ? 'Matching Videos' : 'Trending Videos'}
                </p>
                {searchedVideos.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-2">No videos matched &ldquo;{topSearchQuery}&rdquo;.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {searchedVideos.slice(0, 6).map((vid) => {
                      const vidCreator = getUserById(vid.creatorId);
                      return (
                        <button
                          key={vid.id}
                          type="button"
                          onClick={() => jumpToSearchVideo(vid.id)}
                          className="flex items-center gap-2.5 p-2 rounded-xl bg-zinc-900/75 hover:bg-zinc-900 border border-zinc-800/80 text-left"
                        >
                          <div className="h-14 w-11 rounded-lg overflow-hidden bg-zinc-800 shrink-0 flex items-center justify-center">
                            {vid.coverUrl || !vid.isVideoFile ? (
                              <img
                                src={getLiteImageUrl(vid.coverUrl || vid.mediaUrl, dataSaver)}
                                alt={vid.title}
                                loading="lazy"
                                decoding="async"
                                className="h-full w-full object-cover"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <Play className="h-4 w-4 text-white/80" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-white line-clamp-1">
                              {vid.title || vid.caption}
                            </p>
                            <p className="text-[11px] text-zinc-400 truncate">
                              {vidCreator?.name || 'Creator'} · {(vid.likesCount ?? 0).toLocaleString()} likes
                            </p>
                            {Array.isArray(vid.hashtags) && vid.hashtags.length > 0 && (
                              <p className="text-[10px] text-[#C4B5FD] truncate">
                                {vid.hashtags.slice(0, 3).join(' ')}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* TikTok-Style Floating Top-Left Background Upload Stack (below For You/Following tabs) */}
      {backgroundUploads.length > 0 && !topSearchOpen && !showFollowingSheet && (
        <BackgroundUploadStack
          jobs={backgroundUploads}
          positionClassName="left-3 sm:left-4 top-[102px]"
          onRetry={(jobId) => onRetryBackgroundUpload?.(jobId)}
          onPause={(jobId) => onPauseBackgroundUpload?.(jobId)}
          onResume={(jobId) => onResumeBackgroundUpload?.(jobId)}
          onDismiss={(jobId) => onDismissBackgroundUpload?.(jobId)}
          onOpenVideo={(jobId) => onOpenUploadedVideo?.(jobId)}
        />
      )}

      {/* Desktop Swipe Controls */}
      {feedTab !== 'live' && visibleVideos.length > 1 && (
        <div className="hidden lg:flex flex-col gap-2 absolute right-6 top-1/2 -translate-y-1/2 z-30">
          <button
            type="button"
            onClick={() => scrollFeedBy(-1)}
            aria-label="Previous video"
            className="h-11 w-11 rounded-full bg-zinc-900/90 border border-zinc-800 flex items-center justify-center text-white hover:bg-[#7C3AED] transition-colors"
          >
            <ChevronUp className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => scrollFeedBy(1)}
            aria-label="Next video"
            className="h-11 w-11 rounded-full bg-zinc-900/90 border border-zinc-800 flex items-center justify-center text-white hover:bg-[#7C3AED] transition-colors"
          >
            <ChevronDown className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Share Toast */}
      {shareToast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-zinc-900 border border-[#7C3AED]/50 text-xs font-medium text-white shadow-xl">
          {shareToast}
        </div>
      )}

      {/* Main Vertical Feed Area */}
      {feedTab === 'live' ? (
        <div className="h-full w-full overflow-y-auto no-scrollbar pt-24 pb-8 px-4">
          <div className="max-w-4xl mx-auto space-y-5">
            {/* Big Prominent GO LIVE Banner CTA */}
            {onStartLive && (
              <div className="rounded-2xl bg-gradient-to-r from-[#7C3AED]/25 via-zinc-900 to-red-600/20 border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-extrabold text-white">
                    SPARK LIVE ({activeLiveStreams.length})
                  </h2>
                  <p className="text-xs text-zinc-300 mt-0.5">
                    Watch creators live now or start your own broadcast to earn gifts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGoLiveModal(true)}
                  className="min-h-[48px] px-6 rounded-xl bg-red-600 hover:bg-red-500 active:scale-[0.98] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-red-600/35 whitespace-nowrap shrink-0 transition-all"
                >
                  <Radio className="h-4 w-4" />
                  GO LIVE
                </button>
              </div>
            )}

            {activeLiveStreams.length === 0 ? (
              <div className="py-16 flex flex-col items-center justify-center px-6 text-center rounded-3xl bg-zinc-950 border border-zinc-900">
                <Radio className="h-10 w-10 text-[#A78BFA] mb-3" />
                <p className="text-base font-semibold text-white">No creators are live right now</p>
                <p className="text-xs text-zinc-400 mt-1 mb-4">
                  Tap GO LIVE above to start your broadcast and receive gifts.
                </p>
                {onStartLive && (
                  <button
                    type="button"
                    onClick={() => setShowGoLiveModal(true)}
                    className="min-h-[46px] px-6 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-extrabold flex items-center gap-2"
                  >
                    <Radio className="h-4 w-4" />
                    GO LIVE
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {activeLiveStreams.map((stream) => {
                  const creator = getUserById(stream.creatorId) || {
                    id: stream.creatorId,
                    name: stream.creatorName || 'SPARK Creator',
                    handle: '@creator',
                    phone: '',
                    role: 'creator' as const,
                    country: 'Uganda' as const,
                    avatar: stream.creatorAvatar || stream.coverImage || '',
                    bio: '',
                    skills: [],
                    rating: 0,
                    reviewsCount: 0,
                    followersCount: 0,
                    followingIds: [],
                    savedVideoIds: [],
                    coins: 0,
                    diamonds: stream.diamondsEarned || 0,
                    totalGiftsReceived: stream.giftsCount || 0,
                    online: true,
                    lastSeen: 'Live now',
                  };
                  const safeViewers = stream.viewersCount ?? 0;
                  const viewerLabel = `${safeViewers.toLocaleString()} ${
                    safeViewers === 1 ? 'viewer' : 'viewers'
                  }`;
                  return (
                    <button
                      key={stream.id}
                      type="button"
                      onClick={() => onJoinLive(stream.id)}
                      className="group relative aspect-[3/4] w-full rounded-3xl overflow-hidden bg-zinc-950 border border-zinc-800 hover:border-[#7C3AED] text-left transition-all"
                    >
                      {stream.videoUrl && !dataSaver ? (
                        <video
                          src={stream.videoUrl}
                          poster={getLiteImageUrl(stream.coverImage, dataSaver)}
                          muted
                          autoPlay
                          loop
                          playsInline
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <img
                          src={getLiteImageUrl(stream.coverImage, dataSaver)}
                          alt={stream.title}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                          referrerPolicy="no-referrer"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/35" />

                      {/* Top LIVE Badge + Viewers Count */}
                      <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2.5 py-1 rounded-md bg-red-600 text-white text-[11px] font-extrabold flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                            LIVE
                          </span>
                          {stream.videoUrl && (
                            <span className="px-2 py-1 rounded-md bg-black/70 backdrop-blur-sm text-[10px] font-bold text-[#C4B5FD] flex items-center gap-1">
                              <Film className="h-3 w-3" />
                              Video
                            </span>
                          )}
                        </div>
                        <span className="px-2.5 py-1 rounded-md bg-black/70 backdrop-blur-sm text-xs font-semibold text-white tabular-nums">
                          {viewerLabel}
                        </span>
                      </div>

                      {/* Bottom Host Profile Picture + Info + Join CTA */}
                      <div className="absolute bottom-3.5 left-3.5 right-3.5 space-y-3">
                        <div className="flex items-center gap-3">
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
                            className="h-12 w-12 rounded-full object-cover border-2 border-[#7C3AED] shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <p className="font-display font-bold text-sm text-white truncate">
                                {creator.name}
                              </p>
                              <VerifiedBadge
                                followersCount={creator.followersCount}
                                isVerified={creator.isVerified}
                                badgeColor={creator.verificationBadgeColor}
                                size="sm"
                              />
                            </div>
                            <p className="text-xs font-medium text-zinc-200 line-clamp-1">
                              {stream.title}
                            </p>
                            <p className="text-[11px] text-[#C4B5FD]">
                              {stream.category} · {viewerLabel}
                            </p>
                          </div>
                        </div>

                        <div className="w-full min-h-[42px] rounded-xl bg-[#7C3AED] group-hover:bg-[#6D28D9] text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors">
                          <Radio className="h-3.5 w-3.5" />
                          Tap to Join Live
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          ref={feedContainerRef}
          onScroll={handleFeedScroll}
          className="h-full w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
        >
          {visibleVideos.length === 0 ? (
            videosLoading || Boolean(videosError) ? (
              <div className="h-full w-full flex items-center justify-center bg-black p-0 lg:p-3">
                <div className="relative h-full w-full lg:max-w-[430px] lg:h-[calc(100%-24px)] lg:rounded-3xl overflow-hidden bg-zinc-950 border-0 lg:border lg:border-zinc-900">
                  <div className="absolute inset-0 bg-gradient-to-b from-zinc-900/80 via-zinc-950 to-black animate-pulse" />
                  <div className="absolute right-3 bottom-24 flex flex-col items-center gap-5">
                    <div className="h-11 w-11 rounded-full bg-zinc-800/80 animate-pulse" />
                    <div className="h-9 w-9 rounded-full bg-zinc-800/70 animate-pulse" />
                    <div className="h-9 w-9 rounded-full bg-zinc-800/70 animate-pulse" />
                    <div className="h-9 w-9 rounded-full bg-zinc-800/70 animate-pulse" />
                  </div>
                  <div className="absolute left-4 right-20 bottom-8 space-y-2.5">
                    <div className="h-4 w-32 rounded-lg bg-zinc-800/80 animate-pulse" />
                    <div className="h-3 w-52 rounded-lg bg-zinc-800/60 animate-pulse" />
                    <div className="h-3 w-40 rounded-lg bg-zinc-800/50 animate-pulse" />
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center px-6 text-center">
                <p className="text-base font-semibold text-white">
                  {feedTab === 'following'
                    ? followedAccounts.length > 0
                      ? 'No videos from followed accounts yet'
                      : 'You are not following anyone yet'
                    : 'No videos available yet'}
                </p>
                <p className="text-xs text-zinc-400 mt-1.5 mb-4">
                  {feedTab === 'following'
                    ? followedAccounts.length > 0
                      ? `You follow ${followedAccounts.length} account${followedAccounts.length === 1 ? '' : 's'}. Manage them or explore For You.`
                      : 'Switch to For You or follow creators to see their latest videos here.'
                    : 'Tap + in the bottom navigation to upload or add a video link.'}
                </p>
                <div className="flex items-center gap-2.5">
                  {feedTab === 'following' && followedAccounts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowFollowingSheet(true)}
                      className="min-h-[44px] px-4 rounded-xl bg-zinc-900 border border-zinc-700 text-white text-sm font-semibold"
                    >
                      Following ({followedAccounts.length})
                    </button>
                  )}
                  {feedTab === 'following' ? (
                    <button
                      type="button"
                      onClick={() => setFeedTab('for-you')}
                      className="min-h-[44px] px-5 rounded-xl bg-[#7C3AED] text-white text-sm font-semibold"
                    >
                      Explore For You
                    </button>
                  ) : null}
                </div>
              </div>
            )
          ) : (
            visibleVideos.map((video, index) => {
              const baseVideoId = getBaseVideoId(video.id);
              const baseVideoObj = { ...video, id: baseVideoId };
              const creator: User = getUserById(video.creatorId) || {
                id: video.creatorId,
                name: 'Creator',
                handle: '@creator',
                phone: '',
                role: 'creator',
                country: currentUser.country || 'Uganda',
                avatar: '',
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
              const currentIndex = Math.max(
                0,
                visibleVideos.findIndex((v) => v.id === (activeVideoId || visibleVideos[0]?.id))
              );
              const isActiveCard = index === currentIndex;
              const lowBandwidth = dataSaver || isSlowNetworkConnection();
              const isNextCard = index === currentIndex + 1;
              const isActualVideo = Boolean(video.isVideoFile) && !isImageMediaUrl(video.mediaUrl);
              const isInMountWindow =
                index >= currentIndex - 1 && index <= currentIndex + (lowBandwidth ? 1 : 2);
              const shouldMountVideo = isActualVideo && isInMountWindow;
              const isPaused = pausedIds[video.id] ?? tapToPlayVideos;
              const activeQuality =
                cardQualityMap[video.id] || getPreferredVideoQuality(dataSaver, networkInfo);
              const qualitySrc = getVideoSourceForQuality(video, activeQuality);
              const committedSrc = committedSrcRef.current[video.id];
              const activeSrc =
                retrySrcMap[video.id] ||
                committedSrc ||
                cachedSrcMap[video.id] ||
                getCachedVideoBlobUrlSync(qualitySrc) ||
                qualitySrc;
              const needsCloudinaryPoster =
                !video.coverUrl && isActualVideo && isCloudinaryUrl(video.mediaUrl);
              const liteThumbSrc = getLiteImageUrl(
                video.coverUrl ||
                  (!isActualVideo || needsCloudinaryPoster ? video.mediaUrl : ''),
                dataSaver || needsCloudinaryPoster
              );
              const isFollowing = myFollowingIds.includes(creator.id);
              const isSaved = mySavedVideoIds.includes(baseVideoId);
              const isOwnVideo = creator.id === currentUser.id;
              const bursts = burstHearts[video.id] || [];
              const creatorIsLive = activeLiveStreams.some((l) => l.creatorId === creator.id);
              const filterClass = getFilterClassName(video.filterId);

              return (
                <div
                  key={video.id}
                  ref={getCardRefSetter(video.id)}
                  data-video-id={video.id}
                  className="snap-start shrink-0 relative w-full h-full flex items-center justify-center bg-black"
                >
                  <div className="relative w-full h-full lg:max-w-[430px] lg:h-[calc(100%-24px)] lg:rounded-3xl overflow-hidden bg-zinc-950 border-0 lg:border lg:border-zinc-800">
                    {/* Media Surface (Video or Motion Reel) */}
                    <div
                      onTouchStart={(e) => {
                        const t = e.touches?.[0];
                        touchMovedRef.current = false;
                        touchStartPosRef.current = t ? { x: t.clientX, y: t.clientY } : null;
                      }}
                      onTouchMove={(e) => {
                        if (!touchStartPosRef.current) return;
                        const t = e.touches?.[0];
                        if (!t) return;
                        if (
                          Math.abs(t.clientX - touchStartPosRef.current.x) > 8 ||
                          Math.abs(t.clientY - touchStartPosRef.current.y) > 8
                        ) {
                          touchMovedRef.current = true;
                        }
                      }}
                      onTouchCancel={() => {
                        touchMovedRef.current = true;
                      }}
                      onClick={(e) => handleVideoStageTap(video.id, e)}
                      className="relative h-full w-full cursor-pointer select-none overflow-hidden bg-black flex items-center justify-center"
                    >
                      <div className={`${getCropFrameClass(video.cropAspect)} relative overflow-hidden flex items-center justify-center`}>
                        {shouldMountVideo ? (
                          <video
                            ref={getVideoRefSetter(video.id)}
                            src={activeSrc}
                            poster={
                              liteThumbSrc ||
                              (video.coverUrl ? ensureHttpsMediaUrl(video.coverUrl) : undefined)
                            }
                            autoPlay={isActiveCard && !isPaused && !modalBlocking}
                            loop
                            muted={feedMuted}
                            playsInline
                            preload={
                              isActiveCard
                                ? 'auto'
                                : isNextCard && !lowBandwidth
                                ? activeReadyId === resolvedActiveId
                                  ? 'auto'
                                  : 'metadata'
                                : 'none'
                            }
                            onLoadedMetadata={(e) => {
                              const seekRestore = pendingSeekTimeRef.current[video.id];
                              if (typeof seekRestore === 'number' && seekRestore > 0) {
                                delete pendingSeekTimeRef.current[video.id];
                                try {
                                  e.currentTarget.currentTime = seekRestore;
                                } catch {
                                  // Ignore seek error
                                }
                              }
                              const activeNow = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
                              if (
                                activeNow === video.id &&
                                !modalBlockingRef.current &&
                                !document.hidden &&
                                !isCardPaused(video.id) &&
                                Date.now() - (manualPauseTsRef.current[video.id] || 0) >= 600 &&
                                e.currentTarget.paused
                              ) {
                                attemptPlayVideo(video.id, e.currentTarget, video);
                              }
                            }}
                            onLoadedData={(e) => {
                              committedSrcRef.current[video.id] = activeSrc;
                              retryAttemptsRef.current[video.id] = 0;
                              clearCardRecoveryTimers(video.id);
                              setRetryingIds((prev) =>
                                prev[video.id] ? { ...prev, [video.id]: false } : prev
                              );
                              const activeNow = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
                              if (
                                activeNow === video.id &&
                                !modalBlockingRef.current &&
                                !document.hidden &&
                                !isCardPaused(video.id) &&
                                Date.now() - (manualPauseTsRef.current[video.id] || 0) >= 600 &&
                                e.currentTarget.paused
                              ) {
                                attemptPlayVideo(video.id, e.currentTarget, video);
                              }
                            }}
                            onCanPlay={(e) => {
                              committedSrcRef.current[video.id] = activeSrc;
                              retryAttemptsRef.current[video.id] = 0;
                              clearCardRecoveryTimers(video.id);
                              onVideoReady?.();
                              setRetryingIds((prev) =>
                                prev[video.id] ? { ...prev, [video.id]: false } : prev
                              );
                              const activeNow = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
                              if (activeNow === video.id) {
                                setActiveReadyId((prev) => (prev === video.id ? prev : video.id));
                              }
                              if (
                                activeNow === video.id &&
                                !modalBlockingRef.current &&
                                !document.hidden &&
                                !isCardPaused(video.id) &&
                                Date.now() - (manualPauseTsRef.current[video.id] || 0) >= 600 &&
                                e.currentTarget.paused
                              ) {
                                attemptPlayVideo(video.id, e.currentTarget, video);
                              }
                            }}
                            onPlaying={() => {
                              committedSrcRef.current[video.id] = activeSrc;
                              retryAttemptsRef.current[video.id] = 0;
                              clearCardRecoveryTimers(video.id);
                              onVideoReady?.();
                              setRetryingIds((prev) =>
                                prev[video.id] ? { ...prev, [video.id]: false } : prev
                              );
                              if (isActiveCard) {
                                setActiveReadyId((prev) => (prev === video.id ? prev : video.id));
                                // Immediately cache the NEXT clip at its exact playback URL once this video is playing
                                if (!dataSaver && !isSlowNetworkConnection()) {
                                  const nextVid = visibleVideosRef.current[currentIndex + 1];
                                  if (nextVid?.isVideoFile && nextVid.mediaUrl && !isImageMediaUrl(nextVid.mediaUrl)) {
                                    const nextQuality =
                                      cardQualityMap[nextVid.id] || getPreferredVideoQuality(dataSaver, networkInfo);
                                    const nextCacheUrl = getVideoSourceForQuality(nextVid, nextQuality);
                                    if (nextCacheUrl && !nextCacheUrl.startsWith('blob:')) {
                                      void cacheVideoForOfflinePlayback(nextCacheUrl);
                                    }
                                  }
                                }
                              }
                            }}
                            onCanPlayThrough={() => {
                              clearCardStallTimers(video.id);
                            }}
                            onWaiting={() => {
                              handleVideoBufferingOrStall(video.id, video);
                            }}
                            onStalled={() => {
                              handleVideoBufferingOrStall(video.id, video);
                            }}
                            onPlay={(e) => {
                              committedSrcRef.current[video.id] = activeSrc;
                              clearCardStallTimers(video.id);
                              const activeNow = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
                              if (activeNow === video.id && !isCardPaused(video.id)) {
                                startOrSyncMusicForVideo(video, e.currentTarget, e.currentTarget.muted || feedMutedRef.current);
                              }
                            }}
                            onPause={(e) => {
                              const activeNow = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
                              if (activeNow === video.id) {
                                const el = e.currentTarget;
                                const recentlyManuallyPaused =
                                  Date.now() - (manualPauseTsRef.current[video.id] || 0) < 800;
                                if (isCardPaused(video.id) || recentlyManuallyPaused) {
                                  soundEngine.pause();
                                  return;
                                }
                                // Browser/WebView paused spontaneously while user did NOT pause—resume cleanly!
                                if (!modalBlockingRef.current && !document.hidden && !el.ended) {
                                  const pausedAfterUnmute =
                                    Date.now() - (recentUnmuteAttemptTsRef.current[video.id] || 0) < 700;
                                  if (pausedAfterUnmute) {
                                    el.muted = true;
                                    feedMutedRef.current = true;
                                    setFeedMuted(true);
                                    soundEngine.setMuted(true);
                                  }
                                  if (abortRetryTimersRef.current[video.id]) {
                                    window.clearTimeout(abortRetryTimersRef.current[video.id]);
                                  }
                                  abortRetryTimersRef.current[video.id] = window.setTimeout(() => {
                                    delete abortRetryTimersRef.current[video.id];
                                    const curEl = videoRefs.current[video.id];
                                    const stillActive = activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
                                    if (
                                      curEl &&
                                      curEl.paused &&
                                      stillActive === video.id &&
                                      !isCardPaused(video.id) &&
                                      Date.now() - (manualPauseTsRef.current[video.id] || 0) >= 600 &&
                                      !modalBlockingRef.current &&
                                      !document.hidden
                                    ) {
                                      curEl.muted = feedMutedRef.current;
                                      curEl.play().catch(() => {
                                        curEl.muted = true;
                                        feedMutedRef.current = true;
                                        setFeedMuted(true);
                                        soundEngine.setMuted(true);
                                        curEl.play().catch(() => {});
                                      });
                                    }
                                  }, 40);
                                }
                              }
                            }}
                            onSeeked={(e) => {
                              if (activeVideoIdRef.current === video.id) {
                                const offsetSec = Math.max(0, e.currentTarget.currentTime - (video.trimStartSec || 0));
                                soundEngine.syncToVideoTime(offsetSec, video.soundStartSec || 0, e.currentTarget.paused);
                              }
                            }}
                            onError={() => {
                              const activeNow =
                                activeVideoIdRef.current || visibleVideosRef.current[0]?.id;
                              if (activeNow === video.id) {
                                triggerVideoRetry(video.id, video, { forceMidPlayback: true });
                              }
                            }}
                            onEnded={(e) => {
                              const barEl = progressBarRefs.current[video.id];
                              if (barEl) barEl.style.width = '100%';
                              if (activeVideoIdRef.current === video.id && !e.currentTarget.loop) {
                                soundEngine.stop();
                              }
                              if (!completedIdsRef.current.has(baseVideoId)) {
                                completedIdsRef.current.add(baseVideoId);
                                onTrackVideoView?.(baseVideoId, { completed: true });
                                recordWatchEvent(baseVideoObj, 8, true);
                              }
                            }}
                            onTimeUpdate={(e) => {
                              const el = e.currentTarget;
                              const trimStart =
                                typeof video.trimStartSec === 'number' && video.trimStartSec > 0
                                  ? video.trimStartSec
                                  : 0;
                              if (trimStart > 0 && el.currentTime < trimStart) {
                                el.currentTime = trimStart;
                              }
                              const effectiveEnd =
                                typeof video.trimEndSec === 'number' && video.trimEndSec > 0
                                  ? Math.min(video.trimEndSec, el.duration || video.trimEndSec)
                                  : el.duration;

                              const prevTime = lastVideoTimeRef.current[video.id] ?? 0;
                              lastVideoTimeRef.current[video.id] = el.currentTime;
                              if (el.currentTime > prevTime + 0.02) {
                                clearCardStallTimers(video.id);
                              }
                              if (isActiveCard && prevTime > el.currentTime + 0.5) {
                                soundEngine.syncToVideoTime(
                                  Math.max(0, el.currentTime - trimStart),
                                  video.soundStartSec || 0,
                                  el.paused
                                );
                              }

                              if (effectiveEnd > 0 && el.currentTime >= effectiveEnd - 0.5) {
                                if (!completedIdsRef.current.has(baseVideoId)) {
                                  completedIdsRef.current.add(baseVideoId);
                                  onTrackVideoView?.(baseVideoId, { completed: true });
                                  recordWatchEvent(baseVideoObj, effectiveEnd, true);
                                }
                              }
                              if (
                                typeof video.trimEndSec === 'number' &&
                                video.trimEndSec > 0 &&
                                effectiveEnd > trimStart &&
                                el.currentTime >= effectiveEnd - 0.08
                              ) {
                                el.currentTime = trimStart;
                                lastVideoTimeRef.current[video.id] = trimStart;
                                if (isActiveCard) {
                                  soundEngine.syncToVideoTime(0, video.soundStartSec || 0, el.paused);
                                }
                              }
                            }}
                            className={`h-full w-full object-cover ${filterClass}`}
                          />
                        ) : video.isVideoFile ? (
                          liteThumbSrc || video.coverUrl ? (
                            <img
                              src={liteThumbSrc || video.coverUrl}
                              alt={video.title}
                              loading="lazy"
                              decoding="async"
                              className={`h-full w-full object-cover ${filterClass}`}
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="h-full w-full bg-gradient-to-b from-zinc-900 via-zinc-950 to-black" />
                          )
                        ) : (
                          <img
                            src={getLiteImageUrl(video.mediaUrl, dataSaver)}
                            alt={video.title}
                            loading={isActiveCard && !dataSaver ? 'eager' : 'lazy'}
                            decoding="async"
                            className={`h-full w-full object-cover ${filterClass} ${
                              isPaused || !isActiveCard || dataSaver ? '' : 'animate-video-motion'
                            }`}
                            referrerPolicy="no-referrer"
                          />
                        )}

                        {/* Text Overlays */}
                        {video.textOverlays?.map((item) => (
                          <div
                            key={item.id}
                            style={{ left: `${item.x}%`, top: `${item.y}%`, color: item.color }}
                            className="absolute -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none px-3 py-1 rounded-xl bg-black/55 backdrop-blur-sm text-base font-extrabold drop-shadow-lg whitespace-nowrap"
                          >
                            {item.text}
                          </div>
                        ))}

                        {/* Sticker Overlays */}
                        {video.stickers?.map((stk) => (
                          <div
                            key={stk.id}
                            style={{ left: `${stk.x}%`, top: `${stk.y}%` }}
                            className="absolute -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none text-5xl drop-shadow-xl"
                          >
                            {stk.emoji}
                          </div>
                        ))}

                        {/* Custom Photo / Video / Text Overlays */}
                        <OverlayStaticRenderer overlays={video.overlays} />

                        {/* Small In-App SPARK Overlay Watermark (Never baked into download) */}
                        <div className="absolute top-[98px] right-3 z-15 pointer-events-none select-none px-2 py-0.5 rounded bg-black/35 backdrop-blur-[2px] text-[10px] font-bold tracking-wide text-white/75">
                          SPARK · {creator.handle}
                        </div>
                      </div>

                      {/* Bottom Caption Readability Scrim */}
                      <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/55 to-transparent pointer-events-none" />

                      {/* Manual Pause Indicator */}
                      {isPaused && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none">
                          <div className="h-16 w-16 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white border border-white/20">
                            <Play className="h-7 w-7 fill-white ml-0.5" />
                          </div>
                        </div>
                      )}

                      {/* Double-tap Heart Bursts */}
                      {bursts.map((heart) => (
                        <div
                          key={heart.id}
                          style={{ left: heart.x, top: heart.y }}
                          className="absolute pointer-events-none z-30 animate-double-tap-heart"
                        >
                          <Heart className="h-20 w-20 text-[#8000FF] fill-[#8000FF] drop-shadow-2xl" />
                        </div>
                      ))}
                    </div>

                    {/* Right Side Action Rail */}
                    <div className="absolute right-3 bottom-3.5 z-20 flex flex-col items-center gap-2.5">
                      {/* Like Button */}
                      <button
                        type="button"
                        onClick={() => {
                          onToggleLike(baseVideoId);
                          if (!video.likedByMe) {
                            recordInteraction(baseVideoObj, 'like');
                            if (feedTab === 'for-you') {
                              const idx = visibleVideos.findIndex((v) => v.id === video.id);
                              if (idx >= 0 && idx + 1 < visibleVideos.length) {
                                const head = visibleVideos.slice(0, idx + 1);
                                const headIds = new Set(head.map((v) => v.id));
                                const upcoming = rerankUpcomingFeed(
                                  visibleVideos.slice(idx + 1),
                                  currentUser.id,
                                  undefined,
                                  headIds,
                                  currentUser.followingIds,
                                  feedCountryContext
                                );
                                setRerankedOverride([...head, ...upcoming]);
                              }
                            }
                          }
                        }}
                        aria-label="Like video"
                        className="min-h-[46px] min-w-[46px] flex flex-col items-center justify-center gap-0.5 group"
                      >
                        <Heart
                          className={`h-[30px] w-[30px] stroke-[2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)] group-active:scale-125 transition-transform ${
                            video.likedByMe
                              ? 'text-rose-500 fill-rose-500'
                              : 'text-white'
                          }`}
                        />
                        <span className="text-xs font-semibold text-white tabular-nums drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                          {(video.likesCount ?? 0).toLocaleString()}
                        </span>
                      </button>

                      {/* Comment Button */}
                      <button
                        type="button"
                        onClick={() => setCommentVideoId(baseVideoId)}
                        aria-label="Open comments"
                        className="min-h-[46px] min-w-[46px] flex flex-col items-center justify-center gap-0.5 active:scale-110 transition-transform"
                      >
                        <MessageCircle className="h-[29px] w-[29px] stroke-[2] text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]" />
                        <span className="text-xs font-semibold text-white tabular-nums drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                          {typeof video.commentCount === 'number'
                            ? video.commentCount
                            : Array.isArray(video.comments)
                            ? video.comments.filter((c) => !c.isDeleted).length
                            : 0}
                        </span>
                      </button>

                      {/* Share Button */}
                      <button
                        type="button"
                        onClick={() => handleShare(baseVideoId)}
                        aria-label="Share video"
                        className="min-h-[46px] min-w-[46px] flex flex-col items-center justify-center gap-0.5 active:scale-110 transition-transform"
                      >
                        <Send className="h-[28px] w-[28px] stroke-[2] text-white -rotate-12 drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]" />
                        <span className="text-xs font-semibold text-white tabular-nums drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                          {video.sharesCount ?? 0}
                        </span>
                      </button>

                      {/* Bookmark / Save Button */}
                      <button
                        type="button"
                        onClick={() => {
                          onToggleSave(baseVideoId);
                          if (!isSaved) recordInteraction(baseVideoObj, 'save');
                          setShareToast(
                            isSaved ? 'Removed from Saved Videos' : 'Saved to your Profile!'
                          );
                          setTimeout(() => setShareToast(null), 1800);
                        }}
                        aria-label={isSaved ? 'Remove bookmark' : 'Save video'}
                        className="min-h-[44px] min-w-[46px] flex flex-col items-center justify-center gap-0.5 active:scale-110 transition-transform"
                      >
                        <Bookmark
                          className={`h-[28px] w-[28px] stroke-[2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)] transition-colors ${
                            isSaved
                              ? 'text-amber-400 fill-amber-400'
                              : 'text-white'
                          }`}
                        />
                        <span className="text-[11px] font-semibold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                          {isSaved ? 'Saved' : 'Save'}
                        </span>
                      </button>

                      {/* Orange #FF8A00 Boost Button */}
                      <button
                        type="button"
                        onClick={() => {
                          if (isOwnVideo) {
                            onOpenBoost(baseVideoId);
                          } else {
                            setShareToast('Boost is for your own videos. Post via + Create to boost!');
                            setTimeout(() => setShareToast(null), 2400);
                          }
                        }}
                        aria-label="Boost video"
                        className="min-h-[46px] min-w-[46px] flex flex-col items-center justify-center gap-0.5 active:scale-110 transition-transform"
                      >
                        <Rocket
                          className="h-[27px] w-[27px] stroke-[2] text-[#FF8A00] drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]"
                        />
                        <span className="text-[11px] font-bold text-[#FF8A00] drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                          {video.isBoosted ? 'Boosted' : 'Boost'}
                        </span>
                      </button>

                      {/* More (⋮) Button — Download, Not Interested, Hide, Block, Report */}
                      <button
                        type="button"
                        onClick={() => setMoreMenuVideoId(baseVideoId)}
                        aria-label="More video options"
                        className="min-h-[42px] min-w-[44px] flex items-center justify-center text-white active:scale-110 transition-transform"
                      >
                        <MoreVertical className="h-[26px] w-[26px] stroke-[2] drop-shadow-[0_2px_6px_rgba(0,0,0,0.8)]" />
                      </button>

                      {/* Square Sound / Creator Audio Thumbnail */}
                      <button
                        type="button"
                        onClick={() => onOpenProfile(creator.id)}
                        aria-label={`${creator.name} audio`}
                        className="mt-0.5 h-8 w-8 rounded-lg overflow-hidden border-2 border-white/90 shadow-md shrink-0"
                      >
                        <UserAvatar
                          src={creator.avatar}
                          name={creator.name}
                          email={creator.email}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    </div>

                    {/* Orange Boosted Label on Video */}
                    {video.isBoosted && (
                      <div className={`absolute ${backgroundUploads.length > 0 && !topSearchOpen && !showFollowingSheet ? 'top-[178px]' : 'top-[104px]'} left-3.5 z-20 px-2.5 py-1 rounded-md bg-[#FF8A00] text-black text-[11px] font-extrabold flex items-center gap-1 shadow-lg`}>
                        <Rocket className="h-3 w-3" />
                        Sponsored · Boosted
                      </div>
                    )}

                    {/* Bottom Info Overlay */}
                    <div className="absolute bottom-5 left-3.5 right-16 z-30 flex flex-col gap-2">
                      {/* Line 1: Avatar (with status coil when active) + Creator Name + Flag + Verified + Outlined Follow */}
                      <div className="flex items-center gap-2 min-w-0">
                        {(() => {
                          const creatorHasStatus = Boolean(activeStatusUserIds?.has(creator.id));
                          return (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  if (creatorHasStatus && onOpenStatus) {
                                    onOpenStatus(creator.id);
                                  } else {
                                    onOpenProfile(creator.id);
                                  }
                                }}
                                aria-label={
                                  creatorHasStatus
                                    ? `Watch ${creator.name}'s status`
                                    : `View ${creator.name}'s profile`
                                }
                                className="shrink-0 rounded-full focus:outline-none"
                              >
                                <div
                                  className={
                                    creatorHasStatus
                                      ? 'p-[2.5px] rounded-full bg-gradient-to-tr from-[#8000FF] via-[#A78BFA] to-fuchsia-500 shadow-[0_0_12px_rgba(128,0,255,0.65)]'
                                      : ''
                                  }
                                >
                                  <UserAvatar
                                    src={creator.avatar}
                                    name={creator.name}
                                    email={creator.email}
                                    className={`h-9 w-9 rounded-full object-cover shrink-0 ${
                                      creatorHasStatus
                                        ? 'border-2 border-black'
                                        : 'border border-white/85'
                                    }`}
                                  />
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => onOpenProfile(creator.id)}
                                className="flex items-center gap-1 min-w-0 text-left"
                              >
                                <span className="font-display font-bold text-sm text-white truncate drop-shadow">
                                  {creator.name}
                                </span>
                                <span className="text-xs shrink-0">{getCountryFlag(creator.country)}</span>
                                <VerifiedBadge
                                  followersCount={creator.followersCount}
                                  isVerified={creator.isVerified}
                                  badgeColor={creator.verificationBadgeColor}
                                  size="sm"
                                />
                              </button>
                            </>
                          );
                        })()}

                        {creatorIsLive && (
                          <button
                            type="button"
                            onClick={() => {
                              const live = activeLiveStreams.find((l) => l.creatorId === creator.id);
                              if (live) onJoinLive(live.id);
                            }}
                            className="px-2 py-0.5 rounded bg-red-600 text-[10px] font-bold text-white flex items-center gap-1 shrink-0"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                            LIVE
                          </button>
                        )}

                        {!isOwnVideo && (
                          <button
                            type="button"
                            onClick={() => {
                              onToggleFollow(creator.id);
                              if (!isFollowing) recordInteraction(baseVideoObj, 'follow');
                            }}
                            className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                              isFollowing
                                ? 'border-white/40 bg-white/15 text-zinc-100 hover:bg-white/25'
                                : 'border-white/85 bg-transparent text-white hover:bg-white/15'
                            }`}
                          >
                            {isFollowing ? 'Following' : 'Follow'}
                          </button>
                        )}
                      </div>

                      {/* Line 2: Caption & Inline Hashtags */}
                      <p className="text-[13px] text-zinc-100 leading-snug line-clamp-2 drop-shadow">
                        {video.caption}{' '}
                        {(Array.isArray(video.hashtags) ? video.hashtags : []).map((tag, tagIdx) => (
                          <button
                            key={`${tag}-${tagIdx}`}
                            type="button"
                            onClick={() => onHashtagClick(tag)}
                            className="font-semibold text-[#C4B5FD] hover:text-white mr-1.5"
                          >
                            {tag}
                          </button>
                        ))}
                      </p>

                      {/* Line 3: Compact Audio + BUSINESS / Orange Boost CTA */}
                      <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/45 backdrop-blur-sm border border-white/15 text-xs font-medium text-white max-w-[195px]">
                          <Music2 className="h-3.5 w-3.5 text-[#C4B5FD] shrink-0" />
                          <span className="truncate">{video.soundName || 'Original sound'}</span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            recordInteraction(baseVideoObj, 'business');
                            onHireCreator(creator.id);
                          }}
                          className="min-h-[38px] px-3.5 rounded-lg bg-[#8000FF] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center gap-1.5 shadow-md transition-colors shrink-0"
                        >
                          <Briefcase className="h-4 w-4" />
                          BUSINESS
                        </button>

                        {isOwnVideo && !video.isBoosted && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenBoost(baseVideoId);
                            }}
                            className="min-h-[32px] px-2.5 rounded-lg bg-[#FF8A00] hover:bg-orange-500 text-black text-[11px] font-extrabold flex items-center gap-1 shrink-0"
                          >
                            <Rocket className="h-3.5 w-3.5" />
                            Boost
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Interactive Seekable Video Playback Progress Bar */}
                    <div
                      role="slider"
                      aria-label="Seek video progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      onClick={(e) => {
                        e.stopPropagation();
                        const videoEl = videoRefs.current[video.id];
                        if (!videoEl) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        if (rect.width <= 0) return;
                        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                        const rawDuration = Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
                        const trimStart =
                          typeof video.trimStartSec === 'number' && video.trimStartSec > 0
                            ? video.trimStartSec
                            : 0;
                        const trimEnd =
                          typeof video.trimEndSec === 'number' && video.trimEndSec > trimStart
                            ? Math.min(video.trimEndSec, rawDuration || video.trimEndSec)
                            : rawDuration;
                        const span = Math.max(0, trimEnd - trimStart);
                        if (span <= 0) return;
                        const nextTime = trimStart + ratio * span;
                        videoEl.currentTime = nextTime;
                        lastVideoTimeRef.current[video.id] = nextTime;
                        const barEl = progressBarRefs.current[video.id];
                        if (barEl) barEl.style.width = `${(ratio * 100).toFixed(2)}%`;
                        if (isActiveCard) {
                          soundEngine.syncToVideoTime(
                            Math.max(0, nextTime - trimStart),
                            video.soundStartSec || 0,
                            videoEl.paused
                          );
                        }
                      }}
                      className="group absolute bottom-0 left-0 right-0 z-25 h-5 flex items-end cursor-pointer"
                    >
                      <div className="w-full h-[3px] group-hover:h-[5px] transition-all bg-white/25 overflow-hidden">
                        <div
                          ref={getProgressRefSetter(video.id)}
                          className="h-full bg-white"
                          style={{ width: '0%' }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Comments Bottom Sheet (TikTok-style nested replies + likes) */}
      {commentVideo && (() => {
        const allComments = Array.isArray(commentVideo.comments) ? commentVideo.comments : [];
        const commentById = new Map(allComments.map((c) => [c.id, c]));
        const repliesByParent = new Map<string, typeof allComments>();
        const topLevelComments: typeof allComments = [];

        for (const c of allComments) {
          if (!c?.id) continue;
          const pid = c.parentId || null;
          if (pid && commentById.has(pid)) {
            const list = repliesByParent.get(pid) || [];
            list.push(c);
            repliesByParent.set(pid, list);
          } else {
            // Safe fallback: if a parent was hard-deleted in DB, render reply as top-level without crashing
            topLevelComments.push(c);
          }
        }

        const totalVisibleCount = allComments.filter((c) => !c.isDeleted).length;

        const beginReply = (
          comment: (typeof allComments)[number],
          rootParentId: string
        ) => {
          const cleanUsername = (comment.userHandle || comment.userName || 'user')
            .trim()
            .replace(/^@+/, '');
          setReplyTarget({
            rootParentId,
            targetCommentId: comment.id,
            replyToUserId: comment.userId,
            replyToUsername: cleanUsername,
          });
          setExpandedReplyParentIds((prev) => ({ ...prev, [rootParentId]: true }));
          window.requestAnimationFrame(() => {
            commentInputRef.current?.focus();
          });
        };

        const renderCommentRow = (
          c: (typeof allComments)[number],
          rootParentId: string,
          isReply: boolean
        ) => {
          const commentUser = users.find((u) => u.id === c.userId);
          const canDeleteComment =
            Boolean(onDeleteComment) &&
            !c.isDeleted &&
            (c.userId === currentUser.id || commentVideo.creatorId === currentUser.id);
          const liked = Boolean(c.likedByMe);
          const likeCount = Math.max(0, c.likesCount ?? 0);
          const replyTag = c.replyToUsername ? c.replyToUsername.replace(/^@+/, '') : null;

          return (
            <div key={c.id} className="flex items-start gap-2.5">
              {c.isDeleted ? (
                <div
                  className={`${
                    isReply ? 'h-6 w-6' : 'h-8 w-8'
                  } rounded-full bg-zinc-900 border border-zinc-800 shrink-0`}
                />
              ) : (
                <UserAvatar
                  src={c.userAvatar}
                  name={c.userName}
                  email={commentUser?.email}
                  hasActiveStatus={Boolean(activeStatusUserIds?.has(c.userId))}
                  onStatusClick={
                    activeStatusUserIds?.has(c.userId) && onOpenStatus
                      ? () => onOpenStatus(c.userId)
                      : undefined
                  }
                  className={`${isReply ? 'h-6 w-6' : 'h-8 w-8'} rounded-full object-cover shrink-0`}
                />
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 text-xs flex-wrap">
                  <span
                    className={`font-semibold ${
                      c.isDeleted ? 'text-zinc-500 italic' : 'text-white'
                    }`}
                  >
                    {c.isDeleted ? 'Deleted' : c.userName}
                  </span>
                  {!c.isDeleted && (
                    <VerifiedBadge
                      followersCount={commentUser?.followersCount ?? c.followersCount ?? 0}
                      isVerified={commentUser?.isVerified ?? c.isVerified}
                      badgeColor={commentUser?.verificationBadgeColor ?? c.verificationBadgeColor}
                      size="sm"
                    />
                  )}
                  <span className="text-[11px] text-zinc-500">{c.createdAt}</span>
                </div>
                <p
                  className={`text-sm mt-0.5 break-words ${
                    c.isDeleted ? 'text-zinc-500 italic' : 'text-zinc-200'
                  }`}
                >
                  {!c.isDeleted && replyTag && (
                    <span className="font-semibold text-[#C4B5FD] mr-1">
                      @{replyTag}
                    </span>
                  )}
                  <span>{c.isDeleted ? 'Comment deleted' : c.text}</span>
                </p>
                {!c.isDeleted && (
                  <div className="mt-1 flex items-center gap-4 text-[11px] font-semibold text-zinc-400">
                    <button
                      type="button"
                      onClick={() => beginReply(c, rootParentId)}
                      className="hover:text-white transition-colors"
                    >
                      Reply
                    </button>
                    {canDeleteComment && (
                      <button
                        type="button"
                        onClick={() => {
                          void Promise.resolve(onDeleteComment?.(commentVideo.id, c.id)).then(
                            (res) => {
                              if (res && !res.ok && res.error) {
                                reportConnectionWeak('Delete comment', res.error);
                              }
                            }
                          );
                        }}
                        aria-label="Delete comment"
                        className="hover:text-red-400 flex items-center gap-1 transition-colors"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
              {!c.isDeleted && (
                <button
                  type="button"
                  onClick={() => {
                    void Promise.resolve(onToggleCommentLike?.(commentVideo.id, c.id)).then(
                      (res) => {
                        if (res && !res.ok && res.error) {
                          reportConnectionWeak('Like comment', res.error);
                        }
                      }
                    );
                  }}
                  aria-label={liked ? 'Unlike comment' : 'Like comment'}
                  className="flex flex-col items-center justify-center min-w-[30px] pt-0.5 text-zinc-400 hover:text-rose-400 shrink-0 transition-colors"
                >
                  <Heart
                    className={`h-4 w-4 ${
                      liked ? 'text-rose-500 fill-rose-500' : 'text-zinc-400'
                    }`}
                  />
                  {likeCount > 0 && (
                    <span
                      className={`text-[10px] font-semibold tabular-nums mt-0.5 ${
                        liked ? 'text-rose-400' : 'text-zinc-500'
                      }`}
                    >
                      {likeCount}
                    </span>
                  )}
                </button>
              )}
            </div>
          );
        };

        return (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end lg:items-center justify-center">
            <div className="w-full max-w-md bg-zinc-950 border-t lg:border border-zinc-800 rounded-t-3xl lg:rounded-3xl p-5 max-h-[80dvh] flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
                <h3 className="font-display text-sm font-bold text-white tabular-nums">
                  {totalVisibleCount} {totalVisibleCount === 1 ? 'Comment' : 'Comments'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setCommentVideoId(null);
                    setReplyTarget(null);
                  }}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto py-4 space-y-4">
                {commentsLoading && allComments.length === 0 ? (
                  <div className="flex items-center justify-center py-8 gap-2 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin text-[#A78BFA]" />
                    Loading comments...
                  </div>
                ) : topLevelComments.length === 0 ? (
                  <p className="text-center text-xs text-zinc-500 py-8">
                    Be the first to comment on this video.
                  </p>
                ) : (
                  topLevelComments.map((c) => {
                    const childReplies = repliesByParent.get(c.id) || [];
                    const isExpanded = Boolean(expandedReplyParentIds[c.id]);
                    return (
                      <div key={c.id} className="space-y-2.5">
                        {renderCommentRow(c, c.id, false)}
                        {childReplies.length > 0 && (
                          <div className="ml-10 space-y-2.5">
                            {isExpanded ? (
                              <>
                                <div className="pl-3 border-l border-zinc-800 space-y-3">
                                  {childReplies.map((rep) => renderCommentRow(rep, c.id, true))}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedReplyParentIds((prev) => ({
                                      ...prev,
                                      [c.id]: false,
                                    }))
                                  }
                                  className="text-[11px] font-semibold text-zinc-400 hover:text-white flex items-center gap-1"
                                >
                                  <ChevronUp className="h-3.5 w-3.5" />
                                  Hide replies
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedReplyParentIds((prev) => ({
                                    ...prev,
                                    [c.id]: true,
                                  }))
                                }
                                className="text-[11px] font-semibold text-[#A78BFA] hover:text-white flex items-center gap-1.5"
                              >
                                <span className="inline-block w-5 h-px bg-zinc-700" />
                                View {childReplies.length}{' '}
                                {childReplies.length === 1 ? 'reply' : 'replies'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {replyTarget && (
                <div className="mb-2 px-3 py-1.5 rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/30 flex items-center justify-between gap-2 text-xs">
                  <span className="text-zinc-200 truncate">
                    Replying to{' '}
                    <span className="font-bold text-[#C4B5FD]">
                      @{replyTarget.replyToUsername}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label="Cancel reply"
                    className="text-zinc-400 hover:text-white p-0.5"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const clean = commentDraft.trim();
                  if (!clean || commentSubmitting) return;
                  setCommentSubmitting(true);
                  const activeReply = replyTarget;
                  try {
                    const res = await onAddComment(
                      commentVideo.id,
                      clean,
                      activeReply
                        ? {
                            parentId: activeReply.rootParentId,
                            targetCommentId: activeReply.targetCommentId,
                            replyToUserId: activeReply.replyToUserId,
                            replyToUsername: activeReply.replyToUsername,
                          }
                        : undefined
                    );
                    if (res && !res.ok) {
                      reportConnectionWeak('Post comment', res.error);
                      return;
                    }
                    recordInteraction(commentVideo, 'comment');
                    setCommentDraft('');
                    if (activeReply) {
                      setExpandedReplyParentIds((prev) => ({
                        ...prev,
                        [activeReply.rootParentId]: true,
                      }));
                    }
                    setReplyTarget(null);
                  } finally {
                    setCommentSubmitting(false);
                  }
                }}
                className="pt-3 border-t border-zinc-800 flex items-center gap-2"
              >
                <input
                  ref={commentInputRef}
                  type="text"
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder={
                    replyTarget
                      ? `Reply to @${replyTarget.replyToUsername}...`
                      : 'Add a comment...'
                  }
                  className="flex-1 min-h-[44px] bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                />
                <button
                  type="submit"
                  disabled={commentSubmitting || !commentDraft.trim()}
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-white flex items-center justify-center"
                >
                  {commentSubmitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </button>
              </form>
            </div>
          </div>
        );
      })()}

      {/* 24-Hour SPARK Story Viewer Modal */}
      {activeStoryIndex !== null && visibleStories[activeStoryIndex] && (() => {
        const story = visibleStories[activeStoryIndex];
        const creator = getUserById(story.creatorId);
        const hoursLeft = Math.max(
          1,
          Math.ceil((story.expiresAt - Date.now()) / (1000 * 60 * 60))
        );
        const storyFilterClass = getFilterClassName(story.filterId);
        const storyFrameClass = getCropFrameClass(story.cropAspect);
        return (
          <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center">
            <div className="relative h-full w-full lg:max-w-[440px] lg:h-[calc(100dvh-28px)] lg:rounded-3xl overflow-hidden bg-zinc-950 lg:border lg:border-zinc-800 flex flex-col justify-between">
              {/* Story Media Stage */}
              <div className="absolute inset-0 bg-black flex items-center justify-center">
                <div className={`${storyFrameClass} relative overflow-hidden flex items-center justify-center`}>
                  {story.isVideoFile ? (
                    <video
                      src={story.mediaUrl}
                      autoPlay
                      muted
                      loop
                      playsInline
                      preload="metadata"
                      className={`h-full w-full object-cover ${storyFilterClass}`}
                    />
                  ) : (
                    <img
                      src={story.mediaUrl}
                      alt="SPARK Story"
                      loading="lazy"
                      decoding="async"
                      className={`h-full w-full object-cover ${storyFilterClass}`}
                      referrerPolicy="no-referrer"
                    />
                  )}
                  {story.textOverlays?.map((item) => (
                    <div
                      key={item.id}
                      style={{ left: `${item.x}%`, top: `${item.y}%`, color: item.color }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-10 px-3 py-1 rounded-xl bg-black/55 backdrop-blur-sm text-base font-extrabold drop-shadow-lg whitespace-nowrap"
                    >
                      {item.text}
                    </div>
                  ))}
                  {story.stickers?.map((stk) => (
                    <div
                      key={stk.id}
                      style={{ left: `${stk.x}%`, top: `${stk.y}%` }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-10 text-5xl drop-shadow-xl"
                    >
                      {stk.emoji}
                    </div>
                  ))}
                  <OverlayStaticRenderer overlays={story.overlays} />
                </div>
                <div className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/50 to-transparent pointer-events-none" />
                <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/45 to-transparent pointer-events-none" />
              </div>

              {/* Story Top Bars & Creator Header */}
              <div className="relative z-20 p-4 space-y-3">
                <div className="flex gap-1">
                  {visibleStories.map((s, idx) => (
                    <div key={s.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
                      <div
                        className={`h-full ${
                          idx <= activeStoryIndex ? 'w-full bg-white' : 'w-0'
                        }`}
                      />
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {creator && (
                      <UserAvatar
                        src={creator.avatar}
                        name={creator.name}
                        email={creator.email}
                        className="h-9 w-9 rounded-full object-cover border border-white/40"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-white truncate">
                          {creator?.name || 'Creator'}
                        </p>
                        {creator && (
                          <VerifiedBadge
                            followersCount={creator.followersCount}
                            isVerified={creator.isVerified}
                            badgeColor={creator.verificationBadgeColor}
                            size="sm"
                          />
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-300">
                        SPARK Story · Disappears in {hoursLeft}h · {story.privacy}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {story.creatorId === currentUser.id && onDeleteStory && (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteStory(story.id);
                          setActiveStoryIndex(null);
                        }}
                        aria-label="Delete story"
                        className="h-9 w-9 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-red-400 hover:bg-black/80"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveStoryIndex(null)}
                      aria-label="Close story"
                      className="h-9 w-9 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Left / Right Story Step Controls */}
              <div className="relative z-20 flex-1 flex items-center justify-between px-3">
                <button
                  type="button"
                  disabled={activeStoryIndex === 0}
                  onClick={() => setActiveStoryIndex((i) => (i !== null && i > 0 ? i - 1 : i))}
                  aria-label="Previous story"
                  className="h-10 w-10 rounded-full bg-black/45 flex items-center justify-center text-white disabled:opacity-0"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveStoryIndex((i) =>
                      i !== null && i < visibleStories.length - 1 ? i + 1 : null
                    )
                  }
                  aria-label="Next story"
                  className="h-10 w-10 rounded-full bg-black/45 flex items-center justify-center text-white"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>

              <div className="relative z-20 p-4 text-center">
                {story.soundName && (
                  <p className="text-xs font-semibold text-[#C4B5FD]">🎵 {story.soundName}</p>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Report Video Sheet */}
      {reportVideoId && onReportVideo && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end lg:items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                <Flag className="h-4 w-4 text-red-400" />
                Report Video
              </h3>
              <button
                type="button"
                onClick={() => setReportVideoId(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-zinc-400">
              Why are you reporting this video to SPARK Admin?
            </p>
            <div className="space-y-2">
              {[
                'Inappropriate or unsafe content',
                'Spam or misleading promotion',
                'Copyright or stolen clip',
                'Harassment or bullying',
              ].map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => {
                    onReportVideo(reportVideoId, reason);
                    setReportVideoId(null);
                    setShareToast('Report submitted to SPARK Admin.');
                    setTimeout(() => setShareToast(null), 2200);
                  }}
                  className="w-full p-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-left text-xs font-semibold text-white"
                >
                  {reason}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {/* Go Live Setup Modal (Camera OR Post a Video on Live) */}
      {showGoLiveModal && onStartLive && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-red-600/20 border border-red-500/40 flex items-center justify-center">
                  <Radio className="h-4 w-4 text-red-400" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-white">
                    Go Live on SPARK
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Stream camera or post a video live to earn gifts &amp; comments
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGoLiveModal(false)}
                aria-label="Close Go Live setup"
                className="min-h-[40px] min-w-[40px] rounded-full bg-zinc-900 flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-zinc-900 border border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  setGoLiveError(null);
                  setGoLiveSourceType('camera');
                }}
                className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  goLiveSourceType === 'camera'
                    ? 'bg-[#7C3AED] text-white'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                Camera Live
              </button>
              <button
                type="button"
                onClick={() => {
                  setGoLiveError(null);
                  setGoLiveSourceType('video');
                }}
                className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                  goLiveSourceType === 'video'
                    ? 'bg-[#7C3AED] text-white'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Video className="h-3.5 w-3.5" />
                Post Video Live
              </button>
            </div>

            <input
              ref={goLiveFileInputRef}
              type="file"
              accept="video/*"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                const preValidation = validateVideoFileForUpload(file);
                if (!preValidation.ok) {
                  setGoLiveError(preValidation.error || 'Unsupported video file.');
                  return;
                }
                setGoLiveError(null);
                setGoLiveUploading(true);
                try {
                  let uploadFile = file;
                  let trimmedClip = false;
                  const rawDur = await new Promise<number>((resolve) => {
                    let settled = false;
                    const probeUrl = URL.createObjectURL(file);
                    const probe = document.createElement('video');
                    probe.preload = 'metadata';
                    probe.muted = true;
                    const done = (d: number) => {
                      if (settled) return;
                      settled = true;
                      window.clearTimeout(timer);
                      URL.revokeObjectURL(probeUrl);
                      resolve(d);
                    };
                    const timer = window.setTimeout(() => done(0), 2500);
                    probe.onloadedmetadata = () =>
                      done(Number.isFinite(probe.duration) ? probe.duration : 0);
                    probe.onerror = () => done(0);
                    probe.src = probeUrl;
                  });

                  if (rawDur > MAX_FEED_VIDEO_DURATION_SEC) {
                    const trimmed = await trimVideoToMaxDuration(
                      file,
                      MAX_FEED_VIDEO_DURATION_SEC
                    ).catch(() => null);
                    if (trimmed?.file) {
                      uploadFile = trimmed.file;
                      trimmedClip = true;
                    }
                  }

                  const finalValidation = validateVideoFileForUpload(uploadFile);
                  if (!finalValidation.ok) {
                    setGoLiveError(finalValidation.error || 'Unsupported video file.');
                    return;
                  }

                  const vidId = `vid-live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                  const res = await saveVideoToSupabase(
                    {
                      id: vidId,
                      creatorId: currentUser.id,
                      country: currentUser.country || 'Uganda',
                      title: goLiveTitle.trim() || uploadFile.name.replace(/\.[^.]+$/, '') || 'Live Video',
                      caption: goLiveTitle.trim() || 'Live Video',
                      hashtags: ['#spark', '#live'],
                      category: 'Dance',
                      mediaUrl: URL.createObjectURL(uploadFile),
                      soundName: 'Original Sound',
                      isVideoFile: true,
                      ...(rawDur > MAX_FEED_VIDEO_DURATION_SEC && !trimmedClip
                        ? { trimStartSec: 0, trimEndSec: MAX_FEED_VIDEO_DURATION_SEC }
                        : {}),
                      likesCount: 0,
                      likedByMe: false,
                      sharesCount: 0,
                      comments: [],
                      createdAt: new Date().toISOString(),
                    },
                    uploadFile
                  );
                  if (res.savedRemote && res.videoUrl) {
                    setGoLiveVideoUrl(res.videoUrl);
                    if (res.coverUrl) setGoLiveCoverUrl(res.coverUrl);
                  } else {
                    reportConnectionWeak('Go Live upload', res.error);
                  }
                } catch (err) {
                  reportConnectionWeak('Go Live upload', err);
                } finally {
                  setGoLiveUploading(false);
                }
              }}
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (goLiveSourceType === 'video') {
                  const trimmedUrl = goLiveVideoUrl.trim();
                  if (!trimmedUrl || !isValidRemoteVideoUrl(trimmedUrl)) {
                    setGoLiveError('Upload a video, pick one of your videos, or paste an http(s) video URL.');
                    return;
                  }
                }
                const finalTitle = goLiveTitle.trim() || 'Chilling in Kampala';
                const chosenVideoUrl =
                  goLiveSourceType === 'video' ? goLiveVideoUrl.trim() : undefined;
                const chosenCover =
                  goLiveSourceType === 'video' && goLiveCoverUrl.trim()
                    ? goLiveCoverUrl.trim()
                    : undefined;
                setShowGoLiveModal(false);
                setGoLiveTitle('');
                setGoLiveVideoUrl('');
                setGoLiveCoverUrl('');
                setGoLiveError(null);
                onStartLive(finalTitle, goLiveCategory, {
                  videoUrl: chosenVideoUrl,
                  coverImage: chosenCover,
                });
              }}
              className="space-y-4"
            >
              {goLiveSourceType === 'video' && (
                <div className="space-y-3 rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Film className="h-3.5 w-3.5 text-[#A78BFA]" />
                      Choose Video for Live
                    </span>
                    <button
                      type="button"
                      disabled={goLiveUploading}
                      onClick={() => goLiveFileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5"
                    >
                      {goLiveUploading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Uploading...
                        </>
                      ) : (
                        <>
                          <Upload className="h-3.5 w-3.5" />
                          Upload Video
                        </>
                      )}
                    </button>
                  </div>

                  <div className="relative">
                    <Link2 className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="url"
                      value={goLiveVideoUrl}
                      onChange={(e) => {
                        setGoLiveError(null);
                        setGoLiveVideoUrl(e.target.value);
                      }}
                      placeholder="Or paste video link (https://...)"
                      className="w-full h-10 rounded-xl bg-zinc-950 border border-zinc-800 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                    />
                  </div>

                  {videos.filter((v) => v.creatorId === currentUser.id && v.isVideoFile).length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-zinc-400">
                        Or pick from your videos:
                      </p>
                      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                        {videos
                          .filter((v) => v.creatorId === currentUser.id && v.isVideoFile)
                          .slice(0, 10)
                          .map((v) => {
                            const selected = goLiveVideoUrl === v.mediaUrl;
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => {
                                  setGoLiveError(null);
                                  setGoLiveVideoUrl(v.mediaUrl);
                                  setGoLiveCoverUrl(v.coverUrl || '');
                                  if (!goLiveTitle.trim()) {
                                    setGoLiveTitle(v.title || v.caption || 'Live Video');
                                  }
                                }}
                                className={`relative w-16 h-24 rounded-xl overflow-hidden shrink-0 border-2 transition-all ${
                                  selected
                                    ? 'border-[#7C3AED] ring-2 ring-[#7C3AED]/40'
                                    : 'border-zinc-800 hover:border-zinc-600'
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

                  {goLiveVideoUrl && isValidRemoteVideoUrl(goLiveVideoUrl.trim()) && (
                    <div className="rounded-xl overflow-hidden bg-black border border-zinc-800 aspect-video">
                      <video
                        src={goLiveVideoUrl.trim()}
                        autoPlay
                        muted
                        loop
                        playsInline
                        className="h-full w-full object-contain"
                      />
                    </div>
                  )}

                  {goLiveError && (
                    <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 px-3 py-2 text-[11px] font-medium text-zinc-200">
                      {goLiveError}
                    </div>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  Live Title
                </label>
                <input
                  type="text"
                  value={goLiveTitle}
                  onChange={(e) => setGoLiveTitle(e.target.value)}
                  placeholder="Chilling in Kampala"
                  autoFocus
                  className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-2">
                  Choose Category
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {LIVE_CATEGORIES.map((cat) => {
                    const active = goLiveCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setGoLiveCategory(cat)}
                        className={`min-h-[42px] px-3 rounded-xl text-xs font-bold transition-colors border whitespace-nowrap ${
                          active
                            ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="submit"
                disabled={goLiveUploading}
                className="w-full min-h-[48px] rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-red-600/30 transition-colors"
              >
                <Radio className="h-4 w-4" />
                {goLiveSourceType === 'video' ? 'Post Video on Live' : 'Go Live Now'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TikTok-Style 'Send to' Share Bottom Sheet */}
      {(() => {
        const shareVideo = shareSheetVideoId
          ? videos.find((v) => v.id === shareSheetVideoId) || null
          : null;
        const shareCreator = shareVideo ? getUserById(shareVideo.creatorId) : undefined;
        if (!shareVideo || !shareCreator) return null;

        return (
          <ShareSheetModal
            video={shareVideo}
            creator={shareCreator}
            currentUser={currentUser}
            users={users}
            onClose={() => setShareSheetVideoId(null)}
            onSendToFriend={(vid, friend) => {
              onSendVideoToFriend(vid, friend);
              showToast(`Sent to ${friend.name} in SPARK Chat!`);
            }}
            onRepost={(vid) => {
              const wasReposted = Boolean(vid.repostedByIds?.includes(currentUser.id));
              onRepostVideo(vid.id);
              showToast(wasReposted ? 'Removed repost from profile' : 'Reposted to your profile!');
            }}
            onTrackExternalShare={(videoId, channelLabel) => {
              onShareVideo(videoId);
              showToast(channelLabel);
            }}
            onReport={(vid) => {
              setShareSheetVideoId(null);
              setReportVideoId(vid.id);
            }}
            onDownload={(vid) => {
              setShareSheetVideoId(null);
              onShareVideo(vid.id);
              handleDownload(vid);
            }}
            onAddToStory={(vid) => {
              onAddVideoToStory(vid);
              setShareSheetVideoId(null);
              showToast('Added to your SPARK Story!');
            }}
            onDuet={(vid) => {
              setShareSheetVideoId(null);
              onStartDuet(vid);
            }}
          />
        );
      })()}

      {/* Instagram-style More (⋮) Video Actions Drawer */}
      {(() => {
        const moreVideo = moreMenuVideoId
          ? videos.find((v) => v.id === moreMenuVideoId) || null
          : null;
        if (!moreVideo) return null;
        const own = moreVideo.creatorId === currentUser.id;
        return (
          <div
            onClick={() => setMoreMenuVideoId(null)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end justify-center"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-t-3xl bg-zinc-950 border-t border-zinc-800 p-4 pb-6 space-y-2 animate-slide-up"
            >
              <div className="w-10 h-1 rounded-full bg-zinc-700 mx-auto mb-2" />
              <button
                type="button"
                onClick={() => {
                  setMoreMenuVideoId(null);
                  handleDownload(moreVideo);
                }}
                className="w-full min-h-[46px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 flex items-center gap-3 text-sm font-semibold text-white"
              >
                <Download className="h-4 w-4 text-zinc-300" />
                Download Video
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuVideoId(null);
                  if (own) {
                    onOpenBoost(moreVideo.id);
                  } else {
                    showToast('Boost is for your own videos. Post via + Create to boost!');
                  }
                }}
                className="w-full min-h-[46px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 flex items-center gap-3 text-sm font-semibold text-white"
              >
                <Rocket className="h-4 w-4 text-[#A78BFA]" />
                Boost Video
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuVideoId(null);
                  setShareSheetVideoId(moreVideo.id);
                }}
                className="w-full min-h-[46px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 flex items-center gap-3 text-sm font-semibold text-white"
              >
                <Share2 className="h-4 w-4 text-zinc-300" />
                Share &amp; Send to Friends
              </button>
              {own && onEditVideo && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuVideoId(null);
                    setEditingVideoId(moreVideo.id);
                    setEditCaption(moreVideo.caption || '');
                    setEditHashtags((moreVideo.hashtags || []).join(' '));
                    setEditCategory(moreVideo.category || 'Dance');
                    setEditPrivacy(moreVideo.privacy || 'Everyone');
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 flex items-center gap-3 text-sm font-semibold text-white"
                >
                  <Edit3 className="h-4 w-4 text-[#A78BFA]" />
                  Edit Caption &amp; Settings
                </button>
              )}
              {own && onDeleteOwnVideo && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuVideoId(null);
                    setDeleteConfirmVideoId(moreVideo.id);
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-red-500/10 hover:bg-red-500/20 flex items-center gap-3 text-sm font-semibold text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete My Video
                </button>
              )}
              {!own && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuVideoId(null);
                    markNotInterested(moreVideo);
                    setPrefRevision((r) => r + 1);
                    showToast('Got it. Showing fewer videos like this.');
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 flex items-center gap-3 text-sm font-semibold text-zinc-200"
                >
                  <ThumbsDown className="h-4 w-4 text-zinc-400" />
                  Not Interested
                </button>
              )}
              {!own && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuVideoId(null);
                    hideCreator(moreVideo.creatorId);
                    setPrefRevision((r) => r + 1);
                    showToast('Creator hidden from your For You feed.');
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 flex items-center gap-3 text-sm font-semibold text-zinc-200"
                >
                  <EyeOff className="h-4 w-4 text-zinc-400" />
                  Hide Creator
                </button>
              )}
              {!own && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuVideoId(null);
                    blockCreator(moreVideo.creatorId);
                    onBlockUser?.(moreVideo.creatorId);
                    setPrefRevision((r) => r + 1);
                    showToast('Creator blocked. You can unblock in Profile Settings.');
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 flex items-center gap-3 text-sm font-semibold text-amber-300"
                >
                  <UserX className="h-4 w-4" />
                  Block Creator
                </button>
              )}
              {!own && onReportVideo && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuVideoId(null);
                    setReportVideoId(moreVideo.id);
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-red-500/10 hover:bg-red-500/20 flex items-center gap-3 text-sm font-semibold text-red-400"
                >
                  <Flag className="h-4 w-4" />
                  Report Video
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Creator Edit Video Modal */}
      {editingVideoId && onEditVideo && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white flex items-center gap-2">
                <Edit3 className="h-4 w-4 text-[#A78BFA]" />
                Edit Video Details
              </h3>
              <button
                type="button"
                onClick={() => setEditingVideoId(null)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editCaption.trim()) return;
                setEditSaving(true);
                const parsedTags = editHashtags
                  .split(/\s+/)
                  .map((t) => t.trim())
                  .filter(Boolean)
                  .map((t) => (t.startsWith('#') ? t : `#${t}`));
                const ok = await onEditVideo(editingVideoId, {
                  caption: editCaption.trim(),
                  hashtags: parsedTags,
                  category: editCategory,
                  privacy: editPrivacy,
                });
                setEditSaving(false);
                if (ok) {
                  setEditingVideoId(null);
                  showToast('Video details updated!');
                } else {
                  showToast('Could not update video right now.');
                }
              }}
              className="space-y-3.5"
            >
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Caption
                </label>
                <textarea
                  rows={3}
                  value={editCaption}
                  onChange={(e) => setEditCaption(e.target.value)}
                  className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Hashtags
                </label>
                <input
                  type="text"
                  value={editHashtags}
                  onChange={(e) => setEditHashtags(e.target.value)}
                  placeholder="#spark #kampala"
                  className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Category
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value as VideoCategory)}
                    className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white focus:outline-none focus:border-[#7C3AED]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c === 'Business' ? 'BUSINESS' : c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Privacy
                  </label>
                  <select
                    value={editPrivacy}
                    onChange={(e) => setEditPrivacy(e.target.value as PrivacySetting)}
                    className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white focus:outline-none focus:border-[#7C3AED]"
                  >
                    <option value="Everyone">Everyone</option>
                    <option value="Followers">Followers</option>
                    <option value="Only Me">Only me</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={editSaving}
                className="w-full min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-sm font-bold"
              >
                {editSaving ? 'Saving...' : 'Save Video Changes'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Creator Delete Video Confirm Modal */}
      {deleteConfirmVideoId && onDeleteOwnVideo && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-white">
              Delete this video?
            </h3>
            <p className="text-xs text-zinc-400">
              This removes your video from the For You feed and your profile permanently.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteConfirmVideoId(null)}
                className="min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-semibold text-zinc-300"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={async () => {
                  setDeleteBusy(true);
                  const ok = await onDeleteOwnVideo(deleteConfirmVideoId);
                  setDeleteBusy(false);
                  setDeleteConfirmVideoId(null);
                  showToast(ok ? 'Video deleted.' : 'Could not delete video.');
                }}
                className="min-h-[44px] rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-xs font-bold text-white"
              >
                {deleteBusy ? 'Deleting...' : 'Delete Video'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
