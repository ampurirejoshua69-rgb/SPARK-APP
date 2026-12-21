import { SoundTrack, VideoFilterId } from '../types';

export const NATURAL_BRIGHT_CLASS = 'brightness-[1.16] contrast-[1.03] saturate-[1.06]';

export const VIDEO_FILTERS: { id: VideoFilterId; label: string; className: string }[] = [
  { id: 'none', label: 'Natural Bright', className: NATURAL_BRIGHT_CLASS },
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
  return VIDEO_FILTERS.find((f) => f.id === filterId)?.className || NATURAL_BRIGHT_CLASS;
}

class SoundPreviewEngine {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private activeId: string | null = null;
  private captureDestination: MediaStreamAudioDestinationNode | null = null;

  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.activeId = null;
  }

  getActiveSoundId() {
    return this.activeId;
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

  playLoop(track: SoundTrack) {
    this.stop();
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

    this.activeId = track.id;
    let step = 0;
    const intervalMs = Math.max(180, Math.round((60 / track.bpm) * 500));

    const playNote = () => {
      if (!this.ctx) return;
      const freq = track.notes[step % track.notes.length];
      step += 1;

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, this.ctx.currentTime);

      gain.gain.setValueAtTime(0.001, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.08, this.ctx.currentTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.28);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      if (this.captureDestination) gain.connect(this.captureDestination);
      osc.start();
      osc.stop(this.ctx.currentTime + 0.3);
    };

    playNote();
    this.timer = window.setInterval(playNote, intervalMs);
  }
}

export const soundEngine = new SoundPreviewEngine();
