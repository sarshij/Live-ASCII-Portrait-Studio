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

const MAX_CASCADE_MS = 5200;
const FALL_JITTER_MS = 220;
const SETTLE_SPRING = 0.055;
const SETTLE_DAMPING = 0.86;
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
    _cols: number,
    _rows: number,
    now: number,
    alreadySettled = false
  ): void {
    const { gridOffsetX, gridOffsetY, cellW, cellH, canvasW, canvasH } = this.config;
    this.cellIndexMap.clear();
    const instant = this.reducedMotion || alreadySettled;

    this.particles = cells.map((cell) => {
      const targetX = gridOffsetX + cell.col * cellW + cellW * 0.5;
      const targetY = gridOffsetY + cell.row * cellH + cellH * 0.5;

      const stagger = ((cell.col * 37 + cell.row * 61) % 101) / 101;
      const delay = instant ? 0 : 850 + stagger * MAX_CASCADE_MS + Math.random() * FALL_JITTER_MS;

      const margin = Math.max(18, cellW * 2);
      const startX = instant
        ? targetX
        : margin + Math.random() * Math.max(1, canvasW - margin * 2);
      const startY = instant
        ? targetY
        : margin + Math.random() * Math.max(1, canvasH - margin * 2);
      const wanderAngle = Math.random() * Math.PI * 2;
      const wanderSpeed = 0.18 + Math.random() * 0.42;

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
        vx: instant ? 0 : Math.cos(wanderAngle) * wanderSpeed,
        vy: instant ? 0 : Math.sin(wanderAngle) * wanderSpeed,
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
    const { canvasW, canvasH } = this.config;

    for (const p of this.particles) {
      if (!p.alive) continue;
      const elapsed = now - p.spawnTime - p.delay;
      if (elapsed < 0) continue;

      if (!p.settled) {
        const dist = Math.hypot(p.x - p.targetX, p.y - p.targetY);
        const wanderTime = 1150 + ((p.col * 19 + p.row * 31) % 1400);

        if (elapsed < wanderTime) {
          p.alpha = Math.min(p.targetAlpha * 0.58, p.alpha + dt * 1.15);
          p.vx += Math.sin(now * 0.0017 + p.col * 0.73) * dt * 0.018;
          p.vy += Math.cos(now * 0.0013 + p.row * 0.61) * dt * 0.018;
          p.x += p.vx * dtMs * 0.1;
          p.y += p.vy * dtMs * 0.1;

          if (p.x < 8 || p.x > canvasW - 8) p.vx *= -0.92;
          if (p.y < 8 || p.y > canvasH - 8) p.vy *= -0.92;
          p.x = Math.max(8, Math.min(canvasW - 8, p.x));
          p.y = Math.max(8, Math.min(canvasH - 8, p.y));
          p.settleFraction = 0;
        } else if (dist < 0.65 && Math.abs(p.vx) < 0.45 && Math.abs(p.vy) < 0.45) {
          p.x = p.targetX;
          p.y = p.targetY;
          p.vx = 0;
          p.vy = 0;
          p.settled = true;
          p.settleFraction = 1;
          p.alpha = p.targetAlpha;
        } else {
          p.alpha = Math.min(p.targetAlpha, p.alpha + dt * 2.4);
          const gatherPhase = Math.min(1, (elapsed - wanderTime) / 2200);
          const spring = SETTLE_SPRING * (0.35 + gatherPhase * 0.65);
          const farness = Math.min(1, dist / 150);
          const springX = (p.targetX - p.x) * spring;
          const springY = (p.targetY - p.y) * spring;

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
