export const CHUNK_SIZE_BYTES = 5 * 1024 * 1024; // 5MB chunks
export const MAX_CHUNK_RETRIES = 3;
export const CHUNK_RETRY_DELAY_MS = 3000;

export class ResumableUploadError extends Error {
  uploadSessionId: string;
  nextChunkIndex: number;
  totalChunks: number;
  lastProgressPct: number;
  resumeFile: File;

  constructor(
    message: string,
    opts: {
      uploadSessionId: string;
      nextChunkIndex: number;
      totalChunks: number;
      lastProgressPct: number;
      resumeFile: File;
    }
  ) {
    super(message);
    this.name = 'ResumableUploadError';
    this.uploadSessionId = opts.uploadSessionId;
    this.nextChunkIndex = opts.nextChunkIndex;
    this.totalChunks = opts.totalChunks;
    this.lastProgressPct = opts.lastProgressPct;
    this.resumeFile = opts.resumeFile;
  }
}

export interface ChunkedUploadOptions {
  fileOrUrl: File | string;
  authToken: string | null;
  existingSessionId?: string;
  initialProgressPct?: number;
  progressBasePct?: number;
  progressCeilingPct?: number;
  onSessionCreated?: (info: {
    uploadSessionId: string;
    totalChunks: number;
    resumeFile: File;
  }) => void;
  onProgress?: (
    pct: number,
    info?: { nextChunkIndex: number; totalChunks: number }
  ) => void;
  shouldAbort?: () => boolean;
  signal?: AbortSignal;
}

export interface ChunkedUploadResult {
  url: string;
  fallbackMediaUrl?: string;
  coverUrl?: string;
  mimeType: string;
  bytes: number;
  uploadSessionId: string;
  file?: File;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function fetchWithUploadTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 20_000,
  externalSignal?: AbortSignal
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      ctrl.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function extractUploadErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const json = (await res.json()) as { error?: string; message?: string };
    if (json?.error) return json.error;
    if (json?.message) return json.message;
  } catch {
    // Ignore non-JSON bodies
  }
  return `${fallback} (${res.status})`;
}

async function resolveUploadFile(fileOrUrl: File | string): Promise<File | string> {
  if (typeof fileOrUrl !== 'string') {
    return fileOrUrl;
  }
  if (!fileOrUrl.startsWith('blob:') && !fileOrUrl.startsWith('data:')) {
    return fileOrUrl;
  }
  const res = await fetch(fileOrUrl);
  const blob = await res.blob();
  const ext = blob.type.includes('webm')
    ? 'webm'
    : blob.type.includes('quicktime')
    ? 'mov'
    : 'mp4';
  return new File([blob], `spark-upload-${Date.now()}.${ext}`, {
    type: blob.type || 'video/mp4',
  });
}

async function initUploadSession(params: {
  existingSessionId?: string;
  fileName: string;
  mimeType: string;
  totalBytes: number;
  totalChunks: number;
  authToken: string | null;
  signal?: AbortSignal;
  shouldAbort?: () => boolean;
}): Promise<{
  uploadId: string;
  totalChunks: number;
  uploadedIndices: number[];
  completedResult: {
    url: string;
    fallbackMediaUrl?: string;
    coverUrl?: string;
    mimeType: string;
    bytes: number;
  } | null;
}> {
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= MAX_CHUNK_RETRIES; attempt++) {
    if (params.signal?.aborted || params.shouldAbort?.()) {
      throw new Error('Upload paused or cancelled');
    }
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (params.authToken) {
        headers.Authorization = `Bearer ${params.authToken}`;
      }
      const res = await fetchWithUploadTimeout(
        '/api/videos/upload/init',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            uploadId: params.existingSessionId,
            fileName: params.fileName,
            mimeType: params.mimeType,
            totalBytes: params.totalBytes,
            totalChunks: params.totalChunks,
          }),
        },
        20_000,
        params.signal
      );
      if (!res.ok) {
        const msg = await extractUploadErrorMessage(res, 'Upload init failed');
        if (res.status === 401 || res.status === 403 || res.status === 400) {
          throw new Error(msg);
        }
        throw new Error(msg);
      }
      return (await res.json()) as {
        uploadId: string;
        totalChunks: number;
        uploadedIndices: number[];
        completedResult: {
          url: string;
          fallbackMediaUrl?: string;
          coverUrl?: string;
          mimeType: string;
          bytes: number;
        } | null;
      };
    } catch (err) {
      if (params.signal?.aborted || params.shouldAbort?.()) {
        throw new Error('Upload paused or cancelled');
      }
      lastErr = err instanceof Error ? err : new Error('Upload init failed');
      if (attempt < MAX_CHUNK_RETRIES) {
        await sleep(CHUNK_RETRY_DELAY_MS);
      }
    }
  }
  throw lastErr || new Error('Upload init failed');
}

