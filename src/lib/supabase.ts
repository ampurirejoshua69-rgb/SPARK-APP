import { createClient, RealtimeChannel, Session, SupabaseClient, User as SupabaseAuthUser } from '@supabase/supabase-js';
import {
  AppState,
  BookingQuote,
  ChatAttachment,
  ChatMessage,
  ChatThread,
  CountryCode,
  EncryptedChatAttachment,
  EncryptedChatEnvelope,
  LiveStream,
  MessageReaction,
  NotificationItem,
  NotificationPreferences,
  SoundTrack,
  User,
  UserRole,
  VideoCategory,
  VideoPost,
} from '../types';
import { INITIAL_APP_STATE, TRENDING_SOUNDS } from '../data/seedData';

const STORAGE_KEY = 'spark_app_state_v1';

declare const __SPARK_SUPABASE_URL__: string;
declare const __SPARK_SUPABASE_KEY__: string;

const supabaseUrl =
  (typeof __SPARK_SUPABASE_URL__ !== 'undefined' && __SPARK_SUPABASE_URL__) ||
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
  '';
const supabaseAnonKey =
  (typeof __SPARK_SUPABASE_KEY__ !== 'undefined' && __SPARK_SUPABASE_KEY__) ||
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ||
  '';

export const isSupabaseConfigured =
  Boolean(supabaseUrl && supabaseAnonKey) &&
  !supabaseUrl.includes('YOUR_PROJECT_ID') &&
  !supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY') &&
  !supabaseAnonKey.includes('YOUR_SUPABASE_PUBLISHABLE_KEY');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export interface SupabaseVideoRow {
  id: string;
  user_id: string;
  title?: string | null;
  video_url: string;
  thumbnail_url?: string | null;
  caption?: string | null;
  hashtags?: string[] | string | null;
  music?: string | null;
  sound_id?: string | null;
  sound_preview_url?: string | null;
  sound_duration_sec?: number | null;
  sound_volume?: number | null;
  original_volume?: number | null;
  sound_start_sec?: number | null;
  cover_url?: string | null;
  likes?: number | null;
  views?: number | null;
  created_at: string;
}

