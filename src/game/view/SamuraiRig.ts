import { CONFIG, type SlashKind } from '../../config';
import type { Action } from '../Fighter';
import { approach, Rope, Spring, Trailer } from './motion';
import { pixel, type PixelCanvas } from './PixelCanvas';

/**
 * The samurai, drawn from scratch every frame: a small skeleton is posed from
 * what the fighter is doing, then filled in as a silhouette. Because nothing
 * is a pre-drawn frame, every pose flows continuously into the next.
 *
 * Poses are authored for a fighter facing right, in "figure space": origin at
 * the ground point under the fighter, +x forward, +y up, units = pixels.
 */

/** What the rig reads from its fighter each rendered frame. */
export interface RigInput {
  /** Feet position, world px, un-rounded. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;
  action: Action;
  /** Milliseconds into `action`. */
  actionMs: number;
  slashKind: SlashKind;
  /** While parrying: the height being guarded. */
  guardKind: SlashKind;
  /** For a flash step: 1 if it travels the way the fighter faces, -1 if it backs away. */
  dashSign: number;
}

/** What tells one silhouette from another. */
export type Headgear = 'headband' | 'kasa' | 'topknot' | 'ponytail';

/** Size of the canvas the rig draws into, and where the fighter's ground point sits on it. */
export const RIG_CANVAS = { width: 128, height: 96, rootX: 64, rootY: 84 } as const;

// --- Proportions (px) -------------------------------------------------------
const THIGH = 9.6;
const SHIN = 9.6;
const SPINE = 14;
const UPPER_ARM = 6.5;
const FOREARM = 6.5;
const HEAD = 3.5;
/** Ankle height above the sole. */
const ANKLE = 2.2;
/** Half-width of the hakama at the waistband and at each hem. */
const WAIST = 3.2;
const HEM = 3.8;
const BLADE = 21;
/** Distance between the two hands on the hilt, and from the lead hand to the guard. */
const GRIP = 3;
const GUARD_OFFSET = 1.6;
const SAYA = 12;
/** How much a blade swung toward the viewer dips on screen (the view is from slightly above). */
const DEPTH_DIP = 0.28;

// --- Walk cycle --------------------------------------------------------------
/** Ground covered by one full cycle (two steps). Feet are planted for exactly this, so they never slide. */
const STRIDE = 36;
/** Share of the cycle each foot spends on the ground. */
const PLANTED = 0.6;
/** How far ahead of / behind the hips a planted foot travels. */
const STEP_REACH = (STRIDE * PLANTED) / 2;
const STEP_LIFT = 3;

/** A key pose. Feet are sole positions; the hand is the lead hand, relative to the hips. */
interface Pose {
  hipX: number;
  hipY: number;
  /** Forward tilt of the spine, radians. */
  lean: number;
  /** 1 = the back rounds as it leans; 0 = it stays straight. */
  arch: number;
  /** Extra tilt of the head, radians. */
  nod: number;
  frontX: number;
  frontY: number;
  rearX: number;
  rearY: number;
  handX: number;
  handY: number;
  /** Blade angle above forward-horizontal, radians. */
  blade: number;
  /** Blade swung out of the picture plane, radians: 0 = forward, π/2 = straight at the viewer. */
  yaw: number;
  /** Extra hakama hem width. */
  flare: number;
}

const POSE_KEYS = [
  'hipX', 'hipY', 'lean', 'arch', 'nod', 'frontX', 'frontY', 'rearX', 'rearY', 'handX', 'handY', 'blade', 'yaw', 'flare',
] as const;
/** The parts of a pose that ease toward their target; the rest ride on springs. */
const FRAME_KEYS = ['hipX', 'hipY', 'arch', 'nod', 'frontX', 'frontY', 'rearX', 'rearY', 'flare'] as const;

/** Middle guard: sword levelled at the opponent's throat. Every other pose is written as changes to it. */
const GUARD: Pose = {
  hipX: -0.5, hipY: 20.5, lean: 0.12, arch: 1, nod: 0,
  frontX: 6, frontY: 0, rearX: -7, rearY: 0,
  handX: 10, handY: 5.5, blade: 0.42, yaw: 0, flare: 0,
};
const pose = (changes: Partial<Pose>): Pose => ({ ...GUARD, ...changes });

