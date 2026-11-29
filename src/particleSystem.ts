import type { PortraitCell } from './portraitSampler';

export interface Particle {
  /** Column index in the ASCII grid */
  col: number;
  /** Row index in the ASCII grid */
  row: number;
  /** Current X position (canvas pixels) */
  x: number;
  /** Current Y position (canvas pixels) */
  y: number;
  /** Target X position when settled */
  targetX: number;
  /** Target Y position when settled */
  targetY: number;
  /** Current color red channel */
  r: number;
  /** Current color green channel */
  g: number;
  /** Current color blue channel */
  b: number;
  /** Target color red channel */
  tr: number;
  /** Target color green channel */
  tg: number;
  /** Target color blue channel */
  tb: number;
  /** Current opacity */
  alpha: number;
  /** Target opacity */
  targetAlpha: number;
  /** ASCII character to draw when settled */
  char: string;
  /** Velocity X */
  vx: number;
  /** Velocity Y */
  vy: number;
  /** Time when this particle was spawned (ms) */
  spawnTime: number;
  /** Random delay offset before the particle starts its fall (ms) */
  delay: number;
  /** Whether the particle has reached its settled position */
  settled: boolean;
  /** Fraction of "settledness" [0, 1] for smooth blending */
  settleFraction: number;
  /** Whether this overlaps an eye socket */
  isEye: boolean;
  /** True while this particle is active / visible */
  alive: boolean;
}

export interface ParticleSystemConfig {
  /** Width of the visible canvas area */
  canvasW: number;
  /** Height of the visible canvas area */
  canvasH: number;
  /** X offset where the portrait grid starts */
  gridOffsetX: number;
  /** Y offset where the portrait grid starts */
  gridOffsetY: number;
  /** Width of each ASCII cell in canvas pixels */
  cellW: number;
  /** Height of each ASCII cell in canvas pixels */
  cellH: number;
}

