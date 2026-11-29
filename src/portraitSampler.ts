import { EYE_SOCKETS, SOURCE_SIZE, sampleEyePixel } from './eyeGeometry';

/**
 * Dense → sparse ramp: bright areas = sparse glyphs, dark areas = bold glyphs.
 * This ramp is specifically tuned for a dark background so the portrait reads
 * as a continuous tonal image (not flat blocks).
 */
const ASCII_RAMP   = ' .\'`^",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$';
const RAMP_LEN     = ASCII_RAMP.length;

export interface PortraitCell {
  col: number; row: number;
  ix: number;  iy: number;
  cellW: number; cellH: number;
  alpha: number;
  r: number; g: number; b: number;
  char: string;
  edge: number;
  eyeIndex: number;
}

export interface SampledPortrait {
  cols: number; rows: number;
  cells: PortraitCell[];
  eyesCenterNormX: number;
  eyesCenterNormY: number;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** Flood-fill background (neutral-white studio bg) starting from edges. */
function buildForegroundMask(data: Uint8ClampedArray, size: number): Float32Array {
  const total = size * size;
  const isBg  = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0, tail = 0;

  const isNeutralWhite = (idx: number): boolean => {
    const p = idx * 4;
    const r = data[p], g = data[p+1], b = data[p+2];
    return Math.min(r,g,b) > 212 && (Math.max(r,g,b) - Math.min(r,g,b)) < 28
      && (0.299*r + 0.587*g + 0.114*b) > 220;
  };

  const enqueue = (idx: number) => {
    if (isBg[idx] || !isNeutralWhite(idx)) return;
    isBg[idx] = 1; queue[tail++] = idx;
  };

  for (let x = 0; x < size; x++) enqueue(x);
  for (let y = 0; y < size - 10; y++) {
    enqueue(y * size);
    enqueue(y * size + size - 1);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % size, y = (idx - x) / size;
    if (x > 0)        enqueue(idx - 1);
    if (x < size - 1) enqueue(idx + 1);
    if (y > 0)        enqueue(idx - size);
    if (y < size - 1) enqueue(idx + size);
  }

  const alpha = new Float32Array(total);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (isBg[idx]) { alpha[idx] = 0; continue; }

      let bgN = 0, total2 = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy; if (ny < 0 || ny >= size) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx; if (nx < 0 || nx >= size) continue;
          total2++;
          if (isBg[ny * size + nx]) bgN++;
        }
      }
      let a = 1 - (bgN / total2) * 1.18;
      if (y > size - 24) a *= (size - y) / 24; // soft bottom fade
      alpha[idx] = Math.max(0, Math.min(1, a));
    }
  }
  return alpha;
}

/** Sample portrait into an ASCII grid. */
export function samplePortrait(img: HTMLImageElement, cols: number): SampledPortrait {
  const off = document.createElement('canvas');
  off.width = off.height = SOURCE_SIZE;
  const ctx = off.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const { data } = ctx.getImageData(0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const fgAlpha = buildForegroundMask(data, SOURCE_SIZE);

  // charAspect ≈ 0.5 for Courier New gives 1:1 face proportions
  const charAspect = 0.50;
  const rows = Math.round(cols * charAspect);
  const cellW = SOURCE_SIZE / cols;
  const cellH = SOURCE_SIZE / rows;

  const getLum = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(SOURCE_SIZE - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(SOURCE_SIZE - 1, Math.round(y)));
    const p  = (cy * SOURCE_SIZE + cx) * 4;
    return 0.299 * data[p] + 0.587 * data[p+1] + 0.114 * data[p+2];
  };

  const cells: PortraitCell[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const xS = Math.floor(col * cellW), xE = Math.min(SOURCE_SIZE, Math.ceil((col+1) * cellW));
      const yS = Math.floor(row * cellH), yE = Math.min(SOURCE_SIZE, Math.ceil((row+1) * cellH));

      let sumR = 0, sumG = 0, sumB = 0, sumA = 0, count = 0;

      for (let py = yS; py < yE; py++) {
        for (let px = xS; px < xE; px++) {
          const idx = py * SOURCE_SIZE + px;
          const a   = fgAlpha[idx];
          const p   = idx * 4;
          sumA += a; sumR += data[p]*a; sumG += data[p+1]*a; sumB += data[p+2]*a;
          count++;
        }
      }

      if (!count || sumA / count < 0.09) continue;

      const avgA = sumA / count;
      const inv  = 1 / Math.max(avgA, 0.09);
      let r = sumR / count * inv;
      let g = sumG / count * inv;
      let b = sumB / count * inv;

      const ix = (col + 0.5) * cellW;
      const iy = (row + 0.5) * cellH;
      const ci = Math.round(ix), cy2 = Math.round(iy);

      // ── Sobel edge magnitude ─────────────────────────────────────────────
      const gx =
        getLum(ci+1,cy2-1) + 2*getLum(ci+1,cy2) + getLum(ci+1,cy2+1) -
        getLum(ci-1,cy2-1) - 2*getLum(ci-1,cy2) - getLum(ci-1,cy2+1);
      const gy =
        getLum(ci-1,cy2+1) + 2*getLum(ci,cy2+1) + getLum(ci+1,cy2+1) -
        getLum(ci-1,cy2-1) - 2*getLum(ci,cy2-1) - getLum(ci+1,cy2-1);
      const edge = Math.min(1, Math.hypot(gx, gy) / 180);

      // ── Color enhancement: boost saturation, deepen shadows ───────────────
      const rawLum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Increase saturation by pushing away from grey
      const satBoost = 1.22;
      r = clampByte(rawLum + (r - rawLum) * satBoost);
      g = clampByte(rawLum + (g - rawLum) * satBoost);
      b = clampByte(rawLum + (b - rawLum) * satBoost);

      // Dark-floor lift: so very dark hair/blazer glyphs are still visible
      if (rawLum < 55) {
        const lift = (55 - rawLum) * 0.52;
        r = clampByte(r + lift * 1.08);
        g = clampByte(g + lift * 0.90);
        b = clampByte(b + lift * 1.14);
      }

      // ── Contrast S-curve ──────────────────────────────────────────────────
      const contrastLum = rawLum / 255;
      const curved      = contrastLum < 0.5
        ? 2 * contrastLum * contrastLum
        : 1 - Math.pow(-2 * contrastLum + 2, 2) / 2;
      // Use enhanced lum for glyph selection
      const enhancedLum = curved * 255;

      // ── ASCII glyph selection ─────────────────────────────────────────────
      // Dark → dense ramp characters, bright → sparse
      // Edge pixels get a denser character to sharpen structural lines
      const tonal = Math.min(1, Math.max(0,
        (enhancedLum / 255) * 0.82 + edge * 0.20
      ));
      const charIdx = Math.min(RAMP_LEN - 1, Math.floor(tonal * (RAMP_LEN - 1)));
      const char    = ASCII_RAMP[charIdx];

      // ── Eye socket detection ──────────────────────────────────────────────
      let eyeIndex = -1;
      for (let e = 0; e < EYE_SOCKETS.length; e++) {
        const eye = EYE_SOCKETS[e];
        if (
          Math.abs(ix - eye.cx) <= eye.rx + cellW * 0.9 &&
          Math.abs(iy - eye.cy) <= Math.max(eye.ryTop, eye.ryBot) + cellH * 0.9
        ) { eyeIndex = e; break; }
      }

      cells.push({ col, row, ix, iy, cellW, cellH, alpha: avgA, r, g, b, char, edge, eyeIndex });
    }
  }

  return {
    cols, rows, cells,
    eyesCenterNormX: (EYE_SOCKETS[0].cx + EYE_SOCKETS[1].cx) / 2 / SOURCE_SIZE,
    eyesCenterNormY: (EYE_SOCKETS[0].cy + EYE_SOCKETS[1].cy) / 2 / SOURCE_SIZE,
  };
}

