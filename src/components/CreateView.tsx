import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  Film,
  Link2,
  Loader2,
  Music2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CATEGORIES, LIVE_CATEGORIES, TRENDING_SOUNDS } from '../data/seedData';
import { getFilterClassName, NATURAL_BRIGHT_CLASS, soundEngine, VIDEO_FILTERS } from '../lib/soundPlayer';
import { reportConnectionWeak } from '../lib/friendlyErrors';
import {
  formatFileSizeMb,
  isValidRemoteVideoUrl,
  MAX_VIDEO_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_MB,
  saveVideoToSupabase,
  validateVideoFileForUpload,
} from '../lib/supabase';
import {
  MAX_FEED_VIDEO_DURATION_SEC,
  trimVideoToMaxDuration,
} from '../lib/mediaCompression';
import {
  LiveCategory,
  PostSubmitResult,
  PostVideoPayload,
  SoundTrack,
  User,
  VideoCategory,
  VideoFilterId,
  VideoPost,
  VideoQualityPreset,
} from '../types';
import { MusicPickerPanel } from './MusicPickerPanel';
import { UserAvatar } from './UserAvatar';

interface CreateViewProps {
  currentUser: User;
  userVideos?: VideoPost[];
  initialMode?: 'video' | 'live';
  initialSoundId?: string;
  remixSource?: VideoPost | null;
  remixType?: 'duet' | 'stitch' | null;
  remixCreatorName?: string;
  onPostVideo: (payload: PostVideoPayload) => Promise<PostSubmitResult> | PostSubmitResult | void;
  onStartLive: (
    title: string,
    category: LiveCategory,
    options?: { videoUrl?: string; coverImage?: string }
  ) => void;
  dataSaver?: boolean;
}

const QUALITY_CONFIGS: Record<
  VideoQualityPreset,
  {
    label: string;
    badge: string;
    width: number;
    height: number;
    frameRate: number;
    videoBitsPerSecond: number;
    audioBitsPerSecond: number;
  }
> = {
  '720p': {
    label: '720p HD',
    badge: '720p HD',
    width: 1280,
    height: 720,
    frameRate: 30,
    videoBitsPerSecond: 3_000_000,
    audioBitsPerSecond: 128_000,
  },
  '1080p': {
    label: '1080p Full HD',
    badge: '1080p HD',
    width: 1920,
    height: 1080,
    frameRate: 30,
    videoBitsPerSecond: 4_500_000,
    audioBitsPerSecond: 128_000,
  },
  '4k': {
    label: '4K Ultra HD',
    badge: '4K UHD',
    width: 2560,
    height: 1440,
    frameRate: 30,
    videoBitsPerSecond: 6_500_000,
    audioBitsPerSecond: 192_000,
  },
};

function getResolutionLabelFromDims(width?: number, height?: number): string {
  const maxDim = Math.max(width || 0, height || 0);
  const minDim = Math.min(width || 0, height || 0);
  if (maxDim >= 3800 || minDim >= 2100) return '4K UHD';
  if (maxDim >= 1900 || minDim >= 1060) return '1080p HD';
  if (maxDim >= 1260 || minDim >= 700) return '720p HD';
  return 'HD';
}

const STUDIO_SAMPLE_CLIPS: { label: string; url: string; category: VideoCategory }[] = [
  {
    label: 'Dance Studio Reel',
    url: '/src/assets/images/creator_dance_stage_1796742345627.jpg',
    category: 'Dance',
  },
  {
    label: 'Vocal Booth Session',
    url: '/src/assets/images/creator_music_studio_1796742346053.jpg',
    category: 'Music',
  },
  {
    label: 'Beauty Ring-Light Clip',
    url: '/src/assets/images/creator_beauty_glam_1796742346912.jpg',
    category: 'Beauty',
  },
];

