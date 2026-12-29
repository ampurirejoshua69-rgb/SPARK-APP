/**
 * Shared configurable video upload policy and error classification for SPARK.
 *
 * Plan limits note:
 * - Default limits (100 MB, 10 minutes, up to 1080p) are initial safeguards.
 * - Actual capacity depends on the active Cloudinary and Supabase plans;
 *   neither free tier offers unlimited storage, transformations, or bandwidth.
 */

export const VIDEO_UPLOAD_POLICY = {
  maxFileSizeMb: 100,
  maxFileSizeBytes: 100 * 1024 * 1024,
  maxDurationSec: 600, // 10 minutes
  maxShortEdgePx: 1080, // Supports both vertical (1080x1920) and horizontal (1920x1080)
  maxLongEdgePx: 1920,
  primaryFormat: 'mp4',
  supportedExtensions: ['mp4'] as const,
  supportedMimeTypes: ['video/mp4'] as const,
} as const;

export const MAX_VIDEO_UPLOAD_MB = VIDEO_UPLOAD_POLICY.maxFileSizeMb;
export const MAX_VIDEO_UPLOAD_BYTES = VIDEO_UPLOAD_POLICY.maxFileSizeBytes;
export const MAX_VIDEO_DURATION_SEC = VIDEO_UPLOAD_POLICY.maxDurationSec;

const ALLOWED_VIDEO_MIMES = new Set<string>(VIDEO_UPLOAD_POLICY.supportedMimeTypes);
const ALLOWED_VIDEO_EXT_RE = /\.(mp4)$/i;

export interface VideoPolicyValidationResult {
  ok: boolean;
  sizeMb: number;
  tooLarge?: boolean;
  tooLong?: boolean;
  unsupportedFormat?: boolean;
  resolutionTooHigh?: boolean;
  mimeType?: string;
  error?: string;
}

export function formatPolicySizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  const mb = bytes / (1024 * 1024);
  return mb < 0.1 ? `${mb.toFixed(2)} MB` : `${mb.toFixed(1)} MB`;
}

export function formatPolicyDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function isPermanentVideoUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('/uploads/')
  ) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function validateVideoUploadPolicy(input: {
  name?: string;
  type?: string;
  sizeBytes?: number;
  durationSec?: number;
  width?: number;
  height?: number;
  maxFileSizeBytes?: number;
  maxDurationSec?: number;
}): VideoPolicyValidationResult {
  const maxBytes =
    typeof input.maxFileSizeBytes === 'number' && input.maxFileSizeBytes > 0
      ? input.maxFileSizeBytes
      : VIDEO_UPLOAD_POLICY.maxFileSizeBytes;
  const maxDur =
    typeof input.maxDurationSec === 'number' && input.maxDurationSec > 0
      ? input.maxDurationSec
      : VIDEO_UPLOAD_POLICY.maxDurationSec;

  const sizeBytes = typeof input.sizeBytes === 'number' && Number.isFinite(input.sizeBytes) ? input.sizeBytes : 0;
  const sizeMb = sizeBytes / (1024 * 1024);

  const nameLower = (input.name || '').toLowerCase();
  const typeLower = (input.type || '').toLowerCase().split(';')[0].trim();
  const extMatch = nameLower.match(ALLOWED_VIDEO_EXT_RE);

  const isAllowedType =
    ALLOWED_VIDEO_MIMES.has(typeLower) ||
    (Boolean(extMatch) && (!typeLower || typeLower === 'application/octet-stream'));

  if ((nameLower || typeLower) && !isAllowedType) {
    return {
      ok: false,
      sizeMb,
      unsupportedFormat: true,
      error: `Only MP4 videos are allowed (got ${typeLower || nameLower.split('.').pop() || 'unknown'}). Please select an .mp4 file.`,
    };
  }

  if (sizeBytes > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      sizeMb,
      tooLarge: true,
      error: `Video is ${formatPolicySizeMb(sizeBytes)} (Max ${maxMb} MB). Please trim or choose a smaller video.`,
    };
  }

  if (
    typeof input.durationSec === 'number' &&
    Number.isFinite(input.durationSec) &&
    input.durationSec > maxDur + 0.5
  ) {
    return {
      ok: false,
      sizeMb,
      tooLong: true,
      error: `Video is ${formatPolicyDuration(input.durationSec)} long (Max ${Math.round(maxDur / 60)} minutes). Please trim it before uploading.`,
    };
  }

  if (
    typeof input.width === 'number' &&
    typeof input.height === 'number' &&
    input.width > 0 &&
    input.height > 0
  ) {
    const shortEdge = Math.min(input.width, input.height);
    const longEdge = Math.max(input.width, input.height);
    if (
      shortEdge > VIDEO_UPLOAD_POLICY.maxShortEdgePx ||
      longEdge > VIDEO_UPLOAD_POLICY.maxLongEdgePx
    ) {
      return {
        ok: false,
        sizeMb,
        resolutionTooHigh: true,
        error: `Video resolution (${input.width}x${input.height}) exceeds the 1080p maximum. Please lower the resolution and try again.`,
      };
    }
  }

  const extLower = extMatch?.[1]?.toLowerCase();
  const resolvedMime = ALLOWED_VIDEO_MIMES.has(typeLower)
    ? typeLower
    : extLower === 'webm'
    ? 'video/webm'
    : extLower === 'mov'
    ? 'video/quicktime'
    : 'video/mp4';

  return { ok: true, sizeMb, mimeType: resolvedMime };
}

