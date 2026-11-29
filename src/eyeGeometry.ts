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
 * Exact anatomical coordinates measured from she.jpg (460x460).
 * Left eye = viewer's left; Right eye = viewer's right.
 */
export const EYE_SOCKETS: readonly EyeSocket[] = [
  {
    cx: 186.0,
    cy: 185.2,
    rx: 17.2,
    ryTop: 6.7,
    ryBot: 6.2,
    irisRestX: 186.0,
    irisRestY: 185.0,
    irisR: 8.5,
    innerDir: 1,
  },
  {
    cx: 276.0,
    cy: 185.8,
    rx: 17.2,
    ryTop: 6.7,
    ryBot: 6.3,
    irisRestX: 275.0,
    irisRestY: 185.6,
    irisR: 8.5,
    innerDir: -1,
  },
];

export interface EyeSample {
  /** 0 = outside eye opening, 1 = fully inside open eye */
  alpha: number;
  r: number;
  g: number;
  b: number;
  lum: number;
  /** Extra edge emphasis for crisp pupil/iris/lid contours */
  edgeBoost: number;
  /** Highlight intensity for specular catchlight */
  sparkle: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates a single sub-pixel (ix, iy) inside 460x460 image space
 * for dynamic gaze-shifted iris, pupil, sclera, catchlight, and blink state.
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
  if (Math.abs(nx) >= 1.04) return null;

  // Almond palpebral fissure envelope
  const horizProfile = Math.pow(Math.max(0, 1 - nx * nx), 0.72);
  const openScale = Math.max(0.05, blinkOpen);
  const topY = eye.cy - eye.ryTop * horizProfile * openScale;
  const botY = eye.cy + eye.ryBot * horizProfile * (0.28 + 0.72 * openScale);

  // Quick vertical reject (with slight margin for upper lash rim)
  if (iy < topY - 2.2 || iy > botY + 1.4) return null;

  // Eyelid closure band when blinking
  const innerMask =
    smoothstep(topY - 0.3, topY + 1.3, iy) *
    (1 - smoothstep(botY - 1.1, botY + 0.4, iy));

  if (innerMask <= 0.01) {
    // Upper lash / lid fold during blink
    const lashLineDist = Math.abs(iy - topY);
    if (lashLineDist < 1.8 && Math.abs(nx) < 0.98) {
      const lashAlpha = (1 - lashLineDist / 1.8) * (1 - blinkOpen * 0.82);
      if (lashAlpha > 0.04) {
        return {
          alpha: lashAlpha * 0.85,
          r: 42,
          g: 25,
          b: 22,
          lum: 30,
          edgeBoost: 0.45,
          sparkle: 0,
        };
      }
    }
    return null;
  }

  // Shift iris center inside socket based on normalized gaze [-1, 1]
  const shiftX = gazeX * 5.8;
  const shiftY = gazeY * 3.1;
  const curIrisX = eye.irisRestX + shiftX;
  const curIrisY = eye.irisRestY + shiftY;

  const dx = ix - curIrisX;
  const dy = iy - curIrisY;
  const dist = Math.hypot(dx, dy);

  // Sclera base: warm natural ivory with spherical eyelid & corner shading
  const upperLidDist = Math.max(0, iy - topY);
  const lidShadow = 0.68 + 0.32 * smoothstep(0, 3.6, upperLidDist);
  const cornerShadow = 0.76 + 0.24 * (1 - nx * nx * 0.85);
  const tearTint = eye.innerDir * nx > 0.68 ? 0.88 : 1.0;

  let r = 232 * lidShadow * cornerShadow;
  let g = 216 * lidShadow * cornerShadow * tearTint;
  let b = 210 * lidShadow * cornerShadow * tearTint;
  let edgeBoost = 0;
  let sparkle = 0;

  // Iris & pupil rendering with anti-aliased limbal ring
  if (dist < eye.irisR + 1.2) {
    const irisBlend = 1 - smoothstep(eye.irisR - 1.1, eye.irisR + 0.9, dist);
    const radial = clamp01(dist / eye.irisR);

    // Subtle radial iris texture
    const angle = Math.atan2(dy, dx);
    const fiber = 0.5 + 0.5 * Math.sin(angle * 16 + radial * 7);

    // Warm deep espresso-amber iris colors matching Siya's eyes
    let ir = 52 + fiber * 18 * (1 - radial * 0.5);
    let ig = 27 + fiber * 10 * (1 - radial * 0.5);
    let ib = 19 + fiber * 6 * (1 - radial * 0.5);

    // Outer dark limbal ring
    const limbal = smoothstep(0.72, 0.98, radial);
    ir *= 1 - limbal * 0.55;
    ig *= 1 - limbal * 0.55;
    ib *= 1 - limbal * 0.55;

    // Pupil core
    const pupilMask = 1 - smoothstep(eye.irisR * 0.36, eye.irisR * 0.5, dist);
    ir = ir * (1 - pupilMask) + 12 * pupilMask;
    ig = ig * (1 - pupilMask) + 8 * pupilMask;
    ib = ib * (1 - pupilMask) + 10 * pupilMask;

    // Specular catchlight (follows iris slightly + glints upper-left)
    const glint1 = Math.hypot(dx + 2.3, dy + 2.1);
    const glint2 = Math.hypot(dx - 2.6, dy - 1.8);
    const catchlight =
      Math.max(0, 1 - glint1 / 2.2) * 0.95 +
      Math.max(0, 1 - glint2 / 1.4) * 0.42;

    if (catchlight > 0.02) {
      const c = clamp01(catchlight);
      ir = ir * (1 - c) + 255 * c;
      ig = ig * (1 - c) + 247 * c;
      ib = ib * (1 - c) + 244 * c;
      sparkle = c;
    }

    r = r * (1 - irisBlend) + ir * irisBlend;
    g = g * (1 - irisBlend) + ig * irisBlend;
    b = b * (1 - irisBlend) + ib * irisBlend;
    edgeBoost = irisBlend * (0.45 + limbal * 0.25);
  }

  // Subtle upper lash shadow line along top edge of opening
  if (upperLidDist < 1.35) {
    const lashDark = (1 - upperLidDist / 1.35) * 0.58;
    r *= 1 - lashDark;
    g *= 1 - lashDark;
    b *= 1 - lashDark;
    edgeBoost = Math.max(edgeBoost, lashDark * 0.6);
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
  };
}
