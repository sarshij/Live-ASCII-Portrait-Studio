import { EYE_SOCKETS, SOURCE_SIZE, sampleEyePixel } from './eyeGeometry';

/**
 * Curated Latin-1 + ASCII special-character sets with guaranteed uniform
 * monospace cell metrics across Windows, macOS, iOS, and Android.
 */
const SKIN_RAMP = '·,:;~=+*';
const HIGHLIGHT_RAMP = '+*×°%#';
const DARK_FEATURE_RAMP = ':;~=+*#%@';

export const CHAR_ASPECT = 0.60;

export interface PortraitCell {
  col: number;
  row: number;
  ix: number;
  iy: number;
  cellW: number;
  cellH: number;
  alpha: number;
  r: number;
  g: number;
  b: number;
  char: string;
  edge: number;
  eyeIndex: number;
}

export interface SampledPortrait {
  cols: number;
  rows: number;
  cells: PortraitCell[];
  eyesCenterNormX: number;
  eyesCenterNormY: number;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Flood-fills neutral studio white background starting from image borders
 * and computes a feathered foreground alpha mask.
 */
function buildForegroundMask(data: Uint8ClampedArray, size: number): Float32Array {
  const total = size * size;
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isBgPixel = (idx: number): boolean => {
    const p = idx * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    return Math.min(r, g, b) > 214 && lum > 222 && sat < 28;
  };

  const enqueue = (idx: number) => {
    if (idx < 0 || idx >= total || isBg[idx] || !isBgPixel(idx)) return;
    isBg[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < size; x++) enqueue(x);
  for (let y = 1; y < size - 10; y++) {
    enqueue(y * size);
    enqueue(y * size + size - 1);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % size;
    const y = (idx / size) | 0;
    if (x > 0) enqueue(idx - 1);
    if (x < size - 1) enqueue(idx + 1);
    if (y > 0) enqueue(idx - size);
    if (y < size - 1) enqueue(idx + size);
  }

  const alpha = new Float32Array(total);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (isBg[idx]) {
        alpha[idx] = 0;
        continue;
      }

      let bgN = 0;
      let tot = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= size) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= size) continue;
          tot++;
          if (isBg[ny * size + nx]) bgN++;
        }
      }

      let a = 1 - (bgN / tot) * 1.2;
      if (y > size - 26) {
        a *= (size - y) / 26;
      }
      alpha[idx] = Math.max(0, Math.min(1, a));
    }
  }

  return alpha;
}

/**
 * Separable box blur over foreground pixels only so studio-white backdrop
 * never bleeds into outer hair/ears.
 */
function buildForegroundBlur(
  data: Uint8ClampedArray,
  fgAlpha: Float32Array,
  size: number,
  radius: number
): Float32Array {
  const total = size * size;
  const horiz = new Float32Array(total * 3);
  const out = new Float32Array(total * 3);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;
      for (let dx = -radius; dx <= radius; dx++) {
        const nx = Math.max(0, Math.min(size - 1, x + dx));
        const idx = y * size + nx;
        const w = fgAlpha[idx];
        if (w <= 0.05) continue;
        const p = idx * 4;
        sr += data[p] * w;
        sg += data[p + 1] * w;
        sb += data[p + 2] * w;
        sw += w;
      }
      const o = (y * size + x) * 3;
      if (sw > 0.01) {
        horiz[o] = sr / sw;
        horiz[o + 1] = sg / sw;
        horiz[o + 2] = sb / sw;
      } else {
        const p = (y * size + x) * 4;
        horiz[o] = data[p];
        horiz[o + 1] = data[p + 1];
        horiz[o + 2] = data[p + 2];
      }
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = Math.max(0, Math.min(size - 1, y + dy));
        const idx = ny * size + x;
        const w = fgAlpha[idx];
        if (w <= 0.05) continue;
        const o = idx * 3;
        sr += horiz[o] * w;
        sg += horiz[o + 1] * w;
        sb += horiz[o + 2] * w;
        sw += w;
      }
      const o = (y * size + x) * 3;
      if (sw > 0.01) {
        out[o] = sr / sw;
        out[o + 1] = sg / sw;
        out[o + 2] = sb / sw;
      } else {
        out[o] = horiz[o];
        out[o + 1] = horiz[o + 1];
        out[o + 2] = horiz[o + 2];
      }
    }
  }

  return out;
}

