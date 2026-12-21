import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppState, CountryCode, User, UserRole, VideoCategory, VideoPost } from '../types';
import { DEMO_STARTER_VIDEO, INITIAL_APP_STATE } from '../data/seedData';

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

const isSupabaseConfigured =
  Boolean(supabaseUrl && supabaseAnonKey) &&
  !supabaseUrl.includes('YOUR_PROJECT_ID') &&
  !supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY') &&
  !supabaseAnonKey.includes('YOUR_SUPABASE_PUBLISHABLE_KEY');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export interface SupabaseVideoRow {
  id: string;
  user_id: string;
  video_url: string;
  caption: string;
  hashtags: string[] | string | null;
  music: string | null;
  cover_url: string | null;
  likes: number | null;
  views: number | null;
  created_at: string;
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
): Promise<{ savedRemote: boolean; videoUrl: string; coverUrl?: string; error?: string }> {
  let finalVideoUrl = video.mediaUrl;
  let finalCoverUrl = video.coverUrl;

  if (!supabase) {
    return {
      savedRemote: false,
      videoUrl: finalVideoUrl,
      coverUrl: finalCoverUrl,
    };
  }

  try {
    // Only fall back to Supabase Storage if we do NOT already have a permanent Cloudinary / server URL
    // Server-local /uploads paths are not durable on serverless deployments.
    // Prefer a permanent Supabase Storage URL for those files.
    const hasPermanentUrl =
      isCloudinaryUrl(finalVideoUrl) ||
      (finalVideoUrl.startsWith('https://') && !finalVideoUrl.startsWith('blob:'));

    if (!hasPermanentUrl) {
      if (sourceFile) {
        const uploadedUrl = await uploadMediaToSupabaseStorage(sourceFile, video.creatorId, 'videos');
        if (uploadedUrl) finalVideoUrl = uploadedUrl;
      } else if (
        finalVideoUrl.startsWith('blob:') ||
        finalVideoUrl.startsWith('data:') ||
        finalVideoUrl.startsWith('/uploads/')
      ) {
        const uploadedUrl = await uploadMediaToSupabaseStorage(finalVideoUrl, video.creatorId, 'videos');
        if (uploadedUrl) finalVideoUrl = uploadedUrl;
      }
    }

    // Upload chosen cover thumbnail to Supabase only if still local blob/data
    if (finalCoverUrl && (finalCoverUrl.startsWith('blob:') || finalCoverUrl.startsWith('data:'))) {
      const uploadedCover = await uploadMediaToSupabaseStorage(finalCoverUrl, video.creatorId, 'covers');
      if (uploadedCover) finalCoverUrl = uploadedCover;
    }

    // Never persist ephemeral blob: URLs into Supabase table
    const persistableUrl =
      finalVideoUrl.startsWith('blob:') || finalVideoUrl.startsWith('/uploads/')
        ? ''
        : finalVideoUrl.startsWith('/') && typeof window !== 'undefined'
        ? `${window.location.origin}${finalVideoUrl}`
        : finalVideoUrl;

    if (!persistableUrl) {
      return {
        savedRemote: false,
        videoUrl: finalVideoUrl,
        coverUrl: finalCoverUrl,
        error: 'No permanent video URL available yet.',
      };
    }

    const persistableCover =
      finalCoverUrl && finalCoverUrl.startsWith('/') && typeof window !== 'undefined'
        ? `${window.location.origin}${finalCoverUrl}`
        : finalCoverUrl && !finalCoverUrl.startsWith('blob:')
        ? finalCoverUrl
        : null;

    const rowPayload = {
      id: video.id,
      user_id: video.creatorId,
      video_url: persistableUrl,
      caption: video.caption,
      hashtags: video.hashtags,
      music: video.soundName || 'No music',
      cover_url: persistableCover,
      likes: 0,
      views: 0,
      created_at: new Date().toISOString(),
    };

    let { error } = await supabase.from('videos').upsert(rowPayload);
    if (error && /not found|schema cache|does not exist/i.test(error.message)) {
      const fallbackRes = await supabase.from('posts').upsert(rowPayload);
      error = fallbackRes.error;
    }

    if (error) {
      return {
        savedRemote: false,
        videoUrl: finalVideoUrl,
        coverUrl: finalCoverUrl,
        error: error.message,
      };
    }

    return {
      savedRemote: true,
      videoUrl: finalVideoUrl,
      coverUrl: finalCoverUrl,
    };
  } catch (err) {
    return {
      savedRemote: false,
      videoUrl: finalVideoUrl,
      coverUrl: finalCoverUrl,
      error: err instanceof Error ? err.message : 'Supabase upload failed',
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
      user_id: sound.userId || 'user-demo',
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

export async function fetchVideosFromSupabase(limitCount = 20): Promise<VideoPost[]> {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from('videos')
      .select('id, user_id, video_url, caption, hashtags, music, cover_url, likes, views, created_at')
      .order('created_at', { ascending: false })
      .limit(limitCount);

    if (error || !Array.isArray(data)) return [];

    const seenIds = new Set<string>();
    return (data as SupabaseVideoRow[])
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

        return {
          id: row.id,
          creatorId: row.user_id,
          title: (row.caption || 'SPARK Video').slice(0, 40),
          caption: row.caption || '',
          hashtags: tags,
          category: 'Dance' as VideoCategory,
          mediaUrl: row.video_url,
          fallbackMediaUrl: getCloudinary480pFallbackUrl(row.video_url) || undefined,
          coverUrl: row.cover_url || undefined,
          isVideoFile: !isImg,
          likesCount: row.likes ?? 0,
          viewsCount: row.views ?? 0,
          likedByMe: false,
          sharesCount: 0,
          comments: [],
          createdAt: 'Recently',
          soundName: row.music || 'No music',
        };
      });
  } catch {
    return [];
  }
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
        if (!u?.id || seenUserIds.has(u.id)) return false;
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
    const hasDemoVideo = parsed.videos.some((v) => v.creatorId === 'user-demo');
    const seenVideoIds = new Set<string>();
    const normalizedVideos = (
      hasDemoVideo ? parsed.videos : [...parsed.videos, DEMO_STARTER_VIDEO]
    )
      .filter((v) => {
        if (!v?.id || seenVideoIds.has(v.id)) return false;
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
      .slice(0, 14) || 'sparkuser';

  const newUser: User = {
    id: `user-${Date.now()}`,
    name: payload.name.trim(),
    handle: `@${slug}`,
    phone: normalizedPhone,
    password: payload.password,
    role: payload.role,
    country: payload.country,
    avatar:
      payload.role === 'creator'
        ? '/src/assets/images/creator_dance_stage_1796742345627.jpg'
        : '/src/assets/images/creator_fashion_kampala_1796742346048.jpg',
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
    return { nextState: state, error: 'Account not found for that phone number. Try Demo Login or Sign Up.' };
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
