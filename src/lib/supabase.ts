import { createClient, RealtimeChannel, Session, SupabaseClient, User as SupabaseAuthUser } from '@supabase/supabase-js';
import { getSavedDataSaverChoice } from './liteMode';
import {
  isSyntheticPhoneEmail,
  mapSupabaseAuthErrorMessage,
  stripSyntheticPhoneEmail,
  syntheticEmailToPhone,
} from './phoneAuth';
import {
  classifyVideoServiceError,
  isPermanentVideoUrl,
  MAX_VIDEO_DURATION_SEC,
  MAX_VIDEO_UPLOAD_BYTES,
  MAX_VIDEO_UPLOAD_MB,
  validateVideoUploadPolicy,
} from './videoPolicy';
import {
  getAuthRedirectUrl,
  isNativeCapacitor,
} from './nativePlatform';
import {
  persistPermanentSession,
  supabasePersistentStorage,
} from './persistentAuth';
import {
  AppState,
  BookingQuote,
  ChatAttachment,
  ChatMessage,
  ChatThread,
  CommentItem,
  CountryCode,
  EncryptedChatAttachment,
  EncryptedChatEnvelope,
  LiveGuest,
  LiveGuestMode,
  LiveGuestStatus,
  LiveStream,
  MessageReaction,
  NotificationItem,
  NotificationPreferences,
  NotificationType,
  SoundTrack,
  StatusVideoItem,
  User,
  UserRole,
  VideoCategory,
  VideoPost,
} from '../types';
import { INITIAL_APP_STATE, TRENDING_SOUNDS } from '../data/seedData';
import {
  ensureHttpsMediaUrl,
  getCloudinary480pFallbackUrl,
  getCloudinaryVideoPosterUrl,
  isCloudinaryUrl,
  isImageMediaUrl,
  probeLocalVideoMetadata,
  uploadVideoDirectlyToCloudinary,
} from './cloudinary';

const STORAGE_KEY = 'spark_app_state_v1';

// Public Supabase project URL and publishable/anon key fallbacks (never use service_role key on client)
const FALLBACK_SUPABASE_URL = 'https://ismwxijvappncrjxruro.supabase.co';
const FALLBACK_SUPABASE_ANON_KEY = 'sb_publishable_JmRBTfzONV4WkUgOg-hUIw_fOZTnXw0';

declare const __SPARK_SUPABASE_URL__: string | undefined;
declare const __SPARK_SUPABASE_KEY__: string | undefined;

const viteEnv =
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

const supabaseUrl = (
  viteEnv.VITE_SUPABASE_URL ||
  (typeof __SPARK_SUPABASE_URL__ !== 'undefined' ? __SPARK_SUPABASE_URL__ : '') ||
  FALLBACK_SUPABASE_URL
).trim();

const supabaseAnonKey = (
  viteEnv.VITE_SUPABASE_ANON_KEY ||
  viteEnv.VITE_SUPABASE_PUBLISHABLE_KEY ||
  (typeof __SPARK_SUPABASE_KEY__ !== 'undefined' ? __SPARK_SUPABASE_KEY__ : '') ||
  FALLBACK_SUPABASE_ANON_KEY
).trim();

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        storage: supabasePersistentStorage,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;

export interface SupabaseVideoRow {
  id: string;
  user_id: string;
  title?: string | null;
  video_url?: string | null;
  secure_url?: string | null;
  public_id?: string | null;
  thumbnail_url?: string | null;
  duration?: number | null;
  width?: number | null;
  height?: number | null;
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
  country?: string | null;
  created_at: string;
}

const MISSING_COLUMN_TTL_MS = 5 * 60 * 1000;
const missingColumnCache = new Map<string, number>();

function isMissingColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  columnName: string
): boolean {
  if (!error) return false;
  const msg = String(error.message || '');
  const codeMatch = error.code === '42703' || error.code === 'PGRST204';
  const nameRegex = new RegExp(`\\b${columnName}\\b`, 'i');
  return (codeMatch || /column|schema cache|does not exist/i.test(msg)) && nameRegex.test(msg);
}

function isMissingColumnCached(key: string): boolean {
  const ts = missingColumnCache.get(key);
  if (ts && Date.now() - ts < MISSING_COLUMN_TTL_MS) return true;
  if (ts) missingColumnCache.delete(key);
  return false;
}

function markColumnMissing(key: string): void {
  missingColumnCache.set(key, Date.now());
}

const MISSING_TABLE_TTL_MS = 5 * 60 * 1000;
const missingTableCache = new Map<string, number>();

function isMissingTableError(error: { code?: string | null; message?: string | null; status?: number | null } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === 'PGRST205' || error.code === '42P01' || error.status === 404) return true;
  const msg = String(error.message || '');
  return /Could not find the table|relation .* does not exist|schema cache/i.test(msg);
}

function isMissingTableCached(tableName: string): boolean {
  const memTs = missingTableCache.get(tableName);
  if (memTs && Date.now() - memTs < MISSING_TABLE_TTL_MS) {
    return true;
  }
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(`spark_missing_tbl_${tableName}`) : null;
    if (raw) {
      const parsedTs = Number(raw);
      if (Number.isFinite(parsedTs) && Date.now() - parsedTs < MISSING_TABLE_TTL_MS) {
        missingTableCache.set(tableName, parsedTs);
        return true;
      }
      window.localStorage.removeItem(`spark_missing_tbl_${tableName}`);
    }
  } catch {
    // Ignore storage read issues
  }
  return false;
}

function markTableMissing(tableName: string): void {
  const now = Date.now();
  missingTableCache.set(tableName, now);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`spark_missing_tbl_${tableName}`, String(now));
    }
  } catch {
    // Ignore storage write issues
  }
}

const missingRpcCache = new Map<string, number>();

function isMissingRpcError(
  error: { code?: string | null; message?: string | null; status?: number | null } | null | undefined
): boolean {
  if (!error) return false;
  if (error.code === 'PGRST202' || error.code === '42883' || error.status === 404) return true;
  const msg = String(error.message || '');
  return /Could not find the function|function .* does not exist/i.test(msg);
}

function isMissingRpcCached(rpcName: string): boolean {
  const memTs = missingRpcCache.get(rpcName);
  if (memTs && Date.now() - memTs < MISSING_TABLE_TTL_MS) return true;
  if (memTs) missingRpcCache.delete(rpcName);
  return false;
}

function markRpcMissing(rpcName: string): void {
  missingRpcCache.set(rpcName, Date.now());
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

export const SUPABASE_VIDEOS_BUCKET = 'videos';
export { MAX_VIDEO_UPLOAD_MB, MAX_VIDEO_UPLOAD_BYTES, MAX_VIDEO_DURATION_SEC };

export function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  const mb = bytes / (1024 * 1024);
  return mb < 0.1 ? `${mb.toFixed(2)} MB` : `${mb.toFixed(1)} MB`;
}

export function getVideoTooLargeMessage(sizeBytes?: number): string {
  if (typeof sizeBytes === 'number' && Number.isFinite(sizeBytes) && sizeBytes > 0) {
    return `Video is ${formatFileSizeMb(sizeBytes)} (Max ${MAX_VIDEO_UPLOAD_MB} MB). Please choose a smaller video.`;
  }
  return `Video exceeds Max ${MAX_VIDEO_UPLOAD_MB} MB limit. Please choose a smaller video.`;
}

export function validateVideoFileForUpload(
  file?: File | null,
  metadata?: { durationSec?: number; width?: number; height?: number }
): {
  ok: boolean;
  sizeMb: number;
  tooLarge?: boolean;
  tooLong?: boolean;
  error?: string;
  mimeType?: string;
} {
  if (!file) {
    return { ok: true, sizeMb: 0 };
  }
  return validateVideoUploadPolicy({
    name: file.name,
    type: file.type,
    sizeBytes: file.size,
    durationSec: metadata?.durationSec,
    width: metadata?.width,
    height: metadata?.height,
  });
}

function resolveUploadContentTypeAndExt(
  fileOrBlobUrl: File | string,
  blob: Blob,
  folder: 'videos' | 'covers'
): { ext: string; contentType: string } {
  const fileName = fileOrBlobUrl instanceof File ? fileOrBlobUrl.name : '';
  const nameParts = fileName.split('.');
  let ext =
    nameParts.length > 1
      ? nameParts[nameParts.length - 1].toLowerCase().replace(/[^a-z0-9]/g, '')
      : '';

  const rawType = (
    (fileOrBlobUrl instanceof File ? fileOrBlobUrl.type : '') ||
    blob.type ||
    ''
  )
    .toLowerCase()
    .split(';')[0]
    .trim();

  if (!ext) {
    if (rawType === 'video/webm') ext = 'webm';
    else if (rawType === 'video/quicktime') ext = 'mov';
    else if (rawType === 'video/mp4') ext = 'mp4';
    else if (rawType === 'image/png') ext = 'png';
    else if (rawType === 'image/webp') ext = 'webp';
    else if (rawType === 'image/gif') ext = 'gif';
    else if (rawType.startsWith('image/')) ext = 'jpg';
    else ext = folder === 'covers' ? 'jpg' : 'mp4';
  }

  let contentType = rawType;
  if (!contentType || contentType === 'application/octet-stream') {
    if (ext === 'mp4') contentType = 'video/mp4';
    else if (ext === 'webm') contentType = 'video/webm';
    else if (ext === 'mov') contentType = 'video/quicktime';
    else if (ext === 'png') contentType = 'image/png';
    else if (ext === 'webp') contentType = 'image/webp';
    else if (ext === 'gif') contentType = 'image/gif';
    else if (ext === 'jpg' || ext === 'jpeg') contentType = 'image/jpeg';
    else contentType = folder === 'covers' ? 'image/jpeg' : 'video/mp4';
  }

  return { ext, contentType };
}

function mapStorageUploadErrorMessage(rawErr: unknown): string {
  return classifyVideoServiceError(rawErr);
}

const SUPABASE_TUS_CHUNK_BYTES = 6 * 1024 * 1024; // 6 MB chunk size required by Supabase TUS resumable storage
const SUPABASE_UPLOAD_STALL_TIMEOUT_MS = 40_000;

function encodeBase64Utf8(value: string): string {
  try {
    if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
      const bytes = new TextEncoder().encode(value);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
      }
      return btoa(bin);
    }
    if (typeof btoa === 'function') {
      return btoa(unescape(encodeURIComponent(value)));
    }
  } catch {
    // Ignore encoding fallback errors
  }
  return '';
}

async function uploadBlobToSupabaseTusResumable(params: {
  baseUrl: string;
  anonKey: string;
  accessToken: string;
  bucket: string;
  filePath: string;
  contentType: string;
  blob: Blob;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<
  | { ok: true }
  | { ok: false; aborted?: boolean; unsupported?: boolean; networkFallback?: boolean; rawError: unknown }
> {
  if (typeof XMLHttpRequest === 'undefined') {
    return { ok: false, unsupported: true, rawError: new Error('XHR unavailable') };
  }
  if (params.signal?.aborted) {
    return { ok: false, aborted: true, rawError: new Error('Uploading...') };
  }

  const tusEndpoint = `${params.baseUrl.replace(/\/$/, '')}/storage/v1/upload/resumable`;
  const metadataPairs = [
    `bucketName ${encodeBase64Utf8(params.bucket)}`,
    `objectName ${encodeBase64Utf8(params.filePath)}`,
    `contentType ${encodeBase64Utf8(params.contentType)}`,
    `cacheControl ${encodeBase64Utf8('31536000')}`,
  ];

  // Step 1: Create resumable upload session
  let uploadLocation = '';
  try {
    const createCtrl = new AbortController();
    const abortListener = () => createCtrl.abort();
    params.signal?.addEventListener('abort', abortListener, { once: true });
    const createTimer = window.setTimeout(() => createCtrl.abort(), 20_000);

    let createRes: Response;
    try {
      createRes = await fetch(tusEndpoint, {
        method: 'POST',
        headers: {
          apikey: params.anonKey,
          Authorization: `Bearer ${params.accessToken}`,
          'Tus-Resumable': '1.0.0',
          'Upload-Length': String(params.blob.size),
          'Upload-Metadata': metadataPairs.join(','),
          'x-upsert': 'true',
        },
        signal: createCtrl.signal,
      });
    } finally {
      window.clearTimeout(createTimer);
      params.signal?.removeEventListener('abort', abortListener);
    }

    if (createRes.status === 404 || createRes.status === 405 || createRes.status === 501) {
      return { ok: false, unsupported: true, rawError: new Error(`TUS HTTP ${createRes.status}`) };
    }
    if (!createRes.ok && createRes.status !== 201) {
      const text = await createRes.text().catch(() => '');
      return {
        ok: false,
        unsupported: createRes.status === 400 || createRes.status === 403,
        rawError: { statusCode: createRes.status, message: text || createRes.statusText },
      };
    }

    const rawLoc = createRes.headers.get('Location') || createRes.headers.get('location') || '';
    if (!rawLoc) {
      return { ok: false, unsupported: true, rawError: new Error('Missing TUS Location header') };
    }
    uploadLocation = rawLoc.startsWith('http')
      ? rawLoc
      : new URL(rawLoc, params.baseUrl).toString();
  } catch (err) {
    if (params.signal?.aborted) {
      return { ok: false, aborted: true, rawError: new Error('Uploading...') };
    }
    return { ok: false, networkFallback: true, rawError: err };
  }

  // Step 2: Stream 6 MB chunks sequentially with per-chunk retry and stall watchdog
  const totalBytes = params.blob.size;
  let offset = 0;

  while (offset < totalBytes) {
    if (params.signal?.aborted) {
      return { ok: false, aborted: true, rawError: new Error('Uploading...') };
    }

    const end = Math.min(totalBytes, offset + SUPABASE_TUS_CHUNK_BYTES);
    const chunk = params.blob.slice(offset, end);
    let chunkUploaded = false;
    let lastChunkErr: unknown = null;
    let isNetworkIssue = false;

    for (let attempt = 1; attempt <= 3; attempt++) {
      // On retry, ask the server for its exact Upload-Offset so partial bytes are never re-sent
      if (attempt > 1) {
        try {
          const headCtrl = new AbortController();
          const headTimer = window.setTimeout(() => headCtrl.abort(), 8_000);
          try {
            const headRes = await fetch(uploadLocation, {
              method: 'HEAD',
              headers: {
                apikey: params.anonKey,
                Authorization: `Bearer ${params.accessToken}`,
                'Tus-Resumable': '1.0.0',
              },
              signal: headCtrl.signal,
            });
            if (headRes.ok) {
              const serverOff = Number(headRes.headers.get('Upload-Offset') || '');
              if (Number.isFinite(serverOff) && serverOff > offset) {
                offset = Math.min(totalBytes, serverOff);
                params.onProgress?.(Math.min(99, Math.round((offset / totalBytes) * 100)));
                if (offset >= end) {
                  chunkUploaded = true;
                  break;
                }
              }
            }
          } finally {
            window.clearTimeout(headTimer);
          }
        } catch {
          // Proceed with current offset retry
        }
      }

      const activeChunk = params.blob.slice(offset, end);
      const patchRes = await new Promise<
        | { ok: true; nextOffset: number }
        | { ok: false; aborted?: boolean; retryable: boolean; networkIssue?: boolean; rawError: unknown }
      >((resolve) => {
        const xhr = new XMLHttpRequest();
        let settled = false;
        let stallTimer: number | null = null;
        let sawRealProgress = false;
        let heartbeatPct = Math.max(2, Math.round((offset / totalBytes) * 100));
        const chunkCeilingPct = Math.min(99, Math.max(heartbeatPct + 1, Math.round((end / totalBytes) * 100) - 1));
        const heartbeatTimer = window.setInterval(() => {
          if (settled || sawRealProgress || heartbeatPct >= chunkCeilingPct) return;
          heartbeatPct = Math.min(chunkCeilingPct, heartbeatPct + 1);
          params.onProgress?.(heartbeatPct);
        }, 2500);

        const clearStall = () => {
          if (stallTimer !== null) {
            window.clearTimeout(stallTimer);
            stallTimer = null;
          }
        };

        const cleanupTimers = () => {
          clearStall();
          window.clearInterval(heartbeatTimer);
        };

        const bumpStall = () => {
          clearStall();
          stallTimer = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanupTimers();
            params.signal?.removeEventListener('abort', onAbort);
            try {
              xhr.abort();
            } catch {
              // Ignore
            }
            resolve({
              ok: false,
              retryable: true,
              networkIssue: true,
              rawError: new Error('Storage chunk stalled due to inactivity.'),
            });
          }, SUPABASE_UPLOAD_STALL_TIMEOUT_MS);
        };

        const onAbort = () => {
          cleanupTimers();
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

        xhr.open('PATCH', uploadLocation, true);
        xhr.setRequestHeader('apikey', params.anonKey);
        xhr.setRequestHeader('Authorization', `Bearer ${params.accessToken}`);
        xhr.setRequestHeader('Tus-Resumable', '1.0.0');
        xhr.setRequestHeader('Upload-Offset', String(offset));
        xhr.setRequestHeader('Content-Type', 'application/offset+octet-stream');

        bumpStall();

        xhr.upload.onprogress = (ev) => {
          bumpStall();
          if (ev.lengthComputable && ev.total > 0) {
            sawRealProgress = true;
            const loadedTotal = offset + (ev.loaded / ev.total) * (end - offset);
            params.onProgress?.(Math.max(2, Math.min(99, Math.round((loadedTotal / totalBytes) * 100))));
          }
        };

        xhr.onload = () => {
          cleanupTimers();
          params.signal?.removeEventListener('abort', onAbort);
          if (settled) return;
          settled = true;
          if (xhr.status >= 200 && xhr.status < 300) {
            const serverOffsetHeader = xhr.getResponseHeader('Upload-Offset');
            const parsedOffset = serverOffsetHeader ? Number(serverOffsetHeader) : end;
            resolve({
              ok: true,
              nextOffset: Number.isFinite(parsedOffset) && parsedOffset > offset ? parsedOffset : end,
            });
            return;
          }
          const retryable = xhr.status === 0 || xhr.status === 408 || xhr.status === 409 || xhr.status === 429 || xhr.status >= 500;
          resolve({
            ok: false,
            retryable,
            networkIssue: xhr.status === 0 || xhr.status >= 500,
            rawError: {
              statusCode: xhr.status,
              message: xhr.responseText || xhr.statusText || `HTTP ${xhr.status}`,
            },
          });
        };

        xhr.onerror = () => {
          cleanupTimers();
          params.signal?.removeEventListener('abort', onAbort);
          if (settled) return;
          settled = true;
          resolve({
            ok: false,
            retryable: true,
            networkIssue: true,
            rawError: new Error('Network error during storage chunk upload.'),
          });
        };

        xhr.ontimeout = () => {
          cleanupTimers();
          params.signal?.removeEventListener('abort', onAbort);
          if (settled) return;
          settled = true;
          resolve({
            ok: false,
            retryable: true,
            networkIssue: true,
            rawError: new Error('Storage chunk upload timed out.'),
          });
        };

        xhr.onabort = () => {
          cleanupTimers();
          params.signal?.removeEventListener('abort', onAbort);
          if (settled) return;
          settled = true;
          resolve({ ok: false, aborted: true, retryable: false, rawError: new Error('Uploading...') });
        };

        xhr.send(activeChunk);
      });

      if (patchRes.ok) {
        offset = patchRes.nextOffset;
        params.onProgress?.(Math.min(99, Math.round((offset / totalBytes) * 100)));
        chunkUploaded = true;
        break;
      }
      if (patchRes.aborted) {
        return { ok: false, aborted: true, rawError: new Error('Uploading...') };
      }
      lastChunkErr = patchRes.rawError;
      isNetworkIssue = Boolean(patchRes.networkIssue);
      if (!patchRes.retryable || attempt >= 3) {
        break;
      }
      await new Promise((r) => setTimeout(r, attempt * 800));
    }

    if (!chunkUploaded) {
      return {
        ok: false,
        networkFallback: isNetworkIssue,
        rawError: lastChunkErr || new Error('Storage chunk upload failed.'),
      };
    }
  }

  params.onProgress?.(100);
  return { ok: true };
}

function sendSupabaseSingleXhrWithStallWatchdog(params: {
  endpoint: string;
  anonKey: string;
  accessToken: string;
  contentType: string;
  blob: Blob;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<
  { ok: true } | { ok: false; aborted?: boolean; networkFallback?: boolean; rawError: unknown }
> {
  return new Promise((resolve) => {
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
          // Ignore
        }
        resolve({
          ok: false,
          networkFallback: true,
          rawError: new Error('Storage upload stalled. Retrying...'),
        });
      }, SUPABASE_UPLOAD_STALL_TIMEOUT_MS);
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
      resolve({
        ok: false,
        aborted: true,
        rawError: new Error('Uploading...'),
      });
    };

    if (params.signal?.aborted) {
      onAbort();
      return;
    }
    params.signal?.addEventListener('abort', onAbort, { once: true });

    xhr.open('POST', params.endpoint, true);
    xhr.setRequestHeader('apikey', params.anonKey);
    xhr.setRequestHeader('Authorization', `Bearer ${params.accessToken}`);
    xhr.setRequestHeader('x-upsert', 'true');
    xhr.setRequestHeader('Content-Type', params.contentType);

    bumpStall();

    let sawRealProgress = false;
    let fakePct = 4;
    const heartbeatTimer = window.setInterval(() => {
      if (settled || sawRealProgress || fakePct >= 88) return;
      fakePct = Math.min(88, fakePct + 2);
      params.onProgress?.(fakePct);
    }, 2200);

    const stopHeartbeat = () => {
      window.clearInterval(heartbeatTimer);
    };

    xhr.upload.onprogress = (ev) => {
      bumpStall();
      if (ev.lengthComputable && ev.total > 0) {
        sawRealProgress = true;
        stopHeartbeat();
        params.onProgress?.(Math.max(2, Math.min(99, Math.round((ev.loaded / ev.total) * 100))));
      }
    };

    xhr.onload = () => {
      clearStall();
      stopHeartbeat();
      params.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(100);
        resolve({ ok: true });
        return;
      }
      let parsed: unknown = { statusCode: xhr.status, message: xhr.statusText || `HTTP ${xhr.status}` };
      try {
        const json = JSON.parse(xhr.responseText);
        if (json && typeof json === 'object') {
          parsed = { statusCode: xhr.status, ...json };
        }
      } catch {
        if (xhr.responseText) {
          parsed = { statusCode: xhr.status, message: xhr.responseText };
        }
      }
      resolve({
        ok: false,
        networkFallback: xhr.status === 0 || xhr.status >= 500 || xhr.status === 408 || xhr.status === 429,
        rawError: parsed,
      });
    };

    xhr.onabort = () => {
      clearStall();
      stopHeartbeat();
      params.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        aborted: true,
        rawError: new Error('Uploading...'),
      });
    };
    xhr.onerror = () => {
      clearStall();
      stopHeartbeat();
      params.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        networkFallback: true,
        rawError: new Error('Network error during storage upload.'),
      });
    };
    xhr.ontimeout = () => {
      clearStall();
      stopHeartbeat();
      params.signal?.removeEventListener('abort', onAbort);
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        networkFallback: true,
        rawError: new Error('Storage upload timed out. Please check your connection and retry.'),
      });
    };
    xhr.send(params.blob);
  });
}

