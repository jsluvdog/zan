import * as Phaser from 'phaser';
import { CONFIG } from '../../config';
import { DEPTH } from '../layers';
import { pixel, PixelCanvas } from '../view/PixelCanvas';
import type { Headgear } from '../view/SamuraiRig';

export interface Point {
  x: number;
  y: number;
}

/** Reads the world position (y down) of one of the rig's solved joints. */
export type JointReader = (name: string) => Point;

type LimitName = keyof typeof CONFIG.ragdoll.limits;

/** One piece of the body: a bone running between two of the rig's joints (the head is round: both ends the same). */
interface Bone {
  name: string;
  from: string;
  to: string;
  /** Half the piece's thickness. */
  radius: number;
  /** The piece it hangs from, the rig joint where the two meet, and the limit on that joint. */
  parent: string | null;
  at: string;
  limit: LimitName | null;
}

/** Every bone runs away from the body's middle, so a limb hanging straight has angle 0 relative to its parent. */
const BONES: readonly Bone[] = [
  { name: 'hips', from: 'mid', to: 'hip', radius: 3.8, parent: null, at: 'mid', limit: null },
  { name: 'chest', from: 'neck', to: 'mid', radius: 4.1, parent: 'hips', at: 'mid', limit: 'waist' },
  { name: 'head', from: 'head', to: 'head', radius: 3.5, parent: 'chest', at: 'neck', limit: null },
  { name: 'rearUpperArm', from: 'rearShoulder', to: 'rearElbow', radius: 2.4, parent: 'chest', at: 'rearShoulder', limit: 'shoulder' },
  { name: 'rearForearm', from: 'rearElbow', to: 'rearHand', radius: 2, parent: 'rearUpperArm', at: 'rearElbow', limit: 'elbow' },
  { name: 'rearThigh', from: 'rearHip', to: 'rearKnee', radius: 2.9, parent: 'hips', at: 'rearHip', limit: 'hip' },
  { name: 'rearShin', from: 'rearKnee', to: 'rearAnkle', radius: 2.5, parent: 'rearThigh', at: 'rearKnee', limit: 'knee' },
  { name: 'frontThigh', from: 'frontHip', to: 'frontKnee', radius: 2.9, parent: 'hips', at: 'frontHip', limit: 'hip' },
  { name: 'frontShin', from: 'frontKnee', to: 'frontAnkle', radius: 2.5, parent: 'frontThigh', at: 'frontKnee', limit: 'knee' },
  { name: 'leadUpperArm', from: 'leadShoulder', to: 'leadElbow', radius: 2.6, parent: 'chest', at: 'leadShoulder', limit: 'shoulder' },
  { name: 'leadForearm', from: 'leadElbow', to: 'leadHand', radius: 2.1, parent: 'leadUpperArm', at: 'leadElbow', limit: 'elbow' },
];

interface Part {
  name: string;
  body: MatterJS.BodyType;
  radius: number;
  /** Half the bone's length; 0 for the head. */
  half: number;
  parent: Part | null;
  /** The soft joint to `parent`, until it is cut. */
  joint: MatterJS.ConstraintType | null;
  /** Where that joint was when the body was built. */
  at: Point;
  limit: LimitName | null;
  steel: boolean;
  /** Where the part was at the previous physics step, for drawing between steps. */
  prevX: number;
  prevY: number;
  prevAngle: number;
}

/** Parts of one body never collide with each other, only with the ground and walls. */
const NO_SELF_COLLISION = -1;

/** The same clothes the living samurai is drawn in (see SamuraiRig): hakama widths, sleeve depth, hilt length. */
const WAIST = 3.2;
const HEM = 3.8;
const SLEEVE_DROP = 6.5;
const HILT = 6.4;

/** A part as drawn this frame, in canvas px: both ends, and unit vectors along it and across it (toward the fighter's front). */
interface Drawn {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
}

/**
 * A cut-down fighter: built from the pose the rig was in when the blade landed,
 * with the piece the blade touched severed from the rest. Matter.js moves it;
 * this class only builds it, keeps its joints within their limits, and draws it.
 */
export class Ragdoll {
  /** Where the body was cut. */
  readonly cut: Point;
  /** Name of the part that came away (head, a limb, or the chest for a cut at the waist). */
  readonly severedName: string;
  /** The two cut ends, wherever they are now: blood sprays from these. */
  readonly stumps: Array<() => Point> = [];

