import { EYE_SOCKETS, SOURCE_SIZE, sampleEyePixel } from './eyeGeometry';

/**
 * Curated expressive ASCII + special-character ramp with NO empty spaces inside
 * the foreground silhouette, so dark features (hair, eyebrows, lashes, pupils,
 * nostrils, lip contour) stay richly visible on a midnight-velvet background.
 */
const TONAL_RAMP = "·.,:;~=+*oae%&$#@";
const DARK_STRUCT_RAMP = "·:;~^*+&#@";

/**
 * Courier New / JetBrains Mono character width-to-em-height ratio (~0.60).
 */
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
 * Flood-fills neutral studio white background starting from outer edges
 * so facial highlights and shirt collar are preserved cleanly.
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

      let a = 1 - (bgN / tot) * 1.18;
      if (y > size - 26) {
        a *= (size - y) / 26;
      }
      alpha[idx] = Math.max(0, Math.min(1, a));
    }
  }

  return alpha;
}

/**
 * Picks a directional contour glyph when a cell lies on a crisp facial edge
 * (brows, eyelids, nose bridge, lip line, jaw, hair strands, collar lapels).
 */
function pickEdgeGlyph(gx: number, gy: number, lum: number): string {
  // Gradient points perpendicular to the edge; tangent angle is atan2(gx, -gy)
  const deg = (Math.atan2(gx, -gy) * 180) / Math.PI;
  const norm = ((deg % 180) + 180) % 180;

  if (norm < 22 || norm >= 158) {
    return lum < 85 ? '─' : '~';
  }
  if (norm < 67) {
    return '/';
  }
  if (norm < 112) {
    return lum < 95 ? '│' : '|';
  }
  return '\\';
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

  // Pre-compute unsharp-masked RGB buffer so subtle facial contours pop crisply
  const sharp = new Float32Array(SOURCE_SIZE * SOURCE_SIZE * 3);
  for (let y = 0; y < SOURCE_SIZE; y++) {
    for (let x = 0; x < SOURCE_SIZE; x++) {
      let bR = 0;
      let bG = 0;
      let bB = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = Math.max(0, Math.min(SOURCE_SIZE - 1, y + dy));
        for (let dx = -1; dx <= 1; dx++) {
          const nx = Math.max(0, Math.min(SOURCE_SIZE - 1, x + dx));
          const p = (ny * SOURCE_SIZE + nx) * 4;
          bR += data[p];
          bG += data[p + 1];
          bB += data[p + 2];
          n++;
        }
      }
      const p0 = (y * SOURCE_SIZE + x) * 4;
      const o = (y * SOURCE_SIZE + x) * 3;
      const amount = 0.68;
      sharp[o] = Math.max(0, Math.min(255, data[p0] + (data[p0] - bR / n) * amount));
      sharp[o + 1] = Math.max(0, Math.min(255, data[p0 + 1] + (data[p0 + 1] - bG / n) * amount));
      sharp[o + 2] = Math.max(0, Math.min(255, data[p0 + 2] + (data[p0 + 2] - bB / n) * amount));
    }
  }

  const rows = Math.round(cols * CHAR_ASPECT);
  const cellW = SOURCE_SIZE / cols;
  const cellH = SOURCE_SIZE / rows;

  const getLum = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(SOURCE_SIZE - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(SOURCE_SIZE - 1, Math.round(y)));
    const o = (cy * SOURCE_SIZE + cx) * 3;
    return 0.299 * sharp[o] + 0.587 * sharp[o + 1] + 0.114 * sharp[o + 2];
  };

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
      let sumA = 0;
      let count = 0;

      for (let py = yS; py < yE; py++) {
        for (let px = xS; px < xE; px++) {
          const idx = py * SOURCE_SIZE + px;
          const a = fgAlpha[idx];
          const o = idx * 3;
          sumA += a;
          sumR += sharp[o] * a;
          sumG += sharp[o + 1] * a;
          sumB += sharp[o + 2] * a;
          count++;
        }
      }

      if (!count || sumA / count < 0.09) continue;

      const avgA = sumA / count;
      const inv = 1 / Math.max(avgA, 0.09);
      let r = (sumR / count) * inv;
      let g = (sumG / count) * inv;
      let b = (sumB / count) * inv;

      const ix = (col + 0.5) * cellW;
      const iy = (row + 0.5) * cellH;
      const ci = Math.round(ix);
      const cy = Math.round(iy);

      const gx =
        getLum(ci + 1, cy - 1) +
        2 * getLum(ci + 1, cy) +
        getLum(ci + 1, cy + 1) -
        (getLum(ci - 1, cy - 1) +
          2 * getLum(ci - 1, cy) +
          getLum(ci - 1, cy + 1));

      const gy =
        getLum(ci - 1, cy + 1) +
        2 * getLum(ci, cy + 1) +
        getLum(ci + 1, cy + 1) -
        (getLum(ci - 1, cy - 1) +
          2 * getLum(ci, cy - 1) +
          getLum(ci + 1, cy - 1));

      const gradMag = Math.hypot(gx, gy);
      const edge = Math.min(1, gradMag / 170);

      // Gentle gamma lift so shadows/hair/brows/blazer stay visible without washing skin
      const rawLum = 0.299 * r + 0.587 * g + 0.114 * b;
      const gamma = 0.82;
      r = Math.pow(r / 255, gamma) * 255;
      g = Math.pow(g / 255, gamma) * 255;
      b = Math.pow(b / 255, gamma) * 255;

      // Subtle warm saturation polish
      const liftedLum = 0.299 * r + 0.587 * g + 0.114 * b;
      const satBoost = 1.12;
      r = clampByte(liftedLum + (r - liftedLum) * satBoost);
      g = clampByte(liftedLum + (g - liftedLum) * satBoost);
      b = clampByte(liftedLum + (b - liftedLum) * satBoost);

      // Floor lift only for deep hair/blazer blacks so silhouette reads clearly on #07030d
      if (liftedLum < 52) {
        const floorBoost = (52 - liftedLum) * 0.62;
        r = clampByte(r + floorBoost * 1.02);
        g = clampByte(g + floorBoost * 0.88);
        b = clampByte(b + floorBoost * 1.12);
      }

      // Expressive glyph choice: directional contour glyphs on edges, tonal ink elsewhere
      let char: string;
      if (edge > 0.36 && avgA > 0.45) {
        char = pickEdgeGlyph(gx, gy, rawLum);
      } else if (rawLum < 68) {
        // Dark features (hair, brows, lashes, dark blazer): rich textured symbols
        const darkT = 1 - Math.min(1, rawLum / 68);
        const idx = Math.min(
          DARK_STRUCT_RAMP.length - 1,
          Math.max(1, Math.floor((0.35 + darkT * 0.65) * (DARK_STRUCT_RAMP.length - 1)))
        );
        char = DARK_STRUCT_RAMP[idx];
      } else {
        const normLum = Math.min(1, Math.max(0.18, liftedLum / 255));
        const idx = Math.min(
          TONAL_RAMP.length - 1,
          Math.max(2, Math.floor(normLum * (TONAL_RAMP.length - 1)))
        );
        char = TONAL_RAMP[idx];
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
        edge,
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

  // Deep espresso iris/pupil uses bold ● or @; bright sclera uses light crisp * / +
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