export function isValidRemoteVideoUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export async function uploadMediaToSupabaseStorage(
  fileOrBlobUrl: File | string,
  userId: string,
  folder: 'videos' | 'covers'
): Promise<string | null> {
  if (!supabase) return null;
  try {
    let blob: Blob;
    let ext = folder === 'covers' ? 'jpg' : 'mp4';

    if (typeof fileOrBlobUrl === 'string') {
      if (
        !fileOrBlobUrl.startsWith('blob:') &&
        !fileOrBlobUrl.startsWith('data:') &&
        !fileOrBlobUrl.startsWith('/uploads/')
      ) {
        return fileOrBlobUrl;
      }
      const sourceUrl = fileOrBlobUrl.startsWith('/uploads/')
        ? new URL(fileOrBlobUrl, window.location.origin).toString()
        : fileOrBlobUrl;
      const res = await fetch(sourceUrl);
      if (!res.ok) return null;
      blob = await res.blob();
      if (blob.type.includes('webm')) ext = 'webm';
      else if (blob.type.includes('quicktime')) ext = 'mov';
      else if (blob.type.includes('png')) ext = 'png';
    } else {
      blob = fileOrBlobUrl;
      const parts = fileOrBlobUrl.name.split('.');
      if (parts.length > 1) ext = parts[parts.length - 1].toLowerCase();
    }

    const filePath = `${folder}/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const { error } = await supabase.storage
      .from('videos')
      .upload(filePath, blob, { upsert: false, contentType: blob.type || undefined });

    if (error) return null;

    const { data } = supabase.storage.from('videos').getPublicUrl(filePath);
    return data?.publicUrl || null;
  } catch {
    return null;
  }
}

export async function uploadAndNormalizeVideoToServer(
  fileOrUrl: File | string,
  authToken: string | null,
  dataSaver = false,
  onProgress?: (pct: number) => void
): Promise<{ url: string; coverUrl?: string; file?: File } | null> {
  try {
    let bodyBlob: Blob;
    let fileName = 'upload.mp4';
    if (typeof fileOrUrl === 'string') {
      if (!fileOrUrl.startsWith('blob:') && !fileOrUrl.startsWith('data:')) {
        onProgress?.(90);
        return { url: fileOrUrl };
      }
      const res = await fetch(fileOrUrl);
      bodyBlob = await res.blob();
    } else {
      bodyBlob = fileOrUrl;
      fileName = fileOrUrl.name || 'upload.mp4';
    }

    onProgress?.(4);

    const json = await new Promise<{
      url?: string;
      coverUrl?: string;
      mimeType?: string;
    } | null>((resolve) => {
      const xhr = new XMLHttpRequest();
      let processingTimer: number | null = null;
      let currentPct = 4;

      const clearTimer = () => {
        if (processingTimer !== null) {
          window.clearInterval(processingTimer);
          processingTimer = null;
        }
      };

      const emit = (pct: number) => {
        const clamped = Math.max(currentPct, Math.min(92, Math.round(pct)));
        currentPct = clamped;
        onProgress?.(clamped);
      };

      xhr.open('POST', '/api/videos/upload', true);
      xhr.setRequestHeader('Content-Type', bodyBlob.type || 'application/octet-stream');
      xhr.setRequestHeader('x-file-name', fileName);
      xhr.setRequestHeader('x-data-saver', dataSaver ? '1' : '0');
      if (authToken) {
        xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
      }

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          emit(4 + (ev.loaded / ev.total) * 74);
        }
      };

      xhr.upload.onload = () => {
        emit(80);
        clearTimer();
        processingTimer = window.setInterval(() => {
          if (currentPct < 90) {
            emit(currentPct + 1);
          }
        }, 450);
      };

      xhr.onload = () => {
        clearTimer();
        if (xhr.status >= 200 && xhr.status < 300) {
          emit(92);
          try {
            resolve(
              JSON.parse(xhr.responseText) as {
                url?: string;
                coverUrl?: string;
                mimeType?: string;
              }
            );
          } catch {
            resolve(null);
          }
        } else {
          resolve(null);
        }
      };

      xhr.onerror = () => {
        clearTimer();
        resolve(null);
      };
      xhr.onabort = () => {
        clearTimer();
        resolve(null);
      };
      xhr.ontimeout = () => {
        clearTimer();
        resolve(null);
      };

      xhr.send(bodyBlob);
    });

    if (!json?.url) return null;

    let normalizedFile: File | undefined;
    try {
      const mp4Res = await fetch(json.url);
      if (mp4Res.ok) {
        const mp4Blob = await mp4Res.blob();
        normalizedFile = new File([mp4Blob], `spark-${Date.now()}.mp4`, {
          type: json.mimeType || mp4Blob.type || 'video/mp4',
        });
      }
    } catch {
      // Optional local File wrap failed; server URL still works directly
    }

    return {
      url: json.url,
      coverUrl: json.coverUrl,
      file: normalizedFile,
    };
  } catch {
    return null;
  }
}

import { getCloudinary480pFallbackUrl, isCloudinaryUrl, isImageMediaUrl } from './cloudinary';

export async function saveVideoToSupabase(
  video: VideoPost,
  sourceFile?: File
): Promise<{
  savedRemote: boolean;
  videoUrl: string;
  coverUrl?: string;
  savedVideo?: VideoPost;
  error?: string;
}> {
  let finalVideoUrl = video.mediaUrl.trim();
  let finalCoverUrl = video.coverUrl?.trim();

  if (!supabase) {
    return {
      savedRemote: false,
      videoUrl: finalVideoUrl,
      coverUrl: finalCoverUrl,
      error: 'Supabase is not configured. Video was not saved.',
    };
  }

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    const authedUserId = authData?.user?.id || '';
    if (authError || !authedUserId) {
      return {
        savedRemote: false,
        videoUrl: finalVideoUrl,
        coverUrl: finalCoverUrl,
        error: 'You must be logged in to save videos.',
      };
    }

    const hasPermanentUrl =
      isCloudinaryUrl(finalVideoUrl) ||
      (isValidRemoteVideoUrl(finalVideoUrl) && !finalVideoUrl.startsWith('blob:'));

    if (!hasPermanentUrl) {
      if (sourceFile) {
        const uploadedUrl = await uploadMediaToSupabaseStorage(sourceFile, authedUserId, 'videos');
        if (uploadedUrl) finalVideoUrl = uploadedUrl;
      } else if (
        finalVideoUrl.startsWith('blob:') ||
        finalVideoUrl.startsWith('data:') ||
        finalVideoUrl.startsWith('/uploads/')
      ) {
        const uploadedUrl = await uploadMediaToSupabaseStorage(finalVideoUrl, authedUserId, 'videos');
        if (uploadedUrl) finalVideoUrl = uploadedUrl;
      }
    }

    if (finalCoverUrl && (finalCoverUrl.startsWith('blob:') || finalCoverUrl.startsWith('data:'))) {
      const uploadedCover = await uploadMediaToSupabaseStorage(finalCoverUrl, authedUserId, 'covers');
      if (uploadedCover) finalCoverUrl = uploadedCover;
    }

    const persistableUrl =
      finalVideoUrl.startsWith('blob:') ||
      finalVideoUrl.startsWith('data:') ||
      finalVideoUrl.startsWith('/uploads/')
        ? ''
        : finalVideoUrl.startsWith('/') && typeof window !== 'undefined'
        ? `${window.location.origin}${finalVideoUrl}`
        : finalVideoUrl;

    if (!persistableUrl || !isValidRemoteVideoUrl(persistableUrl)) {
      return {
        savedRemote: false,
        videoUrl: finalVideoUrl,
        coverUrl: finalCoverUrl,
        error: 'Enter a valid http(s) video URL or wait for upload to complete.',
      };
    }

    const persistableThumb =
      finalCoverUrl && finalCoverUrl.startsWith('/') && typeof window !== 'undefined'
        ? `${window.location.origin}${finalCoverUrl}`
        : finalCoverUrl && isValidRemoteVideoUrl(finalCoverUrl)
        ? finalCoverUrl
        : null;

    const cleanTitle = (video.title || video.caption || 'Untitled Video').trim().slice(0, 160);
    const createdIso = new Date().toISOString();

    const canonicalPayload = {
      id: video.id,
      user_id: authedUserId,
      title: cleanTitle,
      video_url: persistableUrl,
      thumbnail_url: persistableThumb,
      created_at: createdIso,
    };

    const legacyBasePayload = {
      id: video.id,
      user_id: authedUserId,
      video_url: persistableUrl,
      caption: video.caption || cleanTitle,
      hashtags: video.hashtags,
      music: video.soundName || 'No music',
      cover_url: persistableThumb,
      likes: 0,
      views: 0,
      created_at: createdIso,
    };

    // Match the public.videos schema (id, user_id, title, video_url, thumbnail_url, created_at) first.
    let { error } = await supabase
      .from('videos')
      .upsert(canonicalPayload, { onConflict: 'id' });
    if (error && /(title|thumbnail_url)/i.test(error.message) && /column|schema cache|does not exist/i.test(error.message)) {
      const retryLegacy = await supabase
        .from('videos')
        .upsert(legacyBasePayload, { onConflict: 'id' });
      error = retryLegacy.error;
    }

    if (error) {
      const parts = [
        error.code ? `[${error.code}]` : '',
        error.message || 'Failed to save video in Supabase.',
        error.details ? `(${error.details})` : '',
        error.hint ? `Hint: ${error.hint}` : '',
      ].filter(Boolean);
      return {
        savedRemote: false,
        videoUrl: persistableUrl,
        coverUrl: persistableThumb || undefined,
        error: parts.join(' '),
      };
    }

    const savedVideo: VideoPost = {
      ...video,
      creatorId: authedUserId,
      title: cleanTitle,
      caption: video.caption || cleanTitle,
      mediaUrl: persistableUrl,
      coverUrl: persistableThumb || undefined,
      isVideoFile: !isImageMediaUrl(persistableUrl),
      createdAt: createdIso,
    };

    return {
      savedRemote: true,
      videoUrl: persistableUrl,
      coverUrl: persistableThumb || undefined,
      savedVideo,
    };
  } catch (err) {
    return {
      savedRemote: false,
      videoUrl: finalVideoUrl,
      coverUrl: finalCoverUrl,
      error: err instanceof Error ? err.message : 'Failed to save video in Supabase.',
    };
  }
}

export async function saveSoundToSupabase(sound: {
  id: string;
  userId?: string;
  title: string;
  artist: string;
  audioUrl: string;
  durationSec: number;
  category?: string;
}): Promise<boolean> {
  if (!supabase || !sound.audioUrl) return false;
  try {
    const { error } = await supabase.from('sounds').upsert({
      id: sound.id,
      user_id: sound.userId || '',
      title: sound.title,
      artist: sound.artist,
      audio_url: sound.audioUrl,
      duration_sec: sound.durationSec,
      category: sound.category || 'Music',
      created_at: new Date().toISOString(),
    });
    return !error;
  } catch {
    return false;
  }
}

function formatSoundClock(sec?: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '3:00';
  const total = Math.round(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export async function fetchSoundsFromSupabase(limitCount = 50): Promise<SoundTrack[]> {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from('sounds')
      .select('id, user_id, title, artist, audio_url, duration_sec, category, created_at')
      .order('created_at', { ascending: false })
      .limit(limitCount);

    if (error || !Array.isArray(data)) return [];
    const seen = new Set<string>();
    const results: SoundTrack[] = [];
    for (const row of data as Array<{
      id?: string;
      user_id?: string;
      title?: string;
      artist?: string;
      audio_url?: string;
      duration_sec?: number | null;
      category?: string | null;
    }>) {
      if (!row?.id || !row?.audio_url || seen.has(row.id)) continue;
      if (row.audio_url.startsWith('blob:') || row.audio_url.startsWith('data:')) continue;
      seen.add(row.id);
      const durSec =
        typeof row.duration_sec === 'number' && row.duration_sec > 0
          ? Math.round(row.duration_sec)
          : 180;
      results.push({
        id: row.id,
        title: row.title || 'Full Song',
        artist: row.artist || 'Creator',
        duration: formatSoundClock(durSec),
        durationSec: durSec,
        bpm: 110,
        notes: [],
        category: row.category || 'Music',
        useCount: 'Full Song',
        previewUrl: row.audio_url,
        source: row.audio_url.includes('res.cloudinary.com') ? 'cloudinary' : 'uploaded',
        uploadedByUserId: row.user_id,
        isFullSong: true,
      });
    }
    return results;
  } catch {
    return [];
  }
}

function mapSupabaseVideoRows(
  data: SupabaseVideoRow[],
  soundById: Map<string, SoundTrack>,
  soundByName: Map<string, SoundTrack>
): VideoPost[] {
  const seenIds = new Set<string>();
  return data
    .filter((row) => {
      if (
        !row?.id ||
        !row?.video_url ||
        row.video_url.startsWith('blob:') ||
        row.video_url.startsWith('data:') ||
        /^https?:\/\/(example\.com|localhost|127\.0\.0\.1)/i.test(row.video_url) ||
        seenIds.has(row.id)
      ) {
        return false;
      }
      seenIds.add(row.id);
      return true;
    })
    .map((row) => {
      let tags: string[] = ['#spark'];
      if (Array.isArray(row.hashtags)) {
        tags = row.hashtags;
      } else if (typeof row.hashtags === 'string' && row.hashtags.trim()) {
        tags = row.hashtags.split(/\s+/).filter(Boolean);
      }

      const isImg = isImageMediaUrl(row.video_url);
      const musicLabel = (row.music || 'No music').trim();
      const matchedSound =
        (row.sound_id ? soundById.get(row.sound_id) : undefined) ||
        soundByName.get(musicLabel.toLowerCase()) ||
        soundByName.get(musicLabel.split(' - ')[0].trim().toLowerCase());

      const resolvedTitle =
        (row.title && row.title.trim()) ||
        (row.caption && row.caption.trim().slice(0, 60)) ||
        'SPARK Video';
      const resolvedThumb =
        (row.thumbnail_url && row.thumbnail_url.trim()) ||
        (row.cover_url && row.cover_url.trim()) ||
        undefined;

      return {
        id: row.id,
        creatorId: row.user_id,
        title: resolvedTitle,
        caption: (row.caption && row.caption.trim()) || resolvedTitle,
        hashtags: tags,
        category: 'Dance' as VideoCategory,
        mediaUrl: row.video_url,
        fallbackMediaUrl: getCloudinary480pFallbackUrl(row.video_url) || undefined,
        coverUrl: resolvedThumb,
        isVideoFile: !isImg,
        likesCount: row.likes ?? 0,
        viewsCount: row.views ?? 0,
        likedByMe: false,
        sharesCount: 0,
        comments: [],
        createdAt: row.created_at || 'Recently',
        soundId: row.sound_id || matchedSound?.id || undefined,
        soundName: musicLabel || 'No music',
        soundPreviewUrl: row.sound_preview_url || matchedSound?.previewUrl || undefined,
        soundDurationSec:
          (typeof row.sound_duration_sec === 'number' && row.sound_duration_sec > 0
            ? row.sound_duration_sec
            : matchedSound?.durationSec) || undefined,
        soundVolume: typeof row.sound_volume === 'number' ? row.sound_volume : 85,
        originalVolume: typeof row.original_volume === 'number' ? row.original_volume : 100,
        soundStartSec: typeof row.sound_start_sec === 'number' ? row.sound_start_sec : 0,
      };
    });
}

export async function fetchVideosFromSupabaseWithStatus(
  limitCount = 60,
  userId?: string
): Promise<{ videos: VideoPost[]; error: string | null }> {
  if (!supabase) return { videos: [], error: 'Supabase is not configured.' };
  try {
    const soundsRes = await fetchSoundsFromSupabase(60);
    const runSelect = async (cols: string) => {
      let query = supabase!
        .from('videos')
        .select(cols)
        .order('created_at', { ascending: false })
        .limit(limitCount);
      if (userId) {
        query = query.eq('user_id', userId);
      }
      return await query;
    };

    // Query public.videos canonical columns first (id, user_id, title, video_url, thumbnail_url, created_at).
    let res = await runSelect('id, user_id, title, video_url, thumbnail_url, created_at');
    if (res.error && /(title|thumbnail_url)/i.test(res.error.message) && /column|schema cache|does not exist/i.test(res.error.message)) {
      res = await runSelect(
        'id, user_id, video_url, caption, hashtags, music, cover_url, likes, views, created_at'
      );
    }

    if (res.error) {
      const parts = [
        res.error.code ? `[${res.error.code}]` : '',
        res.error.message || 'Could not load videos from Supabase.',
        res.error.details ? `(${res.error.details})` : '',
      ].filter(Boolean);
      return { videos: [], error: parts.join(' ') };
    }
    if (!Array.isArray(res.data)) {
      return { videos: [], error: null };
    }

    const soundById = new Map<string, SoundTrack>();
    const soundByName = new Map<string, SoundTrack>();
    for (const s of [...soundsRes, ...TRENDING_SOUNDS]) {
      soundById.set(s.id, s);
      soundByName.set(`${s.title} - ${s.artist}`.toLowerCase(), s);
      soundByName.set(s.title.toLowerCase(), s);
    }

    return {
      videos: mapSupabaseVideoRows(
        res.data as unknown as SupabaseVideoRow[],
        soundById,
        soundByName
      ),
      error: null,
    };
  } catch (err) {
    return {
      videos: [],
      error: err instanceof Error ? err.message : 'Could not load videos from Supabase.',
    };
  }
}

export async function fetchUserVideosFromSupabase(
  userId: string,
  limitCount = 100
): Promise<{ videos: VideoPost[]; error: string | null }> {
  if (!userId) return { videos: [], error: null };
  return fetchVideosFromSupabaseWithStatus(limitCount, userId);
}

export async function fetchVideosFromSupabase(limitCount = 20): Promise<VideoPost[]> {
  const res = await fetchVideosFromSupabaseWithStatus(limitCount);
  return res.videos;
}

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_APP_STATE;
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.videos)) {
      return INITIAL_APP_STATE;
    }
    const seenUserIds = new Set<string>();
    const normalizedUsers = parsed.users
      .filter((u) => {
        if (!u?.id || u.id === 'user-demo' || seenUserIds.has(u.id)) return false;
        seenUserIds.add(u.id);
        return true;
      })
      .map((u) => {
        const seedMatch = INITIAL_APP_STATE.users.find((su) => su.id === u.id);
        return {
          ...u,
          country: u.country || 'Uganda',
          savedVideoIds: Array.isArray(u.savedVideoIds) ? u.savedVideoIds : [],
          isBanned: Boolean(u.isBanned),
          businessDescription:
            u.businessDescription ?? seedMatch?.businessDescription ?? '',
          businessLocation:
            u.businessLocation ?? seedMatch?.businessLocation ?? '',
          businessPhotos: Array.isArray(u.businessPhotos)
            ? u.businessPhotos.slice(0, 10)
            : seedMatch?.businessPhotos ?? [],
        };
      });
    const seenVideoIds = new Set<string>();
    const normalizedVideos = parsed.videos
      .filter((v) => {
        if (!v?.id || v.creatorId === 'user-demo' || v.id === 'vid-demo-1' || seenVideoIds.has(v.id)) return false;
        seenVideoIds.add(v.id);
        return true;
      })
      .map((v) => ({
        ...v,
        isHidden: Boolean(v.isHidden),
        repostedByIds: Array.isArray(v.repostedByIds) ? v.repostedByIds : [],
      }));

    const now = Date.now();
    const activeStories = Array.isArray(parsed.stories)
      ? parsed.stories.filter((s) => s.expiresAt > now)
      : [];

    const normalizedLiveStreams = Array.isArray(parsed.liveStreams)
      ? parsed.liveStreams.map((l) => ({
          ...l,
          comments: Array.isArray(l.comments) ? l.comments : [],
          pinnedComment: l.pinnedComment ?? null,
          guests: Array.isArray(l.guests) ? l.guests : [],
        }))
      : INITIAL_APP_STATE.liveStreams;

    return {
      ...parsed,
      currentUserId:
        parsed.currentUserId === 'user-demo' ? null : parsed.currentUserId,
      adminEmail: parsed.adminEmail ?? null,
      dataSaver: parsed.dataSaver ?? true,
      tapToPlayVideos: Boolean(parsed.tapToPlayVideos),
      users: normalizedUsers,
      videos: normalizedVideos,
      stories: activeStories,
      liveStreams: normalizedLiveStreams,
      cashOuts: Array.isArray(parsed.cashOuts) ? parsed.cashOuts : INITIAL_APP_STATE.cashOuts,
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : INITIAL_APP_STATE.reviews,
      reports: Array.isArray(parsed.reports) ? parsed.reports : INITIAL_APP_STATE.reports,
      enquiries: Array.isArray(parsed.enquiries) ? parsed.enquiries : [],
      paymentReceipts: Array.isArray(parsed.paymentReceipts) ? parsed.paymentReceipts : [],
      analyticsEvents: Array.isArray(parsed.analyticsEvents) ? parsed.analyticsEvents : [],
    };
  } catch {
    return INITIAL_APP_STATE;
  }
}

export function saveAppState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearAppState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function registerUserInDb(
  state: AppState,
  payload: {
    name: string;
    phone: string;
    password: string;
    role: UserRole;
    country: CountryCode;
  }
): { nextState: AppState; user: User; error?: string } {
  const normalizedPhone = payload.phone.trim();
  const existing = state.users.find((u) => u.phone === normalizedPhone);
  if (existing) {
    return { nextState: state, user: existing, error: 'Phone number is already registered. Please log in.' };
  }

  const slug =
    payload.name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 14) || 'user';

  const newUser: User = {
    id: `user-${Date.now()}`,
    name: payload.name.trim(),
    handle: `@${slug}`,
    phone: normalizedPhone,
    password: payload.password,
    role: payload.role,
    country: payload.country,
    avatar: '',
    bio:
      payload.role === 'creator'
        ? 'New creator on SPARK. Available for bookings and collaborations!'
        : 'Looking to discover and do BUSINESS with talented creators on SPARK.',
    skills: payload.role === 'creator' ? ['Video Content', 'Collaborations'] : ['Talent Scouting'],
    rating: 0,
    reviewsCount: 0,
    verifiedJobsCount: 0,
    followersCount: 1,
    followingIds: ['creator-zara'],
    savedVideoIds: [],
    coins: 100,
    diamonds: 0,
    realEarningsUgx: 0,
    totalGiftsReceived: 0,
    online: true,
    lastSeen: 'Online',
    isVerified: false,
    businessDescription: '',
    businessLocation: payload.country,
    businessPhotos: [],
    services: [],
  };

  const nextState: AppState = {
    ...state,
    currentUserId: newUser.id,
    users: [newUser, ...state.users],
  };
  saveAppState(nextState);
  return { nextState, user: newUser };
}

export function loginUserInDb(
  state: AppState,
  phone: string,
  password: string,
  country?: CountryCode
): { nextState: AppState; user?: User; error?: string } {
  const normalizedPhone = phone.trim();
  const found = state.users.find((u) => u.phone === normalizedPhone);
  if (!found) {
    return { nextState: state, error: 'Account not found for that phone number. Please sign up with email or Google.' };
  }
  if (found.password && found.password !== password) {
    return { nextState: state, error: 'Incorrect password. Please try again.' };
  }
  if (found.isBanned) {
    return {
      nextState: state,
      error: 'This account has been suspended by SPARK Admin.',
    };
  }
  const updatedUser = country && country !== found.country ? { ...found, country } : found;
  const nextState: AppState = {
    ...state,
    currentUserId: found.id,
    users:
      country && country !== found.country
        ? state.users.map((u) => (u.id === found.id ? updatedUser : u))
        : state.users,
  };
  saveAppState(nextState);
  return { nextState, user: updatedUser };
}

export function mapSupabaseAuthUserToSparkUser(
  authUser: SupabaseAuthUser,
  fallbackCountry: CountryCode = 'Uganda'
): User {
  const meta = (authUser.user_metadata || {}) as Record<string, unknown>;
  const email = (authUser.email || '').trim();
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (email ? email.split('@')[0] : 'User');
  const role: UserRole = meta.role === 'hirer' ? 'hirer' : 'creator';
  const country: CountryCode =
    typeof meta.country === 'string' && meta.country.trim()
      ? (meta.country as CountryCode)
      : fallbackCountry;
  const rawPhone =
    (typeof meta.phone === 'string' && meta.phone.trim()) ||
    authUser.phone ||
    '';
  const metaAvatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    '';
  const slug =
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 18) || 'user';
  const handle =
    typeof meta.handle === 'string' && meta.handle.trim()
      ? meta.handle.trim()
      : `@${slug}`;

  return {
    id: authUser.id,
    name: rawName,
    handle,
    phone: rawPhone,
    email: email || undefined,
    role,
    country,
    avatar: metaAvatar,
    bio:
      role === 'creator'
        ? 'New creator on SPARK. Available for bookings and collaborations!'
        : 'Looking to discover and do BUSINESS with talented creators on SPARK.',
    skills: role === 'creator' ? ['Video Content', 'Collaborations'] : ['Talent Scouting'],
    rating: 0,
    reviewsCount: 0,
    verifiedJobsCount: 0,
    followersCount: 1,
    followingIds: ['creator-zara'],
    savedVideoIds: [],
    blockedUserIds: [],
    coins: 100,
    diamonds: 0,
    realEarningsUgx: 0,
    totalGiftsReceived: 0,
    online: true,
    lastSeen: 'Online',
    isVerified: false,
    businessDescription: '',
    businessLocation: country,
    businessPhotos: [],
    services: [],
  };
}

export async function sendSupabaseEmailOtp(payload: {
  email: string;
  name?: string;
  phone?: string;
  country?: CountryCode;
  role?: UserRole;
  shouldCreateUser?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase Auth is not configured.' };
  }
  const cleanEmail = payload.email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }

  const slug =
    (payload.name || cleanEmail.split('@')[0] || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 18) || 'user';

  const { error } = await supabase.auth.signInWithOtp({
    email: cleanEmail,
    options: {
      shouldCreateUser: payload.shouldCreateUser ?? true,
      emailRedirectTo:
        typeof window !== 'undefined' ? window.location.origin : undefined,
      data: {
        ...(payload.name?.trim()
          ? { name: payload.name.trim(), full_name: payload.name.trim() }
          : {}),
        ...(payload.phone?.trim() ? { phone: payload.phone.trim() } : {}),
        ...(payload.country ? { country: payload.country } : {}),
        ...(payload.role ? { role: payload.role } : {}),
        ...(payload.name?.trim() ? { handle: `@${slug}` } : {}),
      },
    },
  });

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function signInWithSupabaseGoogle(): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) {
    return { ok: false, error: 'Supabase Auth is not configured.' };
  }

  const redirectTo =
    typeof window !== 'undefined' ? window.location.origin : undefined;

  const isFramed =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: isFramed,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    return { ok: false, error: error.message };
  }

  if (isFramed && data?.url && typeof window !== 'undefined') {
    try {
      window.top?.location.assign(data.url);
    } catch {
      window.location.assign(data.url);
    }
  }

  return { ok: true };
}

export async function uploadSignupProfilePicture(
  fileOrDataUrl: File | string,
  userId?: string
): Promise<string | null> {
  try {
    // Prefer server Cloudinary image endpoint when available
    let uploadBody: Blob;
    let fileName = 'avatar.jpg';
    if (typeof fileOrDataUrl === 'string') {
      if (!fileOrDataUrl.startsWith('data:') && !fileOrDataUrl.startsWith('blob:')) {
        return fileOrDataUrl;
      }
      const r = await fetch(fileOrDataUrl);
      uploadBody = await r.blob();
    } else {
      uploadBody = fileOrDataUrl;
      fileName = fileOrDataUrl.name || 'avatar.jpg';
    }

    try {
      const serverRes = await fetch('/api/images/upload', {
        method: 'POST',
        headers: {
          'Content-Type': uploadBody.type || 'image/jpeg',
          'x-file-name': fileName,
        },
        body: uploadBody,
      });
      if (serverRes.ok) {
        const json = (await serverRes.json()) as { url?: string };
        if (json?.url) return json.url;
      }
    } catch {
      // Fall back to Supabase Storage when server route is unavailable
    }

    if (supabase && userId) {
      const uploaded = await uploadMediaToSupabaseStorage(
        fileOrDataUrl,
        userId,
        'covers'
      );
      if (uploaded) return uploaded;
    }

    if (typeof fileOrDataUrl === 'string') {
      return fileOrDataUrl;
    }

    // Compact local data URL fallback if remote upload endpoints are unavailable
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(uploadBody);
    });
  } catch {
    return null;
  }
}

export async function saveSupabaseUserProfile(payload: {
  name: string;
  country: CountryCode;
  phone: string;
  role?: UserRole;
  avatarUrl?: string;
}): Promise<{ user: SupabaseAuthUser | null; error?: string }> {
  if (!supabase) {
    return { user: null, error: 'Supabase Auth is not configured.' };
  }

  const cleanName = payload.name.trim();
  const slug =
    cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 18) || 'user';

  const { data, error } = await supabase.auth.updateUser({
    data: {
      name: cleanName,
      full_name: cleanName,
      country: payload.country.trim(),
      phone: payload.phone.trim(),
      role: payload.role || 'creator',
      handle: `@${slug}`,
      ...(payload.avatarUrl ? { avatar_url: payload.avatarUrl } : {}),
    },
  });

  if (error) {
    return { user: null, error: error.message };
  }

  // Best-effort sync into public.profiles if the project defines that table
  const uid = data.user?.id;
  if (uid) {
    try {
      await supabase.from('profiles').upsert({
        id: uid,
        name: cleanName,
        country: payload.country.trim(),
        phone: payload.phone.trim(),
        email: data.user?.email || null,
        avatar_url: payload.avatarUrl || null,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Ignore cleanly if public.profiles table is not provisioned
    }
  }

  return { user: data.user };
}

export async function signUpWithSupabaseEmail(payload: {
  email: string;
  password: string;
  name: string;
  phone?: string;
  role: UserRole;
  country: CountryCode;
}): Promise<{
  user: SupabaseAuthUser | null;
  session: Session | null;
  needsEmailConfirmation: boolean;
  error?: string;
}> {
  if (!supabase) {
    return {
      user: null,
      session: null,
      needsEmailConfirmation: false,
      error: 'Supabase Auth is not configured.',
    };
  }

  const slug =
    payload.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 18) || 'user';

  const { data, error } = await supabase.auth.signUp({
    email: payload.email.trim(),
    password: payload.password,
    options: {
      emailRedirectTo:
        typeof window !== 'undefined' ? window.location.origin : undefined,
      data: {
        name: payload.name.trim(),
        phone: (payload.phone || '').trim(),
        role: payload.role,
        country: payload.country,
        handle: `@${slug}`,
      },
    },
  });

  if (error) {
    return {
      user: null,
      session: null,
      needsEmailConfirmation: false,
      error: error.message,
    };
  }

  return {
    user: data.user,
    session: data.session,
    needsEmailConfirmation: Boolean(data.user && !data.session),
  };
}

export async function signInWithSupabaseEmail(payload: {
  email: string;
  password: string;
}): Promise<{
  user: SupabaseAuthUser | null;
  session: Session | null;
  error?: string;
}> {
  if (!supabase) {
    return {
      user: null,
      session: null,
      error: 'Supabase Auth is not configured.',
    };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: payload.email.trim(),
    password: payload.password,
  });

  if (error) {
    return {
      user: null,
      session: null,
      error: error.message,
    };
  }

  return {
    user: data.user,
    session: data.session,
  };
}

export async function signOutSupabaseAuth(): Promise<void> {
  if (!supabase) return;
  try {
    await supabase.auth.signOut();
  } catch {
    // Ignore sign-out errors gracefully
  }
}

export async function getSupabaseAuthSession(): Promise<Session | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    return data.session;
  } catch {
    return null;
  }
}

export function onSupabaseAuthChange(
  callback: (event: string, session: Session | null) => void
): () => void {
  if (!supabase) return () => {};
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return () => {
    subscription.unsubscribe();
  };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function syncWatchSignalToSupabase(signal: {
  videoId: string;
  creatorId: string;
  category: string;
  hashtags?: string[];
  soundId?: string;
  watchSeconds?: number;
  watchPercentage?: number;
  completed?: boolean;
  skippedQuickly?: boolean;
  liked?: boolean;
  commented?: boolean;
  shared?: boolean;
  saved?: boolean;
  followedCreator?: boolean;
  notInterested?: boolean;
}): Promise<void> {
  if (!supabase) return;
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user?.id;
    if (!uid || !UUID_PATTERN.test(uid)) return;

    await supabase.from('video_watch_signals').upsert({
      user_id: uid,
      video_id: signal.videoId,
      creator_id: signal.creatorId,
      category: signal.category,
      hashtags: signal.hashtags || [],
      sound_id: signal.soundId || null,
      watch_seconds: Math.max(0, Math.round(signal.watchSeconds || 0)),
      watch_percentage: Math.max(0, Math.min(100, Number(signal.watchPercentage || 0))),
      completed: Boolean(signal.completed),
      skipped_quickly: Boolean(signal.skippedQuickly),
      liked: Boolean(signal.liked),
      commented: Boolean(signal.commented),
      shared: Boolean(signal.shared),
      saved: Boolean(signal.saved),
      followed_creator: Boolean(signal.followedCreator),
      not_interested: Boolean(signal.notInterested),
      last_watched_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  } catch {
    // Migration table may not be applied yet; ignore cleanly
  }
}

// ============================================================================
// SPARK End-to-End Encrypted Business Chat + Supabase Realtime Notifications
// ============================================================================

const E2E_IDB_NAME = 'spark_e2e_keystore_v1';
const E2E_IDB_STORE = 'device_keys';
const E2E_LS_PREFIX = 'spark_e2e_device_key_v1_';

interface StoredDeviceKeyPair {
  userId: string;
  publicJwk: JsonWebKey;
  privateKey: CryptoKey;
}

export interface SupabaseBusinessMessageRow {
  id: string;
  thread_id: string;
  sender_id: string;
  recipient_id: string;
  sender_public_key?: JsonWebKey | null;
  recipient_public_key?: JsonWebKey | null;
  key_mode?: 'ecdh' | 'sender-only';
  ciphertext: string;
  iv: string;
  encrypted_attachments?: EncryptedChatAttachment[] | null;
  is_edited?: boolean;
  edited_at?: string | null;
  deleted_for_everyone?: boolean;
  deleted_at?: string | null;
  deleted_by?: string | null;
  status: 'sent' | 'delivered' | 'read';
  created_at: string;
}

export interface SupabaseMessageReactionRow {
  id: string;
  message_id: string;
  thread_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface SupabaseInboxNotificationRow {
  id: string;
  recipient_id: string;
  sender_id: string;
  sender_name: string;
  sender_avatar?: string | null;
  thread_id: string;
  type: string;
  title: string;
  preview_ciphertext?: string | null;
  preview_iv?: string | null;
  sender_public_key?: JsonWebKey | null;
  has_attachment?: boolean;
  read: boolean;
  created_at: string;
}

const deviceKeyMemoryCache = new Map<string, StoredDeviceKeyPair>();
const peerPublicKeyMemoryCache = new Map<string, JsonWebKey>();
let sharedBusinessRealtimeChannel: RealtimeChannel | null = null;
let sharedBusinessChannelReady = false;

export function makeBusinessThreadId(userA: string, userB: string): string {
  const pair = [String(userA || '').trim(), String(userB || '').trim()].sort();
  return `bchat-${pair[0]}__${pair[1]}`;
}

export function formatChatClockTime(isoOrDate?: string | Date): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  }
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function openE2EKeyDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(E2E_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(E2E_IDB_STORE)) {
          db.createObjectStore(E2E_IDB_STORE, { keyPath: 'userId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readKeyPairFromIdb(userId: string): Promise<StoredDeviceKeyPair | null> {
  const db = await openE2EKeyDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(E2E_IDB_STORE, 'readonly');
      const store = tx.objectStore(E2E_IDB_STORE);
      const req = store.get(userId);
      req.onsuccess = () => {
        const val = req.result as StoredDeviceKeyPair | undefined;
        resolve(val?.privateKey && val?.publicJwk ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeKeyPairToIdb(pair: StoredDeviceKeyPair): Promise<void> {
  const db = await openE2EKeyDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(E2E_IDB_STORE, 'readwrite');
      const store = tx.objectStore(E2E_IDB_STORE);
      store.put(pair);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function readKeyPairFromLocalFallback(userId: string): Promise<StoredDeviceKeyPair | null> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) return null;
  try {
    const raw = window.localStorage.getItem(`${E2E_LS_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { publicJwk?: JsonWebKey; privateJwk?: JsonWebKey };
    if (!parsed?.publicJwk || !parsed?.privateJwk) return null;
    const privateKey = await window.crypto.subtle.importKey(
      'jwk',
      parsed.privateJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveKey', 'deriveBits']
    );
    return { userId, publicJwk: parsed.publicJwk, privateKey };
  } catch {
    return null;
  }
}

export async function ensureDeviceE2EKeys(
  userId: string,
  authTokenForServer?: string | null
): Promise<StoredDeviceKeyPair | null> {
  if (!userId || typeof window === 'undefined' || !window.crypto?.subtle) return null;
  const cached = deviceKeyMemoryCache.get(userId);
  if (cached) return cached;

  let stored = (await readKeyPairFromIdb(userId)) || (await readKeyPairFromLocalFallback(userId));

  if (!stored) {
    try {
      const generated = await window.crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        ['deriveKey', 'deriveBits']
      );
      const publicJwk = await window.crypto.subtle.exportKey('jwk', generated.publicKey);
      stored = { userId, publicJwk, privateKey: generated.privateKey };
      await writeKeyPairToIdb(stored);
    } catch {
      // Fallback for restricted storage environments: extractable key stored locally
      try {
        const generated = await window.crypto.subtle.generateKey(
          { name: 'ECDH', namedCurve: 'P-256' },
          true,
          ['deriveKey', 'deriveBits']
        );
        const publicJwk = await window.crypto.subtle.exportKey('jwk', generated.publicKey);
        const privateJwk = await window.crypto.subtle.exportKey('jwk', generated.privateKey);
        stored = { userId, publicJwk, privateKey: generated.privateKey };
        window.localStorage.setItem(
          `${E2E_LS_PREFIX}${userId}`,
          JSON.stringify({ publicJwk, privateJwk })
        );
      } catch {
        return null;
      }
    }
  }

  deviceKeyMemoryCache.set(userId, stored);
  peerPublicKeyMemoryCache.set(userId, stored.publicJwk);

  // Publish ONLY public JWK to Supabase (private key NEVER leaves this device)
  if (supabase) {
    try {
      const { data: sessData } = await supabase.auth.getSession();
      if (sessData.session?.user?.id === userId) {
        await supabase.from('e2e_public_keys').upsert({
          user_id: userId,
          public_jwk: stored.publicJwk,
          updated_at: new Date().toISOString(),
        });
      }
    } catch {
      // Table may not exist yet; still cached locally & synced via server endpoint if running
    }
  }

  if (authTokenForServer) {
    try {
      await fetch('/api/users/e2e-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authTokenForServer}`,
        },
        body: JSON.stringify({ publicJwk: stored.publicJwk }),
      });
    } catch {
      // Ignore if running static Vercel without Express
    }
  }

  return stored;
}

