import { EYE_SOCKETS, SOURCE_SIZE, sampleEyePixel } from './eyeGeometry';

/**
 * Ordered ASCII glyph ramp from sparse/light-weight to dense/bold-weight.
 * Tuned for high facial recognizability and smooth tonal gradients on dark velvet.
 */
const ASCII_RAMP = '.,:;~=+*#%@';
const EDGE_RAMP = '.,:;+*#%@';

export interface PortraitCell {
  col: number;
  row: number;
  /** Image space coordinates in [0, 460) */
  ix: number;
  iy: number;
  /** Cell dimensions in image space */
  cellW: number;
  cellH: number;
  /** Background-removed foreground alpha in [0, 1] */
  alpha: number;
  /** Base photo RGB (lifted subtly in deep darks for hair/blazer readability) */
  r: number;
  g: number;
  b: number;
  /** Base glyph character */
  char: string;
  /** Edge strength [0, 1] */
  edge: number;
  /** Which eye socket this cell overlaps (-1 if none) */
  eyeIndex: number;
}

export interface SampledPortrait {
  cols: number;
  rows: number;
  cells: PortraitCell[];
  /** Normalized midpoint of both eyes in [0, 1] portrait coordinates */
  eyesCenterNormX: number;
  eyesCenterNormY: number;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Flood-fills connected neutral studio white background starting from
 * the top, left, and right edges of the 460x460 image so bright facial
 * highlights and the collared shirt are never touched.
 */
function buildForegroundMask(data: Uint8ClampedArray, size: number): Float32Array {
  const total = size * size;
  const isBg = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isNeutralWhite = (idx: number): boolean => {
    const p = idx * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    return minC > 218 && maxC - minC < 26 && lum > 226;
  };

  const enqueue = (idx: number) => {
    if (isBg[idx]) return;
    if (isNeutralWhite(idx)) {
      isBg[idx] = 1;
      queue[tail++] = idx;
    }
  };

  // Seed top row, left edge, and right edge
  for (let x = 0; x < size; x++) enqueue(x);
  for (let y = 0; y < size - 12; y++) {
    enqueue(y * size);
    enqueue(y * size + (size - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % size;
    const y = (idx - x) / size;

    if (x > 0) enqueue(idx - 1);
    if (x < size - 1) enqueue(idx + 1);
    if (y > 0) enqueue(idx - size);
    if (y < size - 1) enqueue(idx + size);
  }

  // Convert binary bg mask into smooth feathered foreground alpha
  const alpha = new Float32Array(total);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (isBg[idx]) {
        alpha[idx] = 0;
        continue;
      }

      // Check 2-pixel neighborhood for anti-aliased edge feathering
      let bgNeighbors = 0;
      let totalNeighbors = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= size) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= size) continue;
          totalNeighbors++;
          if (isBg[ny * size + nx]) bgNeighbors++;
        }
      }

      const ratio = bgNeighbors / totalNeighbors;
      let a = 1 - ratio * 1.15;

      // Softly fade the very bottom edge (last 18px of jacket) into the dark canvas
      if (y > size - 22) {
        a *= (size - y) / 22;
      }

      alpha[idx] = Math.max(0, Math.min(1, a));
    }
  }

  return alpha;
}

/**
 * Samples the portrait image into a crisp ASCII cell grid with local Sobel
 * edge preservation, natural warm color fidelity, and eye-region tagging.
 */
