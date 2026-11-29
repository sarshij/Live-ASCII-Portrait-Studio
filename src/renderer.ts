import type { SampledPortrait } from './portraitSampler';
import { evaluateEyeCell, CHAR_ASPECT } from './portraitSampler';
import type { ParticleSystem } from './particleSystem';
import type { GazeState } from './gazeController';

interface FloatHeart {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  opacity: number;
  hue: number;
  lifespan: number;
  age: number;
  kind: 'heart' | 'spark';
  char: string;
  swayPhase: number;
  side: -1 | 1;
}

interface RosePetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  rotSpeed: number;
  flipPhase: number;
  flipSpeed: number;
  swayPhase: number;
  hue: number;
  light: number;
  alpha: number;
  side: -1 | 1;
}

interface Bird {
  x: number;
  y: number;
  baseY: number;
  speed: number;
  dir: 1 | -1;
  scale: number;
  wingPhase: number;
  wingSpeed: number;
  oscPhase: number;
  opacity: number;
}

interface Star {
  xNorm: number;
  yNorm: number;
  r: number;
  baseOp: number;
  phase: number;
  speed: number;
  hue: number;
  side: -1 | 1;
}

interface TrailSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  life: number;
  isHeart: boolean;
  hue: number;
  side: -1 | 1;
}