export async function fetchPeerE2EPublicKey(
  peerUserId: string,
  usersHint?: User[]
): Promise<JsonWebKey | null> {
  if (!peerUserId) return null;
  const cached = peerPublicKeyMemoryCache.get(peerUserId);
  if (cached) return cached;

  const hintMatch = usersHint?.find((u) => u.id === peerUserId)?.e2ePublicKey;
  if (hintMatch && hintMatch.kty) {
    peerPublicKeyMemoryCache.set(peerUserId, hintMatch);
    return hintMatch;
  }

  if (supabase) {
    try {
      const { data } = await supabase
        .from('e2e_public_keys')
        .select('public_jwk')
        .eq('user_id', peerUserId)
        .maybeSingle();
      const jwk = (data as { public_jwk?: JsonWebKey } | null)?.public_jwk;
      if (jwk && jwk.kty) {
        peerPublicKeyMemoryCache.set(peerUserId, jwk);
        return jwk;
      }
    } catch {
      // Ignore query errors if table isn't provisioned yet
    }
  }

  return null;
}

async function deriveAesKeyFromEcdh(
  myPrivateKey: CryptoKey,
  peerPublicJwk: JsonWebKey
): Promise<CryptoKey> {
  const peerKey = await window.crypto.subtle.importKey(
    'jwk',
    peerPublicJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
  return window.crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptUtf8WithAesGcm(
  aesKey: CryptoKey,
  plaintext: string
): Promise<{ ciphertext: string; iv: string }> {
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    encoded
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(cipherBuf)),
    iv: bytesToBase64(iv),
  };
}