/** Leaving the ground: legs driving straight. */
const TAKEOFF = pose({ hipX: 0, hipY: 22.5, lean: 0.04, frontX: 3.5, rearX: -5, rearY: 0.5, handX: 9.5, handY: 6.5, blade: 0.6, flare: -0.4 });
/** Top of the jump: front knee drawn up, back leg trailing. */
const APEX = pose({ hipX: 0, hipY: 22, lean: 0.18, frontX: 7, frontY: 6.5, rearX: -7.5, rearY: 4.5, handX: 9, handY: 8, blade: 0.85, flare: 0.8 });
/** Coming down: legs reaching for the ground, hakama billowing, sword rising. */
const FALL = pose({ hipX: 0, hipY: 22, lean: 0.24, frontX: 5.5, frontY: 1, rearX: -7, rearY: 3.5, handX: 8.5, handY: 9.5, blade: 1.1, flare: 1.2 });
/** Flash step forward: a low lunge with the sword swept back along the hip. */
const DASH = pose({ hipX: 2, hipY: 15.5, lean: 0.78, frontX: 10, frontY: 1, rearX: -12, rearY: 4, handX: 1, handY: 4.5, blade: -2.75, flare: 0.5 });
/** Flash step backward: hips thrown back, guard still up. */
const BACKSTEP = pose({ hipX: -3.5, hipY: 17, lean: 0.3, frontX: 9, frontY: 0.5, rearX: -9, rearY: 2.5, handX: 11, handY: 5, blade: 0.3, flare: 0.5 });

/** High slash: the sword goes up over the head… */
const HIGH_RAISED = pose({ hipX: -1.5, hipY: 20.2, lean: 0, frontX: 5.5, rearX: -7.5, handX: 3.5, handY: 20, blade: 2.05 });
/** …and comes down through the opponent as the body drives in behind it. */
const HIGH_CUT = pose({ hipX: 2.5, hipY: 17.5, lean: 0.42, frontX: 11, rearX: -8, handX: 11.5, handY: 2.5, blade: -0.55 });
/** Low slash: a crouch with the blade drawn back past the hip… */
const LOW_DRAWN = pose({ hipX: -2, hipY: 15.5, lean: 0.38, frontX: 7, rearX: -9.5, handX: -1, handY: 3, blade: -0.15, yaw: 2.7 });
/** …then swept around, level with the shins. */
const LOW_CUT = pose({ hipX: 3, hipY: 14, lean: 0.55, frontX: 12.5, rearX: -9, handX: 10, handY: -1.8, blade: -0.1, yaw: -0.35 });

/** Parry: the blade snapped upright in front of the body. */
const PARRY = pose({ hipX: -1, hipY: 20, lean: 0.04, handX: 7.5, handY: 9.5, blade: 1.5 });
/** Low parry: a half-crouch, the blade turned point-down to cover the legs. */
const PARRY_LOW = pose({ hipX: -1, hipY: 17, lean: 0.3, frontX: 7, rearX: -8, handX: 8, handY: 3.5, blade: -1.25 });
/** How fast the guard moves between high and low (1/second). */
const GUARD_SWITCH_RATE = 32;
/** Reeling after a slash is turned aside: thrown onto the back foot, sword knocked high. */
const STAGGER = pose({ hipX: -3.5, hipY: 19, lean: -0.32, nod: -0.25, frontX: 3.5, rearX: -10, handX: 3, handY: 12.5, blade: 2.5 });
/** The instant of the killing blow: the body snaps back. */
const STRUCK = pose({ hipX: -3, hipY: 18.5, lean: -0.5, nod: -0.45, frontX: 4, rearX: -8.5, handX: 1, handY: 11, blade: 2.8 });
/** Fallen: flat on the back, sword arm flung out past the head. */
const FALLEN = pose({ hipX: -9, hipY: 3.8, lean: -1.57, arch: 0, nod: -0.78, frontX: 10.5, rearX: 8, handX: -17, handY: -2, blade: 3.0 });

/** How long the struck pose is held, and how long the fall to the ground then takes. */
const STRUCK_MS = 110;
const COLLAPSE_MS = 380;

export class SamuraiRig {
  // Blend weights, each eased between 0 and 1.
  private walk = 0;
  private air = 0;
  private dash = 0;
  /** How far the guard has moved from high (0) to low (1). */
  private lowGuard = 0;
  /** Facing, eased from -1 to 1 so a turn is a quick pivot rather than a flip. */
  private turn: number;
  /** Position in the walk cycle, 0..1. */
  private phase = 0.15;
  private clock = 0;

  /** The pose being drawn. It chases the target pose; how closely depends on what is happening. */
  private readonly now: Pose = { ...GUARD };
  // Follow-through: these overshoot and settle, which is what makes motion feel alive.
  private readonly lean = new Spring(GUARD.lean, 21, 0.62);
  private readonly handX = new Spring(GUARD.handX, 30, 0.8);
  private readonly handY = new Spring(GUARD.handY, 30, 0.8);
  private readonly blade = new Spring(GUARD.blade, 34, 0.78);
  private readonly yaw = new Spring(0, 34, 0.9);
  /** Hip height offset: dips on landing, lifts on take-off. */
  private readonly squash = new Spring(0, 24, 0.5);
  /** Hakama hems dragging behind the motion. */
  private readonly hemX = new Spring(0, 17, 0.55);
  private readonly hemY = new Spring(0, 17, 0.55);

