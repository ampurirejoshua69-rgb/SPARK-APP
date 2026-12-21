import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bookmark,
  Download,
  Heart,
  MessageCircle,
  Play,
  Radio,
  Rocket,
  Share2,
  X,
  Send,
  Briefcase,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
} from 'lucide-react';
import { getFilterClassName } from '../lib/soundPlayer';
import { createBrandedDownload } from '../lib/brandedDownload';
import { SPARK_LOGO } from '../data/seedData';
import {
  rankForYouVideos,
  recordVideoAction,
  recordVideoCompletion,
  recordVideoImpression,
  recordWatchTime,
  recordWatchProgress,
  recordQuickSkip,
} from '../lib/recommendations';
import { FeedTab, LiveStream, PrivacySetting, StoryItem, User, VideoPost } from '../types';
import { OverlayStaticRenderer } from './OverlayStudioLayer';
import { getCropFrameClass } from './PostEditScreen';
import { VerifiedBadge } from './VerifiedBadge';

interface HomeFeedProps {
  currentUser: User;
  users: User[];
  videos: VideoPost[];
  stories: StoryItem[];
  liveStreams: LiveStream[];
  unreadNotificationsCount: number;
  activeVideoId?: string | null;
  onToggleLike: (videoId: string) => void;
  onToggleSave: (videoId: string) => void;
  onAddComment: (videoId: string, text: string) => void;
  onShareVideo: (videoId: string) => void;
  onToggleFollow: (creatorId: string) => void;
  onHireCreator: (creatorId: string) => void;
  onOpenProfile: (creatorId: string) => void;
  onJoinLive: (liveId: string) => void;
  onOpenBoost: (videoId: string) => void;
  onOpenNotifications: () => void;
  onHashtagClick: (tag: string) => void;
  onDeleteStory?: (storyId: string) => void;
  onOpenCamera?: () => void;
}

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
  onToggleLike,
  onToggleSave,
  onAddComment,
  onShareVideo,
  onToggleFollow,
  onHireCreator,
  onOpenProfile,
  onJoinLive,
  onOpenBoost,
  onOpenNotifications,
  onHashtagClick,
  onDeleteStory,
  onOpenCamera,
}) => {
  const [feedTab, setFeedTab] = useState<FeedTab>('for-you');
  const [hdMode, setHdMode] = useState(true);
  const [pausedIds, setPausedIds] = useState<Record<string, boolean>>({});
  const [activeVideoId, setActiveVideoId] = useState<string | null>(videos[0]?.id ?? null);
  const [needsSoundTap, setNeedsSoundTap] = useState(false);
  const [burstHearts, setBurstHearts] = useState<Record<string, BurstHeart[]>>({});
  const [commentVideoId, setCommentVideoId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [activeStoryIndex, setActiveStoryIndex] = useState<number | null>(null);
  const [notInterestedVideoId, setNotInterestedVideoId] = useState<string | null>(null);
  const [recommendationRevision, setRecommendationRevision] = useState(0);
  const activeWatchSessionRef = useRef<{ videoId: string; seconds: number } | null>(null);
  const completedVideosRef = useRef<Record<string, boolean>>({});

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lastTapRef = useRef<Record<string, number>>({});
  const prevTopVideoIdRef = useRef<string | null>(videos[0]?.id ?? null);
  const previousVideoCountRef = useRef(videos.length);

  const canViewByPrivacy = (creatorId: string, privacy?: PrivacySetting) => {
    if (!privacy || privacy === 'Everyone') return true;
    if (creatorId === currentUser.id) return true;
    if (privacy === 'Friends') return currentUser.followingIds.includes(creatorId);
    return false;
  };

  const privacyFilteredVideos = useMemo(
    () => videos.filter((v) => canViewByPrivacy(v.creatorId, v.privacy)),
    [videos, currentUser.id, currentUser.followingIds]
  );

  const visibleVideos = useMemo(
    () => feedTab === 'following'
      ? privacyFilteredVideos.filter(
          (v) => currentUser.followingIds.includes(v.creatorId) || v.creatorId === currentUser.id
        )
      : feedTab === 'for-you'
        ? rankForYouVideos(privacyFilteredVideos, currentUser.id, currentUser.followingIds)
        : privacyFilteredVideos,
    [feedTab, privacyFilteredVideos, currentUser.id, currentUser.followingIds, recommendationRevision]
  );

  const nowMs = Date.now();
  const visibleStories = stories.filter(
    (s) => s.expiresAt > nowMs && canViewByPrivacy(s.creatorId, s.privacy)
  );

  const activeLiveStreams = liveStreams.filter((l) => l.isLive);

  const getUserById = (id: string) => users.find((u) => u.id === id);

  // Record impressions and short skips for the For You recommendation model.
  useEffect(() => {
    const previous = activeWatchSessionRef.current;
    if (previous && previous.videoId !== activeVideoId && feedTab === 'for-you') {
      const previousVideo = videos.find((video) => video.id === previous.videoId);
      if (previousVideo) recordQuickSkip(currentUser.id, previousVideo, previous.seconds);
    }

    const activeVideo = videos.find((video) => video.id === activeVideoId);
    if (feedTab === 'for-you' && activeVideo) {
      recordVideoImpression(currentUser.id, activeVideo);
      activeWatchSessionRef.current = { videoId: activeVideo.id, seconds: 0 };
      setRecommendationRevision((value) => value + 1);
    } else {
      activeWatchSessionRef.current = null;
    }
  }, [activeVideoId, feedTab, currentUser.id]);

  // Count real foreground viewing time; Following remains chronological and untracked for ranking.
  useEffect(() => {
    if (feedTab !== 'for-you' || !activeVideoId || pausedIds[activeVideoId]) return;
    const activeVideo = videos.find((video) => video.id === activeVideoId);
    if (!activeVideo) return;

    const timer = window.setInterval(() => {
      recordWatchTime(currentUser.id, activeVideo, 1);
      if (activeWatchSessionRef.current?.videoId === activeVideo.id) {
        activeWatchSessionRef.current.seconds += 1;
        if (activeWatchSessionRef.current.seconds === 10) {
          setRecommendationRevision((value) => value + 1);
        }
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeVideoId, feedTab, pausedIds, videos, currentUser.id]);

  // Jump to newly posted / top video when a new post is added
  useEffect(() => {
    const topId = visibleVideos[0]?.id ?? null;
    const hasNewVideo = videos.length > previousVideoCountRef.current;
    previousVideoCountRef.current = videos.length;

    // Re-ranking must not yank the viewer away from the video they are watching.
    if (topId && hasNewVideo) {
      prevTopVideoIdRef.current = topId;
      setActiveVideoId(topId);
      feedContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    } else if (!activeVideoId && topId) {
      prevTopVideoIdRef.current = topId;
      setActiveVideoId(topId);
    }
  }, [visibleVideos, activeVideoId, videos.length]);

  // Observe which video card is currently in view
  useEffect(() => {
    if (feedTab === 'live') return;
    const root = feedContainerRef.current;
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const id = entry.target.getAttribute('data-video-id');
            if (id) setActiveVideoId(id);
          }
        });
      },
      { root, threshold: [0.6] }
    );

    visibleVideos.forEach((v) => {
      const el = cardRefs.current[v.id];
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [feedTab, visibleVideos]);

  // Sync play/pause and unmuted sound for the active video only
  useEffect(() => {
    const currentId = activeVideoId || visibleVideos[0]?.id || null;

    Object.entries(videoRefs.current).forEach(([id, videoEl]) => {
      if (!videoEl) return;
      const shouldPlay =
        feedTab !== 'live' && id === currentId && !pausedIds[id];

      if (!shouldPlay) {
        videoEl.pause();
        return;
      }

      const targetVideo = visibleVideos.find((v) => v.id === id);
      videoEl.playbackRate = targetVideo?.playbackRate || 1;
      videoEl.muted = false;
      videoEl.volume = 1;
      const playPromise = videoEl.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setNeedsSoundTap(false);
          })
          .catch(() => {
            // Browser blocked unmuted autoplay before user interaction — play muted until tap
            videoEl.muted = true;
            videoEl.play().catch(() => {});
            setNeedsSoundTap(true);
          });
      }
    });
  }, [activeVideoId, pausedIds, feedTab, visibleVideos]);

  const handleVideoStageTap = (
    videoId: string,
    e: React.MouseEvent<HTMLDivElement>
  ) => {
    const activeEl = videoRefs.current[videoId];
    if (activeEl && activeEl.muted) {
      activeEl.muted = false;
      activeEl.volume = 1;
      activeEl.play().catch(() => {});
      setNeedsSoundTap(false);
      return;
    }

    const now = Date.now();
    const lastTap = lastTapRef.current[videoId] || 0;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (now - lastTap < 300) {
      // Double-tap to like
      const targetVideo = videos.find((v) => v.id === videoId);
      if (targetVideo && !targetVideo.likedByMe) {
        onToggleLike(videoId);
        recordVideoAction(currentUser.id, targetVideo, 'liked');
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
      setTimeout(() => {
        if (lastTapRef.current[videoId] === now) {
          setPausedIds((prev) => ({ ...prev, [videoId]: !prev[videoId] }));
        }
      }, 220);
    }
  };

  const handleShare = (videoId: string) => {
    const video = videos.find((item) => item.id === videoId);
    if (video) recordVideoAction(currentUser.id, video, 'shared');
    onShareVideo(videoId);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(window.location.href).catch(() => {});
    }
    setShareToast('Link copied! Shared to your clipboard.');
    setTimeout(() => setShareToast(null), 2200);
  };

  const handleDownload = async (video: VideoPost) => {
    const creator = getUserById(video.creatorId);
    const username = creator?.handle || '@sparkcreator';
    try {
      const { blob, extension } = await createBrandedDownload({
        mediaUrl: video.mediaUrl,
        username,
        title: video.title,
        isVideo: Boolean(video.isVideoFile),
        logoUrl: SPARK_LOGO,
      });
      const safeName = (video.title || 'spark-download')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const filename = `${safeName || 'spark-media'}-spark.${extension}`;
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
      setShareToast(video.isVideoFile
        ? 'SPARK video exported with watermark and outro!'
        : 'SPARK photo exported with watermark!');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create the branded download.';
      setShareToast(message);
    }
    setTimeout(() => setShareToast(null), 3500);
  };

  const scrollFeedBy = (direction: 1 | -1) => {
    const el = feedContainerRef.current;
    if (!el) return;
    el.scrollBy({ top: direction * el.clientHeight, behavior: 'smooth' });
  };

  const commentVideo = videos.find((v) => v.id === commentVideoId) || null;

  return (
    <div className="relative h-full w-full bg-black flex flex-col items-center justify-center overflow-hidden">
      {/* Top Overlay Navigation Bar */}
      <div className="absolute top-0 left-0 right-0 z-30 flex items-center justify-between px-4 pt-3 pb-4 bg-gradient-to-b from-black/45 via-black/15 to-transparent pointer-events-none">
        {/* Brand Spacer (Coins kept exclusively in Live) */}
        <div className="min-w-[44px]">
          <span className="font-display text-sm font-extrabold tracking-tight text-white/90 lg:hidden">
            SPARK
          </span>
        </div>

        {/* Top Feed Tabs: For You · Following · Live */}
        <div className="pointer-events-auto flex items-center gap-4">
          {(['for-you', 'following', 'live'] as FeedTab[]).map((tab) => {
            const label = tab === 'for-you' ? 'For You' : tab === 'following' ? 'Following' : 'Live';
            const isActive = feedTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setFeedTab(tab)}
                className={`relative min-h-[40px] px-1 text-sm font-semibold whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                  isActive ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab === 'live' && (
                  <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                )}
                <span>{label}</span>
                {isActive && (
                  <span className="absolute bottom-1 left-0 right-0 h-0.5 rounded-full bg-[#7C3AED]" />
                )}
              </button>
            );
          })}
        </div>

        {/* Right Top Controls: HD Mode + Notification Bell */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setHdMode((prev) => {
                const next = !prev;
                setShareToast(next ? 'HD+ High-Clarity Playback Enabled' : 'Standard Playback Enabled');
                setTimeout(() => setShareToast(null), 1800);
                return next;
              });
            }}
            aria-label="Toggle HD playback quality"
            className={`min-h-[38px] px-2.5 rounded-lg border text-[11px] font-extrabold tracking-wide transition-colors ${
              hdMode
                ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                : 'bg-black/55 border-white/15 text-zinc-300 hover:text-white'
            }`}
          >
            {hdMode ? 'HD+' : 'SD'}
          </button>

          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="Notifications"
            className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-white hover:border-[#7C3AED] transition-colors"
          >
            <Bell className="h-5 w-5" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute top-1.5 right-1.5 h-4 min-w-[16px] px-1 rounded-full bg-[#7C3AED] text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotificationsCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Active 24-Hour SPARK Stories Bar */}
      {feedTab !== 'live' && visibleStories.length > 0 && (
        <div className="absolute top-14 left-0 right-0 z-30 flex items-center gap-3 px-4 py-1.5 overflow-x-auto no-scrollbar pointer-events-auto">
          {onOpenCamera && (
            <button
              type="button"
              onClick={onOpenCamera}
              className="shrink-0 flex flex-col items-center gap-1"
            >
              <div className="h-12 w-12 rounded-full bg-black/75 border-2 border-dashed border-[#A78BFA] flex items-center justify-center text-white">
                <Plus className="h-5 w-5 text-[#A78BFA]" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">Add Story</span>
            </button>
          )}
          {visibleStories.map((story, idx) => {
            const creator = getUserById(story.creatorId);
            if (!creator) return null;
            return (
              <button
                key={story.id}
                type="button"
                onClick={() => setActiveStoryIndex(idx)}
                className="shrink-0 flex flex-col items-center gap-1"
              >
                <div className="p-0.5 rounded-full bg-gradient-to-tr from-[#7C3AED] via-[#A78BFA] to-pink-500">
                  <img
                    src={creator.avatar}
                    alt={creator.name}
                    className="h-11 w-11 rounded-full object-cover border-2 border-black"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <span className="text-[10px] font-semibold text-white drop-shadow max-w-[54px] truncate">
                  {creator.id === currentUser.id ? 'Your Story' : creator.name}
                </span>
              </button>
            );
          })}
        </div>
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
        <div className="h-full w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar flex flex-col items-center">
          {activeLiveStreams.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center px-6 text-center">
              <Radio className="h-10 w-10 text-[#A78BFA] mb-3" />
              <p className="text-base font-semibold text-white">No creators are live right now</p>
              <p className="text-xs text-zinc-400 mt-1">Tap + Create in the bottom bar to start your own live stream.</p>
            </div>
          ) : (
            activeLiveStreams.map((stream) => {
              const creator = getUserById(stream.creatorId);
              if (!creator) return null;
              return (
                <div
                  key={stream.id}
                  className="snap-start shrink-0 relative w-full lg:max-w-[430px] h-full flex items-center justify-center bg-black"
                >
                  <div className="relative h-full w-full lg:h-[calc(100%-24px)] lg:rounded-3xl overflow-hidden bg-zinc-950 border-0 lg:border lg:border-zinc-800">
                    <img
                      src={stream.coverImage}
                      alt={stream.title}
                      className="h-full w-full object-cover brightness-[1.15] contrast-[1.03] saturate-[1.06] animate-video-motion"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />

                    <div className="absolute top-16 left-4 flex items-center gap-2">
                      <span className="px-2.5 py-1 rounded-md bg-red-600 text-white text-xs font-bold flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                        LIVE
                      </span>
                      <span className="px-2.5 py-1 rounded-md bg-black/60 backdrop-blur-sm text-xs font-medium text-white tabular-nums">
                        {stream.viewersCount.toLocaleString()} watching
                      </span>
                    </div>

                    <div className="absolute bottom-6 left-4 right-4 space-y-4">
                      <div className="flex items-center gap-3">
                        <img
                          src={creator.avatar}
                          alt={creator.name}
                          className="h-12 w-12 rounded-full object-cover border-2 border-[#7C3AED]"
                          referrerPolicy="no-referrer"
                        />
                        <div>
                          <div className="flex items-center gap-1.5">
                            <p className="font-display font-bold text-base text-white">{creator.name}</p>
                            <VerifiedBadge followersCount={creator.followersCount} size="sm" />
                          </div>
                          <p className="text-xs text-zinc-300">{stream.title}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onJoinLive(stream.id)}
                        className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                      >
                        <Radio className="h-4 w-4" />
                        Tap to Watch Live &amp; Send Gifts
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div
          ref={feedContainerRef}
          className="h-full w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
        >
          {visibleVideos.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center px-6 text-center">
              <p className="text-base font-semibold text-white">You are not following anyone yet</p>
              <p className="text-xs text-zinc-400 mt-1.5 mb-4">
                Switch to For You or follow creators to see their latest videos here.
              </p>
              <button
                type="button"
                onClick={() => setFeedTab('for-you')}
                className="min-h-[44px] px-5 rounded-xl bg-[#7C3AED] text-white text-sm font-semibold"
              >
                Explore For You
              </button>
            </div>
          ) : (
            visibleVideos.map((video) => {
              const creator = getUserById(video.creatorId);
              if (!creator) return null;
              const isPaused = !!pausedIds[video.id];
              const isFollowing = currentUser.followingIds.includes(creator.id);
              const isSaved = currentUser.savedVideoIds.includes(video.id);
              const isOwnVideo = creator.id === currentUser.id;
              const bursts = burstHearts[video.id] || [];
              const creatorIsLive = activeLiveStreams.some((l) => l.creatorId === creator.id);
              const filterClass = getFilterClassName(video.filterId);

              return (
                <div
                  key={video.id}
                  ref={(el) => {
                    cardRefs.current[video.id] = el;
                  }}
                  data-video-id={video.id}
                  className="snap-start shrink-0 relative w-full h-full flex items-center justify-center bg-black"
                >
                  <div className="relative w-full h-full lg:max-w-[430px] lg:h-[calc(100%-24px)] lg:rounded-3xl overflow-hidden bg-zinc-950 border-0 lg:border lg:border-zinc-800">
                    {notInterestedVideoId === video.id && (
                      <div className="absolute top-20 left-4 right-20 z-50 rounded-2xl border border-white/15 bg-zinc-950/95 p-3 shadow-2xl">
                        <p className="text-sm font-semibold text-white">Not interested in this video?</p>
                        <p className="mt-1 text-xs text-zinc-400">SPARK will show you fewer videos like this.</p>
                        <div className="mt-3 flex gap-2">
                          <button type="button" onClick={() => {
                            recordVideoAction(currentUser.id, video, 'notInterested');
                            setNotInterestedVideoId(null);
                            const currentIndex = visibleVideos.findIndex((item) => item.id === video.id);
                            setActiveVideoId(
                              visibleVideos[currentIndex + 1]?.id ||
                              visibleVideos[currentIndex - 1]?.id ||
                              null
                            );
                            setRecommendationRevision((value) => value + 1);
                            setShareToast('We will show you fewer videos like this.');
                            setTimeout(() => setShareToast(null), 2200);
                          }} className="rounded-lg bg-[#7C3AED] px-3 py-2 text-xs font-bold text-white">Not interested</button>
                          <button type="button" onClick={() => setNotInterestedVideoId(null)} className="rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-white">Cancel</button>
                        </div>
                      </div>
                    )}
                    {/* Media Surface (Video or Motion Reel) */}
                    <div
                      onClick={(e) => handleVideoStageTap(video.id, e)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        setNotInterestedVideoId(video.id);
                      }}
                      className="relative h-full w-full cursor-pointer select-none overflow-hidden bg-black flex items-center justify-center"
                    >
                      <div className={`${getCropFrameClass(video.cropAspect)} relative overflow-hidden flex items-center justify-center`}>
                        {video.isVideoFile ? (
                          <video
                            ref={(el) => {
                              videoRefs.current[video.id] = el;
                            }}
                            src={video.mediaUrl}
                            loop
                            playsInline
                            preload="auto"
                            onTimeUpdate={(event) => {
                              const media = event.currentTarget;
                              if (Number.isFinite(media.duration) && media.duration > 0) {
                                const percentage = (media.currentTime / media.duration) * 100;
                                recordWatchProgress(currentUser.id, video, percentage);
                                if (percentage >= 95 && !completedVideosRef.current[video.id]) {
                                  completedVideosRef.current[video.id] = true;
                                  recordVideoCompletion(currentUser.id, video);
                                  setRecommendationRevision((value) => value + 1);
                                }
                              }
                            }}
                            className={`h-full w-full object-cover transform-gpu ${
                              filterClass || (hdMode ? 'contrast-[1.04] saturate-[1.06]' : '')
                            }`}
                          />
                        ) : (
                          <img
                            src={video.mediaUrl}
                            alt={video.title}
                            className={`h-full w-full object-cover transform-gpu ${
                              filterClass || (hdMode ? 'contrast-[1.04] saturate-[1.06]' : '')
                            } ${isPaused ? '' : 'animate-video-motion'}`}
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
                      </div>

                      {/* Contrast Scrim (minimal bottom edge only so videos stay bright and natural) */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent pointer-events-none" />

                      {/* Tap for Sound hint if browser blocked initial unmuted autoplay */}
                      {video.isVideoFile && needsSoundTap && !isPaused && (
                        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full bg-black/75 border border-white/20 text-xs font-semibold text-white pointer-events-none">
                          Tap video for sound
                        </div>
                      )}

                      {/* Pause Indicator */}
                      {isPaused && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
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
                          <Heart className="h-20 w-20 text-[#7C3AED] fill-[#7C3AED] drop-shadow-2xl" />
                        </div>
                      ))}
                    </div>

                    {/* Right Side Action Rail */}
                    <div className="absolute right-3 bottom-24 z-20 flex flex-col items-center gap-3.5">
                      {/* Like Button */}
                      <button
                        type="button"
                        onClick={() => {
                          onToggleLike(video.id);
                          recordVideoAction(currentUser.id, video, 'liked', !video.likedByMe);
                        }}
                        className="min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-1 group"
                      >
                        <div className="h-11 w-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center group-active:scale-125 transition-transform">
                          <Heart
                            className={`h-6 w-6 transition-colors ${
                              video.likedByMe
                                ? 'text-rose-500 fill-rose-500'
                                : 'text-white'
                            }`}
                          />
                        </div>
                        <span className="text-xs font-semibold text-white tabular-nums drop-shadow">
                          {video.likesCount.toLocaleString()}
                        </span>
                      </button>

                      {/* Comment Button */}
                      <button
                        type="button"
                        onClick={() => setCommentVideoId(video.id)}
                        className="min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-1"
                      >
                        <div className="h-11 w-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
                          <MessageCircle className="h-6 w-6 text-white" />
                        </div>
                        <span className="text-xs font-semibold text-white tabular-nums drop-shadow">
                          {video.comments.length}
                        </span>
                      </button>

                      {/* Share Button */}
                      <button
                        type="button"
                        onClick={() => handleShare(video.id)}
                        className="min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-1"
                      >
                        <div className="h-11 w-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center">
                          <Share2 className="h-6 w-6 text-white" />
                        </div>
                        <span className="text-xs font-semibold text-white tabular-nums drop-shadow">
                          {video.sharesCount}
                        </span>
                      </button>

                      {/* Bookmark / Save Button */}
                      <button
                        type="button"
                        onClick={() => {
                          onToggleSave(video.id);
                          recordVideoAction(currentUser.id, video, 'saved', !isSaved);
                          setRecommendationRevision((value) => value + 1);
                          setShareToast(
                            isSaved ? 'Removed from Saved Videos' : 'Saved to your Profile!'
                          );
                          setTimeout(() => setShareToast(null), 1800);
                        }}
                        aria-label={isSaved ? 'Remove bookmark' : 'Save video'}
                        className="min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-1"
                      >
                        <div className="h-11 w-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center hover:bg-black/65 transition-colors">
                          <Bookmark
                            className={`h-5 w-5 transition-colors ${
                              isSaved
                                ? 'text-amber-400 fill-amber-400'
                                : 'text-white'
                            }`}
                          />
                        </div>
                        <span className="text-xs font-semibold text-white drop-shadow">
                          {isSaved ? 'Saved' : 'Save'}
                        </span>
                      </button>

                      {/* Download Button */}
                      <button
                        type="button"
                        onClick={() => handleDownload(video)}
                        aria-label="Download video"
                        className="min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-1"
                      >
                        <div className="h-11 w-11 rounded-full bg-black/45 backdrop-blur-sm flex items-center justify-center hover:bg-black/65 transition-colors">
                          <Download className="h-5 w-5 text-white" />
                        </div>
                        <span className="text-xs font-semibold text-white drop-shadow">Download</span>
                      </button>

                      {/* Boost Button (replaces Gift on Home Feed) */}
                      <button
                        type="button"
                        onClick={() => {
                          if (isOwnVideo) {
                            onOpenBoost(video.id);
                          } else {
                            setShareToast('Boost is for your own videos. Post via + Create to boost!');
                            setTimeout(() => setShareToast(null), 2400);
                          }
                        }}
                        aria-label="Boost video"
                        className="min-h-[44px] min-w-[44px] flex flex-col items-center justify-center gap-1"
                      >
                        <div className="h-11 w-11 rounded-full bg-[#7C3AED]/90 backdrop-blur-sm flex items-center justify-center border border-white/25 hover:bg-[#6D28D9] transition-colors">
                          <Rocket className="h-5 w-5 text-white" />
                        </div>
                        <span className="text-xs font-semibold text-white drop-shadow">Boost</span>
                      </button>
                    </div>

                    {/* Boosted Label on Video */}
                    {video.isBoosted && (
                      <div className="absolute top-16 left-4 z-20 px-2.5 py-1 rounded-md bg-[#7C3AED] text-white text-[11px] font-bold flex items-center gap-1 shadow-lg">
                        <Rocket className="h-3 w-3" />
                        Boosted
                      </div>
                    )}

                    {/* Bottom Info Overlay — Clean Non-Overlapping Lines */}
                    <div className="absolute bottom-4 left-4 right-20 z-20 flex flex-col gap-1.5">
                      {video.remixType && (
                        <span className="w-fit rounded-md border border-[#A78BFA]/40 bg-[#7C3AED]/80 px-2 py-1 text-[10px] font-bold uppercase text-white">
                          {video.remixType === 'duet' ? 'Duet response' : 'Stitch response'}
                        </span>
                      )}
                      {video.remixSourceId && videos.find((source) => source.id === video.remixSourceId) && (
                        <span className="text-[10px] font-medium text-[#DDD6FE] drop-shadow">
                          Inspired by {getUserById(videos.find((source) => source.id === video.remixSourceId)!.creatorId)?.handle || 'a SPARK creator'}
                        </span>
                      )}
                      {/* Line 1: Creator Name + Verified Tick, bold white */}
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenProfile(creator.id)}
                          className="font-display font-bold text-base text-white hover:underline text-left truncate leading-tight"
                        >
                          {creator.name}
                        </button>
                        <VerifiedBadge followersCount={creator.followersCount} size="sm" />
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
                      </div>

                      {/* Line 2: @username + Resolution label */}
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-medium text-zinc-300 truncate leading-tight">
                          {creator.handle}
                        </p>
                        {(video.qualityLabel || hdMode) && (
                          <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-bold text-white shrink-0">
                            {video.qualityLabel || '1080p HD'}
                          </span>
                        )}
                      </div>

                      {/* Line 3: Caption only */}
                      <p className="text-sm text-zinc-100 leading-snug line-clamp-2">
                        {video.caption}
                      </p>

                      {/* Line 4: Hashtags only */}
                      <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                        {video.hashtags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => onHashtagClick(tag)}
                            className="text-xs font-semibold text-[#C4B5FD] hover:text-white leading-snug"
                          >
                            {tag}
                          </button>
                        ))}
                      </div>

                      {/* Bottom CTA Row with clear space */}
                      <div className="flex items-center gap-2.5 pt-2">
                        <button
                          type="button"
                          onClick={() => onHireCreator(creator.id)}
                          className="min-h-[42px] px-4 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center gap-2 shadow-lg shadow-[#7C3AED]/30 transition-colors shrink-0"
                        >
                          <Briefcase className="h-4 w-4" />
                          BUSINESS
                        </button>
                        {!isOwnVideo && (
                          <button
                            type="button"
                            onClick={() => {
                              onToggleFollow(creator.id);
                              recordVideoAction(currentUser.id, video, 'followedCreator', !isFollowing);
                            }}
                            className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                              isFollowing
                                ? 'border-white/30 bg-white/15 text-zinc-200 hover:bg-white/25'
                                : 'border-white/80 bg-black/40 text-white hover:bg-white/15'
                            }`}
                          >
                            {isFollowing ? 'Following' : 'Follow'}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Subtle Progress Line */}
                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-white/15">
                      <div
                        className={`h-full bg-[#7C3AED] ${
                          isPaused ? 'w-1/2' : 'w-full transition-all duration-[8000ms]'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Comments Bottom Sheet */}
      {commentVideo && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end lg:items-center justify-center">
          <div className="w-full max-w-md bg-zinc-950 border-t lg:border border-zinc-800 rounded-t-3xl lg:rounded-3xl p-5 max-h-[75dvh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <h3 className="font-display text-sm font-bold text-white tabular-nums">
                {commentVideo.comments.length} Comments
              </h3>
              <button
                type="button"
                onClick={() => setCommentVideoId(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-4">
              {commentVideo.comments.length === 0 ? (
                <p className="text-center text-xs text-zinc-500 py-8">
                  Be the first to comment on this video.
                </p>
              ) : (
                commentVideo.comments.map((c) => {
                  const commentUser = users.find((u) => u.id === c.userId);
                  return (
                    <div key={c.id} className="flex items-start gap-3">
                      <img
                        src={c.userAvatar}
                        alt={c.userName}
                        className="h-8 w-8 rounded-full object-cover shrink-0"
                        referrerPolicy="no-referrer"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="font-semibold text-white">{c.userName}</span>
                          <VerifiedBadge followersCount={commentUser?.followersCount ?? 0} size="sm" />
                          <span className="text-zinc-500">{c.createdAt}</span>
                        </div>
                        <p className="text-sm text-zinc-200 mt-0.5">{c.text}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!commentDraft.trim()) return;
                onAddComment(commentVideo.id, commentDraft.trim());
                recordVideoAction(currentUser.id, commentVideo, 'commented');
                setCommentDraft('');
              }}
              className="pt-3 border-t border-zinc-800 flex items-center gap-2"
            >
              <input
                type="text"
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Add a comment..."
                className="flex-1 min-h-[44px] bg-zinc-900 border border-zinc-800 rounded-xl px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
              <button
                type="submit"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white flex items-center justify-center"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      )}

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
                      loop
                      playsInline
                      className={`h-full w-full object-cover ${storyFilterClass}`}
                    />
                  ) : (
                    <img
                      src={story.mediaUrl}
                      alt="SPARK Story"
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
                <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/50 pointer-events-none" />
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
                      <img
                        src={creator.avatar}
                        alt={creator.name}
                        className="h-9 w-9 rounded-full object-cover border border-white/40"
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-white truncate">
                          {creator?.name || 'SPARK Creator'}
                        </p>
                        {creator && <VerifiedBadge followersCount={creator.followersCount} size="sm" />}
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
    </div>
  );
};
