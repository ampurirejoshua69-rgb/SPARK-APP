import { SPARK_DOWNLOAD_LOGO } from '../data/seedData';
import { VideoPost } from '../types';
import { isNativeCapacitor } from './nativePlatform';

export const SPARK_ENDING_SOUND_URL = '/spark_ending_sound.mp3';

export interface DownloadProgressInfo {
  progress: number; // 0..100 integer
  stage: 'fetching' | 'processing' | 'saving' | 'complete';
  message: string;
}

const CANVAS_WIDTH = 720;
const CANVAS_HEIGHT = 1280;
const OUTRO_DURATION_MS = 1500;
const PHOTO_REEL_DURATION_MS = 3500;
const MAX_VIDEO_EXPORT_SEC = 90;
const EXPORT_POLL_INTERVAL_MS = 400;
const EXPORT_MAX_WAIT_MS = 180_000;

function formatCreatorHandle(creatorHandle: string): string {
  const cleaned = (creatorHandle || '@spark').trim().replace(/^@+/, '');
  return `@${cleaned || 'spark'}`;
}

function formatCreatorDisplayName(creatorName: string | undefined, formattedHandle: string): string {
  const cleaned = (creatorName || '').trim();
  if (cleaned) return cleaned;
  return formattedHandle.replace(/^@+/, '') || 'Creator';
}

function truncateText(value: string, maxLen: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}…`;
}

function inferExtensionFromUrlOrMime(
  url: string,
  mime: string,
  isVideoFile: boolean
): string {
  const cleanMime = mime.toLowerCase().split(';')[0].trim();
  if (cleanMime === 'video/mp4' || cleanMime === 'video/x-m4v') return 'mp4';
  if (cleanMime === 'video/quicktime') return 'mov';
  if (cleanMime === 'video/webm') return 'webm';
  if (cleanMime === 'video/x-matroska') return 'mkv';
  if (cleanMime === 'video/3gpp') return '3gp';
  if (cleanMime === 'image/jpeg' || cleanMime === 'image/jpg') return 'jpg';
  if (cleanMime === 'image/png') return 'png';
  if (cleanMime === 'image/webp') return 'webp';

  if (!url.startsWith('data:') && !url.startsWith('blob:')) {
    const cleanPath = url.split('?')[0].split('#')[0].toLowerCase();
    const match = cleanPath.match(/\.([a-z0-9]{2,5})$/);
    if (match) {
      const ext = match[1];
      if (['mp4', 'mov', 'webm', 'm4v', 'mkv', '3gp', 'jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
        return ext === 'jpeg' ? 'jpg' : ext;
      }
    }
  }

  return isVideoFile ? 'mp4' : 'jpg';
}

function triggerBrowserFileSave(blob: Blob, filename: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}

async function fetchDirectBlob(
  url: string,
  onProgress?: (info: DownloadProgressInfo) => void,
  startPct = 10,
  endPct = 30
): Promise<{ blob: Blob; mime: string }> {
  if (url.startsWith('data:') || url.startsWith('blob:')) {
    onProgress?.({
      progress: startPct,
      stage: 'fetching',
      message: `Downloading video ${startPct}%...`,
    });
    const res = await fetchWithExportTimeout(url, {}, 30_000);
    if (!res.ok) {
      throw new Error(`Failed to read local video (${res.status})`);
    }
    const blob = await res.blob();
    return { blob, mime: blob.type || 'video/mp4' };
  }

  onProgress?.({
    progress: startPct,
    stage: 'fetching',
    message: `Downloading video ${startPct}%...`,
  });

  const controller = new AbortController();
  let idleTimer = window.setTimeout(() => controller.abort(), 35_000);
  const bumpIdleTimer = () => {
    window.clearTimeout(idleTimer);
    idleTimer = window.setTimeout(() => controller.abort(), 35_000);
  };

  try {
    const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Failed to fetch file (${res.status})`);
    }

    const mime = res.headers.get('content-type') || '';
    const totalBytes = Number(res.headers.get('content-length') || 0);

    if (!res.body) {
      const rawBlob = await res.blob();
      return { blob: rawBlob, mime: rawBlob.type || mime };
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let receivedBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bumpIdleTimer();
      if (value && value.byteLength > 0) {
        const copy = new Uint8Array(value.byteLength);
        copy.set(value);
        chunks.push(copy);
        receivedBytes += value.byteLength;

        let pct = startPct + 2;
        if (totalBytes > 0) {
          pct = Math.min(
            endPct,
            Math.max(startPct, startPct + Math.round((receivedBytes / totalBytes) * (endPct - startPct)))
          );
        } else {
          pct = Math.min(endPct - 1, startPct + chunks.length);
        }

        onProgress?.({
          progress: pct,
          stage: 'fetching',
          message: `Downloading video ${pct}%...`,
        });
      }
    }

    if (receivedBytes === 0) {
      throw new Error('Downloaded file was empty');
    }

    const effectiveMime = mime || 'video/mp4';
    const blob = new Blob(chunks, { type: effectiveMime });
    return { blob, mime: effectiveMime };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Could not complete download. Please try again.');
    }
    throw err;
  } finally {
    window.clearTimeout(idleTimer);
  }
}