async function decryptUtf8WithAesGcm(
  aesKey: CryptoKey,
  ciphertextB64: string,
  ivB64: string
): Promise<string> {
  const iv = base64ToBytes(ivB64);
  const cipherBytes = base64ToBytes(ciphertextB64);
  const plainBuf = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(iv) },
    aesKey,
    new Uint8Array(cipherBytes)
  );
  return new TextDecoder().decode(plainBuf);
}

export async function encryptBusinessMessagePayload(payload: {
  myUserId: string;
  peerUserId: string;
  text: string;
  attachments?: ChatAttachment[];
  isHireStarter?: boolean;
  bookingQuote?: BookingQuote;
  usersHint?: User[];
  authToken?: string | null;
}): Promise<{
  envelope: EncryptedChatEnvelope;
  previewCiphertext: string;
  previewIv: string;
} | null> {
  const myKeys = await ensureDeviceE2EKeys(payload.myUserId, payload.authToken);
  if (!myKeys) return null;

  const peerJwk = await fetchPeerE2EPublicKey(payload.peerUserId, payload.usersHint);
  const keyMode: 'ecdh' | 'sender-only' = peerJwk ? 'ecdh' : 'sender-only';
  const targetJwk = peerJwk || myKeys.publicJwk;
  const aesKey = await deriveAesKeyFromEcdh(myKeys.privateKey, targetJwk);

  const bodyPlain = JSON.stringify({
    text: payload.text,
    isHireStarter: Boolean(payload.isHireStarter),
    bookingQuote: payload.bookingQuote || null,
  });
  const encryptedBody = await encryptUtf8WithAesGcm(aesKey, bodyPlain);

  const encryptedAttachments: EncryptedChatAttachment[] = [];
  if (payload.attachments && payload.attachments.length > 0) {
    for (const att of payload.attachments) {
      const attPlain = JSON.stringify({
        url: att.url,
        name: att.name,
        type: att.type,
      });
      const encAtt = await encryptUtf8WithAesGcm(aesKey, attPlain);
      encryptedAttachments.push({
        id: att.id,
        type: att.type,
        name: 'encrypted-attachment',
        ciphertext: encAtt.ciphertext,
        iv: encAtt.iv,
      });
    }
  }

  const previewPlain =
    payload.text.trim().slice(0, 80) ||
    (encryptedAttachments.length > 0 ? 'Sent a photo' : 'New business message');
  const encryptedPreview = await encryptUtf8WithAesGcm(aesKey, previewPlain);

  return {
    envelope: {
      ciphertext: encryptedBody.ciphertext,
      iv: encryptedBody.iv,
      senderPublicKey: myKeys.publicJwk,
      recipientPublicKey: peerJwk || null,
      keyMode,
      encryptedAttachments,
    },
    previewCiphertext: encryptedPreview.ciphertext,
    previewIv: encryptedPreview.iv,
  };
}

