import { User, VideoPost } from '../types';

export interface VideoShareData {
  title: string;
  url: string;
  text: string;
  nativeText: string;
}

export function getVideoShareUrl(videoId: string): string {
  const encoded = encodeURIComponent(videoId);
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/video/${encoded}`;
  }
  return `https://spark.app/video/${encoded}`;
}

export function buildVideoShareData(
  video: Pick<VideoPost, 'id' | 'title' | 'caption'>,
  creator?: Pick<User, 'name' | 'handle'> | null
): VideoShareData {
  const cleanTitle = (video.title || video.caption || 'Watch this video').trim();
  const url = getVideoShareUrl(video.id);
  const authorSuffix = creator?.name ? ` (${creator.name})` : '';
  const text = `${cleanTitle}${authorSuffix}\n${url}\nWatch on SPARK`;
  const nativeText = `${cleanTitle}${authorSuffix} — Watch on SPARK`;
  return {
    title: cleanTitle,
    url,
    text,
    nativeText,
  };
}

export function extractDeepLinkedVideoId(rawUrl?: string): string | null {
  if (typeof window === 'undefined' && !rawUrl) return null;
  try {
    const parsed = rawUrl
      ? new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'https://spark.app')
      : new URL(window.location.href);

    const pathMatch = parsed.pathname.match(/^\/(?:video|v)\/([^/?#]+)/i);
    if (pathMatch && pathMatch[1]) {
      return decodeURIComponent(pathMatch[1]);
    }
    if (
      (parsed.hostname === 'video' || parsed.hostname === 'v') &&
      parsed.pathname &&
      parsed.pathname !== '/'
    ) {
      const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      if (seg) return decodeURIComponent(seg);
    }
    const qVideo = parsed.searchParams.get('video');
    if (qVideo && qVideo.trim()) {
      return qVideo.trim();
    }
  } catch {
    // ignore malformed URL
  }
  return null;
}

export async function copyTextToClipboard(value: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // fall through to execCommand fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export async function triggerNativeShare(
  video: Pick<VideoPost, 'id' | 'title' | 'caption'>,
  creator?: Pick<User, 'name' | 'handle'> | null
): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  const share = buildVideoShareData(video, creator);
  try {
    await navigator.share({
      title: `${share.title} — Watch on SPARK`,
      text: share.nativeText,
      url: share.url,
    });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}
