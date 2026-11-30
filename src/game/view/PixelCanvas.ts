/**
 * A small software raster target. Shapes are filled by testing pixel centres,
 * with no anti-aliasing, so everything drawn here comes out as clean pixel art
 * however smoothly the shapes themselves move.
 *
 * Coordinates are canvas pixels, y pointing down. Pixel (i, j) covers
 * [i, i+1) × [j, j+1) and is sampled at its centre.
 */
export class PixelCanvas {
  readonly image: ImageData;
  private readonly pixels: Uint32Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.image = new ImageData(width, height);
    this.pixels = new Uint32Array(this.image.data.buffer);
  }

  clear(): void {
    this.pixels.fill(0);
  }

  /** Filled circle. */
  disc(cx: number, cy: number, radius: number, colour: number): void {
    this.limb(cx, cy, radius, cx, cy, radius, colour);
  }

  /**
   * A round-ended segment whose thickness runs from `ra` at A to `rb` at B —
   * the building block for limbs, torsos and cloth. Rows from `floorY` down
   * are left untouched, which gives a shape a flat bottom edge.
   */
  limb(
    ax: number,
    ay: number,
    ra: number,
    bx: number,
    by: number,
    rb: number,
    colour: number,
    floorY = this.height,
  ): void {
    const reach = Math.max(ra, rb);
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - reach));
    const x1 = Math.min(this.width - 1, Math.ceil(Math.max(ax, bx) + reach));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - reach));
    const y1 = Math.min(Math.min(this.height, floorY) - 1, Math.ceil(Math.max(ay, by) + reach));
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5 - ax;
        const py = y + 0.5 - ay;
        // Closest point on the segment, then compare against the thickness there.
        const t = lengthSq > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSq)) : 0;
        const ex = px - dx * t;
        const ey = py - dy * t;
        const radius = ra + (rb - ra) * t;
        if (ex * ex + ey * ey <= radius * radius) this.pixels[y * this.width + x] = colour;
      }
    }
  }

  /** Filled polygon; `points` is a flat [x0, y0, x1, y1, …] list. */
  polygon(points: readonly number[], colour: number): void {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < points.length; i += 2) {
      minX = Math.min(minX, points[i]);
      maxX = Math.max(maxX, points[i]);
      minY = Math.min(minY, points[i + 1]);
      maxY = Math.max(maxY, points[i + 1]);
    }
    const x0 = Math.max(0, Math.floor(minX));
    const x1 = Math.min(this.width - 1, Math.ceil(maxX));
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.height - 1, Math.ceil(maxY));

    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        // Even-odd rule: count the edges a ray to the right of the pixel centre crosses.
        let inside = false;
        for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
          const xi = points[i];
          const yi = points[i + 1];
          const xj = points[j];
          const yj = points[j + 1];
          if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
        }
        if (inside) this.pixels[y * this.width + x] = colour;
      }
    }
  }

  /** One-pixel-wide line (Bresenham). */
  line(ax: number, ay: number, bx: number, by: number, colour: number): void {
    let x = Math.floor(ax);
    let y = Math.floor(ay);
    const endX = Math.floor(bx);
    const endY = Math.floor(by);
    // A coordinate that is not a number would never reach its end point: draw nothing rather than loop for ever.
    if (!Number.isFinite(x + y + endX + endY)) return;
    const dx = Math.abs(endX - x);
    const dy = -Math.abs(endY - y);
    const stepX = x < endX ? 1 : -1;
    const stepY = y < endY ? 1 : -1;
    let error = dx + dy;

    for (;;) {
      if (x >= 0 && x < this.width && y >= 0 && y < this.height) this.pixels[y * this.width + x] = colour;
      if (x === endX && y === endY) break;
      const doubled = 2 * error;
      if (doubled >= dy) {
        error += dy;
        x += stepX;
      }
      if (doubled <= dx) {
        error += dx;
        y += stepY;
      }
    }
  }
}

/** 0xRRGGBB (and an opacity, 0..1) → the 32-bit value an ImageData buffer holds for it (bytes R, G, B, A in memory). */
export function pixel(colour: number, alpha = 1): number {
  const r = (colour >> 16) & 0xff;
  const g = (colour >> 8) & 0xff;
  const b = colour & 0xff;
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