  private readonly leadSleeve = new Trailer(26, 0.45, 2.6);
  private readonly rearSleeve = new Trailer(24, 0.45, 2.6);
  private readonly sayaTip = new Trailer(30, 0.4, 3);
  /** A headband's trailing tail, or a ponytail. */
  private tail: Rope | null = null;
  private headgear: Headgear = 'topknot';

  private lastX: number;
  private lastVy = 0;
  private wasGrounded = true;
  /** The fighter's ground point this frame, in the world space the loose parts live in (y up). */
  private originX = 0;
  private originY = 0;

  /** The slash whose crescent is in the air, and how long ago it began. */
  private trailKind: SlashKind | null = null;
  private trailMs = 0;
  /** Where the hips really are, relative to where the slash's own poses put them (they differ in mid-air). */
  private trailShiftX = 0;
  private trailShiftY = 0;

  private readonly body = pixel(CONFIG.palette.silhouette);
  private readonly steel = pixel(CONFIG.palette.blade);
  private readonly band = pixel(CONFIG.palette.headband);

  /** The solved figure for the current frame: `nameX` / `nameY` pairs in figure space, already turned. */
  private readonly joints: Record<string, number> = {};

  constructor(input: RigInput, headgear: Headgear) {
    this.turn = input.facing;
    this.lastX = input.x;
    this.wear(headgear);
  }

  /** Change what the figure wears on its head. */
  wear(headgear: Headgear): void {
    this.headgear = headgear;
    this.tail = headgear === 'headband' ? new Rope(7, 2) : headgear === 'ponytail' ? new Rope(6, 1.8) : null;
  }

  /** Stand the figure back in guard at the fighter's new place, with nothing left swinging. */
  reset(input: RigInput): void {
    Object.assign(this.now, GUARD);
    this.lean.set(GUARD.lean);
    this.handX.set(GUARD.handX);
    this.handY.set(GUARD.handY);
    this.blade.set(GUARD.blade);
    this.yaw.set(0);
    this.squash.set(0);
    this.hemX.set(0);
    this.hemY.set(0);
    this.leadSleeve.reset();
    this.rearSleeve.reset();
    this.sayaTip.reset();
    this.tail?.reset();
    this.walk = this.air = this.dash = this.lowGuard = 0;
    this.phase = 0.15;
    this.turn = input.facing;
    this.lastX = input.x;
    this.lastVy = 0;
    this.wasGrounded = true;
    this.trailKind = null;
  }

