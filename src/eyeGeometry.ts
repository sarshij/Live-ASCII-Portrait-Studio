export interface EyeSocket {
  /** Center X in 460x460 source image space */
  cx: number;
  /** Center Y in 460x460 source image space */
  cy: number;
  /** Horizontal half-width of visible palpebral opening */
  rx: number;
  /** Upper lid curve height */
  ryTop: number;
  /** Lower lid curve depth */
  ryBot: number;
  /** Resting iris center X in 460x460 source image space */
  irisRestX: number;
  /** Resting iris center Y in 460x460 source image space */
  irisRestY: number;
  /** Iris radius in source image pixels */
  irisR: number;
  /** Inner corner bias (+1 if inner tear duct is on right, -1 if on left) */
  innerDir: 1 | -1;
}

export const SOURCE_SIZE = 460;

/**
 * Anatomical eye socket coordinates calibrated from she.jpg (460x460),
 * tuned for crisp sclera-iris contrast and unmistakable 8-direction gaze motion.
 */
export const EYE_SOCKETS: readonly EyeSocket[] = [
  {
    cx: 186.0,
    cy: 185.2,
    rx: 18.2,
    ryTop: 6.9,
    ryBot: 6.4,
    irisRestX: 186.0,
    irisRestY: 185.0,
    irisR: 7.8,
    innerDir: 1,
  },
  {
    cx: 276.0,
    cy: 185.8,
    rx: 18.2,
    ryTop: 6.9,
    ryBot: 6.4,
    irisRestX: 275.0,
    irisRestY: 185.6,
    irisR: 7.8,
    innerDir: -1,
  },
];

export interface EyeSample {
  alpha: number;
  r: number;
  g: number;
  b: number;
  lum: number;
  edgeBoost: number;
  sparkle: number;
  isIris: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates a single sub-pixel (ix, iy) in 460x460 space with:
 * - Natural eyelid follow when looking up/down
 * - Smooth blinking
 * - Wide 8-directional iris, pupil, and catchlight displacement
 */
export function sampleEyePixel(
  eye: EyeSocket,
  ix: number,
  iy: number,
  gazeX: number,
  gazeY: number,
  blinkOpen: number
): EyeSample | null {
  const nx = (ix - eye.cx) / eye.rx;
  if (Math.abs(nx) >= 1.05) return null;

  const horizProfile = Math.pow(Math.max(0, 1 - nx * nx), 0.68);
  const openScale = Math.max(0.05, blinkOpen);

  // Real eyelids subtly follow vertical gaze (lift slightly when looking up, drop when looking down)
  const lidShift = gazeY * 1.45 * horizProfile;
  const topY = eye.cy - eye.ryTop * horizProfile * openScale + lidShift * (gazeY < 0 ? 1.1 : 0.75);
  const botY = eye.cy + eye.ryBot * horizProfile * (0.24 + 0.76 * openScale) + lidShift * 0.45;

  if (iy < topY - 2.3 || iy > botY + 1.5) return null;

  const innerMask =
    smoothstep(topY - 0.35, topY + 1.15, iy) *
    (1 - smoothstep(botY - 1.0, botY + 0.4, iy));

  if (innerMask <= 0.01) {
    const lashLineDist = Math.abs(iy - topY);
    if (lashLineDist < 1.8 && Math.abs(nx) < 0.98) {
      const lashAlpha = (1 - lashLineDist / 1.8) * (1 - blinkOpen * 0.72);
      if (lashAlpha > 0.04) {
        return {
          alpha: lashAlpha * 0.9,
          r: 48,
          g: 26,
          b: 24,
          lum: 32,
          edgeBoost: 0.6,
          sparkle: 0,
          isIris: 0,
        };
      }
    }
    return null;
  }

  // Wide, unmistakable iris travel in all 8 directions
  const shiftX = gazeX * 7.8;
  const shiftY = gazeY * 4.8;
  const curIrisX = eye.irisRestX + shiftX;
  const curIrisY = eye.irisRestY + shiftY;

  const dx = ix - curIrisX;
  const dy = iy - curIrisY;
  const dist = Math.hypot(dx, dy);

  // Sclera: luminous warm porcelain ivory so iris movement reads clearly
  const upperLidDist = Math.max(0, iy - topY);
  const lidShadow = 0.8 + 0.2 * smoothstep(0, 3.0, upperLidDist);
  const cornerShadow = 0.82 + 0.18 * (1 - nx * nx * 0.8);
  const tearTint = eye.innerDir * nx > 0.7 ? 0.9 : 1.0;

  let r = 226 * lidShadow * cornerShadow;
  let g = 213 * lidShadow * cornerShadow * tearTint;
  let b = 205 * lidShadow * cornerShadow * tearTint;
  let edgeBoost = 0;
  let sparkle = 0;
  let isIris = 0;

  if (dist < eye.irisR + 1.1) {
    const irisBlend = 1 - smoothstep(eye.irisR - 1.0, eye.irisR + 0.9, dist);
    const radial = clamp01(dist / eye.irisR);
    isIris = irisBlend;

    const angle = Math.atan2(dy, dx);
    const fiber = 0.5 + 0.5 * Math.sin(angle * 16 + radial * 7);

    // Rich espresso-chestnut iris
    let ir = 64 + fiber * 24 * (1 - radial * 0.45);
    let ig = 34 + fiber * 14 * (1 - radial * 0.45);
    let ib = 22 + fiber * 8 * (1 - radial * 0.45);

    // Dark limbal outline
    const limbal = smoothstep(0.68, 0.98, radial);
    ir *= 1 - limbal * 0.62;
    ig *= 1 - limbal * 0.62;
    ib *= 1 - limbal * 0.62;

    // Deep dark pupil center
    const pupilMask = 1 - smoothstep(eye.irisR * 0.36, eye.irisR * 0.52, dist);
    ir = ir * (1 - pupilMask) + 12 * pupilMask;
    ig = ig * (1 - pupilMask) + 7 * pupilMask;
    ib = ib * (1 - pupilMask) + 10 * pupilMask;

    // Crisp catchlight that leans subtly toward gaze direction
    const glintX = dx + 2.0 - gazeX * 0.7;
    const glintY = dy + 2.0 - gazeY * 0.7;
    const glint1 = Math.hypot(glintX, glintY);
    const glint2 = Math.hypot(dx - 2.3, dy - 1.7);
    const catchlight =
      Math.max(0, 1 - glint1 / 2.25) * 1.0 +
      Math.max(0, 1 - glint2 / 1.35) * 0.45;

    if (catchlight > 0.03) {
      const c = clamp01(catchlight);
      ir = ir * (1 - c) + 255 * c;
      ig = ig * (1 - c) + 250 * c;
      ib = ib * (1 - c) + 248 * c;
      sparkle = c;
    }

    r = r * (1 - irisBlend) + ir * irisBlend;
    g = g * (1 - irisBlend) + ig * irisBlend;
    b = b * (1 - irisBlend) + ib * irisBlend;
    edgeBoost = irisBlend * (0.5 + limbal * 0.3);
  }

  if (upperLidDist < 1.25) {
    const lashDark = (1 - upperLidDist / 1.25) * 0.62;
    r *= 1 - lashDark;
    g *= 1 - lashDark;
    b *= 1 - lashDark;
    edgeBoost = Math.max(edgeBoost, lashDark * 0.7);
  }

  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return {
    alpha: innerMask,
    r,
    g,
    b,
    lum,
    edgeBoost,
    sparkle,
    isIris,
  };
}