export async function decryptBusinessMessageEnvelope(payload: {
  myUserId: string;
  senderId: string;
  recipientId?: string;
  envelope: EncryptedChatEnvelope;
  usersHint?: User[];
}): Promise<{
  text: string;
  isHireStarter?: boolean;
  bookingQuote?: BookingQuote;
  attachments?: ChatAttachment[];
  decrypted: boolean;
}> {
  try {
    const myKeys = await ensureDeviceE2EKeys(payload.myUserId);
    if (!myKeys) {
      return { text: '[Encrypted message — device key unavailable]', decrypted: false };
    }

    const { envelope, senderId, recipientId, myUserId } = payload;
    let pairJwk: JsonWebKey | null = null;
    if (envelope.keyMode === 'sender-only' && senderId === myUserId) {
      pairJwk = myKeys.publicJwk;
    } else if (senderId === myUserId) {
      pairJwk =
        envelope.recipientPublicKey ||
        (recipientId ? await fetchPeerE2EPublicKey(recipientId, payload.usersHint) : null);
    } else {
      pairJwk =
        envelope.senderPublicKey ||
        (await fetchPeerE2EPublicKey(senderId, payload.usersHint));
    }

    if (!pairJwk) {
      return { text: '[Encrypted message — awaiting sender key]', decrypted: false };
    }

    const aesKey = await deriveAesKeyFromEcdh(myKeys.privateKey, pairJwk);
    const bodyStr = await decryptUtf8WithAesGcm(aesKey, envelope.ciphertext, envelope.iv);
    const parsedBody = JSON.parse(bodyStr) as {
      text?: string;
      isHireStarter?: boolean;
      bookingQuote?: BookingQuote | null;
    };

    const decryptedAttachments: ChatAttachment[] = [];
    if (Array.isArray(envelope.encryptedAttachments)) {
      for (const encAtt of envelope.encryptedAttachments) {
        try {
          const attStr = await decryptUtf8WithAesGcm(aesKey, encAtt.ciphertext, encAtt.iv);
          const parsedAtt = JSON.parse(attStr) as {
            url?: string;
            name?: string;
            type?: 'image' | 'video';
          };
          if (parsedAtt.url) {
            decryptedAttachments.push({
              id: encAtt.id,
              type: parsedAtt.type || encAtt.type || 'image',
              name: parsedAtt.name || 'Photo',
              url: parsedAtt.url,
            });
          }
        } catch {
          // Skip undecryptable attachment safely
        }
      }
    }

    return {
      text: parsedBody.text || '',
      isHireStarter: Boolean(parsedBody.isHireStarter),
      bookingQuote: parsedBody.bookingQuote || undefined,
      attachments: decryptedAttachments.length > 0 ? decryptedAttachments : undefined,
      decrypted: true,
    };
  } catch {
    return {
      text: '[Encrypted message — open on your registered device]',
      decrypted: false,
    };
  }
}

export async function decryptInboxNotificationPreview(payload: {
  myUserId: string;
  row: SupabaseInboxNotificationRow;
}): Promise<string> {
  const { myUserId, row } = payload;
  if (row.preview_ciphertext && row.preview_iv && row.sender_public_key) {
    try {
      const myKeys = await ensureDeviceE2EKeys(myUserId);
      if (myKeys) {
        const aesKey = await deriveAesKeyFromEcdh(myKeys.privateKey, row.sender_public_key);
        const plain = await decryptUtf8WithAesGcm(aesKey, row.preview_ciphertext, row.preview_iv);
        if (plain) return `${row.sender_name}: ${plain}`;
      }
    } catch {
      // Fall back to safe non-plaintext label
    }
  }
  return row.has_attachment
    ? `${row.sender_name} sent you a photo`
    : `${row.sender_name} sent you an encrypted message`;
}

