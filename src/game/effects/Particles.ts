import * as Phaser from 'phaser';
import { CONFIG } from '../../config';
import { DEPTH } from '../layers';

interface Particle {
  x: number;
  y: number;
  /** Position at the previous sim step, for drawing between steps. */
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  gravity: number;
  leftMs: number;
  colour: number;
  /** Blood: leaves a mark where it lands. Sparks do not. */
  blood: boolean;
  /** Sparks are drawn as short streaks. */
  streak: boolean;
}

/** A wound that keeps spraying for a moment after the blow. */
interface Spurt {
  /** Where the wound is right now, world px. */
  source: () => { x: number; y: number };
  dir: 1 | -1;
  leftMs: number;
}

/** A burst of light where blade met its mark: a star that shrinks to nothing. */
interface Flash {
  x: number;
  y: number;
  size: number;
  ageMs: number;
  lifeMs: number;
}

/** Height of the strip of ground that holds blood stains, and how far it starts above the surface. */
const STAIN_ROWS = 6;
const STAIN_LIFT = 1;
const STAINS_KEY = 'blood-stains';
const FLASH_COLOUR = 0xfff6dc;

/**
 * Blood and sparks. They are part of the simulation's clock — stepped with it,
 * so a freeze-frame holds them in the air — and drawn as single pixels,
 * between steps like everything else.
 */
export class Particles {
  private readonly live: Particle[] = [];
  private readonly spurts: Spurt[] = [];
  private readonly flashes: Flash[] = [];
  private readonly graphics: Phaser.GameObjects.Graphics;
  private readonly stains: Phaser.Textures.CanvasTexture;
  /** Stains have been added since the strip was last sent to the screen. */
  private stainsChanged = false;

  constructor(
    scene: Phaser.Scene,
    private readonly rng: Phaser.Math.RandomDataGenerator,
  ) {
    this.graphics = scene.add.graphics().setDepth(DEPTH.particles);

    // Landed blood is painted into one long strip along the ground, and stays.
    if (scene.textures.exists(STAINS_KEY)) scene.textures.remove(STAINS_KEY);
    this.stains = scene.textures.createCanvas(STAINS_KEY, CONFIG.arena.width, STAIN_ROWS)!;
    scene.add
      .image(0, CONFIG.arena.groundY - STAIN_LIFT, STAINS_KEY)
      .setOrigin(0)
      .setDepth(DEPTH.stains);
  }

  /** The spray thrown by a killing blow that lands at (x, y), travelling in `dir`. */
  blood(x: number, y: number, dir: 1 | -1): void {
    const { blood } = CONFIG;
    for (let i = 0; i < blood.burst; i++) {
      // Mostly up and along the cut, a little straight up and back.
      const angle = this.rng.realInRange(-0.5, 1.45);
      const speed = this.rng.realInRange(blood.speed[0], blood.speed[1]);
      this.add(x, y, dir * Math.cos(angle) * speed, -Math.sin(angle) * speed, blood.gravity, 4000, this.pick(blood.colours), true);
    }
  }

  /** Keep a wound spraying for a while, wherever `source` says it has got to. */
  bleed(source: () => { x: number; y: number }, dir: 1 | -1): void {
    this.spurts.push({ source, dir, leftMs: CONFIG.blood.spurtMs });
  }

  /** Sparks from blade on blade at (x, y). */
  sparks(x: number, y: number): void {
    const { sparks } = CONFIG;
    for (let i = 0; i < sparks.count; i++) {
      const angle = this.rng.realInRange(0, Math.PI * 2);
      const speed = this.rng.realInRange(sparks.speed[0], sparks.speed[1]);
      const life = sparks.lifeMs * this.rng.realInRange(0.5, 1);
      this.add(x, y, Math.cos(angle) * speed, -Math.abs(Math.sin(angle)) * speed * 0.8, sparks.gravity, life, this.pick(sparks.colours), false);
    }
  }

  /** A star of light at (x, y), `size` px across at its brightest. */
  flash(x: number, y: number, size: number, lifeMs: number): void {
    this.flashes.push({ x: Math.round(x), y: Math.round(y), size, ageMs: 0, lifeMs });
  }