/**
 * Converts provider/network errors (Cloudinary, Supabase, HTTP proxies) into
 * clear user-facing messages without leaking credentials or internal details.
 */
export function classifyVideoServiceError(rawError: unknown): string {
  const errObj = rawError as {
    message?: string;
    error?: string | { message?: string };
    statusCode?: string | number;
    status?: number;
    http_code?: number;
  } | null;

  const status = errObj?.http_code ?? errObj?.status ?? errObj?.statusCode;
  const nestedMsg =
    typeof errObj?.error === 'object' && errObj?.error?.message
      ? errObj.error.message
      : typeof errObj?.error === 'string'
      ? errObj.error
      : '';
  const rawMessage =
    rawError instanceof Error
      ? rawError.message
      : errObj?.message || nestedMsg || (typeof rawError === 'string' ? rawError : '');
  const combined = [status ? `[${status}]` : '', rawMessage].filter(Boolean).join(' ');

  if (
    /payload too large|maximum allowed size|exceeded the maximum|entity too large|file size too large|\b413\b/i.test(
      combined
    )
  ) {
    return `Video exceeds the ${MAX_VIDEO_UPLOAD_MB} MB upload limit. Please trim or compress it and try again.`;
  }
  if (/duration|too long|exceeds.*length/i.test(combined)) {
    return `Video exceeds the ${Math.round(MAX_VIDEO_DURATION_SEC / 60)}-minute duration limit. Please trim it and try again.`;
  }
  if (/bandwidth|storage.*limit|quota|credits.*exhausted|plan limit|exceeded.*limit|\b420\b/i.test(combined)) {
    return 'Video service plan limit reached temporarily. Please try again later or contact support.';
  }
  if (/rate limit|too many requests|\b429\b/i.test(combined)) {
    return 'Too many uploads right now. Please wait a moment and try again.';
  }
  if (/invalid api key|unauthorized|invalid signature|forbidden|\b401\b|\b403\b/i.test(combined)) {
    return 'Video upload authorization failed. Please sign in again or contact support.';
  }
  if (/timeout|timed out|abort|failed to fetch|networkerror|econnreset|enotfound/i.test(combined)) {
    return 'Upload interrupted due to a weak or lost internet connection. You can retry when connected.';
  }
  return rawMessage || 'Video upload failed. Please try again.';
}
