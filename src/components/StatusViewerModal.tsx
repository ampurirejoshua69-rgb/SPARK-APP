import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Loader2,
  Pause,
  Play,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { StatusVideoItem, User } from '../types';
import { UserAvatar } from './UserAvatar';
import { VerifiedBadge } from './VerifiedBadge';

interface StatusViewerModalProps {
  user: User;
  statuses: StatusVideoItem[];
  currentUserId: string;
  initialIndex?: number;
  onClose: () => void;
  onToggleLike: (statusId: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteStatus?: (statusId: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenAddStatus?: () => void;
}

function formatTimeAgo(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Just now';
  const diffMin = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

export const StatusViewerModal: React.FC<StatusViewerModalProps> = ({
  user,
  statuses,
  currentUserId,
  initialIndex = 0,
  onClose,
  onToggleLike,
  onDeleteStatus,
  onOpenAddStatus,
}) => {
  const activeStatuses = statuses.filter((s) => s.expiresAt > Date.now());
  const [index, setIndex] = useState(
    Math.min(Math.max(0, initialIndex), Math.max(0, activeStatuses.length - 1))
  );
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [likeLoading, setLikeLoading] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (activeStatuses.length === 0) {
      onClose();
      return;
    }
    if (index >= activeStatuses.length) {
      setIndex(activeStatuses.length - 1);
    }
  }, [activeStatuses.length, index, onClose]);

  const currentStatus = activeStatuses[index];

  useEffect(() => {
    setProgress(0);
    setActionError(null);
    setIsPaused(false);
    const el = videoRef.current;
    if (!el || !currentStatus) return;
    el.currentTime = 0;
    el.muted = isMuted;
    el.play().catch(() => {
      el.muted = true;
      setIsMuted(true);
      el.play().catch(() => {});
    });
  }, [currentStatus?.id]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = isMuted;
  }, [isMuted]);

  if (!currentStatus) return null;

  const isOwner = currentStatus.userId === currentUserId;
  const hoursLeft = Math.max(
    1,
    Math.ceil((currentStatus.expiresAt - Date.now()) / (1000 * 60 * 60))
  );

  const handlePrev = () => {
    if (index > 0) {
      setIndex((i) => i - 1);
    } else if (videoRef.current) {
      videoRef.current.currentTime = 0;
      setProgress(0);
    }
  };

  const handleNext = () => {
    if (index < activeStatuses.length - 1) {
      setIndex((i) => i + 1);
    } else {
      onClose();
    }
  };

