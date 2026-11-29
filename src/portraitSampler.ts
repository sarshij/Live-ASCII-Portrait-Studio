import { EYE_SOCKETS, SOURCE_SIZE, sampleEyePixel } from './eyeGeometry';

/**
 * Photo-realistic ASCII ramp — ordered from lightest coverage (space) to
 * fullest coverage (solid block █).  On a dark canvas, more coverage means
 * MORE of the character's color is visible, so bright/warm skin tones map to
 * dense characters and deep shadows map to sparse glyphs.
 *
 * The mix of block elements (░ ▒ ▓ █) gives photo-solid tonal fills;
 * the alphanumeric chars give micro-texture that reveals facial detail.
 */
const ASCII_RAMP =
  " `·.'-,:;i!|/\\()[]{}ltfjrxnuvczXYUJCLQ0OZmwqpdbkhao*░+▒#%W@M&8B$▓█";
const RAMP_LEN = ASCII_RAMP.length;

/** Character-cell aspect ratio.
 *  Courier New advance-width ≈ 0.6 × em. So to tile perfectly:
 *  charAspect = rows/cols = cellPxW/cellPxH = 0.6
 *  → font-size = cellPxH, char physical width = 0.6*cellPxH = cellPxW ✓
 */
export const CHAR_ASPECT = 0.60;

export interface PortraitCell {
  col: number; row: number;
  ix:  number; iy:  number;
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
  return v < 0 ? 0 : v > 255 ? 255 : v + 0.5 | 0;
}

/** Flood-fill BFS background removal — only erases the neutral studio-white bg. */
function buildForegroundMask(data: Uint8ClampedArray, size: number): Float32Array {
  const total = size * size;
  const isBg  = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0, tail = 0;

  const isBgPixel = (idx: number): boolean => {
    const p = idx * 4;
    const r = data[p], g = data[p + 1], b = data[p + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    return lum > 218 && sat < 30;
  };

  const enqueue = (idx: number) => {
    if (idx < 0 || idx >= total || isBg[idx] || !isBgPixel(idx)) return;
    isBg[idx] = 1; queue[tail++] = idx;
  };

  // Seed from all 4 edges
  for (let x = 0; x < size; x++) { enqueue(x); enqueue((size-1)*size+x); }
  for (let y = 1; y < size-1; y++) { enqueue(y*size); enqueue(y*size+size-1); }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % size, y = (idx / size) | 0;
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

      // 2-pixel feathering at edges
      let bgN = 0, tot = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy; if (ny < 0 || ny >= size) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx; if (nx < 0 || nx >= size) continue;
          tot++;
          if (isBg[ny * size + nx]) bgN++;
        }
      }
      let a = 1 - (bgN / tot) * 1.2;
      // Soft bottom fade (jacket/collar area blends into bg naturally)
      if (y > size - 28) a *= (size - y) / 28;
      alpha[idx] = Math.max(0, Math.min(1, a));
    }
  }
  return alpha;
}

