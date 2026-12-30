import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  Film,
  Gauge,
  Image as ImageIcon,
  Layers,
  Music2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Upload,
  X,
  Zap,
  ZapOff,
} from 'lucide-react';
import { TRENDING_SOUNDS } from '../data/seedData';
import { soundEngine, VIDEO_FILTERS } from '../lib/soundPlayer';
import { FaceEffectId, MediaOverlayItem, SoundTrack, VideoFilterId, VideoPost } from '../types';
import { InteractiveOverlayStage, OverlayControlPanel } from './OverlayStudioLayer';
import { MusicPickerPanel } from './MusicPickerPanel';

export interface CapturedMediaPayload {
  mediaUrl: string;
  sourceFile?: File;
  isVideoFile: boolean;
  filterId: VideoFilterId;
  soundId?: string;
  soundName?: string;
  soundPreviewUrl?: string;
  soundDurationSec?: number;
  soundTrack?: SoundTrack;
  soundVolume?: number;
  originalVolume?: number;
  soundStartSec?: number;
  playbackRate: number;
  qualityLabel: string;
  overlays: MediaOverlayItem[];
  duetFromCreatorHandle?: string;
  trimStartSec?: number;
  trimEndSec?: number;
  originalDurationSec?: number;
}

interface CameraRecordScreenProps {
  onClose: () => void;
  onCaptureComplete: (payload: CapturedMediaPayload) => void;
  onOpenGoLive: () => void;
  duetSourceVideo?: { video: VideoPost; creatorHandle: string } | null;
  dataSaver?: boolean;
  initialTray?: 'none' | 'effects';
}

type LengthMode = '6m' | '3m' | '60s' | '15s' | 'photo';

const LENGTH_OPTIONS: { id: LengthMode; label: string; seconds: number }[] = [
  { id: '6m', label: '6m', seconds: 360 },
  { id: '3m', label: '3m', seconds: 180 },
  { id: '60s', label: '60s', seconds: 60 },
  { id: '15s', label: '15s', seconds: 15 },
  { id: 'photo', label: 'Photo', seconds: 0 },
];

const SPEED_OPTIONS = [0.3, 0.5, 1, 2, 3];

export const FACE_EFFECTS: {
  id: FaceEffectId;
  label: string;
  emoji: string;
}[] = [
  { id: 'none', label: 'None', emoji: '🚫' },
  { id: 'shades', label: 'Shades', emoji: '😎' },
  { id: 'crown', label: 'Crown', emoji: '👑' },
  { id: 'bunny', label: 'Bunny', emoji: '🐰' },
  { id: 'hearts', label: 'Hearts', emoji: '😍' },
  { id: 'neon', label: 'Cyber', emoji: '🕶️' },
  { id: 'sparkles', label: 'Glow', emoji: '✨' },
  { id: 'cat', label: 'Kitty', emoji: '🐱' },
  { id: 'alien', label: 'Alien', emoji: '👽' },
];

function drawFaceEffectOnCanvas(
  ctx: CanvasRenderingContext2D,
  effect: FaceEffectId,
  w: number,
  h: number,
  tick: number
) {
  if (effect === 'none') return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const bob = Math.sin(tick * 0.08) * (h * 0.012);
  const cx = w * 0.5;
  const cy = h * 0.42;

  if (effect === 'crown') {
    ctx.font = `${Math.round(w * 0.2)}px serif`;
    ctx.fillText('👑', cx, cy - h * 0.19 + bob);
  } else if (effect === 'shades') {
    ctx.font = `${Math.round(w * 0.24)}px serif`;
    ctx.fillText('🕶️', cx, cy - h * 0.03);
  } else if (effect === 'bunny') {
    ctx.font = `${Math.round(w * 0.22)}px serif`;
    ctx.fillText('🐰', cx, cy - h * 0.22 + bob);
    ctx.font = `${Math.round(w * 0.09)}px serif`;
    ctx.fillText('🌸', cx - w * 0.16, cy + h * 0.04);
    ctx.fillText('🌸', cx + w * 0.16, cy + h * 0.04);
  } else if (effect === 'hearts') {
    ctx.font = `${Math.round(w * 0.12)}px serif`;
    ctx.fillText('❤️', cx - w * 0.13, cy - h * 0.04 + bob * 0.6);
    ctx.fillText('❤️', cx + w * 0.13, cy - h * 0.04 + bob * 0.6);
    ctx.font = `${Math.round(w * 0.08)}px serif`;
    ctx.fillText('💕', cx - w * 0.24, cy - h * 0.16 - bob);
    ctx.fillText('💕', cx + w * 0.24, cy - h * 0.16 - bob);
  } else if (effect === 'neon') {
    ctx.strokeStyle = '#A78BFA';
    ctx.lineWidth = Math.max(4, w * 0.01);
    ctx.shadowColor = '#7C3AED';
    ctx.shadowBlur = 18;
    ctx.strokeRect(cx - w * 0.22, cy - h * 0.07, w * 0.19, h * 0.07);
    ctx.strokeRect(cx + w * 0.03, cy - h * 0.07, w * 0.19, h * 0.07);
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.03, cy - h * 0.035);
    ctx.lineTo(cx + w * 0.03, cy - h * 0.035);
    ctx.stroke();
  } else if (effect === 'sparkles') {
    ctx.font = `${Math.round(w * 0.1)}px serif`;
    ctx.fillText('✨', cx - w * 0.25, cy - h * 0.16 + bob);
    ctx.fillText('✨', cx + w * 0.26, cy - h * 0.12 - bob);
    ctx.fillText('🌟', cx, cy - h * 0.25 + bob * 0.8);
    ctx.fillText('💫', cx + w * 0.22, cy + h * 0.12 + bob);
  } else if (effect === 'cat') {
    ctx.font = `${Math.round(w * 0.2)}px serif`;
    ctx.fillText('🐱', cx, cy - h * 0.2 + bob);
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.lineWidth = 3;
    [-1, 1].forEach((dir) => {
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + dir * w * 0.08, cy + h * 0.05 + i * 10);
        ctx.lineTo(cx + dir * w * 0.26, cy + h * 0.03 + i * 16);
        ctx.stroke();
      }
    });
  } else if (effect === 'alien') {
    ctx.font = `${Math.round(w * 0.24)}px serif`;
    ctx.fillText('👽', cx, cy - h * 0.02 + bob);
    ctx.font = `${Math.round(w * 0.09)}px serif`;
    ctx.fillText('🛸', cx + w * 0.26, cy - h * 0.22 - bob);
  }

  ctx.restore();
}

