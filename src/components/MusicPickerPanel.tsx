import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Globe,
  Loader2,
  Music2,
  Pause,
  Play,
  Search,
  Sliders,
  Sparkles,
  Upload,
  Volume2,
  WifiOff,
  Bookmark,
  Scissors,
  X,
} from 'lucide-react';
import { MUSIC_SOUND_CATEGORIES, TRENDING_SOUNDS } from '../data/seedData';
import { getAuthToken } from '../lib/realtime';
import { soundEngine, SoundPlayerSnapshot } from '../lib/soundPlayer';
import {
  fetchSoundFavouritesFromSupabase,
  saveSoundToSupabase,
  supabase,
  toggleSoundFavouriteInSupabase,
} from '../lib/supabase';
import { SoundTrack } from '../types';

interface MusicPickerPanelProps {
  selectedSound: SoundTrack | null;
  soundVolume: number;
  originalVolume: number;
  soundStartSec: number;
  videoDurationSec?: number;
  onSelectSound: (track: SoundTrack | null) => void;
  onChangeSoundVolume: (val: number) => void;
  onChangeOriginalVolume: (val: number) => void;
  onChangeSoundStartSec: (val: number) => void;
  onClose: () => void;
}

type MusicPickerTab = 'spark' | 'all' | 'uploaded';
type SoundPageTab = 'discover' | 'favourites';

function formatSecClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const MusicPickerPanel: React.FC<MusicPickerPanelProps> = ({
  selectedSound,
  soundVolume,
  originalVolume,
  soundStartSec,
  videoDurationSec = 180,
  onSelectSound,
  onChangeSoundVolume,
  onChangeOriginalVolume,
  onChangeSoundStartSec,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<MusicPickerTab>('spark');
  const [pageTab, setPageTab] = useState<SoundPageTab>('discover');
  const [favouriteIds, setFavouriteIds] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('spark_sound_favourites') || '[]') as string[]; } catch { return []; } });
  const [favouriteUserId, setFavouriteUserId] = useState<string | null>(null);
  const [showTrim, setShowTrim] = useState(false);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('Trending sounds');
  const [playerSnap, setPlayerSnap] = useState<SoundPlayerSnapshot>(() => soundEngine.getSnapshot());

  const [uploadedTracks, setUploadedTracks] = useState<SoundTrack[]>([]);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const [externalTracks, setExternalTracks] = useState<SoundTrack[]>([]);
  const [externalLoading, setExternalLoading] = useState(false);
  const [externalError, setExternalError] = useState<'offline' | 'empty' | null>(null);
  const [manualSparkTabLock, setManualSparkTabLock] = useState(false);
  const fetchSeqRef = useRef(0);

  useEffect(() => { return soundEngine.subscribe(setPlayerSnap); }, []);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!supabase) return;
      try {
        const { data } = await supabase.auth.getUser();
        const userId = data.user?.id;
        if (!userId || !alive) return;
        setFavouriteUserId(userId);
        const ids = await fetchSoundFavouritesFromSupabase(userId);
        if (ids && alive) {
          setFavouriteIds(ids);
          localStorage.setItem(`spark_sound_favourites_${userId}`, JSON.stringify(ids));
        }
      } catch { /* Local bookmarks remain available if cloud sync is unavailable. */ }
    };
    void load();
    return () => { alive = false; };
  }, []);

  const toggleFavourite = async (track: SoundTrack) => {
    const saved = favouriteIds.includes(track.id);
    const next = saved ? favouriteIds.filter((id) => id !== track.id) : [...favouriteIds, track.id];
    setFavouriteIds(next);
    try {
      localStorage.setItem(favouriteUserId ? `spark_sound_favourites_${favouriteUserId}` : 'spark_sound_favourites', JSON.stringify(next));
      if (favouriteUserId) {
        await toggleSoundFavouriteInSupabase(favouriteUserId, track.id, saved);
      }
    } catch { /* Keep local bookmark. */ }
  };

  // Load persisted user-uploaded full songs from backend
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 10000);
    fetch('/api/sounds', { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { sounds?: SoundTrack[] } | null) => {
        if (Array.isArray(data?.sounds)) {
          setUploadedTracks(data.sounds);
        }
      })
      .catch(() => {})
      .finally(() => window.clearTimeout(timer));
  }, []);

  const filteredSpark = useMemo(() => {
    const q = search.trim().toLowerCase();
    return TRENDING_SOUNDS.filter((track) => {
      if (!q && activeCategory !== 'Trending sounds') {
        if ((track.category || '').toLowerCase() !== activeCategory.toLowerCase()) {
          return false;
        }
      }
      if (!q) return true;
      return (
        track.title.toLowerCase().includes(q) ||
        track.artist.toLowerCase().includes(q) ||
        (track.category || '').toLowerCase().includes(q)
      );
    });
  }, [search, activeCategory]);

  const filteredUploaded = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return uploadedTracks;
    return uploadedTracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        (t.category || '').toLowerCase().includes(q)
    );
  }, [uploadedTracks, search]);

  const fetchAllSongs = useCallback(async (query: string, category: string) => {
    const seq = ++fetchSeqRef.current;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setExternalLoading(false);
      setExternalTracks([]);
      setExternalError('offline');
      return;
    }

    setExternalLoading(true);
    setExternalError(null);

    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (category) params.set('category', category);

      const ctrl = new AbortController();
      const timeoutId = window.setTimeout(() => ctrl.abort(), 12000);
      let res: Response;
      try {
        res = await fetch(`/api/music/search?${params.toString()}`, {
          signal: ctrl.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
      }
      if (seq !== fetchSeqRef.current) return;

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        offline?: boolean;
        tracks?: SoundTrack[];
      } | null;

      if (!res.ok || data?.offline) {
        setExternalTracks([]);
        setExternalError('offline');
        return;
      }

      const list = Array.isArray(data?.tracks) ? data.tracks : [];
      setExternalTracks(list);
      setExternalError(list.length === 0 ? 'empty' : null);
    } catch {
      if (seq !== fetchSeqRef.current) return;
      setExternalTracks([]);
      setExternalError('offline');
    } finally {
      if (seq === fetchSeqRef.current) {
        setExternalLoading(false);
      }
    }
  }, []);

  // Automatically switch to Search All Songs when user types a song/artist not in SPARK library
  useEffect(() => {
    const q = search.trim();
    if (!q) {
      setManualSparkTabLock(false);
      return;
    }
    if (activeTab === 'spark' && !manualSparkTabLock && q.length >= 2 && filteredSpark.length === 0) {
      setActiveTab('all');
    }
  }, [search, activeTab, manualSparkTabLock, filteredSpark.length]);

  useEffect(() => {
    if (activeTab !== 'all') return;
    const delay = search.trim() ? 320 : 0;
    const timer = window.setTimeout(() => {
      void fetchAllSongs(search, activeCategory);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [activeTab, search, activeCategory, fetchAllSongs]);

  const probeAudioDurationSec = (file: File): Promise<number> =>
    new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const a = document.createElement('audio');
      a.preload = 'metadata';
      const done = (sec: number) => {
        URL.revokeObjectURL(url);
        resolve(sec);
      };
      const timer = window.setTimeout(() => done(180), 4000);
      a.onloadedmetadata = () => {
        window.clearTimeout(timer);
        done(Number.isFinite(a.duration) && a.duration > 0 ? Math.round(a.duration) : 180);
      };
      a.onerror = () => {
        window.clearTimeout(timer);
        done(180);
      };
      a.src = url;
    });

  const handleAudioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploadingAudio(true);
    setUploadPct(8);

    try {
      const durationSec = await probeAudioDurationSec(file);
      const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Full Song';
      const token = getAuthToken();

      const uploaded = await new Promise<{ sound?: SoundTrack; error?: string }>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/sounds/upload', true);
        xhr.setRequestHeader('Content-Type', file.type || 'audio/mpeg');
        xhr.setRequestHeader('x-file-name', file.name);
        xhr.setRequestHeader('x-sound-title', cleanTitle);
        xhr.setRequestHeader('x-sound-duration', String(durationSec));
        xhr.setRequestHeader(
          'x-sound-category',
          activeCategory !== 'Trending sounds' ? activeCategory : 'Music'
        );
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        }
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            setUploadPct(Math.min(92, Math.round(8 + (ev.loaded / ev.total) * 84)));
          }
        };
        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText) as { sound?: SoundTrack; error?: string };
            if (xhr.status >= 200 && xhr.status < 300 && parsed.sound) {
              resolve({ sound: parsed.sound });
            } else {
              resolve({ error: parsed.error || 'Could not upload audio.' });
            }
          } catch {
            resolve({ error: 'Could not upload audio.' });
          }
        };
        xhr.onerror = () => resolve({ error: 'Network error uploading audio.' });
        xhr.send(file);
      });

      if (!uploaded.sound) {
        setUploadError(uploaded.error || 'Failed to upload full song.');
        return;
      }

      setUploadPct(100);
      const newTrack: SoundTrack = {
        ...uploaded.sound,
        isFullSong: true,
      };
      if (newTrack.previewUrl) {
        void saveSoundToSupabase({
          id: newTrack.id,
          userId: newTrack.uploadedByUserId,
          title: newTrack.title,
          artist: newTrack.artist,
          audioUrl: newTrack.previewUrl,
          durationSec: newTrack.durationSec || durationSec,
          category: newTrack.category,
        });
      }

      setUploadedTracks((prev) => [newTrack, ...prev.filter((t) => t.id !== newTrack.id)]);
      setActiveTab('uploaded');
      onSelectSound(newTrack);
      soundEngine.playLoop(newTrack, {
        volume: soundVolume / 100,
        startSec: 0,
        loop: false,
      });
    } catch {
      setUploadError('Failed to upload audio file.');
    } finally {
      setUploadingAudio(false);
    }
  };

  const togglePlay = (track: SoundTrack) => {
    if (playerSnap.activeId === track.id) {
      if (playerSnap.isPlaying) {
        soundEngine.pause();
      } else {
        soundEngine.resume();
      }
    } else {
      soundEngine.playLoop(track, {
        volume: soundVolume / 100,
        startSec: soundStartSec,
        loop: false,
      });
    }
  };

  const isTrackFullSong = (track: SoundTrack): boolean => {
    if (track.isFullSong) return true;
    if (track.source === 'uploaded' || track.source === 'cloudinary' || track.source === 'audius') {
      return true;
    }
    if (track.source === 'itunes' || track.source === 'deezer') {
      return false;
    }
    return (track.durationSec || 0) > 35;
  };

  const renderTrackRow = (track: SoundTrack) => {
    const isSelected = selectedSound?.id === track.id;
    const isActiveTrack = playerSnap.activeId === track.id;
    const isPlaying = isActiveTrack && playerSnap.isPlaying;
    const isLoadingAudio = isActiveTrack && playerSnap.isLoading;
    const fullSong = isTrackFullSong(track);

    return (
      <div
        key={track.id}
        className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 transition-colors ${
          isSelected
            ? 'border-[#8000FF] bg-[#8000FF]/15'
            : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
        }`}
      >
        <div className="relative h-11 w-11 rounded-lg overflow-hidden bg-zinc-800 shrink-0 flex items-center justify-center">
          {track.coverUrl ? (
            <img
              src={track.coverUrl}
              alt={`${track.title} cover`}
              className="h-full w-full object-cover"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          ) : (
            <Music2 className="h-5 w-5 text-[#A78BFA]" />
          )}
          <button
            type="button"
            onClick={() => togglePlay(track)}
            aria-label={isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
            className="absolute inset-0 bg-black/45 hover:bg-[#8000FF]/75 text-white flex items-center justify-center transition-colors"
          >
            {isLoadingAudio ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4 ml-0.5" />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => onSelectSound(track)}
          className="flex-1 min-w-0 text-left"
        >
          <div className="flex items-center gap-1.5 flex-wrap">
            <p className="text-xs font-bold text-white truncate max-w-[170px]">{track.title}</p>
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                fullSong
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-300 border border-amber-500/25'
              }`}
            >
              {fullSong ? 'Full Song' : 'Preview 30s'}
            </span>
          </div>
          <p className="text-[11px] text-zinc-300 truncate mt-0.5 font-medium">{track.artist}</p>
          <p className="text-[10px] text-zinc-400 truncate mt-0.5">{track.duration}</p>
        </button>

        <button type="button" onClick={() => void toggleFavourite(track)} aria-label={favouriteIds.includes(track.id) ? 'Remove favourite' : 'Save favourite'} className={`p-2 shrink-0 ${favouriteIds.includes(track.id) ? 'text-[#C4B5FD]' : 'text-zinc-500'}`}>
          <Bookmark className="h-4 w-4" fill={favouriteIds.includes(track.id) ? 'currentColor' : 'none'} />
        </button>

        <button
          type="button"
          onClick={() => onSelectSound(track)}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold shrink-0 ${
            isSelected
              ? 'bg-[#8000FF] text-white'
              : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
          }`}
        >
          {isSelected ? 'Using' : 'Use'}
        </button>
      </div>
    );
  };

  const activePlayerTrack = playerSnap.activeTrack || selectedSound;
  const effectiveDuration =
    playerSnap.duration > 0
      ? playerSnap.duration
      : activePlayerTrack?.durationSec || 180;
  const clampedVideoLen = Math.min(180, Math.max(1, Math.round(videoDurationSec || 180)));

  return (
    <div className="flex flex-col h-full bg-zinc-950 text-white">
      {/* Header */}
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2">
          <Music2 className="h-4 w-4 text-[#A78BFA]" />
          <div>
            <h3 className="text-base font-extrabold text-white">Sounds</h3>
            <p className="text-[10px] text-zinc-400">Find the sound for your video</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            ref={audioInputRef}
            type="file"
            accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg,.flac"
            className="hidden"
            onChange={handleAudioFileUpload}
          />
          <button
            type="button"
            disabled={uploadingAudio}
            onClick={() => audioInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1"
          >
            {uploadingAudio ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {uploadPct}%
              </>
            ) : (
              <>
                <Upload className="h-3.5 w-3.5" />
                Upload Song
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.stop();
              onClose();
            }}
            className="px-3 py-1.5 rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center gap-1"
          >
            <Check className="h-3.5 w-3.5" />
            Done
          </button>
        </div>
      </div>

      {uploadError && (
        <div className="mx-4 mt-2 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-300 flex items-center justify-between">
          <span>{uploadError}</span>
          <button type="button" onClick={() => setUploadError(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}



      {/* Interactive Full Audio Player (Play/Pause + Progress Bar + Seek) */}
      {activePlayerTrack && (
        <div className="px-4 pt-2.5 shrink-0">
          <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => togglePlay(activePlayerTrack)}
                className="h-8 w-8 rounded-full bg-[#8000FF] hover:bg-[#6D28D9] text-white flex items-center justify-center shrink-0"
                aria-label={
                  playerSnap.activeId === activePlayerTrack.id && playerSnap.isPlaying
                    ? 'Pause song'
                    : 'Play song'
                }
              >
                {playerSnap.activeId === activePlayerTrack.id && playerSnap.isLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : playerSnap.activeId === activePlayerTrack.id && playerSnap.isPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5 ml-0.5" />
                )}
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-bold text-white truncate">
                    {activePlayerTrack.title}
                  </p>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                      isTrackFullSong(activePlayerTrack)
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {isTrackFullSong(activePlayerTrack) ? 'Full Song' : 'Preview 30s'}
                  </span>
                </div>
                <p className="text-[10px] text-zinc-400 truncate">{activePlayerTrack.artist}</p>
              </div>
              <span className="font-mono text-[10px] text-zinc-300 tabular-nums shrink-0">
                {formatSecClock(
                  playerSnap.activeId === activePlayerTrack.id ? playerSnap.currentTime : 0
                )}{' '}
                / {formatSecClock(effectiveDuration)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.floor(effectiveDuration))}
              step={1}
              value={
                playerSnap.activeId === activePlayerTrack.id
                  ? Math.min(Math.floor(effectiveDuration), Math.floor(playerSnap.currentTime))
                  : 0
              }
              onChange={(e) => {
                const sec = Number(e.target.value);
                if (playerSnap.activeId !== activePlayerTrack.id) {
                  soundEngine.playLoop(activePlayerTrack, {
                    volume: soundVolume / 100,
                    startSec: sec,
                    loop: false,
                  });
                } else {
                  soundEngine.seekTo(sec);
                }
              }}
              aria-label="Seek song position"
              className="w-full h-1.5 accent-white cursor-pointer"
            />
            {playerSnap.error && (
              <p className="text-[11px] text-amber-300 font-medium">{playerSnap.error}</p>
            )}
          </div>
        </div>
      )}

      <div className="px-4 pt-3 shrink-0 border-b border-zinc-800"><div className="flex gap-7">
        {(['discover', 'favourites'] as const).map((tab) => <button key={tab} type="button" onClick={() => setPageTab(tab)} className={`pb-2.5 text-sm font-bold capitalize border-b-2 ${pageTab === tab ? 'text-white border-[#A855F7]' : 'text-zinc-500 border-transparent'}`}>{tab === 'discover' ? 'Discover' : 'Favourites'}</button>)}
      </div></div>
      <div className={`px-4 pt-2.5 grid grid-cols-3 gap-1.5 shrink-0 ${pageTab === 'favourites' ? 'hidden' : ''}`}>
          <button
            type="button"
            onClick={() => {
              setManualSparkTabLock(true);
              setActiveTab('spark');
            }}
            className={`min-h-[34px] px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors border ${
              activeTab === 'spark'
                ? 'bg-[#8000FF] text-white border-[#8000FF]'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
            }`}
          >
            <Sparkles className="h-3 w-3 shrink-0" />
            SPARK
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('uploaded')}
            className={`min-h-[34px] px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors border ${
              activeTab === 'uploaded'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
            }`}
          >
            <Upload className="h-3 w-3 shrink-0" />
            Full Songs ({uploadedTracks.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setManualSparkTabLock(false);
              setActiveTab('all');
            }}
            className={`min-h-[34px] px-2 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition-colors border ${
              activeTab === 'all'
                ? 'bg-[#8000FF] text-white border-[#8000FF]'
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white'
            }`}
          >
            <Globe className="h-3 w-3 shrink-0" />
            All Songs
          </button>
        </div>

      <div className={`px-4 pt-2.5 space-y-2.5 shrink-0 ${pageTab === 'favourites' ? 'hidden' : ''}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setActiveTab('all');
            void fetchAllSongs(search, activeCategory);
          }}
          className="relative"
        >
          <Search className="h-4 w-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search any song or artist (Rema, Burna Boy, Eddy Kenzo...)"
            className="w-full min-h-[40px] rounded-xl bg-zinc-900 border border-zinc-800 pl-9 pr-9 text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#8000FF]"
          />
          {search && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setManualSparkTabLock(false);
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </form>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {MUSIC_SOUND_CATEGORIES.map((cat) => {
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                  active
                    ? 'bg-[#8000FF] text-white'
                    : 'bg-zinc-900 text-zinc-400 border border-zinc-800 hover:text-white'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2 min-h-0">
        {pageTab === 'favourites' ? <>{TRENDING_SOUNDS.concat(uploadedTracks, externalTracks).filter((track, index, all) => favouriteIds.includes(track.id) && all.findIndex((item) => item.id === track.id) === index).map(renderTrackRow)}{favouriteIds.length === 0 && <p className="py-12 text-center text-sm text-zinc-500">Your bookmarked sounds will appear here.</p>}</> : (
        <>
        <button
          type="button"
          onClick={() => {
            onSelectSound(null);
            soundEngine.stop();
          }}
          className={`w-full p-3 rounded-xl border text-left flex items-center justify-between ${
            !selectedSound
              ? 'border-[#8000FF] bg-[#8000FF]/15 text-white'
              : 'border-zinc-800 bg-zinc-900 text-zinc-300'
          }`}
        >
          <div>
            <p className="text-xs font-bold">Original Video Sound Only</p>
            <p className="text-[11px] text-zinc-400">Post with your camera / video audio</p>
          </div>
          {!selectedSound && <Check className="h-4 w-4 text-[#C4B5FD]" />}
        </button>

        {activeTab === 'uploaded' ? (
          <>
            <button
              type="button"
              disabled={uploadingAudio}
              onClick={() => audioInputRef.current?.click()}
              className="w-full p-3 rounded-xl border border-dashed border-emerald-500/45 bg-emerald-500/10 hover:bg-emerald-500/15 text-left flex items-center justify-between gap-2"
            >
              <div>
                <p className="text-xs font-bold text-emerald-300">Upload Full MP3 / Audio Track</p>
                <p className="text-[11px] text-zinc-400">
                  Plays full length (up to 3:00+ matching your video)
                </p>
              </div>
              <Upload className="h-4 w-4 text-emerald-300 shrink-0" />
            </button>

            {filteredUploaded.length === 0 ? (
              <p className="text-center text-xs text-zinc-400 py-8">
                No uploaded full songs yet. Tap Upload Song above to add one.
              </p>
            ) : (
              filteredUploaded.map((track) => renderTrackRow(track))
            )}
          </>
        ) : activeTab === 'spark' ? (
          <>
            {search.trim() && (
              <button
                type="button"
                onClick={() => {
                  setManualSparkTabLock(false);
                  setActiveTab('all');
                }}
                className="w-full p-2.5 rounded-xl bg-[#8000FF]/15 border border-[#8000FF]/40 text-xs font-bold text-[#E9D5FF] hover:bg-[#8000FF]/25 flex items-center justify-center gap-1.5"
              >
                <Globe className="h-3.5 w-3.5" />
                Search &ldquo;{search.trim()}&rdquo; in All Songs
              </button>
            )}

            {(['Hip Hop', 'Gengetone', 'Afrobeats', 'Amapiano'] as const).map((category) => {
              const tracks = filteredSpark.filter((track) => {
                const value = (track.category || '').toLowerCase().replace(/[^a-z]/g, '');
                const wanted = category.toLowerCase().replace(/[^a-z]/g, '');
                return value.includes(wanted) || (category === 'Hip Hop' && value === 'hiphop');
              });
              return tracks.length ? <section key={category} className="space-y-2"><div className="flex items-center justify-between"><h4 className="text-sm font-extrabold text-white">{category}</h4><button type="button" onClick={() => setActiveCategory(category)} className="text-[11px] font-bold text-[#C4B5FD]">See all</button></div>{tracks.map(renderTrackRow)}</section> : null;
            })}
            {filteredSpark.length > 0 && !filteredSpark.some((track) => ['hiphop','gengetone','afrobeats','amapiano'].includes((track.category || '').toLowerCase().replace(/[^a-z]/g, ''))) && filteredSpark.map(renderTrackRow)}

            {filteredSpark.length === 0 && (
              <div className="text-center py-8 space-y-2">
                <p className="text-xs text-zinc-400">No song found in SPARK library.</p>
                <button
                  type="button"
                  onClick={() => {
                    setManualSparkTabLock(false);
                    setActiveTab('all');
                  }}
                  className="px-4 py-2 rounded-xl bg-[#8000FF] hover:bg-[#6D28D9] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Globe className="h-3.5 w-3.5" />
                  Search All Songs Worldwide
                </button>
              </div>
            )}
          </>
        ) : (
          <>
            {externalLoading ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 text-zinc-400">
                <Loader2 className="h-6 w-6 animate-spin text-[#A78BFA]" />
                <p className="text-xs font-semibold">Searching all songs...</p>
              </div>
            ) : externalError === 'offline' ? (
              <div className="py-8 px-4 rounded-xl bg-zinc-900 border border-zinc-800 text-center space-y-2.5">
                <WifiOff className="h-6 w-6 text-amber-400 mx-auto" />
                <p className="text-xs font-semibold text-white">
                  Check internet to search all songs
                </p>
                <button
                  type="button"
                  onClick={() => void fetchAllSongs(search, activeCategory)}
                  className="px-4 py-1.5 rounded-lg bg-[#8000FF] hover:bg-[#6D28D9] text-white text-xs font-bold"
                >
                  Try Again
                </button>
              </div>
            ) : externalTracks.length === 0 || externalError === 'empty' ? (
              <p className="text-center text-xs text-zinc-400 py-8">
                No song found, try another spelling or upload your full MP3
              </p>
            ) : (
              externalTracks.map((track) => renderTrackRow(track))
            )}
          </>
        )}
        </>
        )}
      </div>

      <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-950 shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-zinc-800 overflow-hidden flex items-center justify-center shrink-0">{selectedSound?.coverUrl ? <img src={selectedSound.coverUrl} alt="" className="h-full w-full object-cover" /> : <Music2 className="h-5 w-5 text-[#A78BFA]" />}</div>
          <div className="min-w-0 flex-1"><p className="text-[10px] text-zinc-500 font-semibold">Current sound</p><p className="text-xs text-white font-bold truncate">{selectedSound?.title || 'Original video sound'}</p><p className="text-[10px] text-zinc-400 truncate">{selectedSound?.artist || 'No added sound selected'}</p></div>
          <button type="button" disabled={!selectedSound} onClick={() => setShowTrim((v) => !v)} aria-label="Trim sound" className="p-2 text-zinc-300 disabled:opacity-30"><Scissors className="h-5 w-5" /></button>
          <button type="button" onClick={() => { soundEngine.stop(); onClose(); }} className="px-4 py-2 rounded-full bg-[#8000FF] text-white text-xs font-extrabold">Use</button>
        </div>
      </div>

      {selectedSound && showTrim && (
        <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-900/90 space-y-2.5 shrink-0">
          <p className="text-[11px] font-bold text-[#C4B5FD] flex items-center justify-between gap-1.5">
            <span className="flex items-center gap-1.5">
              <Sliders className="h-3.5 w-3.5" />
              Audio Mix &amp; Trim Start
            </span>
            <span className="text-[10px] font-normal text-zinc-400">
              Syncs up to {formatSecClock(clampedVideoLen)} (max 3:00)
            </span>
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between text-[11px] text-zinc-300 mb-1">
                <span className="flex items-center gap-1">
                  <Music2 className="h-3 w-3 text-[#A78BFA]" />
                  Music Volume
                </span>
                <span className="font-mono font-bold">{soundVolume}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={soundVolume}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  onChangeSoundVolume(v);
                  soundEngine.setVolume(v / 100);
                }}
                className="w-full accent-[#8000FF] cursor-pointer"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] text-zinc-300 mb-1">
                <span className="flex items-center gap-1">
                  <Volume2 className="h-3 w-3 text-emerald-400" />
                  Original Video
                </span>
                <span className="font-mono font-bold">{originalVolume}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={originalVolume}
                onChange={(e) => onChangeOriginalVolume(Number(e.target.value))}
                className="w-full accent-[#8000FF] cursor-pointer"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] text-zinc-300 mb-1">
              <span>Trim Music Start Point</span>
              <span className="font-mono font-bold text-[#C4B5FD]">
                {formatSecClock(soundStartSec)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={(() => {
                if (selectedSound.durationSec && selectedSound.durationSec > 5) {
                  return Math.max(10, Math.floor(selectedSound.durationSec - 3));
                }
                const parts = (selectedSound.duration || '').split(':').map(Number);
                if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
                  return Math.max(10, parts[0] * 60 + parts[1] - 3);
                }
                return 240;
              })()}
              step={1}
              value={soundStartSec}
              onChange={(e) => {
                const start = Number(e.target.value);
                onChangeSoundStartSec(start);
                if (playerSnap.activeId === selectedSound.id) {
                  soundEngine.seekTo(start);
                }
              }}
              className="w-full accent-[#8000FF] cursor-pointer"
            />
          </div>
        </div>
      )}
    </div>
  );
};
