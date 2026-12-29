import fs from 'node:fs';
import { v2 as cloudinary, UploadApiOptions, UploadApiResponse } from 'cloudinary';
import { classifyVideoServiceError } from '../src/lib/videoPolicy';

export interface CloudinaryEnvConfig {
  configured: boolean;
  hasSignedKeys: boolean;
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  uploadPreset: string;
}

export interface CloudinaryVideoUploadResult {
  secureUrl: string;
  preview480Url?: string;
  full720Url?: string;
  coverUrl?: string;
  publicId: string;
}

export interface CloudinaryMusicUploadResult {
  secureUrl: string;
  durationSec?: number;
  publicId: string;
}

export interface CloudinaryImageUploadResult {
  secureUrl: string;
  publicId: string;
}

const CLOUDINARY_CHUNK_BYTES = 5 * 1024 * 1024; // 5MB chunks

export function getCloudinaryEnvConfig(): CloudinaryEnvConfig {
  const cloudName = (
    process.env.CLOUDINARY_CLOUD_NAME ||
    process.env.VITE_CLOUDINARY_CLOUD_NAME ||
    ''
  ).trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  const uploadPreset = (
    process.env.CLOUDINARY_UPLOAD_PRESET ||
    process.env.VITE_CLOUDINARY_UPLOAD_PRESET ||
    ''
  ).trim();

  const hasSignedKeys = Boolean(cloudName && apiKey && apiSecret);
  const configured = Boolean(cloudName && (hasSignedKeys || uploadPreset));

  return {
    configured,
    hasSignedKeys,
    cloudName,
    apiKey,
    apiSecret,
    uploadPreset,
  };
}

export function isCloudinaryConfigured(): boolean {
  return getCloudinaryEnvConfig().configured;
}

export function isCloudinaryMediaUrl(url?: string | null): boolean {
  if (!url) return false;
  return /res\.cloudinary\.com\//i.test(url);
}

export function buildCloudinary480pUrl(url: string): string | undefined {
  if (!isCloudinaryMediaUrl(url) || !/\/video\/upload\//i.test(url)) {
    return undefined;
  }
  const replaced = url.replace(
    /\/video\/upload\//i,
    '/video/upload/h_480,c_limit,q_auto:good,vc_h264,f_mp4/'
  );
  const [base, query] = replaced.split('?');
  const mp4Base = base.replace(/\.(webm|mov|mkv|avi|3gp|m4v)$/i, '.mp4');
  return query ? `${mp4Base}?${query}` : mp4Base;
}

export function buildCloudinary720pUrl(url: string): string | undefined {
  if (!isCloudinaryMediaUrl(url) || !/\/video\/upload\//i.test(url)) {
    return undefined;
  }
  const replaced = url.replace(
    /\/video\/upload\//i,
    '/video/upload/h_720,c_limit,q_auto:good,vc_h264,f_mp4/'
  );
  const [base, query] = replaced.split('?');
  const mp4Base = base.replace(/\.(webm|mov|mkv|avi|3gp|m4v)$/i, '.mp4');
  return query ? `${mp4Base}?${query}` : mp4Base;
}

export function buildCloudinaryPosterUrl(url: string): string | undefined {
  if (!isCloudinaryMediaUrl(url) || !/\/video\/upload\//i.test(url)) {
    return undefined;
  }
  const withTransform = url.replace(
    /\/video\/upload\//i,
    '/video/upload/so_0.3,h_640,c_limit,q_auto,f_jpg/'
  );
  return withTransform.replace(/\.(mp4|webm|mov|mkv|avi|3gp|m4v)(\?.*)?$/i, '.jpg$2');
}

function configureCloudinarySdk(): CloudinaryEnvConfig {
  const cfg = getCloudinaryEnvConfig();
  cloudinary.config({
    cloud_name: cfg.cloudName,
    api_key: cfg.apiKey,
    api_secret: cfg.apiSecret,
    secure: true,
  });
  return cfg;
}

function runUploadLargePromise(
  source: string,
  options: UploadApiOptions
): Promise<UploadApiResponse> {
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload_large(source, options, (err, result) => {
      if (err) {
        reject(err);
        return;
      }
      if (!result) {
        reject(new Error('Cloudinary upload_large returned empty response'));
        return;
      }
      resolve(result);
    });
  });
}

async function uploadWithSdk(
  filePathOrUrl: string,
  options: UploadApiOptions
): Promise<UploadApiResponse | null> {
  const cfg = configureCloudinarySdk();
  if (!cfg.configured) return null;

  const isRemoteUrl = /^https?:\/\//i.test(filePathOrUrl);
  const fileSize = !isRemoteUrl && fs.existsSync(filePathOrUrl) ? fs.statSync(filePathOrUrl).size : 0;

  if (!cfg.hasSignedKeys && cfg.uploadPreset && !isRemoteUrl) {
    return cloudinary.uploader.unsigned_upload(filePathOrUrl, cfg.uploadPreset, options);
  }

  if (!isRemoteUrl && fileSize > 15 * 1024 * 1024) {
    return runUploadLargePromise(filePathOrUrl, {
      ...options,
      chunk_size: CLOUDINARY_CHUNK_BYTES,
    });
  }

  return cloudinary.uploader.upload(filePathOrUrl, options);
}

let lastCloudinaryError: string | null = null;

export function getLastCloudinaryError(): string | null {
  return lastCloudinaryError;
}

/**
 * Upload video to Cloudinary folder `spark/videos`.
 * To conserve free-plan transformation credits, only requests a single 480p fallback
 * eager transform when needed, and skips eager transforms entirely for already compact H.264 MP4s.
 */
