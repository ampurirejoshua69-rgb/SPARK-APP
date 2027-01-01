import {
  createHdrAwareCanvasDrawer,
  detectVideoHdrInfo,
  VideoHdrInfo,
} from './hdrColor';
import { MAX_VIDEO_UPLOAD_BYTES } from './supabase';

export const MAX_FEED_VIDEO_DURATION_SEC = 360;
export const MAX_STATUS_VIDEO_DURATION_SEC = 360;

export interface TrimCompressOptions {
  mediaUrl: string;
  sourceFile?: File;
  trimStartSec: number;
  trimEndSec: number;
  compressDataSaver: boolean;
  target480p?: boolean;
  maxResolution?: 360 | 480 | 720;
  liteMode?: boolean;
  forceCompress?: boolean;
  hdrInfo?: VideoHdrInfo;
  onProgress?: (pct: number) => void;
}

export interface TrimCompressResult {
  file: File;
  objectUrl: string;
  originalBytes: number;
  outputBytes: number;
}

/**
 * High-fidelity client-side video trimmer & compressor:
 * - Lite Mode: compresses up to max 360p (~750 kbps) to save mobile data on 2G/3G
 * - Normal Mode: compresses down to max 720p (~2.5 Mbps) when needed
 * - Applies WebGL2 HDR-to-SDR tone mapping when source video uses PQ / HLG / BT.2020
 */
