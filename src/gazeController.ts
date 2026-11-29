export type InteractionMode = 'mouse' | 'touch' | 'idle';

export interface GazeState {
  x: number;
  y: number;
  mode: InteractionMode;
  active: boolean;
}

export type TrailCallback = (x: number, y: number, isTouch: boolean) => void;

/**
 * Full-viewport eye gaze tracking + romantic pointer sparkle trail emitter.
 * - Desktop: follows cursor across all 8 directions relative to Siya's eyes.
 * - Phone: follows finger drag in any direction (L->R, R->L, T->B, B->T, diagonal).
 */
export class GazeController {
  private targetX = 0;
  private targetY = 0;
  private currentX = 0;
  private currentY = 0;
  private mode: InteractionMode = 'idle';
  private activeTouchId: number | null = null;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragBaseGazeX = 0;
  private dragBaseGazeY = 0;
  private lastInputTime = 0;
  private lastTrailTime = 0;
  private eyesOriginProvider: () => { x: number; y: number };
  private onTrail?: TrailCallback;
  private canvas: HTMLCanvasElement;
  private reducedMotion = false;

  private readonly _onMove: (e: PointerEvent) => void;
  private readonly _onDown: (e: PointerEvent) => void;
  private readonly _onUp: (e: PointerEvent) => void;
  private readonly _onLeave: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    eyesOriginProvider: () => { x: number; y: number },
    reducedMotion: boolean,
    onTrail?: TrailCallback
  ) {
    this.canvas = canvas;
    this.eyesOriginProvider = eyesOriginProvider;
    this.reducedMotion = reducedMotion;
    this.onTrail = onTrail;

    this._onMove = this.handleMove.bind(this);
    this._onDown = this.handleDown.bind(this);
    this._onUp = this.handleUp.bind(this);
    this._onLeave = this.handleLeave.bind(this);

    window.addEventListener('pointermove', this._onMove, { passive: true });
    canvas.addEventListener('pointerdown', this._onDown);
    window.addEventListener('pointerup', this._onUp, { passive: true });
    window.addEventListener('pointercancel', this._onUp, { passive: true });
    document.documentElement.addEventListener('mouseleave', this._onLeave);
  }

  private clamp1(v: number): number {
    return v < -1 ? -1 : v > 1 ? 1 : v;
  }

  private emitTrail(x: number, y: number, isTouch: boolean, now: number): void {
    if (!this.onTrail || this.reducedMotion) return;
    if (now - this.lastTrailTime < 36) return;
    this.lastTrailTime = now;
    this.onTrail(x, y, isTouch);
  }

  private handleDown(e: PointerEvent): void {
    const now = performance.now();
    if (e.pointerType === 'touch') {
      this.activeTouchId = e.pointerId;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragBaseGazeX = this.targetX;
      this.dragBaseGazeY = this.targetY;
      this.mode = 'touch';
      this.lastInputTime = now;
      this.emitTrail(e.clientX, e.clientY, true, now);
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }
    } else {
      this.handleMouseMove(e, now);
    }
  }

  private handleMouseMove(e: PointerEvent, now: number): void {
    const origin = this.eyesOriginProvider();
    const spanX = Math.max(160, window.innerWidth * 0.4);
    const spanY = Math.max(140, window.innerHeight * 0.4);

    const rawX = (e.clientX - origin.x) / spanX;
    const rawY = (e.clientY - origin.y) / spanY;

    this.targetX = this.clamp1(Math.tanh(rawX * 1.55));
    this.targetY = this.clamp1(Math.tanh(rawY * 1.65));
    this.mode = 'mouse';
    this.emitTrail(e.clientX, e.clientY, false, now);
  }

  private handleMove(e: PointerEvent): void {
    const now = performance.now();
    this.lastInputTime = now;

    if (e.pointerType === 'touch') {
      if (this.activeTouchId === null || e.pointerId !== this.activeTouchId) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      const span = Math.max(80, Math.min(window.innerWidth, window.innerHeight) * 0.34);
      this.targetX = this.clamp1(this.dragBaseGazeX + dx / span);
      this.targetY = this.clamp1(this.dragBaseGazeY + dy / span);
      this.mode = 'touch';
      this.emitTrail(e.clientX, e.clientY, true, now);
      return;
    }

    this.handleMouseMove(e, now);
  }

  private handleUp(e: PointerEvent): void {
    if (e.pointerType === 'touch' && e.pointerId === this.activeTouchId) {
      this.activeTouchId = null;
      this.lastInputTime = performance.now();
    }
  }

  private handleLeave(): void {
    if (this.mode === 'mouse') {
      this.targetX = 0;
      this.targetY = 0;
    }
  }

  update(dt: number, now: number): GazeState {
    const isTouching = this.activeTouchId !== null;
    const idleMs = now - this.lastInputTime;

    if (!isTouching && this.mode === 'touch' && idleMs > 1800) {
      const decay = Math.max(0, 1 - dt * 1.7);
      this.targetX *= decay;
      this.targetY *= decay;
      if (Math.hypot(this.targetX, this.targetY) < 0.012) {
        this.targetX = 0;
        this.targetY = 0;
        this.mode = 'idle';
      }
    }

    const k = this.reducedMotion ? 1 : Math.min(1, dt * (isTouching ? 19 : 13));
    this.currentX += (this.targetX - this.currentX) * k;
    this.currentY += (this.targetY - this.currentY) * k;

    return {
      x: this.currentX,
      y: this.currentY,
      mode: this.mode,
      active: isTouching || (this.mode === 'mouse' && idleMs < 3000),
    };
  }

  destroy(): void {
    window.removeEventListener('pointermove', this._onMove);
    this.canvas.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointercancel', this._onUp);
    document.documentElement.removeEventListener('mouseleave', this._onLeave);
  }
}
