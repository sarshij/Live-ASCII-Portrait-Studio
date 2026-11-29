import type { PortraitCell } from './portraitSampler';

export interface Particle {
  col: number;
  row: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  r: number;
  g: number;
  b: number;
  tr: number;
  tg: number;
  tb: number;
  alpha: number;
  targetAlpha: number;
  char: string;
  vx: number;
  vy: number;
  spawnTime: number;
  delay: number;
  settled: boolean;
  settleFraction: number;
  isEye: boolean;
  alive: boolean;
}

export interface ParticleSystemConfig {
  canvasW: number;
  canvasH: number;
  gridOffsetX: number;
  gridOffsetY: number;
  cellW: number;
  cellH: number;
}

// ── Timing constants — total fall ≤ 3 s ──────────────────────────────────────
const MAX_CASCADE_MS  = 1600; // diagonal sweep across whole portrait
const FALL_JITTER_MS  = 180;  // per-particle random offset
const SETTLE_SPRING   = 0.11; // stronger spring → settles faster
const SETTLE_DAMPING  = 0.68;
const COLOR_LERP_SPD  = 0.12;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class ParticleSystem {
  private particles: Particle[] = [];
  private config: ParticleSystemConfig;
  private totalDuration = 0;
  private reducedMotion: boolean;

  constructor(config: ParticleSystemConfig, reducedMotion: boolean) {
    this.config = config;
    this.reducedMotion = reducedMotion;
  }

  init(cells: PortraitCell[], now: number): void {
    const { gridOffsetX, gridOffsetY, cellW, cellH, canvasW, canvasH } = this.config;

    this.particles = cells.map((cell) => {
      const targetX = gridOffsetX + cell.col * cellW + cellW * 0.5;
      const targetY = gridOffsetY + cell.row * cellH + cellH * 0.5;

      // Diagonal cascade (top-left → bottom-right), 0…1
      const diagFraction = (cell.col / 90 + cell.row / 54) / 2;
      const delay = diagFraction * MAX_CASCADE_MS + Math.random() * FALL_JITTER_MS;

      // Spawn above viewport at random X
      const startX = gridOffsetX * 0.5 + Math.random() * canvasW;
      const startY = -cellH * 1.5 - Math.random() * canvasH * 0.4;

      return {
        col: cell.col,
        row: cell.row,
        x: startX,
        y: startY,
        targetX,
        targetY,
        r: 215, g: 185, b: 205,
        tr: cell.r,
        tg: cell.g,
        tb: cell.b,
        alpha: 0,
        targetAlpha: cell.alpha,
        char: cell.char,
        vx: (Math.random() - 0.5) * 1.2,
        vy: 1.4 + Math.random() * 1.4,
        spawnTime: now,
        delay,
        settled: false,
        settleFraction: 0,
        isEye: cell.eyeIndex >= 0,
        alive: true,
      } as Particle;
    });

    const maxDelay = Math.max(...this.particles.map((p) => p.delay));
    this.totalDuration = maxDelay + 800;
  }

  get isComplete(): boolean {
    return this.particles.every((p) => p.settled);
  }

  get progress(): number {
    if (!this.particles.length) return 0;
    return this.particles.filter((p) => p.settled).length / this.particles.length;
  }

  get expectedTotalMs(): number {
    return this.totalDuration;
  }

  update(now: number, dt: number): void {
    if (this.reducedMotion) {
      for (const p of this.particles) {
        p.x = p.targetX; p.y = p.targetY;
        p.r = p.tr; p.g = p.tg; p.b = p.tb;
        p.alpha = p.targetAlpha;
        p.settled = true; p.settleFraction = 1;
      }
      return;
    }

    const dtMs = dt * 1000;

    for (const p of this.particles) {
      if (!p.alive) continue;
      const elapsed = now - p.spawnTime - p.delay;
      if (elapsed < 0) continue;

      // Fade in quickly
      p.alpha = Math.min(p.targetAlpha, p.alpha + dt * 4.5);

      if (!p.settled) {
        const dist = Math.hypot(p.x - p.targetX, p.y - p.targetY);

        if (dist < 0.6 && Math.abs(p.vx) < 0.4 && Math.abs(p.vy) < 0.4) {
          p.x = p.targetX; p.y = p.targetY;
          p.vx = 0; p.vy = 0;
          p.settled = true; p.settleFraction = 1;
        } else {
          const farness = Math.min(1, dist / 160);
          const springX = (p.targetX - p.x) * SETTLE_SPRING;
          const springY = (p.targetY - p.y) * SETTLE_SPRING;

          p.vx = p.vx * (SETTLE_DAMPING + 0.06 * (1 - farness)) + springX;
          p.vy = p.vy * (SETTLE_DAMPING + 0.06 * (1 - farness)) + springY + 0.03 * farness;

          p.x += p.vx * dtMs * 0.1;
          p.y += p.vy * dtMs * 0.1;

          p.settleFraction = Math.min(1, p.settleFraction + dt * 1.2);
        }
      }

      const colorSpeed = COLOR_LERP_SPD * (1 + p.settleFraction * 2.5);
      p.r = lerp(p.r, p.tr, colorSpeed);
      p.g = lerp(p.g, p.tg, colorSpeed);
      p.b = lerp(p.b, p.tb, colorSpeed);
    }
  }

  updateEyeCell(col: number, row: number, r: number, g: number, b: number, char: string): void {
    const p = this.particles.find((pp) => pp.col === col && pp.row === row);
    if (!p || !p.settled) return;
    p.tr = r; p.tg = g; p.tb = b;
    p.r = r; p.g = g; p.b = b;
    p.char = char;
  }

  getParticles(): readonly Particle[] {
    return this.particles;
  }

  getVisibleParticles(viewportW: number, viewportH: number): readonly Particle[] {
    return this.particles.filter(
      (p) => p.alive && p.alpha > 0.01
        && p.x > -20 && p.x < viewportW + 20
        && p.y > -20 && p.y < viewportH + 20
    );
  }
}