export async function sendEncryptedBusinessMessageToSupabase(payload: {
  messageId: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderAvatar?: string;
  recipientId: string;
  envelope: EncryptedChatEnvelope;
  previewCiphertext: string;
  previewIv: string;
  hasAttachment: boolean;
  isBusinessStarter?: boolean;
}): Promise<{ savedRemote: boolean; notificationRow: SupabaseInboxNotificationRow }> {
  const createdAt = new Date().toISOString();
  const notifId = `bnotif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const messageRow: SupabaseBusinessMessageRow = {
    id: payload.messageId,
    thread_id: payload.threadId,
    sender_id: payload.senderId,
    recipient_id: payload.recipientId,
    sender_public_key: payload.envelope.senderPublicKey,
    recipient_public_key: payload.envelope.recipientPublicKey || null,
    key_mode: payload.envelope.keyMode,
    ciphertext: payload.envelope.ciphertext,
    iv: payload.envelope.iv,
    encrypted_attachments: payload.envelope.encryptedAttachments || [],
    status: 'sent',
    created_at: createdAt,
  };

  const notificationRow: SupabaseInboxNotificationRow = {
    id: notifId,
    recipient_id: payload.recipientId,
    sender_id: payload.senderId,
    sender_name: payload.senderName,
    sender_avatar: payload.senderAvatar || null,
    thread_id: payload.threadId,
    type: 'message',
    title: payload.isBusinessStarter ? 'New Business Message' : 'New Business Chat Message',
    preview_ciphertext: payload.previewCiphertext,
    preview_iv: payload.previewIv,
    sender_public_key: payload.envelope.senderPublicKey,
    has_attachment: payload.hasAttachment,
    read: false,
    created_at: createdAt,
  };

  let savedRemote = false;

  if (supabase) {
    try {
      const { data: sessData } = await supabase.auth.getSession();
      if (sessData.session?.user?.id === payload.senderId) {
        const { error: msgErr } = await supabase
          .from('business_messages')
          .insert(messageRow);
        if (!msgErr) {
          savedRemote = true;
        }
        await supabase.from('inbox_notifications').insert(notificationRow);
      }
    } catch {
      // Fall back to Realtime Broadcast below
    }

    // Also broadcast via Supabase Realtime so instant delivery works immediately
    try {
      if (sharedBusinessRealtimeChannel && sharedBusinessChannelReady) {
        await sharedBusinessRealtimeChannel.send({
          type: 'broadcast',
          event: 'business:message',
          payload: { messageRow, notificationRow },
        });
      }
    } catch {
      // Ignore transient broadcast issues
    }
  }

  return { savedRemote, notificationRow };
}

export async function updateSupabaseBusinessMessageStatus(payload: {
  messageIds: string[];
  threadId: string;
  senderId: string;
  recipientId: string;
  status: 'delivered' | 'read';
}): Promise<void> {
  if (!supabase || payload.messageIds.length === 0) return;
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id === payload.recipientId) {
      await supabase
        .from('business_messages')
        .update({ status: payload.status })
        .in('id', payload.messageIds)
        .eq('recipient_id', payload.recipientId);
    }
    if (sharedBusinessRealtimeChannel && sharedBusinessChannelReady) {
      await sharedBusinessRealtimeChannel.send({
        type: 'broadcast',
        event: 'business:status',
        payload: {
          threadId: payload.threadId,
          messageIds: payload.messageIds,
          recipientId: payload.recipientId,
          senderId: payload.senderId,
          status: payload.status,
        },
      });
    }
  } catch {
    // Ignore cleanly if table/channel unavailable
  }
}

export async function markSupabaseInboxNotificationRead(
  notificationId: string,
  recipientId: string
): Promise<void> {
  if (!supabase || !notificationId) return;
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id === recipientId) {
      await supabase
        .from('inbox_notifications')
        .update({ read: true })
        .eq('id', notificationId)
        .eq('recipient_id', recipientId);
    }
  } catch {
    // Ignore cleanly
  }
}

export async function loadEncryptedBusinessInboxFromSupabase(
  myUserId: string,
  usersHint?: User[]
): Promise<{
  threads: ChatThread[];
  notifications: NotificationItem[];
}> {
  if (!supabase || !myUserId) {
    return { threads: [], notifications: [] };
  }

  const threadsMap = new Map<string, ChatThread>();
  const notifications: NotificationItem[] = [];

  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id !== myUserId) {
      return { threads: [], notifications: [] };
    }

    const { data: msgRows } = await supabase
      .from('business_messages')
      .select('*')
      .or(`sender_id.eq.${myUserId},recipient_id.eq.${myUserId}`)
      .order('created_at', { ascending: true })
      .limit(300);

    if (Array.isArray(msgRows)) {
      const typedRows = msgRows as SupabaseBusinessMessageRow[];
      const messageIds = typedRows.map((r) => r.id).filter(Boolean);
      const reactionsByMessageId = new Map<string, MessageReaction[]>();

      if (messageIds.length > 0) {
        try {
          const { data: reactionRows } = await supabase
            .from('message_reactions')
            .select('id, message_id, thread_id, user_id, emoji, created_at')
            .in('message_id', messageIds);

          if (Array.isArray(reactionRows)) {
            for (const rr of reactionRows as SupabaseMessageReactionRow[]) {
              const existingReactions = reactionsByMessageId.get(rr.message_id) || [];
              existingReactions.push({
                id: rr.id,
                messageId: rr.message_id,
                threadId: rr.thread_id,
                userId: rr.user_id,
                emoji: rr.emoji,
                createdAt: rr.created_at,
              });
              reactionsByMessageId.set(rr.message_id, existingReactions);
            }
          }
        } catch {
          // Table may not be provisioned yet
        }
      }

      const undeliveredIncomingIds: string[] = [];
      for (const raw of typedRows) {
        const isDeleted = Boolean(raw.deleted_for_everyone);
        const envelope: EncryptedChatEnvelope = {
          ciphertext: raw.ciphertext || '',
          iv: raw.iv || '',
          senderPublicKey: raw.sender_public_key || ({} as JsonWebKey),
          recipientPublicKey: raw.recipient_public_key || null,
          keyMode: raw.key_mode || 'ecdh',
          encryptedAttachments: isDeleted
            ? []
            : Array.isArray(raw.encrypted_attachments)
            ? raw.encrypted_attachments
            : [],
        };
        const dec = isDeleted
          ? {
              text: 'This message was deleted',
              isHireStarter: false,
              bookingQuote: undefined,
              attachments: undefined,
              decrypted: true,
            }
          : await decryptBusinessMessageEnvelope({
              myUserId,
              senderId: raw.sender_id,
              recipientId: raw.recipient_id,
              envelope,
              usersHint,
            });

        const peerId = raw.sender_id === myUserId ? raw.recipient_id : raw.sender_id;
        const threadId = raw.thread_id || makeBusinessThreadId(raw.sender_id, raw.recipient_id);
        const timeStr = formatChatClockTime(raw.created_at);
        const effectiveStatus =
          raw.recipient_id === myUserId && raw.status === 'sent' ? 'delivered' : raw.status;

        if (raw.recipient_id === myUserId && raw.status === 'sent') {
          undeliveredIncomingIds.push(raw.id);
        }

        const msg: ChatMessage = {
          id: raw.id,
          senderId: raw.sender_id,
          recipientId: raw.recipient_id,
          text: dec.text,
          attachments: dec.attachments,
          bookingQuote: dec.bookingQuote,
          timestamp: timeStr,
          isHireStarter: dec.isHireStarter,
          isEncrypted: true,
          encryptedEnvelope: envelope,
          isEdited: Boolean(raw.is_edited),
          editedAt: raw.edited_at || undefined,
          deletedForEveryone: isDeleted,
          deletedAt: raw.deleted_at || undefined,
          deletedBy: raw.deleted_by || undefined,
          reactions: reactionsByMessageId.get(raw.id) || [],
          status: effectiveStatus,
        };

        const preview = isDeleted
          ? 'This message was deleted'
          : dec.text || (dec.attachments?.length ? 'Photo attachment' : 'Encrypted message');

        const existing = threadsMap.get(threadId);
        if (!existing) {
          threadsMap.set(threadId, {
            id: threadId,
            participantId: peerId,
            participantIds: [myUserId, peerId],
            lastMessage: preview,
            lastMessageTime: timeStr,
            unreadCount: raw.recipient_id === myUserId && raw.status !== 'read' ? 1 : 0,
            isBusinessChat: true,
            messages: [msg],
          });
        } else {
          existing.messages.push(msg);
          existing.lastMessage = preview;
          existing.lastMessageTime = timeStr;
          if (raw.recipient_id === myUserId && raw.status !== 'read') {
            existing.unreadCount += 1;
          }
        }
      }

      if (undeliveredIncomingIds.length > 0) {
        await supabase
          .from('business_messages')
          .update({ status: 'delivered' })
          .in('id', undeliveredIncomingIds)
          .eq('recipient_id', myUserId);
      }
    }

    const { data: notifRows } = await supabase
      .from('inbox_notifications')
      .select('*')
      .eq('recipient_id', myUserId)
      .order('created_at', { ascending: false })
      .limit(50);

    if (Array.isArray(notifRows)) {
      for (const n of notifRows as SupabaseInboxNotificationRow[]) {
        const body = await decryptInboxNotificationPreview({ myUserId, row: n });
        notifications.push({
          id: n.id,
          type: 'message',
          title: n.title || 'New Business Message',
          body,
          time: formatChatClockTime(n.created_at),
          read: Boolean(n.read),
          recipientUserId: n.recipient_id,
          targetUserId: n.sender_id,
          targetThreadId: n.thread_id,
          senderName: n.sender_name,
          senderAvatar: n.sender_avatar || undefined,
        });
      }
    }
  } catch {
    // Migration tables may not be created yet; return cleanly
  }

  return {
    threads: Array.from(threadsMap.values()).reverse(),
    notifications,
  };
}

export async function sendSupabaseTypingBroadcast(payload: {
  threadId: string;
  senderId: string;
  recipientId: string;
  isTyping: boolean;
}): Promise<void> {
  if (!supabase || !sharedBusinessRealtimeChannel || !sharedBusinessChannelReady) return;
  try {
    await sharedBusinessRealtimeChannel.send({
      type: 'broadcast',
      event: 'business:typing',
      payload,
    });
  } catch {
    // Ignore typing broadcast failure
  }
}

export function subscribeToSupabaseBusinessRealtime(
  myUserId: string,
  handlers: {
    onEncryptedMessage: (row: SupabaseBusinessMessageRow) => void;
    onMessageUpdated?: (row: SupabaseBusinessMessageRow) => void;
    onMessageStatus: (payload: {
      threadId: string;
      messageIds: string[];
      status: 'delivered' | 'read';
    }) => void;
    onReactionUpsert?: (row: SupabaseMessageReactionRow) => void;
    onReactionDelete?: (oldRow: Partial<SupabaseMessageReactionRow>) => void;
    onInboxNotification: (row: SupabaseInboxNotificationRow) => void;
    onTyping: (payload: { threadId: string; senderId: string; isTyping: boolean }) => void;
  }
): () => void {
  if (!supabase || !myUserId) return () => {};

  sharedBusinessChannelReady = false;
  const channel = supabase.channel('spark-business-realtime', {
    config: { broadcast: { self: false } },
  });
  sharedBusinessRealtimeChannel = channel;

  channel
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'business_messages',
        filter: `recipient_id=eq.${myUserId}`,
      },
      (payload) => {
        const row = payload.new as SupabaseBusinessMessageRow | undefined;
        if (row?.id) handlers.onEncryptedMessage(row);
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'business_messages',
        filter: `sender_id=eq.${myUserId}`,
      },
      (payload) => {
        const row = payload.new as SupabaseBusinessMessageRow | undefined;
        if (!row?.id) return;
        if (row.status === 'delivered' || row.status === 'read') {
          handlers.onMessageStatus({
            threadId: row.thread_id,
            messageIds: [row.id],
            status: row.status,
          });
        }
        if (row.is_edited || row.deleted_for_everyone) {
          handlers.onMessageUpdated?.(row);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'business_messages',
        filter: `recipient_id=eq.${myUserId}`,
      },
      (payload) => {
        const row = payload.new as SupabaseBusinessMessageRow | undefined;
        if (row?.id && (row.is_edited || row.deleted_for_everyone)) {
          handlers.onMessageUpdated?.(row);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'message_reactions',
      },
      (payload) => {
        const row = payload.new as SupabaseMessageReactionRow | undefined;
        if (row?.id && row.message_id) handlers.onReactionUpsert?.(row);
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'message_reactions',
      },
      (payload) => {
        const row = payload.new as SupabaseMessageReactionRow | undefined;
        if (row?.id && row.message_id) handlers.onReactionUpsert?.(row);
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: 'message_reactions',
      },
      (payload) => {
        const oldRow = payload.old as Partial<SupabaseMessageReactionRow> | undefined;
        if (oldRow && (oldRow.id || (oldRow.message_id && oldRow.user_id))) {
          handlers.onReactionDelete?.(oldRow);
        }
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'inbox_notifications',
        filter: `recipient_id=eq.${myUserId}`,
      },
      (payload) => {
        const row = payload.new as SupabaseInboxNotificationRow | undefined;
        if (row?.id) handlers.onInboxNotification(row);
      }
    )
    .on('broadcast', { event: 'business:message' }, ({ payload }) => {
      const msgRow = payload?.messageRow as SupabaseBusinessMessageRow | undefined;
      const notifRow = payload?.notificationRow as SupabaseInboxNotificationRow | undefined;
      if (msgRow && (msgRow.recipient_id === myUserId || msgRow.sender_id === myUserId)) {
        handlers.onEncryptedMessage(msgRow);
      }
      if (notifRow && notifRow.recipient_id === myUserId) {
        handlers.onInboxNotification(notifRow);
      }
    })
    .on('broadcast', { event: 'business:message_update' }, ({ payload }) => {
      const row = payload?.messageRow as SupabaseBusinessMessageRow | undefined;
      if (row?.id && (row.recipient_id === myUserId || row.sender_id === myUserId)) {
        handlers.onMessageUpdated?.(row);
      }
    })
    .on('broadcast', { event: 'business:status' }, ({ payload }) => {
      if (payload?.senderId === myUserId && Array.isArray(payload?.messageIds)) {
        handlers.onMessageStatus({
          threadId: String(payload.threadId || ''),
          messageIds: payload.messageIds as string[],
          status: payload.status === 'read' ? 'read' : 'delivered',
        });
      }
    })
    .on('broadcast', { event: 'business:typing' }, ({ payload }) => {
      if (payload?.recipientId === myUserId && payload?.senderId !== myUserId) {
        handlers.onTyping({
          threadId: String(payload.threadId || ''),
          senderId: String(payload.senderId || ''),
          isTyping: Boolean(payload.isTyping),
        });
      }
    })
    .subscribe((status) => {
      sharedBusinessChannelReady = status === 'SUBSCRIBED';
    });

  return () => {
    sharedBusinessChannelReady = false;
    if (sharedBusinessRealtimeChannel === channel) {
      sharedBusinessRealtimeChannel = null;
    }
    void supabase?.removeChannel(channel);
  };
}

export async function upsertMessageReactionInSupabase(payload: {
  messageId: string;
  threadId: string;
  userId: string;
  emoji: string;
}): Promise<{ reaction: MessageReaction | null; error?: string }> {
  const id = `mreact-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const createdAt = new Date().toISOString();
  const fallback: MessageReaction = {
    id,
    messageId: payload.messageId,
    threadId: payload.threadId,
    userId: payload.userId,
    emoji: payload.emoji,
    createdAt,
  };
  if (!supabase) return { reaction: fallback };
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id !== payload.userId) {
      return { reaction: fallback };
    }
    const { data, error } = await supabase
      .from('message_reactions')
      .upsert(
        {
          id,
          message_id: payload.messageId,
          thread_id: payload.threadId,
          user_id: payload.userId,
          emoji: payload.emoji,
        },
        { onConflict: 'message_id,user_id' }
      )
      .select('id, message_id, thread_id, user_id, emoji, created_at')
      .maybeSingle();

    if (error) return { reaction: fallback, error: error.message };
    const row = data as SupabaseMessageReactionRow | null;
    if (!row) return { reaction: fallback };
    return {
      reaction: {
        id: row.id,
        messageId: row.message_id,
        threadId: row.thread_id,
        userId: row.user_id,
        emoji: row.emoji,
        createdAt: row.created_at,
      },
    };
  } catch (err) {
    return { reaction: fallback, error: err instanceof Error ? err.message : 'Reaction failed' };
  }
}