export const CreateView: React.FC<CreateViewProps> = ({
  currentUser,
  userVideos = [],
  initialMode = 'video',
  initialSoundId,
  remixSource,
  remixType,
  remixCreatorName,
  onPostVideo,
  onStartLive,
  dataSaver = true,
}) => {
  const [mode, setMode] = useState<'video' | 'live'>(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (remixSource) setSourceTab('camera');
  }, [remixSource?.id]);

  useEffect(() => {
    if (!initialSoundId) return;
    const sound = TRENDING_SOUNDS.find((item) => item.id === initialSoundId);
    if (sound) {
      setSelectedSound(sound);
      setSourceTab('camera');
    }
  }, [initialSoundId]);

  // Video Source: camera record vs upload vs preset
  const [sourceTab, setSourceTab] = useState<'upload' | 'camera'>('upload');
  const [uploadedUrl, setUploadedUrl] = useState<string>('');
  const [uploadedFile, setUploadedFile] = useState<File | undefined>(undefined);
  const [isVideoFile, setIsVideoFile] = useState(false);
  const [isRemixRecordingOutput, setIsRemixRecordingOutput] = useState(false);
  const [sampleUrl, setSampleUrl] = useState(STUDIO_SAMPLE_CLIPS[0].url);
  const [caption, setCaption] = useState('');
  const [hashtagsRaw, setHashtagsRaw] = useState('#KampalaCreators #SparkLive');
  const [category, setCategory] = useState<VideoCategory>('Music');
  const [selectedFilter, setSelectedFilter] = useState<VideoFilterId>('none');
  const [selectedSound, setSelectedSound] = useState<SoundTrack | null>(null);
  const [soundVolume, setSoundVolume] = useState<number>(85);
  const [originalVolume, setOriginalVolume] = useState<number>(100);
  const [soundStartSec, setSoundStartSec] = useState<number>(0);
  const [showMusicModal, setShowMusicModal] = useState(false);
  const [playingSoundId, setPlayingSoundId] = useState<string | null>(null);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [uploadedDurationSec, setUploadedDurationSec] = useState<number>(360);
  const [originalDurationSec, setOriginalDurationSec] = useState<number | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoErrorStage, setVideoErrorStage] = useState<'validation' | 'storage' | 'insert' | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStageLabel, setUploadStageLabel] = useState('');
  const cachedUploadRef = useRef<{ videoId?: string; videoUrl?: string; coverUrl?: string } | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  // Camera Recorder state
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [videoQuality, setVideoQuality] = useState<VideoQualityPreset>('720p');
  const [detectedQuality, setDetectedQuality] = useState<string>(dataSaver ? '720p Data Saver' : '720p HD');
  const [recordCameraReady, setRecordCameraReady] = useState(false);
  const [recordCameraError, setRecordCameraError] = useState<string | null>(null);
  const [cameraRetryTick, setCameraRetryTick] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recordVideoRef = useRef<HTMLVideoElement | null>(null);
  const remixSourceVideoRef = useRef<HTMLVideoElement | null>(null);
  const remixSourceImageRef = useRef<HTMLImageElement | null>(null);
  const remixCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const remixAnimationRef = useRef<number | null>(null);
  const remixCaptureStreamRef = useRef<MediaStream | null>(null);
  const audioMixContextRef = useRef<AudioContext | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Go Live setup state
  const [liveTitle, setLiveTitle] = useState('Chilling in Kampala');
  const [liveCategory, setLiveCategory] = useState<LiveCategory>('Chat');
  const [cameraReady, setCameraReady] = useState(false);
  const [liveSourceType, setLiveSourceType] = useState<'camera' | 'video'>('camera');
  const [livePostVideoUrl, setLivePostVideoUrl] = useState('');
  const [livePostCoverUrl, setLivePostCoverUrl] = useState('');
  const [liveVideoUploading, setLiveVideoUploading] = useState(false);
  const [liveVideoError, setLiveVideoError] = useState<string | null>(null);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const liveVideoFileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      soundEngine.stop();
      if (remixAnimationRef.current !== null) cancelAnimationFrame(remixAnimationRef.current);
      remixCaptureStreamRef.current?.getTracks().forEach((track) => track.stop());
      remixCaptureStreamRef.current = null;
      audioMixContextRef.current?.close().catch(() => {});
      audioMixContextRef.current = null;
    };
  }, []);

  // Go Live Camera preview
  useEffect(() => {
    if (mode !== 'live' || liveSourceType !== 'camera') {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = null;
      }
      setCameraReady(false);
      return;
    }

    let cancelled = false;
    if (navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({
          video: {
            facingMode: { ideal: 'user' },
            width: { ideal: dataSaver ? 854 : 1280 },
            height: { ideal: dataSaver ? 480 : 720 },
          },
          audio: false,
        })
        .catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }))
        .then((stream) => {
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          if (liveVideoRef.current) {
            liveVideoRef.current.srcObject = stream;
            liveVideoRef.current.muted = true;
            liveVideoRef.current.play().catch(() => {});
          }
          setCameraReady(true);
        })
        .catch(() => {
          setCameraReady(false);
        });
    }

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [mode, liveSourceType, dataSaver]);

  // Video Camera Recording stream (Full HD / 4K studio constraints)
  useEffect(() => {
    if (mode !== 'video' || sourceTab !== 'camera') {
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
      if (recordVideoRef.current) {
        recordVideoRef.current.srcObject = null;
      }
      setRecordCameraReady(false);
      setRecordCameraError(null);
      return;
    }

    let cancelled = false;
    setRecordCameraReady(false);
    setRecordCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setRecordCameraError('Camera API is unavailable in this browser.');
      return;
    }

    const q = QUALITY_CONFIGS[videoQuality];
    const hdVideoConstraints: MediaTrackConstraints = {
      facingMode: { ideal: facingMode },
      width: { ideal: q.width },
      height: { ideal: q.height },
    };
    const studioAudioConstraints: MediaTrackConstraints = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };

    navigator.mediaDevices
      .getUserMedia({ video: hdVideoConstraints, audio: studioAudioConstraints })
      .catch(() =>
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        })
      )
      .catch(() =>
        navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facingMode } }, audio: false })
      )
      .catch(() =>
        navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      )
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        recordStreamRef.current = stream;
        const videoTrack = stream.getVideoTracks()[0];
        const settings = videoTrack?.getSettings();
        setDetectedQuality(
          settings?.width || settings?.height
            ? getResolutionLabelFromDims(settings.width, settings.height)
            : q.badge
        );
        if (recordVideoRef.current) {
          recordVideoRef.current.srcObject = stream;
          recordVideoRef.current.defaultMuted = true;
          recordVideoRef.current.muted = true;
          recordVideoRef.current.playsInline = true;
          recordVideoRef.current.play().catch(() => {});
        }
        setRecordCameraReady(true);
        setRecordCameraError(null);
      })
      .catch(() => {
        if (!cancelled) {
          setRecordCameraReady(false);
          setRecordCameraError(
            'Camera permission was blocked or no camera was detected. Allow camera access and tap Retry.'
          );
        }
      });

    return () => {
      cancelled = true;
      if (recordTimerRef.current !== null) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
    };
  }, [mode, sourceTab, facingMode, videoQuality, cameraRetryTick]);

  // Ensure srcObject stays attached if element re-renders while stream is active
  useEffect(() => {
    if (recordCameraReady && recordVideoRef.current && recordStreamRef.current) {
      if (recordVideoRef.current.srcObject !== recordStreamRef.current) {
        recordVideoRef.current.srcObject = recordStreamRef.current;
      }
      recordVideoRef.current.muted = true;
      recordVideoRef.current.play().catch(() => {});
    }
  }, [recordCameraReady, sourceTab, mode]);

  useEffect(() => {
    if (cameraReady && liveVideoRef.current && streamRef.current) {
      if (liveVideoRef.current.srcObject !== streamRef.current) {
        liveVideoRef.current.srcObject = streamRef.current;
      }
      liveVideoRef.current.muted = true;
      liveVideoRef.current.play().catch(() => {});
    }
  }, [cameraReady, mode]);

  const startRecording = () => {
    if (!recordStreamRef.current) {
      setVideoError('Camera access is required to record. Or switch to Upload / Presets.');
      return;
    }
    setVideoError(null);
    recordedChunksRef.current = [];
    setRecordSeconds(0);

    try {
      const q = QUALITY_CONFIGS[videoQuality];
      let recordingStream = recordStreamRef.current;
      if (remixSource && remixType) {
        const canvas = document.createElement('canvas');
        canvas.width = 720;
        canvas.height = 1280;
        const ctx =
          canvas.getContext('2d', { alpha: false, desynchronized: true }) ||
          canvas.getContext('2d');
        if (!ctx) throw new Error('Could not prepare the remix video layout.');
        remixCanvasRef.current = canvas;
        const canvasStream = canvas.captureStream(30);
        remixCaptureStreamRef.current = canvasStream;
        recordingStream = canvasStream;

        const drawCover = (
          source: HTMLVideoElement | HTMLImageElement,
          x: number,
          y: number,
          width: number,
          height: number
        ) => {
          const sourceWidth = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
          const sourceHeight = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
          if (!sourceWidth || !sourceHeight) return;
          const scale = Math.max(width / sourceWidth, height / sourceHeight);
          const cropWidth = width / scale;
          const cropHeight = height / scale;
          const cropX = (sourceWidth - cropWidth) / 2;
          const cropY = (sourceHeight - cropHeight) / 2;
          ctx.drawImage(source, cropX, cropY, cropWidth, cropHeight, x, y, width, height);
        };

        const sourceVideo = remixSourceVideoRef.current;
        const sourceImage = remixSourceImageRef.current;
        const sourceElement = remixSource.isVideoFile ? sourceVideo : sourceImage;
        if (remixSource.isVideoFile && (!sourceVideo || sourceVideo.readyState < 2)) {
          throw new Error('Wait for the original video to load before recording your remix.');
        }
        if (!remixSource.isVideoFile && (!sourceImage || !sourceImage.complete || !sourceImage.naturalWidth)) {
          throw new Error('Wait for the original image to load before recording your remix.');
        }
        if (remixType === 'stitch' && sourceVideo) {
          sourceVideo.currentTime = 0;
          sourceVideo.play().catch(() => {});
        }

        const stitchStartedAt = performance.now();
        let lastDrawAt = 0;
        const drawFrame = (now = performance.now()) => {
          remixAnimationRef.current = requestAnimationFrame(drawFrame);
          if (now - lastDrawAt < 30) return;
          lastDrawAt = now;
          ctx.fillStyle = '#090612';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          if (remixType === 'duet') {
            if (sourceElement) drawCover(sourceElement, 0, 0, 360, 1280);
            if (recordVideoRef.current && recordVideoRef.current.readyState >= 2) {
              drawCover(recordVideoRef.current, 360, 0, 360, 1280);
            }
            ctx.fillStyle = '#7C3AED';
            ctx.fillRect(356, 0, 8, 1280);
          } else {
            const elapsed = (performance.now() - stitchStartedAt) / 1000;
            if (elapsed < 3 && sourceElement) {
              drawCover(sourceElement, 0, 0, 720, 1280);
              ctx.fillStyle = 'rgba(0,0,0,0.55)';
              ctx.fillRect(24, 32, 180, 44);
              ctx.fillStyle = '#FFFFFF';
              ctx.font = 'bold 24px sans-serif';
              ctx.fillText('ORIGINAL CLIP', 38, 62);
            } else if (recordVideoRef.current && recordVideoRef.current.readyState >= 2) {
              drawCover(recordVideoRef.current, 0, 0, 720, 1280);
            }
          }
        };
        drawFrame();
      }

      let finalRecordingStream = recordingStream || recordStreamRef.current;
      let pendingAudioMixContext: AudioContext | null = null;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const mixContext = new AudioCtx();
          pendingAudioMixContext = mixContext;
          const mixDestination = mixContext.createMediaStreamDestination();
          const microphoneTracks = recordStreamRef.current.getAudioTracks();
          if (microphoneTracks.length) {
            mixContext
              .createMediaStreamSource(new MediaStream(microphoneTracks))
              .connect(mixDestination);
          }
          const generatedSoundTrack = soundEngine.getCaptureAudioTrack();
          if (generatedSoundTrack && selectedSound) {
            mixContext
              .createMediaStreamSource(new MediaStream([generatedSoundTrack]))
              .connect(mixDestination);
            soundEngine.playLoop(selectedSound, {
              volume: soundVolume / 100,
              startSec: soundStartSec,
              loop: true,
              enableCapture: true,
            });
          }
          const mixedAudioTrack = mixDestination.stream.getAudioTracks()[0];
          if (mixedAudioTrack) {
            finalRecordingStream = new MediaStream([
              ...(recordingStream || recordStreamRef.current).getVideoTracks(),
              mixedAudioTrack,
            ]);
            audioMixContextRef.current = mixContext;
            pendingAudioMixContext = null;
          } else {
            mixContext.close().catch(() => {});
            pendingAudioMixContext = null;
          }
        } else if (remixCaptureStreamRef.current) {
          recordStreamRef.current.getAudioTracks().forEach((track) => remixCaptureStreamRef.current?.addTrack(track));
        }
      } catch {
        pendingAudioMixContext?.close().catch(() => {});
        pendingAudioMixContext = null;
        // If audio mixing is unavailable, preserve microphone audio in the remix canvas stream.
        if (remixCaptureStreamRef.current) {
          recordStreamRef.current.getAudioTracks().forEach((track) => remixCaptureStreamRef.current?.addTrack(track));
        }
      }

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
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(finalRecordingStream, {
          ...(supportedMime ? { mimeType: supportedMime } : {}),
          videoBitsPerSecond: dataSaver ? Math.min(q.videoBitsPerSecond, 2_500_000) : q.videoBitsPerSecond,
          audioBitsPerSecond: dataSaver ? 96_000 : q.audioBitsPerSecond,
        });
      } catch {
        recorder = supportedMime
          ? new MediaRecorder(finalRecordingStream, { mimeType: supportedMime })
          : new MediaRecorder(finalRecordingStream);
      }
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data);
        }
      };
      recorder.onerror = () => {
        if (remixAnimationRef.current !== null) cancelAnimationFrame(remixAnimationRef.current);
        remixAnimationRef.current = null;
        remixCaptureStreamRef.current?.getTracks().forEach((track) => track.stop());
        remixCaptureStreamRef.current = null;
        remixCanvasRef.current = null;
        soundEngine.stop();
        audioMixContextRef.current?.close().catch(() => {});
        audioMixContextRef.current = null;
        if (recordTimerRef.current !== null) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        recordedChunksRef.current = [];
        setIsRecording(false);
        setVideoError('Recording interrupted on this device. Please try again.');
      };
      recorder.onstop = () => {
        if (remixAnimationRef.current !== null) cancelAnimationFrame(remixAnimationRef.current);
        remixAnimationRef.current = null;
        remixCaptureStreamRef.current?.getTracks().forEach((track) => track.stop());
        remixCaptureStreamRef.current = null;
        remixCanvasRef.current = null;
        remixSourceVideoRef.current?.pause();
        soundEngine.stop();
        audioMixContextRef.current?.close().catch(() => {});
        audioMixContextRef.current = null;
        const mime =
          recorder.mimeType ||
          recordedChunksRef.current.find((chunk) => chunk.type)?.type ||
          supportedMime ||
          'video/webm';
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        recordedChunksRef.current = [];
        if (blob.size < 1024) {
          setVideoError('The camera did not produce a playable recording. Please record again.');
          setIsRecording(false);
          if (recordTimerRef.current !== null) {
            window.clearInterval(recordTimerRef.current);
            recordTimerRef.current = null;
          }
          return;
        }
        const ext = mime.includes('mp4') ? 'mp4' : mime.includes('quicktime') ? 'mov' : 'webm';
        const recordedFile = new File([blob], `spark-cam-${Date.now()}.${ext}`, { type: mime });
        const url = URL.createObjectURL(recordedFile);
        setUploadedFile(recordedFile);
        setUploadedUrl(url);
        setIsVideoFile(true);
        setIsRemixRecordingOutput(Boolean(remixSource && remixType));
        setSourceTab('upload');
        setIsRecording(false);
        if (recordTimerRef.current !== null) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start(1000);
      setIsRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          const next = s + 1;
          if (next >= 360) {
            stopRecording();
          }
          return next;
        });
      }, 1000);
    } catch (error) {
      if (remixAnimationRef.current !== null) cancelAnimationFrame(remixAnimationRef.current);
      remixAnimationRef.current = null;
      remixCaptureStreamRef.current?.getTracks().forEach((track) => track.stop());
      remixCaptureStreamRef.current = null;
      audioMixContextRef.current?.close().catch(() => {});
      audioMixContextRef.current = null;
      soundEngine.stop();
      console.error('[SPARK Camera]', error);
      setVideoError('Camera recording is not supported in this browser. Try uploading a video file.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  // Sync uploaded preview video sound/volume/mute/play state with selected music
  useEffect(() => {
    const pv = previewVideoRef.current;
    if (pv) {
      pv.muted = previewMuted;
      pv.volume = Math.max(0, Math.min(1, originalVolume / 100));
    }
    soundEngine.setVolume(soundVolume / 100);
    soundEngine.setMuted(previewMuted);
  }, [previewMuted, originalVolume, soundVolume]);

  useEffect(() => {
    if (!selectedSound || sourceTab !== 'upload' || !uploadedUrl || !isVideoFile || showMusicModal) {
      return;
    }
    const pv = previewVideoRef.current;
    if (!pv || pv.paused) return;
    soundEngine.playLoop(selectedSound, {
      volume: soundVolume / 100,
      muted: previewMuted,
      startSec: soundStartSec,
      loop: true,
      preserveIfSame: true,
    });
  }, [selectedSound, sourceTab, uploadedUrl, isVideoFile, showMusicModal, soundStartSec, soundVolume, previewMuted]);

  const handleToggleSoundPreview = (track: SoundTrack) => {
    if (playingSoundId === track.id) {
      soundEngine.stop();
      setPlayingSoundId(null);
    } else {
      soundEngine.playLoop(track, {
        volume: soundVolume / 100,
        startSec: soundStartSec,
        loop: false,
      });
      setPlayingSoundId(track.id);
      setSelectedSound(track);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    const detectedVideo =
      file.type.startsWith('video/') ||
      /\.(mp4|mov|webm|m4v|3gp|mkv|avi|ogg)$/i.test(file.name);

    cachedUploadRef.current = null;
    setVideoError(null);
    setVideoErrorStage(null);

    const acceptFile = (durSec = 360, origDur?: number, preValidationError?: string) => {
      const willAutoTrim = Boolean(origDur && origDur > 360);
      setUploadedFile(file);
      setUploadedUrl(url);
      setIsVideoFile(detectedVideo);
      setUploadedDurationSec(durSec);
      setOriginalDurationSec(willAutoTrim ? origDur! : null);
      setIsRemixRecordingOutput(false);
      setSourceTab('upload');
      if (preValidationError) {
        setVideoError(preValidationError);
        setVideoErrorStage('validation');
      } else {
        setVideoError(null);
        setVideoErrorStage(null);
      }
    };

    if (!detectedVideo) {
      acceptFile(360);
      return;
    }

    const validation = validateVideoFileForUpload(file);
    const preErr = !validation.ok && !validation.tooLarge ? validation.error : undefined;

    if (!validation.ok && !validation.tooLarge) {
      acceptFile(360, undefined, preErr);
      return;
    }

    let settled = false;
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.muted = true;
    const finishProbe = (durSec: number, origDur?: number) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      probe.src = '';
      acceptFile(durSec, origDur, preErr);
    };
    const timer = window.setTimeout(() => finishProbe(360), 2500);
    probe.onloadedmetadata = () => {
      const rawDur = probe.duration;
      if (Number.isFinite(rawDur) && rawDur > 360) {
        finishProbe(360, rawDur);
        return;
      }
      finishProbe(Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : 360);
    };
    probe.onerror = () => finishProbe(360);
    probe.src = url;
  };

  const submitPost = async () => {
    if (isUploading) return;
    setVideoError(null);
    setVideoErrorStage(null);

    if (remixSource && remixType && !isRemixRecordingOutput) {
      setVideoError('For a Duet or Stitch, record your contribution with the camera so SPARK can combine it with the source clip.');
      setVideoErrorStage('validation');
      return;
    }

    const mediaUrl = uploadedUrl || sampleUrl;
    const isPostingVideo = uploadedUrl ? isVideoFile : false;
    const needsAutoCut = Boolean(isPostingVideo && originalDurationSec && originalDurationSec > 360);
    let forceShrinkBigVideo = false;

    if (isPostingVideo && uploadedFile && !cachedUploadRef.current?.videoUrl) {
      const validation = validateVideoFileForUpload(uploadedFile);
      if (!validation.ok) {
        if (validation.tooLarge) {
          forceShrinkBigVideo = true;
        } else {
          console.error('[SPARK CreateView Validation]', validation.error, uploadedFile);
          setVideoError(validation.error || 'Invalid video file.');
          setVideoErrorStage('validation');
          return;
        }
      }
    }

    const parsedTags = hashtagsRaw
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t : `#${t}`));

    const trimmedCaption = caption.trim();
    soundEngine.stop();
    setPlayingSoundId(null);

    setIsUploading(true);
    setUploadProgress(2);
    setUploadStageLabel(
      cachedUploadRef.current?.videoUrl
        ? 'Retrying post save...'
        : isPostingVideo
        ? 'Uploading video...'
        : 'Uploading photo...'
    );

    try {
      const draftVideoId = cachedUploadRef.current?.videoId || `vid-${Date.now()}`;
      cachedUploadRef.current = {
        ...cachedUploadRef.current,
        videoId: draftVideoId,
      };

      const result = await onPostVideo({
        videoId: draftVideoId,
        title: trimmedCaption ? trimmedCaption.slice(0, 40) : 'New SPARK video',
        caption: trimmedCaption,
        hashtags: parsedTags.length ? parsedTags : ['#SparkLive'],
        category,
        mediaUrl: cachedUploadRef.current?.videoUrl || mediaUrl,
        sourceFile: cachedUploadRef.current?.videoUrl
          ? undefined
          : uploadedUrl
          ? uploadedFile
          : undefined,
        isVideoFile: isPostingVideo,
        soundId: selectedSound?.id,
        soundName: selectedSound
          ? `${selectedSound.title} - ${selectedSound.artist}`
          : 'Original sound',
        soundPreviewUrl: selectedSound?.previewUrl,
        soundDurationSec: selectedSound?.durationSec,
        soundVolume,
        originalVolume,
        soundStartSec,
        filterId: selectedFilter,
        qualityLabel: uploadedUrl ? detectedQuality : dataSaver ? '360p Lite' : '720p',
        liteMode: Boolean(dataSaver),
        compressDataSaver: Boolean(forceShrinkBigVideo || dataSaver),
        ...((needsAutoCut || forceShrinkBigVideo || (isPostingVideo && Boolean(uploadedFile) && Boolean(dataSaver))) && !cachedUploadRef.current?.videoUrl
          ? {
              trimStartSec: 0,
              trimEndSec: 360,
              needsClientProcess: true,
              forceCompress: forceShrinkBigVideo,
            }
          : {}),
        preUploadedVideoUrl: cachedUploadRef.current?.videoUrl,
        preUploadedCoverUrl: cachedUploadRef.current?.coverUrl,
        onProgress: (pct, label) => {
          setUploadProgress(Math.max(0, Math.min(100, Math.round(pct))));
          if (label) setUploadStageLabel(label);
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
        const exactErr = result.error || 'Upload failed. Please try again.';
        console.error('[SPARK CreateView Submit Error]', exactErr, result);
        setVideoErrorStage(result.stage || (cachedUploadRef.current?.videoUrl ? 'insert' : 'storage'));
        setVideoError(exactErr);
        return;
      }

      setUploadProgress(100);
      cachedUploadRef.current = null;
      setUploadedUrl('');
      setUploadedFile(undefined);
      setCaption('');
    } catch (err) {
      const exactErr =
        err instanceof Error && err.message ? err.message : 'Upload failed. Please try again.';
      console.error('[SPARK CreateView Submit Error]', err);
      setVideoErrorStage('storage');
      setVideoError(exactErr);
    } finally {
      setIsUploading(false);
    }
  };

  const handlePost = (e: React.FormEvent) => {
    e.preventDefault();
    void submitPost();
  };

  const filterClass = getFilterClassName(selectedFilter);

  return (
    <div className="h-full w-full overflow-y-auto bg-black text-white px-4 py-5 lg:px-10 lg:py-8">
      <div className="max-w-2xl mx-auto space-y-6 pb-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight">
              Creator Studio
            </h1>
            <p className="text-xs text-zinc-400">
              Record with filters, pick trending music, or Go Live
            </p>
          </div>

          {/* Mode Toggle: Post Video vs Go Live */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-xl sm:w-64">
            <button
              type="button"
              onClick={() => {
                soundEngine.stop();
                setPlayingSoundId(null);
                setMode('video');
              }}
              className={`min-h-[42px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'video'
                  ? 'bg-white text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Film className="h-4 w-4" />
              Post Video
            </button>
            <button
              type="button"
              onClick={() => {
                soundEngine.stop();
                setPlayingSoundId(null);
                setMode('live');
              }}
              className={`min-h-[42px] px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                mode === 'live'
                  ? 'bg-[#8000FF] text-white shadow-md shadow-[#8000FF]/40'
                  : 'bg-[#8000FF]/20 text-[#E9D5FF] hover:bg-[#8000FF]/35 hover:text-white'
              }`}
            >
              <Radio className="h-4 w-4" />
              Go Live
            </button>
          </div>
        </div>

        {mode === 'video' ? (
          <form onSubmit={handlePost} className="space-y-5">
            {remixSource && remixType && (
              <div className="rounded-2xl border border-[#7C3AED]/50 bg-[#7C3AED]/10 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-[#C4B5FD]">
                    {remixType === 'duet' ? 'Duet with this creator' : 'Stitch this video'}
                  </p>
                  <span className="text-[10px] text-zinc-400">Original creator credited</span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="h-20 w-14 shrink-0 overflow-hidden rounded-lg bg-black">
                    {remixSource.isVideoFile ? (
                      <video ref={remixSourceVideoRef} src={remixSource.mediaUrl} crossOrigin="anonymous" muted autoPlay loop playsInline className="h-full w-full object-cover" />
                    ) : (
                      <img ref={remixSourceImageRef} src={remixSource.mediaUrl} crossOrigin="anonymous" alt={remixSource.title} className="h-full w-full object-cover" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{remixSource.title}</p>
                    <p className="text-xs text-zinc-300">By {remixCreatorName || 'SPARK creator'}</p>
                    <p className="text-[11px] text-zinc-400 mt-1">
                      {remixType === 'duet'
                        ? 'Your camera recording is combined side-by-side with this source video.'
                        : 'SPARK places the first 3 seconds of this source before your recorded response.'}
                    </p>
                    <p className="mt-1 text-[10px] text-zinc-500">Your microphone and selected SPARK sound are recorded. Original source audio is muted in this first version.</p>
                  </div>
                </div>
              </div>
            )}
            {/* Source Switch: Upload / Presets vs Record Camera */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSourceTab('upload')}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                  sourceTab === 'upload'
                    ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                }`}
              >
                <Upload className="h-4 w-4 text-[#A78BFA]" />
                Upload / Studio Clips
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('camera')}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                  sourceTab === 'camera'
                    ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white'
                }`}
              >
                <Camera className="h-4 w-4 text-[#A78BFA]" />
                Record with Camera
              </button>
            </div>

            {/* Preview / Recorder Stage */}
            <div className="grid sm:grid-cols-2 gap-4 items-start">
              <div className="aspect-[9/16] max-h-[360px] w-full mx-auto rounded-2xl overflow-hidden bg-zinc-950 border border-zinc-800 relative">
                {sourceTab === 'camera' ? (
                  <>
                    <video
                      ref={recordVideoRef}
                      autoPlay
                      muted
                      playsInline
                      onLoadedMetadata={(e) => {
                        e.currentTarget.muted = true;
                        e.currentTarget.play().catch(() => {});
                      }}
                      className={`h-full w-full object-cover ${
                        facingMode === 'user' ? 'scale-x-[-1]' : ''
                      } ${filterClass}`}
                    />
                    {!recordCameraReady && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center space-y-3 bg-zinc-950">
                        <Camera className="h-8 w-8 text-[#A78BFA]" />
                        <p className="text-xs font-semibold text-white">
                          {recordCameraError ? 'Camera Unavailable' : 'Starting camera preview...'}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {recordCameraError ||
                            'Allow camera access in your browser to see yourself and record directly.'}
                        </p>
                        {recordCameraError && (
                          <button
                            type="button"
                            onClick={() => setCameraRetryTick((n) => n + 1)}
                            className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-xs font-semibold text-white"
                          >
                            Retry Camera
                          </button>
                        )}
                      </div>
                    )}

                    {/* Top Camera Controls: Timer, Quality & Flip */}
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                      {isRecording ? (
                        <span className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-mono font-bold flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
                          {String(Math.floor(recordSeconds / 60)).padStart(2, '0')}:{String(recordSeconds % 60).padStart(2, '0')} · {detectedQuality}
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-white">
                          {recordCameraReady ? `${detectedQuality} Ready` : 'Camera'}
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={isRecording}
                        onClick={() =>
                          setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))
                        }
                        aria-label="Flip camera"
                        className="h-9 w-9 rounded-full bg-black/65 backdrop-blur-md border border-white/20 flex items-center justify-center text-white disabled:opacity-50"
                      >
                        <RefreshCw className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Quality Selector Bar (720p / 1080p HD / 4K UHD) */}
                    {!isRecording && (
                      <div className="absolute bottom-20 left-3 right-3 flex items-center justify-center gap-1.5">
                        {(['720p', '1080p', '4k'] as VideoQualityPreset[]).map((preset) => {
                          const active = videoQuality === preset;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setVideoQuality(preset)}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-colors border ${
                                active
                                  ? 'bg-[#7C3AED] border-[#A78BFA] text-white'
                                  : 'bg-black/65 border-white/15 text-zinc-300 hover:text-white'
                              }`}
                            >
                              {preset === '4k' ? '4K UHD' : preset === '1080p' ? '1080p HD' : '720p'}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Record / Stop Button */}
                    <div className="absolute bottom-4 left-0 right-0 flex justify-center">
                      {isRecording ? (
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="h-14 px-5 rounded-full bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-2 shadow-xl"
                        >
                          <Square className="h-4 w-4 fill-white" />
                          Stop Recording
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={startRecording}
                          className="h-14 w-14 rounded-full bg-red-600 hover:bg-red-500 border-4 border-white/80 shadow-xl flex items-center justify-center"
                          aria-label="Start recording"
                        >
                          <span className="h-5 w-5 rounded-full bg-white" />
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    {uploadedUrl && isVideoFile ? (
                      <>
                        <video
                          ref={previewVideoRef}
                          src={uploadedUrl}
                          controls
                          playsInline
                          preload="auto"
                          onLoadedMetadata={(e) => {
                            const v = e.currentTarget;
                            v.muted = previewMuted;
                            v.volume = Math.max(0, Math.min(1, originalVolume / 100));
                            setDetectedQuality(
                              getResolutionLabelFromDims(v.videoWidth, v.videoHeight)
                            );
                            if (Number.isFinite(v.duration) && v.duration > 0) {
                              setUploadedDurationSec(Math.round(v.duration));
                            }
                          }}
                          onPlay={(e) => {
                            const v = e.currentTarget;
                            if (selectedSound) {
                              soundEngine.playLoop(selectedSound, {
                                volume: soundVolume / 100,
                                muted: previewMuted || v.muted,
                                startSec: soundStartSec,
                                loop: true,
                                preserveIfSame: true,
                              });
                              soundEngine.syncToVideoTime(v.currentTime, soundStartSec, false);
                            }
                          }}
                          onPause={() => {
                            if (selectedSound) soundEngine.pause();
                          }}
                          onEnded={() => {
                            if (selectedSound) soundEngine.stop();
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
                          onVolumeChange={(e) => {
                            const v = e.currentTarget;
                            setPreviewMuted(v.muted);
                            soundEngine.setMuted(v.muted);
                          }}
                          className={`h-full w-full object-cover ${filterClass}`}
                        />
                        <button
                          type="button"
                          onClick={() => setPreviewMuted((m) => !m)}
                          aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
                          className="absolute top-3 right-3 z-20 h-8 w-8 rounded-full bg-black/70 border border-white/20 flex items-center justify-center text-white"
                        >
                          {previewMuted ? (
                            <VolumeX className="h-4 w-4" />
                          ) : (
                            <Volume2 className="h-4 w-4" />
                          )}
                        </button>
                      </>
                    ) : (
                      <img
                        src={uploadedUrl || sampleUrl}
                        alt="Video preview"
                        onLoad={(e) => {
                          if (uploadedUrl) {
                            const img = e.currentTarget;
                            setDetectedQuality(
                              getResolutionLabelFromDims(img.naturalWidth, img.naturalHeight)
                            );
                          } else {
                            setDetectedQuality('1080p HD');
                          }
                        }}
                        className={`h-full w-full object-cover ${filterClass}`}
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md border border-white/15 text-[10px] font-bold text-[#C4B5FD]">
                      {uploadedUrl
                        ? `${detectedQuality}${uploadedFile ? ` · ${formatFileSizeMb(uploadedFile.size)}` : ''}`
                        : '1080p HD Studio'}
                    </div>
                    <div className="absolute bottom-3 left-3 right-3 space-y-1.5">
                      <label className="w-full min-h-[44px] rounded-xl bg-black/75 backdrop-blur-md border border-white/20 text-xs font-semibold text-white flex items-center justify-center gap-2 cursor-pointer hover:border-[#7C3AED]">
                        <Upload className="h-4 w-4 text-[#A78BFA]" />
                        {uploadedUrl ? 'Change Photo / Video' : `Gallery (Videos & Photos · Max ${MAX_VIDEO_UPLOAD_MB} MB)`}
                        <input
                          type="file"
                          accept="image/*,video/*"
                          onChange={handleFileChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-4">
                {/* Photo & Video Filters (20 Presets with Live Preview) */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-[#A78BFA]" />
                      Photo &amp; Video Filters ({VIDEO_FILTERS.length})
                    </p>
                    <span className="text-[11px] font-semibold text-[#C4B5FD]">
                      {VIDEO_FILTERS.find((f) => f.id === selectedFilter)?.label || 'Original'}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-1">
                    {VIDEO_FILTERS.map((f) => {
                      const active = selectedFilter === f.id;
                      const previewImg = !isVideoFile && (uploadedUrl || sampleUrl) ? (uploadedUrl || sampleUrl) : sampleUrl;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setSelectedFilter(f.id)}
                          className={`rounded-xl overflow-hidden border text-left transition-all ${
                            active
                              ? 'border-[#7C3AED] ring-2 ring-[#7C3AED]/50 bg-[#7C3AED]/15'
                              : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
                          }`}
                        >
                          <div className="aspect-square w-full overflow-hidden bg-zinc-950">
                            <img
                              src={previewImg}
                              alt={f.label}
                              className={`h-full w-full object-cover ${f.className}`}
                              referrerPolicy="no-referrer"
                            />
                          </div>
                          <p
                            className={`px-1.5 py-1 text-[10px] font-semibold truncate text-center ${
                              active ? 'text-white' : 'text-zinc-300'
                            }`}
                          >
                            {f.label}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Studio Presets */}
                <div>
                  <p className="text-xs font-medium text-zinc-400 mb-2">
                    Or pick a studio reel preset
                  </p>
                  <div className="space-y-2">
                    {STUDIO_SAMPLE_CLIPS.map((clip) => (
                      <button
                        key={clip.label}
                        type="button"
                        onClick={() => {
                          setSourceTab('upload');
                          setUploadedUrl('');
                          setIsVideoFile(false);
                          setSampleUrl(clip.url);
                          setCategory(clip.category);
                        }}
                        className={`w-full min-h-[42px] px-3 rounded-xl border text-left text-xs font-medium flex items-center justify-between transition-colors ${
                          !uploadedUrl && sampleUrl === clip.url
                            ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                            : 'border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Video className="h-3.5 w-3.5 text-[#A78BFA]" />
                          {clip.label}
                        </span>
                        <span className="text-zinc-500">{clip.category}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Category */}
                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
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
              </div>
            </div>

            {/* Add Music / Sounds Picker */}
            <div className="rounded-2xl bg-zinc-950 border border-zinc-800 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <p className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Music2 className="h-4 w-4 text-[#A78BFA]" />
                    {selectedSound
                      ? `Now using: ${selectedSound.title} - ${selectedSound.artist}`
                      : 'Original sound only'}
                  </p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">
                    {selectedSound
                      ? `Music ${soundVolume}% / Video ${originalVolume}% · Start ${soundStartSec}s`
                      : 'Search any song worldwide or pick Afrobeats, Amapiano, Gospel, Hip Hop, Comedy, or Uganda sounds'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMusicModal(true)}
                  className="px-3.5 py-2 rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Music2 className="h-3.5 w-3.5" />
                  Add Music / Sounds
                </button>
              </div>

              {selectedSound && (
                <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-800/80">
                  <div>
                    <div className="flex justify-between text-[11px] text-zinc-300 mb-1">
                      <span>Music Volume</span>
                      <span className="font-mono font-bold">{soundVolume}%</span>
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
                    <div className="flex justify-between text-[11px] text-zinc-300 mb-1">
                      <span>Original Video Volume</span>
                      <span className="font-mono font-bold">{originalVolume}%</span>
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
                  <div>
                    <div className="flex justify-between text-[11px] text-zinc-300 mb-1">
                      <span>Trim Music Start Point</span>
                      <span className="font-mono font-bold text-[#C4B5FD]">{soundStartSec}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={(() => {
                        if (selectedSound?.durationSec && selectedSound.durationSec > 5) {
                          return Math.max(10, Math.floor(selectedSound.durationSec - 5));
                        }
                        const parts = (selectedSound?.duration || '').split(':').map(Number);
                        if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
                          return Math.max(10, parts[0] * 60 + parts[1] - 5);
                        }
                        return 180;
                      })()}
                      step={1}
                      value={soundStartSec}
                      onChange={(e) => setSoundStartSec(Number(e.target.value))}
                      className="w-full accent-[#8000FF] cursor-pointer"
                    />
                  </div>
                </div>
              )}

              <div className="grid sm:grid-cols-2 gap-2">
                {TRENDING_SOUNDS.slice(0, 4).map((track) => {
                  const isSelected = selectedSound?.id === track.id;
                  const isPlaying = playingSoundId === track.id;
                  return (
                    <div
                      key={track.id}
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'border-[#8000FF] bg-[#8000FF]/15'
                          : 'border-zinc-800 bg-zinc-900'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedSound(track)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-xs font-semibold text-white truncate">
                          {track.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          {track.artist} · {track.useCount || track.duration}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSoundPreview(track)}
                        aria-label={isPlaying ? `Stop ${track.title}` : `Preview ${track.title}`}
                        className="h-8 w-8 rounded-full bg-zinc-800 hover:bg-[#8000FF] text-white flex items-center justify-center shrink-0 transition-colors"
                      >
                        {isPlaying ? (
                          <Pause className="h-3.5 w-3.5" />
                        ) : (
                          <Play className="h-3.5 w-3.5 ml-0.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Caption
              </label>
              <textarea
                rows={3}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Describe your video, talent, or availability..."
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                Hashtags
              </label>
              <input
                type="text"
                value={hashtagsRaw}
                onChange={(e) => setHashtagsRaw(e.target.value)}
                placeholder="#AfrobeatsUG #KampalaCreators"
                className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
            </div>

            {uploadedFile && (
              <div className="space-y-2">
                <div className="rounded-xl bg-zinc-900/80 border border-zinc-800 px-3.5 py-2 flex items-center justify-between text-xs text-zinc-300">
                  <span className="truncate pr-2 font-medium">{uploadedFile.name}</span>
                  <span className="font-mono text-white font-semibold shrink-0">
                    {formatFileSizeMb(uploadedFile.size)}
                    {isVideoFile ? ` (Max ${MAX_VIDEO_UPLOAD_MB} MB)` : ''}
                  </span>
                </div>
                {isVideoFile && uploadedFile.size > MAX_VIDEO_UPLOAD_BYTES && (
                  <div className="rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 px-3.5 py-2 text-xs text-[#E9D5FF]">
                    Big video ({formatFileSizeMb(uploadedFile.size)}) — SPARK will trim &amp; compress it in the background when posted.
                  </div>
                )}
                {originalDurationSec && originalDurationSec > 360 && (
                  <div className="rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 px-3.5 py-2 text-xs text-[#E9D5FF]">
                    Video is {Math.ceil(originalDurationSec)}s — it will be automatically cut to 6:00 (360s) when posted.
                  </div>
                )}
              </div>
            )}

            <div className="sticky bottom-0 z-20 -mx-4 px-4 lg:-mx-10 lg:px-10 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-black/95 backdrop-blur-md border-t border-zinc-900 space-y-2.5">
              {isUploading && (
                <div className="rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/40 p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-white">
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-[#C4B5FD]" />
                      {uploadStageLabel || 'Uploading...'}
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

              {videoError && (
                <div className="rounded-xl bg-zinc-900 border border-zinc-700/80 p-3.5 space-y-2.5 text-xs text-zinc-200 max-h-36 overflow-y-auto">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="min-w-0 space-y-1">
                      <p className="font-bold text-white">
                        {videoErrorStage === 'validation'
                          ? 'Video check'
                          : 'Post failed'}
                      </p>
                      <p className="break-words text-[11px] leading-relaxed text-zinc-300">{videoError}</p>
                    </div>
                  </div>
                  {videoErrorStage !== 'validation' && (
                    <button
                      type="button"
                      disabled={isUploading}
                      onClick={() => void submitPost()}
                      className="w-full min-h-[40px] rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {cachedUploadRef.current?.videoUrl
                        ? 'Retry Save Post'
                        : 'Retry Upload'}
                    </button>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={isUploading}
                className="w-full min-h-[48px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Uploading {uploadProgress}%...
                  </>
                ) : (
                  'Post to Home Feed & Profile'
                )}
              </button>
            </div>
          </form>
        ) : (
          /* Go Live Setup */
          <div className="space-y-5">
            <div className="grid sm:grid-cols-2 gap-5 items-center">
              <div className="aspect-[9/16] max-h-[360px] w-full mx-auto rounded-3xl overflow-hidden bg-zinc-950 border border-[#7C3AED]/40 relative">
                {liveSourceType === 'video' &&
                livePostVideoUrl &&
                isValidRemoteVideoUrl(livePostVideoUrl.trim()) ? (
                  <video
                    src={livePostVideoUrl.trim()}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <>
                    <video
                      ref={liveVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className={`h-full w-full object-cover scale-x-[-1] ${NATURAL_BRIGHT_CLASS} ${
                        cameraReady ? 'opacity-100' : 'opacity-0 pointer-events-none'
                      }`}
                    />
                    {!cameraReady && (
                      <div className="absolute inset-0 flex items-center justify-center bg-zinc-950">
                        {currentUser.avatar ? (
                          <img
                            src={currentUser.avatar}
                            alt="Live camera preview"
                            className={`h-full w-full object-cover ${NATURAL_BRIGHT_CLASS}`}
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <UserAvatar
                            src=""
                            name={currentUser.name}
                            email={currentUser.email}
                            className="h-24 w-24 rounded-full"
                          />
                        )}
                      </div>
                    )}
                  </>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent pointer-events-none" />
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-black/60 backdrop-blur-md border border-white/15 flex items-center gap-1.5 text-xs text-white">
                  {liveSourceType === 'video' ? (
                    <Film className="h-3.5 w-3.5 text-[#A78BFA]" />
                  ) : (
                    <Camera className="h-3.5 w-3.5 text-[#A78BFA]" />
                  )}
                  <span>
                    {liveSourceType === 'video'
                      ? livePostVideoUrl
                        ? 'Live Video Ready'
                        : 'Select Video'
                      : cameraReady
                      ? 'Camera Live Preview'
                      : 'Studio Preview Ready'}
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl bg-[#7C3AED]/10 border border-[#7C3AED]/30 p-4 space-y-1.5">
                  <p className="text-xs font-bold text-[#C4B5FD] flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" />
                    Post Videos on Live &amp; Earn Gifts
                  </p>
                  <p className="text-xs text-zinc-300 leading-relaxed">
                    Stream live with your camera or post a video on Live so viewers can watch, comment, and send gifts &amp; coins.
                  </p>
                </div>

                {/* Broadcast Source Switch */}
                <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-zinc-900 border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      setLiveVideoError(null);
                      setLiveSourceType('camera');
                    }}
                    className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      liveSourceType === 'camera'
                        ? 'bg-[#7C3AED] text-white'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    <Camera className="h-3.5 w-3.5" />
                    Camera Live
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveVideoError(null);
                      setLiveSourceType('video');
                    }}
                    className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                      liveSourceType === 'video'
                        ? 'bg-[#7C3AED] text-white'
                        : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    <Video className="h-3.5 w-3.5" />
                    Post Video Live
                  </button>
                </div>

                <input
                  ref={liveVideoFileInputRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const preValidation = validateVideoFileForUpload(file);
                    if (!preValidation.ok) {
                      setLiveVideoError(preValidation.error || 'Unsupported video file.');
                      return;
                    }
                    setLiveVideoError(null);
                    setLiveVideoUploading(true);
                    try {
                      let uploadFile = file;
                      let trimmedClip = false;
                      const rawDur = await new Promise<number>((resolve) => {
                        let settled = false;
                        const probeUrl = URL.createObjectURL(file);
                        const probe = document.createElement('video');
                        probe.preload = 'metadata';
                        probe.muted = true;
                        const done = (d: number) => {
                          if (settled) return;
                          settled = true;
                          window.clearTimeout(timer);
                          URL.revokeObjectURL(probeUrl);
                          resolve(d);
                        };
                        const timer = window.setTimeout(() => done(0), 2500);
                        probe.onloadedmetadata = () =>
                          done(Number.isFinite(probe.duration) ? probe.duration : 0);
                        probe.onerror = () => done(0);
                        probe.src = probeUrl;
                      });

                      if (rawDur > MAX_FEED_VIDEO_DURATION_SEC) {
                        const trimmed = await trimVideoToMaxDuration(
                          file,
                          MAX_FEED_VIDEO_DURATION_SEC
                        ).catch(() => null);
                        if (trimmed?.file) {
                          uploadFile = trimmed.file;
                          trimmedClip = true;
                        }
                      }

                      const validation = validateVideoFileForUpload(uploadFile);
                      if (!validation.ok) {
                        setLiveVideoError(validation.error || 'Unsupported video file.');
                        return;
                      }

                      const vidId = `vid-live-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
                      const res = await saveVideoToSupabase(
                        {
                          id: vidId,
                          creatorId: currentUser.id,
                          country: currentUser.country || 'Uganda',
                          title: liveTitle.trim() || uploadFile.name.replace(/\.[^.]+$/, '') || 'Live Video',
                          caption: liveTitle.trim() || 'Live Video',
                          hashtags: ['#spark', '#live'],
                          category: 'Dance',
                          mediaUrl: URL.createObjectURL(uploadFile),
                          soundName: 'Original Sound',
                          isVideoFile: true,
                          ...(rawDur > MAX_FEED_VIDEO_DURATION_SEC && !trimmedClip
                            ? { trimStartSec: 0, trimEndSec: MAX_FEED_VIDEO_DURATION_SEC }
                            : {}),
                          likesCount: 0,
                          likedByMe: false,
                          sharesCount: 0,
                          comments: [],
                          createdAt: new Date().toISOString(),
                        },
                        uploadFile
                      );
                      if (res.savedRemote && res.videoUrl) {
                        setLivePostVideoUrl(res.videoUrl);
                        if (res.coverUrl) setLivePostCoverUrl(res.coverUrl);
                      } else {
                        reportConnectionWeak('CreateView live video upload', res.error);
                      }
                    } catch (err) {
                      reportConnectionWeak('CreateView live video upload', err);
                    } finally {
                      setLiveVideoUploading(false);
                    }
                  }}
                />

                {liveSourceType === 'video' && (
                  <div className="space-y-2.5 rounded-2xl bg-zinc-900/70 border border-zinc-800 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">Video to stream</span>
                      <button
                        type="button"
                        disabled={liveVideoUploading}
                        onClick={() => liveVideoFileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-60 text-white text-[11px] font-bold flex items-center gap-1.5"
                      >
                        {liveVideoUploading ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Uploading...
                          </>
                        ) : (
                          <>
                            <Upload className="h-3.5 w-3.5" />
                            Upload Video
                          </>
                        )}
                      </button>
                    </div>
                    <div className="relative">
                      <Link2 className="h-3.5 w-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="url"
                        value={livePostVideoUrl}
                        onChange={(e) => {
                          setLiveVideoError(null);
                          setLivePostVideoUrl(e.target.value);
                        }}
                        placeholder="Or paste video URL (https://...)"
                        className="w-full h-10 rounded-xl bg-zinc-950 border border-zinc-800 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                      />
                    </div>
                    {userVideos.filter((v) => v.isVideoFile).length > 0 && (
                      <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                        {userVideos
                          .filter((v) => v.isVideoFile)
                          .slice(0, 8)
                          .map((v) => {
                            const selected = livePostVideoUrl === v.mediaUrl;
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => {
                                  setLiveVideoError(null);
                                  setLivePostVideoUrl(v.mediaUrl);
                                  setLivePostCoverUrl(v.coverUrl || '');
                                  if (!liveTitle.trim() || liveTitle === 'Chilling in Kampala') {
                                    setLiveTitle(v.title || v.caption || 'Live Video');
                                  }
                                }}
                                className={`relative w-14 h-20 rounded-xl overflow-hidden shrink-0 border-2 ${
                                  selected ? 'border-[#7C3AED]' : 'border-zinc-800'
                                }`}
                              >
                                <video
                                  src={v.mediaUrl}
                                  poster={v.coverUrl}
                                  muted
                                  playsInline
                                  preload="metadata"
                                  className="h-full w-full object-cover"
                                />
                                {selected && (
                                  <span className="absolute top-1 right-1 h-4 w-4 rounded-full bg-[#7C3AED] text-white flex items-center justify-center">
                                    <Check className="h-2.5 w-2.5" />
                                  </span>
                                )}
                              </button>
                            );
                          })}
                      </div>
                    )}
                    {liveVideoError && (
                      <p className="text-[11px] font-medium text-zinc-300">{liveVideoError}</p>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Live Title
                  </label>
                  <input
                    type="text"
                    value={liveTitle}
                    onChange={(e) => setLiveTitle(e.target.value)}
                    placeholder="Chilling in Kampala"
                    className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-400 mb-1.5">
                    Choose Category
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {LIVE_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setLiveCategory(cat)}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                          liveCategory === cat
                            ? 'bg-[#7C3AED] text-white'
                            : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={liveVideoUploading}
                  onClick={() => {
                    if (liveSourceType === 'video') {
                      const trimmed = livePostVideoUrl.trim();
                      if (!trimmed || !isValidRemoteVideoUrl(trimmed)) {
                        setLiveVideoError('Upload a video, pick one of your videos, or paste a valid video URL.');
                        return;
                      }
                    }
                    onStartLive(
                      liveTitle.trim() || `${currentUser.name} Live`,
                      liveCategory,
                      liveSourceType === 'video'
                        ? {
                            videoUrl: livePostVideoUrl.trim(),
                            coverImage: livePostCoverUrl.trim() || undefined,
                          }
                        : undefined
                    );
                  }}
                  className="w-full min-h-[50px] rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#8000FF]/35 transition-colors"
                >
                  <Radio className="h-4 w-4" />
                  {liveSourceType === 'video' ? 'Post Video on Live' : 'Go Live Now'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {showMusicModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-0 sm:p-4">
          <div className="w-full h-full sm:max-w-md sm:h-[85dvh] sm:rounded-3xl overflow-hidden border border-zinc-800 bg-zinc-950">
            <MusicPickerPanel
              selectedSound={selectedSound}
              soundVolume={soundVolume}
              originalVolume={originalVolume}
              soundStartSec={soundStartSec}
              videoDurationSec={uploadedDurationSec || 360}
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
  );
};