export async function uploadVideoToCloudinary(
  filePathOrUrl: string,
  options?: { skipEagerTransforms?: boolean }
): Promise<CloudinaryVideoUploadResult | null> {
  if (!isCloudinaryConfigured()) return null;
  try {
    lastCloudinaryError = null;
    const uploadOptions: UploadApiOptions = {
      folder: 'spark/videos',
      resource_type: 'video',
    };
    if (!options?.skipEagerTransforms) {
      uploadOptions.eager = [
        {
          width: 854,
          height: 480,
          crop: 'limit',
          video_codec: 'h264',
          quality: 'auto:good',
          format: 'mp4',
        },
      ];
      uploadOptions.eager_async = true;
    }

    const result = await uploadWithSdk(filePathOrUrl, uploadOptions);

    if (!result?.secure_url) return null;

    const eagerList = Array.isArray(result.eager) ? result.eager : [];
    const preview480Url = options?.skipEagerTransforms
      ? result.secure_url
      : eagerList[0]?.secure_url || buildCloudinary480pUrl(result.secure_url);
    const full720Url = options?.skipEagerTransforms
      ? result.secure_url
      : buildCloudinary720pUrl(result.secure_url);

    // Prefer immediate playable MP4 secure_url (or 720p transform only if original is .webm)
    const primaryUrl = result.secure_url.toLowerCase().endsWith('.webm')
      ? buildCloudinary720pUrl(result.secure_url) || result.secure_url
      : result.secure_url;

    return {
      secureUrl: primaryUrl,
      preview480Url,
      full720Url,
      coverUrl: buildCloudinaryPosterUrl(primaryUrl),
      publicId: result.public_id,
    };
  } catch (err) {
    const friendly = classifyVideoServiceError(err);
    lastCloudinaryError = friendly;
    console.error('[Cloudinary] Video upload error:', friendly);
    return null;
  }
}

/**
 * Upload full-length music/audio track to Cloudinary folder `spark/music`.
 */
export async function uploadMusicToCloudinary(
  filePathOrUrl: string
): Promise<CloudinaryMusicUploadResult | null> {
  if (!isCloudinaryConfigured()) return null;
  try {
    lastCloudinaryError = null;
    const result = await uploadWithSdk(filePathOrUrl, {
      folder: 'spark/music',
      resource_type: 'video',
    });
    if (!result?.secure_url) return null;
    const rawDur = (result as UploadApiResponse & { duration?: number }).duration;
    return {
      secureUrl: result.secure_url,
      durationSec: typeof rawDur === 'number' && rawDur > 0 ? Math.round(rawDur) : undefined,
      publicId: result.public_id,
    };
  } catch (err) {
    const friendly = classifyVideoServiceError(err);
    lastCloudinaryError = friendly;
    console.error('[Cloudinary] Music upload error:', friendly);
    return null;
  }
}

/**
 * Upload image/thumbnail to Cloudinary folder `spark/images`.
 */
export async function uploadImageToCloudinary(
  filePathOrUrl: string
): Promise<CloudinaryImageUploadResult | null> {
  if (!isCloudinaryConfigured()) return null;
  try {
    lastCloudinaryError = null;
    const result = await uploadWithSdk(filePathOrUrl, {
      folder: 'spark/images',
      resource_type: 'image',
    });
    if (!result?.secure_url) return null;
    return {
      secureUrl: result.secure_url,
      publicId: result.public_id,
    };
  } catch (err) {
    const friendly = classifyVideoServiceError(err);
    lastCloudinaryError = friendly;
    console.error('[Cloudinary] Image upload error:', friendly);
    return null;
  }
}

/**
 * Fetch storage, bandwidth, and transformation usage from Cloudinary Admin API.
 * Requires server-side signed credentials (never exposed to clients).
 */
export async function getCloudinaryUsage(): Promise<{
  provider: string;
  available: boolean;
  plan?: string;
  creditsUsed?: number;
  creditsLimit?: number;
  creditsPercentUsed?: number;
  storageUsedBytes?: number;
  storageLimitBytes?: number;
  bandwidthUsedBytes?: number;
  bandwidthLimitBytes?: number;
  transformationsUsed?: number;
  transformationsLimit?: number;
  note?: string;
}> {
  const cfg = getCloudinaryEnvConfig();
  if (!cfg.configured) {
    return {
      provider: 'cloudinary',
      available: false,
      note: 'Cloudinary is not configured in server environment variables.',
    };
  }
  if (!cfg.hasSignedKeys) {
    return {
      provider: 'cloudinary',
      available: false,
      note: 'Usage metrics require server-side CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.',
    };
  }
  try {
    configureCloudinarySdk();
    const raw = (await cloudinary.api.usage()) as {
      plan?: string;
      credits?: { usage?: number; limit?: number; used_percent?: number };
      storage?: { usage?: number; limit?: number };
      bandwidth?: { usage?: number; limit?: number };
      transformations?: { usage?: number; limit?: number };
    };
    return {
      provider: 'cloudinary',
      available: true,
      plan: raw?.plan,
      creditsUsed: raw?.credits?.usage,
      creditsLimit: raw?.credits?.limit,
      creditsPercentUsed: raw?.credits?.used_percent,
      storageUsedBytes: raw?.storage?.usage,
      storageLimitBytes: raw?.storage?.limit,
      bandwidthUsedBytes: raw?.bandwidth?.usage,
      bandwidthLimitBytes: raw?.bandwidth?.limit,
      transformationsUsed: raw?.transformations?.usage,
      transformationsLimit: raw?.transformations?.limit,
    };
  } catch (err) {
    return {
      provider: 'cloudinary',
      available: false,
      note: classifyVideoServiceError(err),
    };
  }
}