export async function uploadMediaToSupabaseStorageWithError(
  fileOrBlobUrl: File | string,
  userId: string,
  folder: 'videos' | 'covers',
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<{ url: string | null; error?: string; aborted?: boolean }> {
  if (!supabase) return { url: null, error: 'Supabase is not configured.' };
  if (!userId) return { url: null, error: 'You must be logged in to upload media.' };
  if (signal?.aborted) return { url: null, error: 'Uploading...', aborted: true };
  try {
    let blob: Blob;

    if (typeof fileOrBlobUrl === 'string') {
      if (
        !fileOrBlobUrl.startsWith('blob:') &&
        !fileOrBlobUrl.startsWith('data:') &&
        !fileOrBlobUrl.startsWith('/uploads/')
      ) {
        onProgress?.(100);
        return { url: fileOrBlobUrl };
      }
      const sourceUrl = fileOrBlobUrl.startsWith('/uploads/')
        ? new URL(fileOrBlobUrl, window.location.origin).toString()
        : fileOrBlobUrl;
      const res = await fetch(sourceUrl);
      if (!res.ok) {
        return { url: null, error: `Could not read temporary media file (${res.status}).` };
      }
      blob = await res.blob();
    } else {
      blob = fileOrBlobUrl;
    }

    if (folder === 'videos' && blob.size > MAX_VIDEO_UPLOAD_BYTES) {
      return { url: null, error: getVideoTooLargeMessage(blob.size) };
    }

    const { ext, contentType } = resolveUploadContentTypeAndExt(fileOrBlobUrl, blob, folder);
    const safeUserFolder = userId.replace(/[^a-zA-Z0-9_-]/g, '');
    const filePath =
      folder === 'covers'
        ? `${safeUserFolder}/covers/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`
        : `${safeUserFolder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;

    if (
      typeof XMLHttpRequest !== 'undefined' &&
      supabaseUrl &&
      supabaseAnonKey
    ) {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token || supabaseAnonKey;

      // For larger videos (> 6 MB), use Supabase Storage TUS resumable 6 MB chunked upload
      // so long videos upload fast, recover automatically per chunk, and never hang mid-flight.
      if (folder === 'videos' && blob.size > SUPABASE_TUS_CHUNK_BYTES) {
        const tusResult = await uploadBlobToSupabaseTusResumable({
          baseUrl: supabaseUrl,
          anonKey: supabaseAnonKey,
          accessToken,
          bucket: SUPABASE_VIDEOS_BUCKET,
          filePath,
          contentType,
          blob,
          onProgress,
          signal,
        });
        if (tusResult.ok) {
          const { data } = supabase.storage.from(SUPABASE_VIDEOS_BUCKET).getPublicUrl(filePath);
          return {
            url: data?.publicUrl || null,
            error: data?.publicUrl ? undefined : 'Storage public URL was not returned.',
          };
        }
        if (tusResult.aborted) {
          return { url: null, error: 'Uploading...', aborted: true };
        }
        if (!tusResult.unsupported && !tusResult.networkFallback) {
          console.warn('[SPARK TUS Storage Upload Notice]', tusResult.rawError);
          return { url: null, error: mapStorageUploadErrorMessage(tusResult.rawError) };
        }
      }

      const uploadEndpoint = `${supabaseUrl.replace(/\/$/, '')}/storage/v1/object/${SUPABASE_VIDEOS_BUCKET}/${filePath}`;
      for (let attempt = 1; attempt <= 2; attempt++) {
        const xhrResult = await sendSupabaseSingleXhrWithStallWatchdog({
          endpoint: uploadEndpoint,
          anonKey: supabaseAnonKey,
          accessToken,
          contentType,
          blob,
          onProgress,
          signal,
        });

        if (xhrResult.ok) {
          const { data } = supabase.storage.from(SUPABASE_VIDEOS_BUCKET).getPublicUrl(filePath);
          return {
            url: data?.publicUrl || null,
            error: data?.publicUrl ? undefined : 'Storage public URL was not returned.',
          };
        }

        if (xhrResult.aborted) {
          return { url: null, error: 'Uploading...', aborted: true };
        }

        if (!xhrResult.networkFallback) {
          console.warn('[SPARK Storage Upload Notice]', xhrResult.rawError);
          return { url: null, error: mapStorageUploadErrorMessage(xhrResult.rawError) };
        }
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 650));
        }
      }
    }

    onProgress?.(25);
    const { error } = await supabase.storage
      .from(SUPABASE_VIDEOS_BUCKET)
      .upload(filePath, blob, { upsert: false, contentType });

    if (error) {
      console.warn('[SPARK Storage Upload Notice]', error);
      return { url: null, error: mapStorageUploadErrorMessage(error) };
    }

    onProgress?.(100);
    const { data } = supabase.storage.from(SUPABASE_VIDEOS_BUCKET).getPublicUrl(filePath);
    return {
      url: data?.publicUrl || null,
      error: data?.publicUrl ? undefined : 'Storage public URL was not returned.',
    };
  } catch (err) {
    console.warn('[SPARK Storage Upload Exception]', err);
    return {
      url: null,
      error: mapStorageUploadErrorMessage(err),
    };
  }
}

export async function uploadMediaToSupabaseStorage(
  fileOrBlobUrl: File | string,
  userId: string,
  folder: 'videos' | 'covers'
): Promise<string | null> {
  const res = await uploadMediaToSupabaseStorageWithError(fileOrBlobUrl, userId, folder);
  return res.url;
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



function isTransientFetchError(
  err: { message?: string | null; details?: string | null; code?: string | null } | unknown
): boolean {
  const obj = err as { message?: string | null; details?: string | null; code?: string | null } | null;
  const text =
    err instanceof Error
      ? err.message
      : [obj?.message, obj?.details].filter(Boolean).join(' ');
  return /failed to fetch|networkerror|load failed|fetch failed|err_network|timeout|timed out/i.test(
    String(text || '')
  );
}

function getSupabaseHost(): string {
  try {
    return supabaseUrl ? new URL(supabaseUrl).host : 'unknown-host';
  } catch {
    return supabaseUrl || 'unknown-host';
  }
}

function formatSupabasePostError(
  rawError: unknown,
  context: {
    stage: 'auth' | 'validation' | 'storage' | 'insert';
    videoId: string;
    userId?: string;
    payloadKeys?: string[];
  }
): string {
  const errObj = rawError as {
    code?: string | number | null;
    message?: string | null;
    details?: string | null;
    hint?: string | null;
    status?: number | null;
  } | null;

  const code = errObj?.code != null && String(errObj.code).trim() ? String(errObj.code).trim() : '';
  const status = errObj?.status != null ? String(errObj.status) : '';
  const rawMessage =
    rawError instanceof Error
      ? rawError.message
      : typeof errObj?.message === 'string' && errObj.message.trim()
      ? errObj.message.trim()
      : typeof rawError === 'string'
      ? rawError
      : 'Uploading...';
  const details =
    typeof errObj?.details === 'string' && errObj.details.trim() && errObj.details.trim() !== rawMessage
      ? errObj.details.trim()
      : '';
  const hint = typeof errObj?.hint === 'string' && errObj.hint.trim() ? errObj.hint.trim() : '';
  const isNetwork = isTransientFetchError(rawError);
  const host = getSupabaseHost();
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

  const parts = [
    code ? `[${code}]` : isNetwork ? '[NETWORK]' : status ? `[HTTP ${status}]` : '',
    rawMessage,
    details ? `Details: ${details}` : '',
    hint ? `Hint: ${hint}` : '',
  ].filter(Boolean);

  if (isNetwork) {
    const stepLabel =
      context.stage === 'auth'
        ? 'checking login session'
        : context.stage === 'storage'
        ? 'uploading media to storage'
        : 'saving post row to public.videos';
    parts.push(
      `Stage: ${stepLabel}.${isOffline ? ' Waiting to retry.' : ' Will retry automatically.'}`
    );
  }

  console.error('[SPARK Video Post Error Details]', {
    stage: context.stage,
    code: code || (isNetwork ? 'NETWORK' : null),
    status: status || null,
    message: rawMessage,
    details: details || null,
    hint: hint || null,
    host,
    table: 'public.videos',
    videoId: context.videoId,
    userId: context.userId || null,
    payloadKeys: context.payloadKeys || [],
    online: typeof navigator !== 'undefined' ? navigator.onLine : null,
    rawError,
  });

  return parts.join(' | ');
}

export async function saveVideoToSupabase(
  video: VideoPost,
  sourceFile?: File,
  options?: {
    preUploadedVideoUrl?: string;
    preUploadedCoverUrl?: string;
    preUploadedPublicId?: string;
    durationSec?: number;
    videoWidth?: number;
    videoHeight?: number;
    onProgress?: (pct: number, stageLabel?: string) => void;
    signal?: AbortSignal;
  }
): Promise<{
  savedRemote: boolean;
  storageSucceeded?: boolean;
  stage?: 'validation' | 'storage' | 'insert';
  videoUrl: string;
  coverUrl?: string;
  publicId?: string;
  durationSec?: number;
  videoWidth?: number;
  videoHeight?: number;
  savedVideo?: VideoPost;
  error?: string;
  aborted?: boolean;
}> {
  let finalVideoUrl = options?.preUploadedVideoUrl?.trim() || video.mediaUrl.trim();
  let finalCoverUrl = options?.preUploadedCoverUrl?.trim() || video.coverUrl?.trim();
  let finalPublicId = options?.preUploadedPublicId?.trim() || video.cloudinaryPublicId?.trim();
  let finalDurationSec = options?.durationSec ?? video.durationSec;
  let finalWidth = options?.videoWidth ?? video.videoWidth;
  let finalHeight = options?.videoHeight ?? video.videoHeight;

  const isPermanentRemoteUrl = (url: string) =>
    Boolean(url && (isCloudinaryUrl(url) || isPermanentVideoUrl(url)));

  let storageSucceeded = isPermanentRemoteUrl(finalVideoUrl);
  let activeStage: 'validation' | 'storage' | 'insert' = storageSucceeded ? 'insert' : 'storage';
  let authedUserId = '';

  if (!supabase) {
    console.warn('[SPARK] Storage client unavailable; cannot save post yet.');
    return {
      savedRemote: false,
      storageSucceeded,
      stage: storageSucceeded ? 'insert' : 'storage',
      videoUrl: finalVideoUrl,
      coverUrl: finalCoverUrl,
      publicId: finalPublicId,
      durationSec: finalDurationSec,
      videoWidth: finalWidth,
      videoHeight: finalHeight,
      error: 'Uploading...',
    };
  }

  try {
    // Prefer locally cached session first to avoid a redundant /auth/v1/user network fetch
    // that can fail with "TypeError: Failed to fetch" on flaky mobile connections.
    let sessionAuthError: unknown = null;
    try {
      const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
      if (sessionErr) sessionAuthError = sessionErr;
      authedUserId = sessionData?.session?.user?.id || '';
    } catch (err) {
      sessionAuthError = err;
    }

    if (!authedUserId) {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) sessionAuthError = authError;
      authedUserId = authData?.user?.id || '';
    }

    if (!authedUserId) {
      const formattedAuthErr = sessionAuthError
        ? formatSupabasePostError(sessionAuthError, {
            stage: 'auth',
            videoId: video.id,
          })
        : 'You must be logged in to save videos.';
      return {
        savedRemote: false,
        storageSucceeded,
        stage: storageSucceeded ? 'insert' : 'validation',
        videoUrl: finalVideoUrl,
        coverUrl: finalCoverUrl,
        publicId: finalPublicId,
        durationSec: finalDurationSec,
        videoWidth: finalWidth,
        videoHeight: finalHeight,
        error: formattedAuthErr,
      };
    }

    const hasPermanentUrl = isPermanentRemoteUrl(finalVideoUrl);
    storageSucceeded = hasPermanentUrl;
    let storageUploadError: string | undefined;

    if (!hasPermanentUrl) {
      activeStage = 'storage';
      if (video.isVideoFile) {
        let uploadBlob: File | Blob | undefined = sourceFile;
        if (
          !uploadBlob &&
          (finalVideoUrl.startsWith('blob:') || finalVideoUrl.startsWith('data:'))
        ) {
          try {
            const readRes = await fetch(finalVideoUrl);
            if (!readRes.ok) {
              return {
                savedRemote: false,
                storageSucceeded: false,
                stage: 'storage',
                videoUrl: finalVideoUrl,
                coverUrl: finalCoverUrl,
                error: `Could not read selected video file (${readRes.status}).`,
              };
            }
            const rawBlob = await readRes.blob();
            uploadBlob = new File([rawBlob], `spark-${Date.now()}.mp4`, {
              type: rawBlob.type || 'video/mp4',
            });
          } catch (readErr) {
            return {
              savedRemote: false,
              storageSucceeded: false,
              stage: 'storage',
              videoUrl: finalVideoUrl,
              coverUrl: finalCoverUrl,
              error:
                readErr instanceof Error
                  ? readErr.message
                  : 'Could not read selected video file.',
            };
          }
        }

        if (!uploadBlob) {
          return {
            savedRemote: false,
            storageSucceeded: false,
            stage: 'validation',
            videoUrl: finalVideoUrl,
            coverUrl: finalCoverUrl,
            error: 'Please select a valid video file.',
          };
        }

        // Validate MP4 format, max 100 MB, and probe duration/resolution before uploading.
        const preValidation = validateVideoFileForUpload(
          uploadBlob instanceof File
            ? uploadBlob
            : new File([uploadBlob], 'upload.mp4', { type: uploadBlob.type || 'video/mp4' })
        );
        if (!preValidation.ok) {
          return {
            savedRemote: false,
            storageSucceeded: false,
            stage: 'validation',
            videoUrl: finalVideoUrl,
            coverUrl: finalCoverUrl,
            error: preValidation.error,
          };
        }

        options?.onProgress?.(10, 'Preparing...');
        if (
          finalDurationSec === undefined ||
          finalWidth === undefined ||
          finalHeight === undefined
        ) {
          const probedMeta = await probeLocalVideoMetadata(uploadBlob, 3000);
          if (probedMeta.durationSec !== undefined && finalDurationSec === undefined) {
            finalDurationSec = probedMeta.durationSec;
          }
          if (probedMeta.width !== undefined && finalWidth === undefined) {
            finalWidth = probedMeta.width;
          }
          if (probedMeta.height !== undefined && finalHeight === undefined) {
            finalHeight = probedMeta.height;
          }
        }

        const fullValidation = validateVideoFileForUpload(
          uploadBlob instanceof File
            ? uploadBlob
            : new File([uploadBlob], 'upload.mp4', { type: uploadBlob.type || 'video/mp4' }),
          {
            durationSec: finalDurationSec,
            width: finalWidth,
            height: finalHeight,
          }
        );
        if (!fullValidation.ok) {
          return {
            savedRemote: false,
            storageSucceeded: false,
            stage: 'validation',
            videoUrl: finalVideoUrl,
            coverUrl: finalCoverUrl,
            error: fullValidation.error,
          };
        }

        // Upload NEW video FIRST to Supabase Storage so posting completes immediately
        // without blocking on Cloudinary. Background transfer to Cloudinary runs after insert.
        const uploadFileInput =
          uploadBlob instanceof File
            ? uploadBlob
            : new File([uploadBlob], `spark-${Date.now()}.mp4`, {
                type: uploadBlob.type || 'video/mp4',
              });
        options?.onProgress?.(12, 'Uploading...');
        const uploaded = await uploadMediaToSupabaseStorageWithError(
          uploadFileInput,
          authedUserId,
          'videos',
          (pct) =>
            options?.onProgress?.(
              Math.max(12, Math.min(86, Math.round(12 + pct * 0.74))),
              'Uploading...'
            ),
          options?.signal
        );

        if (uploaded.aborted) {
          return {
            savedRemote: false,
            storageSucceeded: false,
            stage: 'storage',
            videoUrl: finalVideoUrl,
            coverUrl: finalCoverUrl,
            error: 'Uploading...',
            aborted: true,
          };
        }

        if (!uploaded.url) {
          // Primary Supabase Storage failed; try direct Cloudinary upload fallback if configured
          const cloudFallback = await uploadVideoDirectlyToCloudinary(uploadFileInput, {
            folder: 'spark/videos',
            onProgress: (pct) =>
              options?.onProgress?.(
                Math.max(12, Math.min(86, Math.round(12 + pct * 0.74))),
                'Uploading...'
              ),
            signal: options?.signal,
          });
          if (!cloudFallback.ok && cloudFallback.aborted) {
            return {
              savedRemote: false,
              storageSucceeded: false,
              stage: 'storage',
              videoUrl: finalVideoUrl,
              coverUrl: finalCoverUrl,
              error: 'Uploading...',
              aborted: true,
            };
          }
          if (cloudFallback.ok && cloudFallback.data.secureUrl) {
            finalVideoUrl = ensureHttpsMediaUrl(cloudFallback.data.secureUrl);
            finalPublicId = cloudFallback.data.publicId || finalPublicId;
            if (!finalCoverUrl && cloudFallback.data.thumbnailUrl) {
              finalCoverUrl = ensureHttpsMediaUrl(cloudFallback.data.thumbnailUrl);
            }
            if (cloudFallback.data.duration) finalDurationSec = cloudFallback.data.duration;
            if (cloudFallback.data.width) finalWidth = cloudFallback.data.width;
            if (cloudFallback.data.height) finalHeight = cloudFallback.data.height;
            storageSucceeded = true;
          } else {
            storageUploadError = uploaded.error;
            return {
              savedRemote: false,
              storageSucceeded: false,
              stage: 'storage',
              videoUrl: finalVideoUrl,
              coverUrl: finalCoverUrl,
              error: storageUploadError || 'Uploading...',
            };
          }
        } else {
          finalVideoUrl = ensureHttpsMediaUrl(uploaded.url);
          storageSucceeded = true;
        }

        // Best-effort thumbnail upload to Supabase Storage (never blocks or fails video post)
        if (
          finalCoverUrl &&
          (finalCoverUrl.startsWith('data:') || finalCoverUrl.startsWith('blob:'))
        ) {
          try {
            const coverRes = await uploadMediaToSupabaseStorageWithError(
              finalCoverUrl,
              authedUserId,
              'covers',
              undefined,
              options?.signal
            );
            if (coverRes.url) {
              finalCoverUrl = ensureHttpsMediaUrl(coverRes.url);
            } else {
              finalCoverUrl = undefined;
            }
          } catch {
            finalCoverUrl = undefined;
          }
        }
      } else if (sourceFile) {
        // Non-video image post upload to Supabase Storage
        const uploaded = await uploadMediaToSupabaseStorageWithError(
          sourceFile,
          authedUserId,
          'videos',
          (pct) =>
            options?.onProgress?.(
              Math.max(8, Math.min(82, Math.round(8 + pct * 0.74))),
              'Uploading...'
            ),
          options?.signal
        );
        if (uploaded.aborted) {
          return {
            savedRemote: false,
            storageSucceeded: false,
            stage: 'storage',
            videoUrl: finalVideoUrl,
            coverUrl: finalCoverUrl,
            error: 'Uploading...',
            aborted: true,
          };
        }
        if (uploaded.url) {
          finalVideoUrl = ensureHttpsMediaUrl(uploaded.url);
          storageSucceeded = true;
        } else if (uploaded.error) {
          storageUploadError = uploaded.error;
        }
      }
    } else {
      options?.onProgress?.(86, 'Uploading...');
      if (!finalCoverUrl && isCloudinaryUrl(finalVideoUrl)) {
        finalCoverUrl = getCloudinaryVideoPosterUrl(finalVideoUrl) || undefined;
      }
    }

    if (video.isVideoFile && (!finalCoverUrl || !isPermanentRemoteUrl(finalCoverUrl))) {
      finalCoverUrl = getCloudinaryVideoPosterUrl(finalVideoUrl) || undefined;
    }

    const persistableUrl = isPermanentRemoteUrl(finalVideoUrl) ? finalVideoUrl : '';

    if (!persistableUrl || !isValidRemoteVideoUrl(persistableUrl)) {
      if (storageUploadError) {
        console.error('[SPARK Video Storage Error]', storageUploadError);
      }
      return {
        savedRemote: false,
        storageSucceeded: false,
        stage: 'storage',
        videoUrl: finalVideoUrl,
        coverUrl: finalCoverUrl,
        error: 'Uploading...',
      };
    }

    const persistableThumb =
      finalCoverUrl && finalCoverUrl.startsWith('/') && typeof window !== 'undefined'
        ? `${window.location.origin}${finalCoverUrl}`
        : finalCoverUrl && isValidRemoteVideoUrl(finalCoverUrl)
        ? ensureHttpsMediaUrl(finalCoverUrl)
        : null;

    activeStage = 'insert';
    options?.onProgress?.(92, 'Uploading...');

    const cleanTitle = (video.title || video.caption || 'Untitled Video').trim().slice(0, 160);
    const createdIso = new Date().toISOString();
    const safeHashtags = Array.isArray(video.hashtags)
      ? video.hashtags.map((t) => String(t || '').trim()).filter(Boolean)
      : [];
    const finalHashtags = safeHashtags.length > 0 ? safeHashtags : ['#spark'];

    // Resolve creator's country from passed video.country (or profiles.country), default Uganda
    let resolvedCountry: CountryCode = (video.country || '').trim();
    if (!resolvedCountry) {
      try {
        const creatorProfile = await fetchProfileFromSupabase(authedUserId);
        resolvedCountry = (creatorProfile?.country || '').trim();
      } catch {
        // Fallback below
      }
    }
    if (!resolvedCountry) resolvedCountry = 'Uganda';

    const includeCountryCol = !isMissingColumnCached('videos.country');
    const includeCloudMetaCols = !isMissingColumnCached('videos.cloudinary_meta');

    const cloudMetaFields: Record<string, unknown> = includeCloudMetaCols
      ? {
          secure_url: persistableUrl,
          ...(finalPublicId ? { public_id: finalPublicId } : {}),
          ...(persistableThumb ? { thumbnail_url: persistableThumb } : {}),
          ...(typeof finalDurationSec === 'number' && Number.isFinite(finalDurationSec)
            ? { duration: Math.round(finalDurationSec * 100) / 100 }
            : {}),
          ...(typeof finalWidth === 'number' && finalWidth > 0 ? { width: Math.round(finalWidth) } : {}),
          ...(typeof finalHeight === 'number' && finalHeight > 0 ? { height: Math.round(finalHeight) } : {}),
        }
      : {};

    const canonicalPayload: Record<string, unknown> = {
      id: video.id,
      user_id: authedUserId,
      title: cleanTitle,
      video_url: persistableUrl,
      thumbnail_url: persistableThumb,
      caption: (video.caption || cleanTitle).trim() || 'New SPARK video',
      created_at: createdIso,
      ...cloudMetaFields,
      ...(includeCountryCol ? { country: resolvedCountry } : {}),
    };

    const legacyBasePayload: Record<string, unknown> = {
      id: video.id,
      user_id: authedUserId,
      video_url: persistableUrl,
      caption: (video.caption || cleanTitle).trim() || 'New SPARK video',
      hashtags: finalHashtags,
      music: video.soundName || 'No music',
      cover_url: persistableThumb,
      likes: 0,
      views: 0,
      created_at: createdIso,
      ...cloudMetaFields,
      ...(includeCountryCol ? { country: resolvedCountry } : {}),
    };

    const runInsertWithNetworkRetry = async (payload: Record<string, unknown>) => {
      let attemptRes = await supabase.from('videos').insert(payload);
      if (attemptRes.error && isTransientFetchError(attemptRes.error)) {
        console.warn('[SPARK Video Insert] Transient network error, retrying once with same ID...', {
          videoId: video.id,
          error: attemptRes.error,
        });
        await new Promise((r) => window.setTimeout(r, 650));
        attemptRes = await supabase.from('videos').insert(payload);
      }
      return attemptRes;
    };

    // Match public.videos schema while saving Cloudinary metadata columns when migrated.
    // Use INSERT (not UPSERT) so Postgres does not require UPDATE privileges for new video uploads.
    let activePayload = legacyBasePayload;
    let { error } = await runInsertWithNetworkRetry(legacyBasePayload);

    if (
      error &&
      (isMissingColumnError(error, 'secure_url') ||
        isMissingColumnError(error, 'public_id') ||
        isMissingColumnError(error, 'thumbnail_url') ||
        isMissingColumnError(error, 'duration') ||
        isMissingColumnError(error, 'width') ||
        isMissingColumnError(error, 'height'))
    ) {
      markColumnMissing('videos.cloudinary_meta');
      console.warn(
        '[SPARK] Run supabase/migrations/202612280001_cloudinary_video_metadata.sql in Supabase SQL Editor to store secure_url, public_id, thumbnail_url, duration, width, and height.'
      );
      const {
        secure_url: _su,
        public_id: _pid,
        thumbnail_url: _tu,
        duration: _dur,
        width: _w,
        height: _h,
        ...withoutCloudMeta
      } = activePayload;
      activePayload = withoutCloudMeta;
      const retryNoCloudMeta = await runInsertWithNetworkRetry(withoutCloudMeta);
      error = retryNoCloudMeta.error;
    }

    if (error && isMissingColumnError(error, 'country')) {
      markColumnMissing('videos.country');
      console.warn(
        '[SPARK] public.videos.country column does not exist yet. Run ALTER TABLE public.videos ADD COLUMN IF NOT EXISTS country TEXT DEFAULT \'Uganda\'; in Supabase SQL Editor. Retrying post insert without country.'
      );
      const { country: _dropped, ...withoutCountry } = activePayload;
      activePayload = withoutCountry;
      const retryNoCountry = await runInsertWithNetworkRetry(withoutCountry);
      error = retryNoCountry.error;
    }

    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        (/does not exist|schema cache/i.test(error.message || '') &&
          /(caption|cover_url|hashtags|music|likes|views)/i.test(error.message || '')))
    ) {
      activePayload = canonicalPayload;
      let retryCanonical = await runInsertWithNetworkRetry(canonicalPayload);
      if (retryCanonical.error && isMissingColumnError(retryCanonical.error, 'country')) {
        markColumnMissing('videos.country');
        const { country: _dropped, ...canonicalNoCountry } = canonicalPayload;
        activePayload = canonicalNoCountry;
        retryCanonical = await runInsertWithNetworkRetry(canonicalNoCountry);
      }
      error = retryCanonical.error;
    } else if (error?.code === '23505') {
      // Duplicate PK on Retry means a previous attempt already inserted this exact row!
      // Verify ownership via SELECT first so Retry succeeds cleanly without needing UPDATE grants.
      try {
        const { data: existingRow } = await supabase
          .from('videos')
          .select('id, user_id, video_url, cover_url')
          .eq('id', video.id)
          .maybeSingle();
        if (existingRow && existingRow.user_id === authedUserId) {
          console.info('[SPARK Video Insert] Row already saved for same video ID, treating retry as success.', {
            videoId: video.id,
          });
          error = null;
        }
      } catch (selectErr) {
        console.warn('[SPARK Video Insert] Could not verify existing row after 23505', selectErr);
      }

      if (error) {
        const updatePatch: Record<string, unknown> = {
          video_url: persistableUrl,
          caption: (video.caption || cleanTitle).trim() || 'New SPARK video',
          hashtags: finalHashtags,
          music: video.soundName || 'No music',
          cover_url: persistableThumb,
          ...(!isMissingColumnCached('videos.country') ? { country: resolvedCountry } : {}),
        };
        let retryUpdate = await supabase
          .from('videos')
          .update(updatePatch)
          .eq('id', video.id)
          .eq('user_id', authedUserId);
        if (retryUpdate.error && isMissingColumnError(retryUpdate.error, 'country')) {
          markColumnMissing('videos.country');
          const { country: _dropped, ...updateNoCountry } = updatePatch;
          retryUpdate = await supabase
            .from('videos')
            .update(updateNoCountry)
            .eq('id', video.id)
            .eq('user_id', authedUserId);
        }
        error = retryUpdate.error;
        if (error && (error.code === '42703' || /does not exist/i.test(error.message || ''))) {
          const retryCanonicalUpdate = await supabase
            .from('videos')
            .update({
              title: cleanTitle,
              video_url: persistableUrl,
              thumbnail_url: persistableThumb,
            })
            .eq('id', video.id)
            .eq('user_id', authedUserId);
          error = retryCanonicalUpdate.error;
        }
      }
    }

    if (error) {
      // Do NOT delete the uploaded video or claim success when DB insert fails.
      formatSupabasePostError(error, {
        stage: 'insert',
        videoId: video.id,
        userId: authedUserId,
        payloadKeys: Object.keys(activePayload),
      });
      return {
        savedRemote: false,
        storageSucceeded: true,
        stage: 'insert',
        videoUrl: persistableUrl,
        coverUrl: persistableThumb || undefined,
        publicId: finalPublicId,
        durationSec: finalDurationSec,
        videoWidth: finalWidth,
        videoHeight: finalHeight,
        error: 'Uploading...',
      };
    }

    options?.onProgress?.(100, 'Posted');

    const savedVideo: VideoPost = {
      ...video,
      creatorId: authedUserId,
      country: resolvedCountry,
      title: cleanTitle,
      caption: (video.caption || cleanTitle).trim() || 'New SPARK video',
      hashtags: finalHashtags,
      mediaUrl: persistableUrl,
      coverUrl: persistableThumb || undefined,
      cloudinaryPublicId: finalPublicId,
      durationSec: finalDurationSec,
      videoWidth: finalWidth,
      videoHeight: finalHeight,
      isVideoFile: !isImageMediaUrl(persistableUrl),
      createdAt: createdIso,
    };

    return {
      savedRemote: true,
      storageSucceeded: true,
      videoUrl: persistableUrl,
      coverUrl: persistableThumb || undefined,
      publicId: finalPublicId,
      durationSec: finalDurationSec,
      videoWidth: finalWidth,
      videoHeight: finalHeight,
      savedVideo,
    };
  } catch (err) {
    const formattedErr = formatSupabasePostError(err, {
      stage: activeStage,
      videoId: video.id,
      userId: authedUserId,
    });
    return {
      savedRemote: false,
      storageSucceeded,
      stage: storageSucceeded ? 'insert' : activeStage,
      videoUrl: finalVideoUrl,
      coverUrl: finalCoverUrl,
      error: formattedErr,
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
  if (!supabase || !sound.audioUrl || isMissingTableCached('sounds')) return false;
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
    if (isMissingTableError(error)) {
      markTableMissing('sounds');
      return false;
    }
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
  if (!supabase || isMissingTableCached('sounds')) return [];
  try {
    const { data, error } = await supabase
      .from('sounds')
      .select('id, user_id, title, artist, audio_url, duration_sec, category, created_at')
      .order('created_at', { ascending: false })
      .limit(limitCount);

    if (error) {
      if (isMissingTableError(error)) markTableMissing('sounds');
      return [];
    }
    if (!Array.isArray(data)) return [];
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

export async function fetchSoundFavouritesFromSupabase(userId: string): Promise<string[] | null> {
  if (!supabase || !userId || isMissingTableCached('sound_favourites')) return null;
  try {
    const { data, error } = await supabase
      .from('sound_favourites')
      .select('sound_id')
      .eq('user_id', userId);
    if (error) {
      if (isMissingTableError(error)) markTableMissing('sound_favourites');
      return null;
    }
    if (!Array.isArray(data)) return null;
    return data.map((r: { sound_id?: string }) => r.sound_id || '').filter(Boolean);
  } catch {
    return null;
  }
}

export async function toggleSoundFavouriteInSupabase(
  userId: string,
  soundId: string,
  remove: boolean
): Promise<void> {
  if (!supabase || !userId || !soundId || isMissingTableCached('sound_favourites')) return;
  try {
    const res = remove
      ? await supabase.from('sound_favourites').delete().eq('user_id', userId).eq('sound_id', soundId)
      : await supabase.from('sound_favourites').upsert({ user_id: userId, sound_id: soundId }, { onConflict: 'user_id,sound_id' });
    if (isMissingTableError(res.error)) {
      markTableMissing('sound_favourites');
    }
  } catch {
    // Fallback remains in localStorage
  }
}

function mapSupabaseVideoRows(
  data: SupabaseVideoRow[],
  soundById: Map<string, SoundTrack>,
  soundByName: Map<string, SoundTrack>,
  likedVideoIds?: Set<string>,
  globalLikeCounts?: Map<string, number>,
  commentCounts?: Map<string, number>,
  likesTableAvailable = false
): VideoPost[] {
  const seenIds = new Set<string>();
  return data
    .filter((row) => {
      const resolvedUrl = (row?.secure_url || row?.video_url || '').trim();
      if (
        !row?.id ||
        !resolvedUrl ||
        row.id.startsWith('vid-test-') ||
        row.user_id === 'user-demo' ||
        /res\.cloudinary\.com\/test\.mp4/i.test(resolvedUrl) ||
        resolvedUrl.startsWith('blob:') ||
        resolvedUrl.startsWith('data:') ||
        /^https?:\/\/(example\.com|localhost|127\.0\.0\.1)/i.test(resolvedUrl) ||
        seenIds.has(row.id)
      ) {
        return false;
      }
      seenIds.add(row.id);
      return true;
    })
    .map((row) => {
      const resolvedUrl = ensureHttpsMediaUrl((row.secure_url || row.video_url || '').trim());
      let tags: string[] = ['#spark'];
      if (Array.isArray(row.hashtags)) {
        tags = row.hashtags;
      } else if (typeof row.hashtags === 'string' && row.hashtags.trim()) {
        tags = row.hashtags.split(/\s+/).filter(Boolean);
      }

      const isImg = isImageMediaUrl(resolvedUrl);
      const musicLabel = (row.music || 'No music').trim();
      const matchedSound =
        (row.sound_id ? soundById.get(row.sound_id) : undefined) ||
        soundByName.get(musicLabel.toLowerCase()) ||
        soundByName.get(musicLabel.split(' - ')[0].trim().toLowerCase());

      const resolvedTitle =
        (row.title && row.title.trim()) ||
        (row.caption && row.caption.trim().slice(0, 60)) ||
        'SPARK Video';
      const rawThumb =
        (row.thumbnail_url && row.thumbnail_url.trim()) ||
        (row.cover_url && row.cover_url.trim()) ||
        (!isImg ? getCloudinaryVideoPosterUrl(resolvedUrl) || undefined : undefined);
      const resolvedThumb = rawThumb ? ensureHttpsMediaUrl(rawThumb) : undefined;
      const isLikedByViewer = Boolean(likedVideoIds && likedVideoIds.has(row.id));
      const rowLikes = Math.max(0, Number(row.likes ?? 0) || 0);
      const resolvedLikes = likesTableAvailable
        ? Math.max(0, globalLikeCounts?.get(row.id) ?? 0)
        : rowLikes;
      const resolvedCommentCount = commentCounts
        ? Math.max(0, commentCounts.get(row.id) ?? 0)
        : undefined;

      return {
        id: row.id,
        creatorId: row.user_id,
        ...(typeof row.country === 'string' && row.country.trim()
          ? { country: row.country.trim() as CountryCode }
          : {}),
        title: resolvedTitle,
        caption: (row.caption && row.caption.trim()) || resolvedTitle,
        hashtags: tags,
        category: 'Dance' as VideoCategory,
        mediaUrl: resolvedUrl,
        fallbackMediaUrl: getCloudinary480pFallbackUrl(resolvedUrl) || undefined,
        coverUrl: resolvedThumb,
        cloudinaryPublicId: row.public_id || undefined,
        durationSec: typeof row.duration === 'number' ? row.duration : undefined,
        videoWidth: typeof row.width === 'number' ? row.width : undefined,
        videoHeight: typeof row.height === 'number' ? row.height : undefined,
        isVideoFile: !isImg,
        likesCount: resolvedLikes,
        viewsCount: row.views ?? 0,
        likedByMe: isLikedByViewer,
        sharesCount: 0,
        comments: [],
        ...(typeof resolvedCommentCount === 'number' ? { commentCount: resolvedCommentCount } : {}),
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
  userId?: string,
  viewerUserId?: string | null
): Promise<{ videos: VideoPost[]; error: string | null }> {
  if (!supabase) return { videos: [], error: 'Supabase is not configured.' };
  try {
    // Run optional sounds lookup in parallel with a short timeout so a slow sounds table
    // never stalls or breaks the main video feed.
    const soundsPromise = new Promise<SoundTrack[]>((resolve) => {
      let done = false;
      const finish = (items: SoundTrack[]) => {
        if (done) return;
        done = true;
        resolve(items);
      };
      const timer = setTimeout(() => finish([]), 4000);
      fetchSoundsFromSupabase(60)
        .then((items) => {
          clearTimeout(timer);
          finish(Array.isArray(items) ? items : []);
        })
        .catch(() => {
          clearTimeout(timer);
          finish([]);
        });
    });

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

    // Query actual public.videos columns (including Cloudinary metadata and country when present)
    // and fall back cleanly if optional columns haven't been added yet.
    const buildSelectCols = (includeCountry: boolean, includeCloudMeta: boolean) =>
      [
        'id, user_id, video_url, caption, hashtags, music, cover_url, likes, views, created_at',
        ...(includeCountry ? ['country'] : []),
        ...(includeCloudMeta
          ? ['secure_url, public_id, thumbnail_url, duration, width, height']
          : []),
      ].join(', ');

    let useCountry = !isMissingColumnCached('videos.country');
    let useCloudMeta = !isMissingColumnCached('videos.cloudinary_meta');
    const [soundsRes, initialRes] = await Promise.all([
      soundsPromise,
      runSelect(buildSelectCols(useCountry, useCloudMeta)),
    ]);
    let res = initialRes;

    if (
      useCloudMeta &&
      res.error &&
      (isMissingColumnError(res.error, 'secure_url') ||
        isMissingColumnError(res.error, 'public_id') ||
        isMissingColumnError(res.error, 'thumbnail_url') ||
        isMissingColumnError(res.error, 'duration') ||
        isMissingColumnError(res.error, 'width') ||
        isMissingColumnError(res.error, 'height'))
    ) {
      markColumnMissing('videos.cloudinary_meta');
      useCloudMeta = false;
      res = await runSelect(buildSelectCols(useCountry, false));
    }

    if (useCountry && res.error && isMissingColumnError(res.error, 'country')) {
      markColumnMissing('videos.country');
      useCountry = false;
      res = await runSelect(buildSelectCols(false, useCloudMeta));
    }
    if (
      res.error &&
      (res.error.code === '42703' || (/column|schema cache|does not exist/i.test(res.error.message) && /(caption|cover_url)/i.test(res.error.message)))
    ) {
      res = await runSelect(
        isMissingColumnCached('videos.country')
          ? 'id, user_id, title, video_url, thumbnail_url, created_at'
          : 'id, user_id, title, video_url, thumbnail_url, country, created_at'
      );
      if (res.error && isMissingColumnError(res.error, 'country')) {
        markColumnMissing('videos.country');
        res = await runSelect('id, user_id, title, video_url, thumbnail_url, created_at');
      }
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

    const rows = res.data as unknown as SupabaseVideoRow[];
    const videoIds = rows.map((r) => String(r?.id || '')).filter(Boolean);
    const activeViewerId = (viewerUserId || '').trim();
    const likedVideoIds = new Set<string>();
    const globalLikeCounts = new Map<string, number>();
    const commentCounts = new Map<string, number>();
    let likesTableAvailable = false;
    let socialRpcApplied = false;

    if (videoIds.length > 0) {
      // Prefer atomic get_videos_with_social RPC when migrated (exact DB-counted like_count, comment_count, is_liked_by_me)
      if (!isMissingRpcCached('get_videos_with_social')) {
        try {
          const { data: rpcRows, error: rpcErr } = await supabase.rpc('get_videos_with_social', {
            p_limit: limitCount,
            p_user_id: userId || null,
          });
          if (rpcErr) {
            if (isMissingRpcError(rpcErr)) markRpcMissing('get_videos_with_social');
          } else if (Array.isArray(rpcRows)) {
            socialRpcApplied = true;
            likesTableAvailable = true;
            for (const rr of rpcRows as Array<{
              id?: string;
              like_count?: number | string;
              comment_count?: number | string;
              is_liked_by_me?: boolean;
            }>) {
              const vid = String(rr?.id || '').trim();
              if (!vid) continue;
              globalLikeCounts.set(vid, Math.max(0, Number(rr.like_count ?? 0) || 0));
              commentCounts.set(vid, Math.max(0, Number(rr.comment_count ?? 0) || 0));
              if (rr.is_liked_by_me) likedVideoIds.add(vid);
            }
          }
        } catch {
          // Fall through to direct table counts
        }
      }

      if (!socialRpcApplied) {
        const loadLikesFromTable = async (tableName: 'likes' | 'video_likes'): Promise<boolean> => {
          if (isMissingTableCached(tableName)) return false;
          try {
            const { data: likeRows, error: likeErr } = await supabase!
              .from(tableName)
              .select('video_id, user_id')
              .in('video_id', videoIds);
            if (likeErr) {
              if (isMissingTableError(likeErr)) markTableMissing(tableName);
              return false;
            }
            if (Array.isArray(likeRows)) {
              for (const lr of likeRows as Array<{ video_id?: string; user_id?: string }>) {
                const vid = String(lr?.video_id || '').trim();
                const luid = String(lr?.user_id || '').trim();
                if (!vid) continue;
                globalLikeCounts.set(vid, (globalLikeCounts.get(vid) || 0) + 1);
                if (activeViewerId && luid === activeViewerId) {
                  likedVideoIds.add(vid);
                }
              }
              return true;
            }
          } catch {
            // Non-blocking fallback
          }
          return false;
        };

        const loadCommentCountsFromTable = async (tableName: 'comments' | 'video_comments'): Promise<boolean> => {
          if (isMissingTableCached(tableName)) return false;
          try {
            let query = await supabase!
              .from(tableName)
              .select('video_id, is_deleted')
              .in('video_id', videoIds);
            if (query.error && isMissingColumnError(query.error, 'is_deleted')) {
              query = (await supabase!
                .from(tableName)
                .select('video_id')
                .in('video_id', videoIds)) as typeof query;
            }
            if (query.error) {
              if (isMissingTableError(query.error)) markTableMissing(tableName);
              return false;
            }
            if (Array.isArray(query.data)) {
              for (const cr of query.data as Array<{ video_id?: string; is_deleted?: boolean | null }>) {
                const vid = String(cr?.video_id || '').trim();
                if (!vid || cr.is_deleted === true) continue;
                commentCounts.set(vid, (commentCounts.get(vid) || 0) + 1);
              }
              return true;
            }
          } catch {
            // Non-blocking fallback
          }
          return false;
        };

        await Promise.all([
          (async () => {
            const loadedCanonical = await loadLikesFromTable('likes');
            if (loadedCanonical) {
              likesTableAvailable = true;
              return;
            }
            const loadedLegacy = await loadLikesFromTable('video_likes');
            if (loadedLegacy) {
              likesTableAvailable = true;
            }
          })(),
          (async () => {
            const loadedCanonical = await loadCommentCountsFromTable('comments');
            if (loadedCanonical) return;
            await loadCommentCountsFromTable('video_comments');
          })(),
        ]);

        if (
          !likesTableAvailable &&
          activeViewerId &&
          UUID_PATTERN.test(activeViewerId) &&
          !isMissingTableCached('video_watch_signals')
        ) {
          try {
            const { data: sigRows, error: sigErr } = await supabase!
              .from('video_watch_signals')
              .select('video_id')
              .eq('user_id', activeViewerId)
              .eq('liked', true)
              .in('video_id', videoIds);
            if (sigErr) {
              if (isMissingTableError(sigErr)) markTableMissing('video_watch_signals');
            } else if (Array.isArray(sigRows)) {
              for (const sr of sigRows as Array<{ video_id?: string }>) {
                if (sr?.video_id) likedVideoIds.add(String(sr.video_id));
              }
            }
          } catch {
            // Non-blocking fallback
          }
        }
      }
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
        rows,
        soundById,
        soundByName,
        likedVideoIds,
        globalLikeCounts,
        commentCounts,
        likesTableAvailable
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
  return fetchVideosFromSupabaseWithStatus(limitCount, userId, userId);
}

export async function toggleVideoLikeInSupabase(
  videoId: string,
  options?: {
    desiredLiked?: boolean;
    fallbackLikesCount?: number;
    creatorId?: string;
    category?: string;
    hashtags?: string[];
    soundId?: string;
  }
): Promise<{
  ok: boolean;
  liked?: boolean;
  likesCount?: number;
  transient?: boolean;
  missingSchema?: boolean;
  error?: string;
}> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  if (!videoId) return { ok: false, error: 'Missing video ID.' };

  let uid = '';
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    uid = sessionData?.session?.user?.id || '';
    if (!uid) {
      const { data: userData } = await supabase.auth.getUser();
      uid = userData?.user?.id || '';
    }
  } catch {
    // Ignore transient session lookup error
  }
  if (!uid) {
    return { ok: false, transient: true, error: 'Session unavailable.' };
  }

  let anySucceeded = false;
  let resolvedLiked = options?.desiredLiked;
  let resolvedLikesCount: number | undefined;
  let sawTransientError = false;
  let sawMissingSchema = false;

  // Tier 1: Atomic SECURITY DEFINER RPC (updates public.likes + counts from likes table + updates creator total_likes)
  if (!isMissingRpcCached('toggle_video_like')) {
    try {
      const rpcParams: Record<string, unknown> = { p_video_id: videoId };
      if (typeof options?.desiredLiked === 'boolean') {
        rpcParams.p_desired_liked = options.desiredLiked;
      }
      let { data, error } = await supabase.rpc('toggle_video_like', rpcParams);
      if (error && isMissingRpcError(error) && 'p_desired_liked' in rpcParams) {
        const retry = await supabase.rpc('toggle_video_like', { p_video_id: videoId });
        data = retry.data;
        error = retry.error;
      }
      if (!error && data) {
        const row = Array.isArray(data)
          ? (data[0] as { liked?: boolean; like_count?: number | string; likes_count?: number | string } | null)
          : (data as { liked?: boolean; like_count?: number | string; likes_count?: number | string } | null);
        if (row) {
          resolvedLiked = Boolean(row.liked);
          resolvedLikesCount = Math.max(0, Number(row.like_count ?? row.likes_count ?? 0) || 0);
          anySucceeded = true;
        }
      } else if (error) {
        if (isMissingRpcError(error)) {
          markRpcMissing('toggle_video_like');
          sawMissingSchema = true;
        } else if (isTransientFetchError(error)) {
          sawTransientError = true;
        }
      }
    } catch (err) {
      if (isTransientFetchError(err)) sawTransientError = true;
    }
  } else {
    sawMissingSchema = true;
  }

  // Tier 2: Direct insert/delete on public.likes (fallback public.video_likes) + exact COUNT(*) from table
  if (!anySucceeded) {
    const likeTables: Array<'likes' | 'video_likes'> = ['likes', 'video_likes'];
    for (const tableName of likeTables) {
      if (isMissingTableCached(tableName)) {
        sawMissingSchema = true;
        continue;
      }
      try {
        const wantLiked = Boolean(options?.desiredLiked ?? true);
        const writeRes = wantLiked
          ? await supabase
              .from(tableName)
              .upsert({ user_id: uid, video_id: videoId }, { onConflict: 'user_id,video_id' })
          : await supabase
              .from(tableName)
              .delete()
              .eq('user_id', uid)
              .eq('video_id', videoId);
        if (writeRes.error) {
          if (isMissingTableError(writeRes.error)) {
            markTableMissing(tableName);
            sawMissingSchema = true;
          } else if (isTransientFetchError(writeRes.error)) {
            sawTransientError = true;
          }
          continue;
        }
        anySucceeded = true;
        resolvedLiked = wantLiked;
        const { count } = await supabase
          .from(tableName)
          .select('user_id', { count: 'exact', head: true })
          .eq('video_id', videoId);
        if (typeof count === 'number') {
          resolvedLikesCount = Math.max(0, count);
          // Best-effort sync cached videos.likes column
          void supabase
            .from('videos')
            .update({ likes: resolvedLikesCount })
            .eq('id', videoId);
        }
        break;
      } catch (err) {
        if (isTransientFetchError(err)) sawTransientError = true;
      }
    }
  }

  // Tier 3: Best-effort direct column sync on public.videos only if no likes table is available yet
  if (!anySucceeded && typeof options?.fallbackLikesCount === 'number' && !sawMissingSchema) {
    try {
      const { error: updErr } = await supabase
        .from('videos')
        .update({ likes: Math.max(0, Math.round(options.fallbackLikesCount)) })
        .eq('id', videoId);
      if (!updErr) {
        anySucceeded = true;
        resolvedLikesCount = Math.max(0, Math.round(options.fallbackLikesCount));
      } else if (isTransientFetchError(updErr)) {
        sawTransientError = true;
      }
    } catch (err) {
      if (isTransientFetchError(err)) sawTransientError = true;
    }
  }

  // Tier 4: Per-user watch signal fallback only when canonical likes tables are unavailable
  if (
    !anySucceeded &&
    typeof options?.desiredLiked === 'boolean' &&
    UUID_PATTERN.test(uid) &&
    !isMissingTableCached('video_watch_signals')
  ) {
    try {
      const { error: sigErr } = await supabase.from('video_watch_signals').upsert({
        user_id: uid,
        video_id: videoId,
        creator_id: options.creatorId || '',
        category: options.category || 'Entertainment',
        hashtags: options.hashtags || [],
        sound_id: options.soundId || null,
        liked: options.desiredLiked,
        last_watched_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      });
      if (sigErr) {
        if (isMissingTableError(sigErr)) markTableMissing('video_watch_signals');
        else if (isTransientFetchError(sigErr)) sawTransientError = true;
      } else {
        anySucceeded = true;
      }
    } catch (err) {
      if (isTransientFetchError(err)) sawTransientError = true;
    }
  }

  if (anySucceeded) {
    return {
      ok: true,
      liked: resolvedLiked,
      ...(typeof resolvedLikesCount === 'number' ? { likesCount: resolvedLikesCount } : {}),
    };
  }
  return {
    ok: false,
    transient: sawTransientError,
    missingSchema: sawMissingSchema && !sawTransientError,
    error: sawTransientError
      ? 'Could not sync like yet; queued for retry.'
      : 'Likes database table is not set up yet.',
  };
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
          name: typeof u.name === 'string' && u.name.trim() ? u.name : seedMatch?.name ?? 'SPARK User',
          handle:
            typeof u.handle === 'string' && u.handle.trim()
              ? u.handle
              : seedMatch?.handle ?? '@sparkuser',
          bio: typeof u.bio === 'string' ? u.bio : seedMatch?.bio ?? '',
          skills: Array.isArray(u.skills)
            ? u.skills.filter((s): s is string => typeof s === 'string')
            : seedMatch?.skills ?? [],
          followersCount:
            typeof u.followersCount === 'number' && Number.isFinite(u.followersCount)
              ? u.followersCount
              : seedMatch?.followersCount ?? 0,
          followingIds: Array.isArray(u.followingIds)
            ? u.followingIds.filter((id): id is string => typeof id === 'string')
            : [],
          blockedUserIds: Array.isArray(u.blockedUserIds)
            ? u.blockedUserIds.filter((id): id is string => typeof id === 'string')
            : [],
          coins: 0,
          earnedCoins: 0,
          totalCoinsGifted: 0,
          country: u.country || 'Uganda',
          savedVideoIds: Array.isArray(u.savedVideoIds)
            ? u.savedVideoIds.filter((id): id is string => typeof id === 'string')
            : [],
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
        isHidden: Boolean(v.isHidden),
        repostedByIds: Array.isArray(v.repostedByIds) ? v.repostedByIds : [],
      }));

    const normalizedLiveStreams = Array.isArray(parsed.liveStreams)
      ? parsed.liveStreams.map((l) => ({
          ...l,
          viewersCount:
            typeof l.viewersCount === 'number' && Number.isFinite(l.viewersCount)
              ? l.viewersCount
              : 0,
          comments: Array.isArray(l.comments) ? l.comments : [],
          pinnedComment: l.pinnedComment ?? null,
          guests: Array.isArray(l.guests) ? l.guests : [],
        }))
      : INITIAL_APP_STATE.liveStreams;

    return {
      ...INITIAL_APP_STATE,
      ...parsed,
      currentUserId:
        parsed.currentUserId === 'user-demo' ? null : parsed.currentUserId,
      adminEmail: parsed.adminEmail ?? null,
      dataSaver: getSavedDataSaverChoice() ?? parsed.dataSaver ?? false,
      tapToPlayVideos: Boolean(parsed.tapToPlayVideos),
      users: normalizedUsers,
      videos: normalizedVideos,
      stories: [],
      liveStreams: normalizedLiveStreams,
      chats: Array.isArray(parsed.chats) ? parsed.chats : INITIAL_APP_STATE.chats,
      notifications: Array.isArray(parsed.notifications)
        ? parsed.notifications
        : INITIAL_APP_STATE.notifications,
      giftTransactions: Array.isArray(parsed.giftTransactions)
        ? parsed.giftTransactions
        : INITIAL_APP_STATE.giftTransactions,
      coinPurchases: Array.isArray(parsed.coinPurchases)
        ? parsed.coinPurchases
        : INITIAL_APP_STATE.coinPurchases,
      uploadedSounds: Array.isArray(parsed.uploadedSounds)
        ? parsed.uploadedSounds
        : [],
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
    const sanitizedState: AppState = {
      ...state,
      stories: [],
      users: state.users.map((u) => ({
        ...u,
        coins: 0,
        earnedCoins: 0,
        totalCoinsGifted: 0,
      })),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizedState));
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
    coins: 0,
    earnedCoins: 0,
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
    return { nextState: state, error: 'Account not found for that phone number. Please sign up first.' };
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
  const rawEmail = (authUser.email || '').trim();
  const visibleEmail = stripSyntheticPhoneEmail(rawEmail);
  const rawPhone =
    (typeof meta.phone === 'string' && meta.phone.trim()) ||
    authUser.phone ||
    syntheticEmailToPhone(rawEmail) ||
    '';
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (visibleEmail ? visibleEmail.split('@')[0] : rawPhone || 'User');
  const role: UserRole = meta.role === 'hirer' ? 'hirer' : 'creator';
  const country: CountryCode =
    typeof meta.country === 'string' && meta.country.trim()
      ? (meta.country as CountryCode)
      : fallbackCountry;
  const metaAvatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    '';
  const isGoogleMetaAvatar =
    metaAvatar.toLowerCase().includes('googleusercontent.com') ||
    metaAvatar.toLowerCase().includes('ggpht.com');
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
    email: visibleEmail,
    role,
    country,
    // Always let public.profiles.avatar_url be the source of truth; never seed Google photos
    avatar: role === 'hirer' || isGoogleMetaAvatar ? '' : metaAvatar,
    bio:
      role === 'creator'
        ? 'New creator on SPARK. Available for bookings and collaborations!'
        : 'Looking to discover and do BUSINESS with talented creators on SPARK.',
    skills: role === 'creator' ? ['Video Content', 'Collaborations'] : ['Talent Scouting'],
    rating: 0,
    reviewsCount: 0,
    verifiedJobsCount: 0,
    followersCount: 0,
    followingIds: [],
    savedVideoIds: [],
    blockedUserIds: [],
    coins: 0,
    earnedCoins: 0,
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
    notificationPrefs:
      typeof meta.allow_spark_notifications === 'boolean'
        ? {
            masterEnabled: meta.allow_spark_notifications,
            likes: true,
            comments: true,
            followers: true,
            enquiries: true,
            messages: true,
            gifts: true,
            live: true,
            payments: true,
            milestones: true,
          }
        : undefined,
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
      emailRedirectTo: getAuthRedirectUrl(),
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

export async function verifySupabaseEmailOtp(payload: {
  email: string;
  token: string;
  type?: 'email' | 'magiclink' | 'signup';
}): Promise<{ ok: boolean; session: Session | null; user: SupabaseAuthUser | null; error?: string }> {
  if (!supabase) {
    return { ok: false, session: null, user: null, error: 'Supabase Auth is not configured.' };
  }
  const cleanEmail = payload.email.trim();
  const cleanToken = payload.token.trim().replace(/\s+/g, '');
  if (!cleanEmail || !cleanToken) {
    return { ok: false, session: null, user: null, error: 'Email and verification code are required.' };
  }
  const { data, error } = await supabase.auth.verifyOtp({
    email: cleanEmail,
    token: cleanToken,
    type: payload.type || 'email',
  });
  if (error) {
    return { ok: false, session: null, user: null, error: error.message };
  }
  return { ok: true, session: data.session, user: data.user };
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

    if (!isNativeCapacitor()) {
      try {
        const headers: Record<string, string> = {
          'Content-Type': uploadBody.type || 'image/jpeg',
          'x-file-name': fileName,
        };
        if (supabase) {
          const { data: sess } = await supabase.auth.getSession();
          if (sess?.session?.access_token) {
            headers.Authorization = `Bearer ${sess.session.access_token}`;
          }
        }
        const serverRes = await fetch('/api/images/upload', {
          method: 'POST',
          headers,
          body: uploadBody,
        });
        if (serverRes.ok) {
          const json = (await serverRes.json()) as { url?: string };
          if (json?.url) return json.url;
        }
      } catch {
        // Fall back to Supabase Storage when server route is unavailable
      }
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

  const cleanAvatarUrl = (payload.avatarUrl || '').trim();
  const isGoogleAvatar =
    cleanAvatarUrl.toLowerCase().includes('googleusercontent.com') ||
    cleanAvatarUrl.toLowerCase().includes('ggpht.com');
  const safeExplicitAvatar =
    cleanAvatarUrl && !isGoogleAvatar ? cleanAvatarUrl : '';
  const safeAuthMetaAvatar =
    safeExplicitAvatar && !safeExplicitAvatar.startsWith('data:')
      ? safeExplicitAvatar
      : '';

  const { data, error } = await supabase.auth.updateUser({
    data: {
      name: cleanName,
      full_name: cleanName,
      country: payload.country.trim(),
      phone: payload.phone.trim(),
      role: payload.role || 'creator',
      handle: `@${slug}`,
      ...(safeAuthMetaAvatar ? { avatar_url: safeAuthMetaAvatar } : {}),
    },
  });

  if (error) {
    return { user: null, error: error.message };
  }

  // Best-effort sync into public.profiles without ever overwriting avatar_url with null or Google photo
  const uid = data.user?.id;
  if (uid) {
    try {
      const cleanCountry = (payload.country || 'Uganda').trim() || 'Uganda';
      const profilePatch: Record<string, unknown> = {
        id: uid,
        account_name: cleanName,
        ...(!isMissingColumnCached('profiles.country') ? { country: cleanCountry } : {}),
      };
      if (safeExplicitAvatar) {
        profilePatch.avatar_url = safeExplicitAvatar;
      }
      let upsertRes = await supabase
        .from('profiles')
        .upsert(profilePatch, { onConflict: 'id' });
      if (upsertRes.error && isMissingColumnError(upsertRes.error, 'country')) {
        markColumnMissing('profiles.country');
        const { country: _dropped, ...patchNoCountry } = profilePatch;
        upsertRes = await supabase
          .from('profiles')
          .upsert(patchNoCountry, { onConflict: 'id' });
      }
    } catch {
      // Ignore cleanly if public.profiles table is not provisioned
    }
  }

  return { user: data.user };
}

function isTransientSupabaseAuthError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; status?: number };
  const msg = String(e.message || '');
  const status = typeof e.status === 'number' ? e.status : undefined;
  return (
    e.name === 'AuthRetryableFetchError' ||
    status === 0 ||
    status === 408 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /failed to fetch|networkerror|fetch failed|load failed|err_network|timeout|timed out/i.test(msg)
  );
}

export async function signUpWithSupabaseEmail(payload: {
  email: string;
  password: string;
  name: string;
  phone?: string;
  role: UserRole;
  country: CountryCode;
  identifierKind?: 'phone' | 'email';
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

  const identifierKind =
    payload.identifierKind ||
    (isSyntheticPhoneEmail(payload.email) ? 'phone' : 'email');

  const cleanName = payload.name.trim();
  const slug =
    cleanName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 18) || 'user';

  const maxAttempts = 3;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const redirectUrl = identifierKind === 'phone' ? undefined : getAuthRedirectUrl();
      const { data, error } = await supabase.auth.signUp({
        email: payload.email.trim(),
        password: payload.password,
        options: {
          ...(redirectUrl ? { emailRedirectTo: redirectUrl } : {}),
          data: {
            name: cleanName,
            full_name: cleanName,
            phone: (payload.phone || '').trim(),
            role: payload.role,
            country: payload.country,
            handle: `@${slug}`,
          },
        },
      });

      if (error) {
        if (isTransientSupabaseAuthError(error) && attempt < maxAttempts) {
          lastError = error;
          await new Promise((resolve) => setTimeout(resolve, attempt * 750));
          continue;
        }
        return {
          user: null,
          session: null,
          needsEmailConfirmation: false,
          error: mapSupabaseAuthErrorMessage(error, {
            mode: 'signup',
            identifierKind,
          }),
        };
      }

      // Supabase returns empty identities when an account already exists with email confirmation enabled
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return {
          user: null,
          session: null,
          needsEmailConfirmation: false,
          error: mapSupabaseAuthErrorMessage(
            { code: 'user_already_exists', message: 'User already registered' },
            { mode: 'signup', identifierKind }
          ),
        };
      }

      return {
        user: data.user,
        session: data.session,
        needsEmailConfirmation: Boolean(data.user && !data.session),
      };
    } catch (err) {
      lastError = err;
      if (isTransientSupabaseAuthError(err) && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 750));
        continue;
      }
      console.error('[SPARK Phone Sign-Up Error]', err);
      return {
        user: null,
        session: null,
        needsEmailConfirmation: false,
        error: mapSupabaseAuthErrorMessage(err, {
          mode: 'signup',
          identifierKind,
        }),
      };
    }
  }

  return {
    user: null,
    session: null,
    needsEmailConfirmation: false,
    error: mapSupabaseAuthErrorMessage(lastError, {
      mode: 'signup',
      identifierKind,
    }),
  };
}

export async function signInWithSupabaseEmail(payload: {
  email: string;
  password: string;
  identifierKind?: 'phone' | 'email';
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

  const identifierKind =
    payload.identifierKind ||
    (isSyntheticPhoneEmail(payload.email) ? 'phone' : 'email');

  const maxAttempts = 3;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: payload.email.trim(),
        password: payload.password,
      });

      if (error) {
        if (isTransientSupabaseAuthError(error) && attempt < maxAttempts) {
          lastError = error;
          await new Promise((resolve) => setTimeout(resolve, attempt * 750));
          continue;
        }
        return {
          user: null,
          session: null,
          error: mapSupabaseAuthErrorMessage(error, {
            mode: 'login',
            identifierKind,
          }),
        };
      }

      return {
        user: data.user,
        session: data.session,
      };
    } catch (err) {
      lastError = err;
      if (isTransientSupabaseAuthError(err) && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, attempt * 750));
        continue;
      }
      console.error('[SPARK Phone Login Error]', err);
      return {
        user: null,
        session: null,
        error: mapSupabaseAuthErrorMessage(err, {
          mode: 'login',
          identifierKind,
        }),
      };
    }
  }

  return {
    user: null,
    session: null,
    error: mapSupabaseAuthErrorMessage(lastError, {
      mode: 'login',
      identifierKind,
    }),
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
    if (data.session) {
      void persistPermanentSession({
        hasSignedUp: true,
        session: data.session,
      });
    }
    return data.session;
  } catch {
    return null;
  }
}

export async function silentlyRefreshSupabaseSession(
  fallbackRefreshToken?: string | null
): Promise<{ session: Session | null; transientFailure: boolean }> {
  if (!supabase) return { session: null, transientFailure: false };
  try {
    const current = await getSupabaseAuthSession();
    const nowSec = Math.floor(Date.now() / 1000);
    if (current && (!current.expires_at || current.expires_at - nowSec > 90)) {
      return { session: current, transientFailure: false };
    }

    const refreshArg =
      fallbackRefreshToken && !current?.refresh_token
        ? { refresh_token: fallbackRefreshToken }
        : undefined;
    const { data, error } = await supabase.auth.refreshSession(refreshArg);
    if (data?.session) {
      void persistPermanentSession({
        hasSignedUp: true,
        session: data.session,
      });
      return { session: data.session, transientFailure: false };
    }
    if (error) {
      const msg = String(error.message || '').toLowerCase();
      const isNetworkOrTransient =
        !error.status ||
        error.status >= 500 ||
        error.status === 429 ||
        /fetch|network|timeout|aborted|load failed/i.test(msg);
      return { session: current, transientFailure: isNetworkOrTransient };
    }
    return { session: current, transientFailure: false };
  } catch {
    return { session: null, transientFailure: true };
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
  if (!supabase || isMissingTableCached('video_watch_signals')) return;
  try {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user?.id;
    if (!uid || !UUID_PATTERN.test(uid)) return;

    const { error } = await supabase.from('video_watch_signals').upsert({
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
    if (isMissingTableError(error)) {
      markTableMissing('video_watch_signals');
    }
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
    const metaAllow = (sessData.session.user.user_metadata || {}).allow_spark_notifications;
    let masterEnabled = metaAllow !== false;

    // Prefer profiles.notifications_enabled as the authoritative backend flag
    try {
      const { data: profileRow, error: profileErr } = await supabase
        .from('profiles')
        .select('notifications_enabled')
        .eq('id', userId)
        .maybeSingle();
      if (
        !profileErr &&
        profileRow &&
        typeof (profileRow as { notifications_enabled?: unknown }).notifications_enabled === 'boolean'
      ) {
        masterEnabled = Boolean(
          (profileRow as { notifications_enabled: boolean }).notifications_enabled
        );
      }
    } catch {
      // Fall back to auth user metadata if column isn't reachable
    }

    const { data, error } = await supabase
      .from('notification_preferences')
      .select('likes, comments, followers, enquiries, messages, gifts, live, payments, milestones')
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !data) {
      return {
        masterEnabled,
        likes: true,
        comments: true,
        followers: true,
        enquiries: true,
        messages: true,
        gifts: true,
        live: true,
        payments: true,
        milestones: true,
      };
    }
    const row = data as Partial<NotificationPreferences>;
    return {
      masterEnabled,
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

    if (typeof prefs.masterEnabled === 'boolean') {
      const { error: authErr } = await supabase.auth.updateUser({
        data: { allow_spark_notifications: prefs.masterEnabled },
      });
      if (authErr) return { ok: false, error: formatSupabaseError(authErr) };

      const { error: profileErr } = await supabase
        .from('profiles')
        .update({
          notifications_enabled: prefs.masterEnabled,
        })
        .eq('id', userId);
      if (profileErr) {
        return { ok: false, error: formatSupabaseError(profileErr) };
      }
    }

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
    if (error) return { ok: false, error: formatSupabaseError(error) };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save notification preferences.',
    };
  }
}

export async function savePushSubscriptionToSupabase(payload: {
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const userId = payload.userId.trim();
  const endpoint = payload.endpoint.trim();
  const p256dh = payload.p256dh.trim();
  const auth = payload.auth.trim();
  if (!userId || !endpoint || !p256dh || !auth) {
    return { ok: false, error: 'Missing required push subscription fields.' };
  }
  try {
    const { error } = await supabase.from('push_subscriptions').upsert(
      {
        user_id: userId,
        endpoint,
        p256dh,
        auth,
        user_agent: (payload.userAgent || '').slice(0, 500),
      },
      { onConflict: 'endpoint' }
    );
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to save push subscription in Supabase.',
    };
  }
}

export async function deletePushSubscriptionFromSupabase(
  userId: string,
  endpoint?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  if (!userId) return { ok: false, error: 'Missing user ID.' };
  try {
    let query = supabase.from('push_subscriptions').delete().eq('user_id', userId);
    if (endpoint && endpoint.trim()) {
      query = query.eq('endpoint', endpoint.trim());
    }
    const { error } = await query;
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete push subscription from Supabase.',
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
  earnedCoins: number;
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
    let resolvedUserId = (userId || '').trim();
    if (!resolvedUserId) {
      const { data: sessionData } = await supabase.auth.getSession();
      resolvedUserId = sessionData?.session?.user?.id || '';
    }
    if (!resolvedUserId) {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError) {
        return { wallet: null, error: formatSupabaseError(authError) };
      }
      resolvedUserId = authData?.user?.id || '';
    }
    if (!resolvedUserId) {
      return { wallet: null, error: 'Please sign in to view your coin balance.' };
    }

    const { data, error } = await supabase
      .from('user_wallets')
      .select('user_id, coins, earned_coins, total_coins_gifted')
      .eq('user_id', resolvedUserId)
      .maybeSingle();

    if (error) {
      return { wallet: null, error: formatSupabaseError(error) };
    }

    if (!data) {
      return {
        wallet: {
          coins: 0,
          earnedCoins: 0,
          totalCoinsGifted: 0,
        },
        error: null,
      };
    }

    return {
      wallet: {
        coins: Number((data as { coins?: number }).coins ?? 0),
        earnedCoins: Number((data as { earned_coins?: number }).earned_coins ?? 0),
        totalCoinsGifted: Number((data as { total_coins_gifted?: number }).total_coins_gifted ?? 0),
      },
      error: null,
    };
  } catch (err) {
    return {
      wallet: null,
      error: err instanceof Error ? err.message : 'Unable to load coin balance right now.',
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
  newEarnedCoins?: number;
  totalCoinsGifted?: number;
  gift?: SupabaseGiftRow;
  error?: string;
}> {
  if (!supabase) {
    return { ok: false, error: 'Gift could not be sent right now.' };
  }
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    const senderId = authData?.user?.id || '';
    if (authError || !senderId) {
      return {
        ok: false,
        error: authError
          ? formatSupabaseError(authError)
          : 'Please log in before sending a gift.',
      };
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

    const row = (Array.isArray(data) ? data[0] : data) as
      | {
          ok?: boolean;
          error?: string;
          new_coins?: number;
          new_earned_coins?: number;
          new_total_gifted?: number;
          gift_id?: string;
        }
      | null
      | undefined;

    if (row && typeof row === 'object' && (row.ok === false || row.error)) {
      return {
        ok: false,
        error: String(row.error || 'send_spark_gift failed.'),
      };
    }

    const hasNewCoins =
      row !== null &&
      row !== undefined &&
      typeof row === 'object' &&
      row.new_coins !== undefined &&
      row.new_coins !== null &&
      Number.isFinite(Number(row.new_coins));
    const hasNewEarnedCoins =
      row !== null &&
      row !== undefined &&
      typeof row === 'object' &&
      row.new_earned_coins !== undefined &&
      row.new_earned_coins !== null &&
      Number.isFinite(Number(row.new_earned_coins));
    const hasTotalGifted =
      row !== null &&
      row !== undefined &&
      typeof row === 'object' &&
      row.new_total_gifted !== undefined &&
      row.new_total_gifted !== null &&
      Number.isFinite(Number(row.new_total_gifted));

    let newCoins = hasNewCoins ? Number(row!.new_coins) : undefined;
    let newEarnedCoins = hasNewEarnedCoins ? Number(row!.new_earned_coins) : undefined;
    let totalCoinsGifted = hasTotalGifted ? Number(row!.new_total_gifted) : undefined;

    // Always verify against user_wallets if the RPC did not return explicit balance columns
    if (newCoins === undefined || newEarnedCoins === undefined || totalCoinsGifted === undefined) {
      const refreshed = await fetchUserWalletFromSupabase(senderId);
      if (refreshed.wallet) {
        if (newCoins === undefined) newCoins = refreshed.wallet.coins;
        if (newEarnedCoins === undefined) newEarnedCoins = refreshed.wallet.earnedCoins;
        if (totalCoinsGifted === undefined) totalCoinsGifted = refreshed.wallet.totalCoinsGifted;
      }
    }

    const giftId = String(
      (row && typeof row === 'object' ? row.gift_id : undefined) ||
        `gift-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    );

    return {
      ok: true,
      newCoins,
      newEarnedCoins,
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
      error: err instanceof Error ? err.message : 'Unable to send gift right now.',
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
  let isSubscribed = false;
  const pendingMsgs: LiveChatBroadcastPayload[] = [];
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
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        isSubscribed = true;
        while (pendingMsgs.length > 0) {
          const queued = pendingMsgs.shift();
          if (queued) {
            void channel.send({
              type: 'broadcast',
              event: 'live_chat_message',
              payload: queued,
            });
          }
        }
      }
    });

  return {
    send: async (msg: LiveChatBroadcastPayload) => {
      if (!isSubscribed) {
        pendingMsgs.push(msg);
        return;
      }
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
      isSubscribed = false;
      pendingMsgs.length = 0;
      void client.removeChannel(channel);
    },
  };
}

