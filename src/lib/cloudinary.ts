import { classifyVideoServiceError } from './videoPolicy';

export interface CloudinaryPublicConfig {
  configured: boolean;
  cloudName: string;
  uploadPreset: string;
}

export interface CloudinaryDirectUploadResult {
  secureUrl: string;
  publicId: string;
  thumbnailUrl?: string;
  duration?: number;
  width?: number;
  height?: number;
  bytes?: number;
  format?: string;
}

export interface LocalVideoMetadata {
  durationSec?: number;
  width?: number;
  height?: number;
}

const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const ENV_CLOUD_NAME = (metaEnv.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
const ENV_UPLOAD_PRESET = (metaEnv.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();

let cachedConfig: CloudinaryPublicConfig | null = null;

export function isCloudinaryUrl(url?: string | null): boolean {
  if (!url) return false;
  return /res\.cloudinary\.com\//i.test(url);
}

export function isImageMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  const clean = url.toLowerCase().split('?')[0].split('#')[0];
  return /\.(jpg|jpeg|png|webp|gif|svg|bmp|avif)$/i.test(clean);
}

export function ensureHttpsMediaUrl(url: string): string {
  if (/^http:\/\/(res\.cloudinary\.com|[a-z0-9-]+\.supabase\.co)\//i.test(url)) {
    return url.replace(/^http:\/\//i, 'https://');
  }
  return url;
}

/**
 * Given a Cloudinary video URL, build an optimized w_480 delivery URL
 * (`f_auto,q_auto:eco,w_480,c_limit`) so the feed never loads original 1080p files.
 * Non-Cloudinary URLs (such as legacy Supabase Storage videos) return null so callers
 * fall back to the original URL unchanged.
 */
export function getCloudinary480pFallbackUrl(url?: string | null): string | null {
  if (!url || !isCloudinaryUrl(url)) return null;
  if (!/\/video\/upload\//i.test(url)) return null;
  const safeUrl = ensureHttpsMediaUrl(url);
  // Avoid stacking duplicate transforms if already optimized
  if (/\/video\/upload\/[^/]*f_auto,q_auto:eco,w_(360|480),c_limit/i.test(safeUrl)) {
    return safeUrl.replace(
      /\/video\/upload\/[^/]*f_auto,q_auto:eco,w_360,c_limit/i,
      '/video/upload/f_auto,q_auto:eco,w_480,c_limit'
    );
  }
  if (/\/video\/upload\/[^/]*(w_480|w_360),c_limit/i.test(safeUrl)) return safeUrl;

  const replaced = safeUrl.replace(
    /\/video\/upload\//i,
    '/video/upload/f_auto,q_auto:eco,w_480,c_limit/'
  );
  // Ensure .mp4 extension at end for maximum mobile/WebView compatibility
  const [base, query] = replaced.split('?');
  const mp4Base = base.replace(/\.(webm|mov|mkv|avi|3gp|m4v)$/i, '.mp4');
  return query ? `${mp4Base}?${query}` : mp4Base;
}

export function getCloudinaryVideoPosterUrl(url?: string | null): string | null {
  if (!url || !isCloudinaryUrl(url)) return null;
  if (!/\/video\/upload\//i.test(url)) return null;
  const safeUrl = ensureHttpsMediaUrl(url);
  if (/\/video\/upload\/[^/]*f_jpg/i.test(safeUrl)) return safeUrl;
  const withTransform = safeUrl.replace(
    /\/video\/upload\//i,
    '/video/upload/so_0.3,h_640,c_limit,q_auto,f_jpg/'
  );
  return withTransform.replace(/\.(mp4|webm|mov|mkv|avi|3gp|m4v)(\?.*)?$/i, '.jpg$2');
}

/**
 * Public frontend Cloudinary configuration ONLY.
 * Never reads or exposes CLOUDINARY_API_KEY or CLOUDINARY_API_SECRET.
 */
export async function getCloudinaryConfig(): Promise<CloudinaryPublicConfig> {
  if (cachedConfig?.cloudName && cachedConfig?.uploadPreset) {
    return cachedConfig;
  }
  if (ENV_CLOUD_NAME && ENV_UPLOAD_PRESET) {
    cachedConfig = {
      configured: true,
      cloudName: ENV_CLOUD_NAME,
      uploadPreset: ENV_UPLOAD_PRESET,
    };
    return cachedConfig;
  }
  try {
    const res = await fetch('/api/media/config');
    if (res.ok) {
      const data = (await res.json()) as Partial<CloudinaryPublicConfig>;
      const cloudName = String(ENV_CLOUD_NAME || data.cloudName || '').trim();
      const uploadPreset = String(ENV_UPLOAD_PRESET || data.uploadPreset || '').trim();
      cachedConfig = {
        configured: Boolean(cloudName && uploadPreset),
        cloudName,
        uploadPreset,
      };
      return cachedConfig;
    }
  } catch {
    // Fall through to env values
  }
  return {
    configured: Boolean(ENV_CLOUD_NAME && ENV_UPLOAD_PRESET),
    cloudName: ENV_CLOUD_NAME,
    uploadPreset: ENV_UPLOAD_PRESET,
  };
}

/**
 * Reads duration, width, and height from a local video File/Blob before uploading.
 */
export async function probeLocalVideoMetadata(
  fileOrBlob: File | Blob,
  timeoutMs = 7000
): Promise<LocalVideoMetadata> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return {};
  }
  const objectUrl = URL.createObjectURL(fileOrBlob);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    return await new Promise<LocalVideoMetadata>((resolve) => {
      let settled = false;
      const finish = (meta: LocalVideoMetadata) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        video.onloadedmetadata = null;
        video.onerror = null;
        resolve(meta);
      };
      const timer = window.setTimeout(() => finish({}), timeoutMs);
      video.onloadedmetadata = () => {
        finish({
          durationSec:
            Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined,
          width: video.videoWidth > 0 ? video.videoWidth : undefined,
          height: video.videoHeight > 0 ? video.videoHeight : undefined,
        });
      };
      video.onerror = () => finish({});
    });
  } finally {
    try {
      video.removeAttribute('src');
      video.load();
    } catch {
      // Ignore cleanup error
    }
    URL.revokeObjectURL(objectUrl);
  }
}

