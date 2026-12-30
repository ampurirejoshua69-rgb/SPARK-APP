import { Capacitor, registerPlugin } from '@capacitor/core';
import type { CapturedMediaPayload } from '../components/CameraRecordScreen';
import { MAX_FEED_VIDEO_DURATION_SEC } from './mediaCompression';

export type MediaFilterType = 'all' | 'videos' | 'photos';

export interface DeviceMediaItem {
  id: string;
  mediaType: 'video' | 'photo';
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec?: number;
  width?: number;
  height?: number;
  dateModified: number;
  thumbnailUrl: string;
  previewUrl: string;
  contentUri?: string;
  sourceFile?: File;
  source: 'native' | 'web';
}

interface NativeMediaEntry {
  id: string;
  mediaType: 'video' | 'photo';
  contentUri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  width?: number;
  height?: number;
  dateModified: number;
  thumbPath?: string;
}

interface DeviceMediaPluginInterface {
  checkMediaPermission(): Promise<{ granted: boolean; state: string }>;
  requestMediaPermission(): Promise<{
    granted: boolean;
    canAskAgain?: boolean;
    state: string;
  }>;
  openAppSettings(): Promise<void>;
  listMedia(options: {
    filter: MediaFilterType;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<{
    granted: boolean;
    total?: number;
    hasMore?: boolean;
    items: NativeMediaEntry[];
  }>;
  resolveMediaFile(options: {
    contentUri: string;
    fileName: string;
    mimeType: string;
  }): Promise<{
    filePath: string;
    sizeBytes: number;
    fileName: string;
    mimeType: string;
  }>;
}

const DeviceMedia = registerPlugin<DeviceMediaPluginInterface>('DeviceMedia');

export function isNativeAndroidGalleryAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function formatMediaDuration(seconds?: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  const rounded = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatMediaSizeMb(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return '';
  }
  const mb = Math.max(0.1, bytes / (1024 * 1024));
  return `${mb.toFixed(1)} MB`;
}

// Session store for Web-picked files so reopening the + picker keeps device items newest-first
const webSessionMediaMap = new Map<string, DeviceMediaItem>();

function detectIsVideoFile(file: File): boolean {
  return (
    file.type.startsWith('video/') ||
    /\.(mp4|mov|webm|m4v|3gp|mkv|avi|ogg)$/i.test(file.name)
  );
}

function probeWebVideoItem(
  file: File,
  objectUrl: string
): Promise<{ durationSec?: number; thumbnailUrl?: string; width?: number; height?: number }> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({});
      return;
    }
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const finish = (res: {
      durationSec?: number;
      thumbnailUrl?: string;
      width?: number;
      height?: number;
    }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
      resolve(res);
    };

    const timeoutId = window.setTimeout(() => {
      finish({
        durationSec:
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.round(video.duration)
            : undefined,
        width: video.videoWidth || undefined,
        height: video.videoHeight || undefined,
      });
    }, 3500);

    const captureFrame = () => {
      let thumb: string | undefined;
      try {
        if (video.videoWidth > 0 && video.videoHeight > 0) {
          const maxDim = 360;
          const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
          const w = Math.max(120, Math.round(video.videoWidth * scale));
          const h = Math.max(120, Math.round(video.videoHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            thumb = canvas.toDataURL('image/jpeg', 0.72);
          }
        }
      } catch {
        thumb = undefined;
      }
      finish({
        durationSec:
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.round(video.duration)
            : undefined,
        thumbnailUrl: thumb,
        width: video.videoWidth || undefined,
        height: video.videoHeight || undefined,
      });
    };

    video.onloadedmetadata = () => {
      const targetSeek =
        Number.isFinite(video.duration) && video.duration > 0.4
          ? Math.min(0.3, video.duration * 0.15)
          : 0;
      if (targetSeek > 0.05) {
        video.onseeked = captureFrame;
        try {
          video.currentTime = targetSeek;
        } catch {
          captureFrame();
        }
      } else {
        captureFrame();
      }
    };

    video.onerror = () => finish({});
    video.src = objectUrl;
  });
}

export async function addWebMediaFiles(
  fileList: FileList | File[],
  onItemEnhanced?: (updated: DeviceMediaItem) => void
): Promise<DeviceMediaItem[]> {
  const files = Array.from(fileList);
  const added: DeviceMediaItem[] = [];

  for (const file of files) {
    const isVideo = detectIsVideoFile(file);
    const isImage =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|gif|heic|heif|bmp|avif)$/i.test(file.name);
    if (!isVideo && !isImage) continue;

    const stableKey = `${file.name}__${file.size}__${file.lastModified}`;
    const existing = webSessionMediaMap.get(stableKey);
    if (existing) {
      added.push(existing);
      continue;
    }

    const objectUrl = URL.createObjectURL(file);
    const item: DeviceMediaItem = {
      id: stableKey,
      mediaType: isVideo ? 'video' : 'photo',
      title: file.name,
      fileName: file.name,
      mimeType: file.type || (isVideo ? 'video/mp4' : 'image/jpeg'),
      sizeBytes: file.size || 0,
      dateModified: file.lastModified ? Math.floor(file.lastModified / 1000) : Math.floor(Date.now() / 1000),
      thumbnailUrl: isVideo ? '' : objectUrl,
      previewUrl: objectUrl,
      sourceFile: file,
      source: 'web',
    };

    webSessionMediaMap.set(stableKey, item);
    added.push(item);

    if (isVideo) {
      void probeWebVideoItem(file, objectUrl).then((meta) => {
        const updated: DeviceMediaItem = {
          ...item,
          durationSec: meta.durationSec ?? item.durationSec,
          thumbnailUrl: meta.thumbnailUrl || item.thumbnailUrl,
          width: meta.width ?? item.width,
          height: meta.height ?? item.height,
        };
        webSessionMediaMap.set(stableKey, updated);
        onItemEnhanced?.(updated);
      });
    }
  }

  return getWebSessionMedia('all', '');
}