  private readonly parts: Part[] = [];
  /** The body is painted, pixel by pixel like the living samurai, onto a canvas that covers the view. */
  private readonly canvas = new PixelCanvas(CONFIG.view.width, CONFIG.view.height);
  private readonly texture: Phaser.Textures.CanvasTexture;
  private readonly image: Phaser.GameObjects.Image;
  private readonly cloth = pixel(CONFIG.palette.silhouette);
  private readonly steel = pixel(CONFIG.palette.blade);
  private readonly band = pixel(CONFIG.palette.headband);

  /**
   * @param key      names the texture; unique per fighter
   * @param joint    reads the rig's joints
   * @param facing   the way the fighter faced
   * @param headgear what the fighter wears on its head
   * @param contact  where the blade touched the body
   * @param blowDir  the way the blade was travelling
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly key: string,
    joint: JointReader,
    private readonly facing: 1 | -1,
    private readonly headgear: Headgear,
    contact: Point,
    blowDir: 1 | -1,
  ) {
    if (scene.textures.exists(key)) scene.textures.remove(key);
    this.texture = scene.textures.createCanvas(key, CONFIG.view.width, CONFIG.view.height)!;
    this.image = scene.add.image(0, 0, key).setOrigin(0).setScrollFactor(0).setDepth(DEPTH.fighter);
    const { ragdoll, sim } = CONFIG;
    const perStep = sim.stepMs / 1000; // Matter speeds are per step
    const between = (range: readonly number[]) => Phaser.Math.FloatBetween(range[0], range[1]);

    for (const bone of BONES) {
      const part = this.addPart(bone.name, joint(bone.from), joint(bone.to), bone.radius, false);
      part.limit = bone.limit;
      part.at = joint(bone.at);
      part.parent = this.parts.find((other) => other.name === bone.parent) ?? null;
      if (part.parent) part.joint = this.join(part.parent, part, part.at);
    }
    // The sword simply falls from the hand.
    const sword = this.addPart('sword', joint('pommel'), joint('bladeTip'), 0.6, true);

    // The whole body takes the blow…
    for (const part of this.parts) {
      scene.matter.body.setVelocity(part.body, { x: blowDir * ragdoll.knockback * perStep, y: -ragdoll.lift * perStep });
    }
    scene.matter.body.setAngularVelocity(sword.body, blowDir * between(ragdoll.swordSpin) * perStep);

    // …and the piece the blade touched comes away. (The hips are the root: cutting there parts the body at the waist.)
    const struck = this.nearest(contact, sword);
    const severed = struck.joint ? struck : this.parts.find((part) => part.name === 'chest')!;
    const from = severed.parent!;
    scene.matter.world.remove(severed.joint!);
    severed.joint = null;
    this.cut = severed.at;
    this.severedName = severed.name;
    this.stumps.push(anchor(from.body, this.cut), anchor(severed.body, this.cut));

    const push = { x: blowDir * between(ragdoll.sever.speed) * perStep, y: -between(ragdoll.sever.lift) * perStep };
    const spin = blowDir * between(ragdoll.sever.spin) * perStep;
    for (const part of this.parts) {
      if (!this.hangsFrom(part, severed)) continue;
      scene.matter.body.setVelocity(part.body, { x: part.body.velocity.x + push.x, y: part.body.velocity.y + push.y });
      scene.matter.body.setAngularVelocity(part.body, spin);
    }
  }

  /** Call before each physics step: remembers where everything was. */
  beforeStep(): void {
    for (const part of this.parts) {
      part.prevX = part.body.position.x;
      part.prevY = part.body.position.y;
      part.prevAngle = part.body.angle;
    }
  }

  /** Call after each physics step: eases any joint bent past its limit back toward it. */
  afterStep(): void {
    const { limits, limitStiffness } = CONFIG.ragdoll;
    for (const part of this.parts) {
      if (!part.limit || !part.joint || !part.parent) continue;
      const [low, high] = limits[part.limit];
      // The limits are written for a fighter facing right; facing left they mirror.
      const min = this.facing === 1 ? low : -high;
      const max = this.facing === 1 ? high : -low;
      const bend = Phaser.Math.Angle.Wrap(part.body.angle - part.parent.body.angle);
      const excess = bend > max ? bend - max : bend < min ? bend - min : 0;
      if (excess !== 0) {
        this.scene.matter.body.setAngularVelocity(part.body, part.body.angularVelocity - excess * limitStiffness);
      }
    }
  }