export interface LiveRtcSignalPayload {
  kind: 'join' | 'offer' | 'answer' | 'ice';
  liveId: string;
  fromClientId: string;
  fromUserId: string;
  targetClientId?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

export function subscribeToLiveRtcSignaling(
  liveId: string,
  localClientId: string,
  onSignal: (signal: LiveRtcSignalPayload) => void
): {
  send: (signal: Omit<LiveRtcSignalPayload, 'liveId' | 'fromClientId'>) => Promise<void>;
  unsubscribe: () => void;
} {
  if (!supabase || !liveId) {
    return {
      send: async () => {},
      unsubscribe: () => {},
    };
  }

  const client = supabase;
  let isSubscribed = false;
  const pendingSignals: LiveRtcSignalPayload[] = [];

  const channel = client
    .channel(`spark-live-rtc-${liveId}`, {
      config: { broadcast: { self: false } },
    })
    .on('broadcast', { event: 'rtc_signal' }, (payload) => {
      const msg = (payload as { payload?: LiveRtcSignalPayload } | null)?.payload;
      if (!msg || msg.liveId !== liveId || msg.fromClientId === localClientId) return;
      if (msg.targetClientId && msg.targetClientId !== localClientId) return;
      onSignal(msg);
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        isSubscribed = true;
        while (pendingSignals.length > 0) {
          const queued = pendingSignals.shift();
          if (queued) {
            void channel.send({
              type: 'broadcast',
              event: 'rtc_signal',
              payload: queued,
            });
          }
        }
      }
    });