export function samplePortrait(img: HTMLImageElement, cols: number): SampledPortrait {
  const off = document.createElement('canvas');
  off.width = SOURCE_SIZE;
  off.height = SOURCE_SIZE;
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Cannot create 2D context for portrait sampling');
  }

  ctx.drawImage(img, 0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const { data } = ctx.getImageData(0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const fgAlpha = buildForegroundMask(data, SOURCE_SIZE);

  // Radius-5 smooth skin buffer & radius-1 micro-detail buffer (foreground-masked)
  const skinBlur = buildForegroundBlur(data, fgAlpha, SOURCE_SIZE, 5);
  const microBlur = buildForegroundBlur(data, fgAlpha, SOURCE_SIZE, 1);

  const rows = Math.round(cols * CHAR_ASPECT);
  const cellW = SOURCE_SIZE / cols;
  const cellH = SOURCE_SIZE / rows;

  const cells: PortraitCell[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const xS = Math.floor(col * cellW);
      const xE = Math.min(SOURCE_SIZE, Math.ceil((col + 1) * cellW));
      const yS = Math.floor(row * cellH);
      const yE = Math.min(SOURCE_SIZE, Math.ceil((row + 1) * cellH));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumSR = 0;
      let sumSG = 0;
      let sumSB = 0;
      let sumMR = 0;
      let sumMG = 0;
      let sumMB = 0;
      let sumA = 0;
      let count = 0;

      for (let py = yS; py < yE; py++) {
        for (let px = xS; px < xE; px++) {
          const idx = py * SOURCE_SIZE + px;
          const a = fgAlpha[idx];
          const p = idx * 4;
          const o = idx * 3;
          sumA += a;
          sumR += data[p] * a;
          sumG += data[p + 1] * a;
          sumB += data[p + 2] * a;
          sumSR += skinBlur[o] * a;
          sumSG += skinBlur[o + 1] * a;
          sumSB += skinBlur[o + 2] * a;
          sumMR += microBlur[o] * a;
          sumMG += microBlur[o + 1] * a;
          sumMB += microBlur[o + 2] * a;
          count++;
        }
      }

      if (!count) continue;
      const avgA = sumA / count;
      if (avgA < 0.12) continue;

      const inv = 1 / Math.max(avgA, 0.12);
      const r0 = (sumR / count) * inv;
      const g0 = (sumG / count) * inv;
      const b0 = (sumB / count) * inv;
      const sr = (sumSR / count) * inv;
      const sg = (sumSG / count) * inv;
      const sb = (sumSB / count) * inv;
      const mr = (sumMR / count) * inv;
      const mg = (sumMG / count) * inv;
      const mb = (sumMB / count) * inv;

      const slum = 0.299 * sr + 0.587 * sg + 0.114 * sb;
      const mlum = 0.299 * mr + 0.587 * mg + 0.114 * mb;

      // Edge-preserving skin smoothing: evens out cheek/forehead lighting & JPEG blocks
      // while keeping eyebrows, eyes, nostrils, lips, and hair crisp
      const edgeDiff = (Math.abs(r0 - sr) + Math.abs(g0 - sg) + Math.abs(b0 - sb)) / 3;
      const smoothW = Math.max(0, Math.min(0.84, 1 - edgeDiff / 18));
      let r = r0 * (1 - smoothW) + sr * smoothW;
      let g = g0 * (1 - smoothW) + sg * smoothW;
      let b = b0 * (1 - smoothW) + sb * smoothW;

      const ix = (col + 0.5) * cellW;
      const iy = (row + 0.5) * cellH;

      // Detail signal inside solid foreground (avoid halo artifacts along outer hair)
      const detail = avgA > 0.72 ? mlum - slum : 0;
      if (detail < -4) {
        r = Math.max(0, r + detail * 0.72);
        g = Math.max(0, g + detail * 0.72);
        b = Math.max(0, b + detail * 0.72);
      } else if (detail > 5) {
        r = Math.min(255, r + detail * 0.36);
        g = Math.min(255, g + detail * 0.32);
        b = Math.min(255, b + detail * 0.30);
      }

      // Soften overly warm orange flash & harmonize left/right cheek skin tone
      const cLum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (r > 125 && r - b > 22) {
        g = Math.min(255, g * 1.09 + 10);
        b = Math.min(255, b * 1.2 + 16);
        const balLum = 182 + (cLum - 182) * 0.55;
        const sc = balLum / Math.max(1, cLum);
        r = Math.min(255, r * sc);
        g = Math.min(255, g * sc);
        b = Math.min(255, b * sc);
      }

      // Delicate rose lip tint (upper/lower lips & Cupid's bow)
      if (ix >= 203 && ix <= 257 && iy >= 280 && iy <= 312) {
        const lw =
          Math.max(0, 1 - Math.abs(ix - 230) / 27) *
          Math.max(0, 1 - Math.abs(iy - 296) / 16);
        r = Math.min(255, r + 22 * lw);
        g = Math.max(0, g - 14 * lw);
        b = Math.min(255, b + 8 * lw);
      }

      // Subtle natural cheek warmth
      for (const bx of [176, 284]) {
        const dCheek = Math.hypot((ix - bx) / 26, (iy - 234) / 18);
        if (dCheek < 1) {
          const bw = (1 - dCheek) * 0.58;
          r = Math.min(255, r + 14 * bw);
          g = Math.max(0, g - 4 * bw);
          b = Math.min(255, b + 6 * bw);
        }
      }

      // Gentle gamma lift so dark hair & blazer stay richly visible on velvet night
      r = clampByte(Math.pow(r / 255, 0.85) * 255);
      g = clampByte(Math.pow(g / 255, 0.85) * 255);
      b = clampByte(Math.pow(b / 255, 0.85) * 255);

      const fLum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (fLum < 42 && avgA > 0.5) {
        r = clampByte(r + 18);
        g = clampByte(g + 13);
        b = clampByte(b + 20);
      }

      // Fade outer hair edge smoothly instead of glowing white/gray
      if (avgA < 0.72) {
        const fade = avgA / 0.72;
        r = clampByte(r * fade);
        g = clampByte(g * fade);
        b = clampByte(b * fade);
      }

      // Deterministic micro-dither eliminates visible stepped contour rings on smooth skin
      const dither = (((row * 7 + col * 13) % 11) - 5) / 11 * 0.12;
      let char: string;
      if (detail < -11) {
        const t = Math.min(1, Math.max(0.25, 0.48 + Math.abs(detail) / 70 + dither * 0.5));
        const idx = Math.min(DARK_FEATURE_RAMP.length - 1, Math.max(0, Math.floor(t * (DARK_FEATURE_RAMP.length - 1))));
        char = DARK_FEATURE_RAMP[idx];
      } else if (detail > 10 && fLum > 165) {
        const t = Math.min(1, Math.max(0.1, (detail - 8) / 30 + dither * 0.4));
        const idx = Math.min(HIGHLIGHT_RAMP.length - 1, Math.max(0, Math.floor(t * (HIGHLIGHT_RAMP.length - 1))));
        char = HIGHLIGHT_RAMP[idx];
      } else {
        const t = Math.min(1, Math.max(0.08, fLum / 230 + dither));
        const idx = Math.min(SKIN_RAMP.length - 1, Math.max(0, Math.floor(t * (SKIN_RAMP.length - 1))));
        char = SKIN_RAMP[idx];
      }

      let eyeIndex = -1;
      for (let e = 0; e < EYE_SOCKETS.length; e++) {
        const eye = EYE_SOCKETS[e];
        if (
          Math.abs(ix - eye.cx) <= eye.rx + cellW * 0.95 &&
          Math.abs(iy - eye.cy) <= Math.max(eye.ryTop, eye.ryBot) + cellH * 0.95
        ) {
          eyeIndex = e;
          break;
        }
      }

      cells.push({
        col,
        row,
        ix,
        iy,
        cellW,
        cellH,
        alpha: avgA,
        r,
        g,
        b,
        char,
        edge: Math.min(1, Math.abs(detail) / 35),
        eyeIndex,
      });
    }
  }

  return {
    cols,
    rows,
    cells,
    eyesCenterNormX: (EYE_SOCKETS[0].cx + EYE_SOCKETS[1].cx) / 2 / SOURCE_SIZE,
    eyesCenterNormY: (EYE_SOCKETS[0].cy + EYE_SOCKETS[1].cy) / 2 / SOURCE_SIZE,
  };
}

