import { VideoPost } from '../types';
import { isImageMediaUrl } from './cloudinary';
import {
  getLiteImageUrl,
  getNetworkConnectionInfo,
  getPreferredVideoQuality,
  getVideoSourceForQuality,
} from './liteMode';

export const OFFLINE_VIDEO_CACHE_NAME = 'spark-offline-videos-v1';
const MAX_OFFLINE_CACHED_VIDEOS = 16;
const MAX_OFFLINE_VIDEO_BYTES = 12 * 1024 * 1024; // 12 MB cap per cached clip

const warmedCoverUrls = new Set<string>();
const warmedMediaUrls = new Set<string>();
const inFlightMediaUrls = new Set<string>();
const brokenMediaUrls = new Set<string>();
const offlineCachingInFlight = new Set<string>();
const cachedBlobUrlMap = new Map<string, string>();

export function markMediaUrlBroken(url?: string): void {
  if (url) brokenMediaUrls.add(url);
}

export function isMediaUrlMarkedBroken(url?: string): boolean {
  return Boolean(url && brokenMediaUrls.has(url));
}

export function getCachedVideoBlobUrlSync(url?: string | null): string | null {
  if (!url) return null;
  return cachedBlobUrlMap.get(url) || null;
}

export async function lookupCachedVideoUrl(url?: string | null): Promise<string | null> {
  if (!url || typeof window === 'undefined' || !('caches' in window)) return null;
  const existing = cachedBlobUrlMap.get(url);
  if (existing) return existing;
  try {
    const cache = await caches.open(OFFLINE_VIDEO_CACHE_NAME);
    const match = await cache.match(url);
    if (!match) return null;
    const blob = await match.blob();
    if (!blob || blob.size === 0) return null;
    const blobUrl = URL.createObjectURL(blob);
    cachedBlobUrlMap.set(url, blobUrl);
    return blobUrl;
  } catch {
    return null;
  }
}

export async function cacheVideoForOfflinePlayback(url?: string | null): Promise<void> {
  if (
    !url ||
    typeof window === 'undefined' ||
    !('caches' in window) ||
    url.startsWith('blob:') ||
    url.startsWith('data:') ||
    isImageMediaUrl(url) ||
    offlineCachingInFlight.has(url) ||
    brokenMediaUrls.has(url)
  ) {
    return;
  }
  offlineCachingInFlight.add(url);
  try {
    const cache = await caches.open(OFFLINE_VIDEO_CACHE_NAME);
    const existing = await cache.match(url);
    if (existing) {
      if (!cachedBlobUrlMap.has(url)) {
        const existingBlob = await existing.blob();
        if (existingBlob && existingBlob.size > 0) {
          cachedBlobUrlMap.set(url, URL.createObjectURL(existingBlob));
        }
      }
      return;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 18_000);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timeoutId);
    }

    if (!res.ok || res.status !== 200) return;
    const lenHeader = res.headers.get('content-length');
    const contentLen = lenHeader ? Number(lenHeader) : 0;
    if (contentLen > MAX_OFFLINE_VIDEO_BYTES) return;

    const clone = res.clone();
    const blob = await res.blob();
    if (!blob || blob.size === 0 || blob.size > MAX_OFFLINE_VIDEO_BYTES) return;

    await cache.put(url, clone);
    if (!cachedBlobUrlMap.has(url)) {
      cachedBlobUrlMap.set(url, URL.createObjectURL(blob));
    }

    // Keep disk usage small by evicting oldest clips beyond MAX_OFFLINE_CACHED_VIDEOS
    const keys = await cache.keys();
    if (keys.length > MAX_OFFLINE_CACHED_VIDEOS) {
      const toRemove = keys.slice(0, keys.length - MAX_OFFLINE_CACHED_VIDEOS);
      for (const req of toRemove) {
        await cache.delete(req);
        const oldBlob = cachedBlobUrlMap.get(req.url);
        if (oldBlob) {
          URL.revokeObjectURL(oldBlob);
          cachedBlobUrlMap.delete(req.url);
        }
      }
    }
  } catch {
    // Ignore CORS / quota / offline errors cleanly
  } finally {
    offlineCachingInFlight.delete(url);
  }
}

export function isVideoCachedOrCaching(url?: string | null): boolean {
  if (!url) return false;
  return cachedBlobUrlMap.has(url) || offlineCachingInFlight.has(url);
}

