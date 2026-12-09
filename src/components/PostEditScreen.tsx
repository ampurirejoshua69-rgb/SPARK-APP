import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Crop,
  Film,
  Globe,
  Image as ImageIcon,
  Layers,
  Lock,
  Music2,
  Pause,
  Play,
  Search,
  Send,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Type,
  Users,
  X,
} from 'lucide-react';
import { CATEGORIES, TRENDING_SOUNDS } from '../data/seedData';
import { getFilterClassName, soundEngine, VIDEO_FILTERS } from '../lib/soundPlayer';
import {
  CropAspect,
  MediaOverlayItem,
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

interface PostEditScreenProps {
  currentUser: User;
  captured: CapturedMediaPayload;
  onBackToCamera: () => void;
  onClose: () => void;
  onPostStory: (payload: {
    mediaUrl: string;
    isVideoFile: boolean;
    filterId: VideoFilterId;
    soundId?: string;
    soundName?: string;
    textOverlays: TextOverlayItem[];
    stickers: StickerOverlayItem[];
    overlays: MediaOverlayItem[];
    cropAspect: CropAspect;
    playbackRate: number;
    privacy: PrivacySetting;
  }) => void;
  onPostFeed: (payload: {
    title: string;
    caption: string;
    hashtags: string[];
    category: VideoCategory;
    mediaUrl: string;
    isVideoFile: boolean;
    soundId?: string;
    soundName?: string;
    filterId?: VideoFilterId;
    qualityLabel?: string;
    privacy: PrivacySetting;
    textOverlays: TextOverlayItem[];
    stickers: StickerOverlayItem[];
    overlays: MediaOverlayItem[];
    cropAspect: CropAspect;
    playbackRate: number;
  }) => void;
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
  onBackToCamera,
  onClose,
  onPostStory,
  onPostFeed,
}) => {
  const [step, setStep] = useState<'edit' | 'post'>('edit');

  // Media & Toggle Photo / Video
  const [mediaMode, setMediaMode] = useState<'video' | 'photo'>(
    captured.isVideoFile ? 'video' : 'photo'
  );
  const [photoSnapshotUrl, setPhotoSnapshotUrl] = useState<string | null>(
    captured.isVideoFile ? null : captured.mediaUrl
  );
  const [isPaused, setIsPaused] = useState(false);

  // Sound Search & Attach
  const initialSound = captured.soundId
    ? TRENDING_SOUNDS.find((s) => s.id === captured.soundId) || null
    : null;
  const [selectedSound, setSelectedSound] = useState<SoundTrack | null>(initialSound);
  const [soundSearch, setSoundSearch] = useState('');
  const [playingSoundId, setPlayingSoundId] = useState<string | null>(null);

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

  // Final Post Form State (Next Screen)
  const [caption, setCaption] = useState('');
  const [hashtagsRaw, setHashtagsRaw] = useState('#SparkLive #KampalaCreators');
  const [category, setCategory] = useState<VideoCategory>('Dance');
  const [postError, setPostError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      soundEngine.stop();
    };
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || mediaMode !== 'video' || !captured.isVideoFile) return;
    v.playbackRate = captured.playbackRate || 1;
    if (isPaused) {
      v.pause();
    } else {
      v.play().catch(() => {});
    }
  }, [mediaMode, captured.isVideoFile, captured.playbackRate, isPaused]);

  const handleTogglePhotoVideo = (target: 'photo' | 'video') => {
    if (target === mediaMode) return;
    if (target === 'photo' && captured.isVideoFile && !photoSnapshotUrl && videoRef.current) {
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
      ? photoSnapshotUrl || captured.mediaUrl
      : captured.mediaUrl;
  const effectiveIsVideo = mediaMode === 'video' && captured.isVideoFile;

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
    onPostStory({
      mediaUrl: activeMediaUrl,
      isVideoFile: effectiveIsVideo,
      filterId: selectedFilter,
      soundId: selectedSound?.id,
      soundName: selectedSound
        ? `${selectedSound.title} · ${selectedSound.artist}`
        : `Original Audio · ${currentUser.name}`,
      textOverlays,
      stickers,
      overlays,
      cropAspect,
      playbackRate: captured.playbackRate || 1,
      privacy,
    });
  };

  const handleSubmitFeedPost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!caption.trim()) {
      setPostError('Please add a caption for your post.');
      return;
    }
    const parsedTags = hashtagsRaw
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((t) => (t.startsWith('#') ? t : `#${t}`));

    soundEngine.stop();
    setPlayingSoundId(null);

    onPostFeed({
      title: caption.trim().slice(0, 40),
      caption: caption.trim(),
      hashtags: parsedTags.length ? parsedTags : ['#SparkLive'],
      category,
      mediaUrl: activeMediaUrl,
      isVideoFile: effectiveIsVideo,
      soundId: selectedSound?.id,
      soundName: selectedSound
        ? `${selectedSound.title} · ${selectedSound.artist}`
        : `Original Audio · ${currentUser.name}`,
      filterId: selectedFilter,
      qualityLabel: captured.qualityLabel,
      privacy,
      textOverlays,
      stickers,
      overlays,
      cropAspect,
      playbackRate: captured.playbackRate || 1,
    });
  };

  const filterClass = getFilterClassName(selectedFilter);
  const frameClass = getCropFrameClass(cropAspect);
  const filteredSounds = TRENDING_SOUNDS.filter(
    (s) =>
      s.title.toLowerCase().includes(soundSearch.toLowerCase()) ||
      s.artist.toLowerCase().includes(soundSearch.toLowerCase())
  );

  // Step 3: Post Screen (after tapping Next)
  if (step === 'post') {
    return (
      <div className="fixed inset-0 z-50 bg-black text-white flex items-center justify-center">
        <div className="h-full w-full lg:max-w-[480px] lg:h-[calc(100dvh-24px)] lg:rounded-3xl bg-zinc-950 lg:border lg:border-zinc-800 flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3.5 border-b border-zinc-900 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep('edit')}
              className="min-h-[40px] px-2 flex items-center gap-1.5 text-sm font-semibold text-zinc-300 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </button>
            <h2 className="font-display text-base font-bold text-white">Post to SPARK</h2>
            <button
              type="button"
              onClick={() => {
                soundEngine.stop();
                onClose();
              }}
              aria-label="Cancel post"
              className="h-9 w-9 rounded-full bg-zinc-900 flex items-center justify-center text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmitFeedPost} className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Preview Card */}
            <div className="flex gap-3.5 items-start">
              <div className="w-24 aspect-[9/16] rounded-xl overflow-hidden bg-black border border-zinc-800 shrink-0 relative flex items-center justify-center">
                {effectiveIsVideo ? (
                  <video
                    src={activeMediaUrl}
                    muted
                    autoPlay
                    loop
                    playsInline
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
              </div>

              <div className="flex-1 space-y-2">
                <p className="text-xs font-semibold text-zinc-400">
                  {mediaMode === 'video' ? 'Video Post' : 'Photo Post'} · {privacy}
                </p>
                {selectedSound && (
                  <p className="text-xs font-semibold text-[#C4B5FD] flex items-center gap-1.5">
                    <Music2 className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{selectedSound.title}</span>
                  </p>
                )}
                <p className="text-[11px] text-zinc-500">
                  {overlays.length} overlays · {textOverlays.length} text · {stickers.length} stickers · {cropAspect} crop
                </p>
              </div>
            </div>

            {/* Caption */}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Caption
              </label>
              <textarea
                rows={4}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Write a catchy caption about your video or photo..."
                className="w-full rounded-xl bg-zinc-900 border border-zinc-800 p-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
            </div>

            {/* Hashtags */}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Hashtags
              </label>
              <input
                type="text"
                value={hashtagsRaw}
                onChange={(e) => setHashtagsRaw(e.target.value)}
                placeholder="#SparkLive #KampalaCreators #BUSINESS"
                className="w-full min-h-[46px] rounded-xl bg-zinc-900 border border-zinc-800 px-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#7C3AED]"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {['#SparkLive', '#Trending', '#BUSINESS', '#AfrobeatsUG', '#DanceChallenge'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setHashtagsRaw((prev) =>
                        prev.includes(tag) ? prev : `${prev.trim()} ${tag}`.trim()
                      )
                    }
                    className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-[11px] font-semibold text-[#C4B5FD] hover:border-[#7C3AED]"
                  >
                    + {tag}
                  </button>
                ))}
              </div>
            </div>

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
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors ${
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

            {/* Privacy quick check */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-zinc-900 border border-zinc-800">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                {privacy === 'Everyone' ? (
                  <Globe className="h-4 w-4 text-[#A78BFA]" />
                ) : privacy === 'Friends' ? (
                  <Users className="h-4 w-4 text-[#A78BFA]" />
                ) : (
                  <Lock className="h-4 w-4 text-[#A78BFA]" />
                )}
                <span>Who can view this post</span>
              </div>
              <select
                value={privacy}
                onChange={(e) => setPrivacy(e.target.value as PrivacySetting)}
                className="bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-[#7C3AED]"
              >
                <option value="Everyone">Everyone</option>
                <option value="Friends">Friends</option>
                <option value="Only Me">Only Me</option>
              </select>
            </div>

            {postError && (
              <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-300">
                {postError}
              </div>
            )}

            <button
              type="submit"
              className="w-full min-h-[50px] rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-[#7C3AED]/30 transition-colors"
            >
              <Send className="h-4 w-4" />
              Post to Feed
            </button>
          </form>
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
            className="flex-1 max-w-[240px] min-h-[40px] px-3.5 rounded-xl bg-black/65 backdrop-blur-md border border-white/20 flex items-center justify-center gap-2 text-xs font-bold text-white hover:border-[#7C3AED]"
          >
            <Search className="h-3.5 w-3.5 text-[#A78BFA] shrink-0" />
            <span className="truncate">
              {selectedSound ? `${selectedSound.title}` : 'Add sound'}
            </span>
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
                ) : privacy === 'Friends' ? (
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
                { id: 'Friends', desc: 'People you follow & mutuals', icon: Users },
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
          <div className="absolute inset-x-0 bottom-0 top-16 z-40 bg-zinc-950/95 backdrop-blur-md p-4 flex flex-col space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-white flex items-center gap-2">
                <Music2 className="h-4 w-4 text-[#A78BFA]" />
                Add Sound
              </p>
              <button
                type="button"
                onClick={() => {
                  soundEngine.stop();
                  setPlayingSoundId(null);
                  setActiveTool('none');
                }}
                className="text-xs font-semibold text-zinc-400 hover:text-white px-2 py-1"
              >
                Done
              </button>
            </div>
            <div className="relative">
              <Search className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={soundSearch}
                onChange={(e) => setSoundSearch(e.target.value)}
                placeholder="Search for sound..."
                className="w-full min-h-[42px] rounded-xl bg-zinc-900 border border-zinc-800 pl-9 pr-3 text-xs text-white focus:outline-none focus:border-[#7C3AED]"
              />
            </div>
            <div className="flex-1 overflow-y-auto space-y-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedSound(null);
                  soundEngine.stop();
                  setPlayingSoundId(null);
                  setActiveTool('none');
                }}
                className={`w-full p-3 rounded-xl border text-left text-xs font-semibold flex items-center justify-between ${
                  !selectedSound
                    ? 'border-[#7C3AED] bg-[#7C3AED]/15 text-white'
                    : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                }`}
              >
                <span>Original Sound</span>
                {!selectedSound && <Check className="h-4 w-4 text-[#A78BFA]" />}
              </button>
              {filteredSounds.map((track) => {
                const isSelected = selectedSound?.id === track.id;
                const isPlaying = playingSoundId === track.id;
                return (
                  <div
                    key={track.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'border-[#7C3AED] bg-[#7C3AED]/15'
                        : 'border-zinc-800 bg-zinc-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSound(track);
                        soundEngine.stop();
                        setPlayingSoundId(null);
                        setActiveTool('none');
                      }}
                      className="flex-1 text-left min-w-0"
                    >
                      <p className="text-xs font-bold text-white truncate">{track.title}</p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {track.artist} · {track.duration}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isPlaying) {
                          soundEngine.stop();
                          setPlayingSoundId(null);
                        } else {
                          soundEngine.playLoop(track);
                          setPlayingSoundId(track.id);
                        }
                      }}
                      className="h-9 w-9 rounded-full bg-zinc-800 hover:bg-[#7C3AED] flex items-center justify-center text-white shrink-0"
                    >
                      {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Bottom Controls: Photo / Video Toggle + Your Story + Next */}
        <div className="relative z-30 pb-5 pt-3 px-4 bg-gradient-to-t from-black/90 via-black/55 to-transparent space-y-3">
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