export function getWebSessionMedia(
  filter: MediaFilterType,
  search = ''
): DeviceMediaItem[] {
  const q = search.trim().toLowerCase();
  return Array.from(webSessionMediaMap.values())
    .filter((item) => {
      if (filter === 'videos' && item.mediaType !== 'video') return false;
      if (filter === 'photos' && item.mediaType !== 'photo') return false;
      if (q && !item.fileName.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => b.dateModified - a.dateModified);
}

export async function checkNativeMediaPermission(): Promise<boolean> {
  if (!isNativeAndroidGalleryAvailable()) {
    return webSessionMediaMap.size > 0;
  }
  try {
    const res = await DeviceMedia.checkMediaPermission();
    return Boolean(res?.granted);
  } catch {
    return false;
  }
}

export async function requestNativeMediaPermission(): Promise<{
  granted: boolean;
  canAskAgain: boolean;
}> {
  if (!isNativeAndroidGalleryAvailable()) {
    return { granted: webSessionMediaMap.size > 0, canAskAgain: true };
  }
  try {
    const res = await DeviceMedia.requestMediaPermission();
    return {
      granted: Boolean(res?.granted),
      canAskAgain: res?.canAskAgain !== false,
    };
  } catch {
    return { granted: false, canAskAgain: true };
  }
}

export async function openNativeMediaSettings(): Promise<void> {
  if (!isNativeAndroidGalleryAvailable()) return;
  try {
    await DeviceMedia.openAppSettings();
  } catch {
    // Ignore
  }
}

export async function fetchNativeDeviceMedia(params: {
  filter: MediaFilterType;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ granted: boolean; items: DeviceMediaItem[]; hasMore: boolean }> {
  if (!isNativeAndroidGalleryAvailable()) {
    const items = getWebSessionMedia(params.filter, params.search || '');
    return {
      granted: webSessionMediaMap.size > 0,
      items,
      hasMore: false,
    };
  }

  try {
    const res = await DeviceMedia.listMedia({
      filter: params.filter,
      search: params.search || '',
      limit: params.limit ?? 90,
      offset: params.offset ?? 0,
    });
    if (!res?.granted) {
      return { granted: false, items: [], hasMore: false };
    }
    const items: DeviceMediaItem[] = (res.items || []).map((entry) => {
      const thumbUrl = entry.thumbPath ? Capacitor.convertFileSrc(entry.thumbPath) : '';
      return {
        id: entry.id,
        mediaType: entry.mediaType === 'video' ? 'video' : 'photo',
        title: entry.fileName,
        fileName: entry.fileName,
        mimeType: entry.mimeType || (entry.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
        sizeBytes: Number(entry.sizeBytes) || 0,
        durationSec:
          entry.mediaType === 'video' && entry.durationMs > 0
            ? Math.max(1, Math.round(entry.durationMs / 1000))
            : entry.mediaType === 'video'
            ? 0
            : undefined,
        width: entry.width || undefined,
        height: entry.height || undefined,
        dateModified: Number(entry.dateModified) || 0,
        thumbnailUrl: thumbUrl,
        previewUrl: thumbUrl,
        contentUri: entry.contentUri,
        source: 'native',
      };
    });
    return {
      granted: true,
      items,
      hasMore: Boolean(res.hasMore),
    };
  } catch {
    return { granted: true, items: [], hasMore: false };
  }
}

export async function resolveDeviceMediaToCapturedPayload(
  item: DeviceMediaItem
): Promise<CapturedMediaPayload | null> {
  const isVideo = item.mediaType === 'video';
  let file = item.sourceFile;
  let mediaUrl = item.previewUrl;

  if (!file && item.source === 'native' && item.contentUri) {
    try {
      const resolved = await DeviceMedia.resolveMediaFile({
        contentUri: item.contentUri,
        fileName: item.fileName,
        mimeType: item.mimeType,
      });
      if (!resolved?.filePath) return null;
      const convertedSrc = Capacitor.convertFileSrc(resolved.filePath);
      const response = await fetch(convertedSrc);
      if (!response.ok) return null;
      const blob = await response.blob();
      file = new File([blob], resolved.fileName || item.fileName, {
        type: resolved.mimeType || item.mimeType || (isVideo ? 'video/mp4' : 'image/jpeg'),
      });
      mediaUrl = URL.createObjectURL(file);
    } catch {
      return null;
    }
  }

  if (!mediaUrl && file) {
    mediaUrl = URL.createObjectURL(file);
  }
  if (!mediaUrl) return null;

  const durSec = item.durationSec;
  const needsAutoCut = Boolean(isVideo && durSec && durSec > MAX_FEED_VIDEO_DURATION_SEC);

  return {
    mediaUrl,
    sourceFile: file,
    isVideoFile: isVideo,
    filterId: 'none',
    playbackRate: 1,
    qualityLabel: 'Original',
    overlays: [],
    ...(needsAutoCut
      ? {
          trimStartSec: 0,
          trimEndSec: MAX_FEED_VIDEO_DURATION_SEC,
          originalDurationSec: durSec,
        }
      : durSec
      ? { originalDurationSec: durSec }
      : {}),
  };
}
