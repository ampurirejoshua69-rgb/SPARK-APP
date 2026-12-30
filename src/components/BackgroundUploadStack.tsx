import React from 'react';
import { Check, Film, Pause, Play, X } from 'lucide-react';
import { BackgroundUploadJob } from '../types';

interface BackgroundUploadStackProps {
  jobs: BackgroundUploadJob[];
  positionClassName?: string;
  onRetry: (jobId: string) => void;
  onPause?: (jobId: string) => void;
  onResume?: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
  onOpenVideo: (jobId: string) => void;
}

const RING_RADIUS = 17;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const BackgroundUploadStack: React.FC<BackgroundUploadStackProps> = ({
  jobs,
  positionClassName = 'left-3 sm:left-4 top-[102px]',
  onPause,
  onResume,
  onDismiss,
  onOpenVideo,
}) => {
  if (!jobs.length) return null;

  return (
    <div
      className={`pointer-events-none absolute ${positionClassName} z-40 flex flex-col gap-2 max-w-[calc(100vw-24px)]`}
      aria-live="polite"
    >
      {jobs.map((job) => {
        const pct = Math.min(100, Math.max(0, Math.round(job.progress)));
        const strokeOffset = RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * pct) / 100;
        const isComplete = job.status === 'complete';
        const isPaused = job.status === 'paused';

        // Always show only a clean "Uploading..." thumbnail card while uploading or queued for silent retry.
        // Never show weak network, pause error, configuration, or provider error messages.
        if (!isComplete) {
          return (
            <div key={job.id} className="pointer-events-auto flex items-start gap-2">
              <div
                className="relative w-[68px] h-[94px] rounded-xl overflow-hidden bg-zinc-900 border border-white/25 shadow-2xl shrink-0"
                title="Uploading..."
              >
                {job.thumbnailUrl ? (
                  <img
                    src={job.thumbnailUrl}
                    alt={job.title}
                    className="h-full w-full object-cover"
                  />
                ) : job.isVideoFile && job.mediaUrl ? (
                  <video
                    src={job.mediaUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : job.mediaUrl ? (
                  <img
                    src={job.mediaUrl}
                    alt={job.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-[#7C3AED]/45 via-zinc-900 to-black flex items-center justify-center">
                    <Film className="h-5 w-5 text-white/75" />
                  </div>
                )}

                <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center">
                  <div className="relative h-11 w-11 flex items-center justify-center">
                    <svg className="h-11 w-11 -rotate-90" viewBox="0 0 42 42">
                      <circle
                        cx="21"
                        cy="21"
                        r={RING_RADIUS}
                        fill="none"
                        stroke="rgba(255,255,255,0.28)"
                        strokeWidth="3"
                      />
                      <circle
                        cx="21"
                        cy="21"
                        r={RING_RADIUS}
                        fill="none"
                        stroke={isPaused ? '#A1A1AA' : '#FFFFFF'}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={RING_CIRCUMFERENCE}
                        strokeDashoffset={strokeOffset}
                        className="transition-[stroke-dashoffset] duration-150"
                      />
                    </svg>
                    <span className="absolute text-[10px] font-extrabold text-white tabular-nums leading-none drop-shadow">
                      {pct}%
                    </span>
                  </div>
                </div>

                {(onPause || onResume) && job.status === 'uploading' && (
                  <button
                    type="button"
                    onClick={() => onPause?.(job.id)}
                    aria-label="Pause upload"
                    title="Pause upload"
                    className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/75 hover:bg-black border border-white/20 flex items-center justify-center text-white"
                  >
                    <Pause className="h-2.5 w-2.5" />
                  </button>
                )}

                {isPaused && onResume && (
                  <button
                    type="button"
                    onClick={() => onResume(job.id)}
                    aria-label="Resume upload"
                    title="Resume upload"
                    className="absolute top-1 right-1 h-5 w-5 rounded-full bg-black/75 hover:bg-black border border-white/20 flex items-center justify-center text-white"
                  >
                    <Play className="h-2.5 w-2.5 fill-white ml-0.5" />
                  </button>
                )}

                <div className="absolute inset-x-1 bottom-1 rounded bg-black/75 px-1 py-0.5 text-center text-[8px] font-bold text-white/95 truncate">
                  Uploading...
                </div>
              </div>
            </div>
          );
        }

        return (
          <div
            key={job.id}
            role="button"
            tabIndex={0}
            onClick={() => onOpenVideo(job.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenVideo(job.id);
              }
            }}
            className="pointer-events-auto rounded-2xl bg-zinc-950/92 backdrop-blur-md border shadow-2xl p-1.5 flex items-center gap-2 transition-all duration-200 w-[186px] border-emerald-500/65 cursor-pointer hover:bg-zinc-900 active:scale-[0.98]"
          >
            <div className="relative w-10 h-14 rounded-xl overflow-hidden bg-zinc-900 border border-white/10 shrink-0">
              {job.thumbnailUrl ? (
                <img
                  src={job.thumbnailUrl}
                  alt={job.title}
                  className="h-full w-full object-cover"
                />
              ) : job.isVideoFile && job.mediaUrl ? (
                <video
                  src={job.mediaUrl}
                  muted
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover"
                />
              ) : job.mediaUrl ? (
                <img
                  src={job.mediaUrl}
                  alt={job.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="h-full w-full bg-gradient-to-br from-[#7C3AED]/45 via-zinc-900 to-black flex items-center justify-center">
                  <Film className="h-4 w-4 text-white/75" />
                </div>
              )}

              <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                <div className="h-7 w-7 rounded-full bg-emerald-500 flex items-center justify-center text-white shadow-lg">
                  <Check className="h-4 w-4 stroke-[3]" />
                </div>
              </div>
            </div>

            <div className="min-w-0 flex-1 pr-0.5">
              <div className="flex items-start justify-between gap-1">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold leading-tight truncate text-emerald-400">
                    Posted
                  </p>
                  <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                    Playing now
                  </p>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDismiss(job.id);
                  }}
                  aria-label="Dismiss posted notice"
                  className="h-5 w-5 rounded-full bg-zinc-800/90 hover:bg-zinc-700 flex items-center justify-center text-zinc-300 shrink-0"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>

              <div className="mt-1.5 h-1 w-full rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-150 bg-emerald-500"
                  style={{ width: '100%' }}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