  return {
    send: async (signal) => {
      const fullPayload: LiveRtcSignalPayload = {
        ...signal,
        liveId,
        fromClientId: localClientId,
      };
      if (!isSubscribed) {
        if (pendingSignals.length < 32) {
          pendingSignals.push(fullPayload);
        }
        return;
      }
      try {
        await channel.send({
          type: 'broadcast',
          event: 'rtc_signal',
          payload: fullPayload,
        });
      } catch {
        // Best-effort broadcast
      }
    },
    unsubscribe: () => {
      isSubscribed = false;
      pendingSignals.length = 0;
      void client.removeChannel(channel);
    },
  };
}

export interface LiveRoomBroadcastPayload {
  action: 'start' | 'update' | 'end';
  stream?: LiveStream;
  liveId?: string;
}

let sharedLiveRoomPubChannel: RealtimeChannel | null = null;
let sharedLiveRoomPubReady: Promise<void> | null = null;

function ensureLiveRoomPubChannel(): Promise<RealtimeChannel | null> {
  if (!supabase) return Promise.resolve(null);
  if (sharedLiveRoomPubChannel && sharedLiveRoomPubReady) {
    return sharedLiveRoomPubReady.then(() => sharedLiveRoomPubChannel);
  }
  const client = supabase;
  sharedLiveRoomPubChannel = client.channel('spark-live-rooms', {
    config: { broadcast: { self: false } },
  });
  sharedLiveRoomPubReady = new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => resolve(), 2500);
    sharedLiveRoomPubChannel!.subscribe((status) => {
      if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        window.clearTimeout(timer);
        resolve();
      }
    });
  });
  return sharedLiveRoomPubReady.then(() => sharedLiveRoomPubChannel);
}

