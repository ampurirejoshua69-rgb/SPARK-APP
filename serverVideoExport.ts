import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import express, { Express } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EXPORT_WORK_ROOT = path.resolve(os.tmpdir(), 'spark-video-exports');

function resolveFirstExisting(candidates: string[]): string {
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0];
}

const SPARK_LOGO_PATH = resolveFirstExisting([
  path.resolve(
    process.cwd(),
    'public',
    'assets',
    'aistudio',
    'Screenshot_20261127-224100__1___1__22686f34__3__25ad44ed.png'
  ),
  path.resolve(
    process.cwd(),
    'dist',
    'assets',
    'aistudio',
    'Screenshot_20261127-224100__1___1__22686f34__3__25ad44ed.png'
  ),
  path.resolve(
    __dirname,
    'public',
    'assets',
    'aistudio',
    'Screenshot_20261127-224100__1___1__22686f34__3__25ad44ed.png'
  ),
  path.resolve(
    process.cwd(),
    'public',
    'assets',
    'aistudio',
    'Screenshot_20261127-224100__1___1__22686f34.png'
  ),
]);

const SPARK_SOUND_PATH = resolveFirstExisting([
  path.resolve(process.cwd(), 'public', 'spark_ending_sound.mp3'),
  path.resolve(process.cwd(), 'dist', 'spark_ending_sound.mp3'),
  path.resolve(__dirname, 'public', 'spark_ending_sound.mp3'),
]);

const OUTRO_DURATION_SEC = 1.5;
const JOB_TTL_MS = 10 * 60 * 1000;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateLabel(value: string, maxLen: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}…`;
}

function readLogoAsDataUri(): string {
  if (!fs.existsSync(SPARK_LOGO_PATH)) return '';
  const buf = fs.readFileSync(SPARK_LOGO_PATH);
  const isPng =
    buf.length >= 4 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47;
  const mime = isPng ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function createWatermarkSvg(creatorHandle: string, creatorName?: string): string {
  const rawHandle = (creatorHandle || '@spark').trim();
  const displayHandle = truncateLabel(
    rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`,
    24
  );
  const rawName = (creatorName || '').trim();
  const displayName = truncateLabel(
    rawName || displayHandle.replace(/^@+/, '') || 'SPARK Creator',
    22
  );

  const logoDataUri = readLogoAsDataUri();
  const nameWidthEst = displayName.length * 11.4;
  const handleWidthEst = (displayHandle.length + 8) * 9.0;
  const svgW = Math.min(480, Math.max(268, Math.round(78 + Math.max(nameWidthEst, handleWidthEst) + 22)));
  const svgH = 76;

  return `<svg xmlns='http://www.w3.org/2000/svg' width='${svgW}' height='${svgH}' viewBox='0 0 ${svgW} ${svgH}'>
  <rect x='1' y='1' width='${svgW - 2}' height='${svgH - 2}' rx='18' fill='rgba(0,0,0,0.62)' stroke='rgba(255,255,255,0.26)' stroke-width='1.5' />
  <clipPath id='logoClip'><rect x='10' y='10' width='56' height='56' rx='14' /></clipPath>
  ${
    logoDataUri
      ? `<image href='${logoDataUri}' x='10' y='10' width='56' height='56' preserveAspectRatio='xMidYMid slice' clip-path='url(#logoClip)' />`
      : `<rect x='10' y='10' width='56' height='56' rx='14' fill='#7C3AED' />`
  }
  <text x='78' y='32' font-family='Noto Sans, DejaVu Sans, Arial, sans-serif' font-weight='800' font-size='18' fill='#FFFFFF'>${escapeXml(
    displayName
  )}</text>
  <text x='78' y='55' font-family='Noto Sans, DejaVu Sans, Arial, sans-serif' font-weight='700' font-size='14' fill='#E9D5FF'>${escapeXml(
    displayHandle
  )} · SPARK</text>
</svg>`;
}