export async function removeMessageReactionInSupabase(payload: {
  messageId: string;
  userId: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: true };
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id !== payload.userId) {
      return { ok: true };
    }
    const { error } = await supabase
      .from('message_reactions')
      .delete()
      .eq('message_id', payload.messageId)
      .eq('user_id', payload.userId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to remove reaction' };
  }
}

export async function editEncryptedBusinessMessageInSupabase(payload: {
  messageId: string;
  threadId: string;
  myUserId: string;
  peerUserId: string;
  newText: string;
  previousEnvelope?: EncryptedChatEnvelope;
  isHireStarter?: boolean;
  bookingQuote?: BookingQuote;
  usersHint?: User[];
}): Promise<{
  ok: boolean;
  editedAt: string;
  newEnvelope?: EncryptedChatEnvelope;
  error?: string;
}> {
  const editedAt = new Date().toISOString();
  try {
    const myKeys = await ensureDeviceE2EKeys(payload.myUserId);
    if (!myKeys) {
      return { ok: false, editedAt, error: 'Device encryption key unavailable.' };
    }

    const prevEnv = payload.previousEnvelope;
    let pairJwk: JsonWebKey | null = null;
    if (prevEnv?.keyMode === 'sender-only') {
      pairJwk = myKeys.publicJwk;
    } else {
      pairJwk =
        prevEnv?.recipientPublicKey ||
        (await fetchPeerE2EPublicKey(payload.peerUserId, payload.usersHint));
    }

    const keyMode: 'ecdh' | 'sender-only' =
      prevEnv?.keyMode === 'sender-only' || !pairJwk ? 'sender-only' : 'ecdh';
    const targetJwk = pairJwk || myKeys.publicJwk;
    const aesKey = await deriveAesKeyFromEcdh(myKeys.privateKey, targetJwk);

    const bodyPlain = JSON.stringify({
      text: payload.newText,
      isHireStarter: Boolean(payload.isHireStarter),
      bookingQuote: payload.bookingQuote || null,
    });
    const encryptedBody = await encryptUtf8WithAesGcm(aesKey, bodyPlain);

    const newEnvelope: EncryptedChatEnvelope = {
      ciphertext: encryptedBody.ciphertext,
      iv: encryptedBody.iv,
      senderPublicKey: prevEnv?.senderPublicKey || myKeys.publicJwk,
      recipientPublicKey: prevEnv?.recipientPublicKey ?? pairJwk ?? null,
      keyMode,
      encryptedAttachments: prevEnv?.encryptedAttachments || [],
    };

    if (supabase) {
      const { data: sessData } = await supabase.auth.getSession();
      if (sessData.session?.user?.id === payload.myUserId) {
        const { error: updErr } = await supabase
          .from('business_messages')
          .update({
            ciphertext: encryptedBody.ciphertext,
            iv: encryptedBody.iv,
            is_edited: true,
            edited_at: editedAt,
          })
          .eq('id', payload.messageId)
          .eq('sender_id', payload.myUserId);

        if (updErr) {
          return { ok: false, editedAt, newEnvelope, error: updErr.message };
        }

        // Record ciphertext edit history (never plaintext)
        let nextVersion = 1;
        try {
          const { count } = await supabase
            .from('message_edit_history')
            .select('id', { count: 'exact', head: true })
            .eq('message_id', payload.messageId);
          nextVersion = (count || 0) + 1;
        } catch {
          nextVersion = 1;
        }

        await supabase.from('message_edit_history').insert({
          id: `medit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          message_id: payload.messageId,
          thread_id: payload.threadId,
          editor_id: payload.myUserId,
          previous_ciphertext: prevEnv?.ciphertext || '',
          previous_iv: prevEnv?.iv || '',
          new_ciphertext: encryptedBody.ciphertext,
          new_iv: encryptedBody.iv,
          edit_version: nextVersion,
          is_edited: true,
          edited_at: editedAt,
        });

        if (sharedBusinessRealtimeChannel && sharedBusinessChannelReady) {
          await sharedBusinessRealtimeChannel.send({
            type: 'broadcast',
            event: 'business:message_update',
            payload: {
              messageRow: {
                id: payload.messageId,
                thread_id: payload.threadId,
                sender_id: payload.myUserId,
                recipient_id: payload.peerUserId,
                sender_public_key: newEnvelope.senderPublicKey,
                recipient_public_key: newEnvelope.recipientPublicKey || null,
                key_mode: newEnvelope.keyMode,
                ciphertext: newEnvelope.ciphertext,
                iv: newEnvelope.iv,
                encrypted_attachments: newEnvelope.encryptedAttachments || [],
                is_edited: true,
                edited_at: editedAt,
                deleted_for_everyone: false,
                status: 'sent',
                created_at: editedAt,
              } satisfies SupabaseBusinessMessageRow,
            },
          });
        }
      }
    }

    return { ok: true, editedAt, newEnvelope };
  } catch (err) {
    return {
      ok: false,
      editedAt,
      error: err instanceof Error ? err.message : 'Unable to edit encrypted message.',
    };
  }
}

export async function deleteBusinessMessageForEveryoneInSupabase(payload: {
  messageId: string;
  threadId: string;
  myUserId: string;
  peerUserId: string;
}): Promise<{ ok: boolean; deletedAt: string; error?: string }> {
  const deletedAt = new Date().toISOString();
  if (!supabase) return { ok: true, deletedAt };
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id === payload.myUserId) {
      const { error } = await supabase
        .from('business_messages')
        .update({
          ciphertext: '',
          iv: '',
          deleted_for_everyone: true,
          deleted_at: deletedAt,
          deleted_by: payload.myUserId,
        })
        .eq('id', payload.messageId)
        .eq('sender_id', payload.myUserId);

      if (error) return { ok: false, deletedAt, error: error.message };

      if (sharedBusinessRealtimeChannel && sharedBusinessChannelReady) {
        await sharedBusinessRealtimeChannel.send({
          type: 'broadcast',
          event: 'business:message_update',
          payload: {
            messageRow: {
              id: payload.messageId,
              thread_id: payload.threadId,
              sender_id: payload.myUserId,
              recipient_id: payload.peerUserId,
              ciphertext: '',
              iv: '',
              deleted_for_everyone: true,
              deleted_at: deletedAt,
              deleted_by: payload.myUserId,
              status: 'read',
              created_at: deletedAt,
            } satisfies SupabaseBusinessMessageRow,
          },
        });
      }
    }
    return { ok: true, deletedAt };
  } catch (err) {
    return {
      ok: false,
      deletedAt,
      error: err instanceof Error ? err.message : 'Unable to delete message.',
    };
  }
}

export async function fetchBlockedUserIdsFromSupabase(myUserId: string): Promise<string[]> {
  if (!supabase || !myUserId) return [];
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id !== myUserId) return [];
    const { data } = await supabase
      .from('user_blocks')
      .select('blocked_id')
      .eq('blocker_id', myUserId);
    if (!Array.isArray(data)) return [];
    return data.map((row) => String((row as { blocked_id: string }).blocked_id)).filter(Boolean);
  } catch {
    return [];
  }
}

export async function blockUserInSupabase(payload: {
  blockerId: string;
  blockedId: string;
  reason?: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !payload.blockerId || !payload.blockedId) return { ok: true };
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id !== payload.blockerId) return { ok: true };
    const { error } = await supabase.from('user_blocks').upsert(
      {
        blocker_id: payload.blockerId,
        blocked_id: payload.blockedId,
        reason: payload.reason || 'Blocked from chat',
      },
      { onConflict: 'blocker_id,blocked_id' }
    );
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Block failed' };
  }
}

export async function unblockUserInSupabase(payload: {
  blockerId: string;
  blockedId: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !payload.blockerId || !payload.blockedId) return { ok: true };
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id !== payload.blockerId) return { ok: true };
    const { error } = await supabase
      .from('user_blocks')
      .delete()
      .eq('blocker_id', payload.blockerId)
      .eq('blocked_id', payload.blockedId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unblock failed' };
  }
}

export async function reportBusinessMessageInSupabase(payload: {
  messageId: string;
  threadId: string;
  reporterId: string;
  reportedUserId: string;
  reason: string;
  details?: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: true };
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id !== payload.reporterId) return { ok: true };
    const { error } = await supabase.from('message_reports').insert({
      id: `mrep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      message_id: payload.messageId,
      thread_id: payload.threadId,
      reporter_id: payload.reporterId,
      reported_user_id: payload.reportedUserId,
      reason: payload.reason,
      details: payload.details?.trim() || null,
      status: 'open',
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Report failed' };
  }
}

export function subscribeToThreadPresenceAndTyping(
  threadId: string,
  myUserId: string,
  handlers: {
    onOnlineUsersChange: (onlineUserIds: string[]) => void;
    onTypingChange: (isTyping: boolean, senderId: string) => void;
  }
): {
  sendTyping: (isTyping: boolean) => void;
  cleanup: () => void;
} {
  if (!supabase || !threadId || !myUserId) {
    return {
      sendTyping: () => {},
      cleanup: () => {},
    };
  }

  let channelReady = false;
  const channel = supabase.channel(`spark-thread-${threadId}`, {
    config: {
      presence: { key: myUserId },
      broadcast: { self: false },
    },
  });

  const emitPresence = () => {
    const state = channel.presenceState();
    const onlineIds = new Set<string>();
    for (const [key, presences] of Object.entries(state)) {
      if (key) onlineIds.add(key);
      if (Array.isArray(presences)) {
        for (const p of presences as Array<{ user_id?: string }>) {
          if (p?.user_id) onlineIds.add(String(p.user_id));
        }
      }
    }
    handlers.onOnlineUsersChange(Array.from(onlineIds));
  };

  channel
    .on('presence', { event: 'sync' }, emitPresence)
    .on('presence', { event: 'join' }, emitPresence)
    .on('presence', { event: 'leave' }, emitPresence)
    .on('broadcast', { event: 'typing' }, ({ payload }) => {
      const senderId = String(payload?.userId || '');
      if (senderId && senderId !== myUserId) {
        handlers.onTypingChange(Boolean(payload?.isTyping), senderId);
      }
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        channelReady = true;
        void channel.track({
          user_id: myUserId,
          online_at: new Date().toISOString(),
        });
      }
    });

  return {
    sendTyping: (isTyping: boolean) => {
      if (!channelReady) return;
      void channel.send({
        type: 'broadcast',
        event: 'typing',
        payload: { threadId, userId: myUserId, isTyping },
      });
    },
    cleanup: () => {
      channelReady = false;
      try {
        void channel.untrack();
      } catch {
        // Ignore untrack error during unmount
      }
      void supabase?.removeChannel(channel);
    },
  };
}

export async function fetchNotificationPreferencesFromSupabase(
  userId: string
): Promise<NotificationPreferences | null> {
  if (!supabase || !userId) return null;
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id !== userId) return null;
    const { data, error } = await supabase
      .from('notification_preferences')
      .select('likes, comments, followers, enquiries, messages, gifts, live, payments, milestones')
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !data) return null;
    const row = data as Partial<NotificationPreferences>;
    return {
      likes: row.likes !== false,
      comments: row.comments !== false,
      followers: row.followers !== false,
      enquiries: row.enquiries !== false,
      messages: row.messages !== false,
      gifts: row.gifts !== false,
      live: row.live !== false,
      payments: row.payments !== false,
      milestones: row.milestones !== false,
    };
  } catch {
    return null;
  }
}