export interface DynamicEyeStyle {
  char: string;
  r: number;
  g: number;
  b: number;
  alpha: number;
  isSparkle: boolean;
}

export function evaluateEyeCell(
  cell: PortraitCell,
  gazeX: number,
  gazeY: number,
  blinkOpen: number
): DynamicEyeStyle {
  const eye = EYE_SOCKETS[cell.eyeIndex];
  if (!eye) {
    return { char: cell.char, r: cell.r, g: cell.g, b: cell.b, alpha: cell.alpha, isSparkle: false };
  }

  let accR = 0;
  let accG = 0;
  let accB = 0;
  let accMask = 0;
  let accSparkle = 0;
  let accIris = 0;
  const S = 3;

  for (let sy = 0; sy < S; sy++) {
    const oy = ((sy + 0.5) / S - 0.5) * cell.cellH;
    for (let sx = 0; sx < S; sx++) {
      const ox = ((sx + 0.5) / S - 0.5) * cell.cellW;
      const s = sampleEyePixel(eye, cell.ix + ox, cell.iy + oy, gazeX, gazeY, blinkOpen);
      if (s) {
        const w = s.alpha;
        accMask += w;
        accR += s.r * w + cell.r * (1 - w);
        accG += s.g * w + cell.g * (1 - w);
        accB += s.b * w + cell.b * (1 - w);
        accSparkle += s.sparkle;
        accIris += s.isIris * w;
      } else {
        accR += cell.r;
        accG += cell.g;
        accB += cell.b;
      }
    }
  }

  const inv = 1 / (S * S);
  const avgM = accMask * inv;
  if (avgM < 0.04) {
    return { char: cell.char, r: cell.r, g: cell.g, b: cell.b, alpha: cell.alpha, isSparkle: false };
  }

  const r = clampByte(accR * inv);
  const g = clampByte(accG * inv);
  const b = clampByte(accB * inv);
  const avS = accSparkle * inv;
  const avI = accIris * inv;

  if (avS > 0.24) {
    return { char: '✦', r: 255, g: 250, b: 248, alpha: cell.alpha, isSparkle: true };
  }

  if (avI > 0.45) {
    return {
      char: avI > 0.72 ? '●' : '@',
      r: Math.max(r, 26),
      g: Math.max(g, 14),
      b: Math.max(b, 14),
      alpha: cell.alpha,
      isSparkle: false,
    };
  }

  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  const scleraChar = lum > 180 ? '*' : lum > 110 ? '+' : '~';
  return {
    char: scleraChar,
    r,
    g,
    b,
    alpha: cell.alpha,
    isSparkle: false,
  };
}
