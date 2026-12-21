export interface BrandedDownloadOptions {
  mediaUrl: string;
  username: string;
  title: string;
  isVideo: boolean;
  logoUrl: string;
}

export interface BrandedDownloadResult {
  blob: Blob;
  extension: 'png' | 'webm' | 'mp4';
}

const OUTRO_SECONDS = 2.5;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load the SPARK logo.'));
    image.src = src;
  });
}

async function fetchMedia(url: string): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Media download failed (${response.status}).`);
  return response.blob();
}

function drawWatermark(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement,
  username: string,
  width: number,
  height: number
) {
  const padding = Math.max(16, width * 0.025);
  const logoSize = Math.max(34, Math.min(62, width * 0.105));
  const text = username.startsWith('@') ? username : `@${username}`;
  const fontSize = Math.max(13, Math.min(22, width * 0.035));
  const textWidth = Math.min(width * 0.52, Math.max(logoSize, ctx.measureText(text).width));
  const blockWidth = logoSize + 9 + textWidth;
  const x = Math.max(padding, width - blockWidth - padding);
  const y = height - padding - logoSize;

  ctx.save();
  ctx.globalAlpha = 0.94;
  ctx.shadowColor = 'rgba(0,0,0,.8)';
  ctx.shadowBlur = 9;
  ctx.drawImage(logo, x, y, logoSize, logoSize);
  ctx.font = `700 ${fontSize}px Arial, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, x + logoSize + 9, y + logoSize / 2, textWidth);
  ctx.restore();
}

async function downloadPhoto(
  source: Blob,
  logo: HTMLImageElement,
  username: string
): Promise<BrandedDownloadResult> {
  const sourceUrl = URL.createObjectURL(source);
  try {
    const photo = await loadImage(sourceUrl);
    const canvas = document.createElement('canvas');
    canvas.width = photo.naturalWidth;
    canvas.height = photo.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot process the photo.');
    ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
    drawWatermark(ctx, logo, username, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Could not export the watermarked photo.')), 'image/png')
    );
    return { blob, extension: 'png' };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

function playSparkJingle(ctx: AudioContext, destination: MediaStreamAudioDestinationNode) {
  // Original four-note SPARK signature; generated into the downloaded outro audio.
  const notes = [523.25, 659.25, 783.99, 1046.5];
  const start = ctx.currentTime + 0.04;
  notes.forEach((frequency, index) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    const at = start + index * 0.42;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, at);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.13, at + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.34);
    oscillator.connect(gain);
    gain.connect(destination);
    oscillator.start(at);
    oscillator.stop(at + 0.36);
  });
}

async function downloadVideo(
  source: Blob,
  logo: HTMLImageElement,
  username: string
): Promise<BrandedDownloadResult> {
  if (!('MediaRecorder' in window) || !HTMLCanvasElement.prototype.captureStream) {
    throw new Error('Video watermark export is not supported by this browser. Try the latest Chrome app.');
  }

  const sourceUrl = URL.createObjectURL(source);
  const video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'auto';
  video.muted = false;
  video.src = sourceUrl;

  let audioContext: AudioContext | null = null;
  let recorder: MediaRecorder | null = null;
  let animationFrame = 0;
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('This video could not be decoded by the browser.'));
      video.load();
    });

    const width = video.videoWidth;
    const height = video.videoHeight;
    if (!width || !height) throw new Error('The video has no readable picture frames.');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot process the video.');

    const canvasStream = canvas.captureStream(30);
    const AudioContextClass = window.AudioContext;
    audioContext = new AudioContextClass();
    const audioDestination = audioContext.createMediaStreamDestination();
    const mediaAudio = audioContext.createMediaElementSource(video);
    mediaAudio.connect(audioDestination);
    audioDestination.stream.getAudioTracks().forEach((track) => canvasStream.addTrack(track));

    const mimeType = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error('This browser cannot export a compatible video file.');

    const chunks: BlobPart[] = [];
    recorder = new MediaRecorder(canvasStream, { mimeType });
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };

    const recorded = new Promise<Blob>((resolve, reject) => {
      if (!recorder) return reject(new Error('Video recorder could not start.'));
      recorder.onerror = () => reject(new Error('Video export failed. Please try again.'));
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder?.mimeType || mimeType }));
    });

    const drawFrame = () => {
      ctx.drawImage(video, 0, 0, width, height);
      drawWatermark(ctx, logo, username, width, height);
      if (!video.ended && !video.paused) animationFrame = requestAnimationFrame(drawFrame);
    };

    await audioContext.resume();
    recorder.start(250);
    await video.play();
    drawFrame();

    await new Promise<void>((resolve, reject) => {
      video.onended = () => resolve();
      video.onerror = () => reject(new Error('Video playback stopped unexpectedly.'));
    });

    // Append a real 2.5-second branded end card to the exported video stream.
    if (animationFrame) cancelAnimationFrame(animationFrame);
    playSparkJingle(audioContext, audioDestination);
    const outroStarted = performance.now();
    await new Promise<void>((resolve) => {
      const drawOutro = (now: number) => {
        const elapsed = now - outroStarted;
        const progress = Math.min(1, elapsed / (OUTRO_SECONDS * 1000));
        const gradient = ctx.createLinearGradient(0, 0, width, height);
        gradient.addColorStop(0, '#090611');
        gradient.addColorStop(0.55, '#211044');
        gradient.addColorStop(1, '#090611');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, width, height);

        const logoSize = Math.min(width * 0.42, height * 0.42, 260);
        const logoX = (width - logoSize) / 2;
        const logoY = height * 0.31 - logoSize / 2;
        ctx.save();
        ctx.globalAlpha = Math.min(1, progress * 4);
        ctx.shadowColor = '#8b5cf6';
        ctx.shadowBlur = Math.max(12, width * 0.025);
        ctx.drawImage(logo, logoX, logoY, logoSize, logoSize);
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `800 ${Math.max(18, Math.min(34, width * 0.055))}px Arial, sans-serif`;
        ctx.fillText(username.startsWith('@') ? username : `@${username}`, width / 2, logoY + logoSize + Math.max(28, height * 0.07));
        ctx.restore();

        if (elapsed < OUTRO_SECONDS * 1000) requestAnimationFrame(drawOutro);
        else resolve();
      };
      requestAnimationFrame(drawOutro);
    });

    if (recorder.state !== 'inactive') recorder.stop();
    const blob = await recorded;
    return { blob, extension: blob.type.includes('mp4') ? 'mp4' : 'webm' };
  } finally {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    video.pause();
    video.removeAttribute('src');
    video.load();
    audioContext?.close().catch(() => {});
    URL.revokeObjectURL(sourceUrl);
  }
}

export async function createBrandedDownload(
  options: BrandedDownloadOptions
): Promise<BrandedDownloadResult> {
  const [source, logo] = await Promise.all([
    fetchMedia(options.mediaUrl),
    loadImage(options.logoUrl),
  ]);
  return options.isVideo
    ? downloadVideo(source, logo, options.username)
    : downloadPhoto(source, logo, options.username);
}
