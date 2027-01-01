import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  Heart,
  Link2,
  Loader2,
  MessageCircle,
  Music2,
  Play,
  Share2,
  Smartphone,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SPARK_LOGO, TRENDING_SOUNDS } from '../data/seedData';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { ensureHttpsMediaUrl } from '../lib/cloudinary';
import {
  getCloudinaryH264FallbackUrl,
  getCloudinaryQualityVideoUrl,
  getNetworkConnectionInfo,
  getPreferredVideoQuality,
  getVideoSourceForQuality,
} from '../lib/liteMode';
import {
  buildVideoShareData,
  copyTextToClipboard,
  triggerNativeShare,
} from '../lib/shareUtils';
import { getFilterClassName, soundEngine } from '../lib/soundPlayer';
import { fetchSoundsFromSupabase, fetchVideosFromSupabase } from '../lib/supabase';
import { SoundTrack, User, VideoPost } from '../types';
import { OverlayStaticRenderer } from './OverlayStudioLayer';
import { getCropFrameClass } from './PostEditScreen';
import { VerifiedBadge } from './VerifiedBadge';

interface SharedVideoLandingProps {
  videoId: string;
  initialVideos: VideoPost[];
  initialUsers: User[];
  onOpenAppAuth: () => void;
}

export const SharedVideoLanding: React.FC<SharedVideoLandingProps> = ({
  videoId,
  initialVideos,
  initialUsers,
  onOpenAppAuth,
}) => {
  const localMatch = initialVideos.find((v) => v.id === videoId) || null;
  const [video, setVideo] = useState<VideoPost | null>(localMatch);
  const [creator, setCreator] = useState<User | null>(() =>
    localMatch ? initialUsers.find((u) => u.id === localMatch.creatorId) || null : null
  );
  const [uploadedSounds, setUploadedSounds] = useState<SoundTrack[]>([]);
  const [loading, setLoading] = useState(!localMatch);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [fallbackSrc, setFallbackSrc] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const userExplicitMuteRef = useRef(false);
  const manualPauseRef = useRef(false);
  const retryCountRef = useRef(0);
  const resumeSeekRef = useRef<number>(0);
  const mutedRef = useRef(false);
  mutedRef.current = muted;
  const { isInstalled, isIOS, install, isInstallable } = usePWAInstall();

  const resolveLandingTrack = (vid?: VideoPost | null): SoundTrack | null => {
    if (!vid) return null;
    const cleanName = vid.soundName?.trim();
    const matchedById: SoundTrack | undefined = vid.soundId
      ? uploadedSounds.find((s) => s.id === vid.soundId) ||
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
      return (
        uploadedSounds.find((s) => s.title.toLowerCase() === lower) ||
        TRENDING_SOUNDS.find(
          (s) =>
            s.title.toLowerCase() === lower ||
            `${s.title} - ${s.artist}`.toLowerCase() === lower
        ) ||
        null
      );
    }
    return null;
  };

  const syncLandingMusic = (vid: VideoPost, el?: HTMLVideoElement | null, isMutedOverride?: boolean) => {
    const track = resolveLandingTrack(vid);
    if (!track) {
      soundEngine.stop();
      return;
    }
    const trimSpan =
      typeof vid.trimEndSec === 'number' && vid.trimEndSec > 0
        ? Math.min(360, Math.max(1, vid.trimEndSec - (vid.trimStartSec || 0)))
        : undefined;
    soundEngine.playLoop(track, {
      volume: (vid.soundVolume ?? 85) / 100,
      muted: isMutedOverride ?? mutedRef.current,
      startSec: vid.soundStartSec || 0,
      maxSegmentSec: trimSpan,
      loop: true,
      preserveIfSame: true,
    });
    if (el) {
      const offsetSec = Math.max(0, el.currentTime - (vid.trimStartSec || 0));
      soundEngine.syncToVideoTime(offsetSec, vid.soundStartSec || 0, el.paused);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/sounds').then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fetchSoundsFromSupabase(50).catch(() => []),
    ]).then(([apiList, supaList]) => {
      if (!active) return;
      const merged: SoundTrack[] = [];
      const seen = new Set<string>();
      for (const s of [...(Array.isArray(supaList) ? supaList : []), ...(Array.isArray(apiList) ? apiList : [])]) {
        if (s && s.id && !seen.has(s.id)) {
          seen.add(s.id);
          merged.push(s);
        }
      }
      setUploadedSounds(merged);
    });
    return () => {
      active = false;
      soundEngine.stop();
    };
  }, []);

  useEffect(() => {
    const match = initialVideos.find((v) => v.id === videoId);
    if (match) {
      setVideo(match);
      setCreator(initialUsers.find((u) => u.id === match.creatorId) || null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    fetch(`/api/public/videos/${encodeURIComponent(videoId)}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { video?: VideoPost; creator?: User | null };
      })
      .then(async (data) => {
        if (cancelled) return;
        if (data?.video) {
          setVideo(data.video);
          setCreator(data.creator || null);
          setLoading(false);
          return;
        }
        // Check Supabase public videos fallback
        const remote = await fetchVideosFromSupabase(50);
        if (cancelled) return;
        const supaMatch = remote.find((v) => v.id === videoId) || null;
        setVideo(supaMatch);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [videoId, initialVideos, initialUsers]);

  // Sync mute state cleanly to <video> and soundEngine
  useEffect(() => {
    soundEngine.setMuted(muted);
    if (videoRef.current) {
      videoRef.current.muted = muted;
    }
  }, [muted]);

  // Start music for active video or photo post
  useEffect(() => {
    if (!video) {
      soundEngine.stop();
      return;
    }
    if (paused) {
      soundEngine.pause();
      return;
    }
    if (video.isVideoFile) {
      const el = videoRef.current;
      if (el) {
        el.playbackRate = video.playbackRate || 1;
        el.volume = Math.max(0, Math.min(1, (video.originalVolume ?? 100) / 100));
        el.muted = mutedRef.current;
        if (el.paused) {
          el.play()
            .then(() => {
              syncLandingMusic(video, el, el.muted);
            })
            .catch(() => {
              el.muted = true;
              setMuted(true);
              soundEngine.setMuted(true);
              el.play().catch(() => {});
            });
        } else {
          syncLandingMusic(video, el, el.muted);
        }
      }
    } else {
      syncLandingMusic(video, null, mutedRef.current);
    }
  }, [video, paused, uploadedSounds]);

  const handleTogglePlay = () => {
    if (!video) return;
    const el = videoRef.current;
    if (!el) {
      setPaused((p) => !p);
      return;
    }
    if (el.muted && !userExplicitMuteRef.current && !el.paused) {
      el.muted = false;
      setMuted(false);
      soundEngine.setMuted(false);
      syncLandingMusic(video, el, false);
      return;
    }
    if (el.paused || el.ended) {
      manualPauseRef.current = false;
      if (el.ended) {
        el.currentTime = typeof video.trimStartSec === 'number' && video.trimStartSec > 0 ? video.trimStartSec : 0;
      }
      if (!userExplicitMuteRef.current) {
        el.muted = false;
        setMuted(false);
        soundEngine.setMuted(false);
      }
      el.play().catch(() => {
        el.muted = true;
        setMuted(true);
        soundEngine.setMuted(true);
        el.play().catch(() => {});
      });
      setPaused(false);
      syncLandingMusic(video, el, userExplicitMuteRef.current);
    } else {
      manualPauseRef.current = true;
      el.pause();
      soundEngine.pause();
      setPaused(true);
    }
  };

  const recoverLandingVideo = () => {
    if (!video) return;
    const el = videoRef.current;
    if (el && el.currentTime > 0.25) {
      resumeSeekRef.current = el.currentTime;
    }
    const candidates = [
      getCloudinaryQualityVideoUrl(video.mediaUrl, '360p'),
      getCloudinaryH264FallbackUrl(video.mediaUrl),
      video.fallbackMediaUrl ? ensureHttpsMediaUrl(video.fallbackMediaUrl) : null,
      video.mediaUrl ? ensureHttpsMediaUrl(video.mediaUrl) : null,
    ].filter((u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx);
    const nextCandidate = candidates[retryCountRef.current];
    if (nextCandidate) {
      retryCountRef.current += 1;
      setFallbackSrc(nextCandidate);
      return;
    }
    if (el && retryCountRef.current <= candidates.length) {
      retryCountRef.current += 1;
      try {
        el.load();
        el.play().catch(() => {});
      } catch {
        // Ignore
      }
    }
  };

  const handleDownloadSpark = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) return;
    }
    setShowInstallGuide(true);
  };

  const handleShareCurrent = async () => {
    if (!video) return;
    const outcome = await triggerNativeShare(video, creator);
    if (outcome === 'unsupported') {
      const shareData = buildVideoShareData(video, creator);
      await copyTextToClipboard(shareData.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleCopyUrl = async () => {
    if (!video) return;
    const shareData = buildVideoShareData(video, creator);
    await copyTextToClipboard(shareData.url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const creatorName = creator?.name || 'Creator';
  const creatorHandle = creator?.handle || '@spark';
  const creatorAvatar = creator?.avatar || SPARK_LOGO;
  const hasAttachedMusic = Boolean(resolveLandingTrack(video));

  return (
    <div className="min-h-dvh w-full bg-black text-white flex flex-col items-center justify-between overflow-hidden">
      {/* Top Download SPARK App Banner */}
      <header className="w-full max-w-lg px-3.5 py-2.5 bg-zinc-950/95 border-b border-zinc-900 flex items-center justify-between gap-2 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={SPARK_LOGO}
            alt="SPARK"
            className="h-9 w-9 rounded-xl object-cover shrink-0"
          />
          <div className="min-w-0">
            <p className="font-display text-sm font-extrabold text-white leading-tight">
              SPARK
            </p>
            <p className="text-[11px] text-zinc-400 truncate">Watch on SPARK</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAppAuth}
            className="min-h-[36px] px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-white flex items-center gap-1.5"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[#A78BFA]" />
            <span>Open App</span>
          </button>

          {!isInstalled && (
            <button
              type="button"
              onClick={handleDownloadSpark}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg shadow-[#7C3AED]/30"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download SPARK</span>
            </button>
          )}
        </div>
      </header>

      {/* Center Shared Video Player */}
      <main className="relative flex-1 w-full max-w-lg bg-zinc-950 flex items-center justify-center overflow-hidden">
        {loading ? (
          <div className="flex flex-col items-center gap-3 text-zinc-400">
            <Loader2 className="h-8 w-8 animate-spin text-[#A78BFA]" />
            <p className="text-xs font-semibold">Loading shared video...</p>
          </div>
        ) : !video ? (
          <div className="px-6 text-center space-y-4">
            <img
              src={SPARK_LOGO}
              alt="SPARK"
              className="h-16 w-16 rounded-2xl mx-auto object-cover"
            />
            <div className="space-y-1">
              <h2 className="font-display text-lg font-extrabold text-white">
                Video Unavailable
              </h2>
              <p className="text-xs text-zinc-400">
                This video link may have expired or been removed by the creator.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleDownloadSpark}
                className="min-h-[44px] px-5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-xs font-extrabold text-white flex items-center gap-2"
              >
                <Download className="h-4 w-4" />
                Download SPARK
              </button>
              <button
                type="button"
                onClick={onOpenAppAuth}
                className="min-h-[44px] px-5 rounded-xl bg-zinc-900 border border-zinc-800 text-xs font-bold text-white"
              >
                Open SPARK Feed
              </button>
            </div>
          </div>
        ) : (
          <div
            onClick={handleTogglePlay}
            className="relative h-full w-full flex items-center justify-center bg-black cursor-pointer select-none"
          >
            <div className={`${getCropFrameClass(video.cropAspect)} relative overflow-hidden flex items-center justify-center`}>
              {video.isVideoFile ? (
                <video
                  ref={videoRef}
                  src={
                    fallbackSrc ||
                    getVideoSourceForQuality(
                      video,
                      getPreferredVideoQuality(false, getNetworkConnectionInfo())
                    )
                  }
                  poster={video.coverUrl}
                  autoPlay
                  playsInline
                  preload="auto"
                  muted={muted}
                  onLoadedMetadata={(e) => {
                    e.currentTarget.playbackRate = video.playbackRate || 1;
                    e.currentTarget.volume = Math.max(0, Math.min(1, (video.originalVolume ?? 100) / 100));
                    if (resumeSeekRef.current > 0) {
                      const seekTo = resumeSeekRef.current;
                      resumeSeekRef.current = 0;
                      try {
                        e.currentTarget.currentTime = seekTo;
                      } catch {
                        // Ignore seek restore error
                      }
                    }
                  }}
                  onPlay={(e) => {
                    if (!paused) {
                      syncLandingMusic(video, e.currentTarget, e.currentTarget.muted || mutedRef.current);
                    }
                  }}
                  onPause={(e) => {
                    soundEngine.pause();
                    if (!manualPauseRef.current && !paused && !e.currentTarget.ended) {
                      const el = e.currentTarget;
                      window.setTimeout(() => {
                        if (!manualPauseRef.current && el.paused && !el.ended) {
                          el.muted = true;
                          setMuted(true);
                          soundEngine.setMuted(true);
                          el.play().catch(() => {});
                        }
                      }, 80);
                    }
                  }}
                  onError={() => {
                    recoverLandingVideo();
                  }}
                  onSeeked={(e) => {
                    const trimStart = typeof video.trimStartSec === 'number' && video.trimStartSec > 0 ? video.trimStartSec : 0;
                    const offsetSec = Math.max(0, e.currentTarget.currentTime - trimStart);
                    soundEngine.syncToVideoTime(offsetSec, video.soundStartSec || 0, e.currentTarget.paused);
                  }}
                  onEnded={() => {
                    if (progressBarRef.current) progressBarRef.current.style.width = '100%';
                    manualPauseRef.current = true;
                    setPaused(true);
                    soundEngine.stop();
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
                      typeof video.trimEndSec === 'number' && video.trimEndSec > trimStart
                        ? Math.min(video.trimEndSec, el.duration || video.trimEndSec)
                        : el.duration;
                    const span = Math.max(0, (effectiveEnd || 0) - trimStart);
                    if (progressBarRef.current && span > 0) {
                      const pct = Math.max(0, Math.min(100, ((el.currentTime - trimStart) / span) * 100));
                      progressBarRef.current.style.width = `${pct.toFixed(2)}%`;
                    }
                    if (
                      typeof video.trimEndSec === 'number' &&
                      video.trimEndSec > 0 &&
                      effectiveEnd > trimStart &&
                      el.currentTime >= effectiveEnd - 0.08
                    ) {
                      el.pause();
                      soundEngine.stop();
                      setPaused(true);
                    }
                  }}
                  className={`h-full w-full object-cover ${getFilterClassName(video.filterId)}`}
                />
              ) : (
                <img
                  src={video.mediaUrl}
                  alt={video.title}
                  className={`h-full w-full object-cover ${getFilterClassName(video.filterId)}`}
                  referrerPolicy="no-referrer"
                />
              )}

              {video.textOverlays?.map((item) => (
                <div
                  key={item.id}
                  style={{ left: `${item.x}%`, top: `${item.y}%`, color: item.color }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none px-3 py-1 rounded-xl bg-black/55 backdrop-blur-sm text-base font-extrabold drop-shadow-lg whitespace-nowrap"
                >
                  {item.text}
                </div>
              ))}

              {video.stickers?.map((stk) => (
                <div
                  key={stk.id}
                  style={{ left: `${stk.x}%`, top: `${stk.y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-10 pointer-events-none text-5xl drop-shadow-xl"
                >
                  {stk.emoji}
                </div>
              ))}

              <OverlayStaticRenderer overlays={video.overlays} />
            </div>

            {paused && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="h-16 w-16 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center text-white border border-white/20">
                  <Play className="h-7 w-7 fill-white ml-0.5" />
                </div>
              </div>
            )}

            {/* Sound Toggle */}
            {(video.isVideoFile || hasAttachedMusic) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const el = videoRef.current;
                  const next = !muted;
                  userExplicitMuteRef.current = next;
                  setMuted(next);
                  soundEngine.setMuted(next);
                  if (el) {
                    el.muted = next;
                    if (!next && el.paused && !paused) el.play().catch(() => {});
                  }
                  if (!next && !paused) {
                    syncLandingMusic(video, el, false);
                  }
                }}
                aria-label={muted ? 'Unmute video' : 'Mute video'}
                className="absolute top-3.5 right-3.5 z-20 px-3 py-1.5 rounded-full bg-black/70 border border-white/20 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                <span>{muted ? 'Tap for sound' : 'Sound on'}</span>
              </button>
            )}

            <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none" />

            {/* Right Stats / Share Rail */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute right-3 bottom-4 z-20 flex flex-col items-center gap-3.5"
            >
              <button
                type="button"
                onClick={onOpenAppAuth}
                className="flex flex-col items-center gap-0.5 text-white"
              >
                <Heart className="h-7 w-7 drop-shadow" />
                <span className="text-xs font-bold tabular-nums">
                  {(video.likesCount ?? 0).toLocaleString()}
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenAppAuth}
                className="flex flex-col items-center gap-0.5 text-white"
              >
                <MessageCircle className="h-7 w-7 drop-shadow" />
                <span className="text-xs font-bold tabular-nums">
                  {Array.isArray(video.comments) ? video.comments.length : 0}
                </span>
              </button>
              <button
                type="button"
                onClick={handleShareCurrent}
                className="flex flex-col items-center gap-0.5 text-white"
              >
                <Share2 className="h-7 w-7 drop-shadow" />
                <span className="text-xs font-bold">Share</span>
              </button>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="flex flex-col items-center gap-0.5 text-white"
              >
                {copied ? (
                  <Check className="h-6 w-6 text-emerald-400" />
                ) : (
                  <Link2 className="h-6 w-6 drop-shadow" />
                )}
                <span className="text-[11px] font-semibold">
                  {copied ? 'Copied' : 'Copy'}
                </span>
              </button>
            </div>

            {/* Bottom Creator & Title Metadata */}
            <div className="absolute bottom-4 left-3.5 right-16 z-20 space-y-1.5 pointer-events-none">
              <div className="flex items-center gap-2">
                <img
                  src={creatorAvatar}
                  alt={creatorName}
                  className="h-9 w-9 rounded-full object-cover border border-white/80"
                  referrerPolicy="no-referrer"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="font-display font-bold text-sm text-white truncate">
                      {creatorName}
                    </span>
                    <VerifiedBadge
                      followersCount={creator?.followersCount || 0}
                      isVerified={creator?.isVerified}
                      badgeColor={creator?.verificationBadgeColor}
                      size="sm"
                    />
                  </div>
                  <p className="text-[11px] text-zinc-300 truncate">{creatorHandle}</p>
                </div>
              </div>
              <p className="text-sm font-bold text-white line-clamp-2 drop-shadow">
                {video.title || video.caption}
              </p>
              {video.caption && video.caption !== video.title && (
                <p className="text-xs text-zinc-200 line-clamp-2">{video.caption}</p>
              )}
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-200">
                <Music2 className="h-3.5 w-3.5 text-[#A78BFA]" />
                <span className="truncate">{video.soundName || 'Original Sound'}</span>
              </div>
            </div>

            {/* Interactive Seekable Progress Bar */}
            {video.isVideoFile && (
              <div
                role="slider"
                aria-label="Seek video progress"
                aria-valuemin={0}
                aria-valuemax={100}
                onClick={(e) => {
                  e.stopPropagation();
                  const el = videoRef.current;
                  if (!el) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  if (rect.width <= 0) return;
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  const trimStart = typeof video.trimStartSec === 'number' && video.trimStartSec > 0 ? video.trimStartSec : 0;
                  const trimEnd =
                    typeof video.trimEndSec === 'number' && video.trimEndSec > trimStart
                      ? Math.min(video.trimEndSec, el.duration || video.trimEndSec)
                      : el.duration;
                  const span = Math.max(0, (trimEnd || 0) - trimStart);
                  if (span <= 0) return;
                  const nextTime = trimStart + ratio * span;
                  el.currentTime = nextTime;
                  if (progressBarRef.current) {
                    progressBarRef.current.style.width = `${(ratio * 100).toFixed(2)}%`;
                  }
                  soundEngine.syncToVideoTime(
                    Math.max(0, nextTime - trimStart),
                    video.soundStartSec || 0,
                    el.paused
                  );
                }}
                className="group absolute bottom-0 left-0 right-0 z-30 h-5 flex items-end cursor-pointer"
              >
                <div className="w-full h-[3px] group-hover:h-[5px] transition-all bg-white/25 overflow-hidden">
                  <div
                    ref={progressBarRef}
                    className="h-full bg-white"
                    style={{ width: '0%' }}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Bottom Persistent CTA Bar */}
      <footer className="w-full max-w-lg px-4 py-3 bg-zinc-950 border-t border-zinc-900 flex items-center gap-2.5 z-30">
        <button
          type="button"
          onClick={handleDownloadSpark}
          className="flex-1 min-h-[46px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg shadow-[#7C3AED]/30"
        >
          <Download className="h-4 w-4" />
          <span>Download SPARK</span>
        </button>
        <button
          type="button"
          onClick={onOpenAppAuth}
          className="min-h-[46px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-bold text-white"
        >
          Sign In to Interact
        </button>
      </footer>

      {/* Install SPARK Guide Modal when browser does not trigger native PWA dialog */}
      {showInstallGuide && (
        <div
          onClick={() => setShowInstallGuide(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-zinc-950 border border-zinc-800 p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-xl bg-[#7C3AED]/20 border border-[#7C3AED]/40 flex items-center justify-center">
                  <Smartphone className="h-5 w-5 text-[#A78BFA]" />
                </div>
                <h3 className="font-display text-base font-bold text-white">
                  Download &amp; Install SPARK
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowInstallGuide(false)}
                aria-label="Close"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs text-zinc-300 space-y-2 list-decimal pl-4 leading-relaxed">
                <li>Tap the <strong>Share</strong> icon in your Safari toolbar.</li>
                <li>Select <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> to install SPARK on your phone.</li>
              </ol>
            ) : (
              <ol className="text-xs text-zinc-300 space-y-2 list-decimal pl-4 leading-relaxed">
                <li>Tap your browser menu (three dots at top-right).</li>
                <li>Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                <li>Open SPARK anytime directly from your home screen.</li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowInstallGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-bold"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