export async function broadcastLiveRoomEvent(
  event: LiveRoomBroadcastPayload
): Promise<void> {
  if (!supabase) return;
  try {
    const channel = await ensureLiveRoomPubChannel();
    if (!channel) return;
    await channel.send({
      type: 'broadcast',
      event: 'live_room_event',
      payload: event,
    });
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

interface SupabaseProfileRow {
  id?: string;
  account_name?: string | null;
  name?: string | null;
  avatar_url?: string | null;
  country?: string | null;
  followers_count?: number | string | null;
  following_count?: number | string | null;
  total_likes?: number | string | null;
  is_verified?: boolean | null;
  verification_badge_color?: string | null;
  notifications_enabled?: boolean | null;
}

function mapSupabaseProfileRow(row: SupabaseProfileRow, fallbackId = ''): Partial<User> {
  const id = row.id || fallbackId;
  const rawName = (row.account_name ?? row.name ?? '').trim();
  const handleSlug =
    rawName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 16) || 'creator';
  const followersCount = Math.max(0, Number(row.followers_count ?? 0) || 0);
  const hasFollowingCount = row.following_count !== undefined && row.following_count !== null;
  const followingCount = hasFollowingCount ? Math.max(0, Number(row.following_count) || 0) : undefined;
  const hasTotalLikes = row.total_likes !== undefined && row.total_likes !== null;
  const totalLikes = hasTotalLikes ? Math.max(0, Number(row.total_likes) || 0) : undefined;
  const isVerified = Boolean(row.is_verified) || followersCount >= 1_000_000;
  const cleanCountry = typeof row.country === 'string' ? row.country.trim() : '';
  const cleanBadgeColor =
    typeof row.verification_badge_color === 'string' && row.verification_badge_color.trim()
      ? row.verification_badge_color.trim()
      : undefined;
  return {
    id,
    ...(rawName ? { name: rawName, handle: `@${handleSlug}` } : {}),
    ...('avatar_url' in row
      ? { avatar: typeof row.avatar_url === 'string' ? row.avatar_url.trim() : '' }
      : {}),
    ...(cleanCountry ? { country: cleanCountry as CountryCode } : {}),
    followersCount,
    ...(typeof followingCount === 'number' ? { followingCount } : {}),
    ...(typeof totalLikes === 'number' ? { totalLikes } : {}),
    isVerified,
    ...(cleanBadgeColor ? { verificationBadgeColor: cleanBadgeColor } : {}),
  };
}

function buildProfileSelectCols(): string {
  const cols = ['id', 'account_name', 'avatar_url', 'followers_count', 'is_verified', 'notifications_enabled'];
  if (!isMissingColumnCached('profiles.country')) cols.push('country');
  if (!isMissingColumnCached('profiles.social_meta')) {
    cols.push('following_count', 'total_likes', 'verification_badge_color');
  }
  return cols.join(', ');
}

export async function fetchProfileFromSupabase(
  userId: string
): Promise<Partial<User> | null> {
  if (!supabase || !userId) return null;
  try {
    let res: { data: unknown; error: { message?: string; code?: string; hint?: string; details?: string } | null } =
      await supabase
        .from('profiles')
        .select(buildProfileSelectCols())
        .eq('id', userId)
        .maybeSingle();
    if (
      res.error &&
      (isMissingColumnError(res.error, 'following_count') ||
        isMissingColumnError(res.error, 'total_likes') ||
        isMissingColumnError(res.error, 'verification_badge_color'))
    ) {
      markColumnMissing('profiles.social_meta');
      res = await supabase
        .from('profiles')
        .select(buildProfileSelectCols())
        .eq('id', userId)
        .maybeSingle();
    }
    if (res.error && isMissingColumnError(res.error, 'country')) {
      markColumnMissing('profiles.country');
      res = await supabase
        .from('profiles')
        .select(buildProfileSelectCols())
        .eq('id', userId)
        .maybeSingle();
    }
    if (res.error && /(followers_count|is_verified|notifications_enabled)/i.test(res.error.message || '')) {
      const minimalCols = isMissingColumnCached('profiles.country')
        ? 'id, account_name, avatar_url'
        : 'id, account_name, avatar_url, country';
      res = await supabase
        .from('profiles')
        .select(minimalCols)
        .eq('id', userId)
        .maybeSingle();
    }
    if (res.error || !res.data) return null;
    return mapSupabaseProfileRow(res.data as SupabaseProfileRow, userId);
  } catch {
    return null;
  }
}

export async function fetchAllProfilesFromSupabase(
  limitCount = 200
): Promise<{ profiles: Partial<User>[]; error: string | null }> {
  if (!supabase) return { profiles: [], error: 'Supabase is not configured.' };
  try {
    let rows: SupabaseProfileRow[] = [];
    let queryError: { message?: string; code?: string; hint?: string; details?: string } | null = null;
    let primaryRes: { data: unknown; error: { message?: string; code?: string; hint?: string; details?: string } | null } =
      await supabase
        .from('profiles')
        .select(buildProfileSelectCols())
        .order('followers_count', { ascending: false })
        .limit(limitCount);
    if (
      primaryRes.error &&
      (isMissingColumnError(primaryRes.error, 'following_count') ||
        isMissingColumnError(primaryRes.error, 'total_likes') ||
        isMissingColumnError(primaryRes.error, 'verification_badge_color'))
    ) {
      markColumnMissing('profiles.social_meta');
      primaryRes = await supabase
        .from('profiles')
        .select(buildProfileSelectCols())
        .order('followers_count', { ascending: false })
        .limit(limitCount);
    }
    if (primaryRes.error && isMissingColumnError(primaryRes.error, 'country')) {
      markColumnMissing('profiles.country');
      primaryRes = await supabase
        .from('profiles')
        .select(buildProfileSelectCols())
        .order('followers_count', { ascending: false })
        .limit(limitCount);
    }
    if (primaryRes.error && /(followers_count|is_verified|notifications_enabled)/i.test(primaryRes.error.message || '')) {
      const minimalCols = isMissingColumnCached('profiles.country')
        ? 'id, account_name, avatar_url'
        : 'id, account_name, avatar_url, country';
      const fallbackRes = await supabase
        .from('profiles')
        .select(minimalCols)
        .limit(limitCount);
      queryError = fallbackRes.error;
      rows = Array.isArray(fallbackRes.data) ? (fallbackRes.data as SupabaseProfileRow[]) : [];
    } else {
      queryError = primaryRes.error;
      rows = Array.isArray(primaryRes.data) ? (primaryRes.data as SupabaseProfileRow[]) : [];
    }
    if (queryError) {
      return { profiles: [], error: formatSupabaseError(queryError) };
    }

    // Reconcile exact followers_count & following_count straight from public.follows (fallback public.user_follows)
    const actualFollowersCounts = new Map<string, number>();
    const actualFollowingCounts = new Map<string, number>();
    let followsTableAvailable = false;

    for (const tableName of ['follows', 'user_follows'] as const) {
      if (isMissingTableCached(tableName)) continue;
      try {
        const { data: followRows, error: followErr } = await supabase
          .from(tableName)
          .select('follower_id, following_id')
          .limit(5000);
        if (followErr) {
          if (isMissingTableError(followErr)) markTableMissing(tableName);
          continue;
        }
        if (Array.isArray(followRows)) {
          followsTableAvailable = true;
          for (const fr of followRows as Array<{ follower_id?: string; following_id?: string }>) {
            const followerId = String(fr?.follower_id || '').trim();
            const targetId = String(fr?.following_id || '').trim();
            if (targetId) {
              actualFollowersCounts.set(targetId, (actualFollowersCounts.get(targetId) || 0) + 1);
            }
            if (followerId) {
              actualFollowingCounts.set(followerId, (actualFollowingCounts.get(followerId) || 0) + 1);
            }
          }
          break;
        }
      } catch {
        // Keep trying next table
      }
    }

    return {
      profiles: rows
        .filter((r) => Boolean(r?.id))
        .map((r) => {
          const mapped = mapSupabaseProfileRow(r);
          const id = mapped.id || '';
          const followersCount = followsTableAvailable
            ? actualFollowersCounts.get(id) || 0
            : mapped.followersCount ?? 0;
          const followingCount = followsTableAvailable
            ? actualFollowingCounts.get(id) || 0
            : mapped.followingCount;
          return {
            ...mapped,
            followersCount,
            ...(typeof followingCount === 'number' ? { followingCount } : {}),
            isVerified: Boolean(mapped.isVerified) || followersCount >= 1_000_000,
          };
        }),
      error: null,
    };
  } catch (err) {
    return {
      profiles: [],
      error: err instanceof Error ? err.message : 'Unable to load profiles from Supabase.',
    };
  }
}

export async function fetchCreatorSocialStatsFromSupabase(
  creatorId: string,
  viewerId?: string | null
): Promise<{
  followersCount: number;
  followingCount: number;
  totalLikes: number;
  isFollowingByMe: boolean;
  isVerified?: boolean;
  verificationBadgeColor?: string;
} | null> {
  if (!supabase || !creatorId) return null;

  // Prefer atomic get_profile_with_social RPC when migrated
  if (!isMissingRpcCached('get_profile_with_social')) {
    try {
      const { data, error } = await supabase.rpc('get_profile_with_social', {
        p_profile_id: creatorId,
      });
      if (error) {
        if (isMissingRpcError(error)) markRpcMissing('get_profile_with_social');
      } else if (data) {
        const row = Array.isArray(data)
          ? (data[0] as {
              followers_count?: number | string;
              following_count?: number | string;
              total_likes?: number | string;
              is_following_by_me?: boolean;
              is_verified?: boolean;
              verification_badge_color?: string | null;
            } | null)
          : (data as {
              followers_count?: number | string;
              following_count?: number | string;
              total_likes?: number | string;
              is_following_by_me?: boolean;
              is_verified?: boolean;
              verification_badge_color?: string | null;
            } | null);
        if (row) {
          const followersCount = Math.max(0, Number(row.followers_count ?? 0) || 0);
          return {
            followersCount,
            followingCount: Math.max(0, Number(row.following_count ?? 0) || 0),
            totalLikes: Math.max(0, Number(row.total_likes ?? 0) || 0),
            isFollowingByMe: Boolean(row.is_following_by_me),
            isVerified: Boolean(row.is_verified) || followersCount >= 1_000_000,
            ...(row.verification_badge_color && row.verification_badge_color.trim()
              ? { verificationBadgeColor: row.verification_badge_color.trim() }
              : {}),
          };
        }
      }
    } catch {
      // Fall through to direct table queries
    }
  }

  try {
    let followersCount = 0;
    let followingCount = 0;
    let isFollowingByMe = false;

    for (const tableName of ['follows', 'user_follows'] as const) {
      if (isMissingTableCached(tableName)) continue;
      const [followersRes, followingRes, myFollowRes] = await Promise.all([
        supabase
          .from(tableName)
          .select('follower_id', { count: 'exact', head: true })
          .eq('following_id', creatorId),
        supabase
          .from(tableName)
          .select('following_id', { count: 'exact', head: true })
          .eq('follower_id', creatorId),
        viewerId && viewerId !== creatorId
          ? supabase
              .from(tableName)
              .select('follower_id')
              .eq('follower_id', viewerId)
              .eq('following_id', creatorId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      if (followersRes.error && isMissingTableError(followersRes.error)) {
        markTableMissing(tableName);
        continue;
      }
      followersCount = typeof followersRes.count === 'number' ? Math.max(0, followersRes.count) : 0;
      followingCount = typeof followingRes.count === 'number' ? Math.max(0, followingRes.count) : 0;
      isFollowingByMe = Boolean(myFollowRes.data);
      break;
    }

    const { data: creatorVideos } = await supabase
      .from('videos')
      .select('id, likes')
      .eq('user_id', creatorId);
    const vRows = Array.isArray(creatorVideos)
      ? (creatorVideos as Array<{ id?: string; likes?: number | string | null }>)
      : [];
    const videoIds = vRows.map((v) => String(v?.id || '')).filter(Boolean);
    let totalLikes = vRows.reduce((sum, v) => sum + Math.max(0, Number(v?.likes ?? 0) || 0), 0);

    if (videoIds.length > 0) {
      for (const likeTbl of ['likes', 'video_likes'] as const) {
        if (isMissingTableCached(likeTbl)) continue;
        const { count, error } = await supabase
          .from(likeTbl)
          .select('user_id', { count: 'exact', head: true })
          .in('video_id', videoIds);
        if (error) {
          if (isMissingTableError(error)) markTableMissing(likeTbl);
          continue;
        }
        if (typeof count === 'number') {
          totalLikes = Math.max(0, count);
          break;
        }
      }
    }

    const profile = await fetchProfileFromSupabase(creatorId);
    return {
      followersCount,
      followingCount,
      totalLikes,
      isFollowingByMe,
      isVerified: Boolean(profile?.isVerified) || followersCount >= 1_000_000,
      ...(profile?.verificationBadgeColor
        ? { verificationBadgeColor: profile.verificationBadgeColor }
        : {}),
    };
  } catch {
    return null;
  }
}

export function subscribeToProfilesRealtime(
  onProfileUpdate: (profile: Partial<User>) => void
): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel = client
    .channel('spark-profiles-realtime')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'profiles' },
      (payload) => {
        const row = (payload.new || null) as SupabaseProfileRow | null;
        if (row?.id) {
          onProfileUpdate(mapSupabaseProfileRow(row));
        }
      }
    )
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}

export async function fetchMyFollowingIdsFromSupabase(
  userId: string
): Promise<{ followingIds: string[]; error: string | null }> {
  if (!supabase || !userId) return { followingIds: [], error: null };
  let lastError: string | null = null;
  for (const tableName of ['follows', 'user_follows'] as const) {
    if (isMissingTableCached(tableName)) continue;
    try {
      const { data, error } = await supabase
        .from(tableName)
        .select('following_id')
        .eq('follower_id', userId);
      if (error) {
        if (isMissingTableError(error)) {
          markTableMissing(tableName);
          continue;
        }
        lastError = formatSupabaseError(error);
        continue;
      }
      const ids = Array.isArray(data)
        ? data
            .map((r) => String((r as { following_id?: string }).following_id || ''))
            .filter(Boolean)
        : [];
      return { followingIds: ids, error: null };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Unable to load following list from Supabase.';
    }
  }
  return { followingIds: [], error: lastError };
}

export async function toggleFollowUserInSupabase(
  followingId: string,
  desiredFollowing?: boolean
): Promise<{
  ok: boolean;
  following?: boolean;
  followersCount?: number;
  followingCount?: number;
  isVerified?: boolean;
  transient?: boolean;
  error?: string;
}> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  if (!followingId) return { ok: false, error: 'Missing target user ID.' };

  if (!isMissingRpcCached('toggle_spark_follow')) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const rpcParams: Record<string, unknown> = { p_following_id: followingId };
        if (typeof desiredFollowing === 'boolean') {
          rpcParams.p_desired_following = desiredFollowing;
        }
        let { data, error } = await supabase.rpc('toggle_spark_follow', rpcParams);
        if (error && isMissingRpcError(error) && 'p_desired_following' in rpcParams) {
          const retry = await supabase.rpc('toggle_spark_follow', { p_following_id: followingId });
          data = retry.data;
          error = retry.error;
        }
        if (!error && data) {
          const row = Array.isArray(data)
            ? (data[0] as {
                following?: boolean;
                followers_count?: number | string;
                following_count?: number | string;
                is_verified?: boolean;
              } | null)
            : (data as {
                following?: boolean;
                followers_count?: number | string;
                following_count?: number | string;
                is_verified?: boolean;
              } | null);
          if (row) {
            const followersCount = Math.max(0, Number(row.followers_count ?? 0) || 0);
            const hasFollowingCount = row.following_count !== undefined && row.following_count !== null;
            return {
              ok: true,
              following: Boolean(row.following),
              followersCount,
              ...(hasFollowingCount
                ? { followingCount: Math.max(0, Number(row.following_count) || 0) }
                : {}),
              isVerified: Boolean(row.is_verified) || followersCount >= 1_000_000,
            };
          }
        }
        if (error) {
          if (isMissingRpcError(error)) {
            markRpcMissing('toggle_spark_follow');
            break;
          }
          if (isTransientFetchError(error) && attempt < 2) {
            await new Promise((r) => setTimeout(r, 650));
            continue;
          }
          break;
        }
      } catch (err) {
        if (isTransientFetchError(err) && attempt < 2) {
          await new Promise((r) => setTimeout(r, 650));
          continue;
        }
      }
    }
  }

  // Fallback: direct follows (or legacy user_follows) insert/delete for signed-in user
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const uid = sessionData?.session?.user?.id || '';
    if (!uid) {
      return { ok: false, transient: true, error: 'Session unavailable.' };
    }
    const wantFollow = Boolean(desiredFollowing ?? true);
    let lastError = '';
    let sawTransient = false;

    for (const tableName of ['follows', 'user_follows'] as const) {
      if (isMissingTableCached(tableName)) continue;
      const writeRes = wantFollow
        ? await supabase
            .from(tableName)
            .upsert({ follower_id: uid, following_id: followingId }, { onConflict: 'follower_id,following_id' })
        : await supabase
            .from(tableName)
            .delete()
            .eq('follower_id', uid)
            .eq('following_id', followingId);

      if (writeRes.error) {
        if (isMissingTableError(writeRes.error)) {
          markTableMissing(tableName);
          continue;
        }
        if (isTransientFetchError(writeRes.error)) sawTransient = true;
        lastError = formatSupabaseError(writeRes.error);
        continue;
      }

      const [followersRes, followingRes] = await Promise.all([
        supabase
          .from(tableName)
          .select('follower_id', { count: 'exact', head: true })
          .eq('following_id', followingId),
        supabase
          .from(tableName)
          .select('following_id', { count: 'exact', head: true })
          .eq('follower_id', uid),
      ]);

      const followersCount = typeof followersRes.count === 'number' ? Math.max(0, followersRes.count) : undefined;
      const followingCount = typeof followingRes.count === 'number' ? Math.max(0, followingRes.count) : undefined;
      return {
        ok: true,
        following: wantFollow,
        ...(typeof followersCount === 'number'
          ? { followersCount, isVerified: followersCount >= 1_000_000 }
          : {}),
        ...(typeof followingCount === 'number' ? { followingCount } : {}),
      };
    }

    return {
      ok: false,
      transient: sawTransient,
      error: lastError || 'Follows table is not available yet.',
    };
  } catch (err) {
    return {
      ok: false,
      transient: isTransientFetchError(err),
      error: err instanceof Error ? err.message : 'Failed to update follow status in Supabase.',
    };
  }
}

