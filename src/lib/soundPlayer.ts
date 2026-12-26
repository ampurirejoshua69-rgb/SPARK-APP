import { SoundTrack, VideoFilterId } from '../types';

export const NATURAL_BRIGHT_CLASS = '';

export const VIDEO_FILTERS: { id: VideoFilterId; label: string; className: string }[] = [
  { id: 'none', label: 'Original', className: '' },
  { id: 'vivid', label: 'Ultra Pop', className: 'brightness-[1.12] saturate-175 contrast-115' },
  { id: 'purple', label: 'Spark Violet', className: 'brightness-[1.1] saturate-150 contrast-110 hue-rotate-[255deg]' },
  { id: 'warm', label: 'Golden Glow', className: 'sepia-[0.25] saturate-145 contrast-105 brightness-[1.14]' },
  { id: 'noir', label: 'Studio Noir', className: 'grayscale contrast-120 brightness-[1.08]' },
  { id: 'sunset', label: 'Sunset Gold', className: 'sepia-[0.3] saturate-155 hue-rotate-[-15deg] brightness-[1.14]' },
  { id: 'cool', label: 'Arctic Blue', className: 'saturate-125 contrast-105 hue-rotate-[185deg] brightness-[1.14]' },
  { id: 'vintage', label: 'Retro Film', className: 'sepia-[0.4] contrast-95 brightness-[1.14] saturate-95' },
  { id: 'cinematic', label: 'Cinema Teal', className: 'contrast-120 saturate-115 brightness-[1.08] hue-rotate-[-10deg]' },
  { id: 'neon', label: 'Neon Club', className: 'brightness-[1.12] saturate-200 contrast-120 hue-rotate-[290deg]' },
  { id: 'rose', label: 'Rose Blush', className: 'sepia-[0.2] saturate-145 hue-rotate-[325deg] brightness-[1.14]' },
  { id: 'emerald', label: 'Lush Green', className: 'brightness-[1.12] saturate-140 contrast-110 hue-rotate-[85deg]' },
  { id: 'fade', label: 'Matte Fade', className: 'contrast-95 brightness-[1.18] saturate-85' },
  { id: 'dramatic', label: 'High Drama', className: 'contrast-140 saturate-110 brightness-[1.06]' },
  { id: 'silver', label: 'Silver Mono', className: 'grayscale contrast-110 brightness-[1.16]' },
  { id: 'cyber', label: 'Cyber Cyan', className: 'brightness-[1.12] saturate-175 contrast-115 hue-rotate-[150deg]' },
  { id: 'peach', label: 'Soft Peach', className: 'sepia-[0.16] brightness-[1.18] saturate-130 hue-rotate-[-8deg]' },
  { id: 'mocha', label: 'Warm Mocha', className: 'sepia-[0.45] contrast-105 brightness-[1.1] saturate-110' },
  { id: 'hdr', label: 'Crisp HDR', className: 'contrast-125 saturate-135 brightness-[1.14]' },
  { id: 'dream', label: 'Dreamy Glow', className: 'brightness-[1.2] saturate-125 contrast-95 blur-[0.3px]' },
];

export function getFilterClassName(filterId?: VideoFilterId): string {
  if (!filterId || filterId === 'none') return '';
  return VIDEO_FILTERS.find((f) => f.id === filterId)?.className || '';
}

export interface SoundPlayerSnapshot {
  activeId: string | null;
  activeTrack: SoundTrack | null;
  isPlaying: boolean;
  isLoading: boolean;
  error: string | null;
  muted: boolean;
  currentTime: number;
  duration: number;
}

