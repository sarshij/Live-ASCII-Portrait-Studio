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
  isEyeSparkle: boolean;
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

const MAX_CASCADE_MS = 3000;
const FALL_JITTER_MS = 220;
const SETTLE_SPRING = 0.115;
const SETTLE_DAMPING = 0.68;
const COLOR_LERP_SPD = 0.13;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class ParticleSystem {
  private particles: Particle[] = [];
  private cellIndexMap = new Map<number, Particle>();
  private config: ParticleSystemConfig;
  private reducedMotion: boolean;

  constructor(config: ParticleSystemConfig, reducedMotion: boolean) {
    this.config = config;
    this.reducedMotion = reducedMotion;
  }

  init(
    cells: PortraitCell[],
    cols: number,
    rows: number,
    now: number,
    alreadySettled = false
  ): void {
    const { gridOffsetX, gridOffsetY, cellW, cellH, canvasW, canvasH } = this.config;
    this.cellIndexMap.clear();
    const instant = this.reducedMotion || alreadySettled;

    this.particles = cells.map((cell) => {
      const targetX = gridOffsetX + cell.col * cellW + cellW * 0.5;
      const targetY = gridOffsetY + cell.row * cellH + cellH * 0.5;

      const diagFraction = (cell.col / Math.max(1, cols) + cell.row / Math.max(1, rows)) / 2;
      const delay = diagFraction * MAX_CASCADE_MS + Math.random() * FALL_JITTER_MS;

      const startX = gridOffsetX * 0.4 + Math.random() * canvasW;
      const startY = -cellH * 1.5 - Math.random() * canvasH * 0.35;

      const p: Particle = {
        col: cell.col,
        row: cell.row,
        x: instant ? targetX : startX,
        y: instant ? targetY : startY,
        targetX,
        targetY,
        r: instant ? cell.r : 235,
        g: instant ? cell.g : 175,
        b: instant ? cell.b : 198,
        tr: cell.r,
        tg: cell.g,
        tb: cell.b,
        alpha: instant ? cell.alpha : 0,
        targetAlpha: cell.alpha,
        char: cell.char,
        vx: (Math.random() - 0.5) * 1.2,
        vy: 1.5 + Math.random() * 1.4,
        spawnTime: now,
        delay,
        settled: instant,
        settleFraction: instant ? 1 : 0,
        isEye: cell.eyeIndex >= 0,
        isEyeSparkle: false,
        alive: true,
      };

      this.cellIndexMap.set(cell.row * 1024 + cell.col, p);
      return p;
    });
  }

  /**
   * Smoothly updates all particle target coordinates on resize or orientation
   * change so the portrait remains centered and proportional without restarting.
   */
  updateLayout(config: ParticleSystemConfig): void {
    this.config = config;
    const { gridOffsetX, gridOffsetY, cellW, cellH } = config;
    for (const p of this.particles) {
      const nx = gridOffsetX + p.col * cellW + cellW * 0.5;
      const ny = gridOffsetY + p.row * cellH + cellH * 0.5;
      p.targetX = nx;
      p.targetY = ny;
      if (p.settled) {
        p.x = nx;
        p.y = ny;
      }
    }
  }

  get progress(): number {
    if (!this.particles.length) return 0;
    let settledCount = 0;
    for (const p of this.particles) {
      if (p.settled) settledCount++;
    }
    return settledCount / this.particles.length;
  }

  update(now: number, dt: number): void {
    if (this.reducedMotion) return;

    const dtMs = dt * 1000;

    for (const p of this.particles) {
      if (!p.alive) continue;
      const elapsed = now - p.spawnTime - p.delay;
      if (elapsed < 0) continue;

      p.alpha = Math.min(p.targetAlpha, p.alpha + dt * 4.8);

      if (!p.settled) {
        const dist = Math.hypot(p.x - p.targetX, p.y - p.targetY);

        if (dist < 0.65 && Math.abs(p.vx) < 0.45 && Math.abs(p.vy) < 0.45) {
          p.x = p.targetX;
          p.y = p.targetY;
          p.vx = 0;
          p.vy = 0;
          p.settled = true;
          p.settleFraction = 1;
        } else {
          const farness = Math.min(1, dist / 150);
          const springX = (p.targetX - p.x) * SETTLE_SPRING;
          const springY = (p.targetY - p.y) * SETTLE_SPRING;

          p.vx = p.vx * (SETTLE_DAMPING + 0.06 * (1 - farness)) + springX;
          p.vy = p.vy * (SETTLE_DAMPING + 0.06 * (1 - farness)) + springY + 0.03 * farness;

          p.x += p.vx * dtMs * 0.1;
          p.y += p.vy * dtMs * 0.1;

          p.settleFraction = Math.min(1, p.settleFraction + dt * 1.25);
        }
      }

      const colorSpeed = Math.min(1, COLOR_LERP_SPD * (1 + p.settleFraction * 2.5));
      p.r = lerp(p.r, p.tr, colorSpeed);
      p.g = lerp(p.g, p.tg, colorSpeed);
      p.b = lerp(p.b, p.tb, colorSpeed);
    }
  }

  updateEyeCell(
    col: number,
    row: number,
    r: number,
    g: number,
    b: number,
    char: string,
    isSparkle: boolean
  ): void {
    const p = this.cellIndexMap.get(row * 1024 + col);
    if (!p || !p.settled) return;
    p.tr = r;
    p.tg = g;
    p.tb = b;
    p.r = r;
    p.g = g;
    p.b = b;
    p.char = char;
    p.isEyeSparkle = isSparkle;
  }

  getParticles(): readonly Particle[] {
    return this.particles;
  }
}
