export interface CloudinaryPublicConfig {
  configured: boolean;
  cloudName: string;
  uploadPreset: string;
}

const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
const ENV_CLOUD_NAME = metaEnv.VITE_CLOUDINARY_CLOUD_NAME || '';
const ENV_UPLOAD_PRESET = metaEnv.VITE_CLOUDINARY_UPLOAD_PRESET || '';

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

/**
 * Given a Cloudinary video URL, build a universal 480p MP4 H.264 fallback URL.
 * Also supports converting standard Cloudinary video URLs with existing transforms.
 */
export function getCloudinary480pFallbackUrl(url?: string | null): string | null {
  if (!url || !isCloudinaryUrl(url)) return null;
  if (!/\/video\/upload\//i.test(url)) return null;
  // Already has h_480 fallback transform
  if (/\/video\/upload\/[^/]*h_480/i.test(url)) return url;

  const replaced = url.replace(
    /\/video\/upload\//i,
    '/video/upload/h_480,c_limit,q_auto:good,vc_h264,f_mp4/'
  );
  // Ensure .mp4 extension at end for maximum mobile/WebView compatibility
  const [base, query] = replaced.split('?');
  const mp4Base = base.replace(/\.(webm|mov|mkv|avi|3gp|m4v)$/i, '.mp4');
  return query ? `${mp4Base}?${query}` : mp4Base;
}

export function getCloudinaryVideoPosterUrl(url?: string | null): string | null {
  if (!url || !isCloudinaryUrl(url)) return null;
  if (!/\/video\/upload\//i.test(url)) return null;
  const withTransform = url.replace(
    /\/video\/upload\//i,
    '/video/upload/so_0.3,h_640,c_limit,q_auto,f_jpg/'
  );
  return withTransform.replace(/\.(mp4|webm|mov|mkv|avi|3gp|m4v)(\?.*)?$/i, '.jpg$2');
}

export async function getCloudinaryConfig(): Promise<CloudinaryPublicConfig> {
  if (cachedConfig) return cachedConfig;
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
      cachedConfig = {
        configured: Boolean(data.configured && data.cloudName),
        cloudName: String(data.cloudName || ''),
        uploadPreset: String(data.uploadPreset || ''),
      };
      return cachedConfig;
    }
  } catch {
    // Fallback below
  }
  return {
    configured: Boolean(ENV_CLOUD_NAME),
    cloudName: ENV_CLOUD_NAME,
    uploadPreset: ENV_UPLOAD_PRESET,
  };
}
