import { samplePortrait, type SampledPortrait } from './portraitSampler';
import { ParticleSystem } from './particleSystem';
import { GazeController } from './gazeController';
import { Renderer } from './renderer';
import siyaUrl from './assets/she.jpg';

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.getElementById('portrait-canvas') as HTMLCanvasElement;
const signatureEl = document.getElementById('signature') as HTMLElement;
const replayBtn = document.getElementById('replay-btn') as HTMLButtonElement;
const loadingEl = document.getElementById('loading') as HTMLElement;

const renderer = new Renderer(canvas, prefersReducedMotion);
let loadedImage: HTMLImageElement | null = null;
let currentPortrait: SampledPortrait | null = null;
let currentCols = 0;
let particleSystem: ParticleSystem | null = null;
let gazeController: GazeController | null = null;
let animFrameId = 0;
let lastTime = 0;
let signatureShown = false;

function getAdaptiveCols(): number {
  const w = window.innerWidth;
  if (w < 480) return 90;
  if (w < 840) return 112;
  return 136;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function onResize(): void {
  const dpr = window.devicePixelRatio || 1;
  const targetCols = getAdaptiveCols();

  // Re-sample if crossing mobile/tablet/desktop density breakpoint
  if (loadedImage && Math.abs(targetCols - currentCols) >= 14) {
    currentCols = targetCols;
    currentPortrait = samplePortrait(loadedImage, currentCols);
    renderer.setPortrait(currentPortrait);
    renderer.resize(dpr);
    if (particleSystem) {
      const layout = renderer.computeLayout();
      particleSystem.updateLayout(layout);
      particleSystem.init(
        currentPortrait.cells,
        currentPortrait.cols,
        currentPortrait.rows,
        performance.now(),
        true
      );
    }
    return;
  }

  renderer.resize(dpr);
  if (particleSystem) {
    particleSystem.updateLayout(renderer.computeLayout());
  }
}

function loop(now: number): void {
  const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  particleSystem?.update(now, dt);

  const gaze = gazeController?.update(dt, now) ?? {
    x: 0,
    y: 0,
    mode: 'idle' as const,
    active: false,
  };
  renderer.draw(gaze, now, dt);

  if (!signatureShown && particleSystem && particleSystem.progress > 0.68) {
    signatureShown = true;
    signatureEl.classList.add('visible');
    replayBtn.classList.add('visible');
  }

  animFrameId = requestAnimationFrame(loop);
}

function startAnimation(portrait: SampledPortrait): void {
  signatureShown = false;
  signatureEl.classList.remove('visible');
  replayBtn.classList.remove('visible');
  cancelAnimationFrame(animFrameId);

  const layout = renderer.computeLayout();
  const ps = new ParticleSystem(layout, prefersReducedMotion);

  ps.init(portrait.cells, portrait.cols, portrait.rows, performance.now());
  particleSystem = ps;
  renderer.setParticleSystem(ps);

  lastTime = performance.now();
  animFrameId = requestAnimationFrame(loop);
}

(async () => {
  try {
    // Wait briefly for JetBrains Mono if available, but never block > 800ms
    await Promise.race([
      document.fonts?.ready ?? Promise.resolve(),
      new Promise((r) => setTimeout(r, 800)),
    ]);

    loadedImage = await loadImage(siyaUrl);
    currentCols = getAdaptiveCols();
    currentPortrait = samplePortrait(loadedImage, currentCols);

    loadingEl.style.display = 'none';

    renderer.setPortrait(currentPortrait);
    renderer.resize(window.devicePixelRatio || 1);

    gazeController = new GazeController(
      canvas,
      () => {
        const l = renderer.computeLayout();
        return { x: l.eyesCenterX, y: l.eyesCenterY };
      },
      prefersReducedMotion,
      (x, y, isTouch) => renderer.addCursorTrail(x, y, isTouch)
    );

    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    replayBtn.addEventListener('click', () => {
      if (currentPortrait) startAnimation(currentPortrait);
    });

    startAnimation(currentPortrait);
  } catch (err) {
    console.error('Portrait failed to load', err);
    loadingEl.textContent = '✦ Could not load portrait ✦';
  }
})();
