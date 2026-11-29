import type { SampledPortrait } from './portraitSampler';
import { evaluateEyeCell } from './portraitSampler';
import type { ParticleSystem } from './particleSystem';
import type { GazeState } from './gazeController';

/** Stardust / floating heart ember */
interface FloatEmber {
  x: number; y: number;
  vx: number; vy: number;
  size: number; opacity: number;
  char: string; hue: number;
  lifespan: number; age: number;
}

const EMBER_CHARS = ['✦', '✧', '♡', '·', '⋆', '˚', '•', '°'];

function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }

export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private portrait: SampledPortrait | null = null;
  private particleSystem: ParticleSystem | null = null;
  private embers: FloatEmber[] = [];
  private emberSpawnTimer = 0;
  private fontFamily = '"Courier New", Courier, monospace';
  private reducedMotion: boolean;

  // Layout — recomputed on every resize
  private gridOffsetX = 0;
  private gridOffsetY = 0;
  private cellPxW = 0;
  private cellPxH = 0;
  private portraitPxW = 0;
  private portraitPxH = 0;
  // logical (CSS) canvas size
  private cssW = 0;
  private cssH = 0;

  constructor(canvas: HTMLCanvasElement, reducedMotion: boolean) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot get 2D context');
    this.ctx = ctx;
  }

  setPortrait(portrait: SampledPortrait): void { this.portrait = portrait; }
  setParticleSystem(ps: ParticleSystem): void   { this.particleSystem = ps; }

  computeLayout(): {
    gridOffsetX: number; gridOffsetY: number;
    cellW: number; cellH: number;
    eyesCenterX: number; eyesCenterY: number;
  } {
    return {
      gridOffsetX: this.gridOffsetX,
      gridOffsetY: this.gridOffsetY,
      cellW: this.cellPxW,
      cellH: this.cellPxH,
      eyesCenterX: this.portrait
        ? this.gridOffsetX + this.portrait.eyesCenterNormX * this.portraitPxW
        : this.cssW / 2,
      eyesCenterY: this.portrait
        ? this.gridOffsetY + this.portrait.eyesCenterNormY * this.portraitPxH
        : this.cssH * 0.44,
    };
  }

  resize(devicePixelRatio: number): void {
    const container = this.canvas.parentElement ?? document.body;
    const rect = container.getBoundingClientRect();
    const dpr = devicePixelRatio;

    this.canvas.width  = Math.round(rect.width  * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.canvas.style.width  = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    this.ctx.scale(dpr, dpr);
    this.cssW = rect.width;
    this.cssH = rect.height;

    if (!this.portrait) return;

    const { cols, rows } = this.portrait;
    // characters are ~0.56 w/h, so the grid's true pixel aspect is rows/cols * (1/0.56)
    const charAspect = (rows / cols) * (1 / 0.56); // height / width in pixels

    // Fill 96 % width OR 90 % height (less the 3.5 rem signature strip at bottom)
    const signatureStripPx = Math.max(52, rect.height * 0.072);
    const availW = rect.width  * 0.96;
    const availH = rect.height * 0.96 - signatureStripPx;

    let pxW: number, pxH: number;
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

    // Centre the portrait (vertically shifted slightly up to leave room for signature)
    this.gridOffsetX = (rect.width  - pxW) / 2;
    this.gridOffsetY = (rect.height - pxH - signatureStripPx) / 2;
  }

  // ── Embers ──────────────────────────────────────────────────────────────────
  private spawnEmbers(dt: number): void {
    if (this.reducedMotion) return;
    this.emberSpawnTimer += dt;
    const rate = 0.22;
    if (this.emberSpawnTimer > 1 / rate) {
      this.emberSpawnTimer = 0;
      this.embers.push({
        x: this.gridOffsetX + Math.random() * this.portraitPxW,
        y: this.gridOffsetY + this.portraitPxH * (0.25 + Math.random() * 0.65),
        vx: (Math.random() - 0.5) * 16,
        vy: -(9 + Math.random() * 20),
        size: 9 + Math.random() * 12,
        opacity: 0,
        char: EMBER_CHARS[Math.floor(Math.random() * EMBER_CHARS.length)],
        hue: 325 + Math.random() * 55,
        lifespan: 2.4 + Math.random() * 2.0,
        age: 0,
      });
      if (this.embers.length > 42) this.embers.splice(0, this.embers.length - 42);
    }
  }

  private updateEmbers(dt: number): void {
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i];
      e.age += dt;
      const t = e.age / e.lifespan;
      if (t >= 1) { this.embers.splice(i, 1); continue; }
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.vy += 2.8 * dt;
      e.vx *= 0.982;
      e.opacity = t < 0.15 ? t / 0.15
                : t < 0.70 ? 1
                : 1 - (t - 0.70) / 0.30;
    }
  }

  private drawEmbers(): void {
    const ctx = this.ctx;
    for (const e of this.embers) {
      ctx.save();
      ctx.globalAlpha = e.opacity * 0.70;
      ctx.font = `${e.size}px serif`;
      ctx.fillStyle = `hsl(${e.hue},88%,74%)`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(e.char, e.x, e.y);
      ctx.restore();
    }
  }

  // ── Main draw ────────────────────────────────────────────────────────────────
  draw(gaze: GazeState, _now: number, dt: number): void {
    const portrait = this.portrait;
    const ps = this.particleSystem;
    if (!portrait || !ps) return;

    const ctx = this.ctx;
    const cw = this.cssW;
    const ch = this.cssH;

    // ── Clear to deep velvet ─────────────────────────────────────────────────
    ctx.fillStyle = '#080410';
    ctx.fillRect(0, 0, cw, ch);

    // ── Soft radial glow centred on the portrait ─────────────────────────────
    const cx = this.gridOffsetX + this.portraitPxW * 0.5;
    const cy = this.gridOffsetY + this.portraitPxH * 0.46;
    const gr = Math.max(this.portraitPxW, this.portraitPxH) * 0.76;
    const bgGlow = ctx.createRadialGradient(cx, cy, 0, cx, cy, gr);
    bgGlow.addColorStop(0,    'rgba(100,22,66,0.42)');
    bgGlow.addColorStop(0.46, 'rgba(50,8,46,0.26)');
    bgGlow.addColorStop(1,    'rgba(8,4,16,0)');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, cw, ch);

    // ── Eye evaluation ───────────────────────────────────────────────────────
    if (ps.progress > 0.04) {
      for (const cell of portrait.cells) {
        if (cell.eyeIndex < 0) continue;
        const dyn = evaluateEyeCell(cell, gaze.x, gaze.y, 1.0);
        ps.updateEyeCell(cell.col, cell.row, dyn.r, dyn.g, dyn.b, dyn.char);
      }
    }

    // ── Render particles ─────────────────────────────────────────────────────
    const particles = ps.getVisibleParticles(cw, ch);
    const fontSize = Math.max(5, Math.round(this.cellPxH * 1.12));
    ctx.font = `${fontSize}px ${this.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const p of particles) {
      if (p.alpha < 0.01) continue;

      // In-flight warm glow
      const sg = p.settled ? 0 : Math.pow(1 - p.settleFraction, 2.8) * 0.44;
      ctx.globalAlpha = Math.min(1, p.alpha);

      // Eye cells: subtle warm shadow for depth
      if (p.isEye && p.settled) {
        ctx.save();
        ctx.shadowBlur = 8;
        ctx.shadowColor = `rgb(${p.r},${(p.g * 0.5) | 0},${(p.b * 0.4) | 0})`;
        ctx.fillStyle = `rgb(${p.r},${p.g},${p.b})`;
        ctx.fillText(p.char, p.x, p.y);
        ctx.restore();
        continue;
      }

      let fr = p.r, fg = p.g, fb = p.b;
      if (!p.settled && sg > 0.05) {
        fr = lerp(p.r, 255, sg * 0.42);
        fg = lerp(p.g, 165, sg * 0.24);
        fb = lerp(p.b, 185, sg * 0.24);
      }

      ctx.fillStyle = `rgb(${fr | 0},${fg | 0},${fb | 0})`;
      ctx.fillText(p.char, p.x, p.y);
    }

    ctx.globalAlpha = 1;

    // ── Embers (appear once portrait is half-done) ───────────────────────────
    if (!this.reducedMotion) {
      this.spawnEmbers(dt);
      this.updateEmbers(dt);
    }
    if (ps.progress > 0.35) this.drawEmbers();
  }
}