// ============================================================================
// FEATURE 1: Live Guest Chat (Supabase persistence + Realtime)
// ============================================================================

interface SupabaseLiveGuestRow {
  id: string;
  live_id: string;
  host_id: string;
  user_id: string;
  name: string;
  avatar?: string | null;
  mode?: string | null;
  status?: string | null;
  is_muted?: boolean | null;
  is_speaking?: boolean | null;
  created_at?: string | null;
}

function mapSupabaseLiveGuestRow(row: SupabaseLiveGuestRow): LiveGuest {
  const mode: LiveGuestMode = row.mode === 'voice' ? 'voice' : 'video';
  const status: LiveGuestStatus =
    row.status === 'invited' || row.status === 'requested' || row.status === 'joined'
      ? row.status
      : 'joined';
  const parsedTime = row.created_at ? Date.parse(row.created_at) : Date.now();
  return {
    id: row.id,
    liveId: row.live_id,
    hostId: row.host_id,
    userId: row.user_id,
    name: row.name || 'Guest',
    avatar: row.avatar || '',
    mode,
    status,
    isMuted: Boolean(row.is_muted),
    isSpeaking: Boolean(row.is_speaking),
    joinedAt: Number.isFinite(parsedTime) ? parsedTime : Date.now(),
  };
}