const CLOUDINARY_CHUNK_BYTES = 6 * 1024 * 1024; // 6 MB chunks for fast, reliable long video uploads
const CLOUDINARY_STALL_TIMEOUT_MS = 28_000;

function parseCloudinarySuccessPayload(
  parsed: Record<string, unknown>
): CloudinaryDirectUploadResult | null {
  const secureUrl = typeof parsed.secure_url === 'string' ? parsed.secure_url.trim() : '';
  const publicId = typeof parsed.public_id === 'string' ? parsed.public_id.trim() : '';
  if (!secureUrl || !publicId) return null;
  const thumbnailUrl = getCloudinaryVideoPosterUrl(secureUrl) || undefined;
  return {
    secureUrl,
    publicId,
    thumbnailUrl,
    duration:
      typeof parsed.duration === 'number' && Number.isFinite(parsed.duration)
        ? parsed.duration
        : undefined,
    width:
      typeof parsed.width === 'number' && Number.isFinite(parsed.width)
        ? parsed.width
        : undefined,
    height:
      typeof parsed.height === 'number' && Number.isFinite(parsed.height)
        ? parsed.height
        : undefined,
    bytes:
      typeof parsed.bytes === 'number' && Number.isFinite(parsed.bytes)
        ? parsed.bytes
        : undefined,
    format: typeof parsed.format === 'string' ? parsed.format : undefined,
  };
}