  /** Advance the animation by `dt` seconds toward what the fighter is doing now. */
  update(input: RigInput, dt: number): void {
    const { fighter } = CONFIG;
    this.clock += dt;

    // --- What is the fighter doing? -----------------------------------------
    const dashing = input.action === 'dash';
    const walking = input.grounded && input.action === 'free';
    const moved = input.x - this.lastX;
    this.lastX = input.x;

    this.turn = approach(this.turn, input.facing, 26, dt);
    if (Math.abs(input.facing - this.turn) < 0.02) this.turn = input.facing;

    const pace = walking ? Math.min(1, Math.abs(input.vx) / fighter.walkSpeed) : 0;
    if (this.walk < 0.02 && pace === 0) this.phase = 0.15; // every walk starts from the guard stance
    this.walk = approach(this.walk, pace, 14, dt);
    // Stepping forward runs the cycle forward; backing away runs it in reverse.
    if (walking) this.phase = wrap(this.phase + (moved * input.facing) / STRIDE);
    this.air = approach(this.air, input.grounded ? 0 : 1, 24, dt);
    this.dash = approach(this.dash, dashing ? 1 : 0, dashing ? 42 : 12, dt);
    // A fresh parry goes straight to its height; a change of height mid-parry sweeps across.
    const wantLow = input.action === 'parry' && input.guardKind === 'low' ? 1 : 0;
    this.lowGuard = input.action === 'parry' && input.actionMs > 20 ? approach(this.lowGuard, wantLow, GUARD_SWITCH_RATE, dt) : wantLow;

    if (input.grounded && !this.wasGrounded) this.squash.velocity -= 0.75 * this.lastVy; // landing
    if (!input.grounded && this.wasGrounded && input.vy < 0) this.squash.velocity += 70; // take-off
    this.wasGrounded = input.grounded;
    this.lastVy = input.vy;

    // --- Target pose --------------------------------------------------------
    const rise = Math.max(-1, Math.min(1, input.vy / fighter.jumpSpeed));
    const airborne = rise < 0 ? mix(APEX, TAKEOFF, smooth(-rise)) : mix(APEX, FALL, smooth(rise));
    const moving = mix(mix(this.groundPose(), airborne, this.air), input.dashSign >= 0 ? DASH : BACKSTEP, this.dash);

    let target = moving;
    // `grip`: how tightly the drawn pose is held to the target. 0 = loosely, on springs, with
    // follow-through; 1 = to the pixel, because a blade has to be exactly where its hit box is.
    let grip = 0;
    switch (input.action) {
      case 'slash':
        target = legsFrom(slashPose(input.slashKind, input.actionMs), moving, this.air);
        if (input.actionMs < slashHeldUntil(input.slashKind)) grip = smooth(clamp01(input.actionMs / 70));
        break;
      case 'parry':
        target = legsFrom(mix(GUARD, mix(PARRY, PARRY_LOW, this.lowGuard), easeOut(input.actionMs / 50)), moving, this.air);
        if (input.actionMs < CONFIG.parry.windowMs) grip = smooth(clamp01(input.actionMs / 40));
        break;
      case 'stagger':
        target = STAGGER;
        break;
      case 'dead':
        target = input.actionMs < STRUCK_MS ? STRUCK : mix(STRUCK, FALLEN, easeIn((input.actionMs - STRUCK_MS) / COLLAPSE_MS));
        break;
    }

    // The frame of the body eases toward the target; lean, arms and sword follow on springs.
    const now = this.now;
    const frameRate = input.action === 'free' || dashing ? 60 : 30;
    for (const key of FRAME_KEYS) {
      const eased = approach(now[key], target[key], frameRate, dt);
      now[key] = eased + (target[key] - eased) * grip;
    }
    const follow = (spring: Spring, to: number) => {
      const sprung = spring.update(to, dt);
      return grip >= 1 ? spring.set(to) : sprung + (to - sprung) * grip;
    };
    now.lean = follow(this.lean, target.lean);
    now.handX = follow(this.handX, target.handX);
    now.handY = follow(this.handY, target.handY);
    now.blade = follow(this.blade, target.blade);
    now.yaw = follow(this.yaw, target.yaw);

    const squash = this.squash.update(0, dt);
    const hemX = this.hemX.update(Math.max(-3, Math.min(3, -input.vx * 0.04)), dt);
    const hemY = this.hemY.update(Math.max(-1, Math.min(2.5, input.vy * 0.01)), dt);

    // --- Solve the skeleton (still facing right) ------------------------------
    const hipX = now.hipX;
    const hipY = Math.max(3.5, now.hipY + squash);
    // The spine bends in two pieces, so a deep lean rounds the back instead of tipping a plank.
    const lower = now.lean * (1 - 0.3 * now.arch);
    const upper = now.lean * (1 + 0.3 * now.arch);
    const midX = hipX + (SPINE / 2) * Math.sin(lower);
    const midY = hipY + (SPINE / 2) * Math.cos(lower);
    const neckX = midX + (SPINE / 2) * Math.sin(upper);
    const neckY = midY + (SPINE / 2) * Math.cos(upper);
    // The head tilts less than the back: eyes stay on the opponent.
    const tilt = now.lean * 0.5 + now.nod;
    const headX = neckX + 4.3 * Math.sin(tilt) + 0.6;
    const headY = neckY + 4.3 * Math.cos(tilt);
    // Features of the head sit in the head's own tilted frame: `ahead` toward the face, `up` toward the crown.
    const onHead = (ahead: number, up: number): [number, number] => [
      headX + ahead * Math.cos(tilt) + up * Math.sin(tilt),
      headY - ahead * Math.sin(tilt) + up * Math.cos(tilt),
    ];

    const frontAnkleY = now.frontY + ANKLE;
    const rearAnkleY = now.rearY + ANKLE;
    const frontKnee = bend(hipX + 0.9, hipY - 0.5, now.frontX, frontAnkleY, THIGH, SHIN, 1);
    const rearKnee = bend(hipX - 0.9, hipY - 0.5, now.rearX, rearAnkleY, THIGH, SHIN, 1);

    const shoulderX = neckX - 2 * Math.sin(upper);
    const shoulderY = neckY - 2 * Math.cos(upper);
    let handX = hipX + now.handX;
    let handY = hipY + now.handY;
    // Never ask the arm to reach further than it can.
    const armX = handX - (shoulderX + 1);
    const armY = handY - shoulderY;
    const armLength = Math.hypot(armX, armY);
    const maxReach = UPPER_ARM + FOREARM - 0.4;
    if (armLength > maxReach) {
      handX = shoulderX + 1 + (armX * maxReach) / armLength;
      handY = shoulderY + (armY * maxReach) / armLength;
    }
    const [axisX, axisY] = aim(now.blade, now.yaw);
    const rearHandX = handX - GRIP * axisX;
    const rearHandY = handY - GRIP * axisY;
    const leadElbow = bend(shoulderX + 1, shoulderY, handX, handY, UPPER_ARM, FOREARM, -1);
    const rearElbow = bend(shoulderX - 1, shoulderY, rearHandX, rearHandY, UPPER_ARM, FOREARM, -1);

    const guardX = handX + GUARD_OFFSET * axisX;
    const guardY = handY + GUARD_OFFSET * axisY;
    const shown = Math.hypot(axisX, axisY) || 1; // under 1 when the blade is swung toward the viewer

    // --- Turn it to face the right way, and let the loose parts trail ----------
    const t = this.turn;
    const j = this.joints;
    const put = (name: string, x: number, y: number) => {
      j[`${name}X`] = x * t;
      j[`${name}Y`] = y;
    };
    put('hip', hipX, hipY);
    put('mid', midX, midY);
    put('neck', neckX, neckY);
    put('chest', shoulderX, shoulderY);
    put('head', headX, headY);
    put('chin', ...onHead(1.9, -2.3));
    put('knotBase', ...onHead(-1.6, 2.9));
    put('knotTip', ...onHead(-3.9, 4.6));
    put('bandFront', ...onHead(3.3, 1.3));
    put('bandBack', ...onHead(-3.3, 1.4));
    put('hatBack', ...onHead(-7.6, 0.9));
    put('hatFront', ...onHead(7.8, 0.9));
    put('hatPeak', ...onHead(0.1, 5.6));
    put('waistFront', hipX + WAIST, hipY + 2.5);
    put('waistBack', hipX - WAIST, hipY + 2.5);
    put('frontHip', hipX + 0.9, hipY - 0.5);
    put('rearHip', hipX - 0.9, hipY - 0.5);
    put('frontKnee', frontKnee.x, frontKnee.y);
    put('rearKnee', rearKnee.x, rearKnee.y);
    put('frontAnkle', now.frontX, frontAnkleY);
    put('rearAnkle', now.rearX, rearAnkleY);
    put('frontToe', now.frontX + 4.6, now.frontY);
    put('rearToe', now.rearX + 4.6, now.rearY);
    put('frontHeel', now.frontX - 1.5, now.frontY);
    put('rearHeel', now.rearX - 1.5, now.rearY);
    put('leadShoulder', shoulderX + 1, shoulderY);
    put('rearShoulder', shoulderX - 1, shoulderY);
    put('leadElbow', leadElbow.x, leadElbow.y);
    put('rearElbow', rearElbow.x, rearElbow.y);
    put('leadHand', handX, handY);
    put('rearHand', rearHandX, rearHandY);
    put('pommel', rearHandX - 1.8 * axisX, rearHandY - 1.8 * axisY);
    put('guard', guardX, guardY);
    put('guardTop', guardX - (1.7 * axisY) / shown, guardY + (1.7 * axisX) / shown);
    put('guardBottom', guardX + (1.7 * axisY) / shown, guardY - (1.7 * axisX) / shown);
    // A katana curves: the middle of the blade sits a little toward the cutting edge.
    put('bladeMid', guardX + (BLADE / 2) * axisX + 0.9 * axisY, guardY + (BLADE / 2) * axisY - 0.9 * axisX);
    put('bladeTip', guardX + BLADE * axisX, guardY + BLADE * axisY);
    put('sayaBase', hipX - 1.5, hipY + 2);
    j.hem = HEM + now.flare;
    j.hemX = hemX;
    j.hemY = hemY;

    // Loose parts live in world space, so the body's travel is what drags them along.
    const worldX = (this.originX = input.x);
    const worldY = (this.originY = -input.y);
    const trail = (trailer: Trailer, name: string, targetX: number, targetY: number) => {
      trailer.update(worldX + targetX * t, worldY + targetY, dt);
      j[`${name}X`] = trailer.x - worldX;
      j[`${name}Y`] = trailer.y - worldY;
    };
    // Kimono sleeves: a deep bag of cloth hanging under each forearm.
    trail(this.leadSleeve, 'leadSleeve', leadElbow.x * 0.4 + handX * 0.6, leadElbow.y * 0.4 + handY * 0.6 - 6.5);
    trail(this.rearSleeve, 'rearSleeve', rearElbow.x * 0.4 + rearHandX * 0.6, rearElbow.y * 0.4 + rearHandY * 0.6 - 5.5);
    // The scabbard rides at the hip, its tail sticking out behind and tipping with the body.
    const sayaAngle = 0.38 - lower * 0.6;
    trail(this.sayaTip, 'sayaTip', hipX - 1.5 - SAYA * Math.cos(sayaAngle), hipY + 2 - SAYA * Math.sin(sayaAngle));
    const sayaX = j.sayaTipX - j.sayaBaseX;
    const sayaY = j.sayaTipY - j.sayaBaseY;
    const sayaLength = Math.hypot(sayaX, sayaY) || 1;
    j.sayaTipX = j.sayaBaseX + (sayaX * SAYA) / sayaLength;
    j.sayaTipY = Math.max(0.5, j.sayaBaseY + (sayaY * SAYA) / sayaLength);

    if (this.tail) {
      // A headband's tail flies like a pennant: a steady headwind holds it out behind, gusts
      // make it rise and fall, and a ripple runs down its length. Speed does the rest.
      // Hair is heavier and mostly just hangs.
      const light = this.headgear === 'headband';
      const gusts = 1 + 0.18 * Math.sin(this.clock * 1.3) + 0.1 * Math.sin(this.clock * 3.1 + 1);
      const wind = (point: number) =>
        -t * (light ? 620 : 160) * gusts + (light ? 35 : 12) * Math.sin(this.clock * 6 - point * 0.9);
      const anchor = light ? 'bandBack' : 'knotTip';
      this.tail.update(worldX + j[`${anchor}X`], worldY + j[`${anchor}Y`], dt, 800, 0.9, wind);
    }

    // --- The slash's crescent ---------------------------------------------------
    if (input.action === 'slash') {
      this.trailKind = input.slashKind;
      this.trailMs = input.actionMs;
      // Line the crescent up with where the hips really are.
      const planned = slashPose(input.slashKind, input.actionMs);
      this.trailShiftX = hipX - planned.hipX;
      this.trailShiftY = hipY - planned.hipY;
    } else if (this.trailKind) {
      this.trailMs += dt * 1000; // cut short (parried, killed): what is in the air still fades out
    }
  }

