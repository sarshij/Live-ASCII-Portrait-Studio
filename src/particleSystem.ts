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
  wanderDuration: number;
  wanderFactor: number;
  gatherStartedAt: number;
  gatherFromX: number;
  gatherFromY: number;
  fadeStartedAt: number;
  fadeStartAlpha: number;
  settled: boolean;
  settleFraction: number;
  alive: boolean;
  retiring: boolean;
}

export interface ParticleSystemConfig {
  canvasW: number;
  canvasH: number;
  gridOffsetX: number;
  gridOffsetY: number;
  cellW: number;
  cellH: number;
}

const COLOR_LERP_SPD = 0.13;

export interface ParticleMotionOptions {
  wanderSeconds: number;
  gatherSeconds: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class ParticleSystem {
  private particles: Particle[] = [];
  private config: ParticleSystemConfig;
  private reducedMotion: boolean;
  private motion: ParticleMotionOptions;

  constructor(
    config: ParticleSystemConfig,
    reducedMotion: boolean,
    motion: ParticleMotionOptions = { wanderSeconds: 3, gatherSeconds: 4 }
  ) {
    this.config = config;
    this.reducedMotion = reducedMotion;
    this.motion = motion;
  }

  init(cells: PortraitCell[], now: number, alreadySettled = false): void {
    const instant = this.reducedMotion || alreadySettled;
    this.particles = cells.map((cell) => this.createParticle(cell, now, instant));
  }

  updateMotion(motion: ParticleMotionOptions, now: number): void {
    const oldGatherDuration = Math.max(0.5, this.motion.gatherSeconds) * 1000;
    const newGatherDuration = Math.max(0.5, motion.gatherSeconds) * 1000;
    this.motion = motion;

    for (const p of this.particles) {
      if (!p.alive || p.retiring) continue;

      if (p.gatherStartedAt >= 0 && !p.settled) {
        const progress = Math.min(1, (now - p.gatherStartedAt) / oldGatherDuration);
        p.gatherStartedAt = now - progress * newGatherDuration;
      } else if (!p.settled) {
        p.wanderDuration = motion.wanderSeconds * p.wanderFactor * 1000;
      }
    }
  }

  updatePortrait(cells: PortraitCell[], config: ParticleSystemConfig, now: number): void {
    this.config = config;
    const active = this.particles.filter((p) => p.alive && !p.retiring);
    const next = this.particles.filter((p) => p.alive && p.retiring);
    const matchedTargets = new Set<number>();

    if (active.length <= cells.length) {
      for (let i = 0; i < active.length; i++) {
        const targetIndex =
          active.length === 1
            ? Math.floor(cells.length / 2)
            : Math.round((i * (cells.length - 1)) / (active.length - 1));
        this.retargetParticle(active[i], cells[targetIndex], config, now);
        next.push(active[i]);
        matchedTargets.add(targetIndex);
      }

      cells.forEach((cell, index) => {
        if (!matchedTargets.has(index)) {
          next.push(this.createParticle(cell, now, this.reducedMotion));
        }
      });
    } else {
      for (let i = 0; i < cells.length; i++) {
        const oldIndex =
          cells.length === 1
            ? Math.floor(active.length / 2)
            : Math.round((i * (active.length - 1)) / (cells.length - 1));
        this.retargetParticle(active[oldIndex], cells[i], config, now);
        next.push(active[oldIndex]);
        matchedTargets.add(oldIndex);
      }

      active.forEach((particle, index) => {
        if (matchedTargets.has(index)) return;
        if (this.reducedMotion) {
          particle.alive = false;
        } else {
          particle.retiring = true;
          particle.fadeStartedAt = now;
          particle.fadeStartAlpha = particle.alpha;
          particle.targetAlpha = 0;
        }
      });

      if (!this.reducedMotion) {
        next.push(...active.filter((particle) => particle.retiring));
      }
    }

    this.particles = next;
  }

  private createParticle(cell: PortraitCell, now: number, instant = false): Particle {
    const { gridOffsetX, gridOffsetY, cellW, cellH, canvasW, canvasH } = this.config;
    const targetX = gridOffsetX + cell.col * cellW + cellW * 0.5;
    const targetY = gridOffsetY + cell.row * cellH + cellH * 0.5;
    const margin = Math.max(18, cellW * 2);
    const startX = instant
      ? targetX
      : margin + Math.random() * Math.max(1, canvasW - margin * 2);
    const startY = instant
      ? targetY
      : margin + Math.random() * Math.max(1, canvasH - margin * 2);
    const wanderAngle = Math.random() * Math.PI * 2;
    const wanderSpeed = 0.45 + Math.random() * 0.85;
    const wanderFactor = 0.72 + Math.random() * 0.56;

    return {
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
      wanderDuration: this.motion.wanderSeconds * wanderFactor * 1000,
      wanderFactor,
      gatherStartedAt: -1,
      gatherFromX: startX,
      gatherFromY: startY,
      fadeStartedAt: -1,
      fadeStartAlpha: 0,
      settled: instant,
      settleFraction: instant ? 1 : 0,
      alive: true,
      retiring: false,
    };
  }

  private retargetParticle(
    p: Particle,
    cell: PortraitCell,
    config: ParticleSystemConfig,
    now: number
  ): void {
    const wasSettled = p.settled;
    p.col = cell.col;
    p.row = cell.row;
    p.targetX = config.gridOffsetX + cell.col * config.cellW + config.cellW * 0.5;
    p.targetY = config.gridOffsetY + cell.row * config.cellH + config.cellH * 0.5;
    p.tr = cell.r;
    p.tg = cell.g;
    p.tb = cell.b;
    p.targetAlpha = cell.alpha;
    p.char = cell.char;
    p.retiring = false;

    if (this.reducedMotion) {
      p.x = p.targetX;
      p.y = p.targetY;
      p.r = p.tr;
      p.g = p.tg;
      p.b = p.tb;
      p.alpha = p.targetAlpha;
      p.settled = true;
      p.settleFraction = 1;
    } else if (wasSettled) {
      p.gatherStartedAt = now;
      p.gatherFromX = p.x;
      p.gatherFromY = p.y;
      p.wanderDuration = now - p.spawnTime;
      p.settled = false;
      p.settleFraction = 0;
    }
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
    let activeCount = 0;
    let settledCount = 0;
    for (const p of this.particles) {
      if (!p.alive || p.retiring) continue;
      activeCount++;
      if (p.settled) settledCount++;
    }
    return activeCount ? settledCount / activeCount : 0;
  }

  update(now: number, dt: number): void {
    if (this.reducedMotion) return;

    const dtMs = dt * 1000;
    const { canvasW, canvasH } = this.config;
    const gatherDuration = Math.max(0.5, this.motion.gatherSeconds) * 1000;
    let hasDeadParticle = false;

    for (const p of this.particles) {
      if (!p.alive) {
        hasDeadParticle = true;
        continue;
      }
      if (p.retiring) {
        const fadeT = Math.min(1, (now - p.fadeStartedAt) / 260);
        p.alpha = p.fadeStartAlpha * (1 - fadeT);
        if (fadeT >= 1) {
          p.alive = false;
          hasDeadParticle = true;
        }
        continue;
      }
      const elapsed = now - p.spawnTime;

      if (!p.settled) {
        if (elapsed < p.wanderDuration) {
          p.alpha = Math.min(p.targetAlpha * 0.58, p.alpha + dt * 1.15);
          p.vx += Math.sin(now * 0.0017 + p.col * 0.73) * dt * 0.05;
          p.vy += Math.cos(now * 0.0013 + p.row * 0.61) * dt * 0.05;
          p.vx = Math.max(-1.3, Math.min(1.3, p.vx));
          p.vy = Math.max(-1.3, Math.min(1.3, p.vy));
          p.x += p.vx * dtMs * 0.1;
          p.y += p.vy * dtMs * 0.1;

          if (p.x < 8 || p.x > canvasW - 8) p.vx *= -0.92;
          if (p.y < 8 || p.y > canvasH - 8) p.vy *= -0.92;
          p.x = Math.max(8, Math.min(canvasW - 8, p.x));
          p.y = Math.max(8, Math.min(canvasH - 8, p.y));
          p.settleFraction = 0;
        } else {
          if (p.gatherStartedAt < 0) {
            p.gatherStartedAt = now;
            p.gatherFromX = p.x;
            p.gatherFromY = p.y;
          }
          const gatherT = Math.min(1, (now - p.gatherStartedAt) / gatherDuration);
          const eased = gatherT * gatherT * (3 - 2 * gatherT);
          const drift = (1 - eased) * Math.min(this.config.cellW * 0.7, 8);
          const phase = now * 0.002 + p.col * 0.7 + p.row * 0.43;

          p.x = lerp(p.gatherFromX, p.targetX, eased) + Math.cos(phase) * drift;
          p.y = lerp(p.gatherFromY, p.targetY, eased) + Math.sin(phase) * drift;
          p.alpha = Math.min(p.targetAlpha, p.alpha + dt * 2.4);
          p.settleFraction = eased;

          if (gatherT >= 1) {
            p.x = p.targetX;
            p.y = p.targetY;
            p.vx = 0;
            p.vy = 0;
            p.settled = true;
            p.settleFraction = 1;
            p.alpha = p.targetAlpha;
          }
        }
      }

      const colorSpeed = Math.min(1, COLOR_LERP_SPD * (1 + p.settleFraction * 2.5));
      p.r = lerp(p.r, p.tr, colorSpeed);
      p.g = lerp(p.g, p.tg, colorSpeed);
      p.b = lerp(p.b, p.tb, colorSpeed);
    }

    if (hasDeadParticle) {
      this.particles = this.particles.filter((p) => p.alive);
    }
  }

  getParticles(): readonly Particle[] {
    return this.particles;
  }
}
