import { VideoPost } from '../types';
import { isImageMediaUrl } from './cloudinary';
import {
  getLiteImageUrl,
  getNetworkConnectionInfo,
  getPreferredVideoQuality,
  getVideoSourceForQuality,
} from './liteMode';

const warmedCoverUrls = new Set<string>();
const warmedMediaUrls = new Set<string>();
const inFlightMediaUrls = new Set<string>();
const brokenMediaUrls = new Set<string>();

export function markMediaUrlBroken(url?: string): void {
  if (url) brokenMediaUrls.add(url);
}

export function isMediaUrlMarkedBroken(url?: string): boolean {
  return Boolean(url && brokenMediaUrls.has(url));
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
 * In Lite Mode / slow network: ONLY preloads the immediate next video's thumbnail
 * and skips full/chunk video preloading.
 * On fast networks: warms upcoming cover images and video head chunks.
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

  const constrainNetwork = dataSaver || net.isSlow || net.effectiveType !== '4g';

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

  if (constrainNetwork) {
    return;
  }

  // Even on fast 4G, only warm covers for at most `count` cards (capped at 3)
  // and warm at most 1 small head chunk for the single next video so we never
  // waste user mobile data or starve the active video.
  const coverEnd = Math.min(videos.length, startIndex + Math.min(3, count));
  videos.slice(Math.max(0, startIndex), coverEnd).forEach((v) => warmCoverImage(v.coverUrl));

  if (
    !nextVideo ||
    !nextVideo.isVideoFile ||
    !nextVideo.mediaUrl ||
    isImageMediaUrl(nextVideo.mediaUrl)
  ) {
    return;
  }

  const preferredQuality = getPreferredVideoQuality(dataSaver, net);
  const nextUrl = getVideoSourceForQuality(nextVideo, preferredQuality);
  if (
    !nextUrl ||
    warmedMediaUrls.has(nextUrl) ||
    inFlightMediaUrls.has(nextUrl) ||
    brokenMediaUrls.has(nextUrl)
  ) {
    return;
  }

  // Small 256 KB head chunk to start the next swipe smoothly without burning data
  const chunkBytes = 262_143;
  void warmVideoHeadChunk(nextUrl, chunkBytes);
}
