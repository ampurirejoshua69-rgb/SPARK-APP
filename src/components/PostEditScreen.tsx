import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Crop,
  Film,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Type,
  Users,
  Volume2,
  VolumeX,
  X,
  Scissors,
} from 'lucide-react';
import { CATEGORIES, TRENDING_SOUNDS } from '../data/seedData';
import {
  createHdrAwareCanvasDrawer,
  detectVideoHdrInfo,
  VideoHdrInfo,
} from '../lib/hdrColor';
import { getFilterClassName, soundEngine, VIDEO_FILTERS } from '../lib/soundPlayer';
import { reportConnectionWeak } from '../lib/friendlyErrors';
import {
  formatFileSizeMb,
  MAX_VIDEO_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_MB,
  validateVideoFileForUpload,
} from '../lib/supabase';
import {
  CropAspect,
  MediaOverlayItem,
  PostSubmitResult,
  PostVideoPayload,
  PrivacySetting,
  SoundTrack,
  StickerOverlayItem,
  TextOverlayItem,
  User,
  VideoCategory,
  VideoFilterId,
} from '../types';
import { CapturedMediaPayload } from './CameraRecordScreen';
import {
  InteractiveOverlayStage,
  OverlayControlPanel,
  OverlayStaticRenderer,
} from './OverlayStudioLayer';
import { MusicPickerPanel } from './MusicPickerPanel';

interface PostEditScreenProps {
  currentUser: User;
  captured: CapturedMediaPayload;
  batchItems?: CapturedMediaPayload[];
  initialStep?: 'edit' | 'post';
  dataSaver?: boolean;
  onBackToCamera: () => void;
  onClose: () => void;
  onPostStory: (payload: {
    mediaUrl: string;
    isVideoFile: boolean;
    filterId: VideoFilterId;
    soundId?: string;
    soundName?: string;
    soundPreviewUrl?: string;
    textOverlays: TextOverlayItem[];
    stickers: StickerOverlayItem[];
    overlays: MediaOverlayItem[];
    cropAspect: CropAspect;
    playbackRate: number;
    privacy: PrivacySetting;
  }) => void;
  onPostFeed: (payload: PostVideoPayload) => Promise<PostSubmitResult> | PostSubmitResult | void;
}

const TEXT_COLORS = ['#FFFFFF', '#000000', '#7C3AED', '#FBBF24', '#FB7185', '#22D3EE'];

const STICKER_OPTIONS = [
  '🔥',
  '❤️',
  '😂',
  '✨',
  '👑',
  '💯',
  '🎵',
  '💜',
  '🤩',
  '👏',
  '🎉',
  '🚀',
  '💎',
  '📍',
  '🇺🇬',
  '🇰🇪',
  '🇳🇬',
  '⚡',
];

const CROP_OPTIONS: { id: CropAspect; label: string; frameClass: string }[] = [
  { id: 'full', label: 'Full 9:16', frameClass: 'h-full w-full' },
  { id: '4:5', label: 'Portrait 4:5', frameClass: 'w-full aspect-[4/5]' },
  { id: '1:1', label: 'Square 1:1', frameClass: 'w-full aspect-square' },
  { id: '16:9', label: 'Cinema 16:9', frameClass: 'w-full aspect-video' },
];

export function getCropFrameClass(crop?: CropAspect): string {
  return CROP_OPTIONS.find((c) => c.id === crop)?.frameClass || 'h-full w-full';
}

