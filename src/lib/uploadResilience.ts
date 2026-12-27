import { VideoCategory } from '../types';

const PENDING_UPLOAD_KEY = 'spark_pending_upload_v1';
const OFFLINE_QUEUE_KEY = 'spark_offline_upload_queue_v1';
const IDB_DB_NAME = 'spark_offline_uploads_db';
const IDB_STORE_NAME = 'upload_blobs';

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
  waitingNetwork?: boolean;
  liteMode?: boolean;
  fileSizeBytes?: number;
  userId?: string;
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

export function getOfflineUploadQueue(): PendingUploadDraft[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PendingUploadDraft[];
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - 48 * 60 * 60 * 1000;
    return parsed.filter((item) => item && item.id && (item.savedAt || 0) > cutoff);
  } catch {
    return [];
  }
}

export function enqueueOfflineUpload(draft: PendingUploadDraft): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = getOfflineUploadQueue().filter((d) => d.id !== draft.id);
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify([draft, ...existing].slice(0, 10)));
  } catch {
    // Ignore storage quota errors
  }
}

export function removeOfflineUpload(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    const next = getOfflineUploadQueue().filter((d) => d.id !== id);
    if (next.length === 0) {
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
    } else {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore
  }
  void removeOfflineUploadBlob(id);
}

function openOfflineBlobDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          db.createObjectStore(IDB_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveOfflineUploadBlob(id: string, file: File): Promise<void> {
  const db = await openOfflineBlobDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).put(file, id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadOfflineUploadBlob(id: string): Promise<File | null> {
  const db = await openOfflineBlobDb();
  if (!db) return null;
  return await new Promise<File | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const req = tx.objectStore(IDB_STORE_NAME).get(id);
      req.onsuccess = () => {
        db.close();
        resolve(req.result instanceof File ? req.result : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function removeOfflineUploadBlob(id: string): Promise<void> {
  const db = await openOfflineBlobDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      tx.objectStore(IDB_STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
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
