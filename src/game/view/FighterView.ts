import * as Phaser from 'phaser';
import { CONFIG } from '../../config';
import type { CameraRig } from '../CameraRig';
import type { Fighter } from '../Fighter';
import { DEPTH } from '../layers';
import { Ragdoll, type Point } from '../ragdoll/Ragdoll';
import { PixelCanvas } from './PixelCanvas';
import { RIG_CANVAS, SamuraiRig, type Headgear, type RigInput } from './SamuraiRig';

/** A texture the view repaints, and the image that shows it. */
interface Layer {
  texture: Phaser.Textures.CanvasTexture;
  image: Phaser.GameObjects.Image;
}

/** One afterimage: a frozen copy of the fighter's pixels, fading where it was left. */
interface Ghost extends Layer {
  ageMs: number;
}

/**
 * Everything on screen that belongs to one fighter: the samurai itself, drawn
 * fresh into a small texture each frame; the crescent its blade leaves; and
 * the ghosts a flash step leaves behind.
 */
export class FighterView {
  private readonly canvas = new PixelCanvas(RIG_CANVAS.width, RIG_CANVAS.height);
  private readonly trailCanvas = new PixelCanvas(RIG_CANVAS.width, RIG_CANVAS.height);
  private readonly rig: SamuraiRig;
  private readonly body: Layer;
  private readonly trail: Layer;
  private readonly ghosts: Ghost[] = [];
  private nextGhost = 0;
  /** The physics body that replaces the drawn samurai once it has been cut down. */
  private ragdoll: Ragdoll | null = null;

  /** Screen column the fighter was last drawn on (see CameraRig.screenX). */
  private screenX = Infinity;
  /** Where the fighter was last frame — the spot a flash step leaves its first ghost. */
  private lastWorldX = 0;
  private lastSpriteX = 0;
  private lastSpriteY = 0;
  /** World X of the most recent ghost while a flash step is under way, else null. */
  private trailX: number | null = null;