function sendSingleChunkXhr(params: {
  uploadId: string;
  chunkIndex: number;
  chunkBlob: Blob;
  authToken: string | null;
  signal?: AbortSignal;
  onChunkBytes: (loadedBytes: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    if (params.signal?.aborted) {
      reject(new Error(`Chunk ${params.chunkIndex} aborted`));
      return;
    }
    const xhr = new XMLHttpRequest();
    const onAbortSignal = () => {
      try {
        xhr.abort();
      } catch {
        // Ignore abort errors
      }
    };
    const cleanupSignal = () => {
      params.signal?.removeEventListener('abort', onAbortSignal);
    };
    params.signal?.addEventListener('abort', onAbortSignal, { once: true });

    xhr.open(
      'PUT',
      `/api/videos/upload/chunk/${encodeURIComponent(params.uploadId)}/${params.chunkIndex}`,
      true
    );
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    if (params.authToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${params.authToken}`);
    }
    xhr.timeout = 90000;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        params.onChunkBytes(Math.min(params.chunkBlob.size, ev.loaded));
      }
    };

    xhr.onload = () => {
      cleanupSignal();
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onChunkBytes(params.chunkBlob.size);
        resolve();
      } else {
        reject(new Error(`Chunk ${params.chunkIndex} failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      cleanupSignal();
      reject(new Error(`Chunk ${params.chunkIndex} network error`));
    };
    xhr.onabort = () => {
      cleanupSignal();
      reject(new Error(`Chunk ${params.chunkIndex} aborted`));
    };
    xhr.ontimeout = () => {
      cleanupSignal();
      reject(new Error(`Chunk ${params.chunkIndex} timed out`));
    };

    xhr.send(params.chunkBlob);
  });
}

async function completeUploadSession(
  uploadId: string,
  totalChunks: number,
  authToken: string | null,
  onStatusProgress?: (pct: number) => void,
  shouldAbort?: () => boolean,
  signal?: AbortSignal
): Promise<{
  url: string;
  fallbackMediaUrl?: string;
  coverUrl?: string;
  mimeType: string;
  bytes: number;
}> {
  interface CompleteStatusPayload {
    status?: 'processing' | 'complete' | 'error';
    progress?: number;
    error?: string;
    result?: {
      url: string;
      fallbackMediaUrl?: string;
      coverUrl?: string;
      mimeType: string;
      bytes: number;
    };
    url?: string;
    fallbackMediaUrl?: string;
    coverUrl?: string;
    mimeType?: string;
    bytes?: number;
  }

  let triggerData: CompleteStatusPayload | null = null;
  let lastErr: Error | null = null;

  for (let attempt = 0; attempt <= MAX_CHUNK_RETRIES; attempt++) {
    if (signal?.aborted || shouldAbort?.()) throw new Error('Upload cancelled');
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const res = await fetchWithUploadTimeout(
        `/api/videos/upload/complete/${encodeURIComponent(uploadId)}`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ totalChunks }),
        },
        25_000,
        signal
      );
      if (!res.ok) {
        throw new Error(await extractUploadErrorMessage(res, 'Upload complete failed'));
      }
      triggerData = (await res.json()) as CompleteStatusPayload;
      break;
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error('Upload finalize failed');
      if (attempt < MAX_CHUNK_RETRIES) {
        await sleep(CHUNK_RETRY_DELAY_MS);
      }
    }
  }

  if (!triggerData) {
    throw lastErr || new Error('Upload finalize failed');
  }

  if (triggerData.url) {
    return {
      url: triggerData.url,
      fallbackMediaUrl: triggerData.fallbackMediaUrl,
      coverUrl: triggerData.coverUrl,
      mimeType: triggerData.mimeType || 'video/mp4',
      bytes: triggerData.bytes || 0,
    };
  }
  if (triggerData.status === 'complete' && triggerData.result?.url) {
    return triggerData.result;
  }

  // Poll GET /api/videos/upload/status/:uploadId so long 3-minute videos finalize without proxy timeouts
  let consecutiveFailures = 0;
  const maxPollDurationMs = 10 * 60 * 1000;
  const pollStartedAt = Date.now();

  while (Date.now() - pollStartedAt < maxPollDurationMs) {
    if (signal?.aborted || shouldAbort?.()) throw new Error('Upload cancelled');
    await sleep(1500);
    if (signal?.aborted || shouldAbort?.()) throw new Error('Upload cancelled');

    try {
      const headers: Record<string, string> = {};
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      const statusRes = await fetchWithUploadTimeout(
        `/api/videos/upload/status/${encodeURIComponent(uploadId)}`,
        { headers },
        15_000,
        signal
      );
      if (!statusRes.ok) {
        throw new Error(await extractUploadErrorMessage(statusRes, 'Status poll failed'));
      }
      consecutiveFailures = 0;
      const statusJson = (await statusRes.json()) as CompleteStatusPayload;

      if (statusJson.status === 'complete' && statusJson.result?.url) {
        onStatusProgress?.(98);
        return statusJson.result;
      }
      if (statusJson.status === 'error') {
        throw new Error(statusJson.error || 'Upload finalization failed');
      }

      if (typeof statusJson.progress === 'number') {
        onStatusProgress?.(Math.min(97, Math.max(92, Math.round(statusJson.progress))));
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('finalization failed')) {
        throw err;
      }
      consecutiveFailures++;
      if (consecutiveFailures > 8) {
        throw err instanceof Error ? err : new Error('Status poll timed out');
      }
    }
  }

  throw new Error('Video processing timed out');
}