export async function saveNotificationPreferencesToSupabase(
  userId: string,
  prefs: NotificationPreferences
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !userId) return { ok: true };
  try {
    const { data: sessData } = await supabase.auth.getSession();
    if (sessData.session?.user?.id !== userId) return { ok: true };
    const { error } = await supabase.from('notification_preferences').upsert(
      {
        user_id: userId,
        likes: prefs.likes !== false,
        comments: prefs.comments !== false,
        followers: prefs.followers !== false,
        enquiries: prefs.enquiries !== false,
        messages: prefs.messages !== false,
        gifts: prefs.gifts !== false,
        live: prefs.live !== false,
        payments: prefs.payments !== false,
        milestones: prefs.milestones !== false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save notification preferences.',
    };
  }
}

export interface SupabaseGiftRow {
  id: string;
  sender_id: string;
  receiver_id: string;
  live_id?: string | null;
  gift_name: string;
  coins: number;
  created_at: string;
}

export interface SupabaseWalletState {
  coins: number;
  totalCoinsGifted: number;
}

function formatSupabaseError(error: {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
}): string {
  return [
    error.code ? `[${error.code}]` : '',
    error.message || 'Supabase request failed.',
    error.details ? `(${error.details})` : '',
    error.hint ? `Hint: ${error.hint}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export async function fetchUserWalletFromSupabase(
  userId?: string
): Promise<{ wallet: SupabaseWalletState | null; error: string | null }> {
  if (!supabase) return { wallet: null, error: 'Supabase is not configured.' };
  try {
    const { data: authData } = await supabase.auth.getUser();
    const resolvedUserId = userId || authData?.user?.id || '';
    if (!resolvedUserId) return { wallet: null, error: null };

    const { data, error } = await supabase
      .from('user_wallets')
      .select('user_id, coins, total_coins_gifted')
      .eq('user_id', resolvedUserId)
      .maybeSingle();

    if (error) {
      return { wallet: null, error: formatSupabaseError(error) };
    }

    if (!data) {
      // Provision starter balance for this user if row does not exist yet
      const { data: inserted, error: insertErr } = await supabase
        .from('user_wallets')
        .upsert(
          {
            user_id: resolvedUserId,
            coins: 100,
            total_coins_gifted: 0,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id' }
        )
        .select('user_id, coins, total_coins_gifted')
        .single();
      if (insertErr) {
        return { wallet: null, error: formatSupabaseError(insertErr) };
      }
      return {
        wallet: {
          coins: Number(inserted?.coins ?? 100),
          totalCoinsGifted: Number(inserted?.total_coins_gifted ?? 0),
        },
        error: null,
      };
    }

    return {
      wallet: {
        coins: Number((data as { coins?: number }).coins ?? 0),
        totalCoinsGifted: Number((data as { total_coins_gifted?: number }).total_coins_gifted ?? 0),
      },
      error: null,
    };
  } catch (err) {
    return {
      wallet: null,
      error: err instanceof Error ? err.message : 'Unable to load coin balance from Supabase.',
    };
  }
}

export async function sendGiftInSupabase(params: {
  receiverId: string;
  liveId: string;
  giftName: string;
  coins: number;
}): Promise<{
  ok: boolean;
  newCoins?: number;
  totalCoinsGifted?: number;
  gift?: SupabaseGiftRow;
  error?: string;
}> {
  if (!supabase) {
    return { ok: false, error: 'Supabase is not configured. Gift was not sent.' };
  }
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    const senderId = authData?.user?.id || '';
    if (authError || !senderId) {
      return { ok: false, error: 'Please log in with Supabase before sending a gift.' };
    }

    const coinCost = Math.floor(params.coins);
    if (!Number.isFinite(coinCost) || coinCost <= 0) {
      return { ok: false, error: 'Invalid gift coin amount.' };
    }

    const { data, error } = await supabase.rpc('send_spark_gift', {
      p_receiver_id: params.receiverId,
      p_live_id: params.liveId,
      p_gift_name: params.giftName,
      p_coins: coinCost,
    });

    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }

    const row = Array.isArray(data) ? data[0] : data;
    const newCoins = Number((row as { new_coins?: number } | null)?.new_coins ?? 0);
    const totalCoinsGifted = Number(
      (row as { new_total_gifted?: number } | null)?.new_total_gifted ?? 0
    );
    const giftId = String(
      (row as { gift_id?: string } | null)?.gift_id ||
        `gift-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    );

    return {
      ok: true,
      newCoins,
      totalCoinsGifted,
      gift: {
        id: giftId,
        sender_id: senderId,
        receiver_id: params.receiverId,
        live_id: params.liveId,
        gift_name: params.giftName,
        coins: coinCost,
        created_at: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to send gift via Supabase.',
    };
  }
}

export async function fetchLiveGiftsFromSupabase(
  liveId: string,
  receiverId?: string
): Promise<{
  gifts: SupabaseGiftRow[];
  roseCount: number;
  totalCoins: number;
  error: string | null;
}> {
  if (!supabase) {
    return { gifts: [], roseCount: 0, totalCoins: 0, error: 'Supabase is not configured.' };
  }
  try {
    let query = supabase
      .from('gifts')
      .select('id, sender_id, receiver_id, live_id, gift_name, coins, created_at')
      .order('created_at', { ascending: false })
      .limit(250);

    if (liveId) {
      query = query.eq('live_id', liveId);
    } else if (receiverId) {
      query = query.eq('receiver_id', receiverId);
    }

    const { data, error } = await query;
    if (error) {
      return {
        gifts: [],
        roseCount: 0,
        totalCoins: 0,
        error: formatSupabaseError(error),
      };
    }

    const rows = (Array.isArray(data) ? data : []) as SupabaseGiftRow[];
    let roseCount = 0;
    let totalCoins = 0;
    for (const r of rows) {
      totalCoins += Number(r.coins || 0);
      if (String(r.gift_name || '').toLowerCase() === 'rose') {
        roseCount += 1;
      }
    }
    return { gifts: rows, roseCount, totalCoins, error: null };
  } catch (err) {
    return {
      gifts: [],
      roseCount: 0,
      totalCoins: 0,
      error: err instanceof Error ? err.message : 'Unable to load live gifts from Supabase.',
    };
  }
}

export function subscribeToLiveGiftsRealtime(
  liveId: string,
  onGift: (gift: SupabaseGiftRow) => void
): () => void {
  if (!supabase || !liveId) return () => {};
  const client = supabase;
  const channel = client
    .channel(`spark-live-gifts-${liveId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'gifts',
        filter: `live_id=eq.${liveId}`,
      },
      (payload) => {
        const row = payload.new as SupabaseGiftRow | null;
        if (row?.id) onGift(row);
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export interface LiveChatBroadcastPayload {
  id: string;
  userId?: string;
  userName: string;
  userAvatar?: string;
  role?: 'host' | 'guest' | 'viewer';
  text: string;
  isGift?: boolean;
  isSystem?: boolean;
}

export function subscribeToLiveRoomChat(
  liveId: string,
  onMessage: (msg: LiveChatBroadcastPayload) => void
): {
  send: (msg: LiveChatBroadcastPayload) => Promise<void>;
  unsubscribe: () => void;
} {
  if (!supabase || !liveId) {
    return {
      send: async () => {},
      unsubscribe: () => {},
    };
  }
  const client = supabase;
  const channel = client
    .channel(`spark-live-chat-${liveId}`, {
      config: { broadcast: { self: false } },
    })
    .on('broadcast', { event: 'live_chat_message' }, (payload) => {
      const msg = payload.payload as LiveChatBroadcastPayload | null;
      if (msg?.id && msg?.text) {
        onMessage(msg);
      }
    })
    .subscribe();

  return {
    send: async (msg: LiveChatBroadcastPayload) => {
      try {
        await channel.send({
          type: 'broadcast',
          event: 'live_chat_message',
          payload: msg,
        });
      } catch {
        // Best-effort broadcast
      }
    },
    unsubscribe: () => {
      void client.removeChannel(channel);
    },
  };
}

export interface LiveRoomBroadcastPayload {
  action: 'start' | 'update' | 'end';
  stream?: LiveStream;
  liveId?: string;
}

export async function broadcastLiveRoomEvent(
  event: LiveRoomBroadcastPayload
): Promise<void> {
  if (!supabase) return;
  try {
    const channel = supabase.channel('spark-live-rooms', {
      config: { broadcast: { self: false } },
    });
    await channel.send({
      type: 'broadcast',
      event: 'live_room_event',
      payload: event,
    });
    void supabase.removeChannel(channel);
  } catch {
    // Best-effort live room broadcast
  }
}

export function subscribeToLiveRoomsRealtime(
  onEvent: (event: LiveRoomBroadcastPayload) => void
): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel = client
    .channel('spark-live-rooms-sub', {
      config: { broadcast: { self: false } },
    })
    .on('broadcast', { event: 'live_room_event' }, (payload) => {
      const data = payload.payload as LiveRoomBroadcastPayload | null;
      if (data?.action) {
        onEvent(data);
      }
    })
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

