import type { SampledPortrait } from './portraitSampler';
import { evaluateEyeCell, CHAR_ASPECT } from './portraitSampler';
import type { ParticleSystem } from './particleSystem';
import type { GazeState } from './gazeController';

// ── Types ─────────────────────────────────────────────────────────────────────
interface FloatEmber {
  x: number; y: number; vx: number; vy: number;
  size: number; opacity: number; char: string;
  hue: number; lifespan: number; age: number;
}

/** A single bird silhouette flying across the sky */
interface Bird {
  x: number;         // current X (css px)
  y: number;         // current Y (css px), tied to baseY + oscillation
  baseY: number;     // resting altitude
  speed: number;     // horizontal px / s
  dir: 1 | -1;       // +1 = right, -1 = left
  scale: number;     // overall size multiplier
  wingPhase: number; // current wing-flap angle (radians)
  wingSpeed: number; // rad / s
  oscPhase: number;  // vertical sine phase
  opacity: number;   // 0-1
}

/** A faint background star */
interface Star {
  x: number; y: number; r: number;
  baseOp: number; phase: number; speed: number;
  hue: number;
}

const EMBER_CHARS = ['✦', '✧', '♡', '·', '⋆', '˚', '•', '°'];

function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }

// ── Renderer ──────────────────────────────────────────────────────────────────
export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private portrait: SampledPortrait | null = null;
  private particleSystem: ParticleSystem | null = null;
  private reducedMotion: boolean;
  private fontFamily = '"Courier New", Courier, monospace';

  // Layout (CSS pixels, recomputed on resize)
  private gridOffsetX = 0;
  private gridOffsetY = 0;
  private cellPxW = 0;
  private cellPxH = 0;
  private portraitPxW = 0;
  private portraitPxH = 0;
  private cssW = 0;
  private cssH = 0;

  // Romantic scene elements
  private embers: FloatEmber[] = [];
  private emberSpawnTimer = 0;
  private birds: Bird[] = [];
  private stars: Star[] = [];
  private sceneInitDone = false;

  constructor(canvas: HTMLCanvasElement, reducedMotion: boolean) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot get 2D context');
    this.ctx = ctx;
  }

  setPortrait(p: SampledPortrait): void { this.portrait = p; }
  setParticleSystem(ps: ParticleSystem): void { this.particleSystem = ps; }

  computeLayout() {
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
    this.computePortraitLayout(rect.width, rect.height);
    if (!this.sceneInitDone) {
      this.initStars();
      this.initBirds();
      this.sceneInitDone = true;
    }
  }

  private computePortraitLayout(w: number, h: number): void {
    const { cols } = this.portrait!;
    const rows = Math.round(cols * CHAR_ASPECT);

    // With CHAR_ASPECT=0.6, portrait grid pixel dimensions:
    // pxH / pxW = (rows * cellPxH) / (cols * cellPxW) = CHAR_ASPECT * (1/CHAR_ASPECT) = 1
    // → portrait is always square on screen.
    const sigH   = Math.max(44, h * 0.07);   // signature strip
    const availW = w * 0.96;
    const availH = h * 0.96 - sigH;
    const size   = Math.min(availW, availH);  // square portrait

    this.portraitPxW = size;
    this.portraitPxH = size;
    this.cellPxW     = size / cols;
    this.cellPxH     = size / rows;
    this.gridOffsetX = (w - size) / 2;
    this.gridOffsetY = (h - size - sigH) / 2;
  }

  // ── Stars ──────────────────────────────────────────────────────────────────
  private initStars(): void {
    this.stars = [];
    const count = 55;
    for (let i = 0; i < count; i++) {
      this.stars.push({
        x: Math.random() * this.cssW,
        y: Math.random() * this.cssH,
        r: 0.5 + Math.random() * 1.1,
        baseOp: 0.12 + Math.random() * 0.28,
        phase: Math.random() * Math.PI * 2,
        speed: 0.3 + Math.random() * 0.7,
        hue: Math.random() < 0.5 ? 340 + Math.random() * 30 : 42 + Math.random() * 20,
      });
    }
  }

  private drawStars(now: number): void {
    const ctx = this.ctx;
    for (const s of this.stars) {
      const op = s.baseOp * (0.55 + 0.45 * Math.sin(now / 1000 * s.speed + s.phase));
      ctx.save();
      ctx.globalAlpha = op;
      ctx.fillStyle = `hsl(${s.hue},70%,78%)`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // ── Birds ──────────────────────────────────────────────────────────────────
  private initBirds(): void {
    this.birds = [];
    const count = 7;
    for (let i = 0; i < count; i++) {
      this.birds.push(this.makeBird(i));
    }
  }

  private makeBird(i: number): Bird {
    const dir = (Math.random() < 0.5 ? 1 : -1) as 1 | -1;
    const h   = this.cssH;
    const w   = this.cssW;
    // Birds fly in the sky region — top 28 % of screen
    const baseY = h * (0.04 + (i / 7) * 0.22);
    return {
      x:         dir === 1 ? -40 : w + 40,
      y:         baseY,
      baseY,
      speed:     22 + Math.random() * 28,       // px/s
      dir,
      scale:     0.55 + Math.random() * 0.7,
      wingPhase: Math.random() * Math.PI * 2,
      wingSpeed: 2.8 + Math.random() * 2.0,     // rad/s
      oscPhase:  Math.random() * Math.PI * 2,
      opacity:   0.18 + Math.random() * 0.22,   // very subtle
    };
  }

  private updateBirds(dt: number, now: number): void {
    const w = this.cssW;
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      b.x          += b.dir * b.speed * dt;
      b.wingPhase  += b.wingSpeed * dt;
      b.y           = b.baseY + Math.sin(now / 1000 * 0.6 + b.oscPhase) * 4;

      // Reset when off-screen
      if ((b.dir === 1 && b.x > w + 60) || (b.dir === -1 && b.x < -60)) {
        this.birds[i] = this.makeBird(i);
      }
    }
  }

  private drawBird(b: Bird): void {
    const ctx = this.ctx;
    const s   = b.scale;
    // Wing flap: wingAngle oscillates ±1, controlling curve height
    const wa  = Math.sin(b.wingPhase);         // -1..1
    const w   = s * 11;                         // half wingspan
    const dip = s * 5 * wa;                     // wing tip vertical displacement

    ctx.save();
    ctx.globalAlpha = b.opacity;
    ctx.translate(b.x, b.y);
    if (b.dir === -1) ctx.scale(-1, 1);        // flip for left-flyers

    ctx.strokeStyle = 'rgba(210,175,190,1)';
    ctx.lineWidth   = s * 1.3;
    ctx.lineCap     = 'round';
    ctx.beginPath();
    // Left wing (body → tip)
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-w * 0.45, -dip * 0.6, -w, -dip + s * 1.8);
    // Right wing
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo( w * 0.45, -dip * 0.6,  w, -dip + s * 1.8);
    ctx.stroke();
    ctx.restore();
  }

  // ── Embers ─────────────────────────────────────────────────────────────────
  private spawnEmbers(dt: number): void {
    if (this.reducedMotion) return;
    this.emberSpawnTimer += dt;
    if (this.emberSpawnTimer > 1 / 0.22) {
      this.emberSpawnTimer = 0;
      this.embers.push({
        x:        this.gridOffsetX + Math.random() * this.portraitPxW,
        y:        this.gridOffsetY + this.portraitPxH * (0.22 + Math.random() * 0.65),
        vx:       (Math.random() - 0.5) * 15,
        vy:       -(10 + Math.random() * 22),
        size:     9 + Math.random() * 13,
        opacity:  0,
        char:     EMBER_CHARS[Math.floor(Math.random() * EMBER_CHARS.length)],
        hue:      320 + Math.random() * 60,
        lifespan: 2.2 + Math.random() * 2.0,
        age:      0,
      });
      if (this.embers.length > 45) this.embers.splice(0, this.embers.length - 45);
    }
  }

  private updateEmbers(dt: number): void {
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i];
      e.age += dt;
      const t = e.age / e.lifespan;
      if (t >= 1) { this.embers.splice(i, 1); continue; }
      e.x += e.vx * dt; e.y += e.vy * dt;
      e.vy += 2.6 * dt; e.vx *= 0.980;
      e.opacity = t < 0.14 ? t / 0.14 : t < 0.72 ? 1 : 1 - (t - 0.72) / 0.28;
    }
  }

  private drawEmbers(): void {
    const ctx = this.ctx;
    for (const e of this.embers) {
      ctx.save();
      ctx.globalAlpha = e.opacity * 0.68;
      ctx.font = `${e.size}px serif`;
      ctx.fillStyle = `hsl(${e.hue},88%,74%)`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(e.char, e.x, e.y);
      ctx.restore();
    }
  }

  // ── Main draw ──────────────────────────────────────────────────────────────
  draw(gaze: GazeState, now: number, dt: number): void {
    const portrait = this.portrait;
    const ps = this.particleSystem;
    if (!portrait || !ps) return;

    const ctx = this.ctx;
    const cw = this.cssW, ch = this.cssH;

    // ── 1. Deep velvet background ───────────────────────────────────────────
    ctx.fillStyle = '#080410';
    ctx.fillRect(0, 0, cw, ch);

    // ── 2. Stars ────────────────────────────────────────────────────────────
    if (this.stars.length) this.drawStars(now);

    // ── 3. Soft radial aura around portrait ────────────────────────────────
    const cx  = this.gridOffsetX + this.portraitPxW * 0.5;
    const cy2 = this.gridOffsetY + this.portraitPxH * 0.46;
    const gr  = Math.max(this.portraitPxW, this.portraitPxH) * 0.72;
    const aura = ctx.createRadialGradient(cx, cy2, 0, cx, cy2, gr);
    aura.addColorStop(0,    'rgba(110,20,70,0.44)');
    aura.addColorStop(0.42, 'rgba(55,8,50,0.28)');
    aura.addColorStop(1,    'rgba(8,4,16,0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, cw, ch);

    // ── 4. Birds (behind portrait) ──────────────────────────────────────────
    if (!this.reducedMotion) this.updateBirds(dt, now);
    for (const b of this.birds) this.drawBird(b);

    // ── 5. Update eye cells from gaze ──────────────────────────────────────
    if (ps.progress > 0.04) {
      for (const cell of portrait.cells) {
        if (cell.eyeIndex < 0) continue;
        const dyn = evaluateEyeCell(cell, gaze.x, gaze.y, 1.0);
        ps.updateEyeCell(cell.col, cell.row, dyn.r, dyn.g, dyn.b, dyn.char);
      }
    }

    // ── 6. Portrait characters ──────────────────────────────────────────────
    const particles = ps.getVisibleParticles(cw, ch);
    // fontSize = cellPxH gives perfect char/cell alignment (see CHAR_ASPECT notes)
    const fontSize = Math.max(5, Math.round(this.cellPxH));
    ctx.font = `${fontSize}px ${this.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const p of particles) {
      if (p.alpha < 0.01) continue;

      // In-flight particles glow rose-gold; settled = pure photo color
      const sg = p.settled ? 0 : Math.pow(1 - p.settleFraction, 3.0) * 0.46;
      ctx.globalAlpha = Math.min(1, p.alpha);

      if (p.isEye && p.settled) {
        // Eye cells: subtle warm glow for depth
        ctx.save();
        ctx.shadowBlur  = 7;
        ctx.shadowColor = `rgb(${p.r},${(p.g * 0.44) | 0},${(p.b * 0.36) | 0})`;
        ctx.fillStyle   = `rgb(${p.r},${p.g},${p.b})`;
        ctx.fillText(p.char, p.x, p.y);
        ctx.restore();
        continue;
      }

      let fr = p.r, fg = p.g, fb = p.b;
      if (sg > 0.04) {
        fr = lerp(p.r, 255, sg * 0.44) | 0;
        fg = lerp(p.g, 158, sg * 0.26) | 0;
        fb = lerp(p.b, 182, sg * 0.26) | 0;
      }
      ctx.fillStyle = `rgb(${fr},${fg},${fb})`;
      ctx.fillText(p.char, p.x, p.y);
    }

    ctx.globalAlpha = 1;

    // ── 7. Embers + stardust ────────────────────────────────────────────────
    if (!this.reducedMotion) {
      this.spawnEmbers(dt);
      this.updateEmbers(dt);
    }
    if (ps.progress > 0.32) this.drawEmbers();
  }
}