  /** Where a solved joint (`hip`, `leadElbow`, …) is in the world right now, y pointing down. */
  jointAt(name: string): { x: number; y: number } {
    return { x: this.originX + this.joints[`${name}X`], y: -this.originY - this.joints[`${name}Y`] };
  }

  /** Paint the current pose onto `canvas`. */
  draw(canvas: PixelCanvas): void {
    const { rootX, rootY } = RIG_CANVAS;
    const j = this.joints;
    const X = (name: string) => rootX + j[`${name}X`];
    const Y = (name: string) => rootY - j[`${name}Y`];
    const limb = (a: string, ra: number, b: string, rb: number) => canvas.limb(X(a), Y(a), ra, X(b), Y(b), rb, this.body);
    const cloth = (...names: string[]) => canvas.polygon(names.flatMap((name) => [X(name), Y(name)]), this.body);
    const line = (a: string, b: string, colour: number) => canvas.line(X(a), Y(a), X(b), Y(b), colour);
    const forward = this.turn >= 0 ? 1 : -1;

    canvas.clear();

    // Behind everything: the tail (the body hides it when it swings across) and the scabbard.
    if (this.tail) {
      const colour = this.headgear === 'headband' ? this.band : this.body;
      for (let i = 1; i < this.tail.x.length; i++) {
        canvas.line(
          rootX + this.tail.x[i - 1] - this.originX, rootY - (this.tail.y[i - 1] - this.originY),
          rootX + this.tail.x[i] - this.originX, rootY - (this.tail.y[i] - this.originY),
          colour,
        );
      }
    }
    line('sayaBase', 'sayaTip', this.body);

    // Far arm and its sleeve.
    limb('rearShoulder', 2.4, 'rearElbow', 2.4);
    limb('rearElbow', 2.4, 'rearHand', 1.7);
    cloth('rearElbow', 'rearHand', 'rearSleeve');

    // Hakama: cloth falls straight from the waistband to a wide, flat hem on each leg, so a
    // standing fighter is an "A" with a notch between the feet. The leg underneath only
    // shows where a bent knee pushes the cloth out.
    for (const side of ['rear', 'front'] as const) {
      const soleRow = Math.round(Y(`${side}Heel`));
      const hemX = X(`${side}Ankle`) + j.hemX;
      const hemY = soleRow - 1 - j.hemY;
      limb(`${side}Hip`, 3.0, `${side}Knee`, 2.6);
      canvas.limb(X(`${side}Knee`), Y(`${side}Knee`), 2.6, X(`${side}Ankle`), Y(`${side}Ankle`), 2.4, this.body, soleRow);
      canvas.polygon(
        [X('waistBack'), Y('waistBack'), X('waistFront'), Y('waistFront'), hemX + j.hem * forward, hemY, hemX - j.hem * forward, hemY],
        this.body,
      );
      canvas.line(X(`${side}Heel`), soleRow - 1, X(`${side}Toe`), soleRow - 1, this.body);
    }

    // Kimono: broad through the chest, drawn in at the waist.
    limb('hip', 3.6, 'mid', 4.3);
    limb('mid', 4.3, 'chest', 3.9);
    limb('neck', 1.7, 'head', 1.7);
    canvas.disc(X('head'), Y('head'), HEAD, this.body);
    limb('head', 2.2, 'chin', 1.3);
    if (this.headgear === 'kasa') cloth('hatBack', 'hatFront', 'hatPeak');
    else limb('knotBase', 1.3, 'knotTip', 0.9);

    // Near arm and its sleeve.
    limb('leadShoulder', 2.6, 'leadElbow', 2.6);
    limb('leadElbow', 2.6, 'leadHand', 1.8);
    cloth('leadElbow', 'leadHand', 'leadSleeve');

    // Hilt and guard.
    limb('pommel', 0.85, 'guard', 0.85);
    line('guardTop', 'guardBottom', this.body);

    if (this.headgear === 'headband') line('bandFront', 'bandBack', this.band);

    // The blade goes on last: it is the one thing that must always read.
    line('guard', 'bladeMid', this.steel);
    line('bladeMid', 'bladeTip', this.steel);
  }