export async function fetchLiveGuestsFromSupabase(
  liveId: string
): Promise<{ guests: LiveGuest[]; error: string | null }> {
  if (!supabase || !liveId) return { guests: [], error: null };
  try {
    const { data, error } = await supabase
      .from('live_guests')
      .select('id, live_id, host_id, user_id, name, avatar, mode, status, is_muted, is_speaking, created_at')
      .eq('live_id', liveId)
      .order('created_at', { ascending: true });
    if (error) {
      return { guests: [], error: formatSupabaseError(error) };
    }
    const rows = Array.isArray(data) ? (data as SupabaseLiveGuestRow[]) : [];
    return {
      guests: rows.filter((r) => Boolean(r?.id)).map(mapSupabaseLiveGuestRow),
      error: null,
    };
  } catch (err) {
    return {
      guests: [],
      error: err instanceof Error ? err.message : 'Unable to load live guests from Supabase.',
    };
  }
}

export function subscribeToLiveGuestsRealtime(
  liveId: string,
  onSync: () => void
): () => void {
  if (!supabase || !liveId) return () => {};
  const client = supabase;
  const channel = client
    .channel(`spark-live-guests-${liveId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'live_guests',
        filter: `live_id=eq.${liveId}`,
      },
      () => {
        onSync();
      }
    )
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}

export async function upsertLiveGuestInSupabase(payload: {
  liveId: string;
  hostId: string;
  userId: string;
  name: string;
  avatar: string;
  mode: LiveGuestMode;
  status: LiveGuestStatus;
}): Promise<{ ok: boolean; guest?: LiveGuest; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const rowId = `lg-${payload.liveId}-${payload.userId}`;
    const { data, error } = await supabase
      .from('live_guests')
      .upsert(
        {
          id: rowId,
          live_id: payload.liveId,
          host_id: payload.hostId,
          user_id: payload.userId,
          name: payload.name,
          avatar: payload.avatar || '',
          mode: payload.mode,
          status: payload.status,
          is_muted: false,
          is_speaking: payload.status === 'joined',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'live_id,user_id' }
      )
      .select('id, live_id, host_id, user_id, name, avatar, mode, status, is_muted, is_speaking, created_at')
      .single();
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return {
      ok: true,
      guest: mapSupabaseLiveGuestRow(data as SupabaseLiveGuestRow),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save live guest in Supabase.',
    };
  }
}

export async function updateLiveGuestInSupabase(
  guestId: string,
  updates: {
    status?: LiveGuestStatus;
    mode?: LiveGuestMode;
    isMuted?: boolean;
    isSpeaking?: boolean;
  }
): Promise<{ ok: boolean; guest?: LiveGuest; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (updates.status !== undefined) patch.status = updates.status;
    if (updates.mode !== undefined) patch.mode = updates.mode;
    if (updates.isMuted !== undefined) patch.is_muted = updates.isMuted;
    if (updates.isSpeaking !== undefined) patch.is_speaking = updates.isSpeaking;

    const { data, error } = await supabase
      .from('live_guests')
      .update(patch)
      .eq('id', guestId)
      .select('id, live_id, host_id, user_id, name, avatar, mode, status, is_muted, is_speaking, created_at')
      .single();
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return {
      ok: true,
      guest: mapSupabaseLiveGuestRow(data as SupabaseLiveGuestRow),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to update live guest in Supabase.',
    };
  }
}

export async function deleteLiveGuestInSupabase(
  guestId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const { error } = await supabase
      .from('live_guests')
      .delete()
      .eq('id', guestId);
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to remove live guest in Supabase.',
    };
  }
}

// ============================================================================
// FEATURE 3: WhatsApp-style Status Videos (<= 360s / 6 min, 24h expiry, Supabase likes)
// ============================================================================

interface SupabaseStatusVideoRow {
  id: string;
  user_id: string;
  video_url: string;
  caption?: string | null;
  duration_sec?: number | string | null;
  likes_count?: number | string | null;
  created_at?: string | null;
  expires_at: string;
}

export async function fetchActiveStatusVideosFromSupabase(
  currentUserId?: string | null
): Promise<{ statuses: StatusVideoItem[]; error: string | null }> {
  if (!supabase) return { statuses: [], error: 'Supabase is not configured.' };
  try {
    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from('status_videos')
      .select('id, user_id, video_url, caption, duration_sec, likes_count, created_at, expires_at')
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) {
      return { statuses: [], error: formatSupabaseError(error) };
    }
    const rows = Array.isArray(data) ? (data as SupabaseStatusVideoRow[]) : [];
    const nowMs = Date.now();
    const activeRows = rows.filter((r) => {
      if (!r?.id || !r?.video_url || !r?.expires_at) return false;
      const exp = Date.parse(r.expires_at);
      return Number.isFinite(exp) && exp > nowMs;
    });

    const likedSet = new Set<string>();
    if (currentUserId && activeRows.length > 0) {
      const statusIds = activeRows.map((r) => r.id);
      const { data: likeRows } = await supabase
        .from('status_video_likes')
        .select('status_id')
        .eq('user_id', currentUserId)
        .in('status_id', statusIds);
      if (Array.isArray(likeRows)) {
        for (const lr of likeRows as Array<{ status_id?: string }>) {
          if (lr?.status_id) likedSet.add(lr.status_id);
        }
      }
    }

    const statuses: StatusVideoItem[] = activeRows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      videoUrl: r.video_url,
      caption: r.caption || '',
      durationSec: Number(r.duration_sec ?? 0) || 0,
      likesCount: Math.max(0, Number(r.likes_count ?? 0) || 0),
      likedByMe: likedSet.has(r.id),
      createdAt: r.created_at || new Date().toISOString(),
      expiresAt: Date.parse(r.expires_at),
    }));
    return { statuses, error: null };
  } catch (err) {
    return {
      statuses: [],
      error: err instanceof Error ? err.message : 'Unable to load status videos from Supabase.',
    };
  }
}

export async function createStatusVideoInSupabase(payload: {
  userId: string;
  videoUrl: string;
  caption?: string;
  durationSec: number;
}): Promise<{ ok: boolean; status?: StatusVideoItem; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  if (!Number.isFinite(payload.durationSec) || payload.durationSec <= 0) {
    return { ok: false, error: 'Could not determine video duration.' };
  }
  const clampedDurationSec = Math.min(360, Math.round(payload.durationSec * 10) / 10);
  try {
    const expiresAtIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await supabase
      .from('status_videos')
      .insert({
        user_id: payload.userId,
        video_url: payload.videoUrl,
        caption: (payload.caption || '').trim(),
        duration_sec: clampedDurationSec,
        expires_at: expiresAtIso,
      })
      .select('id, user_id, video_url, caption, duration_sec, likes_count, created_at, expires_at')
      .single();
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    const row = data as SupabaseStatusVideoRow;
    return {
      ok: true,
      status: {
        id: row.id,
        userId: row.user_id,
        videoUrl: row.video_url,
        caption: row.caption || '',
        durationSec: Number(row.duration_sec ?? payload.durationSec),
        likesCount: Math.max(0, Number(row.likes_count ?? 0) || 0),
        likedByMe: false,
        createdAt: row.created_at || new Date().toISOString(),
        expiresAt: Date.parse(row.expires_at),
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save status video in Supabase.',
    };
  }
}

export async function deleteStatusVideoInSupabase(
  statusId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const { error } = await supabase
      .from('status_videos')
      .delete()
      .eq('id', statusId);
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to delete status video in Supabase.',
    };
  }
}

export async function toggleStatusVideoLikeInSupabase(statusId: string): Promise<{
  ok: boolean;
  liked?: boolean;
  likesCount?: number;
  error?: string;
}> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  try {
    const { data, error } = await supabase.rpc('toggle_status_video_like', {
      p_status_id: statusId,
    });
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    const row = Array.isArray(data)
      ? (data[0] as { liked?: boolean; likes_count?: number | string } | null)
      : (data as { liked?: boolean; likes_count?: number | string } | null);
    if (!row) {
      return { ok: false, error: 'Unexpected empty response from toggle_status_video_like.' };
    }
    return {
      ok: true,
      liked: Boolean(row.liked),
      likesCount: Math.max(0, Number(row.likes_count ?? 0) || 0),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to like status video in Supabase.',
    };
  }
}

export function subscribeToStatusVideosRealtime(onChange: () => void): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel = client
    .channel('spark-status-videos-realtime')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'status_videos' },
      () => onChange()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'status_video_likes' },
      () => onChange()
    )
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}

export async function ensureProfileRowInSupabase(profile: {
  id: string;
  name: string;
  avatarUrl?: string;
  country?: string;
  phone?: string;
  email?: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !profile.id) return { ok: false };
  try {
    const cleanAvatar = (profile.avatarUrl || '').trim();
    const isGoogleAvatar =
      cleanAvatar.toLowerCase().includes('googleusercontent.com') ||
      cleanAvatar.toLowerCase().includes('ggpht.com');
    const safeAvatar = cleanAvatar && !isGoogleAvatar ? cleanAvatar : null;
    const cleanCountry = (profile.country || 'Uganda').trim() || 'Uganda';
    const rowPayload: Record<string, unknown> = {
      id: profile.id,
      account_name: (profile.name || '').trim() || 'Spark User',
      avatar_url: safeAvatar,
      ...(!isMissingColumnCached('profiles.country') ? { country: cleanCountry } : {}),
    };
    let { error } = await supabase.from('profiles').upsert(rowPayload, {
      onConflict: 'id',
      ignoreDuplicates: true,
    });
    if (error && isMissingColumnError(error, 'country')) {
      markColumnMissing('profiles.country');
      const { country: _dropped, ...withoutCountry } = rowPayload;
      const retry = await supabase.from('profiles').upsert(withoutCountry, {
        onConflict: 'id',
        ignoreDuplicates: true,
      });
      error = retry.error;
    }
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to ensure profile in Supabase.',
    };
  }
}

export async function syncProfileMetadataToSupabase(
  userId: string,
  updates: {
    name?: string;
    avatarUrl?: string;
    country?: string;
  }
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !userId) return { ok: false };
  const patch: Record<string, unknown> = {};
  if (updates.name !== undefined) patch.account_name = updates.name.trim();
  if (updates.country !== undefined && !isMissingColumnCached('profiles.country')) {
    patch.country = updates.country.trim() || 'Uganda';
  }
  if (updates.avatarUrl !== undefined) {
    const cleanAvatar = updates.avatarUrl.trim();
    const isGoogleAvatar =
      cleanAvatar.toLowerCase().includes('googleusercontent.com') ||
      cleanAvatar.toLowerCase().includes('ggpht.com');
    // Never write a Google account photo into public.profiles.avatar_url
    if (!isGoogleAvatar) {
      patch.avatar_url = cleanAvatar || null;
    }
  }
  if (Object.keys(patch).length === 0) return { ok: true };
  try {
    let { error } =
      updates.name !== undefined
        ? await supabase
            .from('profiles')
            .upsert({ id: userId, ...patch }, { onConflict: 'id' })
        : await supabase.from('profiles').update(patch).eq('id', userId);
    if (error && isMissingColumnError(error, 'country')) {
      markColumnMissing('profiles.country');
      const { country: _dropped, ...patchNoCountry } = patch;
      if (Object.keys(patchNoCountry).length === 0) return { ok: true };
      const retry =
        updates.name !== undefined
          ? await supabase
              .from('profiles')
              .upsert({ id: userId, ...patchNoCountry }, { onConflict: 'id' })
          : await supabase.from('profiles').update(patchNoCountry).eq('id', userId);
      error = retry.error;
    }
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to update profile in Supabase.',
    };
  }
}

export async function deleteLiveGuestsForLiveInSupabase(
  liveId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !liveId) return { ok: false };
  try {
    const { error } = await supabase.from('live_guests').delete().eq('live_id', liveId);
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to clear live guests in Supabase.',
    };
  }
}

// ============================================================================
// PHASE 1: In-App Notifications (public.notifications + Realtime)
// ============================================================================

export interface SupabaseNotificationRow {
  id: string;
  user_id: string;
  actor_id?: string | null;
  actor_name?: string | null;
  actor_avatar?: string | null;
  type: string;
  title?: string | null;
  body?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
  is_read?: boolean | null;
  created_at?: string | null;
}

export function formatRelativeNotificationTime(isoOrDate?: string | null): string {
  if (!isoOrDate) return 'Just now';
  const ts = Date.parse(isoOrDate);
  if (!Number.isFinite(ts)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  const diffWeek = Math.floor(diffDay / 7);
  if (diffWeek < 5) return `${diffWeek}w ago`;
  return new Date(ts).toLocaleDateString();
}

function normalizeNotificationType(raw: string): NotificationType {
  switch (raw) {
    case 'like':
    case 'comment':
    case 'reply':
    case 'follow':
    case 'follower':
    case 'message':
    case 'new_post':
    case 'repost':
    case 'enquiry':
    case 'gift':
    case 'live':
    case 'payment':
    case 'milestone':
      return raw;
    default:
      return 'message';
  }
}

export function mapSupabaseNotificationRow(row: SupabaseNotificationRow): NotificationItem {
  const type = normalizeNotificationType(String(row.type || 'message'));
  const entityType = String(row.entity_type || '').trim();
  const entityId = String(row.entity_id || '').trim();
  const actorId = row.actor_id ? String(row.actor_id) : undefined;
  const actorName = (row.actor_name || '').trim();
  const actorAvatar = (row.actor_avatar || '').trim();

  const targetVideoId =
    entityType === 'video' || type === 'like' || type === 'comment' || type === 'new_post' || type === 'repost'
      ? entityId || undefined
      : undefined;
  const targetLiveId =
    entityType === 'live' || type === 'live' || type === 'gift'
      ? entityId || undefined
      : undefined;
  const targetThreadId =
    entityType === 'chat' || type === 'message'
      ? entityId || undefined
      : undefined;
  const targetEnquiryId =
    entityType === 'enquiry' || type === 'enquiry' || type === 'reply'
      ? entityId || undefined
      : undefined;
  const targetUserId =
    entityType === 'profile' || type === 'follow' || type === 'follower'
      ? entityId || actorId
      : actorId;

  return {
    id: String(row.id),
    type,
    title: (row.title || '').trim(),
    body: (row.body || '').trim(),
    time: formatRelativeNotificationTime(row.created_at),
    read: Boolean(row.is_read),
    recipientUserId: String(row.user_id),
    actorId,
    actorName,
    actorAvatar: actorAvatar || undefined,
    entityType: entityType || undefined,
    entityId: entityId || undefined,
    createdAt: row.created_at || undefined,
    targetUserId,
    targetThreadId,
    targetLiveId,
    targetVideoId,
    targetEnquiryId,
    senderName: actorName || undefined,
    senderAvatar: actorAvatar || undefined,
  };
}

export async function fetchNotificationsFromSupabase(
  userId: string,
  limitCount = 100
): Promise<{ notifications: NotificationItem[]; error: string | null }> {
  if (!supabase || !userId) return { notifications: [], error: null };
  try {
    const { data, error } = await supabase
      .from('notifications')
      .select(
        'id, user_id, actor_id, actor_name, actor_avatar, type, title, body, entity_type, entity_id, is_read, created_at'
      )
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limitCount);

    if (error) {
      return { notifications: [], error: formatSupabaseError(error) };
    }
    const rows = Array.isArray(data) ? (data as SupabaseNotificationRow[]) : [];
    const seen = new Set<string>();
    const mapped: NotificationItem[] = [];
    for (const row of rows) {
      if (!row?.id || seen.has(row.id)) continue;
      if (row.actor_id && row.actor_id === row.user_id) continue;
      seen.add(row.id);
      mapped.push(mapSupabaseNotificationRow(row));
    }
    return { notifications: mapped, error: null };
  } catch (err) {
    return {
      notifications: [],
      error: err instanceof Error ? err.message : 'Unable to load notifications from Supabase.',
    };
  }
}

export function subscribeToNotificationsRealtime(
  userId: string,
  handlers: {
    onInsert: (item: NotificationItem) => void;
    onUpdate: (item: NotificationItem) => void;
  }
): () => void {
  if (!supabase || !userId) return () => {};
  const client = supabase;
  const channel = client
    .channel(`spark-notifications-${userId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        const row = payload.new as SupabaseNotificationRow | undefined;
        if (!row?.id) return;
        if (row.actor_id && row.actor_id === row.user_id) return;
        handlers.onInsert(mapSupabaseNotificationRow(row));
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        const row = payload.new as SupabaseNotificationRow | undefined;
        if (!row?.id) return;
        handlers.onUpdate(mapSupabaseNotificationRow(row));
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

const sessionSingleEmitKeys = new Set<string>();
const recentNotificationEmitTimestamps = new Map<string, number>();

export async function createNotificationInSupabase(payload: {
  userId: string;
  actorId: string;
  actorName: string;
  actorAvatar?: string;
  type: 'like' | 'comment' | 'reply' | 'follow' | 'message' | 'new_post' | 'repost' | 'live' | 'gift';
  title: string;
  body: string;
  entityType: 'video' | 'chat' | 'profile' | 'live' | 'gift' | 'enquiry';
  entityId: string;
  dedupKey?: string;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const receiverId = (payload.userId || '').trim();
  const actorId = (payload.actorId || '').trim();
  // Never notify myself about my own actions
  if (!receiverId || !actorId || receiverId === actorId) {
    return { ok: true, skipped: true };
  }

  const actorName = (payload.actorName || '').trim() || 'User';
  const actorAvatar = (payload.actorAvatar || '').trim();
  const entityId = (payload.entityId || '').trim();

  // Deduplication against double-taps, toggles, and re-renders
  const isSinglePerTarget =
    payload.type === 'like' ||
    payload.type === 'follow' ||
    payload.type === 'new_post' ||
    payload.type === 'repost' ||
    payload.type === 'live';

  const singleKey = `${receiverId}:${actorId}:${payload.type}:${payload.entityType}:${entityId}`;
  if (isSinglePerTarget) {
    if (sessionSingleEmitKeys.has(singleKey)) {
      return { ok: true, skipped: true };
    }
    sessionSingleEmitKeys.add(singleKey);
  } else {
    const timedKey = `${singleKey}:${payload.dedupKey || payload.body.slice(0, 64)}`;
    const now = Date.now();
    const prevTs = recentNotificationEmitTimestamps.get(timedKey);
    if (prevTs && now - prevTs < 3500) {
      return { ok: true, skipped: true };
    }
    recentNotificationEmitTimestamps.set(timedKey, now);
    if (recentNotificationEmitTimestamps.size > 300) {
      const oldest = recentNotificationEmitTimestamps.keys().next().value;
      if (oldest) recentNotificationEmitTimestamps.delete(oldest);
    }
  }

  const rowPayload = {
    user_id: receiverId,
    actor_id: actorId,
    actor_name: actorName,
    actor_avatar: actorAvatar,
    type: payload.type,
    title: payload.title.trim(),
    body: payload.body.trim(),
    entity_type: payload.entityType,
    entity_id: entityId,
    is_read: false,
  };

  try {
    let { error } = await supabase.from('notifications').insert(rowPayload);
    if (error && /null value in column "id"/i.test(error.message || '')) {
      const retry = await supabase.from('notifications').insert({
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
        ...rowPayload,
      });
      error = retry.error;
    }
    if (error) {
      if (isSinglePerTarget) sessionSingleEmitKeys.delete(singleKey);
      return { ok: false, error: formatSupabaseError(error) };
    }
    return { ok: true };
  } catch (err) {
    if (isSinglePerTarget) sessionSingleEmitKeys.delete(singleKey);
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to save notification in Supabase.',
    };
  }
}

export async function notifyFollowersInSupabase(payload: {
  actorId: string;
  actorName: string;
  actorAvatar?: string;
  type: 'new_post' | 'repost' | 'live';
  title: string;
  body: string;
  entityType: 'video' | 'live';
  entityId: string;
}): Promise<{ ok: boolean; count: number; error?: string }> {
  if (!supabase) return { ok: false, count: 0, error: 'Supabase is not configured.' };
  const actorId = (payload.actorId || '').trim();
  const entityId = (payload.entityId || '').trim();
  if (!actorId || !entityId) return { ok: true, count: 0 };

  const batchKey = `followers:${actorId}:${payload.type}:${entityId}`;
  if (sessionSingleEmitKeys.has(batchKey)) {
    return { ok: true, count: 0 };
  }
  sessionSingleEmitKeys.add(batchKey);

  const actorName = (payload.actorName || '').trim() || 'User';
  const actorAvatar = (payload.actorAvatar || '').trim();

  try {
    const { data: followRows, error: followErr } = await supabase
      .from('user_follows')
      .select('follower_id')
      .eq('following_id', actorId);

    if (followErr) {
      sessionSingleEmitKeys.delete(batchKey);
      return { ok: false, count: 0, error: formatSupabaseError(followErr) };
    }

    const followerIds = Array.from(
      new Set(
        (Array.isArray(followRows) ? followRows : [])
          .map((r) => String((r as { follower_id?: string }).follower_id || '').trim())
          .filter((fid) => Boolean(fid) && fid !== actorId)
      )
    );

    if (followerIds.length === 0) {
      return { ok: true, count: 0 };
    }

    const rows = followerIds.map((followerId) => ({
      user_id: followerId,
      actor_id: actorId,
      actor_name: actorName,
      actor_avatar: actorAvatar,
      type: payload.type,
      title: payload.title.trim(),
      body: payload.body.trim(),
      entity_type: payload.entityType,
      entity_id: entityId,
      is_read: false,
    }));

    let { error: insertErr } = await supabase.from('notifications').insert(rows);
    if (insertErr && /null value in column "id"/i.test(insertErr.message || '')) {
      const rowsWithId = rows.map((r, idx) => ({
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
        ...r,
      }));
      const retry = await supabase.from('notifications').insert(rowsWithId);
      insertErr = retry.error;
    }

    if (insertErr) {
      sessionSingleEmitKeys.delete(batchKey);
      return { ok: false, count: 0, error: formatSupabaseError(insertErr) };
    }
    return { ok: true, count: rows.length };
  } catch (err) {
    sessionSingleEmitKeys.delete(batchKey);
    return {
      ok: false,
      count: 0,
      error: err instanceof Error ? err.message : 'Unable to notify followers in Supabase.',
    };
  }
}

export async function markNotificationReadInSupabase(
  notificationId: string,
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !notificationId || !userId) return { ok: false };
  try {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .eq('user_id', userId);
    if (error) return { ok: false, error: formatSupabaseError(error) };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to mark notification as read.',
    };
  }
}

export async function markAllNotificationsReadInSupabase(
  userId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase || !userId) return { ok: false };
  try {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);
    if (error) return { ok: false, error: formatSupabaseError(error) };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to mark all notifications as read.',
    };
  }
}

