export type InteractionMode = 'mouse' | 'touch' | 'idle';

export interface GazeState {
  /** Smoothly interpolated current gaze in [-1, 1] */
  x: number;
  y: number;
  /** Latest active input mode */
  mode: InteractionMode;
  /** True while actively dragging on touch or actively hovering */
  active: boolean;
}

/**
 * Tracks eye gaze from two distinct natural input models:
 * 1. Desktop / larger screens: follows mouse cursor position relative to Siya's eyes.
 * 2. Phone / touch screens: tracks finger drag direction (left->right, right->left,
 *    top->bottom, bottom->top, or diagonal) smoothly anywhere on the interactive stage.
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

  private readonly onPointerMoveBound: (e: PointerEvent) => void;
  private readonly onCanvasPointerDownBound: (e: PointerEvent) => void;
  private readonly onPointerUpBound: (e: PointerEvent) => void;
  private readonly onDocLeaveBound: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    eyesOriginProvider: () => { x: number; y: number },
    reducedMotion: boolean
  ) {
    this.canvas = canvas;
    this.eyesOriginProvider = eyesOriginProvider;
    this.reducedMotion = reducedMotion;

    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onCanvasPointerDownBound = this.handleCanvasPointerDown.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onDocLeaveBound = this.handleDocumentLeave.bind(this);

    window.addEventListener('pointermove', this.onPointerMoveBound, { passive: true });
    this.canvas.addEventListener('pointerdown', this.onCanvasPointerDownBound);
    window.addEventListener('pointerup', this.onPointerUpBound, { passive: true });
    window.addEventListener('pointercancel', this.onPointerUpBound, { passive: true });
    document.documentElement.addEventListener('mouseleave', this.onDocLeaveBound);
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  private clamp(v: number): number {
    return v < -1 ? -1 : v > 1 ? 1 : v;
  }

  private handleCanvasPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'touch') {
      this.activeTouchId = e.pointerId;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.dragBaseGazeX = this.targetX;
      this.dragBaseGazeY = this.targetY;
      this.mode = 'touch';
      this.lastInputTime = performance.now();

      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture is unsupported
      }
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    const now = performance.now();

    if (e.pointerType === 'touch') {
      if (this.activeTouchId !== null && e.pointerId === this.activeTouchId) {
        const dx = e.clientX - this.dragStartX;
        const dy = e.clientY - this.dragStartY;
        const span = Math.max(85, Math.min(window.innerWidth, window.innerHeight) * 0.27);
        this.targetX = this.clamp(this.dragBaseGazeX + dx / span);
        this.targetY = this.clamp(this.dragBaseGazeY + dy / span);
        this.mode = 'touch';
        this.lastInputTime = now;
      }
      return;
    }

    // Mouse / stylus: cursor-following relative to Siya's eye midpoint
    const origin = this.eyesOriginProvider();
    const normSpanX = Math.max(200, window.innerWidth * 0.32);
    const normSpanY = Math.max(170, window.innerHeight * 0.3);
    const nx = Math.tanh(((e.clientX - origin.x) / normSpanX) * 1.25);
    const ny = Math.tanh(((e.clientY - origin.y) / normSpanY) * 1.25);

    this.targetX = this.clamp(nx);
    this.targetY = this.clamp(ny);
    this.mode = 'mouse';
    this.lastInputTime = now;
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.pointerType === 'touch' && e.pointerId === this.activeTouchId) {
      this.activeTouchId = null;
      this.lastInputTime = performance.now();
    }
  }

  private handleDocumentLeave(): void {
    if (this.mode === 'mouse') {
      this.targetX = 0;
      this.targetY = 0;
    }
  }

  update(dt: number, now: number): GazeState {
    // When touch drag ends or mouse is idle for a while, gently return gaze to center
    const idleMs = now - this.lastInputTime;
    const isTouching = this.activeTouchId !== null;

    if (!isTouching && this.mode === 'touch' && idleMs > 1900) {
      this.targetX *= Math.max(0, 1 - dt * 1.8);
      this.targetY *= Math.max(0, 1 - dt * 1.8);
      if (Math.hypot(this.targetX, this.targetY) < 0.015) {
        this.targetX = 0;
        this.targetY = 0;
        this.mode = 'idle';
      }
    }

    const stiffness = this.reducedMotion ? 1 : Math.min(1, dt * (isTouching ? 16 : 10));
    this.currentX += (this.targetX - this.currentX) * stiffness;
    this.currentY += (this.targetY - this.currentY) * stiffness;

    return {
      x: this.currentX,
      y: this.currentY,
      mode: this.mode,
      active: isTouching || (this.mode === 'mouse' && idleMs < 2500),
    };
  }

  destroy(): void {
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    this.canvas.removeEventListener('pointerdown', this.onCanvasPointerDownBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
    document.documentElement.removeEventListener('mouseleave', this.onDocLeaveBound);
  }
}