  /**
   * Paint the crescent the blade has just cut through the air: the band between
   * the blade's recent positions, thinning and fading toward its older end.
   */
  drawTrail(canvas: PixelCanvas): void {
    canvas.clear();
    if (!this.trailKind) return;
    const attack = CONFIG.attacks[this.trailKind];
    const { fadeMs, alpha, colour } = CONFIG.slashTrail;
    const since = this.trailMs - attack.startupMs; // time since the cut began
    if (since <= 0) return;
    if (since > attack.activeMs + fadeMs) {
      this.trailKind = null;
      return;
    }

    const { rootX, rootY } = RIG_CANVAS;
    const SLICES = 16;
    const head = Math.min(1, since / attack.activeMs); // how far through the cut the blade is now
    let from = this.bladeDuringCut(this.trailKind, 0);
    for (let i = 1; i <= SLICES; i++) {
      const progress = (head * i) / SLICES;
      const to = this.bladeDuringCut(this.trailKind, progress);
      const age = since - progress * attack.activeMs; // how long ago the blade was here
      const fresh = 1 - age / fadeMs;
      if (fresh > 0) {
        // The band is most of the blade deep where it is fresh, and narrows to the tip as it ages.
        const inner = 0.2 + 0.7 * (1 - fresh);
        canvas.polygon(
          [
            rootX + from.baseX + (from.tipX - from.baseX) * inner, rootY - (from.baseY + (from.tipY - from.baseY) * inner),
            rootX + from.tipX, rootY - from.tipY,
            rootX + to.tipX, rootY - to.tipY,
            rootX + to.baseX + (to.tipX - to.baseX) * inner, rootY - (to.baseY + (to.tipY - to.baseY) * inner),
          ],
          pixel(colour, alpha * fresh * fresh),
        );
      }
      from = to;
    }
  }

