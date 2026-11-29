import { samplePortrait, type SampledPortrait } from './portraitSampler';
import { ParticleSystem } from './particleSystem';
import { Renderer } from './renderer';
import demoImageUrl from '../GITHUBF.png';

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const canvas = document.getElementById('portrait-canvas') as HTMLCanvasElement;
const stage = document.getElementById('stage') as HTMLElement;
const signatureEl = document.getElementById('signature') as HTMLElement;
const signatureNameEl = document.querySelector('.from-name') as HTMLElement;
const imageInput = document.getElementById('image-input') as HTMLInputElement;
const removeWhiteBgInput = document.getElementById('remove-white-bg') as HTMLInputElement;
const nameInput = document.getElementById('subject-name') as HTMLInputElement;
const densityInput = document.getElementById('density') as HTMLInputElement;
const wanderInput = document.getElementById('wander') as HTMLInputElement;
const gatherInput = document.getElementById('gather') as HTMLInputElement;
const glowInput = document.getElementById('glow') as HTMLInputElement;
const generateBtn = document.getElementById('generate-btn') as HTMLButtonElement;
const replayBtn = document.getElementById('replay-btn') as HTMLButtonElement;
const saveBtn = document.getElementById('save-btn') as HTMLButtonElement;
const statusEl = document.getElementById('editor-status') as HTMLElement;
const loadingEl = document.getElementById('loading') as HTMLElement;
const heroImage = document.getElementById('hero-image') as HTMLImageElement;
const previewLabel = document.getElementById('preview-label') as HTMLElement;

const densityValue = document.getElementById('density-value') as HTMLOutputElement;
const wanderValue = document.getElementById('wander-value') as HTMLOutputElement;
const gatherValue = document.getElementById('gather-value') as HTMLOutputElement;
const glowValue = document.getElementById('glow-value') as HTMLOutputElement;

const renderer = new Renderer(canvas, prefersReducedMotion);
let loadedImage: HTMLImageElement | null = null;
let currentPortrait: SampledPortrait | null = null;
let particleSystem: ParticleSystem | null = null;
let imageObjectUrl: string | null = null;
let animFrameId = 0;
let lastTime = 0;
let signatureShown = false;
let portraitComplete = false;
let densityTimer = 0;
let lastDensityUpdateAt = 0;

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
    img.onerror = () => reject(new Error('The selected file could not be loaded as an image.'));
    img.src = src;
  });
}

function updateControlValues(): void {
  densityValue.value = densityInput.value;
  wanderValue.value = `${Number(wanderInput.value).toFixed(1)}s`;
  gatherValue.value = `${Number(gatherInput.value).toFixed(1)}s`;
  glowValue.value = `${glowInput.value}%`;
}

function getMotionSettings() {
  return {
    wanderSeconds: Number(wanderInput.value),
    gatherSeconds: Number(gatherInput.value),
  };
}

function updatePortraitName(): string {
  const name = nameInput.value.trim() || 'Your portrait';
  signatureNameEl.textContent = name;
  signatureEl.setAttribute('aria-label', `Portrait dedication to ${name}`);
  canvas.setAttribute('aria-label', `Animated particle portrait for ${name}`);
  stage.setAttribute('aria-label', `Animated particle portrait for ${name}`);
  document.title = `Stardust Portrait Studio — ${name}`;
  return name;
}

function startAnimation(portrait: SampledPortrait): void {
  signatureShown = false;
  portraitComplete = false;
  saveBtn.disabled = true;
  signatureEl.classList.remove('visible');
  cancelAnimationFrame(animFrameId);

  const layout = renderer.computeLayout();
  const ps = new ParticleSystem(layout, prefersReducedMotion, getMotionSettings());

  ps.init(portrait.cells, performance.now());
  particleSystem = ps;
  renderer.setParticleSystem(ps);

  lastTime = performance.now();
  animFrameId = requestAnimationFrame(loop);
}

