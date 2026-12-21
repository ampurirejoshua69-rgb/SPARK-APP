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
import { SPARK_LOGO } from '../data/seedData';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  buildVideoShareData,
  copyTextToClipboard,
  triggerNativeShare,
} from '../lib/shareUtils';
import { getFilterClassName, playSparkEndingSound } from '../lib/soundPlayer';
import { fetchVideosFromSupabase } from '../lib/supabase';
import { User, VideoPost } from '../types';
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
  const [loading, setLoading] = useState(!localMatch);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(true);
  const [copied, setCopied] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();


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

  const handleTogglePlay = () => {
    const el = videoRef.current;
    if (!el) {
      setPaused((p) => !p);
      return;
    }
    if (el.paused) {
      el.muted = false;
      setMuted(false);
      el.play().catch(() => {});
      setPaused(false);
    } else {
      el.pause();
      setPaused(true);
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

  const creatorName = creator?.name || 'SPARK Creator';
  const creatorHandle = creator?.handle || '@spark';
  const creatorAvatar = creator?.avatar || SPARK_LOGO;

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
                  src={video.mediaUrl}
                  poster={video.coverUrl}
                  autoPlay
                  playsInline
                  muted={muted}
                  onEnded={() => {}}
                  onTimeUpdate={(e) => {
                    const el = e.currentTarget;
                    if (
                      typeof video.trimStartSec === 'number' &&
                      video.trimStartSec > 0 &&
                      el.currentTime < video.trimStartSec
                    ) {
                      el.currentTime = video.trimStartSec;
                    }
                    const effectiveEnd =
                      typeof video.trimEndSec === 'number' && video.trimEndSec > 0
                        ? Math.min(video.trimEndSec, el.duration || video.trimEndSec)
                        : el.duration;
                    if (
                      typeof video.trimEndSec === 'number' &&
                      video.trimEndSec > 0 &&
                      effectiveEnd > 0 &&
                      el.currentTime >= effectiveEnd - 0.08
                    ) {
                      // no-op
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
            {video.isVideoFile && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const el = videoRef.current;
                  const next = !muted;
                  setMuted(next);
                  if (el) {
                    el.muted = next;
                    if (!next) el.play().catch(() => {});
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
                  {video.likesCount.toLocaleString()}
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenAppAuth}
                className="flex flex-col items-center gap-0.5 text-white"
              >
                <MessageCircle className="h-7 w-7 drop-shadow" />
                <span className="text-xs font-bold tabular-nums">{video.comments.length}</span>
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
                    <VerifiedBadge followersCount={creator?.followersCount || 0} size="sm" />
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