interface ExportJob {
  id: string;
  dir: string;
  inputPath: string;
  outputPath: string;
  filename: string;
  status: 'queued' | 'processing' | 'done' | 'error';
  progress: number;
  error?: string;
  createdAt: number;
}

interface MediaProbe {
  width: number;
  height: number;
  fpsStr: string;
  fpsNum: number;
  durationSec: number;
  hasAudio: boolean;
  isHdr: boolean;
  isStillImage: boolean;
}

const exportJobs = new Map<string, ExportJob>();

function ensureExportWorkRoot(): void {
  fs.mkdirSync(EXPORT_WORK_ROOT, { recursive: true });
}

function cleanupJobDir(job: ExportJob): void {
  try {
    if (job.dir.startsWith(EXPORT_WORK_ROOT + path.sep) && fs.existsSync(job.dir)) {
      fs.rmSync(job.dir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup errors
  }
  exportJobs.delete(job.id);
}

// Periodic sweep for abandoned export jobs
setInterval(() => {
  const now = Date.now();
  for (const job of exportJobs.values()) {
    if (now - job.createdAt > JOB_TTL_MS) {
      cleanupJobDir(job);
    }
  }
}, 60_000).unref();

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const ipVer = net.isIP(host);
  if (ipVer === 4) {
    const parts = host.split('.').map(Number);
    if (
      parts[0] === 0 ||
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168)
    ) {
      return true;
    }
  } else if (ipVer === 6) {
    if (
      host === '::1' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd')
    ) {
      return true;
    }
  }
  return false;
}

function resolveLocalStaticAsset(mediaUrl: string): string | null {
  const cleanUrl = mediaUrl.split('?')[0].split('#')[0];
  if (!cleanUrl.startsWith('/')) return null;

  if (cleanUrl.startsWith('/uploads/')) {
    const uploadsRoot = path.resolve(process.cwd(), '.spark-data', 'uploads');
    const fileName = path.basename(cleanUrl);
    if (fileName) {
      const candidate = path.resolve(uploadsRoot, fileName);
      if (
        candidate.startsWith(uploadsRoot + path.sep) &&
        fs.existsSync(candidate) &&
        fs.statSync(candidate).isFile()
      ) {
        return candidate;
      }
    }
  }

  const rel = cleanUrl.replace(/^\/+/, '');
  const roots = [
    path.resolve(process.cwd(), 'public'),
    path.resolve(process.cwd(), 'src', 'assets'),
    path.resolve(process.cwd(), 'dist'),
  ];

  for (const root of roots) {
    const candidate = path.resolve(process.cwd(), rel);
    if (
      candidate.startsWith(root + path.sep) &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isFile()
    ) {
      return candidate;
    }
    const pubCandidate = path.resolve(root, rel);
    if (
      pubCandidate.startsWith(root + path.sep) &&
      fs.existsSync(pubCandidate) &&
      fs.statSync(pubCandidate).isFile()
    ) {
      return pubCandidate;
    }
  }
  return null;
}

function inferMimeType(filePathOrUrl: string): string {
  const lower = filePathOrUrl.split('?')[0].split('#')[0].toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.3gp')) return 'video/3gpp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

function sanitizeDownloadFilename(rawName: string, fallbackExt = 'mp4'): string {
  const trimmed = rawName.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!trimmed) return `spark-video.${fallbackExt}`;
  return trimmed.slice(0, 120);
}

function ensureMp4Extension(rawName: string): string {
  const clean = sanitizeDownloadFilename(rawName, 'mp4');
  const withoutExt = clean.replace(/\.(mp4|mov|webm|m4v|mkv|3gp|jpg|jpeg|png|webp)$/i, '');
  return `${withoutExt || 'spark-video'}.mp4`;
}