  /**
   * Paint the body as the same samurai it was alive — kimono, hakama, sleeves, headgear —
   * wherever the physics has put each piece. `alpha` is how far the rendered frame is from
   * the previous physics step to the latest; `viewLeft` is the world X of the view's left edge.
   */
  draw(alpha: number, viewLeft: number): void {
    const canvas = this.canvas;
    const body = this.cloth;
    const drawn = new Map<string, Drawn>();
    const attached = new Map<string, boolean>();
    for (const part of this.parts) {
      const x = part.prevX + (part.body.position.x - part.prevX) * alpha - viewLeft;
      const y = part.prevY + (part.body.position.y - part.prevY) * alpha;
      const angle = part.prevAngle + (part.body.angle - part.prevAngle) * alpha;
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      drawn.set(part.name, {
        ax: x - ux * part.half, ay: y - uy * part.half,
        bx: x + ux * part.half, by: y + uy * part.half,
        ux, uy,
        // Across the part, toward the side the fighter faced (for a part hanging straight down).
        nx: uy * this.facing, ny: -ux * this.facing,
      });
      attached.set(part.name, part.joint !== null);
    }
    const at = (name: string) => drawn.get(name)!;
    const limb = (p: Drawn, ra: number, rb: number) => canvas.limb(p.ax, p.ay, ra, p.bx, p.by, rb, body);

    canvas.clear();

    const arm = (upper: Drawn, forearm: Drawn, thick: number, wrist: number) => {
      limb(upper, thick, thick);
      limb(forearm, thick, wrist);
      // The sleeve: a bag of cloth hanging under the forearm.
      canvas.polygon(
        [
          forearm.ax, forearm.ay, forearm.bx, forearm.by,
          forearm.ax * 0.4 + forearm.bx * 0.6, forearm.ay * 0.4 + forearm.by * 0.6 + SLEEVE_DROP,
        ],
        body,
      );
    };
    arm(at('rearUpperArm'), at('rearForearm'), 2.4, 1.7);

    // Hakama: while a leg is still on the body, cloth runs from the waistband to its hem.
    const hips = at('hips');
    for (const side of ['rear', 'front'] as const) {
      const thigh = at(`${side}Thigh`);
      const shin = at(`${side}Shin`);
      limb(thigh, 3.0, 2.6);
      limb(shin, 2.6, 2.4);
      canvas.limb(shin.bx, shin.by, 1.2, shin.bx + shin.nx * 3.4, shin.by + shin.ny * 3.4, 1, body); // foot
      if (attached.get(`${side}Thigh`) && attached.get(`${side}Shin`)) {
        const waistX = hips.bx - hips.ux * 2.5;
        const waistY = hips.by - hips.uy * 2.5;
        canvas.polygon(
          [
            waistX - hips.nx * WAIST, waistY - hips.ny * WAIST,
            waistX + hips.nx * WAIST, waistY + hips.ny * WAIST,
            shin.bx + shin.nx * HEM, shin.by + shin.ny * HEM,
            shin.bx - shin.nx * HEM, shin.by - shin.ny * HEM,
          ],
          body,
        );
      } else {
        // A leg on its own keeps its trouser leg.
        canvas.polygon(
          [
            thigh.ax - thigh.nx * 3, thigh.ay - thigh.ny * 3,
            thigh.ax + thigh.nx * 3, thigh.ay + thigh.ny * 3,
            shin.bx + shin.nx * HEM, shin.by + shin.ny * HEM,
            shin.bx - shin.nx * HEM, shin.by - shin.ny * HEM,
          ],
          body,
        );
      }
    }

    // Kimono: broad through the chest, drawn in at the waist.
    limb(hips, 4.3, 3.6);
    const chest = at('chest');
    limb(chest, 3.9, 4.3);

    // Head, in its own turning frame: `ahead` toward the face, `up` toward the crown.
    const head = at('head');
    const onHead = (ahead: number, up: number): [number, number] => [
      head.ax + this.facing * ahead * head.ux + up * head.uy,
      head.ay + this.facing * ahead * head.uy - up * head.ux,
    ];
    if (attached.get('head')) canvas.limb(chest.ax, chest.ay, 1.7, head.ax, head.ay, 1.7, body);
    canvas.disc(head.ax, head.ay, 3.5, body);
    const chin = onHead(1.9, -2.3);
    canvas.limb(head.ax, head.ay, 2.2, chin[0], chin[1], 1.3, body);
    if (this.headgear === 'kasa') {
      canvas.polygon([...onHead(-7.6, 0.9), ...onHead(7.8, 0.9), ...onHead(0.1, 5.6)], body);
    } else {
      const base = onHead(-1.6, 2.9);
      const tip = onHead(-3.9, 4.6);
      canvas.limb(base[0], base[1], 1.3, tip[0], tip[1], 0.9, body);
    }
    if (this.headgear === 'ponytail') {
      const from = onHead(-3.9, 4.6);
      const to = onHead(-6.5, -2.5);
      canvas.line(from[0], from[1], to[0], to[1], body);
    }

    arm(at('leadUpperArm'), at('leadForearm'), 2.6, 1.8);

    if (this.headgear === 'headband') {
      const front = onHead(3.3, 1.3);
      const back = onHead(-3.3, 1.4);
      const tail = onHead(-8.5, -1.5);
      canvas.line(front[0], front[1], back[0], back[1], this.band);
      canvas.line(back[0], back[1], tail[0], tail[1], this.band);
    }

    // The sword: hilt, guard, then the blade — the one thing that must always read.
    const sword = at('sword');
    const guardX = sword.ax + sword.ux * HILT;
    const guardY = sword.ay + sword.uy * HILT;
    canvas.limb(sword.ax, sword.ay, 0.85, guardX, guardY, 0.85, body);
    canvas.line(guardX - sword.uy * 1.7, guardY + sword.ux * 1.7, guardX + sword.uy * 1.7, guardY - sword.ux * 1.7, body);
    canvas.line(guardX, guardY, sword.bx, sword.by, this.steel);

    this.texture.context.putImageData(canvas.image, 0, 0);
    this.texture.refresh();
  }

