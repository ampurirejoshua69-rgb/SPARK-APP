import { VideoPost } from '../types';
import { getCloudinary480pFallbackUrl, isImageMediaUrl } from './cloudinary';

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
    // Fallback: <video preload="auto"> in HomeFeed still buffers directly
  } finally {
    window.clearTimeout(timeoutId);
    inFlightMediaUrls.delete(url);
  }
}

export function isSlowNetworkConnection(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  const conn = nav.connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  const eff = String(conn.effectiveType || '').toLowerCase();
  return eff === 'slow-2g' || eff === '2g' || eff === '3g';
}

/**
 * Batch-warms initial and upcoming videos in parallel like TikTok so swiping
 * between videos starts instantly without starving slow connections.
 */
export function warmFeedVideosBatch(
  videos: VideoPost[],
  startIndex = 0,
  count = 10,
  dataSaver = false
): void {
  if (typeof window === 'undefined' || videos.length === 0) return;

  const constrainNetwork = dataSaver || isSlowNetworkConnection();
  const effectiveCount = constrainNetwork ? Math.min(count, 3) : count;
  const endIndex = Math.min(videos.length, startIndex + effectiveCount);
  const slice = videos.slice(Math.max(0, startIndex), endIndex);

  // Immediately warm cover images across the spread
  slice.forEach((v) => warmCoverImage(v.coverUrl));

  // Prioritize the immediate next video first without starving current stream on slow connections
  const chunkBytes = constrainNetwork ? 131_071 : 655_359;
  const videoUrls = slice
    .filter((v) => v.isVideoFile && v.mediaUrl && !isImageMediaUrl(v.mediaUrl))
    .map((v) => {
      if (constrainNetwork) {
        return v.fallbackMediaUrl || getCloudinary480pFallbackUrl(v.mediaUrl) || v.mediaUrl;
      }
      return v.mediaUrl;
    })
    .filter(
      (url) =>
        !warmedMediaUrls.has(url) &&
        !inFlightMediaUrls.has(url) &&
        !brokenMediaUrls.has(url)
    );

  if (videoUrls.length === 0) return;

  const concurrency = constrainNetwork ? 1 : 3;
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