export async function trimAndCompressVideo(
  opts: TrimCompressOptions
): Promise<TrimCompressResult | null> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    return null;
  }

  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.playsInline = true;
  // Always keep hidden encoder video muted so mobile browsers never steal audio focus
  // and pause the active feed video while uploading in the background.
  video.muted = true;
  video.preload = 'auto';
  video.src = opts.mediaUrl;
  video.style.position = 'fixed';
  video.style.left = '0px';
  video.style.top = '0px';
  video.style.width = '16px';
  video.style.height = '16px';
  video.style.opacity = '0.001';
  video.style.pointerEvents = 'none';
  video.style.zIndex = '-1';
  document.body.appendChild(video);

  let hdrDrawer: ReturnType<typeof createHdrAwareCanvasDrawer> | null = null;
  let audioCtx: AudioContext | null = null;
  let canvasStream: MediaStream | null = null;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Metadata timeout')), 8000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Failed to load video'));
      };
    });

    if (video.readyState < 2) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, 2500);
        video.onloadeddata = () => {
          window.clearTimeout(timer);
          resolve();
        };
      });
    }

    const detectedHdr =
      opts.hdrInfo || (await detectVideoHdrInfo(opts.sourceFile, video));

    const duration =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
    const start = Math.max(0, Math.min(opts.trimStartSec, Math.max(0, duration - 0.5)));
    const end = Math.min(duration, Math.max(start + 0.5, opts.trimEndSec || duration));
    const clipDuration = Math.max(0.5, end - start);
    const needsTrim =
      opts.trimStartSec > 0.1 ||
      (opts.trimEndSec > 0 && opts.trimEndSec < duration - 0.25);

    const srcW = video.videoWidth || 720;
    const srcH = video.videoHeight || 1280;
    const shortEdge = Math.min(srcW, srcH);
    const maxLongEdge = Math.max(srcW, srcH);

    const targetRes: 360 | 480 | 720 =
      opts.maxResolution ||
      (opts.liteMode ? 360 : opts.target480p ? 480 : 720);
    const targetShortMax = targetRes === 360 ? 360 : targetRes === 480 ? 480 : 720;
    const targetLongMax = targetRes === 360 ? 640 : targetRes === 480 ? 854 : 1280;
    const sizeAlreadySmall = Boolean(
      opts.sourceFile &&
        opts.sourceFile.size > 0 &&
        opts.sourceFile.size <= (targetRes === 360 ? 3.5 * 1024 * 1024 : 25 * 1024 * 1024)
    );

    // Skip slow 1x re-encoding only when dimensions are already within target max (360p Lite / 720p Normal),
    // file is small enough, and no trim/HDR conversion is needed.
    if (
      !opts.forceCompress &&
      !needsTrim &&
      !detectedHdr.isHdr &&
      shortEdge <= targetShortMax &&
      sizeAlreadySmall &&
      opts.sourceFile &&
      opts.sourceFile.size <= MAX_VIDEO_UPLOAD_BYTES
    ) {
      opts.onProgress?.(100);
      return {
        file: opts.sourceFile,
        objectUrl: opts.mediaUrl,
        originalBytes: opts.sourceFile.size,
        outputBytes: opts.sourceFile.size,
      };
    }

    const shortScale = shortEdge > targetShortMax ? targetShortMax / shortEdge : 1;
    const longScale = maxLongEdge > targetLongMax ? targetLongMax / maxLongEdge : 1;
    const scale = Math.min(shortScale, longScale);

    const targetW = Math.max(2, Math.round((srcW * scale) / 2) * 2);
    const targetH = Math.max(2, Math.round((srcH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { colorSpace: 'srgb', alpha: false });
    if (!ctx || typeof canvas.captureStream !== 'function') return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    hdrDrawer = createHdrAwareCanvasDrawer(
      ctx,
      targetW,
      targetH,
      detectedHdr
    );

    canvasStream = canvas.captureStream(30);

    try {
      const audioTracks =
        (
          video as unknown as { captureStream?: () => MediaStream }
        ).captureStream?.()?.getAudioTracks() || [];
      if (audioTracks.length > 0) {
        audioTracks.forEach((t) => canvasStream!.addTrack(t));
      } else {
        const Ctor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        audioCtx = new Ctor();
        const src = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        src.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => canvasStream!.addTrack(t));
      }
    } catch {
      // Video-only fallback if audio capture isn't permitted
    }

    const mimeCandidates = [
      'video/mp4;codecs=avc1.4D401E,mp4a.40.2',
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=h264,aac',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const mimeType =
      mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    const isMp4 = mimeType.includes('mp4');

    const baseVideoBitrate =
      targetRes === 360
        ? 750_000
        : targetRes === 480
        ? 1_400_000
        : opts.compressDataSaver
        ? 2_000_000
        : 2_800_000;
    const audioBitrate = targetRes === 360 ? 64_000 : 128_000;
    // Cap total encoded size safely below the 100 MB storage limit (target <= 85 MB)
    const maxTotalBps = Math.floor((85 * 1024 * 1024 * 8) / Math.max(1, clipDuration));
    const videoBitrate = Math.min(
      baseVideoBitrate,
      Math.max(350_000, maxTotalBps - audioBitrate)
    );

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(canvasStream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: videoBitrate,
        audioBitsPerSecond: audioBitrate,
      });
    } catch {
      recorder = new MediaRecorder(canvasStream, mimeType ? { mimeType } : undefined);
    }

    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    video.currentTime = start;
    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      window.setTimeout(resolve, 1200);
    });

    const recordingFinished = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        const actualMimeType =
          recorder.mimeType ||
          chunks.find((chunk) => chunk.type)?.type ||
          mimeType ||
          (isMp4 ? 'video/mp4' : 'video/webm');
        resolve(new Blob(chunks, { type: actualMimeType }));
      };
    });

    recorder.start(200);
    try {
      await video.play();
    } catch {
      video.muted = true;
      await video.play().catch(() => {});
    }

    let rafId = 0;
    await new Promise<void>((resolve) => {
      let finished = false;
      let lastMediaTime = start;
      let lastProgressAt = Date.now();
      let hardTimer = 0;
      let stallCheckTimer = 0;

      const finishLoop = () => {
        if (finished) return;
        finished = true;
        cancelAnimationFrame(rafId);
        window.clearTimeout(hardTimer);
        window.clearInterval(stallCheckTimer);
        video.pause();
        resolve();
      };

      const drawFrame = () => {
        if (finished) return false;
        hdrDrawer?.drawFrame(video, 0, 0, targetW, targetH);
        const elapsed = Math.max(0, video.currentTime - start);
        if (Math.abs(video.currentTime - lastMediaTime) > 0.02) {
          lastMediaTime = video.currentTime;
          lastProgressAt = Date.now();
        }
        const pct = Math.min(99, Math.round((elapsed / clipDuration) * 100));
        opts.onProgress?.(pct);

        if (video.currentTime >= end || video.ended) {
          finishLoop();
          return false;
        }
        return true;
      };

      const rVfc = (
        video as unknown as {
          requestVideoFrameCallback?: (cb: () => void) => number;
        }
      ).requestVideoFrameCallback;

      if (typeof rVfc === 'function') {
        const stepVfc = () => {
          if (drawFrame()) {
            rVfc.call(video, stepVfc);
          }
        };
        rVfc.call(video, stepVfc);
      } else {
        const renderLoop = () => {
          if (drawFrame()) {
            rafId = requestAnimationFrame(renderLoop);
          }
        };
        rafId = requestAnimationFrame(renderLoop);
      }

      stallCheckTimer = window.setInterval(() => {
        if (finished) return;
        if (video.paused && !video.ended) {
          void video.play().catch(() => {});
        }
        if (Date.now() - lastProgressAt > 12_000) {
          finishLoop();
        }
      }, 1500);

      hardTimer = window.setTimeout(finishLoop, Math.ceil((clipDuration + 6) * 1000));
    });

    if (recorder.state !== 'inactive') {
      recorder.stop();
    }
    const outputBlob = await recordingFinished;
    opts.onProgress?.(100);

    const outputMimeType =
      outputBlob.type || recorder.mimeType || mimeType || (isMp4 ? 'video/mp4' : 'video/webm');
    const ext = outputMimeType.includes('mp4')
      ? 'mp4'
      : outputMimeType.includes('quicktime')
      ? 'mov'
      : 'webm';
    const outputFile = new File([outputBlob], `spark-${targetRes}p-${Date.now()}.${ext}`, {
      type: outputMimeType,
    });

    if (
      !needsTrim &&
      opts.sourceFile &&
      opts.sourceFile.type.includes('mp4') &&
      outputFile.size > opts.sourceFile.size * 1.15 &&
      shortEdge <= 480
    ) {
      return {
        file: opts.sourceFile,
        objectUrl: opts.mediaUrl,
        originalBytes: opts.sourceFile.size,
        outputBytes: opts.sourceFile.size,
      };
    }

    const objectUrl = URL.createObjectURL(outputFile);

    return {
      file: outputFile,
      objectUrl,
      originalBytes: opts.sourceFile?.size || 0,
      outputBytes: outputFile.size,
    };
  } finally {
    hdrDrawer?.dispose();
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
    if (canvasStream) {
      canvasStream.getTracks().forEach((t) => t.stop());
    }
    if (video.parentNode) {
      video.pause();
      video.parentNode.removeChild(video);
    }
  }
}

export async function compressVideoTo480p(
  opts: Omit<TrimCompressOptions, 'compressDataSaver' | 'target480p'>
): Promise<TrimCompressResult | null> {
  return trimAndCompressVideo({
    ...opts,
    compressDataSaver: true,
    target480p: true,
  });
}

export async function trimVideoToMaxDuration(
  fileOrUrl: File | string,
  maxDurationSec: number,
  onProgress?: (pct: number) => void
): Promise<TrimCompressResult | null> {
  const objectUrl =
    typeof fileOrUrl === 'string' ? fileOrUrl : URL.createObjectURL(fileOrUrl);
  try {
    return await trimAndCompressVideo({
      mediaUrl: objectUrl,
      sourceFile: typeof fileOrUrl === 'string' ? undefined : fileOrUrl,
      trimStartSec: 0,
      trimEndSec: maxDurationSec,
      compressDataSaver: false,
      target480p: false,
      onProgress,
    });
  } finally {
    if (typeof fileOrUrl !== 'string') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
