export type HdrTransferType = 'sdr' | 'pq' | 'hlg';
export type ColorPrimariesType = 'bt709' | 'p3' | 'bt2020';

export interface VideoHdrInfo {
  isHdr: boolean;
  transfer: HdrTransferType;
  primaries: ColorPrimariesType;
  bitDepth: number;
  label: string;
}

const SDR_DEFAULT: VideoHdrInfo = {
  isHdr: false,
  transfer: 'sdr',
  primaries: 'bt709',
  bitDepth: 8,
  label: 'Standard SDR (Rec.709)',
};

/**
 * Parses ISO BMFF (MP4/MOV) boxes (`colr`, `hvcC`, `av1C`, `dvcC`, `dvvC`)
 * from head & tail chunks of a File/Blob to accurately detect HDR10 / HLG / Dolby Vision.
 */
function parseIsoBmffHdrBytes(bytes: Uint8Array): Partial<VideoHdrInfo> {
  const result: Partial<VideoHdrInfo> = {};
  const len = bytes.length;

  const matchTag = (offset: number, tag: string) =>
    offset + 4 <= len &&
    bytes[offset] === tag.charCodeAt(0) &&
    bytes[offset + 1] === tag.charCodeAt(1) &&
    bytes[offset + 2] === tag.charCodeAt(2) &&
    bytes[offset + 3] === tag.charCodeAt(3);

  const readU16 = (offset: number) =>
    offset + 2 <= len ? (bytes[offset] << 8) | bytes[offset + 1] : 0;

  for (let i = 4; i < len - 16; i++) {
    // Look for `colr` box with `'nclx'` or `'nclc'` parameter type
    if (matchTag(i, 'colr') && (matchTag(i + 4, 'nclx') || matchTag(i + 4, 'nclc'))) {
      const primariesCode = readU16(i + 8);
      const transferCode = readU16(i + 10);
      // ISO/IEC 23091-2 codes:
      // Primaries: 9 = BT.2020, 12 = Display P3, 1 = BT.709
      // Transfer: 16 = PQ (ST 2084), 18 = HLG (ARIB STD-B67), 1/13 = BT.709/sRGB
      if (primariesCode === 9) {
        result.primaries = 'bt2020';
        result.isHdr = true;
      } else if (primariesCode === 12) {
        result.primaries = 'p3';
      }

      if (transferCode === 16) {
        result.transfer = 'pq';
        result.isHdr = true;
        result.bitDepth = 10;
      } else if (transferCode === 18) {
        result.transfer = 'hlg';
        result.isHdr = true;
        result.bitDepth = 10;
      }
    }

    // Dolby Vision configuration box (`dvcC` / `dvvC`)
    if (matchTag(i, 'dvcC') || matchTag(i, 'dvvC')) {
      result.isHdr = true;
      result.primaries = 'bt2020';
      result.transfer = result.transfer || 'pq';
      result.bitDepth = 10;
    }

    // 10-bit HEVC (`hvcC` box: byte +17 bits 0..2 hold bitDepthMinus8)
    if (matchTag(i, 'hvcC') && i + 22 < len) {
      const bitDepthLumaMinus8 = bytes[i + 21] & 0x07;
      if (bitDepthLumaMinus8 >= 2) {
        result.bitDepth = 8 + bitDepthLumaMinus8;
      }
    }
  }

  return result;
}

/**
 * Detects HDR metadata from a video File (MP4/MOV headers) and/or decoded VideoFrame colorSpace.
 */