function generatePortrait(): void {
  if (!loadedImage) return;

  try {
    const cols = Number(densityInput.value);
    currentPortrait = samplePortrait(
      loadedImage,
      cols,
      { removeWhiteBackground: removeWhiteBgInput.checked }
    );
    renderer.setPortrait(currentPortrait);
    renderer.setGlow(Number(glowInput.value) / 100);
    renderer.resize(window.devicePixelRatio || 1);
    updatePortraitName();
    updateControlValues();
    startAnimation(currentPortrait);
    statusEl.textContent = 'Your portrait is gathering from stardust…';
  } catch (err) {
    console.error('Portrait could not be generated', err);
    statusEl.textContent = 'Could not generate the portrait. Try another image or lower particle detail.';
  }
}

function updatePortraitLive(): void {
  if (!loadedImage) return;

  try {
    currentPortrait = samplePortrait(loadedImage, Number(densityInput.value), {
      removeWhiteBackground: removeWhiteBgInput.checked,
    });
    renderer.setPortrait(currentPortrait);
    renderer.setGlow(Number(glowInput.value) / 100);
    renderer.resize(window.devicePixelRatio || 1);
    updatePortraitName();
    updateControlValues();

    if (particleSystem) {
      particleSystem.updatePortrait(
        currentPortrait.cells,
        renderer.computeLayout(),
        performance.now()
      );
      portraitComplete = particleSystem.progress >= 0.999;
      saveBtn.disabled = !portraitComplete;
    } else {
      startAnimation(currentPortrait);
    }

    statusEl.textContent = portraitComplete
      ? 'Portrait complete. Save a PNG whenever you like.'
      : 'Your portrait is updating as you explore…';
  } catch (err) {
    console.error('Portrait could not be updated', err);
    statusEl.textContent = 'Could not update the portrait. Try another image or lower particle detail.';
  }
}

function scheduleLivePortraitUpdate(): void {
  const minInterval = 32;
  const elapsed = performance.now() - lastDensityUpdateAt;
  if (elapsed >= minInterval || lastDensityUpdateAt === 0) {
    window.clearTimeout(densityTimer);
    densityTimer = 0;
    lastDensityUpdateAt = performance.now();
    updatePortraitLive();
  } else if (!densityTimer) {
    densityTimer = window.setTimeout(() => {
      densityTimer = 0;
      lastDensityUpdateAt = performance.now();
      updatePortraitLive();
    }, minInterval - elapsed);
  }
}

function applyMotionSettings(): void {
  if (!particleSystem || !currentPortrait) return;

  if (particleSystem.progress >= 0.999) {
    startAnimation(currentPortrait);
  } else {
    particleSystem.updateMotion(getMotionSettings(), performance.now());
  }
  statusEl.textContent = 'Motion settings are updating live…';
}

function loop(now: number): void {
  const dt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  particleSystem?.update(now, dt);

  renderer.draw(now, dt);

  const progress = particleSystem?.progress ?? 0;
  if (!signatureShown && progress > 0.78) {
    signatureShown = true;
    signatureEl.classList.add('visible');
  }
  if (!portraitComplete && progress >= 0.999) {
    portraitComplete = true;
    saveBtn.disabled = false;
    statusEl.textContent = 'Portrait complete. Save a PNG whenever you like.';
  }

  animFrameId = requestAnimationFrame(loop);
}

function onResize(): void {
  renderer.resize(window.devicePixelRatio || 1);
  if (particleSystem) {
    particleSystem.updateLayout(renderer.computeLayout());
  }
}