function parseFrameRate(raw?: string): { fpsStr: string; fpsNum: number } | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '0/0') return null;
  if (trimmed.includes('/')) {
    const [nStr, dStr] = trimmed.split('/');
    const n = Number(nStr);
    const d = Number(dStr);
    if (!Number.isFinite(n) || !Number.isFinite(d) || d <= 0 || n <= 0) return null;
    const val = n / d;
    if (val < 12 || val > 120) return null;
    return { fpsStr: `${Math.round(n)}/${Math.round(d)}`, fpsNum: val };
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 12 || num > 120) return null;
  const scaled = Math.round(num * 1000);
  return {
    fpsStr: Math.abs(num - Math.round(num)) < 0.001 ? `${Math.round(num)}/1` : `${scaled}/1000`,
    fpsNum: num,
  };
}

function probeMedia(inputPath: string): Promise<MediaProbe> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffprobe', [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      inputPath,
    ]);

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffprobe failed (${code}): ${stderr.slice(0, 300)}`));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          streams?: Array<{
            codec_type?: string;
            codec_name?: string;
            nb_frames?: string;
            width?: number;
            height?: number;
            avg_frame_rate?: string;
            r_frame_rate?: string;
            duration?: string;
            pix_fmt?: string;
            color_transfer?: string;
            color_primaries?: string;
            color_space?: string;
            tags?: Record<string, string>;
            side_data_list?: Array<{ rotation?: number }>;
          }>;
          format?: { duration?: string; format_name?: string };
        };

        const streams = parsed.streams || [];
        const vStream = streams.find((s) => s.codec_type === 'video');
        if (!vStream || !vStream.width || !vStream.height) {
          reject(new Error('No video stream found in uploaded file.'));
          return;
        }
        const aStream = streams.find((s) => s.codec_type === 'audio');

        const codecLower = (vStream.codec_name || '').toLowerCase();
        const formatLower = (parsed.format?.format_name || '').toLowerCase();
        const isStillImage =
          ['mjpeg', 'png', 'webp', 'bmp', 'tiff'].includes(codecLower) ||
          formatLower === 'image2' ||
          formatLower.endsWith('_pipe') ||
          (vStream.nb_frames === '1' && !parsed.format?.duration && !aStream);

        // Display dimensions match auto-rotated frames inside FFmpeg filtergraph
        let dispW = Number(vStream.width);
        let dispH = Number(vStream.height);
        const tagRot = Number(vStream.tags?.rotate || 0);
        const sideRot = Number(
          vStream.side_data_list?.find((sd) => typeof sd.rotation === 'number')?.rotation || 0
        );
        const rot = Math.abs(Math.round(tagRot || sideRot || 0)) % 360;
        if (rot === 90 || rot === 270) {
          const tmp = dispW;
          dispW = dispH;
          dispH = tmp;
        }

        // H.264 requires even width/height
        const evenW = Math.max(2, dispW - (dispW % 2));
        const evenH = Math.max(2, dispH - (dispH % 2));

        // Preserve exact original FPS (prefer avg_frame_rate so VFR/30/60 stay exact)
        const fpsInfo = isStillImage
          ? { fpsStr: '30/1', fpsNum: 30 }
          : parseFrameRate(vStream.avg_frame_rate) ||
            parseFrameRate(vStream.r_frame_rate) || { fpsStr: '30/1', fpsNum: 30 };

        const rawDuration = Number(vStream.duration || parsed.format?.duration || 0);
        let durationSec = isStillImage
          ? 3.5
          : Number.isFinite(rawDuration) && rawDuration > 0
          ? rawDuration
          : 0;

        const transfer = (vStream.color_transfer || '').toLowerCase();
        const primaries = (vStream.color_primaries || '').toLowerCase();
        const space = (vStream.color_space || '').toLowerCase();
        const pixFmt = (vStream.pix_fmt || '').toLowerCase();
        const isHdr =
          !isStillImage &&
          (transfer === 'smpte2084' ||
            transfer === 'arib-std-b67' ||
            primaries === 'bt2020' ||
            space.startsWith('bt2020') ||
            pixFmt.includes('10le') ||
            pixFmt.includes('10be'));

        const finishResolve = (resolvedDur: number) => {
          resolve({
            width: evenW,
            height: evenH,
            fpsStr: fpsInfo.fpsStr,
            fpsNum: fpsInfo.fpsNum,
            durationSec: resolvedDur,
            hasAudio: !isStillImage && Boolean(aStream),
            isHdr,
            isStillImage,
          });
        };

        // Browser-recorded WebM or fragmented MP4s can omit container duration headers;
        // inspect frame timestamps via ffprobe when header duration is missing.
        if (durationSec <= 0 && !isStillImage) {
          const pktProbe = spawn('ffprobe', [
            '-v',
            'error',
            '-select_streams',
            'v:0',
            '-show_entries',
            'packet=pts_time,duration_time',
            '-of',
            'csv=p=0',
            inputPath,
          ]);
          let pktOut = '';
          pktProbe.stdout.on('data', (chunk) => {
            pktOut += String(chunk);
          });
          pktProbe.on('error', () => finishResolve(0));
          pktProbe.on('close', () => {
            const lines = pktOut.trim().split('\n').filter(Boolean);
            const last = lines[lines.length - 1] || '';
            const [ptsStr, durStr] = last.split(',');
            const pts = Number(ptsStr);
            const d = Number(durStr);
            const est =
              Number.isFinite(pts) && pts > 0
                ? pts + (Number.isFinite(d) && d > 0 ? d : 1 / fpsInfo.fpsNum)
                : 0;
            finishResolve(est > 0 ? est : 0);
          });
          return;
        }

        finishResolve(durationSec);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to inspect media metadata'));
      }
    });
  });
}

function buildSparkOutroFilterGraph(
  probe: MediaProbe,
  effectiveDurSec: number,
  hasWatermark: boolean,
  hasLogo: boolean,
  hasSound: boolean,
  originalVolumePct?: number
): { filterComplex: string; audioMap: string; videoMap: string } {
  const { width: outW, height: outH, fpsStr, hasAudio, isHdr } = probe;
  const minDim = Math.min(outW, outH);

  // Proportional bottom-right TikTok-style watermark with app logo, creator name & @handle
  const wmW = Math.min(Math.round(outW * 0.46), Math.max(170, Math.round(minDim * 0.38)));
  const wmMargin = Math.max(14, Math.round(minDim * 0.028));
  // Full-screen splash logo size (fills screen dramatically for 1.5s outro)
  const logoBase = Math.max(200, Math.round(minDim * 0.64));
  const bounceAmp = Math.max(12, Math.round(outH * 0.018));

  // Scale/HDR-normalize main video at exact native WxH and FPS (zero speed/FPS distortion)
  const colorNormalize = isHdr
    ? 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p'
    : 'format=yuv420p';

  const parts: string[] = [];

  parts.push(
    `[0:v]fps=fps=${fpsStr},scale=${outW}:${outH}:flags=lanczos,setsar=1,${colorNormalize},setpts=PTS-STARTPTS[v_base]`
  );

  if (hasWatermark) {
    // Input 1 is the SVG watermark with app logo, creator name, and @account handle at bottom-right
    parts.push(`[1:v]scale=${wmW}:-2:flags=lanczos[wm]`);
    parts.push(
      `[v_base][wm]overlay=x=W-w-${wmMargin}:y=H-h-${wmMargin}:shortest=0,format=yuv420p,setsar=1,setpts=PTS-STARTPTS[v_main]`
    );
  } else {
    parts.push(`[v_base]format=yuv420p,setsar=1,setpts=PTS-STARTPTS[v_main]`);
  }

  // 1.5-second full-screen SPARK logo splash outro
  const logoIdx = (hasWatermark ? 1 : 0) + 1;
  if (hasLogo) {
    const scaleCurve = `if(lt(t,0.22),0.40+0.74*(t/0.22),if(lt(t,0.38),1.14-0.17*((t-0.22)/0.16),if(lt(t,0.52),0.97+0.03*((t-0.38)/0.14),1.0)))`;
    parts.push(
      `color=c=black:s=${outW}x${outH}:r=${fpsStr}:d=${OUTRO_DURATION_SEC.toFixed(
        3
      )},format=yuv420p[outro_bg]`
    );
    parts.push(
      `[${logoIdx}:v]colorkey=0x000000:0.06:0.02,loop=loop=-1:size=1:start=0,fps=${fpsStr},trim=duration=${OUTRO_DURATION_SEC.toFixed(
        3
      )},setpts=PTS-STARTPTS,scale=w='max(48,trunc(${logoBase}*(${scaleCurve})/2)*2)':h='max(48,trunc((${logoBase}*(${scaleCurve}))*(ih/iw)/2)*2)':eval=frame:flags=lanczos,fade=t=in:st=0:d=0.10:alpha=1,fade=t=out:st=1.32:d=0.18:alpha=1[logo_anim]`
    );
    parts.push(
      `[outro_bg][logo_anim]overlay=x=(W-w)/2:y='(H-h)/2 - if(lt(t,0.25),${bounceAmp}*sin(t*PI/0.25),0)':eval=frame:shortest=1,format=yuv420p,setsar=1,setpts=PTS-STARTPTS[v_outro]`
    );
  } else {
    parts.push(
      `color=c=black:s=${outW}x${outH}:r=${fpsStr}:d=${OUTRO_DURATION_SEC.toFixed(
        3
      )},format=yuv420p,setsar=1,setpts=PTS-STARTPTS[v_outro]`
    );
  }

  // Main audio track normalized to 44100 stereo
  if (hasAudio) {
    const volScale =
      typeof originalVolumePct === 'number' && Number.isFinite(originalVolumePct)
        ? Math.max(0, Math.min(1, originalVolumePct / 100))
        : 1;
    const volClause = volScale < 0.99 ? `,volume=${volScale.toFixed(3)}` : '';
    const fadeClause =
      effectiveDurSec > 0.6
        ? `,afade=t=out:st=${Math.max(0, effectiveDurSec - Math.min(0.24, effectiveDurSec * 0.2)).toFixed(
            3
          )}:d=${Math.min(0.24, effectiveDurSec * 0.2).toFixed(3)}`
        : '';
    parts.push(
      `[0:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${volClause},asetpts=PTS-STARTPTS${fadeClause}[main_a]`
    );
  } else {
    const silentDur = effectiveDurSec > 0 ? effectiveDurSec : 0.1;
    parts.push(
      `anullsrc=r=44100:cl=stereo,atrim=0:${silentDur.toFixed(
        3
      )},asetpts=PTS-STARTPTS[main_a]`
    );
  }

  // 1.5-second Outro audio track (SPARK ending sound)
  const soundIdx = (hasWatermark ? 1 : 0) + (hasLogo ? 1 : 0) + 1;
  if (hasSound) {
    parts.push(
      `[${soundIdx}:a]aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo,volume=1.30,afade=t=out:st=1.28:d=0.22,apad=whole_dur=${OUTRO_DURATION_SEC.toFixed(
        3
      )},atrim=0:${OUTRO_DURATION_SEC.toFixed(3)},asetpts=PTS-STARTPTS[outro_a]`
    );
  } else {
    parts.push(
      `anullsrc=r=44100:cl=stereo,atrim=0:${OUTRO_DURATION_SEC.toFixed(
        3
      )},asetpts=PTS-STARTPTS[outro_a]`
    );
  }

  // Interleaved v=1:a=1 concat guarantees exact A/V sync when transitioning into the 1.5s splash
  parts.push(`[v_main][main_a][v_outro][outro_a]concat=n=2:v=1:a=1[v_all][a_all]`);

  return {
    filterComplex: parts.join(';'),
    videoMap: '[v_all]',
    audioMap: '[a_all]',
  };
}

async function runExportPipeline(
  job: ExportJob,
  trimStartSec?: number,
  trimEndSec?: number,
  creatorHandle?: string,
  creatorName?: string,
  originalVolumePct?: number
): Promise<void> {
  job.status = 'processing';
  job.progress = 18;

  const probe = await probeMedia(job.inputPath);
  const start =
    !probe.isStillImage &&
    typeof trimStartSec === 'number' &&
    Number.isFinite(trimStartSec) &&
    trimStartSec > 0
      ? Math.min(
          trimStartSec,
          probe.durationSec > 0 ? Math.max(0, probe.durationSec - 0.5) : trimStartSec
        )
      : 0;
  const end =
    !probe.isStillImage &&
    typeof trimEndSec === 'number' &&
    Number.isFinite(trimEndSec) &&
    trimEndSec > start + 0.25
      ? probe.durationSec > 0
        ? Math.min(trimEndSec, probe.durationSec)
        : trimEndSec
      : probe.durationSec;

  const useTrim =
    !probe.isStillImage &&
    (start > 0.02 || (probe.durationSec > 0 && end > start && end < probe.durationSec - 0.05));
  const effectiveDurSec =
    end > start ? Math.max(0.25, end - start) : probe.durationSec > 0 ? probe.durationSec : 0;

  const watermarkSvgPath = path.resolve(job.dir, 'watermark.svg');
  fs.writeFileSync(watermarkSvgPath, createWatermarkSvg(creatorHandle || '@spark', creatorName));

  const hasWatermark = fs.existsSync(watermarkSvgPath);
  const hasLogo = fs.existsSync(SPARK_LOGO_PATH);
  const hasSound = fs.existsSync(SPARK_SOUND_PATH);
  const { filterComplex, videoMap, audioMap } = buildSparkOutroFilterGraph(
    probe,
    effectiveDurSec,
    hasWatermark,
    hasLogo,
    hasSound,
    originalVolumePct
  );

  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1'];
  if (probe.isStillImage) {
    args.push('-loop', '1', '-t', '3.500');
  } else if (useTrim) {
    args.push('-ss', start.toFixed(3), '-t', effectiveDurSec.toFixed(3));
  }
  args.push('-i', job.inputPath);
  if (hasWatermark) {
    args.push('-i', watermarkSvgPath);
  }
  if (hasLogo) {
    args.push('-i', SPARK_LOGO_PATH);
  }
  if (hasSound) {
    args.push('-i', SPARK_SOUND_PATH);
  }

  args.push(
    '-filter_complex',
    filterComplex,
    '-map',
    videoMap,
    '-map',
    audioMap,
    '-c:v',
    'libx264',
    '-preset',
    'faster',
    '-crf',
    '17',
    '-pix_fmt',
    'yuv420p',
    '-r',
    probe.fpsStr,
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '44100',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    job.outputPath
  );

  const totalTargetMs = ((effectiveDurSec > 0 ? effectiveDurSec : 6) + OUTRO_DURATION_SEC) * 1000;

  await new Promise<void>((resolve, reject) => {
    const child = spawn('ffmpeg', args);
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      const text = String(chunk);
      const match = text.match(/out_time_ms=(\d+)/);
      if (match) {
        const outMs = Number(match[1]) / 1000;
        const frac = Math.min(1, Math.max(0, outMs / Math.max(500, totalTargetMs)));
        job.progress = Math.min(96, Math.max(job.progress, 20 + Math.round(frac * 75)));
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0 && fs.existsSync(job.outputPath) && fs.statSync(job.outputPath).size > 0) {
        resolve();
      } else {
        reject(new Error(stderr.trim() || `FFmpeg exited with code ${code}`));
      }
    });
  });

  job.status = 'done';
  job.progress = 100;
}

function createExportJob(filename: string): ExportJob {
  ensureExportWorkRoot();
  const id = crypto.randomUUID();
  const dir = path.resolve(EXPORT_WORK_ROOT, id);
  if (!dir.startsWith(EXPORT_WORK_ROOT + path.sep)) {
    throw new Error('Invalid export directory');
  }
  fs.mkdirSync(dir, { recursive: true });
  const job: ExportJob = {
    id,
    dir,
    inputPath: path.resolve(dir, 'source.bin'),
    outputPath: path.resolve(dir, 'spark-export.mp4'),
    filename: ensureMp4Extension(filename),
    status: 'queued',
    progress: 5,
    createdAt: Date.now(),
  };
  exportJobs.set(id, job);
  return job;
}

/**
 * Registers video download & FFmpeg SPARK watermark + animated 1.5s outro export routes.
 */
export function registerVideoExportRoutes(app: Express): void {
  // 1. Export remote or local static video URL with bottom-right watermark + 1.5s full-screen SPARK splash + sound
  app.post('/api/videos/export', async (req, res) => {
    const rawUrl = String(req.body?.mediaUrl || '').trim();
    const rawFilename = String(req.body?.filename || 'spark-video.mp4').trim();
    const creatorHandle = String(req.body?.creatorHandle || '@spark').trim();
    const creatorName = String(req.body?.creatorName || '').trim();
    const trimStartSec =
      typeof req.body?.trimStartSec === 'number' ? req.body.trimStartSec : undefined;
    const trimEndSec =
      typeof req.body?.trimEndSec === 'number' ? req.body.trimEndSec : undefined;
    const originalVolume =
      typeof req.body?.originalVolume === 'number' ? req.body.originalVolume : undefined;

    if (!rawUrl) {
      res.status(400).json({ error: 'mediaUrl is required.' });
      return;
    }

    let job: ExportJob;
    try {
      job = createExportJob(rawFilename);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create job' });
      return;
    }

    res.status(202).json({ jobId: job.id });

    void (async () => {
      try {
        if (rawUrl.startsWith('data:')) {
          const commaIdx = rawUrl.indexOf(',');
          if (commaIdx !== -1) {
            const base64Data = rawUrl.slice(commaIdx + 1);
            fs.writeFileSync(job.inputPath, Buffer.from(base64Data, 'base64'));
          } else {
            throw new Error('Invalid data URI payload.');
          }
        } else {
          let resolvedStaticPath: string | null = null;
          try {
            const parsedOrigin = new URL(rawUrl);
            if (
              parsedOrigin.hostname === 'localhost' ||
              parsedOrigin.hostname === '127.0.0.1' ||
              parsedOrigin.host === req.headers.host
            ) {
              resolvedStaticPath = resolveLocalStaticAsset(parsedOrigin.pathname);
            }
          } catch {
            // rawUrl may be a relative path
          }

          const localStatic = resolvedStaticPath || resolveLocalStaticAsset(rawUrl);
          if (localStatic) {
            fs.copyFileSync(localStatic, job.inputPath);
          } else {
            let parsed: URL;
            try {
              parsed = new URL(rawUrl);
            } catch {
              throw new Error(`Media file not found or invalid URL: ${rawUrl}`);
            }
            if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
              throw new Error('Unsupported media protocol.');
            }
            if (isPrivateOrBlockedHost(parsed.hostname)) {
              throw new Error('Blocked remote host.');
            }
            const upstream = await fetch(parsed.toString(), { redirect: 'follow' });
            if (!upstream.ok || !upstream.body) {
              throw new Error(`Upstream storage returned HTTP ${upstream.status}`);
            }
            const nodeStream = Readable.fromWeb(
              upstream.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
            );
            await pipeline(nodeStream, fs.createWriteStream(job.inputPath));
          }
        }

        await runExportPipeline(
          job,
          trimStartSec,
          trimEndSec,
          creatorHandle,
          creatorName,
          originalVolume
        );
      } catch (err) {
        job.status = 'error';
        job.error = err instanceof Error ? err.message : 'Video export failed';
      }
    })();
  });

  // 2. Export uploaded local video bytes (blob:/data:) with bottom-right watermark + 1.5s full-screen SPARK splash + sound
  app.post(
    '/api/videos/export-blob',
    express.raw({
      type: ['video/*', 'image/*', 'application/octet-stream'],
      limit: '200mb',
    }),
    (req, res) => {
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({ error: 'Video binary payload is required.' });
        return;
      }

      const rawFilename = String(req.query.filename || 'spark-video.mp4').trim();
      const creatorHandle = String(req.query.creatorHandle || '@spark').trim();
      const creatorName = String(req.query.creatorName || '').trim();
      const trimStartRaw = Number(req.query.trimStartSec);
      const trimEndRaw = Number(req.query.trimEndSec);
      const origVolRaw = Number(req.query.originalVolume);
      const trimStartSec = Number.isFinite(trimStartRaw) ? trimStartRaw : undefined;
      const trimEndSec = Number.isFinite(trimEndRaw) ? trimEndRaw : undefined;
      const originalVolume = Number.isFinite(origVolRaw) ? origVolRaw : undefined;

      let job: ExportJob;
      try {
        job = createExportJob(rawFilename);
        fs.writeFileSync(job.inputPath, body);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Upload failed' });
        return;
      }

      res.status(202).json({ jobId: job.id });

      void runExportPipeline(
        job,
        trimStartSec,
        trimEndSec,
        creatorHandle,
        creatorName,
        originalVolume
      ).catch((err) => {
        job.status = 'error';
        job.error = err instanceof Error ? err.message : 'Video export failed';
      });
    }
  );

  // 3. Poll export progress
  app.get('/api/videos/export/:jobId/status', (req, res) => {
    const jobId = String(req.params.jobId || '');
    if (!/^[a-f0-9-]{8,64}$/.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = exportJobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Export job not found or expired.' });
      return;
    }
    res.json({
      status: job.status,
      progress: job.progress,
      error: job.error,
      filename: job.filename,
    });
  });

  // 4. Download completed MP4 with SPARK watermark + outro baked in
  app.get('/api/videos/export/:jobId/file', (req, res) => {
    const jobId = String(req.params.jobId || '');
    if (!/^[a-f0-9-]{8,64}$/.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = exportJobs.get(jobId);
    if (!job || job.status !== 'done' || !fs.existsSync(job.outputPath)) {
      res.status(404).json({ error: 'Exported file is not ready.' });
      return;
    }

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${job.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(job.outputPath, (err) => {
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Failed to stream exported video.' });
      }
      setTimeout(() => cleanupJobDir(job), 15_000).unref();
    });
  });

  // 5. Raw pass-through download route (photos + safe fallback)
  app.get('/api/videos/raw-download', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    const rawFilename = String(req.query.filename || 'spark-video.mp4').trim();

    if (!rawUrl) {
      res.status(400).json({ error: 'url query parameter is required.' });
      return;
    }

    const localStatic = resolveLocalStaticAsset(rawUrl);
    if (localStatic) {
      const mime = inferMimeType(localStatic);
      const ext = path.extname(localStatic).replace('.', '') || 'mp4';
      const safeName = sanitizeDownloadFilename(rawFilename, ext);

      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(localStatic, (err) => {
        if (err && !res.headersSent) {
          res.status(500).json({ error: 'Failed to read asset file.' });
        }
      });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid media URL.' });
      return;
    }

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      res.status(400).json({ error: 'Unsupported media protocol.' });
      return;
    }
    if (isPrivateOrBlockedHost(parsed.hostname)) {
      res.status(403).json({ error: 'Blocked remote host.' });
      return;
    }

    const abortController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const upstream = await fetch(parsed.toString(), {
        redirect: 'follow',
        signal: abortController.signal,
      });

      if (!upstream.ok) {
        res.status(upstream.status).json({
          error: `Upstream storage returned HTTP ${upstream.status}`,
        });
        return;
      }

      const contentType =
        upstream.headers.get('content-type') || inferMimeType(parsed.pathname);
      const contentLength = upstream.headers.get('content-length');
      const safeName = sanitizeDownloadFilename(rawFilename);

      res.setHeader('Content-Type', contentType);
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.setHeader('Cache-Control', 'no-store');

      if (!upstream.body) {
        const ab = await upstream.arrayBuffer();
        res.send(Buffer.from(ab));
        return;
      }

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
      );
      await pipeline(nodeStream, res);
    } catch (err) {
      if (abortController.signal.aborted || res.writableEnded) return;
      if (!res.headersSent) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'Failed to fetch original file',
        });
      }
    }
  });
}
