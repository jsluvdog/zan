/**
 * Secondary-motion helpers for animation: things that chase, lag behind and
 * settle, so poses flow into each other instead of snapping. Purely visual —
 * the simulation never reads any of this.
 */

/** All of these integrate in slices no longer than this, so they behave the same at any frame rate. */
const SLICE = 1 / 120;

function slices(dt: number): number {
  return Math.max(1, Math.min(8, Math.ceil(dt / SLICE - 1e-6)));
}

/** Move `value` toward `target`, covering a fixed fraction of the remaining gap per unit time. */
export function approach(value: number, target: number, rate: number, dt: number): number {
  return target + (value - target) * Math.exp(-rate * dt);
}

/** A damped spring chasing a target value. `damping` 1 = no overshoot; lower = bouncier. */
export class Spring {
  velocity = 0;

  constructor(
    public value: number,
    private readonly stiffness: number,
    private readonly damping: number,
  ) {}

  update(target: number, dt: number): number {
    if (dt <= 0) return this.value;
    const n = slices(dt);
    const h = dt / n;
    const k = this.stiffness * this.stiffness;
    const c = 2 * this.damping * this.stiffness;
    for (let i = 0; i < n; i++) {
      this.velocity += (k * (target - this.value) - c * this.velocity) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }

  /** Put the spring exactly at `value`, at rest. */
  set(value: number): number {
    this.value = value;
    this.velocity = 0;
    return value;
  }
}

/**
 * A point on a short elastic leash: it trails its target, then swings past and
 * settles. Used for loose cloth and anything else that should lag the body.
 */
export class Trailer {
  x = 0;
  y = 0;
  private vx = 0;
  private vy = 0;
  private placed = false;

  constructor(
    private readonly stiffness: number,
    private readonly damping: number,
    /** The furthest the point may fall behind its target. */
    private readonly leash: number,
  ) {}

  /** Forget where the point was: it starts over at its next target. */
  reset(): void {
    this.placed = false;
    this.vx = this.vy = 0;
  }

  update(targetX: number, targetY: number, dt: number): void {
    if (!this.placed) {
      this.x = targetX;
      this.y = targetY;
      this.placed = true;
      return;
    }
    if (dt > 0) {
      const n = slices(dt);
      const h = dt / n;
      const k = this.stiffness * this.stiffness;
      const c = 2 * this.damping * this.stiffness;
      for (let i = 0; i < n; i++) {
        this.vx += (k * (targetX - this.x) - c * this.vx) * h;
        this.vy += (k * (targetY - this.y) - c * this.vy) * h;
        this.x += this.vx * h;
        this.y += this.vy * h;
      }
    }

    const dx = this.x - targetX;
    const dy = this.y - targetY;
    const distance = Math.hypot(dx, dy);
    if (distance > this.leash) {
      const scale = this.leash / distance;
      this.x = targetX + dx * scale;
      this.y = targetY + dy * scale;
    }
  }
}

/**
 * A chain of points hanging from an anchor (Verlet integration): ribbons and
 * anything else that should stream behind a moving body. Y points up.
 */
export class Rope {
  readonly x: number[];
  readonly y: number[];
  private readonly oldX: number[];
  private readonly oldY: number[];
  private anchorX = 0;
  private anchorY = 0;
  private placed = false;

  constructor(
    count: number,
    private readonly segment: number,
  ) {
    this.x = new Array<number>(count).fill(0);
    this.y = new Array<number>(count).fill(0);
    this.oldX = new Array<number>(count).fill(0);
    this.oldY = new Array<number>(count).fill(0);
  }

  /** Forget the rope's shape: it hangs straight from its next anchor. */
  reset(): void {
    this.placed = false;
  }

  /**
   * @param gravity downward pull, px/s²
   * @param drag    fraction of its speed a point keeps per slice (air resistance)
   * @param windX   sideways push per point, px/s² — called with the point's index
   */
  update(
    anchorX: number,
    anchorY: number,
    dt: number,
    gravity: number,
    drag: number,
    windX: (index: number) => number,
  ): void {
    const count = this.x.length;
    if (!this.placed) {
      for (let i = 0; i < count; i++) {
        this.x[i] = this.oldX[i] = anchorX;
        this.y[i] = this.oldY[i] = anchorY - i * this.segment;
      }
      this.anchorX = anchorX;
      this.anchorY = anchorY;
      this.placed = true;
      return;
    }
    if (dt <= 0) return;

    const n = slices(dt);
    const h = dt / n;
    const fromX = this.anchorX;
    const fromY = this.anchorY;
    for (let s = 1; s <= n; s++) {
      // The anchor glides to its new place over the slices rather than jumping there.
      this.x[0] = fromX + ((anchorX - fromX) * s) / n;
      this.y[0] = fromY + ((anchorY - fromY) * s) / n;

      for (let i = 1; i < count; i++) {
        const vx = (this.x[i] - this.oldX[i]) * drag;
        const vy = (this.y[i] - this.oldY[i]) * drag;
        this.oldX[i] = this.x[i];
        this.oldY[i] = this.y[i];
        this.x[i] += vx + windX(i) * h * h;
        this.y[i] += vy - gravity * h * h;
      }
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 1; i < count; i++) {
          // Each point stays one segment's length from the point before it…
          this.tether(i, i - 1, this.segment, false);
          // …and cannot fold back sharply onto the one before that, so the rope bends in arcs, not hooks.
          if (i >= 2) this.tether(i, i - 2, this.segment * 1.7, true);
        }
      }
    }
    this.anchorX = anchorX;
    this.anchorY = anchorY;
  }

  /** Move point `i` to `length` from point `from` — only if it is closer than that when `onlyPush`. */
  private tether(i: number, from: number, length: number, onlyPush: boolean): void {
    const dx = this.x[i] - this.x[from];
    const dy = this.y[i] - this.y[from];
    const distance = Math.hypot(dx, dy) || 1e-6;
    if (onlyPush && distance >= length) return;
    const scale = length / distance;
    this.x[i] = this.x[from] + dx * scale;
    this.y[i] = this.y[from] + dy * scale;
  }
}