export async function detectVideoHdrInfo(
  sourceFile?: File,
  videoEl?: HTMLVideoElement | null
): Promise<VideoHdrInfo> {
  let info: VideoHdrInfo = { ...SDR_DEFAULT };

  if (sourceFile && sourceFile.size > 64) {
    try {
      const headLen = Math.min(sourceFile.size, 512 * 1024);
      const headBuf = new Uint8Array(await sourceFile.slice(0, headLen).arrayBuffer());
      const headMatch = parseIsoBmffHdrBytes(headBuf);
      info = { ...info, ...headMatch };

      // Many phone MP4/MOV recordings write `moov` + `colr` at the tail of the file
      if (!info.isHdr && sourceFile.size > headLen) {
        const tailStart = Math.max(headLen, sourceFile.size - 512 * 1024);
        const tailBuf = new Uint8Array(
          await sourceFile.slice(tailStart, sourceFile.size).arrayBuffer()
        );
        const tailMatch = parseIsoBmffHdrBytes(tailBuf);
        info = { ...info, ...tailMatch };
      }
    } catch {
      // Ignore file slicing issues
    }
  }

  // Also inspect WebCodecs VideoFrame colorSpace when available & video has decoded frame data
  if (
    videoEl &&
    videoEl.readyState >= 2 &&
    typeof VideoFrame !== 'undefined'
  ) {
    try {
      const vf = new VideoFrame(videoEl);
      const cs = vf.colorSpace;
      vf.close();

      const transferStr = String(cs?.transfer || '').toLowerCase();
      const primariesStr = String(cs?.primaries || '').toLowerCase();

      if (transferStr === 'pq') {
        info.transfer = 'pq';
        info.isHdr = true;
        info.bitDepth = Math.max(info.bitDepth, 10);
      } else if (transferStr === 'hlg') {
        info.transfer = 'hlg';
        info.isHdr = true;
        info.bitDepth = Math.max(info.bitDepth, 10);
      }

      if (primariesStr === 'bt2020') {
        info.primaries = 'bt2020';
        info.isHdr = true;
      } else if (primariesStr === 'smpte432' || primariesStr === 'p3') {
        info.primaries = 'p3';
      }
    } catch {
      // VideoFrame inspection unsupported or blocked for cross-origin media
    }
  }

  if (info.isHdr) {
    const tfLabel =
      info.transfer === 'pq'
        ? 'HDR10 / PQ'
        : info.transfer === 'hlg'
        ? 'HLG HDR'
        : '10-bit Wide Gamut';
    info.label = `${tfLabel} · ${info.primaries === 'bt2020' ? 'BT.2020' : 'P3'}`;
  }

  return info;
}

export interface HdrToneMapDrawer {
  drawFrame: (
    video: HTMLVideoElement,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
    canvasFilter?: string
  ) => void;
  dispose: () => void;
}

/**
 * WebGL2 shader-backed HDR-to-SDR tone mapper + 2D color-managed sRGB canvas fallback.
 *
 * Ensures HDR videos drawn to canvas (for HDR->SDR upload conversion, trimming, cover frames,
 * or watermarked video downloads) retain true black anchor, crisp contrast, natural midtones,
 * and rich Rec.709 saturation without washed-out grays or blown highlights.
 */