class SoundPreviewEngine {
  private ctx: AudioContext | null = null;
  private captureDestination: MediaStreamAudioDestinationNode | null = null;
  private timer: number | null = null;
  private synthTickTimer: number | null = null;
  private audio: HTMLAudioElement | null = null;
  private mediaElementSource: MediaElementAudioSourceNode | null = null;
  private activeId: string | null = null;
  private activeTrack: SoundTrack | null = null;
  private isPlayingState = false;
  private isLoadingState = false;
  private errorState: string | null = null;
  private currentTimeState = 0;
  private durationState = 0;
  private volume = 0.85;
  private mutedState = false;
  private activeStartSec = 0;
  private listeners = new Set<(snap: SoundPlayerSnapshot) => void>();

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => cb(snap));
  }

  getSnapshot(): SoundPlayerSnapshot {
    return {
      activeId: this.activeId,
      activeTrack: this.activeTrack,
      isPlaying: this.isPlayingState,
      isLoading: this.isLoadingState,
      error: this.errorState,
      muted: this.mutedState,
      currentTime: this.currentTimeState,
      duration: this.durationState,
    };
  }

  subscribe(cb: (snap: SoundPlayerSnapshot) => void): () => void {
    this.listeners.add(cb);
    cb(this.getSnapshot());
    return () => {
      this.listeners.delete(cb);
    };
  }

  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.synthTickTimer !== null) {
      window.clearInterval(this.synthTickTimer);
      this.synthTickTimer = null;
    }
    if (this.mediaElementSource) {
      try {
        this.mediaElementSource.disconnect();
      } catch {
        // Ignore cleanup errors
      }
      this.mediaElementSource = null;
    }
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.removeAttribute('src');
        this.audio.load();
      } catch {
        // Ignore cleanup errors
      }
      this.audio = null;
    }
    this.activeId = null;
    this.activeTrack = null;
    this.isPlayingState = false;
    this.isLoadingState = false;
    this.errorState = null;
    this.currentTimeState = 0;
    this.durationState = 0;
    this.activeStartSec = 0;
    this.emit();
  }

  pause() {
    if (this.audio) {
      if (!this.audio.paused) {
        this.audio.pause();
      }
      this.isPlayingState = false;
      this.emit();
    } else if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
      if (this.synthTickTimer !== null) {
        window.clearInterval(this.synthTickTimer);
        this.synthTickTimer = null;
      }
      this.isPlayingState = false;
      this.emit();
    }
  }

  resume() {
    if (this.audio) {
      this.audio.volume = this.mutedState ? 0 : this.volume;
      this.audio.muted = this.mutedState;
      if (this.audio.paused) {
        this.audio.play().catch(() => {});
      }
      this.isPlayingState = true;
      this.emit();
    } else if (this.activeTrack && Array.isArray(this.activeTrack.notes) && this.activeTrack.notes.length > 0 && this.timer === null) {
      this.startSynthLoop(this.activeTrack, this.currentTimeState);
    }
  }

  seekTo(seconds: number) {
    if (this.audio) {
      const dur =
        Number.isFinite(this.audio.duration) && this.audio.duration > 0
          ? this.audio.duration
          : this.durationState;
      const clamped = Math.max(0, dur > 0 ? Math.min(Math.max(0, dur - 0.1), seconds) : seconds);
      try {
        this.audio.currentTime = clamped;
        this.currentTimeState = clamped;
        this.emit();
      } catch {
        // Ignore seek before ready
      }
    } else if (this.activeTrack) {
      const dur = this.durationState > 0 ? this.durationState : 180;
      this.currentTimeState = Math.max(0, seconds % dur);
      this.emit();
    }
  }

  syncToVideoTime(videoTimeSec: number, soundStartSec = 0, isPaused = false) {
    if (!this.activeTrack) return;
    const baseStart = Math.max(0, soundStartSec || 0);
    const dur =
      this.audio && Number.isFinite(this.audio.duration) && this.audio.duration > 0
        ? this.audio.duration
        : this.durationState;

    let target = baseStart + Math.max(0, videoTimeSec);
    if (dur > 0) {
      target = target % dur;
    }

    if (this.audio) {
      if (this.audio.readyState >= 1 && Math.abs(this.audio.currentTime - target) > 0.35) {
        this.seekTo(target);
      }
    } else if (Math.abs(this.currentTimeState - target) > 0.5) {
      this.seekTo(target);
    }

    if (isPaused) {
      this.pause();
    } else {
      this.resume();
    }
  }

  getActiveSoundId() {
    return this.activeId;
  }

  isSameTrackPlaying(trackId: string): boolean {
    return Boolean(this.activeId && this.activeId === trackId && this.isPlayingState);
  }

  isMuted(): boolean {
    return this.mutedState;
  }

  setMuted(muted: boolean) {
    this.mutedState = Boolean(muted);
    if (this.audio) {
      this.audio.muted = this.mutedState;
      this.audio.volume = this.mutedState ? 0 : this.volume;
    }
    this.emit();
  }

  getCaptureAudioTrack(): MediaStreamTrack | null {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) this.ctx = new AudioCtx();
    if (!this.captureDestination) this.captureDestination = this.ctx.createMediaStreamDestination();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.captureDestination.stream.getAudioTracks()[0] || null;
  }

  setVolume(vol01: number) {
    this.volume = Math.max(0, Math.min(1, vol01));
    if (this.audio) {
      this.audio.volume = this.mutedState ? 0 : this.volume;
    }
  }

  private startSynthLoop(track: SoundTrack, startSec: number) {
    if (!Array.isArray(track.notes) || track.notes.length === 0) return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.synthTickTimer !== null) {
      window.clearInterval(this.synthTickTimer);
      this.synthTickTimer = null;
    }

    this.activeId = track.id;
    this.activeTrack = track;
    this.durationState = track.durationSec || 180;
    this.currentTimeState = startSec;
    this.isPlayingState = true;
    let step = Math.max(0, Math.round(startSec * 2));
    const intervalMs = Math.max(180, Math.round((60 / (track.bpm || 100)) * 500));

    const playNote = () => {
      if (!this.ctx || this.mutedState || this.volume <= 0.005) return;
      const freq = track.notes[step % track.notes.length];
      step += 1;
      const peakGain = Math.max(0.002, 0.1 * this.volume);

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);

      gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(peakGain, this.ctx.currentTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.28);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      if (this.captureDestination) gain.connect(this.captureDestination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.3);
    };

    playNote();
    this.timer = window.setInterval(playNote, intervalMs);
    this.synthTickTimer = window.setInterval(() => {
      this.currentTimeState =
        this.durationState > 0 ? (this.currentTimeState + 0.5) % this.durationState : this.currentTimeState + 0.5;
      this.emit();
    }, 500);
    this.emit();
  }

  playLoop(
    track: SoundTrack,
    opts?: {
      volume?: number;
      muted?: boolean;
      startSec?: number;
      maxSegmentSec?: number;
      loop?: boolean;
      enableCapture?: boolean;
      preserveIfSame?: boolean;
      onEnded?: () => void;
    }
  ) {
    if (opts?.volume !== undefined) {
      this.setVolume(opts.volume);
    }
    if (opts?.muted !== undefined) {
      this.setMuted(opts.muted);
    }

    const startSec = Math.max(0, opts?.startSec || 0);

    // Avoid restarting audio when the same track is already active (e.g., feed state updates/renders)
    if (
      opts?.preserveIfSame &&
      this.activeId === track.id &&
      this.activeTrack?.previewUrl === track.previewUrl &&
      (this.audio || this.timer !== null)
    ) {
      if (this.audio) {
        this.audio.loop = opts?.loop ?? true;
        this.audio.muted = this.mutedState;
        this.audio.volume = this.mutedState ? 0 : this.volume;
        if (this.audio.paused) {
          this.audio.play().catch(() => {});
        }
      }
      this.isPlayingState = true;
      this.emit();
      return;
    }

    this.stop();
    if (opts?.volume !== undefined) {
      this.setVolume(opts.volume);
    }
    if (opts?.muted !== undefined) {
      this.setMuted(opts.muted);
    }

    this.activeStartSec = startSec;
    const maxSegmentSec =
      typeof opts?.maxSegmentSec === 'number' && opts.maxSegmentSec > 0
        ? Math.min(360, opts.maxSegmentSec)
        : 0;

    if (track.previewUrl) {
      this.activeId = track.id;
      this.activeTrack = track;
      this.durationState = track.durationSec || 0;
      this.currentTimeState = startSec;
      this.isPlayingState = false;
      this.isLoadingState = true;
      this.errorState = null;

      const audio = new Audio();
      audio.preload = 'auto';
      // Only set crossOrigin when Web Audio capture is explicitly requested (for camera recording mix).
      // Standard feed/fullscreen playback avoids crossOrigin so streams without CORS headers always play.
      if (opts?.enableCapture) {
        audio.crossOrigin = 'anonymous';
      }
      const shouldLoop = opts?.loop ?? true;
      audio.loop = shouldLoop && startSec <= 0.2;
      audio.muted = this.mutedState;
      audio.volume = this.mutedState ? 0 : this.volume;

      const handlePlayRejection = (err: unknown) => {
        if (this.audio !== audio) return;
        const name = (err as { name?: string })?.name || '';
        if (name === 'AbortError') return;
        this.isLoadingState = false;
        this.isPlayingState = false;
        this.errorState =
          name === 'NotAllowedError'
            ? 'Tap play to allow audio playback.'
            : 'Could not play this audio stream. Check connection or try another song.';
        this.emit();
      };

      const applySeekAndPlay = () => {
        if (this.audio !== audio) return;
        const realDur =
          Number.isFinite(audio.duration) && audio.duration > 0
            ? audio.duration
            : track.durationSec || 0;
        this.durationState = realDur;
        const safeStart = realDur > 0 && startSec >= realDur ? startSec % realDur : startSec;
        if (safeStart > 0.2) {
          try {
            audio.currentTime = safeStart;
            this.currentTimeState = safeStart;
          } catch {
            // Ignore seek failure before buffer ready
          }
        }
        audio.play().catch(handlePlayRejection);
        this.emit();
      };

      audio.addEventListener('loadedmetadata', applySeekAndPlay, { once: true });
      audio.addEventListener('waiting', () => {
        if (this.audio === audio) {
          this.isLoadingState = true;
          this.emit();
        }
      });
      audio.addEventListener('canplay', () => {
        if (this.audio === audio) {
          this.isLoadingState = false;
          this.emit();
        }
      });
      audio.addEventListener('playing', () => {
        if (this.audio === audio) {
          this.isLoadingState = false;
          this.isPlayingState = true;
          this.errorState = null;
          this.emit();
        }
      });
      audio.addEventListener('timeupdate', () => {
        if (this.audio !== audio) return;
        this.currentTimeState = audio.currentTime;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          this.durationState = audio.duration;
        }
        if (maxSegmentSec > 0 && audio.currentTime >= this.activeStartSec + maxSegmentSec) {
          if (shouldLoop) {
            try {
              audio.currentTime = this.activeStartSec;
            } catch {
              // Ignore
            }
          } else {
            audio.pause();
            this.isPlayingState = false;
            opts?.onEnded?.();
          }
        }
        this.emit();
      });
      audio.addEventListener('play', () => {
        if (this.audio === audio) {
          this.isPlayingState = true;
          this.errorState = null;
          this.emit();
        }
      });
      audio.addEventListener('pause', () => {
        if (this.audio === audio) {
          this.isPlayingState = false;
          this.isLoadingState = false;
          this.emit();
        }
      });

      if (shouldLoop && startSec > 0.2) {
        audio.addEventListener('ended', () => {
          if (this.audio === audio) {
            const realDur =
              Number.isFinite(audio.duration) && audio.duration > 0
                ? audio.duration
                : this.durationState;
            const restartAt = realDur > 0 && startSec >= realDur ? startSec % realDur : startSec;
            try {
              audio.currentTime = restartAt;
            } catch {
              // Ignore
            }
            audio.play().catch(() => {});
          }
        });
      } else if (!shouldLoop) {
        audio.addEventListener('ended', () => {
          if (this.audio === audio) {
            this.activeId = null;
            this.activeTrack = null;
            this.isPlayingState = false;
            this.isLoadingState = false;
            this.currentTimeState = 0;
            this.audio = null;
            this.emit();
            opts?.onEnded?.();
          }
        });
      }
      audio.addEventListener('error', () => {
        if (this.audio === audio) {
          this.isPlayingState = false;
          this.isLoadingState = false;
          this.errorState = 'Audio track unavailable or network blocked.';
          this.audio = null;
          this.emit();
        }
      });
      audio.src = track.previewUrl;
      this.audio = audio;

      if (opts?.enableCapture) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          try {
            if (!this.ctx) this.ctx = new AudioCtx();
            if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
            const source = this.ctx.createMediaElementSource(audio);
            source.connect(this.ctx.destination);
            if (this.captureDestination) {
              source.connect(this.captureDestination);
            }
            this.mediaElementSource = source;
          } catch {
            // Keep direct playback available if Web Audio capture routing is unsupported.
            this.mediaElementSource = null;
          }
        }
      }
      audio.play().catch(handlePlayRejection);
      this.emit();
      return;
    }

    if (!Array.isArray(track.notes) || track.notes.length === 0) return;
    this.startSynthLoop(track, startSec);
  }
}

export const soundEngine = new SoundPreviewEngine();

let sparkEndingAudio: HTMLAudioElement | null = null;

export function playSparkEndingSound(muted = false): void {
  if (muted || typeof window === 'undefined') return;
  try {
    if (!sparkEndingAudio) {
      sparkEndingAudio = new Audio('/spark_ending_sound.mp3');
      sparkEndingAudio.preload = 'auto';
    }
    sparkEndingAudio.pause();
    sparkEndingAudio.currentTime = 0;
    sparkEndingAudio.volume = 0.72;
    void sparkEndingAudio.play().catch(() => {});
  } catch {
    // Ignore autoplay blocks gracefully
  }
}
