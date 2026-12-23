import { VideoCategory } from '../types';

const PENDING_UPLOAD_KEY = 'spark_pending_upload_v1';

export interface PendingUploadDraft {
  id: string;
  title: string;
  caption: string;
  hashtags: string[];
  category: VideoCategory;
  mediaUrl: string;
  isVideoFile: boolean;
  soundId?: string;
  soundName: string;
  soundPreviewUrl?: string;
  soundDurationSec?: number;
  soundVolume?: number;
  originalVolume?: number;
  soundStartSec?: number;
  qualityLabel: string;
  savedAt: number;
  attempts: number;
  lastError?: string;
}

export function savePendingUpload(draft: PendingUploadDraft): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(PENDING_UPLOAD_KEY, JSON.stringify(draft));
  } catch {
    // Ignore quota errors on low-end devices cleanly
  }
}

export function getPendingUpload(): PendingUploadDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(PENDING_UPLOAD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingUploadDraft;
    if (!parsed || !parsed.mediaUrl) return null;
    // Discard drafts older than 24h
    if (Date.now() - (parsed.savedAt || 0) > 24 * 60 * 60 * 1000) {
      clearPendingUpload();
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearPendingUpload(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(PENDING_UPLOAD_KEY);
  } catch {
    // Ignore
  }
}

export async function runWithNetworkRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export function isSlowConnection(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as unknown as {
    connection?: { effectiveType?: string; saveData?: boolean };
  }).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  return conn.effectiveType === '2g' || conn.effectiveType === 'slow-2g' || conn.effectiveType === '3g';
}