  const handleTogglePause = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
      setIsPaused(false);
    } else {
      el.pause();
      setIsPaused(true);
    }
  };

  const handleLikeClick = async () => {
    if (likeLoading) return;
    setActionError(null);
    setLikeLoading(true);
    try {
      const res = await onToggleLike(currentStatus.id);
      if (!res.ok) {
        setActionError(res.error || 'Could not save status like in Supabase.');
      }
    } finally {
      setLikeLoading(false);
    }
  };

  const handleDeleteClick = async () => {
    if (!onDeleteStatus || deleteLoading) return;
    setActionError(null);
    setDeleteLoading(true);
    try {
      const res = await onDeleteStatus(currentStatus.id);
      if (!res.ok) {
        setActionError(res.error || 'Could not delete status video from Supabase.');
      }
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black text-white flex items-center justify-center">
      <div className="relative h-full w-full lg:max-w-[440px] lg:h-[calc(100dvh-28px)] lg:rounded-3xl overflow-hidden bg-zinc-950 lg:border lg:border-zinc-800 flex flex-col justify-between">
        {/* Full-screen Status Video Stage */}
        <div className="absolute inset-0 bg-black flex items-center justify-center">
          <video
            key={currentStatus.id}
            ref={videoRef}
            src={currentStatus.videoUrl}
            autoPlay
            playsInline
            muted={isMuted}
            onTimeUpdate={(e) => {
              const dur = e.currentTarget.duration || currentStatus.durationSec || 1;
              setProgress(Math.min(100, Math.round((e.currentTarget.currentTime / dur) * 100)));
            }}
            onEnded={handleNext}
            onError={() =>
              setActionError('Unable to play this status video.')
            }
            className="h-full w-full object-contain bg-black"
          />
          <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/75 to-transparent pointer-events-none" />
          <div className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none" />
        </div>

        {/* Top Progress Bars + Header */}
        <div className="relative z-20 p-4 space-y-3">
          <div className="flex gap-1.5">
            {activeStatuses.map((s, idx) => (
              <div key={s.id} className="h-1 flex-1 rounded-full bg-white/25 overflow-hidden">
                <div
                  className="h-full bg-[#A78BFA] transition-all duration-100"
                  style={{
                    width:
                      idx < index ? '100%' : idx === index ? `${progress}%` : '0%',
                  }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <UserAvatar
                src={user.avatar}
                name={user.name}
                email={user.email}
                hasActiveStatus
                className="h-10 w-10 rounded-full object-cover shrink-0"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-bold text-white truncate">{user.name}</p>
                  <VerifiedBadge
                    followersCount={user.followersCount}
                    isVerified={user.isVerified}
                    size="sm"
                  />
                </div>
                <p className="text-[11px] text-zinc-300">
                  {formatTimeAgo(currentStatus.createdAt)} · Disappears in {hoursLeft}h ·{' '}
                  {Math.ceil(currentStatus.durationSec)}s
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleTogglePause}
                aria-label={isPaused ? 'Play status' : 'Pause status'}
                className="h-9 w-9 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-white"
              >
                {isPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                aria-label={isMuted ? 'Unmute status' : 'Mute status'}
                className="h-9 w-9 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-white"
              >
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              {isOwner && onOpenAddStatus && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAddStatus();
                  }}
                  aria-label="Post another status video"
                  className="h-9 px-2.5 rounded-full bg-[#8000FF] text-white text-xs font-bold flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              )}
              {isOwner && onDeleteStatus && (
                <button
                  type="button"
                  disabled={deleteLoading}
                  onClick={handleDeleteClick}
                  aria-label="Delete status video"
                  className="h-9 w-9 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-red-400 hover:bg-red-600/20 disabled:opacity-50"
                >
                  {deleteLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close status viewer"
                className="h-9 w-9 rounded-full bg-black/60 border border-white/15 flex items-center justify-center text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {actionError && (
            <div className="rounded-xl bg-red-950/90 border border-red-500/50 px-3 py-2 text-xs font-semibold text-red-200">
              {actionError}
            </div>
          )}
        </div>

        {/* Left / Center / Right Tap Navigation Zones */}
        <div className="relative z-10 flex-1 grid grid-cols-3 items-center px-2">
          <button
            type="button"
            onClick={handlePrev}
            aria-label="Previous status video"
            className="h-full flex items-center justify-start pl-1 text-white/75 hover:text-white"
          >
            {index > 0 && (
              <span className="h-9 w-9 rounded-full bg-black/45 flex items-center justify-center">
                <ChevronLeft className="h-5 w-5" />
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleTogglePause}
            aria-label={isPaused ? 'Resume status video' : 'Pause status video'}
            className="h-full flex items-center justify-center"
          >
            {isPaused && (
              <span className="h-14 w-14 rounded-full bg-black/60 border border-white/25 flex items-center justify-center">
                <Play className="h-6 w-6 fill-white text-white ml-0.5" />
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleNext}
            aria-label="Next status video"
            className="h-full flex items-center justify-end pr-1 text-white/75 hover:text-white"
          >
            <span className="h-9 w-9 rounded-full bg-black/45 flex items-center justify-center">
              <ChevronRight className="h-5 w-5" />
            </span>
          </button>
        </div>

        {/* Bottom Caption + Like Bar (Saved in Supabase) */}
        <div className="relative z-20 p-4 flex items-end justify-between gap-3">
          <div className="flex-1 min-w-0">
            {currentStatus.caption ? (
              <p className="text-sm text-white font-medium break-words drop-shadow">
                {currentStatus.caption}
              </p>
            ) : (
              <p className="text-xs text-zinc-400">
                Status video · Disappears after 24 hours
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={likeLoading}
            onClick={handleLikeClick}
            className={`min-h-[44px] px-4 rounded-full border backdrop-blur-md flex items-center gap-2 text-sm font-bold transition-all shrink-0 ${
              currentStatus.likedByMe
                ? 'bg-rose-500 border-rose-400 text-white shadow-lg shadow-rose-500/35'
                : 'bg-black/65 border-white/25 text-white hover:border-[#8000FF]'
            }`}
          >
            {likeLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Heart
                className={`h-4 w-4 ${
                  currentStatus.likedByMe ? 'fill-white text-white' : ''
                }`}
              />
            )}
            <span className="font-mono tabular-nums">
              {currentStatus.likesCount.toLocaleString()}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