function getCanvasCssFilter(filterId: VideoFilterId, beautify: boolean): string {
  const map: Record<VideoFilterId, string> = {
    none: 'none',
    vivid: 'brightness(1.12) saturate(1.75) contrast(1.15)',
    purple: 'brightness(1.1) saturate(1.5) contrast(1.1) hue-rotate(255deg)',
    warm: 'sepia(0.25) saturate(1.45) contrast(1.05) brightness(1.14)',
    noir: 'grayscale(1) contrast(1.2) brightness(1.08)',
    sunset: 'sepia(0.3) saturate(1.55) hue-rotate(-15deg) brightness(1.14)',
    cool: 'saturate(1.25) contrast(1.05) hue-rotate(185deg) brightness(1.14)',
    vintage: 'sepia(0.4) contrast(0.95) brightness(1.14) saturate(0.95)',
    cinematic: 'contrast(1.2) saturate(1.15) brightness(1.08) hue-rotate(-10deg)',
    neon: 'brightness(1.12) saturate(2) contrast(1.2) hue-rotate(290deg)',
    rose: 'sepia(0.2) saturate(1.45) hue-rotate(325deg) brightness(1.14)',
    emerald: 'brightness(1.12) saturate(1.4) contrast(1.1) hue-rotate(85deg)',
    fade: 'contrast(0.95) brightness(1.18) saturate(0.85)',
    dramatic: 'contrast(1.4) saturate(1.1) brightness(1.06)',
    silver: 'grayscale(1) contrast(1.1) brightness(1.16)',
    cyber: 'brightness(1.12) saturate(1.75) contrast(1.15) hue-rotate(150deg)',
    peach: 'sepia(0.16) brightness(1.18) saturate(1.3) hue-rotate(-8deg)',
    mocha: 'sepia(0.45) contrast(1.05) brightness(1.1) saturate(1.1)',
    hdr: 'contrast(1.25) saturate(1.35) brightness(1.14)',
    dream: 'brightness(1.2) saturate(1.25) contrast(0.95) blur(0.4px)',
  };
  const base = map[filterId] || 'none';
  if (!beautify) return base;
  return base === 'none'
    ? 'brightness(1.06) contrast(1.03) saturate(1.06)'
    : `${base} brightness(1.06) contrast(1.03) saturate(1.06)`;
}

function playCountdownBeep(high = false) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = high ? 880 : 580;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.13);
  } catch {
    // Ignore audio errors
  }
}