export function samplePortrait(img: HTMLImageElement, cols: number): SampledPortrait {
  const offscreen = document.createElement('canvas');
  offscreen.width = SOURCE_SIZE;
  offscreen.height = SOURCE_SIZE;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not initialize 2D context for portrait sampling');
  }

  ctx.drawImage(img, 0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const { data } = ctx.getImageData(0, 0, SOURCE_SIZE, SOURCE_SIZE);
  const fgAlpha = buildForegroundMask(data, SOURCE_SIZE);

  // Monospace characters have roughly 0.56 width/height ratio; compensate vertically
  // so the portrait maintains true 1:1 facial proportions.
  const charAspect = 0.56;
  const rows = Math.round(cols * charAspect);
  const cellW = SOURCE_SIZE / cols;
  const cellH = SOURCE_SIZE / rows;

  const getLumAt = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(SOURCE_SIZE - 1, x));
    const cy = Math.max(0, Math.min(SOURCE_SIZE - 1, y));
    const p = (cy * SOURCE_SIZE + cx) * 4;
    return 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
  };

  const cells: PortraitCell[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const xStart = Math.floor(col * cellW);
      const yStart = Math.floor(row * cellH);
      const xEnd = Math.min(SOURCE_SIZE, Math.ceil((col + 1) * cellW));
      const yEnd = Math.min(SOURCE_SIZE, Math.ceil((row + 1) * cellH));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;
      let count = 0;

      for (let py = yStart; py < yEnd; py++) {
        for (let px = xStart; px < xEnd; px++) {
          const idx = py * SOURCE_SIZE + px;
          const a = fgAlpha[idx];
          const p = idx * 4;
          sumA += a;
          sumR += data[p] * a;
          sumG += data[p + 1] * a;
          sumB += data[p + 2] * a;
          count++;
        }
      }

      if (count === 0) continue;
      const avgA = sumA / count;
      if (avgA < 0.08) continue;

      // Un-premultiply color by foreground alpha so edges don't go white-washed
      const invA = 1 / Math.max(avgA, 0.08);
      let r = sumR / count * invA;
      let g = sumG / count * invA;
      let b = sumB / count * invA;

      const ix = (col + 0.5) * cellW;
      const iy = (row + 0.5) * cellH;
      const cxInt = Math.round(ix);
      const cyInt = Math.round(iy);

      // Compute local Sobel gradient magnitude for crisp facial line structure
      const gx =
        getLumAt(cxInt + 1, cyInt - 1) +
        2 * getLumAt(cxInt + 1, cyInt) +
        getLumAt(cxInt + 1, cyInt + 1) -
        (getLumAt(cxInt - 1, cyInt - 1) +
          2 * getLumAt(cxInt - 1, cyInt) +
          getLumAt(cxInt - 1, cyInt + 1));

      const gy =
        getLumAt(cxInt - 1, cyInt + 1) +
        2 * getLumAt(cxInt, cyInt + 1) +
        getLumAt(cxInt + 1, cyInt + 1) -
        (getLumAt(cxInt - 1, cyInt - 1) +
          2 * getLumAt(cxInt, cyInt - 1) +
          getLumAt(cxInt + 1, cyInt - 1));

      const edge = Math.min(1, Math.hypot(gx, gy) / 220);

      // Gentle contrast and dark-floor lift so dark hair & navy blazer stay richly visible
      const rawLum = 0.299 * r + 0.587 * g + 0.114 * b;
      const lift = rawLum < 48 ? (48 - rawLum) * 0.58 : 0;
      r = clampByte(r + lift * 1.05);
      g = clampByte(g + lift * 0.92);
      b = clampByte(b + lift * 1.12);

      // Pick ASCII character based on tonal brightness + subtle structural edge weight
      const tonal = Math.min(1, Math.max(0, (rawLum / 255) * 0.86 + edge * 0.22));
      const ramp = edge > 0.34 ? EDGE_RAMP : ASCII_RAMP;
      const charIdx = Math.min(
        ramp.length - 1,
        Math.max(0, Math.floor(tonal * (ramp.length - 1)))
      );

      // Check if cell overlaps either eye socket
      let eyeIndex = -1;
      for (let e = 0; e < EYE_SOCKETS.length; e++) {
        const eye = EYE_SOCKETS[e];
        if (
          Math.abs(ix - eye.cx) <= eye.rx + cellW * 0.85 &&
          Math.abs(iy - eye.cy) <= Math.max(eye.ryTop, eye.ryBot) + cellH * 0.85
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
        char: ramp[charIdx],
        edge,
        eyeIndex,
      });
    }
  }

  const eyesCenterNormX = (EYE_SOCKETS[0].cx + EYE_SOCKETS[1].cx) / 2 / SOURCE_SIZE;
  const eyesCenterNormY = (EYE_SOCKETS[0].cy + EYE_SOCKETS[1].cy) / 2 / SOURCE_SIZE;

  return {
    cols,
    rows,
    cells,
    eyesCenterNormX,
    eyesCenterNormY,
  };
}