export function isVideoPost(video: Partial<VideoPost>): boolean {
  if (video.isVideoFile === true) return true;
  const url = (video.mediaUrl || '').toLowerCase().split('?')[0].split('#')[0];
  if (url.startsWith('blob:') || url.startsWith('data:video')) return true;
  if (/\.(mp4|mov|webm|m4v|mkv|3gp)($|\?)/i.test(url)) return true;
  if (url.includes('/storage/v1/object/public/videos/')) return true;
  if (video.isVideoFile !== false && !/\.(jpg|jpeg|png|webp|gif|svg)($|\?)/i.test(url)) {
    return true;
  }
  return false;
}

function loadImageSafe(src: string, timeoutMs = 3500): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, timeoutMs);

    img.onload = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(img);
      }
    };
    img.onerror = () => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(null);
      }
    };
    img.src = src;
  });
}

async function decodeSparkEndingAudio(audioCtx: AudioContext): Promise<AudioBuffer | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);
    const res = await fetch(SPARK_ENDING_SOUND_URL, { signal: controller.signal });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    return await audioCtx.decodeAudioData(arr);
  } catch {
    return null;
  }
}

function scheduleSparkEndingSound(
  audioCtx: AudioContext,
  dest: MediaStreamAudioDestinationNode,
  decodedBuffer: AudioBuffer | null
): void {
  const now = audioCtx.currentTime;
  if (decodedBuffer) {
    try {
      const source = audioCtx.createBufferSource();
      source.buffer = decodedBuffer;
      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(1.0, now);
      gain.gain.setValueAtTime(1.0, now + 1.28);
      gain.gain.linearRampToValueAtTime(0.01, now + 1.5);
      source.connect(gain);
      gain.connect(dest);
      source.start(now, 0, 1.5);
      return;
    } catch {
      // Fall through to synth chime
    }
  }

  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now + idx * 0.12);
    gain.gain.setValueAtTime(0.001, now + idx * 0.12);
    gain.gain.exponentialRampToValueAtTime(0.15, now + idx * 0.12 + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now + idx * 0.12);
    osc.stop(now + 1.5);
  });
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawSparkVectorBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  ctx.save();
  const grad = ctx.createLinearGradient(x, y, x + size, y + size);
  grad.addColorStop(0, '#8000FF');
  grad.addColorStop(1, '#FF8A00');
  drawRoundedRectPath(ctx, x, y, size, size, size * 0.24);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.56, y + size * 0.16);
  ctx.lineTo(x + size * 0.28, y + size * 0.54);
  ctx.lineTo(x + size * 0.49, y + size * 0.54);
  ctx.lineTo(x + size * 0.42, y + size * 0.84);
  ctx.lineTo(x + size * 0.74, y + size * 0.44);
  ctx.lineTo(x + size * 0.52, y + size * 0.44);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawBottomRightWatermark(
  ctx: CanvasRenderingContext2D,
  logoImg: HTMLImageElement | null,
  formattedHandle: string,
  displayName: string,
  width: number,
  height: number
): void {
  ctx.save();
  const marginX = 20;
  const marginY = 24;
  const logoSize = 52;
  const badgeH = 72;

  const safeName = truncateText(displayName, 22);
  const safeHandle = truncateText(`${formattedHandle} · SPARK`, 28);

  ctx.font = '800 18px system-ui, -apple-system, sans-serif';
  const nameW = ctx.measureText(safeName).width;
  ctx.font = '700 14px system-ui, -apple-system, sans-serif';
  const handleW = ctx.measureText(safeHandle).width;

  const badgeW = Math.min(width - marginX * 2, Math.max(220, logoSize + 32 + Math.max(nameW, handleW)));
  const badgeX = width - badgeW - marginX;
  const badgeY = height - badgeH - marginY;

  drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 16);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  ctx.stroke();

  const logoX = badgeX + 10;
  const logoY = badgeY + (badgeH - logoSize) / 2;

  if (logoImg && logoImg.naturalWidth > 0) {
    ctx.save();
    drawRoundedRectPath(ctx, logoX, logoY, logoSize, logoSize, 13);
    ctx.clip();
    ctx.drawImage(logoImg, logoX, logoY, logoSize, logoSize);
    ctx.restore();
  } else {
    drawSparkVectorBadge(ctx, logoX, logoY, logoSize);
  }

  const textX = logoX + logoSize + 12;
  const maxTextW = badgeW - (logoSize + 30);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '800 18px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(safeName, textX, badgeY + 26, maxTextW);

  ctx.font = '700 14px system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#E9D5FF';
  ctx.fillText(safeHandle, textX, badgeY + 49, maxTextW);
  ctx.restore();
}