export function createHdrAwareCanvasDrawer(
  targetCtx: CanvasRenderingContext2D,
  targetWidth: number,
  targetHeight: number,
  hdrInfo: VideoHdrInfo
): HdrToneMapDrawer {
  if (!hdrInfo.isHdr || typeof document === 'undefined') {
    return {
      drawFrame: (video, dx, dy, dw, dh, canvasFilter) => {
        targetCtx.save();
        if (canvasFilter && canvasFilter !== 'none') {
          targetCtx.filter = canvasFilter;
        }
        targetCtx.drawImage(video, dx, dy, dw, dh);
        targetCtx.restore();
      },
      dispose: () => {},
    };
  }

  // Try GPU-accelerated WebGL2 tone-mapping pass when HDR source is active
  const glCanvas = document.createElement('canvas');
  glCanvas.width = targetWidth;
  glCanvas.height = targetHeight;
  const gl = glCanvas.getContext('webgl2', {
    colorSpace: 'srgb',
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
  } as WebGLContextAttributes) as WebGL2RenderingContext | null;

  if (!gl) {
    return {
      drawFrame: (video, dx, dy, dw, dh, canvasFilter) => {
        targetCtx.save();
        // Slight perceptual contrast & saturation compensation without lifting blacks
        const sdrComp = 'contrast(1.14) saturate(1.16)';
        targetCtx.filter =
          canvasFilter && canvasFilter !== 'none' ? `${canvasFilter} ${sdrComp}` : sdrComp;
        targetCtx.drawImage(video, dx, dy, dw, dh);
        targetCtx.restore();
      },
      dispose: () => {},
    };
  }

  const vsSrc = `#version 300 es
  in vec2 aPos;
  in vec2 aUv;
  out vec2 vUv;
  void main() {
    vUv = aUv;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }`;

  // Perceptual HDR->SDR shader:
  // Works cleanly even when browser GPU texture upload partially pre-maps PQ/HLG to SDR:
  // - Anchors true black point (prevents gray washed-out look)
  // - Applies smooth ACES/filmic luminance curve preserving highlights without clipping
  // - Preserves chrominance & restores subtle Rec.709 saturation lost in BT.2020 narrowing
  const fsSrc = `#version 300 es
  precision highp float;
  uniform sampler2D uTex;
  uniform float uMode; // 1.0 = PQ, 2.0 = HLG, 0.5 = Wide-gamut 10-bit
  in vec2 vUv;
  out vec4 fragColor;

  vec3 srgbToLinear(vec3 c) {
    return mix(c / 12.92, pow((max(c, vec3(0.0)) + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  }

  vec3 linearToSrgb(vec3 c) {
    c = max(c, vec3(0.0));
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }

  // Smooth luminance-preserving filmic roll-off
  vec3 acesToneMap(vec3 x) {
    const float a = 2.51;
    const float b = 0.03;
    const float c = 2.43;
    const float d = 0.59;
    const float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  void main() {
    vec4 tex = texture(uTex, vUv);
    vec3 srgb = clamp(tex.rgb, 0.0, 1.0);

    // Subtle black-point anchoring against washed-out HLG/PQ gray haze (~0.015 floor only on low luma)
    float minChan = min(srgb.r, min(srgb.g, srgb.b));
    float anchor = smoothstep(0.0, 0.18, minChan);
    vec3 anchored = max(srgb - vec3(0.018 * (1.0 - anchor)), vec3(0.0));

    vec3 lin = srgbToLinear(anchored);

    // Compensate dim 203-nit HDR diffuse-white mapping cleanly without blowing highlights
    float exposure = (uMode > 1.5) ? 1.24 : 1.32;
    vec3 mappedLin = acesToneMap(lin * exposure) / acesToneMap(vec3(exposure));

    // Blend gently with anchored linear to keep natural Gallery midtones + deep blacks
    vec3 finalLin = mix(lin, mappedLin, 0.65);

    // Luminance-preserving Rec.709 vibrancy restoration (+12% saturation)
    float luma = dot(finalLin, vec3(0.2126, 0.7152, 0.0722));
    finalLin = max(mix(vec3(luma), finalLin, 1.12), vec3(0.0));

    fragColor = vec4(clamp(linearToSrgb(finalLin), 0.0, 1.0), 1.0);
  }`;

  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  };

  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  const prog = vs && fs ? gl.createProgram() : null;
  if (!vs || !fs || !prog) {
    return {
      drawFrame: (video, dx, dy, dw, dh, canvasFilter) => {
        targetCtx.save();
        const sdrComp = 'contrast(1.12) saturate(1.14)';
        targetCtx.filter =
          canvasFilter && canvasFilter !== 'none' ? `${canvasFilter} ${sdrComp}` : sdrComp;
        targetCtx.drawImage(video, dx, dy, dw, dh);
        targetCtx.restore();
      },
      dispose: () => {},
    };
  }

  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const quad = new Float32Array([
    -1, -1, 0, 1,
     1, -1, 1, 1,
    -1,  1, 0, 0,
     1,  1, 1, 0,
  ]);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

  const posLoc = gl.getAttribLocation(prog, 'aPos');
  const uvLoc = gl.getAttribLocation(prog, 'aUv');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(uvLoc);
  gl.vertexAttribPointer(uvLoc, 2, gl.FLOAT, false, 16, 8);

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const uModeLoc = gl.getUniformLocation(prog, 'uMode');
  const modeVal = hdrInfo.transfer === 'pq' ? 1.0 : hdrInfo.transfer === 'hlg' ? 2.0 : 0.5;

  let disposed = false;

  return {
    drawFrame: (video, dx, dy, dw, dh, canvasFilter) => {
      if (disposed) return;
      try {
        gl.viewport(0, 0, glCanvas.width, glCanvas.height);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
        gl.uniform1f(uModeLoc, modeVal);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        targetCtx.save();
        if (canvasFilter && canvasFilter !== 'none') {
          targetCtx.filter = canvasFilter;
        }
        targetCtx.drawImage(glCanvas, dx, dy, dw, dh);
        targetCtx.restore();
      } catch {
        targetCtx.save();
        if (canvasFilter && canvasFilter !== 'none') {
          targetCtx.filter = canvasFilter;
        }
        targetCtx.drawImage(video, dx, dy, dw, dh);
        targetCtx.restore();
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      try {
        gl.deleteTexture(tex);
        gl.deleteBuffer(buf);
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
      } catch {
        // Ignore cleanup failures
      }
    },
  };
}