  /** `key` must be unique per fighter; it names the textures. */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly key: string,
    fighter: Fighter,
    private headgear: Headgear,
  ) {
    this.rig = new SamuraiRig(readState(fighter, 1), headgear);
    this.body = makeLayer(scene, key, DEPTH.fighter);
    this.trail = makeLayer(scene, `${key}-trail`, DEPTH.slash);

    // Enough ghosts for one full flash step, with a couple to spare while the oldest finish fading.
    const count = Math.ceil(CONFIG.dash.distance / CONFIG.afterimage.spacing) + 3;
    for (let i = 0; i < count; i++) {
      const layer = makeLayer(scene, `${key}-ghost-${i}`, DEPTH.afterimage);
      layer.image.setTintFill(CONFIG.afterimage.colour).setVisible(false);
      this.ghosts.push({ ...layer, ageMs: Infinity });
    }
  }

  /** Start a new round: back in guard at the fighter's mark, optionally as someone new. */
  reset(fighter: Fighter, headgear?: Headgear): void {
    if (headgear) {
      this.headgear = headgear;
      this.rig.wear(headgear);
    }
    this.rig.reset(readState(fighter, 1));
    this.ragdoll?.destroy();
    this.ragdoll = null;
    this.body.image.setVisible(true);
    this.trail.image.setVisible(true);
    this.screenX = Infinity;
    this.trailX = null;
    this.setFlash(false);
    for (const ghost of this.ghosts) {
      ghost.ageMs = Infinity;
      ghost.image.setVisible(false);
    }
  }

  /** Show the fighter as a solid flash of light — the frame a blow lands. */
  setFlash(on: boolean): void {
    if (on) this.body.image.setTintFill(CONFIG.palette.hitFlash);
    else this.body.image.clearTint();
  }

  /**
   * The fighter has been cut down by a blade that touched it at `contact`, travelling
   * in `blowDir`: from here on it is a ragdoll, built from the pose it was last drawn in.
   */
  cutDown(fighter: Fighter, contact: Point, blowDir: 1 | -1): Ragdoll {
    this.ragdoll?.destroy();
    this.ragdoll = new Ragdoll(
      this.scene,
      `${this.key}-ragdoll`,
      (name) => this.rig.jointAt(name),
      fighter.facing,
      this.headgear,
      contact,
      blowDir,
    );
    this.body.image.setVisible(false);
    this.trail.image.setVisible(false);
    return this.ragdoll;
  }

  /** Call around each physics step. */
  beforePhysics(): void {
    this.ragdoll?.beforeStep();
  }

  afterPhysics(): void {
    this.ragdoll?.afterStep();
  }

  /**
   * Draw the fighter for this rendered frame. `alpha` is how far the frame is
   * from the previous sim step to the latest; `dtMs` is how much game time has
   * passed since the last frame (zero during a freeze-frame).
   */
  draw(fighter: Fighter, alpha: number, camera: CameraRig, dtMs: number): void {
    const state = readState(fighter, alpha);
    this.screenX = camera.screenX(state.x, this.screenX);
    const spriteX = camera.left + this.screenX;
    const spriteY = Math.round(state.y);
    const dashing = fighter.action === 'dash';

    this.fadeGhosts(dtMs);
    if (this.ragdoll) {
      this.ragdoll.draw(alpha, camera.left);
      return;
    }
    if (dashing && this.trailX === null) {
      // The canvas still holds last frame's pose: leave it standing where the step began.
      this.trailX = this.lastWorldX;
      this.dropGhost(this.lastSpriteX, this.lastSpriteY);
    }

    this.rig.update(state, dtMs / 1000);
    this.rig.draw(this.canvas);
    this.rig.drawTrail(this.trailCanvas);
    paint(this.body, this.canvas, spriteX, spriteY);
    paint(this.trail, this.trailCanvas, spriteX, spriteY);

    if (dashing && this.trailX !== null) {
      // Ghosts are spaced by distance, not time, so the trail is even however fast the step is.
      const { spacing } = CONFIG.afterimage;
      const dir = Math.sign(state.x - this.trailX);
      while (Math.abs(state.x - this.trailX) >= spacing) {
        this.trailX += dir * spacing;
        this.dropGhost(Math.round(this.trailX), spriteY);
      }
    } else {
      this.trailX = null;
    }

    this.lastWorldX = state.x;
    this.lastSpriteX = spriteX;
    this.lastSpriteY = spriteY;
  }

  /** Freeze the fighter's current pixels into the next free ghost at world position (x, y). */
  private dropGhost(x: number, y: number): void {
    const ghost = this.ghosts[this.nextGhost];
    this.nextGhost = (this.nextGhost + 1) % this.ghosts.length;
    paint(ghost, this.canvas, x, y);
    ghost.image.setAlpha(CONFIG.afterimage.startAlpha).setVisible(true);
    ghost.ageMs = 0;
  }

  private fadeGhosts(dtMs: number): void {
    const { fadeMs, startAlpha } = CONFIG.afterimage;
    for (const ghost of this.ghosts) {
      if (ghost.ageMs >= fadeMs) continue;
      ghost.ageMs += dtMs;
      const left = Math.max(0, 1 - ghost.ageMs / fadeMs);
      ghost.image.setAlpha(startAlpha * left * left).setVisible(left > 0);
    }
  }
}

function readState(fighter: Fighter, alpha: number): RigInput {
  return {
    x: fighter.renderX(alpha),
    y: fighter.renderY(alpha),
    vx: fighter.vx,
    vy: fighter.vy,
    facing: fighter.facing,
    grounded: fighter.grounded,
    action: fighter.action,
    actionMs: fighter.renderActionMs(alpha),
    slashKind: fighter.slashKind,
    guardKind: fighter.guardKind,
    dashSign: fighter.dashDir * fighter.facing,
  };
}

/** A canvas texture plus an image of it whose origin is the fighter's ground point. */
function makeLayer(scene: Phaser.Scene, key: string, depth: number): Layer {
  // Textures outlive the scene; replace any left over from a previous run of it.
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const texture = scene.textures.createCanvas(key, RIG_CANVAS.width, RIG_CANVAS.height)!;
  const image = scene.add
    .image(0, 0, key)
    .setOrigin(RIG_CANVAS.rootX / RIG_CANVAS.width, RIG_CANVAS.rootY / RIG_CANVAS.height)
    .setDepth(depth);
  return { texture, image };
}

/** Copy `canvas` into a layer's texture and stand the layer at world position (x, y). */
function paint(layer: Layer, canvas: PixelCanvas, x: number, y: number): void {
  layer.texture.context.putImageData(canvas.image, 0, 0);
  layer.texture.refresh();
  layer.image.setPosition(x, y);
}