export interface DynamicEyeStyle {
  char: string;
  r: number;
  g: number;
  b: number;
  alpha: number;
}

/**
 * Supersamples (3x3) a single eye-socket ASCII cell at the current gaze and blink state
 * so even fractional sub-character eye movements look silky smooth.
 */
export function evaluateEyeCell(
  cell: PortraitCell,
  gazeX: number,
  gazeY: number,
  blinkOpen: number
): DynamicEyeStyle {
  const eye = EYE_SOCKETS[cell.eyeIndex];
  if (!eye) {
    return {
      char: cell.char,
      r: cell.r,
      g: cell.g,
      b: cell.b,
      alpha: cell.alpha,
    };
  }

  let accR = 0;
  let accG = 0;
  let accB = 0;
  let accMask = 0;
  let accEdge = 0;
  let accSparkle = 0;
  const samples = 3;

  for (let sy = 0; sy < samples; sy++) {
    const oy = ((sy + 0.5) / samples - 0.5) * cell.cellH;
    for (let sx = 0; sx < samples; sx++) {
      const ox = ((sx + 0.5) / samples - 0.5) * cell.cellW;
      const sample = sampleEyePixel(
        eye,
        cell.ix + ox,
        cell.iy + oy,
        gazeX,
        gazeY,
        blinkOpen
      );

      if (sample) {
        const w = sample.alpha;
        accMask += w;
        accR += sample.r * w + cell.r * (1 - w);
        accG += sample.g * w + cell.g * (1 - w);
        accB += sample.b * w + cell.b * (1 - w);
        accEdge += sample.edgeBoost;
        accSparkle += sample.sparkle;
      } else {
        accR += cell.r;
        accG += cell.g;
        accB += cell.b;
      }
    }
  }

  const inv = 1 / (samples * samples);
  const avgMask = accMask * inv;
  if (avgMask < 0.04) {
    return {
      char: cell.char,
      r: cell.r,
      g: cell.g,
      b: cell.b,
      alpha: cell.alpha,
    };
  }

  const r = clampByte(accR * inv);
  const g = clampByte(accG * inv);
  const b = clampByte(accB * inv);
  const avgLum = 0.299 * r + 0.587 * g + 0.114 * b;
  const avgEdge = accEdge * inv;
  const avgSparkle = accSparkle * inv;

  if (avgSparkle > 0.28) {
    return { char: '✦', r: 255, g: 248, b: 246, alpha: cell.alpha };
  }

  // Dark pupil/iris cells use bold crisp glyphs so her gaze stands out vividly
  const tonal =
    avgLum < 55
      ? 0.85 - (avgLum / 55) * 0.22
      : Math.min(1, (avgLum / 255) * 0.82 + avgEdge * 0.35);

  const charIdx = Math.min(
    ASCII_RAMP.length - 1,
    Math.max(0, Math.floor(tonal * (ASCII_RAMP.length - 1)))
  );

  // Subtle dark-pupil luminance lift so dark iris glyphs stay visible on midnight velvet
  const finalR = avgLum < 32 ? Math.max(r, 34) : r;
  const finalG = avgLum < 32 ? Math.max(g, 20) : g;
  const finalB = avgLum < 32 ? Math.max(b, 22) : b;

  return {
    char: ASCII_RAMP[charIdx],
    r: finalR,
    g: finalG,
    b: finalB,
    alpha: cell.alpha,
  };
}
