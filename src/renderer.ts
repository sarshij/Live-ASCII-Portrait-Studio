import type { SampledPortrait } from './portraitSampler';
import { evaluateEyeCell } from './portraitSampler';
import type { ParticleSystem } from './particleSystem';
import type { GazeState } from './gazeController';

/** Stardust / floating heart ember data */
interface FloatEmber {
  x: number;
  y: number;
  vy: number;
  vx: number;
  size: number;
  opacity: number;
  char: string;
  hue: number;
  lifespan: number;
  age: number;
}

const EMBER_CHARS = ['✦', '✧', '♡', '·', '⋆', '˚', '•', '°'];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hsla(h: number, s: number, l: number, a: number): string {
  return `hsla(${h},${s}%,${l}%,${a})`;
}

export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private portrait: SampledPortrait | null = null;
  private particleSystem: ParticleSystem | null = null;
  private embers: FloatEmber[] = [];
  private emberSpawnTimer = 0;
  private fontFamily = '"Courier New", Courier, monospace';
  private reducedMotion: boolean;

  /** Layout values computed on each resize */
  private gridOffsetX = 0;
  private gridOffsetY = 0;
  private cellPxW = 0;
  private cellPxH = 0;
  private portraitPxW = 0;
  private portraitPxH = 0;

  /** Glow pass: reserved for future multi-pass rendering */
  private glowCanvas: OffscreenCanvas | null = null;

  constructor(canvas: HTMLCanvasElement, reducedMotion: boolean) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot get 2D context');
    this.ctx = ctx;
  }

  setPortrait(portrait: SampledPortrait): void {
    this.portrait = portrait;
  }

  setParticleSystem(ps: ParticleSystem): void {
    this.particleSystem = ps;
  }

  /**
   * Returns the layout config needed by the ParticleSystem and GazeController.
   */
  computeLayout(): {
    gridOffsetX: number;
    gridOffsetY: number;
    cellW: number;
    cellH: number;
    eyesCenterX: number;
    eyesCenterY: number;
  } {
    return {
      gridOffsetX: this.gridOffsetX,
      gridOffsetY: this.gridOffsetY,
      cellW: this.cellPxW,
      cellH: this.cellPxH,
      eyesCenterX:
        this.portrait
          ? this.gridOffsetX + this.portrait.eyesCenterNormX * this.portraitPxW
          : this.canvas.width / 2,
      eyesCenterY:
        this.portrait
          ? this.gridOffsetY + this.portrait.eyesCenterNormY * this.portraitPxH
          : this.canvas.height * 0.42,
    };
  }

  resize(devicePixelRatio: number): void {
    const container = this.canvas.parentElement ?? document.body;
    const rect = container.getBoundingClientRect();
    const dpr = devicePixelRatio;

    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    this.ctx.scale(dpr, dpr);

    // The portrait grid fills up to 92 vw / 85 vh, centered,
    // preserving a 1:1 portrait aspect ratio (cols x rows in character space).
    if (this.portrait) {
      const { cols, rows } = this.portrait;
      const charAspect = rows / cols; // height / width in character-cell units
      const availW = rect.width * 0.9;
      const availH = rect.height * 0.74; // leave room for caption below

      let pxW: number;
      let pxH: number;

      if (availW * charAspect <= availH) {
        pxW = availW;
        pxH = availW * charAspect;
      } else {
        pxH = availH;
        pxW = availH / charAspect;
      }

      this.cellPxW = pxW / cols;
      this.cellPxH = pxH / rows;
      this.portraitPxW = pxW;
      this.portraitPxH = pxH;
      this.gridOffsetX = (rect.width - pxW) / 2;
      this.gridOffsetY = rect.height * 0.07; // slight top margin

      // Rebuild glow offscreen canvas (reserved for future multi-pass glow)
      try {
        this.glowCanvas = new OffscreenCanvas(
          Math.round(rect.width),
          Math.round(rect.height)
        );
        void this.glowCanvas.getContext('2d');
      } catch {
        this.glowCanvas = null;
      }
    }
  }

  private spawnEmbers(dt: number, _now: number): void {
    if (this.reducedMotion) return;
    this.emberSpawnTimer += dt;
    const rate = 0.18; // embers per second
    if (this.emberSpawnTimer > 1 / rate) {
      this.emberSpawnTimer = 0;
      const e: FloatEmber = {
        x: this.gridOffsetX + Math.random() * this.portraitPxW,
        y: this.gridOffsetY + this.portraitPxH * (0.3 + Math.random() * 0.65),
        vx: (Math.random() - 0.5) * 14,
        vy: -(8 + Math.random() * 18),
        size: 8 + Math.random() * 11,
        opacity: 0,
        char: EMBER_CHARS[Math.floor(Math.random() * EMBER_CHARS.length)],
        hue: 330 + Math.random() * 50, // rose to warm-gold
        lifespan: 2.6 + Math.random() * 2.2,
        age: 0,
      };
      this.embers.push(e);
    }

    // Keep ember count bounded
    if (this.embers.length > 38) this.embers.splice(0, this.embers.length - 38);
  }

  private updateEmbers(dt: number): void {
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i];
      e.age += dt;
      const t = e.age / e.lifespan;
      if (t >= 1) {
        this.embers.splice(i, 1);
        continue;
      }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vy += 2.5 * dt; // gentle gravity
      e.vx *= 0.985;

      // Fade in then out
      e.opacity = t < 0.18
        ? t / 0.18
        : t < 0.72
        ? 1
        : 1 - (t - 0.72) / 0.28;
    }
  }

  private drawEmbers(): void {
    const ctx = this.ctx;
    for (const e of this.embers) {
      ctx.save();
      ctx.globalAlpha = e.opacity * 0.72;
      ctx.font = `${e.size}px serif`;
      ctx.fillStyle = hsla(e.hue, 90, 76, 1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.char, e.x, e.y);
      ctx.restore();
    }
  }

  /**
   * Main draw call. Called every animation frame.
   */
  draw(gaze: GazeState, now: number, dt: number): void {
    const portrait = this.portrait;
    const ps = this.particleSystem;
    if (!portrait || !ps) return;

    const ctx = this.ctx;
    const cw = this.canvas.width / (window.devicePixelRatio || 1);
    const ch = this.canvas.height / (window.devicePixelRatio || 1);

    // ── Clear ────────────────────────────────────────────────────────────────
    ctx.fillStyle = '#0a0612';
    ctx.fillRect(0, 0, cw, ch);

    // ── Background velvet radial glow centred on the portrait ────────────────
    const bgGlow = ctx.createRadialGradient(
      this.gridOffsetX + this.portraitPxW * 0.5,
      this.gridOffsetY + this.portraitPxH * 0.46,
      0,
      this.gridOffsetX + this.portraitPxW * 0.5,
      this.gridOffsetY + this.portraitPxH * 0.46,
      Math.max(this.portraitPxW, this.portraitPxH) * 0.82
    );
    bgGlow.addColorStop(0, 'rgba(90,28,68,0.38)');
    bgGlow.addColorStop(0.52, 'rgba(44,10,44,0.22)');
    bgGlow.addColorStop(1, 'rgba(10,6,18,0)');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, cw, ch);

    // ── Portrait & particles ─────────────────────────────────────────────────
    const particles = ps.getVisibleParticles(cw, ch);
    const { cellPxH: cH } = this;

    // Pre-evaluate eye cells so they can be injected into the particle system
    if (ps.progress > 0.05) {
      for (const cell of portrait.cells) {
        if (cell.eyeIndex < 0) continue;
        const dyn = evaluateEyeCell(cell, gaze.x, gaze.y, 1.0);
        ps.updateEyeCell(cell.col, cell.row, dyn.r, dyn.g, dyn.b, dyn.char);
      }
    }

    // Choose font size so characters neatly fill each cell
    const fontSize = Math.max(5, Math.round(cH * 1.08));
    ctx.font = `${fontSize}px ${this.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const p of particles) {
      if (p.alpha < 0.01) continue;

      const displayX = p.x;
      const displayY = p.y;

      // Settling progress controls subtle "dissolving into place" opacity
      const settleGlow = p.settled
        ? 0
        : Math.pow(1 - p.settleFraction, 2.6) * 0.42;

      ctx.globalAlpha = Math.min(1, p.alpha) * (1 - settleGlow * 0.1);

      // Extra glow on eye cells — their luminance pulse makes gaze feel alive
      if (p.isEye && p.settled) {
        ctx.save();
        ctx.globalAlpha *= 0.26;
        ctx.shadowBlur = 7;
        ctx.shadowColor = `rgb(${p.r},${p.g >> 1},${p.b >> 1})`;
        ctx.fillStyle = `rgb(${p.r},${p.g},${p.b})`;
        ctx.fillText(p.char, displayX, displayY);
        ctx.restore();
        ctx.globalAlpha = Math.min(1, p.alpha);
      }

      // In-flight particles glow rose-gold, then cool to their final color
      let fr = p.r, fg = p.g, fb = p.b;
      if (!p.settled && settleGlow > 0.05) {
        fr = lerp(p.r, 255, settleGlow * 0.38);
        fg = lerp(p.g, 170, settleGlow * 0.22);
        fb = lerp(p.b, 190, settleGlow * 0.22);
      }

      ctx.fillStyle = `rgb(${Math.round(fr)},${Math.round(fg)},${Math.round(fb)})`;
      ctx.fillText(p.char, displayX, displayY);
    }

    ctx.globalAlpha = 1;

    // ── Floating embers ──────────────────────────────────────────────────────
    if (!this.reducedMotion) {
      this.spawnEmbers(dt, now);
      this.updateEmbers(dt);
    }
    if (ps.progress > 0.4) {
      this.drawEmbers();
    }
  }
}