// ============================================================================
// Nested Video Comments & Replies (public.video_comments + video_comment_likes)
// ============================================================================

export interface SupabaseVideoCommentRow {
  id: string;
  video_id: string;
  user_id: string;
  user_name?: string | null;
  user_handle?: string | null;
  user_avatar?: string | null;
  text?: string | null;
  parent_id?: string | null;
  reply_to_user_id?: string | null;
  reply_to_username?: string | null;
  likes_count?: number | string | null;
  is_deleted?: boolean | null;
  created_at?: string | null;
}

export function mapSupabaseVideoCommentRow(
  row: SupabaseVideoCommentRow,
  likedSet?: Set<string>
): CommentItem {
  const isDeleted = Boolean(row.is_deleted);
  const rawName = (row.user_name || '').trim() || 'User';
  const rawHandle =
    (row.user_handle || '').trim() ||
    `@${rawName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user'}`;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    userName: isDeleted ? 'Deleted' : rawName,
    userHandle: rawHandle,
    userAvatar: isDeleted ? '' : (row.user_avatar || '').trim(),
    text: isDeleted ? 'Comment deleted' : String(row.text || ''),
    createdAt: formatRelativeNotificationTime(row.created_at),
    createdAtIso: row.created_at || undefined,
    parentId: row.parent_id ? String(row.parent_id) : null,
    replyToUserId: row.reply_to_user_id ? String(row.reply_to_user_id) : null,
    replyToUsername: row.reply_to_username ? String(row.reply_to_username).trim() : null,
    likesCount: Math.max(0, Number(row.likes_count ?? 0) || 0),
    likedByMe: likedSet ? likedSet.has(String(row.id)) : false,
    isDeleted,
  };
}

export async function fetchVideoCommentsFromSupabase(
  videoId: string,
  currentUserId?: string | null
): Promise<{ comments: CommentItem[]; error: string | null }> {
  if (!supabase || !videoId) return { comments: [], error: null };
  let lastError: string | null = null;
  for (const tableName of ['comments', 'video_comments'] as const) {
    if (isMissingTableCached(tableName)) continue;
    try {
      let query = await supabase
        .from(tableName)
        .select(
          'id, video_id, user_id, user_name, user_handle, user_avatar, text, parent_id, reply_to_user_id, reply_to_username, likes_count, is_deleted, created_at'
        )
        .eq('video_id', videoId)
        .order('created_at', { ascending: true });

      if (query.error && isMissingTableError(query.error)) {
        markTableMissing(tableName);
        continue;
      }
      if (
        query.error &&
        (query.error.code === '42703' ||
          query.error.code === 'PGRST204' ||
          /column|schema cache/i.test(query.error.message || ''))
      ) {
        query = (await supabase
          .from(tableName)
          .select('id, video_id, user_id, text, created_at')
          .eq('video_id', videoId)
          .order('created_at', { ascending: true })) as typeof query;
      }
      if (query.error) {
        lastError = formatSupabaseError(query.error);
        continue;
      }

      const rows = Array.isArray(query.data) ? (query.data as SupabaseVideoCommentRow[]) : [];
      const likedSet = new Set<string>();

      if (currentUserId && rows.length > 0 && !isMissingTableCached('video_comment_likes')) {
        const commentIds = rows.map((r) => String(r.id)).filter(Boolean);
        const { data: likeRows, error: likeErr } = await supabase
          .from('video_comment_likes')
          .select('comment_id')
          .eq('user_id', currentUserId)
          .in('comment_id', commentIds);
        if (likeErr && isMissingTableError(likeErr)) {
          markTableMissing('video_comment_likes');
        } else if (Array.isArray(likeRows)) {
          for (const lr of likeRows as Array<{ comment_id?: string }>) {
            if (lr?.comment_id) likedSet.add(String(lr.comment_id));
          }
        }
      }

      return {
        comments: rows.filter((r) => Boolean(r?.id)).map((r) => mapSupabaseVideoCommentRow(r, likedSet)),
        error: null,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Unable to load comments from Supabase.';
    }
  }
  return { comments: [], error: lastError };
}

export async function fetchVideoCommentsBatchFromSupabase(
  videoIds: string[],
  currentUserId?: string | null
): Promise<{ byVideoId: Record<string, CommentItem[]>; error: string | null }> {
  const uniqueIds = Array.from(new Set(videoIds.filter(Boolean))).slice(0, 80);
  if (!supabase || uniqueIds.length === 0) return { byVideoId: {}, error: null };
  let lastError: string | null = null;
  for (const tableName of ['comments', 'video_comments'] as const) {
    if (isMissingTableCached(tableName)) continue;
    try {
      let query = await supabase
        .from(tableName)
        .select(
          'id, video_id, user_id, user_name, user_handle, user_avatar, text, parent_id, reply_to_user_id, reply_to_username, likes_count, is_deleted, created_at'
        )
        .in('video_id', uniqueIds)
        .order('created_at', { ascending: true });

      if (query.error && isMissingTableError(query.error)) {
        markTableMissing(tableName);
        continue;
      }
      if (
        query.error &&
        (query.error.code === '42703' ||
          query.error.code === 'PGRST204' ||
          /column|schema cache/i.test(query.error.message || ''))
      ) {
        query = (await supabase
          .from(tableName)
          .select('id, video_id, user_id, text, created_at')
          .in('video_id', uniqueIds)
          .order('created_at', { ascending: true })) as typeof query;
      }
      if (query.error) {
        lastError = formatSupabaseError(query.error);
        continue;
      }

      const rows = Array.isArray(query.data) ? (query.data as SupabaseVideoCommentRow[]) : [];
      const likedSet = new Set<string>();
      if (currentUserId && rows.length > 0 && !isMissingTableCached('video_comment_likes')) {
        const commentIds = rows.map((r) => String(r.id)).filter(Boolean);
        const { data: likeRows, error: likeErr } = await supabase
          .from('video_comment_likes')
          .select('comment_id')
          .eq('user_id', currentUserId)
          .in('comment_id', commentIds);
        if (likeErr && isMissingTableError(likeErr)) {
          markTableMissing('video_comment_likes');
        } else if (Array.isArray(likeRows)) {
          for (const lr of likeRows as Array<{ comment_id?: string }>) {
            if (lr?.comment_id) likedSet.add(String(lr.comment_id));
          }
        }
      }

      const byVideoId: Record<string, CommentItem[]> = {};
      for (const row of rows) {
        if (!row?.id || !row?.video_id) continue;
        const vid = String(row.video_id);
        if (!byVideoId[vid]) byVideoId[vid] = [];
        byVideoId[vid].push(mapSupabaseVideoCommentRow(row, likedSet));
      }
      return { byVideoId, error: null };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Unable to load video comments from Supabase.';
    }
  }
  return { byVideoId: {}, error: lastError };
}

export async function createVideoCommentInSupabase(payload: {
  id?: string;
  videoId: string;
  userId: string;
  userName: string;
  userHandle: string;
  userAvatar?: string;
  text: string;
  parentId?: string | null;
  replyToUserId?: string | null;
  replyToUsername?: string | null;
}): Promise<{ ok: boolean; comment?: CommentItem; transient?: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const cleanText = payload.text.trim().slice(0, 500);
  if (!cleanText) return { ok: false, error: 'Comment text cannot be empty.' };

  const id =
    (payload.id && payload.id.trim()) ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `cmt-${crypto.randomUUID()}`
      : `cmt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

  const cleanHandle = payload.userHandle.trim() || `@${payload.userName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'user'}`;
  const cleanReplyUser = payload.replyToUsername
    ? payload.replyToUsername.trim().replace(/^@+/, '')
    : null;

  const fullInsert = {
    id,
    video_id: payload.videoId,
    user_id: payload.userId,
    user_name: payload.userName.trim() || 'User',
    user_handle: cleanHandle,
    user_avatar: (payload.userAvatar || '').trim(),
    text: cleanText,
    parent_id: payload.parentId || null,
    reply_to_user_id: payload.replyToUserId || null,
    reply_to_username: cleanReplyUser,
    likes_count: 0,
    is_deleted: false,
  };

  for (const tableName of ['comments', 'video_comments'] as const) {
    if (isMissingTableCached(tableName)) continue;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        let { data, error } = await supabase
          .from(tableName)
          .insert(fullInsert)
          .select(
            'id, video_id, user_id, user_name, user_handle, user_avatar, text, parent_id, reply_to_user_id, reply_to_username, likes_count, is_deleted, created_at'
          )
          .single();

        if (error && isMissingTableError(error)) {
          markTableMissing(tableName);
          break;
        }

        if (
          error &&
          (error.code === '42703' ||
            error.code === 'PGRST204' ||
            /column|schema cache/i.test(error.message || ''))
        ) {
          const retryCore = await supabase
            .from(tableName)
            .insert({
              id,
              video_id: payload.videoId,
              user_id: payload.userId,
              user_name: fullInsert.user_name,
              user_handle: cleanHandle,
              user_avatar: fullInsert.user_avatar,
              text: cleanText,
            })
            .select('id, video_id, user_id, user_name, user_handle, user_avatar, text, created_at')
            .single();
          data = retryCore.data as typeof data;
          error = retryCore.error;
        }

        if (error?.code === '23505') {
          const { data: existing } = await supabase
            .from(tableName)
            .select('id, video_id, user_id, user_name, user_handle, user_avatar, text, created_at')
            .eq('id', id)
            .maybeSingle();
          if (existing) {
            return {
              ok: true,
              comment: mapSupabaseVideoCommentRow(existing as SupabaseVideoCommentRow),
            };
          }
        }

        if (error) {
          if (isTransientFetchError(error) && attempt < 2) {
            await new Promise((r) => setTimeout(r, 650));
            continue;
          }
          return {
            ok: false,
            transient: isTransientFetchError(error),
            error: formatSupabaseError(error),
          };
        }
        return {
          ok: true,
          comment: mapSupabaseVideoCommentRow(data as SupabaseVideoCommentRow),
        };
      } catch (err) {
        if (isTransientFetchError(err) && attempt < 2) {
          await new Promise((r) => setTimeout(r, 650));
          continue;
        }
        return {
          ok: false,
          transient: isTransientFetchError(err),
          error: err instanceof Error ? err.message : 'Failed to save comment in Supabase.',
        };
      }
    }
  }
  return { ok: false, transient: true, error: 'Failed to save comment in Supabase.' };
}

export async function toggleVideoCommentLikeInSupabase(commentId: string): Promise<{
  ok: boolean;
  liked?: boolean;
  likesCount?: number;
  error?: string;
}> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  if (!commentId) return { ok: false, error: 'Missing comment ID.' };
  try {
    const { data, error } = await supabase.rpc('toggle_video_comment_like', {
      p_comment_id: commentId,
    });
    if (error) {
      return { ok: false, error: formatSupabaseError(error) };
    }
    const row = Array.isArray(data)
      ? (data[0] as { liked?: boolean; likes_count?: number | string } | null)
      : (data as { liked?: boolean; likes_count?: number | string } | null);
    if (!row) {
      return { ok: false, error: 'Unexpected empty response from toggle_video_comment_like.' };
    }
    return {
      ok: true,
      liked: Boolean(row.liked),
      likesCount: Math.max(0, Number(row.likes_count ?? 0) || 0),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update comment like in Supabase.',
    };
  }
}

export async function deleteVideoCommentInSupabase(
  commentId: string,
  hasReplies: boolean
): Promise<{ ok: boolean; softDeleted?: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  if (!commentId) return { ok: false, error: 'Missing comment ID.' };
  let lastError = 'Failed to delete comment in Supabase.';
  for (const tableName of ['comments', 'video_comments'] as const) {
    if (isMissingTableCached(tableName)) continue;
    try {
      if (hasReplies) {
        const { error } = await supabase
          .from(tableName)
          .update({
            is_deleted: true,
            text: 'Comment deleted',
          })
          .eq('id', commentId);
        if (error) {
          if (isMissingTableError(error)) {
            markTableMissing(tableName);
            continue;
          }
          lastError = formatSupabaseError(error);
          continue;
        }
        return { ok: true, softDeleted: true };
      }
      const { error } = await supabase
        .from(tableName)
        .delete()
        .eq('id', commentId);
      if (error) {
        if (isMissingTableError(error)) {
          markTableMissing(tableName);
          continue;
        }
        lastError = formatSupabaseError(error);
        continue;
      }
      return { ok: true, softDeleted: false };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Failed to delete comment in Supabase.';
    }
  }
  return { ok: false, error: lastError };
}

export function subscribeToVideoCommentsRealtime(
  videoId: string,
  onSync: () => void
): () => void {
  if (!supabase || !videoId) return () => {};
  const client = supabase;
  const channel = client
    .channel(`spark-video-comments-${videoId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'comments',
        filter: `video_id=eq.${videoId}`,
      },
      () => onSync()
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'video_comments',
        filter: `video_id=eq.${videoId}`,
      },
      () => onSync()
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'video_comment_likes',
      },
      () => onSync()
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}



