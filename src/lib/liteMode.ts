import { VideoPost } from '../types';
import {
  ensureHttpsMediaUrl,
  getCloudinary480pFallbackUrl,
  isCloudinaryUrl,
  isImageMediaUrl,
} from './cloudinary';
import { isNativeCapacitor } from './nativePlatform';

export const RETRY_BACKOFF_SCHEDULE_MS = [2000, 5000, 10000, 20000] as const;

export function isLikelyOffline(): boolean {
  if (typeof navigator === 'undefined') return false;
  // Android WebView can falsely report navigator.onLine === false even when network is active
  if (isNativeCapacitor()) return false;
  return navigator.onLine === false;
}

export type NetworkEffectiveType = 'slow-2g' | '2g' | '3g' | '4g' | 'unknown';
export type VideoQualityTier = '240p' | '360p' | '480p' | 'original';

export interface NetworkConnectionInfo {
  online: boolean;
  effectiveType: NetworkEffectiveType;
  saveData: boolean;
  isSlow: boolean;
  downlinkMbps?: number;
  badgeLabel: '';
}

interface NavigatorConnectionLike {
  effectiveType?: string;
  saveData?: boolean;
  downlink?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

const DATA_SAVER_CHOICE_KEY = 'spark_data_saver_choice_v1';
const FEED_SNAPSHOT_KEY = 'spark_cached_feed_v1';
const videoSizeBytesCache = new Map<string, number>();
const videoSizePendingMap = new Map<string, Promise<number | null>>();

function getConnectionObject(): NavigatorConnectionLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & {
    connection?: NavigatorConnectionLike;
    mozConnection?: NavigatorConnectionLike;
    webkitConnection?: NavigatorConnectionLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection;
}

export function getNetworkConnectionInfo(): NetworkConnectionInfo {
  const online = !isLikelyOffline();
  const conn = getConnectionObject();
  const rawEff = String(conn?.effectiveType || '').toLowerCase();
  const effectiveType: NetworkEffectiveType =
    rawEff === 'slow-2g' || rawEff === '2g' || rawEff === '3g' || rawEff === '4g'
      ? rawEff
      : 'unknown';
  const saveData = Boolean(conn?.saveData);
  const downlinkMbps = typeof conn?.downlink === 'number' ? conn.downlink : undefined;
  const isSlow =
    saveData ||
    effectiveType === 'slow-2g' ||
    effectiveType === '2g' ||
    effectiveType === '3g' ||
    (downlinkMbps !== undefined && downlinkMbps > 0 && downlinkMbps < 1.1) ||
    !online;

  return {
    online,
    effectiveType,
    saveData,
    isSlow,
    downlinkMbps,
    badgeLabel: '',
  };
}

export function subscribeNetworkChange(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const conn = getConnectionObject();
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  conn?.addEventListener?.('change', listener);

  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
    conn?.removeEventListener?.('change', listener);
  };
}

export function getSavedDataSaverChoice(): boolean | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DATA_SAVER_CHOICE_KEY);
    if (raw === 'on') return true;
    if (raw === 'off') return false;
    return null;
  } catch {
    return null;
  }
}

