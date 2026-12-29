import {
  buildCloudinary480pUrl,
  buildCloudinaryPosterUrl,
  CloudinaryImageUploadResult,
  CloudinaryMusicUploadResult,
  CloudinaryVideoUploadResult,
  getCloudinaryEnvConfig,
  getCloudinaryUsage,
  getLastCloudinaryError,
  isCloudinaryConfigured,
  uploadImageToCloudinary,
  uploadMusicToCloudinary,
  uploadVideoToCloudinary,
} from './cloudinary';

export interface VideoStorageUsageSnapshot {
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
}

export interface VideoUploadOptions {
  /** Skip eager transformations when source video is already compact H.264 MP4 <= 720p */
  skipEagerTransforms?: boolean;
}

export interface VideoStorageProvider {
  readonly name: string;
  isConfigured(): boolean;
  hasSignedAdminAccess(): boolean;
  uploadVideo(
    filePathOrUrl: string,
    options?: VideoUploadOptions
  ): Promise<CloudinaryVideoUploadResult | null>;
  uploadImage(filePathOrUrl: string): Promise<CloudinaryImageUploadResult | null>;
  uploadAudio(filePathOrUrl: string): Promise<CloudinaryMusicUploadResult | null>;
  buildPreviewUrl(url: string): string | undefined;
  buildPosterUrl(url: string): string | undefined;
  getUsage(): Promise<VideoStorageUsageSnapshot>;
  getLastError(): string | null;
}

/**
 * Default SPARK video storage provider backed by Cloudinary.
 * Routes and handlers depend on this interface so a future storage
 * provider can be plugged in without rebuilding the application.
 */
export const cloudinaryVideoStorageProvider: VideoStorageProvider = {
  name: 'cloudinary',
  isConfigured: () => isCloudinaryConfigured(),
  hasSignedAdminAccess: () => getCloudinaryEnvConfig().hasSignedKeys,
  uploadVideo: (filePathOrUrl, options) =>
    uploadVideoToCloudinary(filePathOrUrl, options),
  uploadImage: (filePathOrUrl) => uploadImageToCloudinary(filePathOrUrl),
  uploadAudio: (filePathOrUrl) => uploadMusicToCloudinary(filePathOrUrl),
  buildPreviewUrl: (url) => buildCloudinary480pUrl(url),
  buildPosterUrl: (url) => buildCloudinaryPosterUrl(url),
  getUsage: () => getCloudinaryUsage(),
  getLastError: () => getLastCloudinaryError(),
};

export function getVideoStorageProvider(): VideoStorageProvider {
  return cloudinaryVideoStorageProvider;
}