function drawMediaCover(
  ctx: CanvasRenderingContext2D,
  media: HTMLVideoElement | HTMLImageElement,
  mediaW: number,
  mediaH: number,
  canvasW: number,
  canvasH: number
): void {
  if (!mediaW || !mediaH) return;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvasW, canvasH);

  const coverScale = Math.max(canvasW / mediaW, canvasH / mediaH);
  const coverW = mediaW * coverScale;
  const coverH = mediaH * coverScale;
  const coverX = (canvasW - coverW) / 2;
  const coverY = (canvasH - coverH) / 2;
  ctx.drawImage(media, coverX, coverY, coverW, coverH);
}

function drawSparkOutroFrame(
  ctx: CanvasRenderingContext2D,
  logoImg: HTMLImageElement | null,
  width: number,
  height: number,
  tNorm: number
): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  // Fade in quickly over 0.10s, fade out smoothly over last 0.18s of 1.5s splash
  const tSec = tNorm * (OUTRO_DURATION_MS / 1000);
  const alphaIn = Math.min(1, tSec / 0.1);
  const alphaOut = tSec > 1.32 ? Math.max(0, 1 - (tSec - 1.32) / 0.18) : 1;
  ctx.globalAlpha = Math.min(alphaIn, alphaOut);

  // Energetic splash scale curve matching server FFmpeg outro
  let scale = 1.0;
  if (tSec < 0.22) {
    scale = 0.4 + 0.74 * (tSec / 0.22);
  } else if (tSec < 0.38) {
    scale = 1.14 - 0.17 * ((tSec - 0.22) / 0.16);
  } else if (tSec < 0.52) {
    scale = 0.97 + 0.03 * ((tSec - 0.38) / 0.14);
  }

  const baseSize = Math.round(Math.min(width, height) * 0.64);
  const logoSize = Math.round(baseSize * scale);
  const bounceY = tSec < 0.25 ? Math.round(height * 0.018 * Math.sin((tSec * Math.PI) / 0.25)) : 0;

  const lx = Math.round((width - logoSize) / 2);
  const ly = Math.round((height - logoSize) / 2 - bounceY);

  if (logoImg && logoImg.naturalWidth > 0) {
    ctx.save();
    drawRoundedRectPath(ctx, lx, ly, logoSize, logoSize, Math.round(logoSize * 0.22));
    ctx.clip();
    ctx.drawImage(logoImg, lx, ly, logoSize, logoSize);
    ctx.restore();
  } else {
    drawSparkVectorBadge(ctx, lx, ly, logoSize);
  }
  ctx.restore();
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Ignore
    }
  }
  return '';
}