export const PostEditScreen: React.FC<PostEditScreenProps> = ({
  currentUser,
  captured,
  batchItems,
  initialStep = 'edit',
  dataSaver = true,
  onBackToCamera,
  onClose,
  onPostStory,
  onPostFeed,
}) => {
  const normalizedBatch =
    batchItems && batchItems.length > 1 ? batchItems : null;
  const [batchIndex, setBatchIndex] = useState(0);
  const activeCaptured =
    (normalizedBatch && normalizedBatch[batchIndex]) || captured;

  const [step, setStep] = useState<'edit' | 'post'>(initialStep);

  // Media & Toggle Photo / Video
  const [mediaMode, setMediaMode] = useState<'video' | 'photo'>(
    activeCaptured.isVideoFile ? 'video' : 'photo'
  );
  const [photoSnapshotUrl, setPhotoSnapshotUrl] = useState<string | null>(
    activeCaptured.isVideoFile ? null : activeCaptured.mediaUrl
  );
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    setMediaMode(activeCaptured.isVideoFile ? 'video' : 'photo');
    setPhotoSnapshotUrl(activeCaptured.isVideoFile ? null : activeCaptured.mediaUrl);
  }, [batchIndex, activeCaptured.mediaUrl, activeCaptured.isVideoFile]);

  // Sound Search & Attach (defaults to "Original sound" unless user picked a track)
  const initialSound: SoundTrack | null =
    captured.soundTrack ||
    (captured.soundId
      ? TRENDING_SOUNDS.find((s) => s.id === captured.soundId) || null
      : null) ||
    (captured.soundPreviewUrl
      ? {
          id: captured.soundId || `snd-cap-${Date.now()}`,
          title: (captured.soundName || 'Selected Song').split(' - ')[0].trim(),
          artist: (captured.soundName || '').split(' - ')[1]?.trim() || 'SPARK Artist',
          duration: '3:00',
          durationSec: captured.soundDurationSec || 180,
          bpm: 110,
          notes: [],
          previewUrl: captured.soundPreviewUrl,
          isFullSong: true,
        }
      : null);
  const [selectedSound, setSelectedSound] = useState<SoundTrack | null>(initialSound);
  const [soundVolume, setSoundVolume] = useState<number>(captured.soundVolume ?? 85);
  const [originalVolume, setOriginalVolume] = useState<number>(captured.originalVolume ?? 100);
  const [soundStartSec, setSoundStartSec] = useState<number>(captured.soundStartSec ?? 0);
  const [showMusicModal, setShowMusicModal] = useState(false);
  const [isPreviewingMix, setIsPreviewingMix] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [soundSearch, setSoundSearch] = useState('');
  const [playingSoundId, setPlayingSoundId] = useState<string | null>(null);
  const postPreviewVideoRef = useRef<HTMLVideoElement | null>(null);

  // Choose Cover (pick frame from video as thumbnail)
  const [coverFrames, setCoverFrames] = useState<string[]>([]);
  const [selectedCoverUrl, setSelectedCoverUrl] = useState<string | null>(
    captured.isVideoFile ? null : captured.mediaUrl
  );
  const [coverScrubPct, setCoverScrubPct] = useState<number>(10);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(
    captured.originalDurationSec || 0
  );
  const [trimStartSec, setTrimStartSec] = useState<number>(captured.trimStartSec ?? 0);
  const [trimEndSec, setTrimEndSec] = useState<number>(captured.trimEndSec ?? 0);
  // Default OFF so uploads always keep original colors, brightness, contrast & max resolution
  const [compressEnabled, setCompressEnabled] = useState<boolean>(false);
  const [hdrInfo, setHdrInfo] = useState<VideoHdrInfo | null>(null);
  const [convertHdrToSdr, setConvertHdrToSdr] = useState<boolean>(true);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStageLabel, setUploadStageLabel] = useState('');
  const [postErrorStage, setPostErrorStage] = useState<'validation' | 'storage' | 'insert' | null>(null);
  const cachedUploadRef = useRef<{ videoId?: string; videoUrl?: string; coverUrl?: string } | null>(null);

  // Right-side Tools State
  const [activeTool, setActiveTool] = useState<
    'none' | 'sound' | 'overlay' | 'text' | 'stickers' | 'filters' | 'crop' | 'privacy'
  >('none');
  const [selectedFilter, setSelectedFilter] = useState<VideoFilterId>(captured.filterId);
  const [cropAspect, setCropAspect] = useState<CropAspect>('full');
  const [privacy, setPrivacy] = useState<PrivacySetting>('Everyone');

  // Text, Stickers & Media Overlays
  const [overlays, setOverlays] = useState<MediaOverlayItem[]>(captured.overlays || []);
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(
    captured.overlays?.[0]?.id ?? null
  );
  const [textOverlays, setTextOverlays] = useState<TextOverlayItem[]>([]);
  const [draftText, setDraftText] = useState('');
  const [draftTextColor, setDraftTextColor] = useState('#FFFFFF');
  const [stickers, setStickers] = useState<StickerOverlayItem[]>([]);

  // Dragging State for Text & Stickers
  const [dragging, setDragging] = useState<{
    kind: 'text' | 'sticker';
    id: string;
  } | null>(null);

  // Final Post Form State (Post Screen)
  const [caption, setCaption] = useState(
    captured.duetFromCreatorHandle
      ? `Duet with ${captured.duetFromCreatorHandle} `
      : ''
  );
  const [hashtagsRaw, setHashtagsRaw] = useState(
    captured.duetFromCreatorHandle
      ? '#Duet #spark #kampala #uganda'
      : '#spark #kampala #uganda'
  );
  const [category, setCategory] = useState<VideoCategory>('Dance');
  const [postError, setPostError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      soundEngine.stop();
    };
  }, []);

  // Detect HDR color metadata on uploaded or captured video
  useEffect(() => {
    if (!activeCaptured.isVideoFile) {
      setHdrInfo(null);
      return;
    }
    let cancelled = false;
    detectVideoHdrInfo(activeCaptured.sourceFile).then((info) => {
      if (!cancelled) setHdrInfo(info);
    });
    return () => {
      cancelled = true;
    };
  }, [activeCaptured.isVideoFile, activeCaptured.sourceFile, activeCaptured.mediaUrl]);

  // Extract 5 sample video frames for Choose Cover when entering Post screen
  useEffect(() => {
    if (step !== 'post' || mediaMode !== 'video' || !activeCaptured.isVideoFile) return;
    let cancelled = false;

    const extractFrames = async () => {
      try {
        const probe = document.createElement('video');
        probe.crossOrigin = 'anonymous';
        probe.muted = true;
        probe.playsInline = true;
        probe.preload = 'auto';
        probe.src = activeCaptured.mediaUrl;

        await new Promise<void>((resolve) => {
          probe.onloadeddata = () => resolve();
          probe.onerror = () => resolve();
          window.setTimeout(resolve, 2500);
        });

        const frameHdrInfo = await detectVideoHdrInfo(captured.sourceFile, probe);
        if (!cancelled && frameHdrInfo.isHdr) {
          setHdrInfo(frameHdrInfo);
        }

        const dur = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : 4;
        if (!cancelled) {
          setVideoDurationSec(dur);
          const cappedEnd = Math.min(dur, 360);
          setTrimEndSec((prev) => {
            if (prev <= 0 || prev > dur) return Math.round(cappedEnd * 10) / 10;
            return Math.min(prev, trimStartSec + 360);
          });
        }

        const w = 360;
        const h = 640;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { colorSpace: 'srgb', alpha: false });
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        const drawer = createHdrAwareCanvasDrawer(ctx, w, h, frameHdrInfo);

        const fractions = [0.05, 0.25, 0.5, 0.75, 0.92];
        const frames: string[] = [];

        for (const frac of fractions) {
          if (cancelled) break;
          await new Promise<void>((resolve) => {
            const onSeeked = () => {
              probe.removeEventListener('seeked', onSeeked);
              resolve();
            };
            probe.addEventListener('seeked', onSeeked);
            probe.currentTime = Math.min(Math.max(0.05, dur * frac), Math.max(0.05, dur - 0.1));
            window.setTimeout(() => {
              probe.removeEventListener('seeked', onSeeked);
              resolve();
            }, 600);
          });

          try {
            const vw = probe.videoWidth || w;
            const vh = probe.videoHeight || h;
            const scale = Math.max(w / vw, h / vh);
            const dw = vw * scale;
            const dh = vh * scale;
            drawer.drawFrame(probe, (w - dw) / 2, (h - dh) / 2, dw, dh);
            frames.push(canvas.toDataURL('image/jpeg', 0.9));
          } catch {
            // Skip tainted frames safely
          }
        }
        drawer.dispose();

        if (!cancelled && frames.length > 0) {
          setCoverFrames(frames);
          setSelectedCoverUrl((prev) => prev || frames[0]);
        }
      } catch {
        // Ignore cover extraction errors gracefully
      }
    };

    extractFrames();
    return () => {
      cancelled = true;
    };
  }, [step, mediaMode, captured.isVideoFile, captured.mediaUrl, captured.sourceFile]);

  const handleScrubCoverFrame = (pct: number) => {
    setCoverScrubPct(pct);
    if (!captured.isVideoFile || mediaMode !== 'video') return;
    const probe = document.createElement('video');
    probe.crossOrigin = 'anonymous';
    probe.muted = true;
    probe.playsInline = true;
    probe.src = captured.mediaUrl;
    probe.onloadeddata = () => {
      const dur = Number.isFinite(probe.duration) && probe.duration > 0 ? probe.duration : videoDurationSec || 4;
      probe.currentTime = Math.min(Math.max(0, (pct / 100) * dur), Math.max(0.05, dur - 0.05));
    };
    probe.onseeked = async () => {
      try {
        const w = 360;
        const h = 640;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { colorSpace: 'srgb', alpha: false });
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        const frameHdrInfo = hdrInfo || (await detectVideoHdrInfo(captured.sourceFile, probe));
        const drawer = createHdrAwareCanvasDrawer(ctx, w, h, frameHdrInfo);
        const vw = probe.videoWidth || w;
        const vh = probe.videoHeight || h;
        const scale = Math.max(w / vw, h / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        drawer.drawFrame(probe, (w - dw) / 2, (h - dh) / 2, dw, dh);
        drawer.dispose();
        setSelectedCoverUrl(canvas.toDataURL('image/jpeg', 0.9));
      } catch {
        // Ignore if cross-origin
      }
    };
  };

  useEffect(() => {
    const v = videoRef.current;
    if (v && mediaMode === 'video' && activeCaptured.isVideoFile && step === 'edit') {
      v.playbackRate = activeCaptured.playbackRate || 1;
      v.muted = previewMuted;
      v.volume = Math.max(0, Math.min(1, originalVolume / 100));
      if (isPaused) {
        v.pause();
      } else {
        v.play().catch(() => {
          if (!v.muted) {
            v.muted = true;
            setPreviewMuted(true);
            v.play().catch(() => setIsPaused(true));
          } else {
            setIsPaused(true);
          }
        });
      }
    }
    const pv = postPreviewVideoRef.current;
    if (pv && step === 'post') {
      pv.muted = previewMuted;
      pv.volume = Math.max(0, Math.min(1, originalVolume / 100));
      if (pv.paused) {
        pv.play().catch(() => {
          if (!pv.muted) {
            pv.muted = true;
            setPreviewMuted(true);
            pv.play().catch(() => {});
          }
        });
      }
    }
    soundEngine.setVolume(soundVolume / 100);
    soundEngine.setMuted(previewMuted);
  }, [
    step,
    mediaMode,
    activeCaptured.isVideoFile,
    activeCaptured.playbackRate,
    activeCaptured.mediaUrl,
    isPaused,
    previewMuted,
    originalVolume,
    soundVolume,
  ]);

  // Keep selected music synchronized with Screen 2 ("edit") & Screen 3 ("post") preview
  useEffect(() => {
    if (showMusicModal || activeTool === 'sound') return;
    if (!selectedSound) {
      soundEngine.stop();
      setIsPreviewingMix(false);
      return;
    }

    if (step === 'edit') {
      if (isPaused) {
        soundEngine.pause();
      } else {
        soundEngine.playLoop(selectedSound, {
          volume: soundVolume / 100,
          muted: previewMuted,
          startSec: soundStartSec,
          loop: true,
          preserveIfSame: true,
        });
      }
    }
  }, [
    step,
    showMusicModal,
    activeTool,
    selectedSound,
    isPaused,
    soundVolume,
    previewMuted,
    soundStartSec,
  ]);

  const handleTogglePhotoVideo = (target: 'photo' | 'video') => {
    if (target === mediaMode) return;
    if (target === 'photo' && activeCaptured.isVideoFile && !photoSnapshotUrl && videoRef.current) {
      try {
        const v = videoRef.current;
        const w = v.videoWidth || 1080;
        const h = v.videoHeight || 1920;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(v, 0, 0, w, h);
          setPhotoSnapshotUrl(canvas.toDataURL('image/jpeg', 0.92));
        }
      } catch {
        // Fallback if frame capture unavailable
      }
    }
    setMediaMode(target);
  };

  const activeMediaUrl =
    mediaMode === 'photo'
      ? photoSnapshotUrl || activeCaptured.mediaUrl
      : activeCaptured.mediaUrl;
  const effectiveIsVideo = mediaMode === 'video' && activeCaptured.isVideoFile;

  const handleAddTextOverlay = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftText.trim()) return;
    setTextOverlays((prev) => [
      ...prev,
      {
        id: `txt-${Date.now()}`,
        text: draftText.trim(),
        color: draftTextColor,
        x: 50,
        y: 35 + ((prev.length * 10) % 35),
      },
    ]);
    setDraftText('');
    setActiveTool('none');
  };

  const handleAddSticker = (emoji: string) => {
    setStickers((prev) => [
      ...prev,
      {
        id: `stk-${Date.now()}-${Math.random()}`,
        emoji,
        x: 35 + ((prev.length * 12) % 40),
        y: 30 + ((prev.length * 10) % 45),
      },
    ]);
    setActiveTool('none');
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const x = Math.min(92, Math.max(8, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.min(90, Math.max(10, ((e.clientY - rect.top) / rect.height) * 100));

    if (dragging.kind === 'text') {
      setTextOverlays((prev) =>
        prev.map((item) => (item.id === dragging.id ? { ...item, x, y } : item))
      );
    } else {
      setStickers((prev) =>
        prev.map((item) => (item.id === dragging.id ? { ...item, x, y } : item))
      );
    }
  };

  const handleYourStory = () => {
    soundEngine.stop();
    setPlayingSoundId(null);
    const itemsToShare = normalizedBatch || [activeCaptured];
    itemsToShare.forEach((item, idx) => {
      onPostStory({
        mediaUrl: idx === batchIndex ? activeMediaUrl : item.mediaUrl,
        isVideoFile: idx === batchIndex ? effectiveIsVideo : item.isVideoFile,
        filterId: selectedFilter,
        soundId: selectedSound?.id,
        soundName: selectedSound
          ? `${selectedSound.title} - ${selectedSound.artist}`
          : `Original Audio · ${currentUser.name}`,
        soundPreviewUrl: selectedSound?.previewUrl,
        textOverlays,
        stickers,
        overlays,
        cropAspect,
        playbackRate: item.playbackRate || 1,
        privacy,
      });
    });
  };

  const effectiveIsVideoForValidation = mediaMode === 'video' && !photoSnapshotUrl;
  const sourceFileSizeMb = activeCaptured.sourceFile
    ? formatFileSizeMb(activeCaptured.sourceFile.size)
    : null;

  useEffect(() => {
    cachedUploadRef.current = null;
  }, [activeCaptured.mediaUrl, activeCaptured.sourceFile]);

  const isBigVideoForBackgroundTrim = Boolean(
    effectiveIsVideoForValidation &&
      activeCaptured.sourceFile &&
      activeCaptured.sourceFile.size > MAX_VIDEO_UPLOAD_BYTES
  );

  useEffect(() => {
    if (!effectiveIsVideoForValidation || !activeCaptured.sourceFile) {
      if (postErrorStage === 'validation') {
        setPostError(null);
        setPostErrorStage(null);
      }
      return;
    }
    const validation = validateVideoFileForUpload(activeCaptured.sourceFile);
    if (!validation.ok && !validation.tooLarge) {
      setPostError(validation.error || 'Unsupported video file.');
      setPostErrorStage('validation');
    } else if (postErrorStage === 'validation') {
      setPostError(null);
      setPostErrorStage(null);
    }
  }, [effectiveIsVideoForValidation, activeCaptured.sourceFile, postErrorStage]);

  const runFeedPostSubmit = async () => {
    if (isUploading) return;
    setPostError(null);
    setPostErrorStage(null);

    if (normalizedBatch && normalizedBatch.length > 1) {
      const parsedTags = hashtagsRaw
        .split(/\s+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t.startsWith('#') ? t : `#${t}`));
      const soundLabel = selectedSound
        ? `${selectedSound.title} - ${selectedSound.artist}`
        : 'Original sound';
      const trimmedCaption = caption.trim();

      for (const batchItem of normalizedBatch) {
        if (batchItem.isVideoFile && batchItem.sourceFile) {
          const v = validateVideoFileForUpload(batchItem.sourceFile);
          if (!v.ok && !v.tooLarge) {
            setPostError(v.error || 'Invalid video file.');
            setPostErrorStage('validation');
            return;
          }
        }
      }

      soundEngine.stop();
      setPlayingSoundId(null);
      setIsUploading(true);
      setUploadProgress(5);
      setUploadStageLabel('Uploading...');

      try {
        for (let i = 0; i < normalizedBatch.length; i++) {
          const item = normalizedBatch[i];
          const isCurrent = i === batchIndex;
          const itemIsVideo = isCurrent ? effectiveIsVideo : item.isVideoFile;
          const itemMediaUrl = isCurrent ? activeMediaUrl : item.mediaUrl;
          const needsAutoShrink = Boolean(
            itemIsVideo &&
              item.sourceFile &&
              item.sourceFile.size > MAX_VIDEO_UPLOAD_BYTES
          );
          const payload: PostVideoPayload = {
            videoId: `vid-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
            title: trimmedCaption ? trimmedCaption.slice(0, 40) : 'New SPARK video',
            caption: trimmedCaption,
            hashtags: parsedTags.length ? parsedTags : ['#spark', '#kampala', '#uganda'],
            category,
            mediaUrl: itemMediaUrl,
            sourceFile: item.sourceFile,
            coverUrl:
              isCurrent
                ? selectedCoverUrl || coverFrames[0] || (!itemIsVideo ? itemMediaUrl : undefined)
                : !itemIsVideo
                ? itemMediaUrl
                : undefined,
            isVideoFile: itemIsVideo,
            soundId: selectedSound?.id,
            soundName: soundLabel,
            soundPreviewUrl: selectedSound?.previewUrl,
            soundDurationSec: selectedSound?.durationSec,
            soundVolume,
            originalVolume,
            soundStartSec,
            filterId: selectedFilter,
            qualityLabel: compressEnabled ? 'Data Saver' : item.qualityLabel || 'Original',
            privacy,
            textOverlays,
            stickers,
            overlays,
            cropAspect,
            playbackRate: item.playbackRate || 1,
            compressDataSaver: Boolean(compressEnabled || needsAutoShrink || dataSaver),
            liteMode: Boolean(dataSaver),
            forceCompress: needsAutoShrink,
            onProgress: (pct) => {
              if (i === 0) {
                setUploadProgress(Math.max(5, Math.min(100, Math.round(pct))));
              }
            },
          };
          void onPostFeed(payload);
        }
        setUploadProgress(100);
        onClose();
      } finally {
        setIsUploading(false);
      }
      return;
    }

    let forceShrinkBigVideo = false;
    if (effectiveIsVideo && captured.sourceFile && !cachedUploadRef.current?.videoUrl) {
      const validation = validateVideoFileForUpload(captured.sourceFile);
      if (!validation.ok) {
        if (validation.tooLarge) {
          forceShrinkBigVideo = true;
        } else {
          console.error('[SPARK Composer Video Validation]', validation.error, captured.sourceFile);
          setPostError(validation.error || 'Invalid video file.');
          setPostErrorStage('validation');
          return;
        }
      }
    }

    const parsedTags = hashtagsRaw
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t : `#${t}`));

    soundEngine.stop();
    setPlayingSoundId(null);

    const effectiveTrimEnd =
      videoDurationSec > 360
        ? Math.min(trimEndSec > 0 ? trimEndSec : 360, trimStartSec + 360)
        : trimEndSec;
    const needsTrim =
      effectiveIsVideo &&
      videoDurationSec > 0 &&
      (trimStartSec > 0.2 ||
        (effectiveTrimEnd > 0 && effectiveTrimEnd < videoDurationSec - 0.3) ||
        videoDurationSec > 360);
    const needsHdrConvert = Boolean(effectiveIsVideo && hdrInfo?.isHdr && convertHdrToSdr);
    const needsClientProcess = Boolean(
      effectiveIsVideo && (needsTrim || compressEnabled || needsHdrConvert || forceShrinkBigVideo)
    );

    const soundLabel = selectedSound
      ? `${selectedSound.title} - ${selectedSound.artist}`
      : 'Original sound';
    const trimmedCaption = caption.trim();

    setIsUploading(true);
    setUploadProgress(2);
    setUploadStageLabel(
      cachedUploadRef.current?.videoUrl
        ? 'Retrying post save...'
        : effectiveIsVideo
        ? 'Uploading video...'
        : 'Uploading photo...'
    );

    try {
      const draftVideoId = cachedUploadRef.current?.videoId || `vid-${Date.now()}`;
      cachedUploadRef.current = {
        ...cachedUploadRef.current,
        videoId: draftVideoId,
      };

      const result = await onPostFeed({
        videoId: draftVideoId,
        title: trimmedCaption ? trimmedCaption.slice(0, 40) : 'New SPARK video',
        caption: trimmedCaption,
        hashtags: parsedTags.length ? parsedTags : ['#spark', '#kampala', '#uganda'],
        category,
        mediaUrl: cachedUploadRef.current?.videoUrl || activeMediaUrl,
        sourceFile: cachedUploadRef.current?.videoUrl ? undefined : captured.sourceFile,
        coverUrl:
          cachedUploadRef.current?.coverUrl ||
          selectedCoverUrl ||
          coverFrames[0] ||
          (!effectiveIsVideo ? activeMediaUrl : undefined),
        isVideoFile: effectiveIsVideo,
        soundId: selectedSound?.id,
        soundName: soundLabel,
        soundPreviewUrl: selectedSound?.previewUrl,
        soundDurationSec: selectedSound?.durationSec,
        soundVolume,
        originalVolume,
        soundStartSec,
        filterId: selectedFilter,
        qualityLabel: compressEnabled
          ? 'Data Saver'
          : needsHdrConvert
          ? 'SDR True Color'
          : captured.qualityLabel || 'Original',
        privacy,
        textOverlays,
        stickers,
        overlays,
        cropAspect,
        playbackRate: captured.playbackRate || 1,
        duetFromCreatorHandle: captured.duetFromCreatorHandle,
        trimStartSec: needsTrim ? trimStartSec : undefined,
        trimEndSec: needsTrim ? effectiveTrimEnd || Math.min(videoDurationSec, 360) : undefined,
        needsClientProcess: cachedUploadRef.current?.videoUrl ? false : needsClientProcess,
        compressDataSaver: Boolean(compressEnabled || forceShrinkBigVideo || dataSaver),
        liteMode: Boolean(dataSaver),
        forceCompress: forceShrinkBigVideo,
        hdrInfo: hdrInfo || undefined,
        preUploadedVideoUrl: cachedUploadRef.current?.videoUrl,
        preUploadedCoverUrl: cachedUploadRef.current?.coverUrl,
        onProgress: (pct, stageLabel) => {
          setUploadProgress(Math.max(0, Math.min(100, Math.round(pct))));
          if (stageLabel) setUploadStageLabel(stageLabel);
        },
      });

      if (result && !result.ok) {
        if (result.uploadedVideoUrl || result.videoId || cachedUploadRef.current?.videoUrl) {
          cachedUploadRef.current = {
            videoId: result.videoId || cachedUploadRef.current?.videoId || draftVideoId,
            videoUrl: result.uploadedVideoUrl || cachedUploadRef.current?.videoUrl,
            coverUrl: result.uploadedCoverUrl || cachedUploadRef.current?.coverUrl,
          };
        }
        console.error('[SPARK Post Submit Error]', result.error, result);
        if (result.stage === 'validation' && result.error) {
          setPostErrorStage('validation');
          setPostError(result.error);
        } else {
          setPostErrorStage(null);
          setPostError(null);
        }
      } else {
        setUploadProgress(100);
        cachedUploadRef.current = null;
        soundEngine.stop();
        onClose();
      }
    } catch (err) {
      console.error('[SPARK Post Submit Error]', err);
      setPostErrorStage(null);
      setPostError(null);
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmitFeedPost = (e: React.FormEvent) => {
    e.preventDefault();
    void runFeedPostSubmit();
  };

  const filterClass = getFilterClassName(selectedFilter);
  const frameClass = getCropFrameClass(cropAspect);
  const filteredSounds = TRENDING_SOUNDS.filter(
    (s) =>
      s.title.toLowerCase().includes(soundSearch.toLowerCase()) ||
      s.artist.toLowerCase().includes(soundSearch.toLowerCase())
  );

  // Step 3: Post Screen (Preview + Caption + Hashtags + 5 Songs + Choose Cover + Privacy + Big Purple POST)
  if (step === 'post') {
    const autoSuggestedTags = ['#spark', '#kampala', '#uganda', '#SparkLive', '#Trending'];
    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center">
        <div className="h-full w-full lg:max-w-[480px] lg:h-[calc(100dvh-24px)] lg:rounded-3xl bg-zinc-950 lg:border lg:border-zinc-800 flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3.5 border-b border-zinc-900 flex items-center justify-between">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => setStep('edit')}
              className="min-h-[40px] px-2 flex items-center gap-1.5 text-sm font-semibold text-zinc-300 hover:text-white disabled:opacity-40"
            >
              <ArrowLeft className="h-4 w-4" />
              Edit
            </button>
            <h2 className="font-display text-base font-bold text-white">
              {effectiveIsVideo ? 'Post Video' : 'Post Photo'}
            </h2>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => {
                soundEngine.stop();
                onClose();
              }}
              aria-label="Cancel post"
              className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-400 hover:text-white disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form id="spark-post-video-form" onSubmit={handleSubmitFeedPost} className="flex-1 overflow-y-auto p-5 space-y-5">
            {normalizedBatch && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {normalizedBatch.map((item, idx) => (
                  <button
                    key={`${item.mediaUrl}-${idx}`}
                    type="button"
                    onClick={() => setBatchIndex(idx)}
                    className={`relative h-14 w-11 rounded-lg overflow-hidden shrink-0 border-2 transition-colors ${
                      idx === batchIndex
                        ? 'border-[#7C3AED] ring-2 ring-[#A78BFA]/50'
                        : 'border-zinc-800 opacity-70 hover:opacity-100'
                    }`}
                  >
                    {item.isVideoFile ? (
                      <video src={item.mediaUrl} muted playsInline className="h-full w-full object-cover" />
                    ) : (
                      <img src={item.mediaUrl} alt={`Selected ${idx + 1}`} className="h-full w-full object-cover" />
                    )}
                    <span className="absolute top-0.5 right-0.5 h-4 min-w-[16px] px-1 rounded-full bg-[#7C3AED] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {idx + 1}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {/* Playable Video Preview + Selected Cover */}
            <div className="flex gap-3.5 items-start">
              <div
                onClick={() => {
                  const pv = postPreviewVideoRef.current;
                  if (pv) {
                    if (pv.paused) {
                      pv.muted = previewMuted;
                      pv.volume = Math.max(0, Math.min(1, originalVolume / 100));
                      pv.play().catch(() => {});
                      if (selectedSound) {
                        soundEngine.playLoop(selectedSound, {
                          volume: soundVolume / 100,
                          muted: previewMuted,
                          startSec: soundStartSec,
                          loop: true,
                          preserveIfSame: true,
                        });
                        soundEngine.syncToVideoTime(pv.currentTime, soundStartSec, false);
                        setIsPreviewingMix(true);
                      }
                    } else {
                      pv.pause();
                      soundEngine.pause();
                      setIsPreviewingMix(false);
                    }
                  }
                }}
                className="w-28 aspect-[9/16] rounded-xl overflow-hidden bg-black border border-zinc-800 shrink-0 relative flex items-center justify-center cursor-pointer"
              >
                {effectiveIsVideo ? (
                  <video
                    ref={postPreviewVideoRef}
                    src={activeMediaUrl}
                    muted={previewMuted}
                    autoPlay
                    loop
                    playsInline
                    onLoadedMetadata={(e) => {
                      e.currentTarget.volume = Math.max(0, Math.min(1, originalVolume / 100));
                    }}
                    onPlay={(e) => {
                      if (selectedSound) {
                        soundEngine.playLoop(selectedSound, {
                          volume: soundVolume / 100,
                          muted: previewMuted,
                          startSec: soundStartSec,
                          loop: true,
                          preserveIfSame: true,
                        });
                        soundEngine.syncToVideoTime(e.currentTarget.currentTime, soundStartSec, false);
                        setIsPreviewingMix(true);
                      }
                    }}
                    onPause={() => {
                      soundEngine.pause();
                      setIsPreviewingMix(false);
                    }}
                    onSeeked={(e) => {
                      if (selectedSound) {
                        soundEngine.syncToVideoTime(
                          e.currentTarget.currentTime,
                          soundStartSec,
                          e.currentTarget.paused
                        );
                      }
                    }}
                    className={`${frameClass} object-cover ${filterClass}`}
                  />
                ) : (
                  <img
                    src={activeMediaUrl}
                    alt="Post thumbnail"
                    className={`${frameClass} object-cover ${filterClass}`}
                    referrerPolicy="no-referrer"
                  />
                )}
                <OverlayStaticRenderer overlays={overlays} compact />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPreviewMuted((m) => !m);
                  }}
                  aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
                  className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/75 flex items-center justify-center text-white"
                >
                  {previewMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                </button>
                <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-bold text-white">
                  Preview
                </span>
              </div>

              <div className="flex-1 space-y-2.5 min-w-0">
                <p className="text-xs font-semibold text-zinc-300">
                  {mediaMode === 'video' ? 'Video Ready to Post' : 'Photo Ready to Post'} · {privacy}
                </p>
                {sourceFileSizeMb ? (
                  <p className="text-[11px] font-semibold text-zinc-400">
                    File size: <span className="text-white font-mono">{sourceFileSizeMb}</span>
                    {effectiveIsVideo ? ` (MP4/WebM/MOV · Max ${MAX_VIDEO_UPLOAD_MB} MB)` : ''}
                  </p>
                ) : effectiveIsVideo ? (
                  <p className="text-[11px] font-semibold text-zinc-400">
                    MP4 / WebM / MOV · Max {MAX_VIDEO_UPLOAD_MB} MB
                  </p>
                ) : null}
                {isBigVideoForBackgroundTrim && (
                  <div className="rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 px-2.5 py-1.5 text-[11px] font-medium text-[#E9D5FF]">
                    Big video detected — SPARK will trim &amp; compress it in the background while you keep watching.
                  </div>
                )}
                <div className="rounded-xl bg-[#8000FF]/15 border border-[#8000FF]/35 px-2.5 py-1.5 flex items-center gap-1.5">
                  <Music2 className="h-3.5 w-3.5 text-[#C4B5FD] shrink-0" />
                  <span className="text-xs font-semibold text-white truncate">
                    Now using:{' '}
                    {selectedSound
                      ? `${selectedSound.title} - ${selectedSound.artist}`
                      : 'Original sound'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMusicModal(true)}
                    className="px-3 py-1.5 rounded-lg bg-[#8000FF] hover:bg-[#6D28D9] text-white text-[11px] font-bold flex items-center gap-1.5"
                  >
                    <Music2 className="h-3.5 w-3.5" />
                    Add Music / Sounds
                  </button>
                  {selectedSound && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isPreviewingMix) {
                          soundEngine.pause();
                          setIsPreviewingMix(false);
                        } else {
                          soundEngine.playLoop(selectedSound, {
                            volume: soundVolume / 100,
                            muted: previewMuted,
                            startSec: soundStartSec,
                            loop: true,
                          });
                          setIsPreviewingMix(true);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      {isPreviewingMix ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      {isPreviewingMix ? 'Pause Mix' : 'Play Mix'}
                    </button>
                  )}
                </div>

                {selectedCoverUrl && (
                  <div className="flex items-center gap-2 pt-1">
                    <img
                      src={selectedCoverUrl}
                      alt="Selected cover"
                      className="h-12 w-8 rounded-md object-cover border border-[#7C3AED]"
                    />
                    <span className="text-[11px] text-zinc-400">Cover Thumbnail Picked</span>
                  </div>
                )}
              </div>
            </div>

            {/* Caption */}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Caption
              </label>
              <textarea
                rows={3}
                value={caption}
                onChange={(e) => {
                  setCaption(e.target.value);
                  setPostError(null);
                }}
                placeholder="Add caption... (e.g. Kampala nights 🔥)"
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
            </div>

            {/* Hashtags with Auto Suggest (#spark #kampala #uganda) */}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Hashtags
              </label>
              <input
                type="text"
                value={hashtagsRaw}
                onChange={(e) => setHashtagsRaw(e.target.value)}
                placeholder="#spark #kampala #uganda"
                className="w-full min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {autoSuggestedTags.map((tag) => {
                  const hasTag = hashtagsRaw.toLowerCase().includes(tag.toLowerCase());
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() =>
                        setHashtagsRaw((prev) =>
                          hasTag ? prev : `${prev.trim()} ${tag}`.trim()
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                        hasTag
                          ? 'bg-[#7C3AED]/20 border-[#7C3AED] text-white'
                          : 'bg-zinc-900 border-zinc-800 text-[#C4B5FD] hover:border-[#7C3AED]'
                      }`}
                    >
                      {hasTag ? '✓ ' : '+ '}
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Music / Sound & Volume Mixing Controls */}
            <div className="space-y-2.5 p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white flex items-center gap-1.5 min-w-0 truncate">
                  <Music2 className="h-3.5 w-3.5 text-[#A78BFA] shrink-0" />
                  <span className="truncate">
                    {selectedSound
                      ? `Now using: ${selectedSound.title} - ${selectedSound.artist}`
                      : 'Original sound only'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowMusicModal(true)}
                  className="px-2.5 py-1 rounded-lg bg-[#8000FF] text-white text-[11px] font-bold"
                >
                  {selectedSound ? 'Change Sound' : 'Add Music / Sounds'}
                </button>
              </div>
              {selectedSound && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Music Volume</span>
                        <span className="font-mono text-white">{soundVolume}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={soundVolume}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setSoundVolume(v);
                          soundEngine.setVolume(v / 100);
                        }}
                        className="w-full accent-[#8000FF] cursor-pointer"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Original Video</span>
                        <span className="font-mono text-white">{originalVolume}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={originalVolume}
                        onChange={(e) => setOriginalVolume(Number(e.target.value))}
                        className="w-full accent-[#8000FF] cursor-pointer"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                      <span>Trim Music Start Point</span>
                      <span className="font-mono text-[#C4B5FD]">{soundStartSec}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={(() => {
                        if (selectedSound.durationSec && selectedSound.durationSec > 5) {
                          return Math.max(10, Math.floor(selectedSound.durationSec - 5));
                        }
                        const parts = (selectedSound.duration || '').split(':').map(Number);
                        if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
                          return Math.max(10, parts[0] * 60 + parts[1] - 5);
                        }
                        return 360;
                      })()}
                      step={1}
                      value={soundStartSec}
                      onChange={(e) => {
                        const sec = Number(e.target.value);
                        setSoundStartSec(sec);
                        if (selectedSound) {
                          soundEngine.seekTo(sec);
                        }
                      }}
                      className="w-full accent-[#8000FF] cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Choose Cover (Pick a frame from video as thumbnail) */}
            {effectiveIsVideo && (
              <div className="space-y-2.5 p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-white">
                    Choose Cover Frame
                  </label>
                  <span className="text-[11px] text-zinc-400 tabular-nums">
                    {coverScrubPct}% of clip
                  </span>
                </div>

                {coverFrames.length > 0 && (
                  <div className="grid grid-cols-5 gap-1.5">
                    {coverFrames.map((frameUrl, idx) => {
                      const active = selectedCoverUrl === frameUrl;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedCoverUrl(frameUrl)}
                          className={`aspect-[9/16] rounded-lg overflow-hidden border-2 transition-all ${
                            active
                              ? 'border-[#7C3AED] ring-2 ring-[#A78BFA]/60 scale-[1.03]'
                              : 'border-zinc-800 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={frameUrl}
                            alt={`Frame ${idx + 1}`}
                            className="h-full w-full object-cover"
                          />
                        </button>
                      );
                    })}
                  </div>
                )}

                <input
                  type="range"
                  min={0}
                  max={100}
                  value={coverScrubPct}
                  onChange={(e) => handleScrubCoverFrame(Number(e.target.value))}
                  aria-label="Scrub video frame for cover thumbnail"
                  className="w-full accent-[#7C3AED] cursor-pointer"
                />
              </div>
            )}

            {/* Trim Video & Data Saver Compression */}
            {effectiveIsVideo && (
              <div className="space-y-3 p-3.5 rounded-2xl bg-zinc-900/70 border border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Scissors className="h-3.5 w-3.5 text-[#A78BFA]" />
                    Trim &amp; Data Saver Upload
                  </span>
                  {videoDurationSec > 0 && (
                    <span className="text-[11px] font-mono text-[#C4B5FD] tabular-nums">
                      {trimStartSec.toFixed(1)}s – {(trimEndSec || Math.min(videoDurationSec, 360)).toFixed(1)}s
                    </span>
                  )}
                </div>

                {videoDurationSec > 360 && (
                  <div className="rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 px-3 py-2 text-[11px] text-[#E9D5FF]">
                    Video is {Math.ceil(videoDurationSec)}s — automatically cut to the 6:00 (360s) limit when posted. Move the sliders to pick any 6-minute window.
                  </div>
                )}

                {videoDurationSec > 1 && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Start ({trimStartSec.toFixed(1)}s)
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={Math.max(0.5, (trimEndSec || Math.min(videoDurationSec, 360)) - 0.5)}
                        step={0.1}
                        value={trimStartSec}
                        onChange={(e) => {
                          const nextStart = Number(e.target.value);
                          setTrimStartSec(nextStart);
                          if (trimEndSec - nextStart > 360) {
                            setTrimEndSec(Math.round(Math.min(videoDurationSec, nextStart + 360) * 10) / 10);
                          }
                        }}
                        className="w-full accent-[#7C3AED] cursor-pointer"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        End ({(trimEndSec || Math.min(videoDurationSec, 360)).toFixed(1)}s)
                      </label>
                      <input
                        type="range"
                        min={Math.min(videoDurationSec, trimStartSec + 0.5)}
                        max={Math.min(videoDurationSec, trimStartSec + 360)}
                        step={0.1}
                        value={Math.min(trimEndSec || Math.min(videoDurationSec, 360), trimStartSec + 360)}
                        onChange={(e) => setTrimEndSec(Number(e.target.value))}
                        className="w-full accent-[#7C3AED] cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                {hdrInfo?.isHdr && (
                  <button
                    type="button"
                    onClick={() => setConvertHdrToSdr((v) => !v)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#7C3AED]/10 border border-[#7C3AED]/40 flex items-center justify-between text-left"
                  >
                    <div className="pr-2">
                      <p className="text-xs font-semibold text-white">
                        Convert HDR → SDR (True Colors)
                      </p>
                      <p className="text-[11px] text-[#C4B5FD]">
                        {hdrInfo.label} detected · Fixes washed-out playback at max resolution
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-bold shrink-0 ${
                        convertHdrToSdr
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {convertHdrToSdr ? 'ON' : 'OFF'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setCompressEnabled((v) => !v)}
                  className="w-full px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-between text-left"
                >
                  <div>
                    <p className="text-xs font-semibold text-white">
                      Compress for Low Data
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {dataSaver
                        ? 'Lite Mode ON · Compresses video to 360p before upload'
                        : compressEnabled
                        ? 'Compresses video to crisp 720p before upload'
                        : 'Auto caps video resolution at max 720p'}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                      compressEnabled
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {compressEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            )}

            {/* Category */}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Category
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                      category === cat
                        ? 'bg-white text-black'
                        : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                    }`}
                  >
                    {cat === 'Business' ? 'BUSINESS' : cat}
                  </button>
                ))}
              </div>
            </div>

            {/* Who can see: Everyone / Followers / Only me */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-zinc-300">
                Who can see
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'Everyone', label: 'Everyone', icon: Globe },
                    { id: 'Followers', label: 'Followers', icon: Users },
                    { id: 'Only Me', label: 'Only me', icon: Lock },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = privacy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPrivacy(opt.id)}
                      className={`min-h-[42px] px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                        active
                          ? 'bg-[#7C3AED]/20 border-[#7C3AED] text-white'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 text-[#A78BFA] shrink-0" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

          </form>

          {/* Sticky Bottom Footer: Upload Progress, Exact Error Message & POST button */}
          <div className="shrink-0 border-t border-zinc-900 bg-zinc-950/95 backdrop-blur-md p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3">
            {isUploading && (
              <div className="rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-[#C4B5FD]" />
                    Uploading...
                  </span>
                  <span className="font-mono text-[#C4B5FD] tabular-nums">{uploadProgress}%</span>
                </div>
                <div className="h-2 w-full rounded-full bg-zinc-900 overflow-hidden">
                  <div
                    className="h-full bg-[#7C3AED] transition-all duration-200"
                    style={{ width: `${Math.max(4, uploadProgress)}%` }}
                  />
                </div>
              </div>
            )}

            {postError && postErrorStage === 'validation' && (
              <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 p-3.5 space-y-2.5 text-xs text-zinc-200 max-h-36 overflow-y-auto">
                <div className="flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
                  <div className="min-w-0 space-y-1">
                    <p className="font-bold text-white">Video check</p>
                    <p className="break-words text-[11px] leading-relaxed text-zinc-300">{postError}</p>
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              form="spark-post-video-form"
              disabled={isUploading}
              className="w-full min-h-[52px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 shadow-lg shadow-[#7C3AED]/35 transition-colors"
            >
              {isUploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Uploading {uploadProgress}%...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" />
                  POST
                </>
              )}
            </button>
          </div>

          {showMusicModal && (
            <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-0 sm:p-4">
              <div className="w-full h-full sm:max-w-md sm:h-[85dvh] sm:rounded-3xl overflow-hidden border border-zinc-800 bg-zinc-950">
                <MusicPickerPanel
                  selectedSound={selectedSound}
                  soundVolume={soundVolume}
                  originalVolume={originalVolume}
                  soundStartSec={soundStartSec}
                  videoDurationSec={videoDurationSec || 360}
                  onSelectSound={setSelectedSound}
                  onChangeSoundVolume={setSoundVolume}
                  onChangeOriginalVolume={setOriginalVolume}
                  onChangeSoundStartSec={setSoundStartSec}
                  onClose={() => setShowMusicModal(false)}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Screen 2: Story / Post Upload Studio
  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center">
      <div className="relative h-full w-full lg:max-w-[460px] lg:h-[calc(100dvh-24px)] lg:rounded-3xl overflow-hidden bg-zinc-950 lg:border lg:border-zinc-800 flex flex-col">
        {/* Middle: Recorded Video / Photo Canvas Stage */}
        <div
          ref={stageRef}
          onPointerMove={handleStagePointerMove}
          onPointerUp={() => setDragging(null)}
          onPointerLeave={() => setDragging(null)}
          onClick={() => {
            if (effectiveIsVideo && activeTool === 'none') {
              setIsPaused((p) => !p);
            }
          }}
          className="absolute inset-0 bg-black flex items-center justify-center overflow-hidden select-none"
        >
          <div className={`${frameClass} relative overflow-hidden flex items-center justify-center transition-all`}>
            {effectiveIsVideo ? (
              <video
                ref={videoRef}
                src={activeMediaUrl}
                autoPlay
                loop
                playsInline
                preload="auto"
                onLoadedMetadata={(e) => {
                  const v = e.currentTarget;
                  v.playbackRate = captured.playbackRate || 1;
                  v.muted = previewMuted;
                  v.volume = Math.max(0, Math.min(1, originalVolume / 100));
                  if (!isPaused && v.paused) {
                    v.play().catch(() => {
                      if (!v.muted) {
                        v.muted = true;
                        setPreviewMuted(true);
                        v.play().catch(() => setIsPaused(true));
                      }
                    });
                  }
                }}
                onPlay={(e) => {
                  if (selectedSound && !showMusicModal && activeTool !== 'sound') {
                    soundEngine.playLoop(selectedSound, {
                      volume: soundVolume / 100,
                      muted: previewMuted,
                      startSec: soundStartSec,
                      loop: true,
                      preserveIfSame: true,
                    });
                    soundEngine.syncToVideoTime(e.currentTarget.currentTime, soundStartSec, false);
                  }
                }}
                onPause={() => {
                  if (selectedSound) soundEngine.pause();
                }}
                onSeeked={(e) => {
                  if (selectedSound) {
                    soundEngine.syncToVideoTime(
                      e.currentTarget.currentTime,
                      soundStartSec,
                      e.currentTarget.paused
                    );
                  }
                }}
                className={`h-full w-full object-cover ${filterClass}`}
              />
            ) : (
              <img
                src={activeMediaUrl}
                alt="Recorded preview"
                className={`h-full w-full object-cover ${filterClass} ${
                  mediaMode === 'video' ? 'animate-video-motion' : ''
                }`}
                referrerPolicy="no-referrer"
              />
            )}

            {/* Draggable Text Overlays */}
            {textOverlays.map((item) => (
              <div
                key={item.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragging({ kind: 'text', id: item.id });
                }}
                style={{
                  left: `${item.x}%`,
                  top: `${item.y}%`,
                  color: item.color,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20 cursor-grab active:cursor-grabbing group"
              >
                <div className="px-3 py-1 rounded-xl bg-black/55 backdrop-blur-sm text-base font-extrabold drop-shadow-lg whitespace-nowrap flex items-center gap-1.5">
                  <span>{item.text}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setTextOverlays((prev) => prev.filter((t) => t.id !== item.id));
                    }}
                    className="h-4 w-4 rounded-full bg-black/70 text-white text-[10px] flex items-center justify-center opacity-80 hover:opacity-100"
                    aria-label="Remove text"
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}

            {/* Draggable Stickers */}
            {stickers.map((stk) => (
              <div
                key={stk.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragging({ kind: 'sticker', id: stk.id });
                }}
                style={{ left: `${stk.x}%`, top: `${stk.y}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 z-20 cursor-grab active:cursor-grabbing"
              >
                <div className="relative text-5xl drop-shadow-xl">
                  <span>{stk.emoji}</span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStickers((prev) => prev.filter((s) => s.id !== stk.id));
                    }}
                    className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-black/80 text-white text-[11px] flex items-center justify-center"
                    aria-label="Remove sticker"
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
            {/* Interactive Photo / Video / Text Overlays */}
            <InteractiveOverlayStage
              overlays={overlays}
              selectedId={selectedOverlayId}
              isEditing={activeTool === 'overlay'}
              onSelect={(id) => {
                setSelectedOverlayId(id);
                setActiveTool('overlay');
              }}
              onChange={setOverlays}
            />
          </div>

          {effectiveIsVideo && isPaused && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="h-14 w-14 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center border border-white/20">
                <Play className="h-6 w-6 text-white fill-white ml-0.5" />
              </div>
            </div>
          )}
        </div>

        {/* Top Bar: Back + Search for sound ("Add sound") */}
        <div className="relative z-30 flex items-center justify-between gap-2 px-4 pt-4">
          <button
            type="button"
            onClick={() => {
              soundEngine.stop();
              onBackToCamera();
            }}
            aria-label="Back to camera"
            className="h-10 w-10 rounded-full bg-black/60 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/80 shrink-0"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTool((t) => (t === 'sound' ? 'none' : 'sound'))}
            className="flex-1 max-w-[240px] min-h-[40px] px-3.5 rounded-xl bg-black/65 backdrop-blur-md border border-white/20 flex items-center justify-center gap-2 text-xs font-bold text-white hover:border-[#8000FF]"
          >
            <Search className="h-3.5 w-3.5 text-[#A78BFA] shrink-0" />
            <span className="truncate">
              {selectedSound
                ? `Now using: ${selectedSound.title} - ${selectedSound.artist}`
                : 'Add Music / Sounds'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPreviewMuted((m) => !m)}
            aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
            className="h-10 w-10 rounded-full bg-black/60 backdrop-blur-md border border-white/15 flex items-center justify-center text-white shrink-0"
          >
            {previewMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.stop();
              onClose();
            }}
            aria-label="Close"
            className="h-10 w-10 rounded-full bg-black/60 backdrop-blur-md border border-white/15 flex items-center justify-center text-white shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Right Side Edit Tools Rail */}
        <div className="relative z-30 flex-1 flex justify-end items-start pr-3 pt-4 pointer-events-none">
          <div className="pointer-events-auto flex flex-col items-center gap-3">
            {/* Overlay */}
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'overlay' ? 'none' : 'overlay'))}
              className="flex flex-col items-center gap-0.5"
            >
              <div
                className={`h-10 w-10 rounded-full backdrop-blur-md border flex items-center justify-center ${
                  activeTool === 'overlay' || overlays.length > 0
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/60 border-white/15 text-white'
                }`}
              >
                <Layers className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">Overlay</span>
            </button>

            {/* Text */}
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'text' ? 'none' : 'text'))}
              className="flex flex-col items-center gap-0.5"
            >
              <div
                className={`h-10 w-10 rounded-full backdrop-blur-md border flex items-center justify-center ${
                  activeTool === 'text' || textOverlays.length > 0
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/60 border-white/15 text-white'
                }`}
              >
                <Type className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">Text</span>
            </button>

            {/* Stickers */}
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'stickers' ? 'none' : 'stickers'))}
              className="flex flex-col items-center gap-0.5"
            >
              <div
                className={`h-10 w-10 rounded-full backdrop-blur-md border flex items-center justify-center ${
                  activeTool === 'stickers' || stickers.length > 0
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/60 border-white/15 text-white'
                }`}
              >
                <Smile className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">Stickers</span>
            </button>

            {/* Filters */}
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'filters' ? 'none' : 'filters'))}
              className="flex flex-col items-center gap-0.5"
            >
              <div
                className={`h-10 w-10 rounded-full backdrop-blur-md border flex items-center justify-center ${
                  activeTool === 'filters' || selectedFilter !== 'none'
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/60 border-white/15 text-white'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">Filters</span>
            </button>

            {/* Crop */}
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'crop' ? 'none' : 'crop'))}
              className="flex flex-col items-center gap-0.5"
            >
              <div
                className={`h-10 w-10 rounded-full backdrop-blur-md border flex items-center justify-center ${
                  activeTool === 'crop' || cropAspect !== 'full'
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/60 border-white/15 text-white'
                }`}
              >
                <Crop className="h-4 w-4" />
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">Crop</span>
            </button>

            {/* Privacy */}
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'privacy' ? 'none' : 'privacy'))}
              className="flex flex-col items-center gap-0.5"
            >
              <div
                className={`h-10 w-10 rounded-full backdrop-blur-md border flex items-center justify-center ${
                  activeTool === 'privacy' || privacy !== 'Everyone'
                    ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                    : 'bg-black/60 border-white/15 text-white'
                }`}
              >
                {privacy === 'Everyone' ? (
                  <Globe className="h-4 w-4" />
                ) : privacy === 'Followers' || privacy === 'Friends' ? (
                  <Users className="h-4 w-4" />
                ) : (
                  <Lock className="h-4 w-4" />
                )}
              </div>
              <span className="text-[10px] font-semibold text-white drop-shadow">
                {privacy}
              </span>
            </button>
          </div>
        </div>

        {/* Tool Popovers / Drawers */}
        {activeTool === 'overlay' && (
          <OverlayControlPanel
            overlays={overlays}
            selectedId={selectedOverlayId}
            onSelect={setSelectedOverlayId}
            onChange={setOverlays}
            onClose={() => setActiveTool('none')}
          />
        )}

        {activeTool === 'text' && (
          <form
            onSubmit={handleAddTextOverlay}
            className="relative z-40 mx-4 mb-3 p-3.5 rounded-2xl bg-zinc-950/95 backdrop-blur-md border border-zinc-800 space-y-3"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-white">Add Text Overlay</p>
              <button
                type="button"
                onClick={() => setActiveTool('none')}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Cancel
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder="Type text to place on video..."
              className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 px-3 text-xs text-white focus:outline-none focus:border-[#7C3AED]"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {TEXT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setDraftTextColor(color)}
                    style={{ backgroundColor: color }}
                    className={`h-6 w-6 rounded-full border-2 ${
                      draftTextColor === color ? 'border-[#7C3AED] scale-110' : 'border-zinc-600'
                    }`}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-bold"
              >
                Add Text
              </button>
            </div>
          </form>
        )}

        {activeTool === 'stickers' && (
          <div className="relative z-40 mx-4 mb-3 p-3.5 rounded-2xl bg-zinc-950/95 backdrop-blur-md border border-zinc-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-white">Tap Sticker to Place (Drag to Move)</p>
              <button
                type="button"
                onClick={() => setActiveTool('none')}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-6 gap-2">
              {STICKER_OPTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleAddSticker(emoji)}
                  className="h-10 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-2xl flex items-center justify-center"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTool === 'filters' && (
          <div className="relative z-40 mx-4 mb-3 p-2.5 rounded-2xl bg-black/85 backdrop-blur-md border border-white/15">
            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {VIDEO_FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSelectedFilter(f.id)}
                  className={`shrink-0 px-3 py-2 rounded-xl border text-[11px] font-semibold ${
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

        {activeTool === 'crop' && (
          <div className="relative z-40 mx-4 mb-3 p-3 rounded-2xl bg-zinc-950/95 backdrop-blur-md border border-zinc-800 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-white">Crop Aspect Ratio</p>
              <button
                type="button"
                onClick={() => setActiveTool('none')}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Done
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {CROP_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCropAspect(opt.id)}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-semibold ${
                    cropAspect === opt.id
                      ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {activeTool === 'privacy' && (
          <div className="relative z-40 mx-4 mb-3 p-3.5 rounded-2xl bg-zinc-950/95 backdrop-blur-md border border-zinc-800 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-white">Who can see this?</p>
              <button
                type="button"
                onClick={() => setActiveTool('none')}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Done
              </button>
            </div>
            {(
              [
                { id: 'Everyone', desc: 'Anyone on SPARK can watch', icon: Globe },
                { id: 'Followers', desc: 'People who follow you on SPARK', icon: Users },
                { id: 'Only Me', desc: 'Private to your account only', icon: Lock },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = privacy === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPrivacy(opt.id);
                    setActiveTool('none');
                  }}
                  className={`w-full p-2.5 rounded-xl border flex items-center justify-between text-left ${
                    active
                      ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-[#A78BFA]" />
                    <div>
                      <p className="text-xs font-bold">{opt.id}</p>
                      <p className="text-[11px] text-zinc-400">{opt.desc}</p>
                    </div>
                  </div>
                  {active && <Check className="h-4 w-4 text-[#A78BFA]" />}
                </button>
              );
            })}
          </div>
        )}

        {activeTool === 'sound' && (
          <div className="absolute inset-x-0 bottom-0 top-14 z-40 rounded-t-3xl overflow-hidden border-t border-zinc-800">
            <MusicPickerPanel
              selectedSound={selectedSound}
              soundVolume={soundVolume}
              originalVolume={originalVolume}
              soundStartSec={soundStartSec}
              videoDurationSec={videoDurationSec || 360}
              onSelectSound={setSelectedSound}
              onChangeSoundVolume={setSoundVolume}
              onChangeOriginalVolume={setOriginalVolume}
              onChangeSoundStartSec={setSoundStartSec}
              onClose={() => setActiveTool('none')}
            />
          </div>
        )}

        {/* Bottom Controls: Batch Item Switcher + Photo / Video Toggle + Your Story + Next */}
        <div className="relative z-30 pb-5 pt-3 px-4 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-3">
          {normalizedBatch && (
            <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar">
              {normalizedBatch.map((item, idx) => (
                <button
                  key={`${item.mediaUrl}-edit-${idx}`}
                  type="button"
                  onClick={() => setBatchIndex(idx)}
                  className={`relative h-11 w-9 rounded-lg overflow-hidden shrink-0 border-2 transition-colors ${
                    idx === batchIndex
                      ? 'border-[#7C3AED] ring-2 ring-[#A78BFA]/50'
                      : 'border-white/25 opacity-75 hover:opacity-100'
                  }`}
                >
                  {item.isVideoFile ? (
                    <video src={item.mediaUrl} muted playsInline className="h-full w-full object-cover" />
                  ) : (
                    <img src={item.mediaUrl} alt={`Clip ${idx + 1}`} className="h-full w-full object-cover" />
                  )}
                  <span className="absolute top-0.5 right-0.5 h-4 min-w-[16px] px-0.5 rounded-full bg-[#7C3AED] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {idx + 1}
                  </span>
                </button>
              ))}
            </div>
          )}
          {/* Photo / Video Toggle */}
          <div className="flex justify-center">
            <div className="inline-grid grid-cols-2 p-1 rounded-xl bg-black/70 border border-white/15">
              <button
                type="button"
                onClick={() => handleTogglePhotoVideo('photo')}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  mediaMode === 'photo' ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Photo
              </button>
              <button
                type="button"
                onClick={() => handleTogglePhotoVideo('video')}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  mediaMode === 'video' ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Film className="h-3.5 w-3.5" />
                Video
              </button>
            </div>
          </div>

          {/* Your Story & Next Buttons */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleYourStory}
              className="min-h-[48px] rounded-xl bg-zinc-900/95 hover:bg-zinc-800 border border-white/20 text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
            >
              <Sparkles className="h-4 w-4 text-[#A78BFA]" />
              Your Story
            </button>

            <button
              type="button"
              onClick={() => {
                soundEngine.stop();
                setPlayingSoundId(null);
                setStep('post');
              }}
              className="min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-lg shadow-[#7C3AED]/30 transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