const SPARK_CHARS = ['✦', '✧', '♡', '⋆', '˚'];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private portrait: SampledPortrait | null = null;
  private particleSystem: ParticleSystem | null = null;
  private reducedMotion: boolean;
  private fontFamily = '"JetBrains Mono", "Cascadia Mono", "Consolas", "Courier New", monospace';

  private gridOffsetX = 0;
  private gridOffsetY = 0;
  private cellPxW = 0;
  private cellPxH = 0;
  private portraitPxW = 0;
  private portraitPxH = 0;
  private cssW = 0;
  private cssH = 0;

  private hearts: FloatHeart[] = [];
  private heartSpawnTimer = 0;
  private petals: RosePetal[] = [];
  private birds: Bird[] = [];
  private stars: Star[] = [];
  private trail: TrailSpark[] = [];
  private sceneInitDone = false;

  // Natural involuntary blink state (about once every two seconds)
  private nextBlinkTime = performance.now() + 2000;
  private blinkProgress = -1;
  private moonSprite: HTMLCanvasElement | null = null;
  private moonSpriteRadius = 0;

  constructor(canvas: HTMLCanvasElement, reducedMotion: boolean) {
    this.canvas = canvas;
    this.reducedMotion = reducedMotion;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Cannot get 2D context');
    this.ctx = ctx;
  }

  setPortrait(p: SampledPortrait): void {
    this.portrait = p;
  }

  setParticleSystem(ps: ParticleSystem): void {
    this.particleSystem = ps;
  }

  private sideXRange(side: -1 | 1, padding: number): { min: number; max: number } {
    const portraitLeft = this.gridOffsetX;
    const portraitRight = this.gridOffsetX + this.portraitPxW;
    const min = padding;
    const max = Math.max(min, this.cssW - padding);
    const sideMin = side < 0 ? min : Math.min(max, portraitRight + padding);
    const sideMax = side < 0 ? Math.min(max, portraitLeft - padding) : max;
    if (sideMin > sideMax) {
      const center = side < 0 ? portraitLeft * 0.5 : (portraitRight + this.cssW) * 0.5;
      return { min: center, max: center };
    }
    return { min: sideMin, max: sideMax };
  }

  private confineSideX(x: number, side: -1 | 1, padding: number): number {
    const range = this.sideXRange(side, padding);
    return Math.max(range.min, Math.min(range.max, x));
  }

  private randomSideX(side: -1 | 1, padding: number): number {
    const range = this.sideXRange(side, padding);
    return range.min + Math.random() * (range.max - range.min);
  }

  private clipSideGutters(): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.rect(0, 0, this.gridOffsetX, this.cssH);
    ctx.rect(
      this.gridOffsetX + this.portraitPxW,
      0,
      this.cssW - this.gridOffsetX - this.portraitPxW,
      this.cssH
    );
    ctx.clip();
  }

  addCursorTrail(x: number, y: number, isTouch: boolean): void {
    if (this.reducedMotion) return;
    const portraitRight = this.gridOffsetX + this.portraitPxW;
    if (x > this.gridOffsetX && x < portraitRight) return;
    const side: -1 | 1 = x <= this.gridOffsetX ? -1 : 1;
    const count = isTouch ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const size = 5 + Math.random() * 5;
      this.trail.push({
        x: this.confineSideX(x + (Math.random() - 0.5) * 8, side, size * 0.8 + 3),
        y: y + (Math.random() - 0.5) * 8,
        vx: (Math.random() - 0.5) * 18,
        vy: -(12 + Math.random() * 20),
        size,
        age: 0,
        life: 0.65 + Math.random() * 0.45,
        isHeart: Math.random() < 0.42,
        hue: Math.random() < 0.65 ? 342 + Math.random() * 14 : 38 + Math.random() * 12,
        side,
      });
    }
    if (this.trail.length > 48) {
      this.trail.splice(0, this.trail.length - 48);
    }
  }

  computeLayout() {
    return {
      canvasW: this.cssW,
      canvasH: this.cssH,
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
    const dpr = Math.min(devicePixelRatio, 2.5);

    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.cssW = rect.width;
    this.cssH = rect.height;

    if (this.portrait) {
      this.computePortraitLayout(rect.width, rect.height);
    }

    if (!this.sceneInitDone && rect.width > 0 && rect.height > 0) {
      this.initStars();
      this.initBirds();
      this.initPetals();
      this.sceneInitDone = true;
    }
  }

  private computePortraitLayout(w: number, h: number): void {
    const { cols } = this.portrait!;
    const rows = Math.round(cols * CHAR_ASPECT);

    const sigStrip = Math.max(46, Math.min(72, h * 0.085));
    const topPad = Math.max(12, h * 0.03);
    const availW = w * (w < 640 ? 0.84 : 0.88);
    const availH = Math.max(140, h - sigStrip - topPad);
    const size = Math.min(availW, availH);

    this.portraitPxW = size;
    this.portraitPxH = size;
    this.cellPxW = size / cols;
    this.cellPxH = size / rows;
    this.gridOffsetX = (w - size) / 2;
    this.gridOffsetY = topPad + (availH - size) / 2;
  }

  // ── Stars & Crescent Moon ─────────────────────────────────────────────────
  private initStars(): void {
    this.stars = [];
    const count = this.cssW < 640 ? 32 : 65;
    for (let i = 0; i < count; i++) {
      this.stars.push({
        xNorm: Math.random(),
        yNorm: Math.random() * 0.92,
        r: 0.6 + Math.random() * 1.15,
        baseOp: 0.16 + Math.random() * 0.32,
        phase: Math.random() * Math.PI * 2,
        speed: 0.22 + Math.random() * 0.42,
        hue: Math.random() < 0.55 ? 340 + Math.random() * 25 : 40 + Math.random() * 18,
        side: Math.random() < 0.5 ? -1 : 1,
      });
    }
  }

  private drawStars(now: number): void {
    const ctx = this.ctx;
    for (const s of this.stars) {
      const tw = this.reducedMotion ? 0.72 : 0.6 + 0.4 * Math.sin((now / 1000) * s.speed + s.phase);
      const range = this.sideXRange(s.side, s.r + 1);
      ctx.save();
      ctx.globalAlpha = s.baseOp * tw;
      ctx.fillStyle = `hsl(${s.hue}, 78%, 82%)`;
      ctx.beginPath();
      ctx.arc(range.min + s.xNorm * (range.max - range.min), s.yNorm * this.cssH, s.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private getMoonSprite(mr: number): HTMLCanvasElement {
    const roundedR = Math.round(mr);
    if (this.moonSprite && this.moonSpriteRadius === roundedR) {
      return this.moonSprite;
    }
    const size = roundedR * 4;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const mctx = c.getContext('2d');
    if (mctx) {
      const cx = size / 2;
      const cy = size / 2;
      const grad = mctx.createRadialGradient(
        cx - roundedR * 0.3,
        cy - roundedR * 0.3,
        roundedR * 0.1,
        cx,
        cy,
        roundedR
      );
      grad.addColorStop(0, 'rgba(255, 245, 228, 0.96)');
      grad.addColorStop(1, 'rgba(246, 212, 184, 0.84)');
      mctx.fillStyle = grad;
      mctx.beginPath();
      mctx.arc(cx, cy, roundedR, 0, Math.PI * 2);
      mctx.fill();

      // Carve a clean crescent using destination-out subtraction
      mctx.globalCompositeOperation = 'destination-out';
      mctx.beginPath();
      mctx.arc(cx + roundedR * 0.44, cy - roundedR * 0.24, roundedR * 0.88, 0, Math.PI * 2);
      mctx.fill();
    }
    this.moonSprite = c;
    this.moonSpriteRadius = roundedR;
    return c;
  }

  private drawMoon(): void {
    const ctx = this.ctx;
    const isNarrow = this.cssW < 640;
    const mx = isNarrow ? this.cssW * 0.14 : Math.max(76, this.gridOffsetX * 0.44);
    const my = isNarrow ? Math.max(44, this.cssH * 0.085) : this.cssH * 0.14;
    const mr = isNarrow ? 15 : Math.min(26, this.cssW * 0.022);

    ctx.save();
    // Soft moon halo
    const halo = ctx.createRadialGradient(mx, my, mr * 0.2, mx, my, mr * 4.0);
    halo.addColorStop(0, 'rgba(255, 224, 186, 0.20)');
    halo.addColorStop(0.5, 'rgba(235, 115, 139, 0.06)');
    halo.addColorStop(1, 'rgba(7, 3, 13, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, mr * 4.0, 0, Math.PI * 2);
    ctx.fill();

    const sprite = this.getMoonSprite(mr);
    ctx.drawImage(sprite, mx - sprite.width / 2, my - sprite.height / 2);
    ctx.restore();
  }

  // ── Flying Birds ──────────────────────────────────────────────────────────
  private initBirds(): void {
    this.birds = [];
    for (let i = 0; i < 8; i++) {
      this.birds.push(this.makeBird(i, true));
    }
  }

  private makeBird(i: number, spreadInitial = false): Bird {
    const dir = (i % 2 === 0 ? 1 : -1) as 1 | -1;
    const baseY = this.cssH * (0.05 + (i / 8) * 0.24);
    const x = spreadInitial
      ? Math.random() * this.cssW
      : dir === 1
      ? -45
      : this.cssW + 45;
    return {
      x,
      y: baseY,
      baseY,
      speed: 24 + Math.random() * 28,
      dir,
      scale: 0.65 + Math.random() * 0.65,
      wingPhase: Math.random() * Math.PI * 2,
      wingSpeed: 3.2 + Math.random() * 2.2,
      oscPhase: Math.random() * Math.PI * 2,
      opacity: 0.26 + Math.random() * 0.26,
    };
  }

  private updateBirds(dt: number, now: number): void {
    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      b.x += b.dir * b.speed * dt;
      b.wingPhase += b.wingSpeed * dt;
      b.y = b.baseY + Math.sin((now / 1000) * 0.85 + b.oscPhase) * 6;
      if ((b.dir === 1 && b.x > this.cssW + 60) || (b.dir === -1 && b.x < -60)) {
        this.birds[i] = this.makeBird(i, false);
      }
    }
  }

  private drawBird(b: Bird): void {
    const ctx = this.ctx;
    const s = b.scale;
    const flap = Math.sin(b.wingPhase);
    const span = s * 13;
    const lift = s * 6.5 * flap;

    ctx.save();
    ctx.globalAlpha = b.opacity;
    ctx.translate(b.x, b.y);
    if (b.dir === -1) ctx.scale(-1, 1);

    ctx.strokeStyle = 'rgba(246, 198, 214, 0.92)';
    ctx.lineWidth = s * 1.45;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(-span * 0.45, -lift * 0.85 - s * 2, -span, -lift);
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(span * 0.45, -lift * 0.85 - s * 2, span, -lift);
    ctx.stroke();
    ctx.restore();
  }

  // ── Drifting Velvet Rose Petals ───────────────────────────────────────────
  private initPetals(): void {
    this.petals = [];
    const count = this.cssW < 640 ? 12 : 18;
    for (let i = 0; i < count; i++) {
      this.petals.push(this.makePetal(true));
    }
  }

  private makePetal(randomY = false): RosePetal {
    const size = 6 + Math.random() * 7;
    const side: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
    return {
      x: this.randomSideX(side, size * 0.95 + 3),
      y: randomY ? Math.random() * this.cssH : -24 - Math.random() * 40,
      vx: -8 + Math.random() * 20,
      vy: 16 + Math.random() * 20,
      size,
      rot: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 1.3,
      flipPhase: Math.random() * Math.PI * 2,
      flipSpeed: 1.4 + Math.random() * 1.6,
      swayPhase: Math.random() * Math.PI * 2,
      hue: 338 + Math.random() * 18,
      light: 44 + Math.random() * 22,
      alpha: 0.28 + Math.random() * 0.34,
      side,
    };
  }

  private updatePetals(dt: number, now: number): void {
    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i];
      p.x = this.confineSideX(
        p.x + (p.vx + Math.sin((now / 1000) * 1.1 + p.swayPhase) * 14) * dt,
        p.side,
        p.size * 0.95 + 3
      );
      p.y += p.vy * dt;
      p.rot += p.rotSpeed * dt;
      p.flipPhase += p.flipSpeed * dt;

      if (p.y > this.cssH + 30 || p.x < -40 || p.x > this.cssW + 40) {
        this.petals[i] = this.makePetal(false);
      }
    }
  }

  private drawPetal(p: RosePetal): void {
    const ctx = this.ctx;
    const flipY = 0.38 + 0.62 * Math.abs(Math.cos(p.flipPhase));
    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.scale(1, flipY);

    const s = p.size;
    const grad = ctx.createRadialGradient(-s * 0.2, -s * 0.2, 0, 0, 0, s);
    grad.addColorStop(0, `hsl(${p.hue}, 82%, ${Math.min(82, p.light + 18)}%)`);
    grad.addColorStop(1, `hsl(${p.hue - 6}, 76%, ${Math.max(24, p.light - 14)}%)`);
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(0, -s * 0.85);
    ctx.bezierCurveTo(s * 0.9, -s * 0.7, s * 0.95, s * 0.4, 0, s * 0.9);
    ctx.bezierCurveTo(-s * 0.95, s * 0.4, -s * 0.9, -s * 0.7, 0, -s * 0.85);
    ctx.fill();
    ctx.restore();
  }

  // ── Botanical Corner Roses ────────────────────────────────────────────────
  private drawRoseBlossom(cx: number, cy: number, radius: number, alpha: number, mirror = 1): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(mirror, 1);
    ctx.globalAlpha = alpha;

    // Gentle curved stem & leaves
    ctx.strokeStyle = 'rgba(92, 132, 98, 0.72)';
    ctx.lineWidth = Math.max(1.5, radius * 0.08);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, radius * 0.3);
    ctx.quadraticCurveTo(radius * 0.3, radius * 1.4, radius * 0.1, radius * 2.5);
    ctx.stroke();

    // Two leaves
    ctx.fillStyle = 'rgba(78, 118, 86, 0.68)';
    for (const [lx, ly, ang] of [
      [radius * 0.18, radius * 1.35, 0.55],
      [-radius * 0.05, radius * 1.75, -0.75],
    ]) {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(radius * 0.55, -radius * 0.35, radius * 0.95, 0);
      ctx.quadraticCurveTo(radius * 0.55, radius * 0.35, 0, 0);
      ctx.fill();
      ctx.restore();
    }

    // Layered spiral rose petals (outer -> inner)
    const layers = [
      { count: 6, dist: radius * 0.52, size: radius * 0.55, col: 'rgba(138, 28, 62, 0.78)' },
      { count: 5, dist: radius * 0.34, size: radius * 0.42, col: 'rgba(186, 52, 86, 0.84)' },
      { count: 4, dist: radius * 0.18, size: radius * 0.28, col: 'rgba(228, 96, 126, 0.9)' },
    ];
    for (let l = 0; l < layers.length; l++) {
      const layer = layers[l];
      for (let i = 0; i < layer.count; i++) {
        const a = (i / layer.count) * Math.PI * 2 + l * 0.52;
        ctx.save();
        ctx.rotate(a);
        ctx.translate(0, -layer.dist);
        ctx.fillStyle = layer.col;
        ctx.beginPath();
        ctx.arc(0, 0, layer.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Rose heart highlight
    ctx.fillStyle = 'rgba(246, 166, 186, 0.9)';
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawCornerRoses(): void {
    if (this.cssW < 340) return;
    const sideSpace = this.gridOffsetX;
    // On wide laptops/desktops draw lush framing corner roses; on phones draw delicate small buds tucked in bottom corners
    const radius = sideSpace > 90 ? Math.min(44, sideSpace * 0.28) : Math.min(20, this.cssW * 0.055);
    const alpha = sideSpace > 90 ? 0.52 : 0.3;
    const y = this.cssH - radius * 1.55;
    const xPad = radius * 1.25;

    this.drawRoseBlossom(xPad, y, radius, alpha, 1);
    this.drawRoseBlossom(this.cssW - xPad, y, radius, alpha, -1);

    if (sideSpace > 120) {
      this.drawRoseBlossom(xPad + radius * 1.75, y + radius * 0.55, radius * 0.68, alpha * 0.85, -1);
      this.drawRoseBlossom(this.cssW - xPad - radius * 1.75, y + radius * 0.55, radius * 0.68, alpha * 0.85, 1);
    }
  }

  // ── Floating Hearts & Stardust ────────────────────────────────────────────
  private drawMiniHeart(x: number, y: number, size: number, color: string, alpha: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.fillStyle = color;
    const s = size * 0.5;
    ctx.beginPath();
    ctx.moveTo(0, s * 0.85);
    ctx.bezierCurveTo(-s * 1.35, -s * 0.1, -s * 1.1, -s * 1.25, 0, -s * 0.42);
    ctx.bezierCurveTo(s * 1.1, -s * 1.25, s * 1.35, -s * 0.1, 0, s * 0.85);
    ctx.fill();
    ctx.restore();
  }

  private spawnHearts(dt: number): void {
    if (this.reducedMotion) return;
    this.heartSpawnTimer += dt;
    if (this.heartSpawnTimer > 0.35) {
      this.heartSpawnTimer = 0;
      const isHeart = Math.random() < 0.45;
      const side: -1 | 1 = Math.random() < 0.5 ? -1 : 1;
      const size = isHeart ? 7 + Math.random() * 8 : 9 + Math.random() * 10;

      this.hearts.push({
        x: this.randomSideX(side, size * 0.7 + 3),
        y: this.cssH * (0.48 + Math.random() * 0.44),
        vx: (Math.random() - 0.5) * 14,
        vy: -(16 + Math.random() * 22),
        size,
        opacity: 0,
        hue: isHeart ? 338 + Math.random() * 18 : 35 + Math.random() * 35,
        lifespan: 2.8 + Math.random() * 2.2,
        age: 0,
        kind: isHeart ? 'heart' : 'spark',
        char: SPARK_CHARS[Math.floor(Math.random() * SPARK_CHARS.length)],
        swayPhase: Math.random() * Math.PI * 2,
        side,
      });
      if (this.hearts.length > 44) this.hearts.splice(0, this.hearts.length - 44);
    }
  }

  private updateHearts(dt: number, now: number): void {
    for (let i = this.hearts.length - 1; i >= 0; i--) {
      const h = this.hearts[i];
      h.age += dt;
      const t = h.age / h.lifespan;
      if (t >= 1) {
        this.hearts.splice(i, 1);
        continue;
      }
      h.x = this.confineSideX(
        h.x + (h.vx + Math.sin((now / 1000) * 1.5 + h.swayPhase) * 8) * dt,
        h.side,
        h.size * 0.7 + 3
      );
      h.y += h.vy * dt;
      h.opacity = t < 0.16 ? t / 0.16 : t < 0.68 ? 1 : 1 - (t - 0.68) / 0.32;
    }
  }

  private drawHearts(): void {
    const ctx = this.ctx;
    for (const h of this.hearts) {
      if (h.kind === 'heart') {
        this.drawMiniHeart(h.x, h.y, h.size, `hsl(${h.hue}, 86%, 72%)`, h.opacity * 0.68);
      } else {
        ctx.save();
        ctx.globalAlpha = h.opacity * 0.62;
        ctx.font = `${h.size}px serif`;
        ctx.fillStyle = `hsl(${h.hue}, 90%, 78%)`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(h.char, h.x, h.y);
        ctx.restore();
      }
    }
  }

  // ── Cursor / Touch Trail ──────────────────────────────────────────────────
  private updateAndDrawTrail(dt: number): void {
    const ctx = this.ctx;
    for (let i = this.trail.length - 1; i >= 0; i--) {
      const p = this.trail[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.trail.splice(i, 1);
        continue;
      }
      p.x = this.confineSideX(p.x + p.vx * dt, p.side, p.size * 0.8 + 3);
      p.y += p.vy * dt;
      const alpha = (1 - p.age / p.life) * 0.78;
      if (p.isHeart) {
        this.drawMiniHeart(p.x, p.y, p.size, `hsl(${p.hue}, 88%, 76%)`, alpha);
      } else {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = `hsl(${p.hue}, 90%, 82%)`;
        ctx.font = `${p.size * 1.3}px serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('✦', p.x, p.y);
        ctx.restore();
      }
    }
  }

  // ── Natural Blink ─────────────────────────────────────────────────────────
  private computeBlinkOpen(now: number, dt: number): number {
    if (this.reducedMotion) return 1;
    if (this.blinkProgress >= 0) {
      this.blinkProgress += dt / 0.22;
      if (this.blinkProgress >= 1) {
        this.blinkProgress = -1;
        this.nextBlinkTime = now + 1780;
        return 1;
      }
      return Math.abs(this.blinkProgress * 2 - 1) * 0.92 + 0.08;
    }
    if (now >= this.nextBlinkTime) {
      this.blinkProgress = 0;
    }
    return 1;
  }

  private drawFormationReveal(progress: number, now: number): void {
    if (this.reducedMotion || progress >= 0.96) return;

    const ctx = this.ctx;
    const cx = this.gridOffsetX + this.portraitPxW * 0.5;
    const cy = this.gridOffsetY + this.portraitPxH * 0.5;
    const gather = progress * progress * (3 - 2 * progress);
    const orbitX = this.portraitPxW * (0.38 - gather * 0.08);
    const orbitY = this.portraitPxH * (0.32 - gather * 0.06);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 18; i++) {
      const angle = now * 0.00022 * (i % 2 ? -1 : 1) + i * (Math.PI * 2 / 18);
      const drift = 0.82 + Math.sin(now * 0.0015 + i) * 0.18;
      const x = cx + Math.cos(angle) * orbitX * drift;
      const y = cy + Math.sin(angle * 1.13) * orbitY * drift;
      const pulse = 0.38 + 0.62 * (0.5 + 0.5 * Math.sin(now * 0.003 + i * 0.9));
      ctx.globalAlpha = (1 - progress * 0.72) * pulse * 0.58;
      ctx.fillStyle = i % 4 === 0 ? '#f3d7a3' : '#f6becb';
      ctx.beginPath();
      ctx.arc(x, y, 1 + pulse * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ── Main Draw ─────────────────────────────────────────────────────────────
  draw(gaze: GazeState, now: number, dt: number): void {
    const portrait = this.portrait;
    const ps = this.particleSystem;
    if (!portrait || !ps) return;

    const ctx = this.ctx;
    const cw = this.cssW;
    const ch = this.cssH;

    // 1. Deep velvet night canvas
    ctx.fillStyle = '#07030d';
    ctx.fillRect(0, 0, cw, ch);

    // 2. Twinkling stars & crescent moon
    if (this.stars.length) {
      ctx.save();
      this.clipSideGutters();
      this.drawStars(now);
      ctx.restore();
    }
    this.drawMoon();

    // 3. Soft romantic rose-plum aura behind Siya
    const cx = this.gridOffsetX + this.portraitPxW * 0.5;
    const cy = this.gridOffsetY + this.portraitPxH * 0.46;
    const gr = Math.max(this.portraitPxW, this.portraitPxH) * 0.78;
    const breathe = this.reducedMotion ? 1 : 0.94 + Math.sin(now * 0.00125) * 0.06;
    const reveal = Math.max(0, Math.min(1, ps.progress * 1.35));
    const aura = ctx.createRadialGradient(cx, cy, 0, cx, cy, gr);
    aura.addColorStop(0, `rgba(151, 46, 91, ${0.30 * breathe * reveal})`);
    aura.addColorStop(0.42, `rgba(104, 30, 82, ${0.24 * breathe * reveal})`);
    aura.addColorStop(0.72, `rgba(186, 119, 96, ${0.08 * breathe * reveal})`);
    aura.addColorStop(1, 'rgba(7, 3, 13, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, cw, ch);

    this.drawFormationReveal(ps.progress, now);

    // 4. Flying birds across the sky
    ctx.save();
    this.clipSideGutters();
    if (!this.reducedMotion) this.updateBirds(dt, now);
    for (const b of this.birds) this.drawBird(b);
    ctx.restore();

    // 5. Corner botanical roses
    this.drawCornerRoses();

    // 6. Dynamic eye evaluation (8-direction tracking + natural blink)
    const blinkOpen = this.computeBlinkOpen(now, dt);
    if (ps.progress > 0.05) {
      for (const cell of portrait.cells) {
        if (cell.eyeIndex < 0) continue;
        const dyn = evaluateEyeCell(cell, gaze.x, gaze.y, blinkOpen);
        ps.updateEyeCell(cell.col, cell.row, dyn.r, dyn.g, dyn.b, dyn.char, dyn.isSparkle);
      }
    }

    // 7. Portrait particles
    const particles = ps.getParticles();
    const fontSize = Math.max(4.5, this.cellPxH * 1.03);
    ctx.font = `600 ${fontSize.toFixed(1)}px ${this.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const p of particles) {
      if (!p.alive || p.alpha < 0.01) continue;
      if (p.x < -20 || p.x > cw + 20 || p.y < -20 || p.y > ch + 20) continue;

      const sg = p.settled ? 0 : Math.pow(1 - p.settleFraction, 2.8) * 0.55;
      ctx.globalAlpha = Math.min(1, p.alpha);

      if (p.isEyeSparkle && p.settled) {
        ctx.save();
        ctx.shadowBlur = 9;
        ctx.shadowColor = 'rgba(255, 232, 238, 0.9)';
        ctx.fillStyle = '#fff9f8';
        ctx.fillText(p.char, p.x, p.y);
        ctx.restore();
        continue;
      }

      if (!p.settled && (p.col + p.row * 3) % 13 === 0) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.82, p.alpha * 1.15);
        ctx.shadowBlur = 7;
        ctx.shadowColor = 'rgba(246, 190, 203, 0.72)';
        ctx.fillStyle = (p.col + p.row) % 2 === 0 ? '#f6becb' : '#f3d7a3';
        ctx.fillText((p.col + p.row) % 3 === 0 ? '♡' : '✦', p.x, p.y);
        ctx.restore();
        continue;
      }

      let fr = p.r;
      let fg = p.g;
      let fb = p.b;
      if (sg > 0.03) {
        fr = lerp(p.r, 255, sg * 0.45) | 0;
        fg = lerp(p.g, 165, sg * 0.3) | 0;
        fb = lerp(p.b, 192, sg * 0.3) | 0;
      }

      ctx.fillStyle = `rgb(${fr | 0},${fg | 0},${fb | 0})`;
      ctx.fillText(p.char, p.x, p.y);
    }

    ctx.globalAlpha = 1;

    // 8. Drifting rose petals, floating hearts & cursor sparkle trail
    if (!this.reducedMotion) {
      this.updatePetals(dt, now);
      this.spawnHearts(dt);
      this.updateHearts(dt, now);
    }
    ctx.save();
    this.clipSideGutters();
    for (const p of this.petals) this.drawPetal(p);
    if (ps.progress > 0.25) this.drawHearts();
    this.updateAndDrawTrail(dt);
    ctx.restore();
  }
}
