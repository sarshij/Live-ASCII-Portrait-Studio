import { samplePortrait } from './portraitSampler';
import { ParticleSystem } from './particleSystem';
import { GazeController } from './gazeController';
import { Renderer } from './renderer';
import siyaUrl from './assets/she.jpg';

// ── Reduced-motion preference ─────────────────────────────────────────────────
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── DOM references ────────────────────────────────────────────────────────────
const canvas = document.getElementById('portrait-canvas') as HTMLCanvasElement;
const captionEl = document.getElementById('caption') as HTMLElement;
const subtitleEl = document.getElementById('subtitle') as HTMLElement;
const replayBtn = document.getElementById('replay-btn') as HTMLButtonElement;
const loadingEl = document.getElementById('loading') as HTMLElement;
const instructionEl = document.getElementById('interaction-hint') as HTMLElement;

// ── Core instances ────────────────────────────────────────────────────────────
const renderer = new Renderer(canvas, prefersReducedMotion);
let particleSystem: ParticleSystem | null = null;
let gazeController: GazeController | null = null;
let animFrameId = 0;
let lastTime = 0;
let captionShown = false;

// Number of ASCII columns — the portrait will be sampled at this resolution.
// 80 cols feels extremely detailed on most screens.
const ASCII_COLS = 80;

// ── Load + sample portrait ────────────────────────────────────────────────────
async function loadPortrait(): Promise<ReturnType<typeof samplePortrait>> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const portrait = samplePortrait(img, ASCII_COLS);
      resolve(portrait);
    };
    img.onerror = reject;
    img.src = siyaUrl;
  });
}

// ── Resize handling ───────────────────────────────────────────────────────────
function onResize(): void {
  const dpr = window.devicePixelRatio || 1;
  renderer.resize(dpr);

  if (gazeController) {
    // The gaze controller's eyesOriginProvider already closes over `renderer`,
    // so calling computeLayout() on each pointer event is sufficient.
    void gazeController;
  }
}

// ── Main animation loop ───────────────────────────────────────────────────────
function loop(now: number): void {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;

  particleSystem?.update(now, dt);

  const gaze = gazeController?.update(dt, now) ?? { x: 0, y: 0, mode: 'idle' as const, active: false };
  renderer.draw(gaze, now, dt);

  // Once ≥ 60 % settled, fade in the romantic caption
  if (!captionShown && particleSystem && particleSystem.progress > 0.6) {
    captionShown = true;
    captionEl.classList.add('visible');
    subtitleEl.classList.add('visible');
    instructionEl.classList.add('visible');
    replayBtn.classList.add('visible');
  }

  animFrameId = requestAnimationFrame(loop);
}

// ── Replay ────────────────────────────────────────────────────────────────────
async function startAnimation(portrait: ReturnType<typeof samplePortrait>): Promise<void> {
  captionShown = false;
  captionEl.classList.remove('visible');
  subtitleEl.classList.remove('visible');
  instructionEl.classList.remove('visible');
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

    // Set up gaze controller; eyesOriginProvider captures renderer's live layout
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