function savePng(): void {
  if (!portraitComplete) return;
  const name = updatePortraitName();
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = canvas.width;
  exportCanvas.height = canvas.height;
  const ctx = exportCanvas.getContext('2d');
  if (!ctx) {
    statusEl.textContent = 'Could not create the PNG export.';
    return;
  }

  ctx.drawImage(canvas, 0, 0);
  const scale = canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 1;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 300 ${Math.max(14, 22 * scale)}px "Cormorant Garamond", Georgia, serif`;
  ctx.shadowColor = 'rgba(235, 115, 139, 0.45)';
  ctx.shadowBlur = 12 * scale;
  ctx.fillStyle = '#f6becb';
  ctx.fillText(`— ${name} ♡`, exportCanvas.width / 2, exportCanvas.height - 17 * scale);
  ctx.restore();

  exportCanvas.toBlob((blob) => {
    if (!blob) {
      statusEl.textContent = 'The PNG could not be created.';
      return;
    }

    const link = document.createElement('a');
    const safeName = name.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '') || 'portrait';
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = `${safeName}-portrait.png`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    statusEl.textContent = 'PNG saved to your downloads.';
  }, 'image/png');
}

imageInput.addEventListener('change', async () => {
  const file = imageInput.files?.[0];
  if (!file) return;
  if (file.type && !file.type.startsWith('image/')) {
    statusEl.textContent = 'Choose a supported image file.';
    return;
  }

  const nextUrl = URL.createObjectURL(file);
  try {
    const nextImage = await loadImage(nextUrl);
    if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
    imageObjectUrl = nextUrl;
    loadedImage = nextImage;
    heroImage.src = nextUrl;
    previewLabel.textContent = 'YOUR PORTRAIT';
    nameInput.value = '';
    updatePortraitName();
    statusEl.textContent = `${file.name} loaded. Generating your portrait…`;
    generatePortrait();
  } catch (err) {
    URL.revokeObjectURL(nextUrl);
    console.error('Selected image could not be loaded', err);
    statusEl.textContent = 'That image could not be opened. Try a different file.';
  }
});

densityInput.addEventListener('input', () => {
  updateControlValues();
  scheduleLivePortraitUpdate();
});

for (const input of [wanderInput, gatherInput]) {
  input.addEventListener('input', () => {
    updateControlValues();
    applyMotionSettings();
  });
}

glowInput.addEventListener('input', () => {
  updateControlValues();
  renderer.setGlow(Number(glowInput.value) / 100);
  statusEl.textContent = 'Stardust glow updated live.';
});

nameInput.addEventListener('input', updatePortraitName);
removeWhiteBgInput.addEventListener('change', () => {
  window.clearTimeout(densityTimer);
  densityTimer = 0;
  lastDensityUpdateAt = performance.now();
  updatePortraitLive();
});
generateBtn.addEventListener('click', generatePortrait);
replayBtn.addEventListener('click', () => {
  if (!currentPortrait) return;
  startAnimation(currentPortrait);
  statusEl.textContent = 'The stardust is gathering again…';
});
saveBtn.addEventListener('click', savePng);
window.addEventListener('resize', onResize, { passive: true });
window.addEventListener('orientationchange', onResize, { passive: true });
canvas.addEventListener(
  'pointermove',
  (event) => {
    const bounds = canvas.getBoundingClientRect();
    renderer.addCursorTrail(
      event.clientX - bounds.left,
      event.clientY - bounds.top,
      event.pointerType === 'touch'
    );
  },
  { passive: true }
);
window.addEventListener('beforeunload', () => {
  if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
});

(async () => {
  try {
    heroImage.src = demoImageUrl;
    await Promise.race([
      document.fonts?.ready ?? Promise.resolve(),
      new Promise((resolve) => setTimeout(resolve, 800)),
    ]);

    loadedImage = await loadImage(demoImageUrl);
    densityInput.value = String(getAdaptiveCols());
    updateControlValues();
    updatePortraitName();
    loadingEl.style.display = 'none';
    generatePortrait();

  } catch (err) {
    console.error('Demo portrait failed to load', err);
    loadingEl.textContent = '✦ Could not load the demo portrait ✦';
    statusEl.textContent = 'Could not load the demo image.';
  }
})();