export async function uploadImageToServer(
  fileOrUrl: File | string,
  authToken: string | null
): Promise<{ url: string; mimeType: string } | null> {
  try {
    let blob: Blob;
    let fileName = 'image.jpg';
    if (typeof fileOrUrl === 'string') {
      if (!fileOrUrl.startsWith('blob:') && !fileOrUrl.startsWith('data:')) {
        return { url: fileOrUrl, mimeType: 'image/jpeg' };
      }
      const res = await fetch(fileOrUrl);
      blob = await res.blob();
      if (blob.type.includes('png')) fileName = 'image.png';
      else if (blob.type.includes('webp')) fileName = 'image.webp';
    } else {
      blob = fileOrUrl;
      fileName = fileOrUrl.name || 'image.jpg';
    }

    const headers: Record<string, string> = {
      'Content-Type': blob.type || 'image/jpeg',
      'x-file-name': fileName,
    };
    if (authToken) {
      headers.Authorization = `Bearer ${authToken}`;
    }

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const upRes = await fetchWithUploadTimeout(
          '/api/images/upload',
          {
            method: 'POST',
            headers,
            body: blob,
          },
          45_000
        );
        if (upRes.ok) {
          const data = (await upRes.json()) as { url?: string; mimeType?: string };
          if (data?.url) {
            return { url: data.url, mimeType: data.mimeType || 'image/jpeg' };
          }
        }
        if (upRes.status >= 400 && upRes.status < 500 && upRes.status !== 408 && upRes.status !== 429) {
          return null;
        }
      } catch {
        // Retry transient network failure
      }
      if (attempt < 2) await sleep(2000);
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 5MB Chunked / Resumable Video Uploader
 * - Splits video into 5MB chunks
 * - Auto-retries each failed chunk up to 3 times with a 3-second wait
 * - Resumes from exact uploaded chunks/percentage without restarting at 0%
 * - Polls async server finalization so 3-minute videos never time out at 92%
 */
export async function uploadVideoChunkedResumable(
  opts: ChunkedUploadOptions
): Promise<ChunkedUploadResult> {
  const resolved = await resolveUploadFile(opts.fileOrUrl);
  if (typeof resolved === 'string') {
    opts.onProgress?.(opts.progressCeilingPct ?? 95);
    return {
      url: resolved,
      mimeType: 'video/mp4',
      bytes: 0,
      uploadSessionId: opts.existingSessionId || 'direct',
    };
  }

  const file = resolved;
  const totalBytes = Math.max(1, file.size);
  const totalChunks = Math.max(1, Math.ceil(totalBytes / CHUNK_SIZE_BYTES));
  const basePct = opts.progressBasePct ?? 18;
  const ceilingPct = opts.progressCeilingPct ?? 92;

  const initRes = await initUploadSession({
    existingSessionId: opts.existingSessionId,
    fileName: file.name || 'upload.mp4',
    mimeType: file.type || 'video/mp4',
    totalBytes,
    totalChunks,
    authToken: opts.authToken,
    signal: opts.signal,
    shouldAbort: opts.shouldAbort,
  });

  const uploadId = initRes.uploadId;
  const effectiveChunks = initRes.totalChunks || totalChunks;
  const uploadedSet = new Set<number>(initRes.uploadedIndices || []);

  opts.onSessionCreated?.({
    uploadSessionId: uploadId,
    totalChunks: effectiveChunks,
    resumeFile: file,
  });

  if (initRes.completedResult?.url) {
    opts.onProgress?.(98, {
      nextChunkIndex: effectiveChunks,
      totalChunks: effectiveChunks,
    });
    return {
      ...initRes.completedResult,
      uploadSessionId: uploadId,
      file,
    };
  }

  const chunkSizeForIndex = (idx: number) => {
    const start = idx * CHUNK_SIZE_BYTES;
    const end = Math.min(totalBytes, start + CHUNK_SIZE_BYTES);
    return Math.max(0, end - start);
  };

  let uploadedBytes = 0;
  uploadedSet.forEach((idx) => {
    uploadedBytes += chunkSizeForIndex(idx);
  });

  let maxEmittedPct = Math.max(
    opts.initialProgressPct ?? 0,
    Math.min(
      ceilingPct,
      Math.round(basePct + (uploadedBytes / totalBytes) * (ceilingPct - basePct))
    )
  );
  opts.onProgress?.(maxEmittedPct, {
    nextChunkIndex: uploadedSet.size,
    totalChunks: effectiveChunks,
  });

  for (let idx = 0; idx < effectiveChunks; idx++) {
    if (opts.signal?.aborted || opts.shouldAbort?.()) {
      throw new Error('Upload cancelled');
    }
    if (uploadedSet.has(idx)) {
      continue;
    }

    const start = idx * CHUNK_SIZE_BYTES;
    const end = Math.min(totalBytes, start + CHUNK_SIZE_BYTES);
    const chunkBlob = file.slice(start, end);

    let chunkSuccess = false;
    let lastError: Error | null = null;

    // Initial attempt + 3 auto-retries with 3-second wait
    for (let attempt = 0; attempt <= MAX_CHUNK_RETRIES; attempt++) {
      if (opts.signal?.aborted || opts.shouldAbort?.()) {
        throw new Error('Upload cancelled');
      }
      try {
        await sendSingleChunkXhr({
          uploadId,
          chunkIndex: idx,
          chunkBlob,
          authToken: opts.authToken,
          signal: opts.signal,
          onChunkBytes: (loaded) => {
            const totalLoaded = Math.min(totalBytes, uploadedBytes + loaded);
            const rawPct = Math.round(
              basePct + (totalLoaded / totalBytes) * (ceilingPct - basePct)
            );
            const pct = Math.max(maxEmittedPct, Math.min(ceilingPct - 1, rawPct));
            if (pct > maxEmittedPct) {
              maxEmittedPct = pct;
              opts.onProgress?.(pct, {
                nextChunkIndex: idx,
                totalChunks: effectiveChunks,
              });
            }
          },
        });
        chunkSuccess = true;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error('Chunk upload failed');
        if (attempt < MAX_CHUNK_RETRIES) {
          await sleep(CHUNK_RETRY_DELAY_MS);
        }
      }
    }

    if (!chunkSuccess) {
      throw new ResumableUploadError(
        lastError?.message || 'Tap to Resume',
        {
          uploadSessionId: uploadId,
          nextChunkIndex: idx,
          totalChunks: effectiveChunks,
          lastProgressPct: maxEmittedPct,
          resumeFile: file,
        }
      );
    }

    uploadedSet.add(idx);
    uploadedBytes += chunkBlob.size;
    const completedPct = Math.max(
      maxEmittedPct,
      Math.min(
        ceilingPct,
        Math.round(basePct + (uploadedBytes / totalBytes) * (ceilingPct - basePct))
      )
    );
    maxEmittedPct = completedPct;
    opts.onProgress?.(completedPct, {
      nextChunkIndex: idx + 1,
      totalChunks: effectiveChunks,
    });
  }

  let result: {
    url: string;
    fallbackMediaUrl?: string;
    coverUrl?: string;
    mimeType: string;
    bytes: number;
  };
  try {
    result = await completeUploadSession(
      uploadId,
      effectiveChunks,
      opts.authToken,
      (pct) => {
        maxEmittedPct = Math.max(maxEmittedPct, pct);
        opts.onProgress?.(maxEmittedPct, {
          nextChunkIndex: effectiveChunks,
          totalChunks: effectiveChunks,
        });
      },
      opts.shouldAbort,
      opts.signal
    );
  } catch (err) {
    throw new ResumableUploadError(
      err instanceof Error ? err.message : 'Tap to Resume',
      {
        uploadSessionId: uploadId,
        nextChunkIndex: effectiveChunks,
        totalChunks: effectiveChunks,
        lastProgressPct: maxEmittedPct,
        resumeFile: file,
      }
    );
  }

  return {
    ...result,
    uploadSessionId: uploadId,
    file,
  };
}