  /** Take the body out of the world. */
  destroy(): void {
    for (const part of this.parts) {
      if (part.joint) this.scene.matter.world.remove(part.joint);
      this.scene.matter.world.remove(part.body);
    }
    this.parts.length = 0;
    this.image.destroy();
    if (this.scene.textures.exists(this.key)) this.scene.textures.remove(this.key);
  }

  private addPart(name: string, a: Point, b: Point, radius: number, steel: boolean): Part {
    const { ragdoll } = CONFIG;
    const options = {
      density: ragdoll.density,
      friction: ragdoll.friction,
      frictionAir: ragdoll.airFriction,
      restitution: ragdoll.bounce,
      collisionFilter: { group: NO_SELF_COLLISION },
    };
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const x = (a.x + b.x) / 2;
    const y = (a.y + b.y) / 2;
    const round = length < 0.5;
    const body = round
      ? this.scene.matter.add.circle(x, y, radius, options)
      : this.scene.matter.add.rectangle(x, y, length, radius * 2, { ...options, angle: Math.atan2(b.y - a.y, b.x - a.x) });
    const part: Part = {
      name, body, radius, steel,
      half: round ? 0 : length / 2,
      parent: null, joint: null, at: a, limit: null,
      prevX: body.position.x, prevY: body.position.y, prevAngle: body.angle,
    };
    this.parts.push(part);
    return part;
  }

  /** Pin `child` to `parent` at world point `at`, softly. */
  private join(parent: Part, child: Part, at: Point): MatterJS.ConstraintType {
    const { stiffness, damping } = CONFIG.ragdoll;
    return this.scene.matter.add.constraint(parent.body, child.body, 0, stiffness, {
      pointA: { x: at.x - parent.body.position.x, y: at.y - parent.body.position.y },
      pointB: { x: at.x - child.body.position.x, y: at.y - child.body.position.y },
      damping,
    });
  }

  /** The body part closest to `point`. */
  private nearest(point: Point, except: Part): Part {
    let best = this.parts[0];
    let bestDistance = Infinity;
    for (const part of this.parts) {
      if (part === except) continue;
      const ex = Math.cos(part.body.angle) * part.half;
      const ey = Math.sin(part.body.angle) * part.half;
      const ax = part.body.position.x - ex;
      const ay = part.body.position.y - ey;
      const lengthSq = 4 * part.half * part.half;
      const t = lengthSq > 0 ? Phaser.Math.Clamp(((point.x - ax) * 2 * ex + (point.y - ay) * 2 * ey) / lengthSq, 0, 1) : 0;
      const distance = Math.hypot(point.x - (ax + 2 * ex * t), point.y - (ay + 2 * ey * t)) - part.radius;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = part;
      }
    }
    return best;
  }

  /** Is `part` the piece `root`, or something still attached below it? */
  private hangsFrom(part: Part, root: Part): boolean {
    for (let p: Part | null = part; p; p = p.parent) {
      if (p === root) return true;
      if (!p.joint) return false;
    }
    return false;
  }
}

/** A function giving where world point `point`, fixed to `body`, is now. */
function anchor(body: MatterJS.BodyType, point: Point): () => Point {
  const dx = point.x - body.position.x;
  const dy = point.y - body.position.y;
  const c = Math.cos(-body.angle);
  const s = Math.sin(-body.angle);
  const localX = dx * c - dy * s;
  const localY = dx * s + dy * c;
  return () => {
    const cos = Math.cos(body.angle);
    const sin = Math.sin(body.angle);
    return { x: body.position.x + localX * cos - localY * sin, y: body.position.y + localX * sin + localY * cos };
  };
}