export function saveDataSaverChoice(choice: boolean | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (choice === null) {
      window.localStorage.removeItem(DATA_SAVER_CHOICE_KEY);
    } else {
      window.localStorage.setItem(DATA_SAVER_CHOICE_KEY, choice ? 'on' : 'off');
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function resolveEffectiveLiteMode(
  manualChoice: boolean | null,
  netInfo: NetworkConnectionInfo = getNetworkConnectionInfo()
): boolean {
  if (manualChoice !== null) return manualChoice;
  return netInfo.isSlow;
}

export function getPreferredVideoQuality(
  liteMode: boolean,
  netInfo: NetworkConnectionInfo = getNetworkConnectionInfo()
): VideoQualityTier {
  if (
    !netInfo.online ||
    netInfo.effectiveType === 'slow-2g' ||
    netInfo.effectiveType === '2g' ||
    netInfo.isSlow ||
    liteMode
  ) {
    return '360p';
  }
  // Good network (4G/Wi-Fi/unknown): deliver crisp fast-start w_480 stream
  return '480p';
}

export function getCloudinaryQualityVideoUrl(
  url: string | undefined | null,
  quality: VideoQualityTier
): string | null {
  if (!url) return null;
  if (!isCloudinaryUrl(url) || !/\/video\/upload\//i.test(url)) return null;

  const safeUrl = ensureHttpsMediaUrl(url);

  // Avoid double-inserting transforms if already transformed
  if (/\/video\/upload\/[^/]*f_auto,q_auto:eco,w_(360|480),c_limit/i.test(safeUrl)) {
    if (quality === '360p' || quality === '240p') {
      return safeUrl.replace(
        /\/video\/upload\/[^/]*f_auto,q_auto:eco,w_480,c_limit/i,
        '/video/upload/f_auto,q_auto:eco,w_360,c_limit'
      );
    }
    return safeUrl.replace(
      /\/video\/upload\/[^/]*f_auto,q_auto:eco,w_360,c_limit/i,
      '/video/upload/f_auto,q_auto:eco,w_480,c_limit'
    );
  }

  if (quality === '360p' || quality === '240p') {
    const replaced = safeUrl.replace(
      /\/video\/upload\//i,
      '/video/upload/f_auto,q_auto:eco,w_360,c_limit/'
    );
    const [base, query] = replaced.split('?');
    const mp4Base = base.replace(/\.(webm|mov|mkv|avi|3gp|m4v)$/i, '.mp4');
    return query ? `${mp4Base}?${query}` : mp4Base;
  }

  // Default optimized delivery (including if 'original' is passed) -> never load 1080p in feed.
  return getCloudinary480pFallbackUrl(safeUrl);
}

/**
 * Forces universal H.264/AAC MP4 delivery from Cloudinary in case `f_auto` serves
 * WebM/AV1/HEVC that an Android WebView or mobile browser fails to decode mid-stream.
 */
export function getCloudinaryH264FallbackUrl(url?: string | null): string | null {
  if (!url || !isCloudinaryUrl(url) || !/\/video\/upload\//i.test(url)) return null;
  const safeUrl = ensureHttpsMediaUrl(url);
  if (/\/video\/upload\/[^/]*vc_h264/i.test(safeUrl)) return safeUrl;
  let replaced: string;
  if (/\/video\/upload\/[^/]*f_auto,q_auto:eco,w_(360|480),c_limit/i.test(safeUrl)) {
    replaced = safeUrl.replace(
      /\/video\/upload\/[^/]*f_auto,q_auto:eco,w_(360|480),c_limit/i,
      '/video/upload/f_mp4,vc_h264,q_auto:eco,w_360,c_limit'
    );
  } else {
    replaced = safeUrl.replace(
      /\/video\/upload\//i,
      '/video/upload/f_mp4,vc_h264,q_auto:eco,w_360,c_limit/'
    );
  }
  const [base, query] = replaced.split('?');
  const mp4Base = base.replace(/\.(webm|mov|mkv|avi|3gp|m4v|mp4)$/i, '.mp4');
  return query ? `${mp4Base}?${query}` : mp4Base;
}

export function getCloudinaryAudioOnlyUrl(url?: string | null): string | null {
  if (!url || !isCloudinaryUrl(url) || !/\/video\/upload\//i.test(url)) return null;
  const replaced = ensureHttpsMediaUrl(url).replace(/\/video\/upload\//i, '/video/upload/f_mp3,q_auto:low/');
  const [base, query] = replaced.split('?');
  const mp3Base = base.replace(/\.(mp4|webm|mov|mkv|avi|3gp|m4v)$/i, '.mp3');
  return query ? `${mp3Base}?${query}` : mp3Base;
}

export function getVideoSourceForQuality(
  video: Pick<VideoPost, 'mediaUrl' | 'fallbackMediaUrl'>,
  quality: VideoQualityTier
): string {
  if (!video.mediaUrl) return video.fallbackMediaUrl ? ensureHttpsMediaUrl(video.fallbackMediaUrl) : '';
  const transformed = getCloudinaryQualityVideoUrl(video.mediaUrl, quality);
  if (transformed) return transformed;
  // Legacy non-Cloudinary videos (e.g., Supabase Storage) keep playing with fallback support
  if (video.fallbackMediaUrl) return ensureHttpsMediaUrl(video.fallbackMediaUrl);
  return ensureHttpsMediaUrl(video.mediaUrl);
}

export function getLiteImageUrl(url: string | undefined | null, liteMode: boolean): string {
  if (!url) return '';
  if (!liteMode) return url;
  if (isCloudinaryUrl(url)) {
    if (/\/image\/upload\//i.test(url) && !/\/image\/upload\/[^/]*q_auto:low/i.test(url)) {
      return url.replace(/\/image\/upload\//i, '/image/upload/w_420,c_limit,q_auto:low,f_auto/');
    }
    if (/\/video\/upload\//i.test(url) && !/q_auto:low/i.test(url)) {
      const transformed = url.replace(
        /\/video\/upload\//i,
        '/video/upload/w_360,c_limit,q_auto:low,f_jpg/'
      );
      const [base, query] = transformed.split('?');
      const jpgBase = base.replace(/\.(mp4|webm|mov|mkv|avi|3gp|m4v)$/i, '.jpg');
      return query ? `${jpgBase}?${query}` : jpgBase;
    }
  }
  return url;
}

export function formatBytesCompact(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '2.4 MB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb >= 10 ? mb.toFixed(0) : mb.toFixed(1)} MB`;
}

export function getEstimatedVideoSizeLabel(
  video: Pick<VideoPost, 'id' | 'mediaUrl' | 'fileSizeBytes' | 'trimStartSec' | 'trimEndSec'>,
  liteMode = false
): string {
  if (typeof video.fileSizeBytes === 'number' && video.fileSizeBytes > 0) {
    const adjusted = liteMode ? Math.round(video.fileSizeBytes * 0.45) : video.fileSizeBytes;
    return formatBytesCompact(Math.max(180 * 1024, adjusted));
  }
  const cached = video.mediaUrl ? videoSizeBytesCache.get(video.mediaUrl) : undefined;
  if (cached && cached > 0) {
    return formatBytesCompact(cached);
  }
  const clipSec =
    typeof video.trimEndSec === 'number' && video.trimEndSec > (video.trimStartSec || 0)
      ? video.trimEndSec - (video.trimStartSec || 0)
      : 22;
  const approxBps = liteMode ? 480_000 : 1_400_000;
  const approxBytes = Math.max(450 * 1024, Math.round((clipSec * approxBps) / 8));
  return `~${formatBytesCompact(approxBytes)}`;
}

export async function probeVideoSizeBytes(url?: string | null): Promise<number | null> {
  if (!url || typeof fetch !== 'function' || url.startsWith('blob:') || url.startsWith('data:') || isImageMediaUrl(url)) {
    return null;
  }
  const cached = videoSizeBytesCache.get(url);
  if (cached !== undefined) return cached;
  const existing = videoSizePendingMap.get(url);
  if (existing) return existing;

  const task = (async () => {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 3500);
    try {
      const res = await fetch(url, { method: 'HEAD', signal: ctrl.signal });
      const lenStr = res.headers.get('content-length');
      const len = lenStr ? Number(lenStr) : 0;
      if (Number.isFinite(len) && len > 0) {
        videoSizeBytesCache.set(url, len);
        return len;
      }
      return null;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
      videoSizePendingMap.delete(url);
    }
  })();

  videoSizePendingMap.set(url, task);
  return task;
}

export function saveCachedFeedSnapshot(videos: VideoPost[]): void {
  if (typeof window === 'undefined' || !Array.isArray(videos) || videos.length === 0) return;
  try {
    const compact = videos
      .filter((v) => v?.id && v.mediaUrl && !v.mediaUrl.startsWith('blob:'))
      .slice(0, 40)
      .map((v) => ({
        ...v,
        comments: Array.isArray(v.comments) ? v.comments.slice(0, 12) : [],
      }));
    if (compact.length > 0) {
      window.localStorage.setItem(FEED_SNAPSHOT_KEY, JSON.stringify(compact));
    }
  } catch {
    // Ignore storage quota issues cleanly
  }
}

export function loadCachedFeedSnapshot(): VideoPost[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FEED_SNAPSHOT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<VideoPost>[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is Partial<VideoPost> & { id: string; mediaUrl: string } =>
        Boolean(v && typeof v.id === 'string' && v.id && typeof v.mediaUrl === 'string' && v.mediaUrl)
      )
      .map((v) => ({
        ...(v as VideoPost),
        title: typeof v.title === 'string' ? v.title : '',
        caption: typeof v.caption === 'string' ? v.caption : '',
        category: (typeof v.category === 'string' && v.category ? v.category : 'Entertainment') as VideoPost['category'],
        soundName: typeof v.soundName === 'string' ? v.soundName : 'Original sound',
        hashtags: Array.isArray(v.hashtags)
          ? v.hashtags.filter((h): h is string => typeof h === 'string')
          : [],
        comments: Array.isArray(v.comments) ? v.comments : [],
        likesCount:
          typeof v.likesCount === 'number' && Number.isFinite(v.likesCount) ? v.likesCount : 0,
        viewsCount:
          typeof v.viewsCount === 'number' && Number.isFinite(v.viewsCount) ? v.viewsCount : 0,
        sharesCount:
          typeof v.sharesCount === 'number' && Number.isFinite(v.sharesCount) ? v.sharesCount : 0,
        repostedByIds: Array.isArray(v.repostedByIds)
          ? v.repostedByIds.filter((id): id is string => typeof id === 'string')
          : [],
        isHidden: Boolean(v.isHidden),
      }));
  } catch {
    return [];
  }
}

export async function runWithExponentialBackoff<T>(
  fn: () => Promise<T>,
  opts?: {
    maxRetries?: number;
    baseDelayMs?: number;
    delaysMs?: readonly number[];
    onRetry?: (attempt: number, delayMs: number, error: unknown) => void;
  }
): Promise<T> {
  const maxRetries = opts?.maxRetries ?? 3;
  const baseDelayMs = opts?.baseDelayMs ?? 1200;
  const schedule = opts?.delaysMs;
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        const delayMs =
          schedule && schedule.length > 0
            ? schedule[Math.min(attempt, schedule.length - 1)]
            : Math.min(20_000, baseDelayMs * Math.pow(2, attempt));
        opts?.onRetry?.(attempt + 1, delayMs, err);
        await new Promise<void>((resolve) => window.setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
}