  /** Drop everything still in the air (a new round). What has already landed stays. */
  settle(): void {
    this.live.length = 0;
    this.spurts.length = 0;
    this.flashes.length = 0;
  }

  step(stepMs: number): void {
    const dt = stepMs / 1000;
    const { blood, arena } = CONFIG;

    for (let i = this.spurts.length - 1; i >= 0; i--) {
      const spurt = this.spurts[i];
      const strength = spurt.leftMs / blood.spurtMs; // dies away
      const wound = spurt.source();
      for (let n = 0; n < blood.spurtPerStep; n++) {
        this.add(
          wound.x,
          Math.min(wound.y, arena.groundY - 1),
          spurt.dir * this.rng.realInRange(-10, 60),
          -this.rng.realInRange(50, 150) * (0.4 + 0.6 * strength),
          blood.gravity,
          4000,
          this.pick(blood.colours),
          true,
        );
      }
      spurt.leftMs -= stepMs;
      if (spurt.leftMs <= 0) this.spurts.splice(i, 1);
    }

    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.prevX = p.x;
      p.prevY = p.y;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.leftMs -= stepMs;

      const landed = p.y >= arena.groundY;
      if (landed && p.blood) this.stain(p.x);
      if (landed || p.leftMs <= 0) {
        // Order does not matter, so fill the gap with the last one instead of shifting them all.
        this.live[i] = this.live[this.live.length - 1];
        this.live.pop();
      }
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      this.flashes[i].ageMs += stepMs;
      if (this.flashes[i].ageMs >= this.flashes[i].lifeMs) this.flashes.splice(i, 1);
    }

    if (this.stainsChanged) {
      this.stains.refresh();
      this.stainsChanged = false;
    }
  }

  /** `alpha` is how far the rendered frame is from the previous sim step to the latest. */
  draw(alpha: number): void {
    const g = this.graphics;
    g.clear();

    for (const p of this.live) {
      const x = Math.round(p.prevX + (p.x - p.prevX) * alpha);
      const y = Math.round(p.prevY + (p.y - p.prevY) * alpha);
      g.fillStyle(p.colour, 1);
      g.fillRect(x, y, 1, 1);
      // A spark also lights the pixel it has just left, which reads as a streak.
      if (p.streak) g.fillRect(Math.round(x - Math.sign(p.vx)), Math.round(y - Math.sign(p.vy)), 1, 1);
    }

    g.fillStyle(FLASH_COLOUR, 1);
    for (const flash of this.flashes) {
      const arm = Math.round((flash.size / 2) * (1 - flash.ageMs / flash.lifeMs));
      if (arm < 1) continue;
      g.fillRect(flash.x - arm, flash.y, arm * 2 + 1, 1);
      g.fillRect(flash.x, flash.y - arm, 1, arm * 2 + 1);
      const diagonal = Math.round(arm * 0.55);
      for (let d = 1; d <= diagonal; d++) {
        g.fillRect(flash.x - d, flash.y - d, 1, 1);
        g.fillRect(flash.x + d, flash.y - d, 1, 1);
        g.fillRect(flash.x - d, flash.y + d, 1, 1);
        g.fillRect(flash.x + d, flash.y + d, 1, 1);
      }
    }
  }

  private add(x: number, y: number, vx: number, vy: number, gravity: number, lifeMs: number, colour: number, blood: boolean): void {
    this.live.push({ x, y, prevX: x, prevY: y, vx, vy, gravity, leftMs: lifeMs, colour, blood, streak: !blood });
  }

  /** Leave a mark on the ground at world X. */
  private stain(x: number): void {
    const column = Math.round(x);
    if (column < 0 || column >= CONFIG.arena.width) return;
    const ctx = this.stains.context;
    ctx.fillStyle = `#${CONFIG.blood.stain.toString(16).padStart(6, '0')}`;
    // Most drops are a single pixel; some spread into a small smear.
    ctx.fillRect(column, this.rng.between(0, STAIN_ROWS - 1), this.rng.frac() < 0.25 ? 2 : 1, 1);
    this.stainsChanged = true;
  }

  private pick(colours: readonly number[]): number {
    return colours[this.rng.between(0, colours.length - 1)];
  }
}
