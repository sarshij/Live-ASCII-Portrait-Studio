export type InteractionMode = 'mouse' | 'touch' | 'idle';

export interface GazeState {
  x: number;
  y: number;
  mode: InteractionMode;
  active: boolean;
}

/**
 * Full-viewport eye gaze tracking.
 * Desktop: cursor position anywhere on screen → eyes follow smoothly in all 8 directions.
 * Mobile:  drag anywhere → eyes move in that direction; release → drift back to center.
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
  private eyesOriginProvider: () => { x: number; y: number };
  private canvas: HTMLCanvasElement;
  private reducedMotion = false;

  private readonly _onMove:   (e: PointerEvent) => void;
  private readonly _onDown:   (e: PointerEvent) => void;
  private readonly _onUp:     (e: PointerEvent) => void;
  private readonly _onLeave:  () => void;

  constructor(
    canvas: HTMLCanvasElement,
    eyesOriginProvider: () => { x: number; y: number },
    reducedMotion: boolean
  ) {
    this.canvas = canvas;
    this.eyesOriginProvider = eyesOriginProvider;
    this.reducedMotion = reducedMotion;

    this._onMove  = this.handleMove.bind(this);
    this._onDown  = this.handleDown.bind(this);
    this._onUp    = this.handleUp.bind(this);
    this._onLeave = this.handleLeave.bind(this);

    // Listen on window so cursor outside canvas is still tracked
    window.addEventListener('pointermove',  this._onMove,  { passive: true });
    canvas.addEventListener('pointerdown',  this._onDown);
    window.addEventListener('pointerup',    this._onUp,    { passive: true });
    window.addEventListener('pointercancel',this._onUp,    { passive: true });
    document.documentElement.addEventListener('mouseleave', this._onLeave);
  }

  private clamp1(v: number): number { return v < -1 ? -1 : v > 1 ? 1 : v; }

  private handleDown(e: PointerEvent): void {
    if (e.pointerType !== 'touch') return;
    this.activeTouchId   = e.pointerId;
    this.dragStartX      = e.clientX;
    this.dragStartY      = e.clientY;
    this.dragBaseGazeX   = this.targetX;
    this.dragBaseGazeY   = this.targetY;
    this.mode            = 'touch';
    this.lastInputTime   = performance.now();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* ok */ }
  }

  private handleMove(e: PointerEvent): void {
    const now = performance.now();
    this.lastInputTime = now;

    if (e.pointerType === 'touch') {
      if (this.activeTouchId === null || e.pointerId !== this.activeTouchId) return;
      const dx = e.clientX - this.dragStartX;
      const dy = e.clientY - this.dragStartY;
      // Span: dragging ~38 % of the smaller screen dimension gives full gaze swing
      const span = Math.min(window.innerWidth, window.innerHeight) * 0.38;
      this.targetX = this.clamp1(this.dragBaseGazeX + dx / span);
      this.targetY = this.clamp1(this.dragBaseGazeY + dy / span);
      this.mode = 'touch';
      return;
    }

    // Mouse / stylus — track relative to Siya's eye midpoint
    // Full-viewport normalization: moving from center to any screen edge gives max gaze
    const origin  = this.eyesOriginProvider();
    const halfW   = window.innerWidth  * 0.50;
    const halfH   = window.innerHeight * 0.50;

    // atan2-aware: tanh gives natural easing near center, saturates at edges
    const rawX = (e.clientX - origin.x) / halfW;
    const rawY = (e.clientY - origin.y) / halfH;
    // Amplify slightly so even modest mouse movement shows clear eye shift
    this.targetX = this.clamp1(Math.tanh(rawX * 1.4));
    this.targetY = this.clamp1(Math.tanh(rawY * 1.4));
    this.mode = 'mouse';
  }

  private handleUp(e: PointerEvent): void {
    if (e.pointerType === 'touch' && e.pointerId === this.activeTouchId) {
      this.activeTouchId = null;
      this.lastInputTime = performance.now();
    }
  }

  private handleLeave(): void {
    // Softly return to center when cursor leaves window
    if (this.mode === 'mouse') {
      this.targetX = 0;
      this.targetY = 0;
    }
  }

  update(dt: number, now: number): GazeState {
    const isTouching = this.activeTouchId !== null;
    const idleMs = now - this.lastInputTime;

    // After touch ends, drift back to center after 1.8 s
    if (!isTouching && this.mode === 'touch' && idleMs > 1800) {
      const decay = Math.max(0, 1 - dt * 1.6);
      this.targetX *= decay;
      this.targetY *= decay;
      if (Math.hypot(this.targetX, this.targetY) < 0.012) {
        this.targetX = 0; this.targetY = 0;
        this.mode = 'idle';
      }
    }

    // Smooth spring-follow toward target
    const k = this.reducedMotion ? 1 : Math.min(1, dt * (isTouching ? 18 : 11));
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
    window.removeEventListener('pointermove',   this._onMove);
    this.canvas.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointerup',     this._onUp);
    window.removeEventListener('pointercancel', this._onUp);
    document.documentElement.removeEventListener('mouseleave', this._onLeave);
  }
}