function sendCloudinaryFormChunk(params: {
  endpoint: string;
  chunkBlob: Blob;
  fileName: string;
  uploadPreset: string;
  folder: string;
  headers?: Record<string, string>;
  onProgress?: (loaded: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<
  | { ok: true; status: number; payload: Record<string, unknown> }
  | { ok: false; aborted?: boolean; retryable: boolean; rawError: unknown }
> {
  return new Promise((resolve) => {
    const formData = new FormData();
    formData.append('file', params.chunkBlob, params.fileName);
    formData.append('upload_preset', params.uploadPreset);
    formData.append('folder', params.folder);

    const xhr = new XMLHttpRequest();
    let settled = false;
    let stallTimer: number | null = null;

    const clearStall = () => {
      if (stallTimer !== null) {
        window.clearTimeout(stallTimer);
        stallTimer = null;
      }
    };

    const bumpStall = () => {
      clearStall();
      stallTimer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        params.signal?.removeEventListener('abort', onAbort);
        try {
          xhr.abort();
        } catch {
          // Ignore abort failure
        }
        resolve({
          ok: false,
          retryable: true,
          rawError: new Error('Upload stalled due to network inactivity.'),
        });
      }, CLOUDINARY_STALL_TIMEOUT_MS);
    };

    const onAbort = () => {
      clearStall();
      if (settled) return;
      settled = true;
      try {
        xhr.abort();
      } catch {
        // Ignore
      }
      resolve({ ok: false, aborted: true, retryable: false, rawError: new Error('Uploading...') });
    };

    if (params.signal?.aborted) {
      onAbort();
      return;
    }
    params.signal?.addEventListener('abort', onAbort, { once: true });

    xhr.open('POST', params.endpoint, true);
    if (params.headers) {
      Object.entries(params.headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    }

    bumpStall();

    xhr.upload.onprogress = (ev) => {
      bumpStall();
      if (ev.lengthComputable && ev.total > 0) {
        params.onProgress?.(ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      clearStall();
      params.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>;
      } catch {
        parsed = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ ok: true, status: xhr.status, payload: parsed });
        return;
      }
      const rawErrObj = {
        status: xhr.status,
        error: parsed.error || { message: xhr.statusText || `HTTP ${xhr.status}` },
      };
      const retryable = xhr.status === 0 || xhr.status === 408 || xhr.status === 429 || xhr.status >= 500;
      resolve({ ok: false, retryable, rawError: rawErrObj });
    };

    xhr.onerror = () => {
      clearStall();
      params.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      resolve({ ok: false, retryable: true, rawError: new Error('Network error') });
    };

    xhr.ontimeout = () => {
      clearStall();
      params.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      resolve({ ok: false, retryable: true, rawError: new Error('Request timed out') });
    };

    xhr.onabort = () => {
      clearStall();
      params.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      resolve({ ok: false, aborted: true, retryable: false, rawError: new Error('Uploading...') });
    };

    xhr.send(formData);
  });
}

/**
 * Uploads an MP4 video directly from the browser to Cloudinary using an UNSIGNED upload preset.
 * Uses 6 MB Content-Range chunked uploads with per-chunk retry & stall detection for larger videos
 * so long videos finish quickly and never get stuck mid-flight.
 */
export async function uploadVideoDirectlyToCloudinary(
  fileOrBlob: File | Blob,
  options?: {
    folder?: string;
    onProgress?: (pct: number) => void;
    signal?: AbortSignal;
  }
): Promise<{
  ok: true;
  data: CloudinaryDirectUploadResult;
} | {
  ok: false;
  aborted?: boolean;
  error: string;
}> {
  if (options?.signal?.aborted) {
    return { ok: false, aborted: true, error: 'Uploading...' };
  }

  const cfg = await getCloudinaryConfig();
  if (!cfg.cloudName || !cfg.uploadPreset) {
    console.warn('[SPARK Media] Direct upload preset unavailable; skipping direct transfer.');
    return {
      ok: false,
      error: 'Uploading...',
    };
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/video/upload`;
  const folder = options?.folder || 'spark/videos';
  const fileName = fileOrBlob instanceof File && fileOrBlob.name ? fileOrBlob.name : `spark-${Date.now()}.mp4`;
  const totalBytes = fileOrBlob.size;

  // Use chunked Content-Range upload for videos larger than 6 MB
  if (totalBytes > CLOUDINARY_CHUNK_BYTES) {
    const uniqueUploadId = `spark-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const totalChunks = Math.ceil(totalBytes / CLOUDINARY_CHUNK_BYTES);
    let lastPayload: Record<string, unknown> = {};

    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
      if (options?.signal?.aborted) {
        return { ok: false, aborted: true, error: 'Uploading...' };
      }
      const start = chunkIndex * CLOUDINARY_CHUNK_BYTES;
      const end = Math.min(totalBytes - 1, start + CLOUDINARY_CHUNK_BYTES - 1);
      const chunkBlob = fileOrBlob.slice(start, end + 1, fileOrBlob.type || 'video/mp4');
      const rangeHeader = `bytes ${start}-${end}/${totalBytes}`;

      let chunkDone = false;
      let lastChunkErr: unknown = null;

      for (let attempt = 1; attempt <= 3; attempt++) {
        const res = await sendCloudinaryFormChunk({
          endpoint,
          chunkBlob,
          fileName,
          uploadPreset: cfg.uploadPreset,
          folder,
          headers: {
            'X-Unique-Upload-Id': uniqueUploadId,
            'Content-Range': rangeHeader,
          },
          onProgress: (loaded, chunkTotal) => {
            const chunkSize = end - start + 1;
            const overallLoaded = start + (loaded / Math.max(1, chunkTotal)) * chunkSize;
            const pct = Math.max(1, Math.min(99, Math.round((overallLoaded / totalBytes) * 100)));
            options?.onProgress?.(pct);
          },
          signal: options?.signal,
        });

        if (res.ok) {
          lastPayload = res.payload;
          chunkDone = true;
          break;
        }
        if (res.aborted) {
          return { ok: false, aborted: true, error: 'Uploading...' };
        }
        lastChunkErr = res.rawError;
        if (!res.retryable || attempt >= 3) {
          break;
        }
        await new Promise((r) => window.setTimeout(r, attempt * 800));
      }

      if (!chunkDone) {
        console.warn('[SPARK Media] Chunked upload failed:', lastChunkErr);
        return {
          ok: false,
          error: classifyVideoServiceError(lastChunkErr),
        };
      }

      const pctDone = Math.min(99, Math.round(((end + 1) / totalBytes) * 100));
      options?.onProgress?.(pctDone);
    }

    const parsed = parseCloudinarySuccessPayload(lastPayload);
    if (!parsed) {
      console.warn('[SPARK Media] Missing permanent media URL or ID after chunked upload.');
      return { ok: false, error: 'Uploading...' };
    }
    options?.onProgress?.(100);
    return { ok: true, data: parsed };
  }

  // Fast single upload with stall detection & retry for clips <= 6 MB
  let lastSingleErr: unknown = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await sendCloudinaryFormChunk({
      endpoint,
      chunkBlob: fileOrBlob,
      fileName,
      uploadPreset: cfg.uploadPreset,
      folder,
      onProgress: (loaded, total) => {
        options?.onProgress?.(Math.max(1, Math.min(99, Math.round((loaded / total) * 100))));
      },
      signal: options?.signal,
    });
    if (res.ok) {
      const parsed = parseCloudinarySuccessPayload(res.payload);
      if (!parsed) {
        return { ok: false, error: 'Uploading...' };
      }
      options?.onProgress?.(100);
      return { ok: true, data: parsed };
    }
    if (res.aborted) {
      return { ok: false, aborted: true, error: 'Uploading...' };
    }
    lastSingleErr = res.rawError;
    if (!res.retryable || attempt >= 2) break;
    await new Promise((r) => window.setTimeout(r, 700));
  }

  console.warn('[SPARK Media] Direct upload status error:', lastSingleErr);
  return {
    ok: false,
    error: classifyVideoServiceError(lastSingleErr),
  };
}

/**
 * Fires a non-blocking background request to transfer/process a video already
 * uploaded to Supabase Storage over to Cloudinary. Never blocks posting and
 * never shows errors or toasts to the user.
 */
export function triggerBackgroundCloudinaryTransfer(params: {
  videoId: string;
  sourceUrl: string;
  coverUrl?: string;
  authToken?: string | null;
  supabaseAccessToken?: string | null;
}): void {
  if (typeof window === 'undefined' || !params.videoId || !params.sourceUrl) return;
  if (isCloudinaryUrl(params.sourceUrl)) return;
  if (!/\.supabase\.co\/storage\/v1\/object\/public\//i.test(params.sourceUrl)) return;

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const bearer = params.authToken || params.supabaseAccessToken || '';
  if (bearer) {
    headers.Authorization = `Bearer ${bearer}`;
  }

  void fetch('/api/media/transfer-cloudinary', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      videoId: params.videoId,
      sourceUrl: params.sourceUrl,
      coverUrl: params.coverUrl || undefined,
    }),
    keepalive: true,
  }).catch(() => {
    // Silent: video already plays from Supabase Storage.
  });
}