async function fetchWithExportTimeout(
  input: string,
  init: RequestInit = {},
  timeoutMs = 20_000
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: ctrl.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

async function exportViaServerFfmpeg(
  video: VideoPost,
  filename: string,
  formattedHandle: string,
  displayName: string,
  onProgress?: (info: DownloadProgressInfo) => void
): Promise<{ blob: Blob; filename: string } | null> {
  let jobId: string | null = null;
  const candidateUrls = [
    video.mediaUrl,
    ...(video.fallbackMediaUrl && video.fallbackMediaUrl !== video.mediaUrl
      ? [video.fallbackMediaUrl]
      : []),
  ];

  if (video.mediaUrl.startsWith('blob:')) {
    onProgress?.({
      progress: 8,
      stage: 'fetching',
      message: 'Preparing video 8%...',
    });
    const res = await fetchWithExportTimeout(video.mediaUrl, {}, 30_000);
    if (!res.ok) return null;
    const rawBlob = await res.blob();
    const qs = new URLSearchParams({
      filename,
      creatorHandle: formattedHandle,
      creatorName: displayName,
    });
    if (typeof video.trimStartSec === 'number') {
      qs.set('trimStartSec', String(video.trimStartSec));
    }
    if (typeof video.trimEndSec === 'number') {
      qs.set('trimEndSec', String(video.trimEndSec));
    }
    if (typeof video.originalVolume === 'number') {
      qs.set('originalVolume', String(video.originalVolume));
    }

    onProgress?.({
      progress: 16,
      stage: 'processing',
      message: 'Adding SPARK watermark & 1.5s splash...',
    });

    const uploadRes = await fetchWithExportTimeout(
      `/api/videos/export-blob?${qs.toString()}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': rawBlob.type || 'application/octet-stream',
        },
        body: rawBlob,
      },
      90_000
    );
    if (!uploadRes.ok) return null;
    const data = (await uploadRes.json()) as { jobId?: string };
    jobId = data.jobId || null;
  } else {
    onProgress?.({
      progress: 12,
      stage: 'processing',
      message: 'Adding SPARK watermark & 1.5s splash...',
    });
    for (const candidateUrl of candidateUrls) {
      try {
        const startRes = await fetchWithExportTimeout(
          '/api/videos/export',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              mediaUrl: candidateUrl,
              filename,
              creatorHandle: formattedHandle,
              creatorName: displayName,
              trimStartSec: video.trimStartSec,
              trimEndSec: video.trimEndSec,
              originalVolume: video.originalVolume,
            }),
          },
          15_000
        );
        if (startRes.ok) {
          const data = (await startRes.json()) as { jobId?: string };
          if (data.jobId) {
            jobId = data.jobId;
            break;
          }
        }
      } catch {
        // Try next candidate URL
      }
    }
  }

  if (!jobId) return null;

  const startedAt = Date.now();
  let resolvedFilename = filename;
  let consecutivePollErrors = 0;

  while (Date.now() - startedAt < EXPORT_MAX_WAIT_MS) {
    await new Promise((r) => window.setTimeout(r, EXPORT_POLL_INTERVAL_MS));
    let statusRes: Response;
    try {
      statusRes = await fetchWithExportTimeout(
        `/api/videos/export/${encodeURIComponent(jobId)}/status`,
        { cache: 'no-store' },
        10_000
      );
    } catch {
      consecutivePollErrors++;
      if (consecutivePollErrors >= 4) return null;
      continue;
    }
    if (!statusRes.ok) {
      if (statusRes.status === 404) return null;
      consecutivePollErrors++;
      if (consecutivePollErrors >= 4) return null;
      continue;
    }
    consecutivePollErrors = 0;
    const statusData = (await statusRes.json()) as {
      status?: 'queued' | 'processing' | 'done' | 'error';
      progress?: number;
      error?: string;
      filename?: string;
    };

    if (statusData.filename) {
      resolvedFilename = statusData.filename;
    }

    if (statusData.status === 'error') {
      throw new Error(statusData.error || 'Server video export failed');
    }

    const mappedPct = Math.min(92, Math.max(18, Math.round(statusData.progress ?? 20)));
    onProgress?.({
      progress: mappedPct,
      stage: 'processing',
      message: `Adding watermark & splash ${mappedPct}%...`,
    });

    if (statusData.status === 'done') {
      onProgress?.({
        progress: 94,
        stage: 'saving',
        message: 'Saving MP4 to gallery 94%...',
      });
      const fileRes = await fetchWithExportTimeout(
        `/api/videos/export/${encodeURIComponent(jobId)}/file`,
        { cache: 'no-store' },
        90_000
      );
      if (!fileRes.ok) return null;
      const mp4Blob = await fileRes.blob();
      if (!mp4Blob || mp4Blob.size < 1024) return null;
      return {
        blob: new Blob([mp4Blob], { type: 'video/mp4' }),
        filename: resolvedFilename,
      };
    }
  }

  return null;
}

async function bakeWatermarkedVideoWithOutroFast(
  rawBlob: Blob,
  isVideo: boolean,
  creatorHandle: string,
  displayName: string,
  videoMeta: VideoPost,
  onProgress?: (info: DownloadProgressInfo) => void
): Promise<{ blob: Blob; mime: string } | null> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof canvas.captureStream !== 'function') {
    return null;
  }

  const AudioCtxClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtxClass) {
    return null;
  }

  const formattedHandle = formatCreatorHandle(creatorHandle);
  const logoImg = await loadImageSafe(SPARK_DOWNLOAD_LOGO, 2500);
  const audioCtx = new AudioCtxClass();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }
  const audioDest = audioCtx.createMediaStreamDestination();
  const keepAliveOsc = audioCtx.createOscillator();
  const keepAliveGain = audioCtx.createGain();
  keepAliveGain.gain.value = 0.0001;
  keepAliveOsc.connect(keepAliveGain);
  keepAliveGain.connect(audioDest);
  keepAliveOsc.start();

  const outroSoundBuffer = await decodeSparkEndingAudio(audioCtx);
  const objectUrl = URL.createObjectURL(rawBlob);
  let videoEl: HTMLVideoElement | null = null;
  let activeRecorder: MediaRecorder | null = null;

  let timeoutHandle: number | null = null;
  const timeoutPromise = new Promise<null>((resolve) => {
    timeoutHandle = window.setTimeout(
      () => resolve(null),
      (MAX_VIDEO_EXPORT_SEC + 20) * 1000
    );
  });

  const renderPromise = (async () => {
    const canvasStream = canvas.captureStream(30);
    const combinedTracks = [
      ...canvasStream.getVideoTracks(),
      ...audioDest.stream.getAudioTracks(),
    ];
    const combinedStream = new MediaStream(combinedTracks);

    const preferredMime = pickRecorderMimeType();
    const rec = preferredMime
      ? new MediaRecorder(combinedStream, {
          mimeType: preferredMime,
          videoBitsPerSecond: 2_000_000,
        })
      : new MediaRecorder(combinedStream);
    activeRecorder = rec;

    const recordedChunks: Blob[] = [];
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        recordedChunks.push(ev.data);
      }
    };

    const stopPromise = new Promise<Blob>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        const outMime = rec.mimeType || preferredMime || 'video/webm';
        resolve(new Blob(recordedChunks, { type: outMime }));
      };
      rec.onstop = finish;
      window.setTimeout(finish, 3000);
    });

    onProgress?.({
      progress: 35,
      stage: 'processing',
      message: 'Preparing download 35%...',
    });

    if (isVideo) {
      videoEl = document.createElement('video');
      videoEl.playsInline = true;
      videoEl.preload = 'auto';
      videoEl.src = objectUrl;
      videoEl.style.position = 'fixed';
      videoEl.style.left = '0px';
      videoEl.style.top = '0px';
      videoEl.style.width = '16px';
      videoEl.style.height = '16px';
      videoEl.style.opacity = '0.001';
      videoEl.style.pointerEvents = 'none';
      videoEl.style.zIndex = '-1';
      document.body.appendChild(videoEl);

      const activeVideo = videoEl;
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('Metadata timeout')), 5000);
        const onReady = () => {
          window.clearTimeout(timer);
          resolve();
        };
        if (activeVideo.readyState >= 2) {
          onReady();
          return;
        }
        activeVideo.onloadeddata = onReady;
        activeVideo.oncanplay = onReady;
        activeVideo.onerror = () => {
          window.clearTimeout(timer);
          reject(new Error('Video decode error'));
        };
      });

      const trimStart = Math.max(0, videoMeta.trimStartSec || 0);
      const rawDuration =
        Number.isFinite(activeVideo.duration) && activeVideo.duration > 0
          ? activeVideo.duration
          : 6;
      const trimEnd =
        videoMeta.trimEndSec && videoMeta.trimEndSec > trimStart
          ? Math.min(rawDuration, videoMeta.trimEndSec)
          : rawDuration;
      const effectiveDuration = Math.min(
        MAX_VIDEO_EXPORT_SEC,
        Math.max(1.0, trimEnd - trimStart)
      );

      if (trimStart > 0) {
        activeVideo.currentTime = trimStart;
      }

      try {
        const vidSource = audioCtx.createMediaElementSource(activeVideo);
        const vidGain = audioCtx.createGain();
        const origVol =
          typeof videoMeta.originalVolume === 'number'
            ? Math.max(0, Math.min(1, videoMeta.originalVolume / 100))
            : 1;
        vidGain.gain.value = origVol;
        vidSource.connect(vidGain);
        vidGain.connect(audioDest);
      } catch {
        // Fallback
      }

      activeVideo.muted = false;
      activeVideo.volume = 1;
      try {
        await activeVideo.play();
      } catch {
        activeVideo.muted = true;
        await activeVideo.play();
      }

      rec.start(250);

      await new Promise<void>((resolve) => {
        let finished = false;
        let lastTime = activeVideo.currentTime || 0;
        let lastAdvanceAt = performance.now();
        const startedAt = performance.now();
        let lastPct = 35;

        const intervalId = window.setInterval(() => {
          if (finished) return;

          const now = performance.now();
          const cur = activeVideo.currentTime;
          if (cur > lastTime + 0.01) {
            lastTime = cur;
            lastAdvanceAt = now;
          }

          drawMediaCover(
            ctx,
            activeVideo,
            activeVideo.videoWidth || CANVAS_WIDTH,
            activeVideo.videoHeight || CANVAS_HEIGHT,
            CANVAS_WIDTH,
            CANVAS_HEIGHT
          );
          drawBottomRightWatermark(
            ctx,
            logoImg,
            formattedHandle,
            displayName,
            CANVAS_WIDTH,
            CANVAS_HEIGHT
          );

          const progressRatio = Math.min(1, Math.max(0, (cur - trimStart) / effectiveDuration));
          const nextPct = Math.min(78, 35 + Math.round(progressRatio * 43));
          if (nextPct > lastPct) {
            lastPct = nextPct;
            onProgress?.({
              progress: nextPct,
              stage: 'processing',
              message: `Preparing download ${nextPct}%...`,
            });
          }

          const stalled = now - lastAdvanceAt > 3500;
          const timedOut = now - startedAt > (effectiveDuration + 5) * 1000;
          if (activeVideo.ended || cur >= trimEnd - 0.05 || stalled || timedOut) {
            finished = true;
            window.clearInterval(intervalId);
            activeVideo.pause();
            resolve();
          }
        }, 30);
      });
    } else {
      const photoImg = await loadImageSafe(objectUrl, 4000);
      if (!photoImg) {
        throw new Error('Could not load photo frame');
      }

      rec.start(250);

      await new Promise<void>((resolve) => {
        const startedAt = performance.now();
        let lastPct = 35;
        const intervalId = window.setInterval(() => {
          const elapsed = performance.now() - startedAt;
          const ratio = Math.min(1, elapsed / PHOTO_REEL_DURATION_MS);
          drawMediaCover(
            ctx,
            photoImg,
            photoImg.naturalWidth || CANVAS_WIDTH,
            photoImg.naturalHeight || CANVAS_HEIGHT,
            CANVAS_WIDTH,
            CANVAS_HEIGHT
          );
          drawBottomRightWatermark(
            ctx,
            logoImg,
            formattedHandle,
            displayName,
            CANVAS_WIDTH,
            CANVAS_HEIGHT
          );

          const nextPct = Math.min(78, 35 + Math.round(ratio * 43));
          if (nextPct > lastPct) {
            lastPct = nextPct;
            onProgress?.({
              progress: nextPct,
              stage: 'processing',
              message: `Preparing download ${nextPct}%...`,
            });
          }

          if (elapsed >= PHOTO_REEL_DURATION_MS) {
            window.clearInterval(intervalId);
            resolve();
          }
        }, 30);
      });
    }

    onProgress?.({
      progress: 80,
      stage: 'processing',
      message: 'Preparing download 80%...',
    });
    scheduleSparkEndingSound(audioCtx, audioDest, outroSoundBuffer);

    await new Promise<void>((resolve) => {
      const outroStart = performance.now();
      let lastPct = 80;
      const intervalId = window.setInterval(() => {
        const elapsed = performance.now() - outroStart;
        const tNorm = Math.min(1, elapsed / OUTRO_DURATION_MS);
        drawSparkOutroFrame(ctx, logoImg, CANVAS_WIDTH, CANVAS_HEIGHT, tNorm);

        const nextPct = Math.min(94, 80 + Math.round(tNorm * 14));
        if (nextPct > lastPct) {
          lastPct = nextPct;
          onProgress?.({
            progress: nextPct,
            stage: 'processing',
            message: `Preparing download ${nextPct}%...`,
          });
        }

        if (elapsed >= OUTRO_DURATION_MS) {
          window.clearInterval(intervalId);
          resolve();
        }
      }, 30);
    });

    if (rec.state !== 'inactive') {
      rec.stop();
    }

    const bakedBlob = await stopPromise;
    if (!bakedBlob || bakedBlob.size < 4096) {
      return null;
    }

    return {
      blob: bakedBlob,
      mime: bakedBlob.type || preferredMime || 'video/webm',
    };
  })();

  try {
    const result = await Promise.race([renderPromise, timeoutPromise]);
    if (timeoutHandle !== null) window.clearTimeout(timeoutHandle);
    return result;
  } catch {
    if (timeoutHandle !== null) window.clearTimeout(timeoutHandle);
    try {
      const recCleanup = activeRecorder as MediaRecorder | null;
      if (recCleanup && recCleanup.state !== 'inactive') {
        recCleanup.stop();
      }
    } catch {
      // Ignore
    }
    return null;
  } finally {
    try {
      keepAliveOsc.stop();
    } catch {
      // Ignore
    }
    void audioCtx.close().catch(() => {});
    const el = videoEl as HTMLVideoElement | null;
    if (el && el.parentNode) {
      el.pause();
      el.parentNode.removeChild(el);
    }
    URL.revokeObjectURL(objectUrl);
  }
}

export async function downloadBrandedSparkVideo(
  video: VideoPost,
  creatorHandle: string,
  onProgress?: (info: DownloadProgressInfo) => void,
  creatorName?: string
): Promise<{
  ok: boolean;
  filename: string;
  bakedWatermarkAndOutro?: boolean;
  error?: string;
}> {
  const formattedHandle = formatCreatorHandle(creatorHandle);
  const displayName = formatCreatorDisplayName(creatorName, formattedHandle);
  const safeHandle = formattedHandle.toLowerCase().replace(/[^a-z0-9]/g, '');
  const timestamp = Date.now();
  const filename = `spark_${safeHandle || 'user'}_${timestamp}.mp4`;
  const isVideo = isVideoPost(video);

  onProgress?.({
    progress: 5,
    stage: 'fetching',
    message: 'Preparing download 5%...',
  });

  // Primary path (Web with Express server): Server-side FFmpeg pipeline produces a native MP4 with
  // permanent bottom-right watermark (logo + creator name + @account) and 1.5s full-screen logo splash + sound.
  // On native Capacitor APK, skip the non-existent /api probe so download starts immediately.
  if (!isNativeCapacitor()) {
    try {
      const serverExport = await exportViaServerFfmpeg(
        video,
        filename,
        formattedHandle,
        displayName,
        onProgress
      );
      if (serverExport) {
        triggerBrowserFileSave(serverExport.blob, serverExport.filename);
        onProgress?.({
          progress: 100,
          stage: 'complete',
          message: 'Download Complete',
        });
        return {
          ok: true,
          filename: serverExport.filename,
          bakedWatermarkAndOutro: true,
        };
      }
    } catch {
      // Fall back to client-side Canvas + MediaRecorder pipeline if server export is unavailable
    }
  }

  try {
    let fetched: { blob: Blob; mime: string };
    let directError: unknown = null;
    try {
      fetched = await fetchDirectBlob(video.mediaUrl, onProgress);
    } catch (err) {
      directError = err;
      const fallbackExt = inferExtensionFromUrlOrMime(video.mediaUrl, '', isVideo);
      const fallbackName = filename.replace(/\.mp4$/, `.${fallbackExt}`);
      const proxyUrl = `/api/videos/raw-download?url=${encodeURIComponent(
        video.mediaUrl
      )}&filename=${encodeURIComponent(fallbackName)}`;
      try {
        fetched = await fetchDirectBlob(proxyUrl, onProgress);
      } catch {
        throw directError instanceof Error
          ? directError
          : new Error('Could not complete download. Please try again.');
      }
    }

    onProgress?.({
      progress: 30,
      stage: 'processing',
      message: 'Preparing download 30%...',
    });

    const baked = await bakeWatermarkedVideoWithOutroFast(
      fetched.blob,
      isVideo,
      formattedHandle,
      displayName,
      video,
      onProgress
    );

    const finalBlob = baked ? baked.blob : fetched.blob;
    const resolvedMime = baked
      ? baked.mime
      : fetched.mime && fetched.mime !== 'application/octet-stream'
      ? fetched.mime
      : isVideo
      ? 'video/mp4'
      : 'image/jpeg';

    const resolvedExt = inferExtensionFromUrlOrMime(video.mediaUrl, resolvedMime, isVideo);
    const outFilename = filename.replace(/\.mp4$/i, `.${resolvedExt}`);

    onProgress?.({
      progress: 95,
      stage: 'saving',
      message: 'Saving to device 95%...',
    });

    const saveBlob =
      finalBlob.type === resolvedMime
        ? finalBlob
        : new Blob([finalBlob], { type: resolvedMime });

    triggerBrowserFileSave(saveBlob, outFilename);

    onProgress?.({
      progress: 100,
      stage: 'complete',
      message: 'Download Complete',
    });

    return {
      ok: true,
      filename: outFilename,
      bakedWatermarkAndOutro: Boolean(baked),
    };
  } catch (err) {
    const fallbackExt = inferExtensionFromUrlOrMime(video.mediaUrl, '', isVideo);
    const fallbackName = filename.replace(/\.mp4$/i, `.${fallbackExt}`);
    const message =
      err instanceof Error && err.message.trim()
        ? err.message.trim()
        : 'Could not complete download. Please try again.';

    return {
      ok: false,
      filename: fallbackName,
      bakedWatermarkAndOutro: false,
      error: message,
    };
  }
}