export function samplePortrait(img: HTMLImageElement, cols: number): SampledPortrait {
  const off = document.createElement('canvas');
  off.width = off.height = SOURCE_SIZE;
  const ctx = off.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const { data } = ctx.getImageData(0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const fgAlpha = buildForegroundMask(data, SOURCE_SIZE);

  const rows  = Math.round(cols * CHAR_ASPECT);   // ≈ 0.60 × cols
  const cellW = SOURCE_SIZE / cols;
  const cellH = SOURCE_SIZE / rows;

  const getLum = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(SOURCE_SIZE-1, x + 0.5 | 0));
    const cy = Math.max(0, Math.min(SOURCE_SIZE-1, y + 0.5 | 0));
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
          sumA += a;
          sumR += data[p]   * a;
          sumG += data[p+1] * a;
          sumB += data[p+2] * a;
          count++;
        }
      }
      if (!count || sumA / count < 0.08) continue;

      const avgA = sumA / count;
      const inv  = 1 / Math.max(avgA, 0.08);
      let r = sumR / count * inv;
      let g = sumG / count * inv;
      let b = sumB / count * inv;

      const ix = (col + 0.5) * cellW;
      const iy = (row + 0.5) * cellH;
      const ci = ix + 0.5 | 0;
      const cy = iy + 0.5 | 0;

      // ── Sobel edge magnitude (3×3) ────────────────────────────────────────
      const gx =
        (getLum(ci+1,cy-1) + 2*getLum(ci+1,cy) + getLum(ci+1,cy+1)) -
        (getLum(ci-1,cy-1) + 2*getLum(ci-1,cy) + getLum(ci-1,cy+1));
      const gy =
        (getLum(ci-1,cy+1) + 2*getLum(ci,cy+1) + getLum(ci+1,cy+1)) -
        (getLum(ci-1,cy-1) + 2*getLum(ci,cy-1) + getLum(ci+1,cy-1));
      const edge = Math.min(1, Math.hypot(gx, gy) / 160);

      const rawLum = 0.299 * r + 0.587 * g + 0.114 * b;

      // ── Color fidelity: preserve natural photo tones ──────────────────────
      // Light gamma lift so dark hair/jacket stays non-black but reads as dark
      if (rawLum < 60) {
        const lift = (60 - rawLum) * 0.42;
        r = clampByte(r + lift * 1.05);
        g = clampByte(g + lift * 0.88);
        b = clampByte(b + lift * 1.08);
      }

      // Mild saturation nudge to keep skin warm, not grey
      const satBoost = 1.14;
      r = clampByte(rawLum + (r - rawLum) * satBoost);
      g = clampByte(rawLum + (g - rawLum) * satBoost);
      b = clampByte(rawLum + (b - rawLum) * satBoost);

      // ── S-curve contrast (makes face pop against velvet bg) ──────────────
      const t0 = rawLum / 255;
      const t1 = t0 < 0.5 ? 2*t0*t0 : 1 - Math.pow(-2*t0+2,2)/2; // smooth-step
      const enhLum = t1 * 255;

      // ── Glyph selection ───────────────────────────────────────────────────
      // High lum → dense char (fully visible skin tone)
      // Low  lum → sparse char (barely-there shadow / hair texture)
      const tonal   = Math.min(1, Math.max(0, enhLum / 255 * 0.84 + edge * 0.18));
      const charIdx = Math.min(RAMP_LEN - 1, Math.floor(tonal * (RAMP_LEN - 1)));

      // ── Eye socket tagging ────────────────────────────────────────────────
      let eyeIndex = -1;
      for (let e = 0; e < EYE_SOCKETS.length; e++) {
        const eye = EYE_SOCKETS[e];
        if (
          Math.abs(ix - eye.cx) <= eye.rx + cellW * 0.95 &&
          Math.abs(iy - eye.cy) <= Math.max(eye.ryTop, eye.ryBot) + cellH * 0.95
        ) { eyeIndex = e; break; }
      }

      cells.push({ col, row, ix, iy, cellW, cellH, alpha: avgA,
        r, g, b, char: ASCII_RAMP[charIdx], edge, eyeIndex });
    }
  }

  return {
    cols, rows, cells,
    eyesCenterNormX: (EYE_SOCKETS[0].cx + EYE_SOCKETS[1].cx) / 2 / SOURCE_SIZE,
    eyesCenterNormY: (EYE_SOCKETS[0].cy + EYE_SOCKETS[1].cy) / 2 / SOURCE_SIZE,
  };
}

// ── Dynamic eye evaluation (3×3 supersample) ─────────────────────────────────
export interface DynamicEyeStyle {
  char: string; r: number; g: number; b: number; alpha: number;
}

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

  if (avS > 0.26) return { char: '✦', r: 255, g: 248, b: 246, alpha: cell.alpha };

  const tonal  = lum < 50
    ? 0.86 - (lum / 50) * 0.28
    : Math.min(1, (lum / 255) * 0.78 + avE * 0.40);
  const ci     = Math.min(RAMP_LEN - 1, Math.floor(tonal * (RAMP_LEN - 1)));

  return {
    char: ASCII_RAMP[ci],
    r: lum < 28 ? Math.max(r, 38) : r,
    g: lum < 28 ? Math.max(g, 24) : g,
    b: lum < 28 ? Math.max(b, 26) : b,
    alpha: cell.alpha,
  };
}
