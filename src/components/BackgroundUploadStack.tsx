import React from 'react';
import { AlertCircle, Check, Film, RotateCw, X } from 'lucide-react';
import { BackgroundUploadJob } from '../types';

interface BackgroundUploadStackProps {
  jobs: BackgroundUploadJob[];
  positionClassName?: string;
  onRetry: (jobId: string) => void;
  onDismiss: (jobId: string) => void;
  onOpenVideo: (jobId: string) => void;
}

const RING_RADIUS = 14;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const BackgroundUploadStack: React.FC<BackgroundUploadStackProps> = ({
  jobs,
  positionClassName = 'left-3 sm:left-4 top-[94px]',
  onRetry,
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
        const isError = job.status === 'error';
        const isSaveFailed =
          isError && (job.stage === 'insert' || Boolean(job.preUploadedVideoUrl));

        return (
          <div
            key={job.id}
            role={isComplete ? 'button' : undefined}
            tabIndex={isComplete ? 0 : undefined}
            onClick={isComplete ? () => onOpenVideo(job.id) : undefined}
            onKeyDown={
              isComplete
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenVideo(job.id);
                    }
                  }
                : undefined
            }
            className={`pointer-events-auto rounded-2xl bg-zinc-950/92 backdrop-blur-md border shadow-2xl p-1.5 flex items-center gap-2 transition-all duration-200 ${
              isError
                ? 'w-[268px] sm:w-[292px] border-zinc-700/80'
                : isComplete
                ? 'w-[186px] border-emerald-500/65 cursor-pointer hover:bg-zinc-900 active:scale-[0.98]'
                : 'w-[178px] border-white/15'
            }`}
          >
            {/* Video Thumbnail + Circular Progress Ring */}
            <div className="relative w-10 h-14 rounded-xl overflow-hidden bg-zinc-900 border border-white/10 shrink-0">
              {job.thumbnailUrl ? (
                <img
                  src={job.thumbnailUrl}
                  alt={job.title}
                  className="h-full w-full object-cover"
                />
              ) : job.isVideoFile ? (
                <div className="h-full w-full bg-gradient-to-br from-[#7C3AED]/45 via-zinc-900 to-black flex items-center justify-center">
                  <Film className="h-4 w-4 text-white/75" />
                </div>
              ) : job.mediaUrl ? (
                <img
                  src={job.mediaUrl}
                  alt={job.title}
                  className="h-full w-full object-cover"
                />
              ) : null}

              <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                {isComplete ? (
                  <div className="h-7 w-7 rounded-full bg-emerald-500 flex items-center justify-center text-white shadow-lg">
                    <Check className="h-4 w-4 stroke-[3]" />
                  </div>
                ) : isError ? (
                  <div className="h-7 w-7 rounded-full bg-zinc-800 border border-zinc-600 flex items-center justify-center text-amber-300 shadow-lg">
                    <AlertCircle className="h-4 w-4" />
                  </div>
                ) : (
                  <div className="relative h-8 w-8 flex items-center justify-center">
                    <svg className="h-8 w-8 -rotate-90" viewBox="0 0 36 36">
                      <circle
                        cx="18"
                        cy="18"
                        r={RING_RADIUS}
                        fill="none"
                        stroke="rgba(255,255,255,0.22)"
                        strokeWidth="3"
                      />
                      <circle
                        cx="18"
                        cy="18"
                        r={RING_RADIUS}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={RING_CIRCUMFERENCE}
                        strokeDashoffset={strokeOffset}
                        className="transition-[stroke-dashoffset] duration-150"
                      />
                    </svg>
                    <span className="absolute text-[8.5px] font-extrabold text-white tabular-nums leading-none">
                      {pct}%
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Compact Label / Actions */}
            <div className="min-w-0 flex-1 pr-0.5">
              <div className="flex items-start justify-between gap-1">
                <div className="min-w-0">
                  <p
                    className={`text-[11px] font-bold leading-tight truncate ${
                      isComplete
                        ? 'text-emerald-400'
                        : isError
                        ? 'text-amber-300'
                        : 'text-white'
                    }`}
                  >
                    {isComplete
                      ? 'Posted'
                      : isSaveFailed
                      ? 'Connection weak'
                      : isError
                      ? 'Connection weak'
                      : job.stageLabel || `Uploading ${pct}%`}
                  </p>
                  <p className="text-[10px] text-zinc-400 truncate mt-0.5">
                    {isComplete
                      ? 'Tap to view video'
                      : isError
                      ? 'Tap Retry to continue'
                      : job.title || 'New SPARK video'}
                  </p>
                </div>

                {(isError || isComplete) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDismiss(job.id);
                    }}
                    aria-label={isComplete ? 'Dismiss posted notice' : 'Dismiss upload notice'}
                    className="h-5 w-5 rounded-full bg-zinc-800/90 hover:bg-zinc-700 flex items-center justify-center text-zinc-300 shrink-0"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {isError ? (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRetry(job.id);
                    }}
                    className="min-h-[26px] px-2.5 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-[0.98] text-white text-[10px] font-bold flex items-center gap-1 transition-colors"
                  >
                    <RotateCw className="h-3 w-3" />
                    {isSaveFailed ? 'Retry Save' : 'Retry'}
                  </button>
                  {isSaveFailed && (
                    <span className="text-[9.5px] text-zinc-400 truncate">
                      Video ready
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-1.5 h-1 w-full rounded-full bg-white/15 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      isComplete
                        ? 'bg-emerald-500'
                        : 'bg-gradient-to-r from-[#7C3AED] to-[#EC4899]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