const FALL_DURATION_BASE = 1200; // ms for a particle to travel down
const FALL_JITTER = 600;
const SETTLE_DAMPING = 0.74;
const SETTLE_SPRING = 0.055;
const COLOR_LERP_SPEED = 0.065;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class ParticleSystem {
  private particles: Particle[] = [];
  private config: ParticleSystemConfig;
  private totalDuration = 0; // ms until all particles are expected to have settled
  private reducedMotion = false;

  constructor(config: ParticleSystemConfig, reducedMotion: boolean) {
    this.config = config;
    this.reducedMotion = reducedMotion;
  }

  /**
   * Initialises particles from sampled portrait cells. Each particle begins
   * above the viewport at a random X, staggered by a cascade delay so they
   * fall in smooth sweeping waves from top-left to bottom-right.
   */
  init(cells: PortraitCell[], now: number): void {
    // Store now only for duration offset tracking
    void now;

    const { gridOffsetX, gridOffsetY, cellW, cellH, canvasH } = this.config;

    this.particles = cells.map((cell) => {
      const targetX = gridOffsetX + cell.col * cellW + cellW * 0.5;
      const targetY = gridOffsetY + cell.row * cellH + cellH * 0.5;

      // Stagger: particles cascade diagonally across the portrait, row-major
      // with a small per-column offset for a sweeping "curtain" feel.
      const diagFraction = (cell.col / 80 + cell.row / 60) / 2;
      const delay = diagFraction * 2200 + Math.random() * FALL_JITTER;

      const startX = gridOffsetX + Math.random() * this.config.canvasW;
      const startY = -cellH * 2 - Math.random() * canvasH * 0.6;

      const p: Particle = {
        col: cell.col,
        row: cell.row,
        x: startX,
        y: startY,
        targetX,
        targetY,
        r: 220,
        g: 200,
        b: 210,
        tr: cell.r,
        tg: cell.g,
        tb: cell.b,
        alpha: 0,
        targetAlpha: cell.alpha,
        char: cell.char,
        vx: (Math.random() - 0.5) * 1.4,
        vy: 1.2 + Math.random() * 1.6,
        spawnTime: now,
        delay,
        settled: false,
        settleFraction: 0,
        isEye: cell.eyeIndex >= 0,
        alive: true,
      };

      return p;
    });

    // Compute how long until the last particle settles so callers can know
    // when the full portrait is assembled.
    const maxDelay = Math.max(...this.particles.map((p) => p.delay));
    this.totalDuration = maxDelay + FALL_DURATION_BASE + FALL_JITTER + 400;
  }

  get isComplete(): boolean {
    return this.particles.every((p) => p.settled);
  }

  get progress(): number {
    if (this.particles.length === 0) return 0;
    const settled = this.particles.filter((p) => p.settled).length;
    return settled / this.particles.length;
  }

  get expectedTotalMs(): number {
    return this.totalDuration;
  }

  update(now: number, dt: number): void {
    if (this.reducedMotion) {
      // Skip straight to settled state
      for (const p of this.particles) {
        p.x = p.targetX;
        p.y = p.targetY;
        p.alpha = p.targetAlpha;
        p.r = p.tr;
        p.g = p.tg;
        p.b = p.tb;
        p.settled = true;
        p.settleFraction = 1;
      }
      return;
    }

    const dtMs = dt * 1000;

    for (const p of this.particles) {
      if (!p.alive) continue;
      const elapsed = now - p.spawnTime - p.delay;

      if (elapsed < 0) {
        // Not yet active — invisible above viewport
        continue;
      }

      p.alpha = Math.min(p.targetAlpha, p.alpha + dt * 2.8);

      if (!p.settled) {
        const dist = Math.hypot(p.x - p.targetX, p.y - p.targetY);

        if (dist < 0.8 && Math.abs(p.vx) < 0.5 && Math.abs(p.vy) < 0.5) {
          p.x = p.targetX;
          p.y = p.targetY;
          p.vx = 0;
          p.vy = 0;
          p.settled = true;
          p.settleFraction = 1;
        } else {
          // Spring toward target
          const springX = (p.targetX - p.x) * SETTLE_SPRING;
          const springY = (p.targetY - p.y) * SETTLE_SPRING;

          // Atmospheric drift when far away (simulates falling through air)
          const farness = Math.min(1, dist / 180);
          p.vx = p.vx * (SETTLE_DAMPING + 0.08 * (1 - farness)) + springX;
          p.vy = p.vy * (SETTLE_DAMPING + 0.08 * (1 - farness)) + springY + 0.038 * farness;

          p.x += p.vx * dtMs * 0.09;
          p.y += p.vy * dtMs * 0.09;

          p.settleFraction = Math.min(1, p.settleFraction + dt * 0.72);
        }
      }

      // Smoothly blend color toward target as the particle settles
      const colorSpeed = COLOR_LERP_SPEED * (1 + p.settleFraction * 2.2);
      p.r = lerp(p.r, p.tr, colorSpeed);
      p.g = lerp(p.g, p.tg, colorSpeed);
      p.b = lerp(p.b, p.tb, colorSpeed);
    }
  }

  /**
   * Updates a single eye-region particle's color/char without touching its physics.
   * Called every frame by the renderer after eye gaze re-evaluation.
   */
  updateEyeCell(col: number, row: number, r: number, g: number, b: number, char: string): void {
    const p = this.particles.find((pp) => pp.col === col && pp.row === row);
    if (!p || !p.settled) return;
    p.tr = r;
    p.tg = g;
    p.tb = b;
    p.char = char;
    // Instant color lock for eye cells — no lag
    p.r = r;
    p.g = g;
    p.b = b;
  }

  getParticles(): readonly Particle[] {
    return this.particles;
  }

  /**
   * Returns a fresh list that only contains particles whose bounding region
   * overlaps the dirty rectangle, for efficient partial redraws.
   */
  getVisibleParticles(viewportW: number, viewportH: number): readonly Particle[] {
    return this.particles.filter(
      (p) =>
        p.alive &&
        p.alpha > 0.01 &&
        p.x > -20 &&
        p.x < viewportW + 20 &&
        p.y > -20 &&
        p.y < viewportH + 20
    );
  }
}