export interface DynamicEyeStyle {
  char: string; r: number; g: number; b: number; alpha: number;
}

/** Supersample (3×3) an eye cell for smooth gaze-shift. */
export function evaluateEyeCell(
  cell: PortraitCell,
  gazeX: number, gazeY: number,
  blinkOpen: number
): DynamicEyeStyle {
  const eye = EYE_SOCKETS[cell.eyeIndex];
  if (!eye) return { char: cell.char, r: cell.r, g: cell.g, b: cell.b, alpha: cell.alpha };

  let accR = 0, accG = 0, accB = 0, accMask = 0, accEdge = 0, accSparkle = 0;
  const S = 3;

  for (let sy = 0; sy < S; sy++) {
    const oy = ((sy + 0.5) / S - 0.5) * cell.cellH;
    for (let sx = 0; sx < S; sx++) {
      const ox = ((sx + 0.5) / S - 0.5) * cell.cellW;
      const s  = sampleEyePixel(eye, cell.ix + ox, cell.iy + oy, gazeX, gazeY, blinkOpen);
      if (s) {
        const w = s.alpha;
        accMask    += w;
        accR       += s.r * w + cell.r * (1 - w);
        accG       += s.g * w + cell.g * (1 - w);
        accB       += s.b * w + cell.b * (1 - w);
        accEdge    += s.edgeBoost;
        accSparkle += s.sparkle;
      } else {
        accR += cell.r; accG += cell.g; accB += cell.b;
      }
    }
  }

  const inv  = 1 / (S * S);
  const avgM = accMask * inv;
  if (avgM < 0.04) return { char: cell.char, r: cell.r, g: cell.g, b: cell.b, alpha: cell.alpha };

  const r   = clampByte(accR * inv);
  const g   = clampByte(accG * inv);
  const b   = clampByte(accB * inv);
  const lum = 0.299*r + 0.587*g + 0.114*b;
  const avE = accEdge * inv;
  const avS = accSparkle * inv;

  if (avS > 0.28) return { char: '✦', r: 255, g: 248, b: 246, alpha: cell.alpha };

  const tonal = lum < 50
    ? 0.88 - (lum / 50) * 0.26
    : Math.min(1, (lum / 255) * 0.80 + avE * 0.38);
  const ci    = Math.min(RAMP_LEN - 1, Math.floor(tonal * (RAMP_LEN - 1)));

  const finalR = lum < 30 ? Math.max(r, 36) : r;
  const finalG = lum < 30 ? Math.max(g, 22) : g;
  const finalB = lum < 30 ? Math.max(b, 24) : b;

  return { char: ASCII_RAMP[ci], r: finalR, g: finalG, b: finalB, alpha: cell.alpha };
}
