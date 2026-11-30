import * as Phaser from 'phaser';
import { CONFIG } from '../config';

/**
 * How far (px) an object's exact on-screen position may drift from the whole
 * pixel it is drawn on before it is moved. Plain rounding would be 0.5; the
 * extra slack keeps an object that hovers near a half-pixel from flickering
 * between two columns.
 */
const SNAP_SLACK = 0.75;

/**
 * Side-scrolling camera: eases horizontally toward a focus point and stops at
 * the ends of the arena. It never moves vertically, so jumps read against a
 * steady horizon.
 */
export class CameraRig {
  /** Exact scroll position. The real camera only ever sits on whole pixels. */
  private scroll: number;

  constructor(
    private readonly camera: Phaser.Cameras.Scene2D.Camera,
    focusX: number,
  ) {
    this.scroll = this.scrollFor(focusX);
    this.apply();
  }

  /** World X of the view's left edge, in whole pixels. */
  get left(): number {
    return Math.round(this.scroll);
  }

  /** Jump straight to `focusX` with no easing (a new round). */
  cutTo(focusX: number): void {
    this.scroll = this.scrollFor(focusX);
    this.apply();
  }

  /** Ease toward `focusX` (world px). `dt` is real seconds since the last frame. */
  follow(focusX: number, dt: number): void {
    const target = this.scrollFor(focusX);
    const blend = 1 - Math.exp(-CONFIG.camera.followRate * dt);
    this.scroll += (target - this.scroll) * blend;
    if (Math.abs(target - this.scroll) < 0.01) this.scroll = target;
    this.apply();
  }

  /**
   * The whole-pixel screen column for a world X. Pass the column the object
   * was drawn on last frame as `current`; it is kept unless the object has
   * clearly left it. Draw the object at `left + screenX(...)`.
   *
   * Measuring against the camera's exact position — rather than rounding the
   * object and the camera separately — is what keeps something the camera is
   * trailing rock steady instead of shuddering a pixel back and forth.
   */
  screenX(worldX: number, current: number): number {
    const exact = worldX - this.scroll;
    return Math.abs(exact - current) > SNAP_SLACK ? Math.round(exact) : current;
  }

  private scrollFor(focusX: number): number {
    const max = CONFIG.arena.width - CONFIG.view.width;
    return Phaser.Math.Clamp(focusX - CONFIG.view.width / 2, 0, max);
  }

  private apply(): void {
    this.camera.setScroll(Math.round(this.scroll), 0);
  }
}