export const CameraRecordScreen: React.FC<CameraRecordScreenProps> = ({
  onClose,
  onCaptureComplete,
  onOpenGoLive,
  duetSourceVideo,
  dataSaver = true,
  initialTray = 'none',
}) => {
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [flashOn, setFlashOn] = useState(false);
  const [flashPulse, setFlashPulse] = useState(false);
  const [timerOption, setTimerOption] = useState<0 | 3 | 10>(0);
  const [countdownLeft, setCountdownLeft] = useState<number | null>(null);
  const [speed, setSpeed] = useState<number>(1);
  const [selectedFilter, setSelectedFilter] = useState<VideoFilterId>('none');
  const [beautifyOn, setBeautifyOn] = useState(false);
  const [faceEffect, setFaceEffect] = useState<FaceEffectId>('none');
  const [lengthMode, setLengthMode] = useState<LengthMode>('15s');
  const [selectedSound, setSelectedSound] = useState<SoundTrack | null>(null);
  const [soundVolume, setSoundVolume] = useState<number>(85);
  const [originalVolume, setOriginalVolume] = useState<number>(100);
  const [soundStartSec, setSoundStartSec] = useState<number>(0);
  const [overlays, setOverlays] = useState<MediaOverlayItem[]>([]);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);

  // Panels
  const [activeTray, setActiveTray] = useState<'none' | 'speed' | 'filters' | 'effects' | 'sounds' | 'overlay'>(initialTray);
  const [soundSearch, setSoundSearch] = useState('');
  const [playingSoundId, setPlayingSoundId] = useState<string | null>(null);

  // Camera & Recording
  const [cameraReady, setCameraReady] = useState(false);
  const [needsPlayTap, setNeedsPlayTap] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const duetVideoRef = useRef<HTMLVideoElement | null>(null);
  const duetImgRef = useRef<HTMLImageElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasStreamRef = useRef<MediaStream | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const canvasRafRef = useRef<number | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraVideoInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCameraPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const activeRequestIdRef = useRef(0);

  const maxSeconds = LENGTH_OPTIONS.find((o) => o.id === lengthMode)?.seconds || 15;

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      activeRequestIdRef.current += 1;
      soundEngine.stop();
      if (countdownTimerRef.current !== null) window.clearInterval(countdownTimerRef.current);
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      if (canvasRafRef.current !== null) cancelAnimationFrame(canvasRafRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.onerror = null;
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore recorder stop errors during unmount
        }
      }
      canvasStreamRef.current?.getTracks().forEach((t) => t.stop());
      canvasStreamRef.current = null;
      if (canvasElRef.current) {
        canvasElRef.current.width = 0;
        canvasElRef.current.height = 0;
        canvasElRef.current = null;
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  const attachStreamToVideo = async (stream: MediaStream) => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    if (videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
    }
    videoEl.defaultMuted = true;
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.setAttribute('playsinline', '');
    videoEl.setAttribute('webkit-playsinline', '');
    videoEl.setAttribute('muted', '');
    try {
      if (videoEl.paused) {
        await videoEl.play();
      }
      setNeedsPlayTap(false);
    } catch {
      setNeedsPlayTap(true);
    }
  };

  const startCameraStream = async (targetFacing: 'user' | 'environment') => {
    const reqId = ++activeRequestIdRef.current;
    setCameraReady(false);
    setNeedsPlayTap(false);
    setCameraError(null);

    // Stop any previous stream before opening a fresh one so hardware releases cleanly
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Live browser camera requires HTTPS or camera support. Use Device Camera or Upload below.'
      );
      return;
    }

    // Capture crisp 720p @ 30fps HD video so Android WebView/camera HAL stays smooth without freezing.
    const highAudio: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };
    const attempts: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: highAudio,
      },
      {
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 854 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
        audio: highAudio,
      },
      {
        video: {
          facingMode: { ideal: targetFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: true,
      },
      {
        video: { facingMode: { ideal: targetFacing } },
        audio: false,
      },
      {
        video: true,
        audio: false,
      },
    ];

    let acquiredStream: MediaStream | null = null;
    let lastError: unknown = null;

    for (const constraints of attempts) {
      if (reqId !== activeRequestIdRef.current) return;
      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia(constraints);
        break;
      } catch (err) {
        lastError = err;
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
          break;
        }
      }
    }

    if (reqId !== activeRequestIdRef.current) {
      acquiredStream?.getTracks().forEach((t) => t.stop());
      return;
    }

    if (!acquiredStream) {
      const errName = lastError instanceof DOMException ? lastError.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setCameraError(
          'Camera permission is blocked by your browser or iframe. Click the lock/camera icon in your browser bar to Allow Camera, then tap Retry Camera — or use Open Device Camera below.'
        );
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError(
          'No webcam or camera device was detected on this device. Use Open Device Camera or Upload below.'
        );
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError(
          'Your camera is currently in use by another app or tab. Close it and tap Retry Camera.'
        );
      } else {
        setCameraError(
          'Could not start live camera preview in this browser. Tap Retry Camera, or use Open Device Camera / Upload below.'
        );
      }
      setCameraReady(false);
      return;
    }

    // Request continuous autofocus, auto-exposure, and auto-white-balance when supported for sharper video
    const primaryTrack = acquiredStream.getVideoTracks()[0];
    if (primaryTrack && typeof primaryTrack.applyConstraints === 'function') {
      try {
        const caps = (primaryTrack.getCapabilities?.() || {}) as Record<string, unknown>;
        const advanced: Record<string, unknown> = {};
        if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
          advanced.focusMode = 'continuous';
        }
        if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
          advanced.exposureMode = 'continuous';
        }
        if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('continuous')) {
          advanced.whiteBalanceMode = 'continuous';
        }
        if (Object.keys(advanced).length > 0) {
          await primaryTrack.applyConstraints({
            advanced: [advanced as MediaTrackConstraintSet],
          });
        }
      } catch {
        // Ignore unsupported camera hardware constraints cleanly
      }
    }

    streamRef.current = acquiredStream;
    await attachStreamToVideo(acquiredStream);
    setCameraReady(true);
    setCameraError(null);
  };

  // Initialize HD Camera Stream when facing mode changes
  useEffect(() => {
    startCameraStream(facingMode);
    return () => {
      activeRequestIdRef.current += 1;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facingMode]);

  // Keep srcObject bound if video element updates
  useEffect(() => {
    if (cameraReady && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        attachStreamToVideo(streamRef.current);
      }
    }
  }, [cameraReady]);

  // Hardware torch support for Flash On/Off
  useEffect(() => {
    const videoTrack = streamRef.current?.getVideoTracks()[0];
    if (!videoTrack || typeof videoTrack.applyConstraints !== 'function') return;
    const caps = videoTrack.getCapabilities ? (videoTrack.getCapabilities() as { torch?: boolean }) : {};
    if (caps.torch) {
      videoTrack
        .applyConstraints({ advanced: [{ torch: flashOn } as MediaTrackConstraintSet] })
        .catch(() => {});
    }
  }, [flashOn, cameraReady]);

  const stopAllTimersAndRecording = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (canvasRafRef.current !== null) {
      cancelAnimationFrame(canvasRafRef.current);
      canvasRafRef.current = null;
    }
    if (canvasStreamRef.current) {
      canvasStreamRef.current.getTracks().forEach((t) => t.stop());
      canvasStreamRef.current = null;
    }
    if (canvasElRef.current) {
      canvasElRef.current.width = 0;
      canvasElRef.current.height = 0;
      canvasElRef.current = null;
    }
  };

  const snapPhoto = () => {
    const videoEl = videoRef.current;
    if (!videoEl || !cameraReady) {
      setCameraError('Camera is not ready yet. Allow camera access or tap Upload.');
      return;
    }
    if (flashOn) {
      setFlashPulse(true);
      setTimeout(() => setFlashPulse(false), 260);
    }

    const rawW = videoEl.videoWidth || 1080;
    const rawH = videoEl.videoHeight || 1920;
    const maxDim = 1920;
    const scaleDown = Math.min(1, maxDim / Math.max(rawW, rawH));
    const w = Math.round(rawW * scaleDown);
    const h = Math.round(rawH * scaleDown);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (duetSourceVideo) {
      const halfW = Math.floor(w / 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, halfW, h);
      ctx.clip();
      ctx.filter = getCanvasCssFilter(selectedFilter, beautifyOn);
      if (facingMode === 'user') {
        ctx.translate(halfW, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(videoEl, 0, 0, halfW, h);
      } else {
        ctx.drawImage(videoEl, 0, 0, halfW, h);
      }
      ctx.restore();

      const duetMedia = duetSourceVideo.video.isVideoFile
        ? duetVideoRef.current
        : duetImgRef.current;
      if (duetMedia) {
        try {
          ctx.drawImage(duetMedia, halfW, 0, w - halfW, h);
        } catch {
          ctx.fillStyle = '#18181b';
          ctx.fillRect(halfW, 0, w - halfW, h);
        }
      }
    } else {
      ctx.save();
      ctx.filter = getCanvasCssFilter(selectedFilter, beautifyOn);
      if (facingMode === 'user') {
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(videoEl, 0, 0, w, h);
      ctx.restore();
    }

    drawFaceEffectOnCanvas(ctx, faceEffect, duetSourceVideo ? Math.floor(w / 2) : w, h, 0);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const photoFile = new File([blob], `spark-photo-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        const url = URL.createObjectURL(photoFile);
        soundEngine.stop();
        setPlayingSoundId(null);
        onCaptureComplete({
          mediaUrl: url,
          sourceFile: photoFile,
          isVideoFile: false,
          filterId: selectedFilter,
          soundId: selectedSound?.id,
          soundName: selectedSound ? `${selectedSound.title} - ${selectedSound.artist}` : undefined,
          soundPreviewUrl: selectedSound?.previewUrl,
          soundDurationSec: selectedSound?.durationSec,
          soundTrack: selectedSound || undefined,
          soundVolume,
          originalVolume,
          soundStartSec,
          playbackRate: 1,
          qualityLabel: '1080p Full HD',
          overlays,
          duetFromCreatorHandle: duetSourceVideo?.creatorHandle,
        });
      },
      'image/jpeg',
      0.92
    );
  };

  const beginActualRecording = () => {
    const rawStream = streamRef.current;
    const videoEl = videoRef.current;
    if (!rawStream || !videoEl) {
      setCameraError('Camera stream unavailable. Please allow camera access or upload a video.');
      return;
    }

    const activeVideoTrack = rawStream.getVideoTracks()[0];
    if (!activeVideoTrack || activeVideoTrack.readyState !== 'live') {
      setCameraError('Camera stream stopped. Tap Retry Camera to reopen your camera.');
      setCameraReady(false);
      return;
    }

    recordedChunksRef.current = [];
    setRecordSeconds(0);
    setCameraError(null);
    setActiveTray('none');

    if (selectedSound) {
      soundEngine.playLoop(selectedSound, {
        volume: soundVolume / 100,
        startSec: soundStartSec,
        loop: true,
        enableCapture: false,
      });
    }
    if (duetVideoRef.current) {
      duetVideoRef.current.currentTime = 0;
      duetVideoRef.current.play().catch(() => {});
    }

    // Record the hardware camera stream directly unless visual effects/filters/duet must be baked in.
    // Avoiding JS Canvas2D readback for standard front/back camera video prevents WebView freezes & frame drops.
    let streamToRecord: MediaStream = rawStream;
    const needsCssFilterBake = beautifyOn || selectedFilter !== 'none';
    const shouldComposite =
      typeof HTMLCanvasElement.prototype.captureStream === 'function' &&
      (Boolean(duetSourceVideo) || faceEffect !== 'none' || needsCssFilterBake);

    let usedCompositing = false;
    if (shouldComposite) {
      try {
        const rawW = videoEl.videoWidth || 720;
        const rawH = videoEl.videoHeight || 1280;
        const shortSide = Math.min(rawW, rawH);
        const capScale = shortSide > 720 ? 720 / shortSide : 1;
        const vw = Math.max(2, Math.round((rawW * capScale) / 2) * 2);
        const vh = Math.max(2, Math.round((rawH * capScale) / 2) * 2);
        const canvas = document.createElement('canvas');
        canvas.width = vw;
        canvas.height = vh;
        const ctx =
          canvas.getContext('2d', { alpha: false, desynchronized: true }) ||
          canvas.getContext('2d');
        if (ctx) {
          canvasElRef.current = canvas;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'medium';
          const filterCss = needsCssFilterBake
            ? getCanvasCssFilter(selectedFilter, beautifyOn)
            : '';
          let tick = 0;
          let lastDrawAt = 0;
          const renderFrame = (now = performance.now()) => {
            canvasRafRef.current = requestAnimationFrame(renderFrame);
            if (now - lastDrawAt < 30 || videoEl.readyState < 2) return;
            lastDrawAt = now;
            tick += 1;
            if (duetSourceVideo) {
              const halfW = Math.floor(vw / 2);
              ctx.save();
              ctx.beginPath();
              ctx.rect(0, 0, halfW, vh);
              ctx.clip();
              if (filterCss) ctx.filter = filterCss;
              if (facingMode === 'user') {
                ctx.translate(halfW, 0);
                ctx.scale(-1, 1);
                ctx.drawImage(videoEl, 0, 0, halfW, vh);
              } else {
                ctx.drawImage(videoEl, 0, 0, halfW, vh);
              }
              ctx.restore();

              const duetMedia = duetSourceVideo.video.isVideoFile
                ? duetVideoRef.current
                : duetImgRef.current;
              if (duetMedia) {
                try {
                  ctx.drawImage(duetMedia, halfW, 0, vw - halfW, vh);
                } catch {
                  ctx.fillStyle = '#18181b';
                  ctx.fillRect(halfW, 0, vw - halfW, vh);
                }
              }
              drawFaceEffectOnCanvas(ctx, faceEffect, halfW, vh, tick);
            } else {
              ctx.save();
              if (filterCss) ctx.filter = filterCss;
              if (facingMode === 'user') {
                ctx.translate(vw, 0);
                ctx.scale(-1, 1);
              }
              ctx.drawImage(videoEl, 0, 0, vw, vh);
              ctx.restore();
              drawFaceEffectOnCanvas(ctx, faceEffect, vw, vh, tick);
            }
          };
          renderFrame();
          const canvasStream = canvas.captureStream(30);
          canvasStreamRef.current = canvasStream;
          const audioTracks = rawStream.getAudioTracks().filter((t) => t.readyState === 'live');
          streamToRecord = new MediaStream([
            ...canvasStream.getVideoTracks(),
            ...audioTracks,
          ]);
          usedCompositing = true;
        }
      } catch {
        stopAllTimersAndRecording();
        streamToRecord = rawStream;
      }
    }

    try {
      // Prefer hardware-friendly VP8/H264 WebM on Android & Chrome; iOS Safari falls back automatically to MP4.
      const preferredTypes = [
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=h264,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm',
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4',
      ];
      const supportedMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t))
          : undefined;

      const createRecorder = (targetStream: MediaStream, mime?: string): MediaRecorder => {
        const videoBitsPerSecond = dataSaver ? 2_500_000 : 3_500_000;
        try {
          return new MediaRecorder(targetStream, {
            ...(mime ? { mimeType: mime } : {}),
            videoBitsPerSecond,
            audioBitsPerSecond: 128_000,
          });
        } catch {
          return mime
            ? new MediaRecorder(targetStream, { mimeType: mime })
            : new MediaRecorder(targetStream);
        }
      };

      let recorder: MediaRecorder;
      try {
        recorder = createRecorder(streamToRecord, supportedMime);
      } catch {
        const videoOnlyStream = new MediaStream(streamToRecord.getVideoTracks());
        const videoOnlyMime =
          typeof MediaRecorder.isTypeSupported === 'function'
            ? ['video/webm;codecs=vp8', 'video/webm;codecs=h264', 'video/webm', 'video/mp4'].find(
                (t) => MediaRecorder.isTypeSupported(t)
              )
            : undefined;
        recorder = createRecorder(videoOnlyStream, videoOnlyMime);
      }

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };

      recorder.onerror = () => {
        stopAllTimersAndRecording();
        soundEngine.stop();
        setPlayingSoundId(null);
        setIsRecording(false);
        recordedChunksRef.current = [];
        setCameraError('Recording interrupted on this device. Please try again.');
      };

      recorder.onstop = () => {
        stopAllTimersAndRecording();
        soundEngine.stop();
        setPlayingSoundId(null);
        setIsRecording(false);
        const mimeType =
          recorder.mimeType ||
          recordedChunksRef.current.find((c) => c.type)?.type ||
          supportedMime ||
          'video/webm';
        const blob = new Blob(recordedChunksRef.current, { type: mimeType });
        recordedChunksRef.current = [];
        if (blob.size < 1024) {
          setCameraError('Recording did not capture playable video. Please record a bit longer and try again.');
          return;
        }
        const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
        const videoFile = new File([blob], `spark-camera-${Date.now()}.${ext}`, {
          type: mimeType,
        });
        const url = URL.createObjectURL(videoFile);
        const minSide = Math.min(videoEl.videoWidth || 720, videoEl.videoHeight || 1280);
        onCaptureComplete({
          mediaUrl: url,
          sourceFile: videoFile,
          isVideoFile: true,
          filterId: usedCompositing ? 'none' : selectedFilter,
          soundId: selectedSound?.id,
          soundName: selectedSound ? `${selectedSound.title} - ${selectedSound.artist}` : undefined,
          soundPreviewUrl: selectedSound?.previewUrl,
          soundDurationSec: selectedSound?.durationSec,
          soundTrack: selectedSound || undefined,
          soundVolume,
          originalVolume,
          soundStartSec,
          playbackRate: speed,
          qualityLabel: minSide >= 1080 ? '1080p Full HD' : '720p HD',
          overlays,
          duetFromCreatorHandle: duetSourceVideo?.creatorHandle,
        });
      };

      mediaRecorderRef.current = recorder;
      recorder.start(1000);
      setIsRecording(true);

      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= maxSeconds) {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
              mediaRecorderRef.current.stop();
            }
          }
          return next;
        });
      }, 1000);
    } catch {
      stopAllTimersAndRecording();
      soundEngine.stop();
      setIsRecording(false);
      setCameraError('Recording failed in this browser. Try uploading a video from Gallery.');
    }
  };

  const handleBigCirclePress = () => {
    if (countdownLeft !== null) {
      if (countdownTimerRef.current !== null) window.clearInterval(countdownTimerRef.current);
      setCountdownLeft(null);
      return;
    }

    if (isRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    if (timerOption > 0) {
      let remaining = timerOption;
      setCountdownLeft(remaining);
      playCountdownBeep(false);
      countdownTimerRef.current = window.setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          if (countdownTimerRef.current !== null) {
            window.clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = null;
          }
          setCountdownLeft(null);
          playCountdownBeep(true);
          if (lengthMode === 'photo') {
            snapPhoto();
          } else {
            beginActualRecording();
          }
        } else {
          setCountdownLeft(remaining);
          playCountdownBeep(false);
        }
      }, 1000);
      return;
    }

    if (lengthMode === 'photo') {
      snapPhoto();
    } else {
      beginActualRecording();
    }
  };

  const handleGalleryUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const detectedVideo =
      file.type.startsWith('video/') ||
      /\.(mp4|mov|webm|m4v|3gp|mkv|avi|ogg)$/i.test(file.name);

    const finalizeCapture = (durSec?: number) => {
      soundEngine.stop();
      setPlayingSoundId(null);
      const needsAutoCut = Boolean(durSec && durSec > 360);
      onCaptureComplete({
        mediaUrl: url,
        sourceFile: file,
        isVideoFile: detectedVideo,
        filterId: selectedFilter,
        soundId: selectedSound?.id,
        soundName: selectedSound ? `${selectedSound.title} - ${selectedSound.artist}` : undefined,
        soundPreviewUrl: selectedSound?.previewUrl,
        soundDurationSec: selectedSound?.durationSec,
        soundTrack: selectedSound || undefined,
        soundVolume,
        originalVolume,
        soundStartSec,
        playbackRate: speed,
        qualityLabel: '1080p HD',
        overlays,
        duetFromCreatorHandle: duetSourceVideo?.creatorHandle,
        ...(needsAutoCut
          ? {
              trimStartSec: 0,
              trimEndSec: 360,
              originalDurationSec: durSec,
            }
          : {}),
      });
    };

    if (!detectedVideo) {
      finalizeCapture();
      return;
    }

    // Auto-cut videos longer than 6 minutes (360 seconds) to the 360s limit
    let settled = false;
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    const done = (dur?: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      probe.src = '';
      finalizeCapture(dur);
    };
    const timer = window.setTimeout(() => done(), 2500);
    probe.onloadedmetadata = () => {
      const dur = probe.duration;
      done(Number.isFinite(dur) && dur > 0 ? dur : undefined);
    };
    probe.onerror = () => done();
    probe.src = url;
  };

  const filteredSounds = TRENDING_SOUNDS.filter(
    (s) =>
      s.title.toLowerCase().includes(soundSearch.toLowerCase()) ||
      s.artist.toLowerCase().includes(soundSearch.toLowerCase())
  );
  const progressPct = maxSeconds > 0 ? Math.min(100, (recordSeconds / maxSeconds) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center">
      <div className="relative h-full w-full lg:max-w-[460px] lg:h-[calc(100dvh-24px)] lg:rounded-3xl overflow-hidden bg-zinc-950 lg:border lg:border-zinc-800 flex flex-col">
        {/* Live Camera Video Surface (or Split-Screen Duet Stage) */}
        <div
          className={`absolute inset-0 ${
            duetSourceVideo ? 'grid grid-cols-2 bg-black' : ''
          }`}
        >
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            onLoadedMetadata={(e) => {
              e.currentTarget.muted = true;
              if (e.currentTarget.paused) {
                e.currentTarget.play().catch(() => setNeedsPlayTap(true));
              }
            }}
            onPlaying={() => {
              setNeedsPlayTap(false);
              setCameraReady(true);
            }}
            style={{ filter: getCanvasCssFilter(selectedFilter, beautifyOn) }}
            className={`${
              duetSourceVideo ? 'h-full w-full' : 'absolute inset-0 h-full w-full'
            } object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''}`}
          />

          {duetSourceVideo && (
            <div className="relative h-full w-full border-l border-white/25 bg-zinc-900 overflow-hidden">
              {duetSourceVideo.video.isVideoFile ? (
                <video
                  ref={duetVideoRef}
                  src={duetSourceVideo.video.mediaUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : (
                <img
                  ref={duetImgRef}
                  src={duetSourceVideo.video.mediaUrl}
                  alt={duetSourceVideo.video.title}
                  className="h-full w-full object-cover animate-video-motion"
                  referrerPolicy="no-referrer"
                />
              )}
              <div className="absolute top-14 right-2 px-2 py-0.5 rounded bg-black/70 text-[10px] font-bold text-white">
                Duet · {duetSourceVideo.creatorHandle}
              </div>
            </div>
          )}
        </div>

        {/* Soft Beautify Skin-Glow Layer (crisp, no blur) */}
        {cameraReady && beautifyOn && (
          <div className="absolute inset-0 pointer-events-none bg-rose-100/5" />
        )}

        {/* Screen Ring-Light Flash Overlay when Flash is On */}
        {flashOn && facingMode === 'user' && (
          <div
            className={`absolute inset-0 pointer-events-none transition-opacity duration-150 ${
              flashPulse
                ? 'bg-white/90'
                : 'border-[10px] border-white/60 shadow-[inset_0_0_80px_rgba(255,255,255,0.45)]'
            }`}
          />
        )}

        {/* Live Funny Face Effect Preview Overlay */}
        {cameraReady && faceEffect !== 'none' && (
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="relative -translate-y-12 flex flex-col items-center">
              {faceEffect === 'crown' && <span className="text-7xl -mt-20 animate-bounce">👑</span>}
              {faceEffect === 'shades' && <span className="text-7xl">🕶️</span>}
              {faceEffect === 'bunny' && (
                <div className="flex flex-col items-center">
                  <span className="text-7xl -mt-20">🐰</span>
                  <div className="flex gap-16 mt-4">
                    <span className="text-3xl">🌸</span>
                    <span className="text-3xl">🌸</span>
                  </div>
                </div>
              )}
              {faceEffect === 'hearts' && (
                <div className="flex flex-col items-center gap-2">
                  <div className="flex gap-16">
                    <span className="text-3xl animate-pulse">💕</span>
                    <span className="text-3xl animate-pulse">💕</span>
                  </div>
                  <div className="flex gap-8">
                    <span className="text-4xl">❤️</span>
                    <span className="text-4xl">❤️</span>
                  </div>
                </div>
              )}
              {faceEffect === 'neon' && (
                <div className="flex items-center gap-2">
                  <div className="w-14 h-7 rounded-md border-2 border-[#A78BFA] bg-[#7C3AED]/20 shadow-[0_0_20px_#7C3AED]" />
                  <div className="w-3 h-0.5 bg-[#A78BFA]" />
                  <div className="w-14 h-7 rounded-md border-2 border-[#A78BFA] bg-[#7C3AED]/20 shadow-[0_0_20px_#7C3AED]" />
                </div>
              )}
              {faceEffect === 'sparkles' && (
                <div className="flex flex-col items-center gap-4 -mt-12">
                  <span className="text-5xl animate-pulse">🌟</span>
                  <div className="flex gap-24">
                    <span className="text-4xl">✨</span>
                    <span className="text-4xl">✨</span>
                  </div>
                </div>
              )}
              {faceEffect === 'cat' && (
                <div className="flex flex-col items-center">
                  <span className="text-7xl -mt-20">🐱</span>
                  <span className="text-xs font-bold text-white/90 tracking-widest mt-6">
                    ══ 🐾 ══
                  </span>
                </div>
              )}
              {faceEffect === 'alien' && (
                <div className="flex flex-col items-center">
                  <span className="text-4xl -mt-20 ml-24">🛸</span>
                  <span className="text-7xl mt-4">👽</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tap to start video preview if browser autoplay blocked stream */}
        {cameraReady && needsPlayTap && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50">
            <button
              type="button"
              onClick={() => {
                if (videoRef.current) {
                  videoRef.current.muted = true;
                  videoRef.current
                    .play()
                    .then(() => setNeedsPlayTap(false))
                    .catch(() => {});
                }
              }}
              className="px-5 py-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold shadow-xl flex items-center gap-2"
            >
              <Play className="h-4 w-4 fill-white" />
              Tap to Start Camera Preview
            </button>
          </div>
        )}

        {/* Camera Loading / Permission / Native Fallback State */}
        {!cameraReady && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center space-y-3 bg-zinc-950/95">
            <Camera className="h-10 w-10 text-[#A78BFA]" />
            <p className="text-sm font-bold text-white">
              {cameraError ? 'Camera Access Needed' : 'Opening Camera...'}
            </p>
            <p className="text-xs text-zinc-400 max-w-xs leading-relaxed">
              {cameraError || 'Allow camera and microphone permissions to see yourself and record.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => startCameraStream(facingMode)}
                className="px-4 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-xs font-bold text-white"
              >
                {cameraError ? 'Retry Camera' : 'Enable Camera'}
              </button>
              <button
                type="button"
                onClick={() =>
                  lengthMode === 'photo'
                    ? nativeCameraPhotoInputRef.current?.click()
                    : nativeCameraVideoInputRef.current?.click()
                }
                className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/15 text-xs font-semibold text-white"
              >
                Open Device Camera
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-200"
              >
                Upload from Gallery
              </button>
            </div>
          </div>
        )}

        {/* Interactive Photo / Video / Text Overlays */}
        <InteractiveOverlayStage
          overlays={overlays}
          selectedId={selectedOverlayId}
          isEditing={activeTray === 'overlay'}
          onSelect={(id) => {
            setSelectedOverlayId(id);
            setActiveTray('overlay');
          }}
          onChange={setOverlays}
        />

        {/* Countdown Overlay (3s / 10s Timer) */}
        {countdownLeft !== null && (
          <div className="absolute inset-0 z-40 bg-black/45 flex flex-col items-center justify-center pointer-events-none">
            <span className="font-display text-8xl font-extrabold text-white drop-shadow-2xl animate-pulse">
              {countdownLeft}
            </span>
            <p className="text-xs font-semibold text-zinc-200 mt-2">Get ready...</p>
          </div>
        )}

        {/* Top Bar: X Close + Sounds Button */}
        <div className="relative z-30 flex items-center justify-between px-4 pt-4">
          <button
            type="button"
            onClick={() => {
              soundEngine.stop();
              onClose();
            }}
            aria-label="Close camera"
            className="h-10 w-10 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/80"
          >
            <X className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={isRecording}
            onClick={() => setActiveTray((t) => (t === 'sounds' ? 'none' : 'sounds'))}
            className="min-h-[40px] px-4 rounded-xl bg-black/65 backdrop-blur-md border border-white/20 flex items-center gap-2 text-xs font-bold text-white hover:border-[#8000FF] disabled:opacity-50 max-w-[230px]"
          >
            <Music2 className="h-4 w-4 text-[#A78BFA] shrink-0" />
            <span className="truncate">
              {selectedSound ? `Now using: ${selectedSound.title} - ${selectedSound.artist}` : 'Add Music / Sounds'}
            </span>
          </button>

          <div className="w-16 flex justify-end">
            {isRecording && (
              <span className="px-2 py-1 rounded-lg bg-red-600 text-white text-[11px] font-mono font-bold tabular-nums">
                {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')}
              </span>
            )}
          </div>
        </div>

        {/* Recording Progress Bar */}
        {isRecording && (
          <div className="relative z-30 mx-4 mt-2.5 h-1.5 rounded-full bg-white/20 overflow-hidden">
            <div
              style={{ width: `${progressPct}%` }}
              className="h-full bg-[#7C3AED] transition-all duration-300"
            />
          </div>
        )}

        {/* Right Side Action Rail */}
        <div className="relative z-30 flex-1 flex justify-end items-start pr-3 pt-3 pointer-events-none">
          <div className="pointer-events-auto flex flex-col items-center gap-2.5">
            {/* Flip */}
            <button
              type="button"
              disabled={isRecording}
              onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
              className="flex flex-col items-center gap-0.5 disabled:opacity-40"
            >
              <div className="h-9 w-9 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center text-white">
                <RefreshCw className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">Flip</span>
            </button>

            {/* Flash */}
            <button
              type="button"
              onClick={() => setFlashOn((f) => !f)}
              className="flex flex-col items-center gap-0.5"
            >
              <div
                className={`h-9 w-9 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                  flashOn
                    ? 'bg-amber-400 border-amber-200 text-black'
                    : 'bg-black/55 border-white/15 text-white'
                }`}
              >
                {flashOn ? <Zap className="h-4 w-4" /> : <ZapOff className="h-4 w-4" />}
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">
                {flashOn ? 'Flash On' : 'Flash'}
              </span>
            </button>

            {/* Timer 3s / 10s */}
            <button
              type="button"
              disabled={isRecording}
              onClick={() =>
                setTimerOption((t) => (t === 0 ? 3 : t === 3 ? 10 : 0))
              }
              className="flex flex-col items-center gap-0.5 disabled:opacity-40"
            >
              <div
                className={`h-9 w-9 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                  timerOption > 0
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/55 border-white/15 text-white'
                }`}
              >
                <Clock className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">
                {timerOption > 0 ? `${timerOption}s` : 'Timer'}
              </span>
            </button>

            {/* Speed */}
            <button
              type="button"
              disabled={isRecording}
              onClick={() => setActiveTray((t) => (t === 'speed' ? 'none' : 'speed'))}
              className="flex flex-col items-center gap-0.5 disabled:opacity-40"
            >
              <div
                className={`h-9 w-9 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                  speed !== 1 || activeTray === 'speed'
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/55 border-white/15 text-white'
                }`}
              >
                <Gauge className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">
                {speed === 1 ? 'Speed' : `${speed}x`}
              </span>
            </button>

            {/* Filters */}
            <button
              type="button"
              disabled={isRecording}
              onClick={() => setActiveTray((t) => (t === 'filters' ? 'none' : 'filters'))}
              className="flex flex-col items-center gap-0.5 disabled:opacity-40"
            >
              <div
                className={`h-9 w-9 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                  selectedFilter !== 'none' || activeTray === 'filters'
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/55 border-white/15 text-white'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">Filters</span>
            </button>

            {/* Beautify */}
            <button
              type="button"
              onClick={() => setBeautifyOn((b) => !b)}
              className="flex flex-col items-center gap-0.5"
            >
              <div
                className={`h-9 w-9 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                  beautifyOn
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/55 border-white/15 text-white'
                }`}
              >
                <Sparkles className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">
                {beautifyOn ? 'Smooth On' : 'Beautify'}
              </span>
            </button>

            {/* Overlay */}
            <button
              type="button"
              disabled={isRecording}
              onClick={() => setActiveTray((t) => (t === 'overlay' ? 'none' : 'overlay'))}
              className="flex flex-col items-center gap-0.5 disabled:opacity-40"
            >
              <div
                className={`h-9 w-9 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                  overlays.length > 0 || activeTray === 'overlay'
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/55 border-white/15 text-white'
                }`}
              >
                <Layers className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">Overlay</span>
            </button>
          </div>
        </div>

        {/* Active Interactive Tray Above Bottom Bar */}
        {activeTray === 'overlay' && (
          <OverlayControlPanel
            overlays={overlays}
            selectedId={selectedOverlayId}
            onSelect={setSelectedOverlayId}
            onChange={setOverlays}
            onClose={() => setActiveTray('none')}
          />
        )}

        {activeTray === 'speed' && (
          <div className="relative z-30 mx-4 mb-3 p-2 rounded-2xl bg-black/75 backdrop-blur-md border border-white/15 grid grid-cols-5 gap-1">
            {SPEED_OPTIONS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSpeed(sp)}
                className={`py-2 rounded-xl text-xs font-bold transition-colors ${
                  speed === sp ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>
        )}

        {activeTray === 'filters' && (
          <div className="relative z-30 mx-4 mb-3 p-2.5 rounded-2xl bg-black/80 backdrop-blur-md border border-white/15">
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {VIDEO_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSelectedFilter(f.id)}
                  className={`shrink-0 px-3 py-2 rounded-xl border text-[11px] font-semibold transition-colors ${
                    selectedFilter === f.id
                      ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTray === 'effects' && (
          <div className="relative z-30 mx-4 mb-3 p-2.5 rounded-2xl bg-black/80 backdrop-blur-md border border-white/15">
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {FACE_EFFECTS.map((ef) => (
                <button
                  key={ef.id}
                  type="button"
                  onClick={() => setFaceEffect(ef.id)}
                  className={`shrink-0 w-16 py-2 rounded-xl border flex flex-col items-center gap-1 transition-colors ${
                    faceEffect === ef.id
                      ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-300'
                  }`}
                >
                  <span className="text-xl leading-none">{ef.emoji}</span>
                  <span className="text-[10px] font-semibold">{ef.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTray === 'sounds' && (
          <div className="absolute inset-x-0 bottom-0 top-14 z-40 rounded-t-3xl overflow-hidden border-t border-zinc-800">
            <MusicPickerPanel
              selectedSound={selectedSound}
              soundVolume={soundVolume}
              originalVolume={originalVolume}
              soundStartSec={soundStartSec}
              videoDurationSec={maxSeconds}
              onSelectSound={setSelectedSound}
              onChangeSoundVolume={setSoundVolume}
              onChangeOriginalVolume={setOriginalVolume}
              onChangeSoundStartSec={setSoundStartSec}
              onClose={() => setActiveTray('none')}
            />
          </div>
        )}

        {/* Bottom Camera Controls: Duration Strip + Effects / Record Circle / Upload */}
        <div className="relative z-30 pb-6 pt-3 px-5 bg-gradient-to-t from-black/85 via-black/45 to-transparent space-y-4">
          {/* Duration / Photo / LIVE Strip */}
          <div className="flex items-center justify-center gap-3">
            {LENGTH_OPTIONS.map((opt) => {
              const active = lengthMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isRecording}
                  onClick={() => setLengthMode(opt.id)}
                  className={`text-xs font-bold px-2 py-1 rounded-lg transition-colors ${
                    active ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
            <button
              type="button"
              disabled={isRecording}
              onClick={() => {
                soundEngine.stop();
                onOpenGoLive();
              }}
              className="text-xs font-extrabold px-3 py-1 rounded-lg bg-[#8000FF] hover:bg-[#6D28D9] text-white flex items-center gap-1 shadow-md shadow-[#8000FF]/40"
            >
              <Radio className="h-3 w-3" />
              Go Live
            </button>
          </div>

          {/* Bottom Row: Effects · Big White Circle · Upload */}
          <div className="flex items-center justify-around">
            {/* Effects Button */}
            <button
              type="button"
              disabled={isRecording}
              onClick={() => setActiveTray((t) => (t === 'effects' ? 'none' : 'effects'))}
              className="flex flex-col items-center gap-1 min-w-[60px] disabled:opacity-40"
            >
              <div
                className={`h-11 w-11 rounded-2xl border flex items-center justify-center transition-colors ${
                  faceEffect !== 'none' || activeTray === 'effects'
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/60 border-white/25 text-white'
                }`}
              >
                <Smile className="h-5 w-5" />
              </div>
              <span className="text-[11px] font-semibold text-white">Effects</span>
            </button>

            {/* Big White Circle Record / Photo Button */}
            <button
              type="button"
              onClick={handleBigCirclePress}
              aria-label={
                isRecording
                  ? 'Stop recording'
                  : lengthMode === 'photo'
                  ? 'Take photo'
                  : 'Start recording'
              }
              className={`h-20 w-20 rounded-full border-4 flex items-center justify-center transition-transform active:scale-95 ${
                isRecording
                  ? 'border-red-500 bg-black/40'
                  : 'border-white/90 bg-white shadow-[0_0_25px_rgba(255,255,255,0.35)]'
              }`}
            >
              {isRecording ? (
                <span className="h-7 w-7 rounded-md bg-red-600 animate-pulse" />
              ) : lengthMode === 'photo' ? (
                <span className="h-16 w-16 rounded-full border-2 border-zinc-300 bg-white flex items-center justify-center">
                  <ImageIcon className="h-6 w-6 text-zinc-900" />
                </span>
              ) : (
                <span className="h-16 w-16 rounded-full border-2 border-zinc-300 bg-white flex items-center justify-center">
                  <Film className="h-6 w-6 text-zinc-900 opacity-0" />
                </span>
              )}
            </button>

            {/* Upload from Gallery */}
            <button
              type="button"
              disabled={isRecording}
              onClick={() => galleryInputRef.current?.click()}
              className="flex flex-col items-center gap-1 min-w-[60px] disabled:opacity-40"
            >
              <div className="h-11 w-11 rounded-2xl bg-black/60 border border-white/25 flex items-center justify-center text-white hover:border-[#7C3AED]">
                <Upload className="h-5 w-5 text-[#A78BFA]" />
              </div>
              <span className="text-[11px] font-semibold text-white">Gallery</span>
            </button>

            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*,video/*"
              onChange={handleGalleryUpload}
              className="hidden"
            />
            <input
              ref={nativeCameraVideoInputRef}
              type="file"
              accept="video/*"
              capture={facingMode}
              onChange={handleGalleryUpload}
              className="hidden"
            />
            <input
              ref={nativeCameraPhotoInputRef}
              type="file"
              accept="image/*"
              capture={facingMode}
              onChange={handleGalleryUpload}
              className="hidden"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
