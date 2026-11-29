import { samplePortrait } from './portraitSampler';
import { ParticleSystem } from './particleSystem';
import { GazeController } from './gazeController';
import { Renderer } from './renderer';
import siyaUrl from './assets/she.jpg';

// ── Reduced-motion preference ─────────────────────────────────────────────────
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── DOM references ────────────────────────────────────────────────────────────
const canvas = document.getElementById('portrait-canvas') as HTMLCanvasElement;
const signatureEl = document.getElementById('signature') as HTMLElement;
const replayBtn = document.getElementById('replay-btn') as HTMLButtonElement;
const loadingEl = document.getElementById('loading') as HTMLElement;

// ── Core instances ────────────────────────────────────────────────────────────
const renderer = new Renderer(canvas, prefersReducedMotion);
let particleSystem: ParticleSystem | null = null;
let gazeController: GazeController | null = null;
let animFrameId = 0;
let lastTime = 0;
let signatureShown = false;

// 100 columns → finer detail, more faithful to photo proportions
const ASCII_COLS = 100;

// ── Load + sample portrait ────────────────────────────────────────────────────
async function loadPortrait(): Promise<ReturnType<typeof samplePortrait>> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(samplePortrait(img, ASCII_COLS));
    img.onerror = reject;
    img.src = siyaUrl;
  });
}

// ── Resize handling ───────────────────────────────────────────────────────────
function onResize(): void {
  const dpr = window.devicePixelRatio || 1;
  renderer.resize(dpr);
  void gazeController; // layout is re-read live via closure in GazeController
}

// ── Main animation loop ───────────────────────────────────────────────────────
function loop(now: number): void {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  particleSystem?.update(now, dt);

  const gaze = gazeController?.update(dt, now) ?? { x: 0, y: 0, mode: 'idle' as const, active: false };
  renderer.draw(gaze, now, dt);

  // Show signature once portrait is well assembled (≥ 70 %)
  if (!signatureShown && particleSystem && particleSystem.progress > 0.70) {
    signatureShown = true;
    signatureEl.classList.add('visible');
    replayBtn.classList.add('visible');
  }

  animFrameId = requestAnimationFrame(loop);
}

// ── Start / replay ────────────────────────────────────────────────────────────
async function startAnimation(portrait: ReturnType<typeof samplePortrait>): Promise<void> {
  signatureShown = false;
  signatureEl.classList.remove('visible');
  replayBtn.classList.remove('visible');
  cancelAnimationFrame(animFrameId);

  const layout = renderer.computeLayout();
  const ps = new ParticleSystem(
    {
      canvasW: canvas.offsetWidth,
      canvasH: canvas.offsetHeight,
      gridOffsetX: layout.gridOffsetX,
      gridOffsetY: layout.gridOffsetY,
      cellW: layout.cellW,
      cellH: layout.cellH,
    },
    prefersReducedMotion
  );

  ps.init(portrait.cells, performance.now());
  particleSystem = ps;
  renderer.setParticleSystem(ps);

  lastTime = performance.now();
  animFrameId = requestAnimationFrame(loop);
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────
(async () => {
  try {
    const portrait = await loadPortrait();
    loadingEl.style.display = 'none';

    renderer.setPortrait(portrait);
    onResize();

    gazeController = new GazeController(
      canvas,
      () => {
        const l = renderer.computeLayout();
        return { x: l.eyesCenterX, y: l.eyesCenterY };
      },
      prefersReducedMotion
    );

    window.addEventListener('resize', onResize, { passive: true });
    replayBtn.addEventListener('click', () => void startAnimation(portrait));

    await startAnimation(portrait);
  } catch (err) {
    console.error('Portrait failed to load', err);
    loadingEl.textContent = '✦ Could not load portrait ✦';
  }
})();