  /** Where the blade is `progress` (0..1) of the way through a slash's cut, in figure space. */
  private bladeDuringCut(kind: SlashKind, progress: number) {
    const [raised, cut] = kind === 'high' ? [HIGH_RAISED, HIGH_CUT] : [LOW_DRAWN, LOW_CUT];
    const at = mix(raised, cut, cutEase(progress));
    const [axisX, axisY] = aim(at.blade, at.yaw);
    const baseX = at.hipX + this.trailShiftX + at.handX + GUARD_OFFSET * axisX;
    const baseY = at.hipY + this.trailShiftY + at.handY + GUARD_OFFSET * axisY;
    return {
      baseX: baseX * this.turn,
      baseY,
      tipX: (baseX + BLADE * axisX) * this.turn,
      tipY: baseY + BLADE * axisY,
    };
  }

  /** Guard stance, with the walk cycle and a slow breath layered on. */
  private groundPose(): Pose {
    const w = this.walk;
    const front = footfall(this.phase);
    const rear = footfall(wrap(this.phase + 0.5));
    // The hips ride lowest when both feet are down, highest as one leg passes under.
    const bob = 0.6 + 0.8 * (0.5 + 0.5 * Math.cos(4 * Math.PI * (this.phase - 0.05)));
    const breath = (1 - w) * Math.sin(this.clock * 2.2);

    return pose({
      hipY: GUARD.hipY - w * bob + 0.45 * breath,
      lean: GUARD.lean + 0.06 * w,
      frontX: GUARD.frontX + (GUARD.hipX + front.x - GUARD.frontX) * w,
      frontY: front.lift * w,
      rearX: GUARD.rearX + (GUARD.hipX + rear.x - GUARD.rearX) * w,
      rearY: rear.lift * w,
      handY: GUARD.handY + 0.35 * (1 - w) * Math.sin(this.clock * 2.2 - 0.7),
      blade: GUARD.blade + 0.02 * Math.sin(this.clock * 1.3),
    });
  }
}