function warmCoverImage(url?: string): void {
  if (!url || typeof window === 'undefined' || warmedCoverUrls.has(url)) return;
  warmedCoverUrls.add(url);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  } catch {
    // Ignore image prefetch errors
  }
}

async function warmVideoHeadChunk(url: string, byteLimit: number): Promise<void> {
  if (
    !url ||
    url.startsWith('blob:') ||
    url.startsWith('data:') ||
    isImageMediaUrl(url) ||
    warmedMediaUrls.has(url) ||
    inFlightMediaUrls.has(url) ||
    brokenMediaUrls.has(url)
  ) {
    return;
  }

  inFlightMediaUrls.add(url);
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Range: `bytes=0-${byteLimit}`,
      },
      cache: 'force-cache',
      signal: controller.signal,
    });
    if (res.status === 404 || res.status === 410) {
      brokenMediaUrls.add(url);
      return;
    }
    if (res.ok) {
      if (res.body) {
        const reader = res.body.getReader();
        let readBytes = 0;
        while (readBytes < byteLimit) {
          const { done, value } = await reader.read();
          if (done) break;
          readBytes += value ? value.byteLength : 0;
        }
        await reader.cancel().catch(() => {});
      }
      warmedMediaUrls.add(url);
    }
  } catch {
    // Fallback: <video> in HomeFeed buffers directly
  } finally {
    window.clearTimeout(timeoutId);
    inFlightMediaUrls.delete(url);
  }
}

export function isSlowNetworkConnection(): boolean {
  return getNetworkConnectionInfo().isSlow;
}

/**
 * TikTok-style preloading:
 * - Always warms upcoming covers.
 * - Matches exact playback quality tier so preloaded range requests are 100% cache hits.
 * - On good networks, warms the next 2–3 videos in parallel with fast-start head chunks (up to 650 KB)
 *   for instant swiping across both short and long videos.
 * - On slow/poor networks, warms a compact 360p clip head chunk for the immediate next video.
 */
export function warmFeedVideosBatch(
  videos: VideoPost[],
  startIndex = 0,
  count = 4,
  dataSaver = false
): void {
  if (typeof window === 'undefined' || videos.length === 0) return;

  const net = getNetworkConnectionInfo();
  if (!net.online) return;

  const constrainNetwork = Boolean(dataSaver || net.isSlow || net.saveData);

  const currentVideo = videos[Math.max(0, startIndex)];
  const nextVideo = videos[Math.max(0, startIndex + 1)];
  if (currentVideo?.coverUrl) {
    warmCoverImage(getLiteImageUrl(currentVideo.coverUrl, constrainNetwork));
  }
  if (nextVideo?.coverUrl) {
    warmCoverImage(getLiteImageUrl(nextVideo.coverUrl, constrainNetwork));
  } else if (nextVideo && !nextVideo.isVideoFile && nextVideo.mediaUrl) {
    warmCoverImage(getLiteImageUrl(nextVideo.mediaUrl, constrainNetwork));
  }

  const coverEnd = Math.min(videos.length, startIndex + Math.max(2, Math.min(4, count)));
  videos
    .slice(Math.max(0, startIndex), coverEnd)
    .forEach((v) => warmCoverImage(getLiteImageUrl(v.coverUrl, constrainNetwork)));

  const preferredQuality = getPreferredVideoQuality(Boolean(dataSaver), net);
  const prefetchVideosCount = constrainNetwork ? 1 : Math.min(3, Math.max(2, count - 1));

  for (let offset = 1; offset <= prefetchVideosCount; offset++) {
    const targetVideo = videos[startIndex + offset];
    if (
      !targetVideo ||
      !targetVideo.isVideoFile ||
      !targetVideo.mediaUrl ||
      isImageMediaUrl(targetVideo.mediaUrl)
    ) {
      continue;
    }

    const targetUrl = getVideoSourceForQuality(targetVideo, preferredQuality);
    if (
      !targetUrl ||
      warmedMediaUrls.has(targetUrl) ||
      inFlightMediaUrls.has(targetUrl) ||
      brokenMediaUrls.has(targetUrl)
    ) {
      continue;
    }

    if (offset === 1 && !constrainNetwork) {
      // Full Cache API -> blob URL gives 0ms instant swipe playback even when the server sends no-cache headers
      void cacheVideoForOfflinePlayback(targetUrl);
      continue;
    }

    const chunkBytes = constrainNetwork
      ? 163_839
      : offset === 1
      ? 655_359
      : 327_679;
    void warmVideoHeadChunk(targetUrl, chunkBytes);
  }
}
