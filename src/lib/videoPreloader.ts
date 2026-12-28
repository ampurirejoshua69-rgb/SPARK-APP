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
  count = 10,
  dataSaver = false
): void {
  if (typeof window === 'undefined' || videos.length === 0) return;

  const net = getNetworkConnectionInfo();
  if (!net.online) return;

  const constrainNetwork = dataSaver || net.isSlow;

  if (constrainNetwork) {
    const currentVideo = videos[Math.max(0, startIndex)];
    const nextVideo = videos[Math.max(0, startIndex + 1)];
    if (currentVideo?.coverUrl) {
      warmCoverImage(getLiteImageUrl(currentVideo.coverUrl, true));
    }
    if (nextVideo?.coverUrl) {
      warmCoverImage(getLiteImageUrl(nextVideo.coverUrl, true));
    } else if (nextVideo && !nextVideo.isVideoFile && nextVideo.mediaUrl) {
      warmCoverImage(getLiteImageUrl(nextVideo.mediaUrl, true));
    }
    return;
  }

  const endIndex = Math.min(videos.length, startIndex + count);
  const slice = videos.slice(Math.max(0, startIndex), endIndex);

  slice.forEach((v) => warmCoverImage(v.coverUrl));

  const preferredQuality = getPreferredVideoQuality(dataSaver, net);
  const chunkBytes = 655_359;
  const videoUrls = slice
    .filter((v) => v.isVideoFile && v.mediaUrl && !isImageMediaUrl(v.mediaUrl))
    .map((v) => getVideoSourceForQuality(v, preferredQuality) || v.mediaUrl || '')
    .filter(
      (url) =>
        Boolean(url) &&
        !warmedMediaUrls.has(url) &&
        !inFlightMediaUrls.has(url) &&
        !brokenMediaUrls.has(url)
    );

  if (videoUrls.length === 0) return;

  const concurrency = 3;
  let cursor = 0;

  const runNext = () => {
    if (cursor >= videoUrls.length) return;
    const url = videoUrls[cursor++];
    void warmVideoHeadChunk(url, chunkBytes).finally(runNext);
  };

  for (let i = 0; i < Math.min(concurrency, videoUrls.length); i++) {
    runNext();
  }
}