/** The pose `ms` into a slash: raise (or draw back), cut, hold the finish, recover. */
function slashPose(kind: SlashKind, ms: number): Pose {
  const { startupMs, activeMs, recoveryMs } = CONFIG.attacks[kind];
  const [raised, cut] = kind === 'high' ? [HIGH_RAISED, HIGH_CUT] : [LOW_DRAWN, LOW_CUT];
  // The wind-up is quick and then held coiled: that pause is what the opponent gets to read.
  if (ms < startupMs) return mix(GUARD, raised, easeOut(ms / CONFIG.attacks[kind].raiseMs));
  if (ms < startupMs + activeMs) return mix(raised, cut, cutEase((ms - startupMs) / activeMs));
  const recovering = (ms - startupMs - activeMs) / recoveryMs;
  return mix(cut, GUARD, smooth(clamp01((recovering - 0.4) / 0.6)));
}

/** A slash is followed exactly until this far in: through the cut and the held finish. */
function slashHeldUntil(kind: SlashKind): number {
  const { startupMs, activeMs, recoveryMs } = CONFIG.attacks[kind];
  return startupMs + activeMs + recoveryMs * 0.4;
}

/** How the blade moves through the cut: already moving when it starts, and still accelerating. */
function cutEase(t: number): number {
  const c = clamp01(t);
  return 0.35 * c + 0.65 * c * c;
}

/** Take the stance (hips, feet, hakama) from `legs`, by `amount`, and everything else from `pose`. */
function legsFrom(pose: Pose, legs: Pose, amount: number): Pose {
  if (amount <= 0) return pose;
  const m = (from: number, to: number) => from + (to - from) * amount;
  return {
    ...pose,
    hipX: m(pose.hipX, legs.hipX),
    hipY: m(pose.hipY, legs.hipY),
    frontX: m(pose.frontX, legs.frontX),
    frontY: m(pose.frontY, legs.frontY),
    rearX: m(pose.rearX, legs.rearX),
    rearY: m(pose.rearY, legs.rearY),
    flare: m(pose.flare, legs.flare),
  };
}

/**
 * Which way the blade points on screen, as a vector no longer than 1.
 * `pitch` tilts it within the picture; `yaw` swings it out toward the viewer,
 * which shortens it and — seen from slightly above — drops it a little.
 */
function aim(pitch: number, yaw: number): [number, number] {
  const level = Math.cos(pitch);
  return [level * Math.cos(yaw), Math.sin(pitch) - DEPTH_DIP * level * Math.sin(yaw)];
}

/** Where a foot is at walk-cycle position `phase`: x relative to the hips, and how high it is lifted. */
function footfall(phase: number): { x: number; lift: number } {
  if (phase < PLANTED) {
    // Planted: carried back under the body at exactly walking pace.
    return { x: STEP_REACH * (1 - (2 * phase) / PLANTED), lift: 0 };
  }
  // Swinging through to the next plant.
  const swing = (phase - PLANTED) / (1 - PLANTED);
  const eased = 0.5 - 0.5 * Math.cos(Math.PI * swing);
  return { x: STEP_REACH * (2 * eased - 1), lift: STEP_LIFT * Math.sin(Math.PI * swing) };
}

/**
 * Two-bone IK: where the middle joint (knee, elbow) sits for a limb running
 * from (ax, ay) to (bx, by). `side` picks which way it folds: 1 = toward the
 * front for a limb hanging down, -1 = toward the back.
 */
function bend(ax: number, ay: number, bx: number, by: number, upper: number, lower: number, side: 1 | -1) {
  const dx = bx - ax;
  const dy = by - ay;
  const span = Math.hypot(dx, dy) || 1e-6;
  const reach = Math.min(span, upper + lower - 1e-3);
  const along = (upper * upper - lower * lower + reach * reach) / (2 * reach);
  const out = Math.sqrt(Math.max(0, upper * upper - along * along)) * side;
  const ux = dx / span;
  const uy = dy / span;
  return { x: ax + ux * along - uy * out, y: ay + uy * along + ux * out };
}

function mix(a: Pose, b: Pose, amount: number): Pose {
  const result = { ...a };
  for (const key of POSE_KEYS) result[key] = a[key] + (b[key] - a[key]) * amount;
  return result;
}

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function easeOut(t: number): number {
  const c = 1 - clamp01(t);
  return 1 - c * c * c;
}

function easeIn(t: number): number {
  const c = clamp01(t);
  return c * c;
}

function wrap(phase: number): number {
  return ((phase % 1) + 1) % 1;
}
