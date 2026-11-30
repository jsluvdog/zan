import * as Phaser from 'phaser';
import { CONFIG } from '../config';
import { DEPTH } from './layers';

/**
 * Placeholder stage, drawn in code: a dithered dusk sky, a distant ridge that
 * scrolls slower than the arena, the ground with a fringe of grass, and a post
 * at each end of the arena. Everything is generated — there are no image files.
 */

const TEX = { sky: 'stage-sky', hills: 'stage-hills', ground: 'stage-ground' } as const;

/** The ridge moves at this fraction of the camera's speed. */
const HILLS_PARALLAX = 0.3;
const HILLS_HEIGHT = 34;
/** Tallest grass blade, px above the ground surface. */
const GRASS_HEIGHT = 8;
const POST = { width: 4, height: 62, capWidth: 10, capHeight: 3 };

/** 4×4 ordered-dither thresholds. */
const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export function buildStage(scene: Phaser.Scene): void {
  const { arena, palette } = CONFIG;

  // Textures outlive the scene, so they are only generated on first use.
  if (!scene.textures.exists(TEX.sky)) makeSky(scene);
  if (!scene.textures.exists(TEX.hills)) makeHills(scene);
  if (!scene.textures.exists(TEX.ground)) makeGround(scene);

  scene.add.image(0, 0, TEX.sky).setOrigin(0).setScrollFactor(0).setDepth(DEPTH.sky);
  scene.add
    .image(0, arena.groundY, TEX.hills)
    .setOrigin(0, 1)
    .setScrollFactor(HILLS_PARALLAX, 1)
    .setDepth(DEPTH.hills);

  // A post just outside each wall marks where the arena ends.
  for (const side of [-1, 1] as const) {
    const wallX = side === -1 ? arena.wallInset : arena.width - arena.wallInset;
    const postX = wallX + (side * POST.width) / 2;
    scene.add
      .rectangle(postX, arena.groundY, POST.width, POST.height, palette.silhouette)
      .setOrigin(0.5, 1)
      .setDepth(DEPTH.props);
    scene.add
      .rectangle(postX, arena.groundY - POST.height, POST.capWidth, POST.capHeight, palette.silhouette)
      .setOrigin(0.5, 1)
      .setDepth(DEPTH.props);
  }

  scene.add
    .image(0, arena.groundY - GRASS_HEIGHT, TEX.ground)
    .setOrigin(0)
    .setDepth(DEPTH.foreground);
}

function makeSky(scene: Phaser.Scene): void {
  const { width, height } = CONFIG.view;
  const horizon = CONFIG.arena.groundY;
  const ramp = colourRamp(CONFIG.palette.sky, CONFIG.palette.skyBands);

  const texture = scene.textures.createCanvas(TEX.sky, width, height)!;
  const ctx = texture.getContext();
  const image = ctx.createImageData(width, height);

  for (let y = 0; y < height; y++) {
    // Position along the ramp; the fraction decides how much of the next band is dithered in.
    const level = Math.min(1, y / horizon) * (ramp.length - 1);
    const band = Math.floor(level);
    const fraction = level - band;
    for (let x = 0; x < width; x++) {
      const threshold = (BAYER4[y & 3][x & 3] + 0.5) / 16;
      const [r, g, b] = ramp[Math.min(ramp.length - 1, band + (fraction > threshold ? 1 : 0))];
      const i = (y * width + x) * 4;
      image.data[i] = r;
      image.data[i + 1] = g;
      image.data[i + 2] = b;
      image.data[i + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);
  texture.refresh();
}

function makeHills(scene: Phaser.Scene): void {
  const { view, arena, palette } = CONFIG;
  // Wide enough to cover the view at both ends of the camera's (slowed) travel.
  const width = Math.ceil(view.width + (arena.width - view.width) * HILLS_PARALLAX);

  const texture = scene.textures.createCanvas(TEX.hills, width, HILLS_HEIGHT)!;
  const ctx = texture.getContext();
  ctx.fillStyle = css(palette.hills);

  const rng = new Phaser.Math.RandomDataGenerator(['zhan-hills']);
  const phases = [rng.realInRange(0, Math.PI * 2), rng.realInRange(0, Math.PI * 2), rng.realInRange(0, Math.PI * 2)];
  for (let x = 0; x < width; x++) {
    // A few sine waves of different lengths add up to a rolling ridge line (-1..1).
    const ridge =
      0.55 * Math.sin(x * 0.019 + phases[0]) +
      0.3 * Math.sin(x * 0.043 + phases[1]) +
      0.15 * Math.sin(x * 0.097 + phases[2]);
    const columnHeight = Math.round(10 + (ridge * 0.5 + 0.5) * (HILLS_HEIGHT - 10));
    ctx.fillRect(x, HILLS_HEIGHT - columnHeight, 1, columnHeight);
  }

  texture.refresh();
}

function makeGround(scene: Phaser.Scene): void {
  const { view, arena, palette } = CONFIG;
  const width = arena.width;
  const height = GRASS_HEIGHT + (view.height - arena.groundY);

  const texture = scene.textures.createCanvas(TEX.ground, width, height)!;
  const ctx = texture.getContext();
  ctx.fillStyle = css(palette.silhouette);
  ctx.fillRect(0, GRASS_HEIGHT, width, height - GRASS_HEIGHT);

  const rng = new Phaser.Math.RandomDataGenerator(['zhan-grass']);
  const blade = (x: number, bladeHeight: number) => ctx.fillRect(x, GRASS_HEIGHT - bladeHeight, 1, bladeHeight);

  // Low stubble along the whole surface…
  for (let x = 0; x < width; x++) {
    if (rng.frac() < 0.55) blade(x, rng.between(1, 2));
  }
  // …with taller tufts scattered over it, each highest in the middle.
  for (let x = rng.between(0, 6); x < width; ) {
    const tuftWidth = rng.between(3, 8);
    const tuftHeight = rng.between(4, GRASS_HEIGHT);
    for (let i = 0; i < tuftWidth; i++) {
      if (rng.frac() < 0.25) continue;
      const centred = 1 - Math.abs((i + 0.5) / tuftWidth - 0.5) * 2;
      blade(x + i, Math.max(1, Math.round(tuftHeight * (0.4 + 0.6 * centred) * rng.realInRange(0.65, 1))));
    }
    x += tuftWidth + rng.between(1, 9);
  }

  texture.refresh();
}

/** Spread `bands` evenly spaced colours across a list of gradient stops. */
function colourRamp(stops: readonly number[], bands: number): [number, number, number][] {
  const ramp: [number, number, number][] = [];
  for (let i = 0; i < bands; i++) {
    const position = (i / (bands - 1)) * (stops.length - 1);
    const from = Math.floor(position);
    const to = Math.min(stops.length - 1, from + 1);
    const mix = position - from;
    const a = rgb(stops[from]);
    const b = rgb(stops[to]);
    ramp.push([
      Math.round(a[0] + (b[0] - a[0]) * mix),
      Math.round(a[1] + (b[1] - a[1]) * mix),
      Math.round(a[2] + (b[2] - a[2]) * mix),
    ]);
  }
  return ramp;
}

function rgb(colour: number): [number, number, number] {
  return [(colour >> 16) & 0xff, (colour >> 8) & 0xff, colour & 0xff];
}

function css(colour: number): string {
  return `#${colour.toString(16).padStart(6, '0')}`;
}
