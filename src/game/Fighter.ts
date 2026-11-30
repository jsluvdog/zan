import { CONFIG, type SlashKind } from '../config';

/** What a controller (keyboard or AI) asks its fighter to do during one sim step. */
export interface Intent {
  /** -1 = left, 0 = stand, 1 = right. */
  moveX: number;
  /** True only on the step the jump was pressed. */
  jump: boolean;
  /** Direction of a flash step requested on this step: -1, 0 (none) or 1. */
  dash: number;
  /** A slash requested on this step, or null. */
  slash: SlashKind | null;
  /** A parry requested on this step — the height it guards — or null. */
  parry: SlashKind | null;
  /** The slash key of this kind is being held down: a slash of that kind stays wound up until it is let go. */
  hold: SlashKind | 'both' | null;
  /** True only on the step the low-guard key was pressed: a high guard that is already up drops to low. */
  switchGuard: boolean;
}

export function noIntent(): Intent {
  return { moveX: 0, jump: false, dash: 0, slash: null, parry: null, hold: null, switchGuard: false };
}

/**
 * What a fighter is committed to. Only `free` takes orders; everything else
 * runs its course first.
 */
export type Action = 'free' | 'dash' | 'slash' | 'parry' | 'stagger' | 'dead';

export type SlashPhase = 'startup' | 'active' | 'recovery';
export type ParryPhase = 'startup' | 'active' | 'recovery';

/** The blade at one instant, from its guard (a) to its tip (b), world px. */
export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

/** An axis-aligned box in world px (y grows downward). */
export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Buffered {
  what: 'slash' | 'parry' | 'dash' | 'jump';
  kind: SlashKind;
  dir: 1 | -1;
  ageMs: number;
}

/**
 * A fighter's simulation state: where it is and what it is doing. Drawing is
 * FighterView's job — nothing in here touches the screen.
 */
export class Fighter {
  /** Feet position, world px. */
  x: number;
  y: number;
  vx = 0;
  vy = 0;
  facing: 1 | -1;
  grounded = true;

  action: Action = 'free';
  /** Time spent in the current action. */
  actionMs = 0;
  /** Which slash, while `action` is `slash`. */
  slashKind: SlashKind = 'high';
  /** Which way the current flash step travels. */
  dashDir: 1 | -1 = 1;
  /** While parrying: this parry has caught a blade. */
  parried = false;
  /** While parrying: the height being guarded. */
  guardKind: SlashKind = 'high';

  /** State at the previous sim step; rendering blends from it to the current one. */
  private prevX: number;
  private prevY: number;
  private prevActionMs = 0;

  private dashFromX = 0;
  private dashCooldownMs = 0;
  /** The one mid-air flash step is spent until the next landing. */
  private airDashUsed = false;
  /** While slashing: how far the lunge has carried so far, and whether the blade has already met something. */
  private lunged = 0;
  private slashSpent = false;
  /** While parrying: the guard has already been moved to the other height once. */
  private guardSwitched = false;
  /** While slashing: how long the wind-up has been held back so far. */
  private chargedMs = 0;
  /** While staggered: a flash step may cut it short. */
  private escapable = false;
  /** When the current parry or stagger ends. */
  private releaseMs = 0;
  /** The latest press that could not be acted on yet. */
  private buffered: Buffered | null = null;

  constructor(x: number, facing: 1 | -1) {
    this.x = this.prevX = x;
    this.y = this.prevY = CONFIG.arena.groundY;
    this.facing = facing;
  }

  /** Put the fighter back on its mark for a new round. */
  reset(x: number, facing: 1 | -1): void {
    this.x = this.prevX = x;
    this.y = this.prevY = CONFIG.arena.groundY;
    this.vx = this.vy = 0;
    this.facing = facing;
    this.grounded = true;
    this.begin('free');
    this.dashCooldownMs = 0;
    this.airDashUsed = false;
    this.buffered = null;
  }

  /** Advance one fixed sim step of `stepMs` milliseconds. `foe` is who this fighter squares up to. */
  step(intent: Intent, stepMs: number, foe: Fighter | null): void {
    const dt = stepMs / 1000;
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevActionMs = this.actionMs;
    this.dashCooldownMs = Math.max(0, this.dashCooldownMs - stepMs);

    if (this.action === 'dead') {
      this.actionMs += stepMs;
      this.slide(dt);
      this.fall(dt);
      this.stayInArena();
      return;
    }

    this.remember(intent, stepMs);
    const squaredUp = foe !== null && foe.action !== 'dead';
    if (this.action === 'free') {
      // Always face a living opponent; turn freely once there is no one to face.
      const gap = squaredUp ? Math.abs(foe.x - this.x) : 0;
      const toFoe = squaredUp && foe.x > this.x ? 1 : -1;
      // Beyond the distance a round starts at, walking away means turning your back and going.
      const walksOff = squaredUp && gap > CONFIG.round.startGap && intent.moveX !== 0 && intent.moveX !== toFoe;
      if (walksOff || (!squaredUp && intent.moveX !== 0)) this.facing = intent.moveX > 0 ? 1 : -1;
      else if (squaredUp && gap > 1) this.facing = toFoe;
      this.actOnBuffer(squaredUp);
    }

    // Reeling from a parried slash: no guard, no blade — but a flash step still gets out.
    if (
      this.action === 'stagger' &&
      this.escapable &&
      this.actionMs >= CONFIG.parry.escapeAfterMs &&
      this.buffered?.what === 'dash'
    ) {
      this.actOnBuffer(squaredUp);
    }

    // A parry that caught nothing leaves no guard and no blade — but, again, a flash step still gets out.
    if (this.action === 'parry' && !this.parried && this.parryPhase === 'recovery' && this.buffered?.what === 'dash') {
      this.actOnBuffer(squaredUp);
    }

    // A guard that is up can be moved to the other height at once, without starting the parry over:
    // the low-guard key drops a high guard, the parry key raises a low one. Moving it starts the
    // guard's time over — but only once per parry, so it cannot be waggled to keep it up for ever.
    if (this.action === 'parry' && !this.parried && !this.guardSwitched) {
      const to = this.guardKind === 'high' ? (intent.switchGuard ? 'low' : null) : intent.parry === 'high' ? 'high' : null;
      if (to) {
        this.guardKind = to;
        this.guardSwitched = true;
        this.actionMs = this.prevActionMs = CONFIG.parry.startupMs;
        this.buffered = null; // the same press also asked for a fresh parry: this was it
      }
    }

    // A parry does not root the feet: a jump goes off with the guard still up.
    // (Pressed on the same step as the parry, the jump is read straight from the keys:
    // only one press is ever kept waiting, and that one was the parry.)
    const jumpAsked = intent.jump || this.buffered?.what === 'jump';
    if (this.action === 'parry' && jumpAsked && this.grounded) {
      this.vy = -CONFIG.fighter.jumpSpeed;
      this.grounded = false;
      if (this.buffered?.what === 'jump') this.buffered = null;
    }

    switch (this.action) {
      case 'free':
        this.stepFree(intent, dt);
        break;
      case 'dash':
        this.stepDash(stepMs);
        break;
      case 'slash':
        this.stepSlash(stepMs, intent.hold === 'both' || intent.hold === this.slashKind);
        break;
      case 'parry':
      case 'stagger':
        this.actionMs += stepMs;
        this.slide(dt);
        this.fall(dt);
        if (this.actionMs >= this.releaseMs) this.begin('free');
        break;
    }
    this.stayInArena();
  }

  // --- What the duel needs to know -------------------------------------------

  /** Which part of a slash this is, or null when not slashing. */
  get slashPhase(): SlashPhase | null {
    if (this.action !== 'slash') return null;
    const { startupMs, activeMs } = CONFIG.attacks[this.slashKind];
    // (The tolerance keeps float error from moving a step across a boundary.)
    if (this.actionMs <= startupMs + 1e-6) return 'startup';
    return this.actionMs <= startupMs + activeMs + 1e-6 ? 'active' : 'recovery';
  }

  /** Which part of a parry this is, or null when not parrying. The guard is up only while `active`. */
  get parryPhase(): ParryPhase | null {
    if (this.action !== 'parry') return null;
    const { startupMs, windowMs } = CONFIG.parry;
    if (this.parried) return 'recovery';
    if (this.actionMs < startupMs - 1e-6) return 'startup';
    return this.actionMs <= startupMs + windowMs + 1e-6 ? 'active' : 'recovery';
  }

  /**
   * Where the blade has been during the latest step: positions along its swing,
   * oldest first, close enough together that nothing fits between them. Null
   * unless the blade was cutting during the step.
   */
  bladeSweep(): Segment[] | null {
    if (this.action !== 'slash' || this.slashSpent) return null;
    const { startupMs, activeMs } = CONFIG.attacks[this.slashKind];
    const from = Math.max(this.prevActionMs, startupMs);
    const to = Math.min(this.actionMs, startupMs + activeMs);
    if (to < from || this.actionMs === this.prevActionMs) return null; // not cutting, or held wound up

    const stepSpan = this.actionMs - this.prevActionMs || 1;
    const samples = CONFIG.blade.sweepSamples;
    const sweep: Segment[] = [];
    for (let i = 0; i <= samples; i++) {
      const ms = from + ((to - from) * i) / samples;
      const t = (ms - this.prevActionMs) / stepSpan; // how far through the step this instant is
      sweep.push(
        bladeAt(
          this.slashKind,
          (ms - startupMs) / activeMs,
          this.prevX + (this.x - this.prevX) * t,
          this.prevY + (this.y - this.prevY) * t,
          this.facing,
        ),
      );
    }
    return sweep;
  }

  /** The body a blade has to reach, or null while nothing can touch this fighter. */
  hurtBox(): Box | null {
    if (this.action === 'dead') return null;
    if (this.action === 'dash' && this.actionMs <= CONFIG.dash.invulnerableMs) return null;
    const { width, height } = CONFIG.fighter;
    return { left: this.x - width / 2, right: this.x + width / 2, top: this.y - height, bottom: this.y };
  }

  /** Does this fighter's guard stop `attacker`'s blade right now? Only while it is up, at the slash's height, facing the blade. */
  guards(attacker: Fighter): boolean {
    return (
      this.parryPhase === 'active' &&
      this.guardKind === attacker.slashKind &&
      (attacker.x - this.x) * this.facing >= 0
    );
  }

  /** The current slash has met something — a body or a blade — and cannot connect again. */
  spendSlash(): void {
    this.slashSpent = true;
  }

  /** This fighter's parry caught a blade: it is free again almost at once. */
  catchBlade(): void {
    this.parried = true;
    this.releaseMs = this.actionMs + CONFIG.parry.successRecoveryMs;
  }

  /**
   * Thrown back and unable to act for `ms`. `awayFrom` is the X the shove comes from.
   * An `escapable` stagger can be cut short by a flash step (nothing else).
   */
  stagger(ms: number, pushback: number, awayFrom: number, escapable = false): void {
    this.begin('stagger');
    this.escapable = escapable;
    this.releaseMs = ms;
    this.vx = (this.x >= awayFrom ? 1 : -1) * pushback;
  }

  /** Cut down. `blowDir` is the way the killing blow was travelling. */
  die(blowDir: 1 | -1): void {
    this.begin('dead');
    this.vx = blowDir * CONFIG.death.knockback;
  }

  // --- Rendering -------------------------------------------------------------

  /** World position for a rendered frame; `alpha` (0..1) is how far it is from the previous sim step to the latest. */
  renderX(alpha: number): number {
    return this.prevX + (this.x - this.prevX) * alpha;
  }

  renderY(alpha: number): number {
    return this.prevY + (this.y - this.prevY) * alpha;
  }

  renderActionMs(alpha: number): number {
    return this.prevActionMs + (this.actionMs - this.prevActionMs) * alpha;
  }

  // --- Inside ----------------------------------------------------------------

  private begin(action: Action): void {
    this.action = action;
    this.actionMs = this.prevActionMs = 0;
    this.parried = false;
    this.escapable = false;
    this.guardSwitched = false;
    this.chargedMs = 0;
    this.slashSpent = false;
    this.lunged = 0;
  }

  /** Keep the latest press for a moment, so one made just before the fighter is free still counts. */
  private remember(intent: Intent, stepMs: number): void {
    if (this.buffered) {
      this.buffered.ageMs += stepMs;
      if (this.buffered.ageMs > CONFIG.fighter.inputBufferMs) this.buffered = null;
    }
    const press = (what: Buffered['what'], kind: SlashKind = 'high', dir: 1 | -1 = 1) => {
      this.buffered = { what, kind, dir, ageMs: 0 };
    };
    if (intent.slash) press('slash', intent.slash);
    else if (intent.parry) press('parry', intent.parry);
    else if (intent.dash !== 0) press('dash', 'high', intent.dash > 0 ? 1 : -1);
    else if (intent.jump) press('jump');
  }

  private actOnBuffer(squaredUp: boolean): void {
    const order = this.buffered;
    if (!order) return;
    switch (order.what) {
      case 'slash':
        this.begin('slash');
        this.slashKind = order.kind;
        break;
      case 'parry':
        this.begin('parry');
        this.guardKind = order.kind;
        this.releaseMs = CONFIG.parry.startupMs + CONFIG.parry.windowMs + CONFIG.parry.recoveryMs;
        break;
      case 'dash':
        if (!this.canDash()) return; // stays buffered: it may come off cooldown in time
        this.begin('dash');
        this.dashDir = order.dir;
        if (!squaredUp) this.facing = order.dir;
        this.dashFromX = this.x;
        this.dashCooldownMs = CONFIG.dash.cooldownMs;
        if (!this.grounded) this.airDashUsed = true;
        break;
      case 'jump':
        if (!this.grounded) return; // stays buffered: a press just before landing jumps on landing
        this.vy = -CONFIG.fighter.jumpSpeed;
        this.grounded = false;
        break;
    }
    this.buffered = null;
  }

  private canDash(): boolean {
    if (this.dashCooldownMs > 0) return false;
    return this.grounded || (CONFIG.dash.allowInAir && !this.airDashUsed);
  }

  /** Walking, jumping, falling: everything the player steers directly. */
  private stepFree(intent: Intent, dt: number): void {
    const { fighter } = CONFIG;
    const wanted = intent.moveX * fighter.walkSpeed;
    const maxChange = (this.grounded ? fighter.groundAccel : fighter.airAccel) * dt;
    this.vx += clamp(wanted - this.vx, -maxChange, maxChange);
    this.x += this.vx * dt;
    this.fall(dt);
  }

  /** A flash step follows a fixed curve: a hard launch that glides to a stop. */
  private stepDash(stepMs: number): void {
    const { dash } = CONFIG;
    this.actionMs += stepMs;
    const t = Math.min(1, this.actionMs / dash.durationMs);
    const travelled = dash.distance * (1 - Math.pow(1 - t, dash.easePower));
    const nextX = this.dashFromX + this.dashDir * travelled;

    this.vx = (nextX - this.x) / (stepMs / 1000);
    this.x = nextX;
    this.vy = 0; // in mid-air the fighter hovers until the step is over
    if (t >= 1) this.begin('free');
  }

  private stepSlash(stepMs: number, held: boolean): void {
    const dt = stepMs / 1000;
    const attack = CONFIG.attacks[this.slashKind];
    // With the key still down at the end of the wind-up, the blade waits there, coiled, until it is let go.
    const woundUp = this.actionMs <= attack.startupMs + 1e-6 && this.actionMs + stepMs > attack.startupMs + 1e-6;
    if (woundUp && held && this.chargedMs < CONFIG.charge.maxMs) this.chargedMs += stepMs;
    else this.actionMs += stepMs;

    if (this.grounded) {
      // Step in behind the blade: slowly through the wind-up, hard as it comes round.
      const through = Math.min(1, this.actionMs / (attack.startupMs + attack.activeMs));
      const target = attack.lunge * through * through;
      this.x += this.facing * (target - this.lunged);
      this.vx = (this.facing * (target - this.lunged)) / dt;
      this.lunged = target;
    } else {
      this.x += this.vx * dt; // a slash in mid-air rides the jump it was thrown from
    }
    this.fall(dt);

    if (this.actionMs >= attack.startupMs + attack.activeMs + attack.recoveryMs) this.begin('free');
  }

  /** Carry on with whatever speed the fighter has, bleeding it off on the ground. */
  private slide(dt: number): void {
    if (this.grounded) {
      const loss = CONFIG.fighter.knockbackDecel * dt;
      this.vx = Math.abs(this.vx) <= loss ? 0 : this.vx - Math.sign(this.vx) * loss;
    }
    this.x += this.vx * dt;
  }

  private fall(dt: number): void {
    if (this.grounded) return;
    const { fighter, arena } = CONFIG;
    // Exact for constant gravity, so the arc is the same parabola at any step size.
    this.y += this.vy * dt + 0.5 * fighter.gravity * dt * dt;
    this.vy += fighter.gravity * dt;
    // (The tolerance absorbs float error on the step that touches down.)
    if (this.vy > 0 && this.y >= arena.groundY - 1e-6) {
      this.y = arena.groundY;
      this.vy = 0;
      this.grounded = true;
      this.airDashUsed = false;
    }
  }

  /** Keep inside the arena walls. Returns true if a wall stopped the fighter. */
  stayInArena(): boolean {
    const { fighter, arena } = CONFIG;
    const half = fighter.width / 2;
    const minX = arena.wallInset + half;
    const maxX = arena.width - arena.wallInset - half;
    if (this.x >= minX && this.x <= maxX) return false;
    this.x = clamp(this.x, minX, maxX);
    this.vx = 0;
    if (this.action === 'dash') this.begin('free');
    return true;
  }
}

/** Which way the blade points `progress` (0..1) through a slash's strike, and where its lead hand is, facing right. */
function bladePose(kind: SlashKind, progress: number) {
  const { from, to } = CONFIG.attacks[kind].blade;
  const c = clamp(progress, 0, 1);
  // The blade is already moving when the strike starts, and still accelerating.
  const eased = 0.35 * c + 0.65 * c * c;
  const mix = (a: number, b: number) => a + (b - a) * eased;
  const pitch = mix(from.pitch, to.pitch);
  const yaw = mix(from.yaw, to.yaw);
  const level = Math.cos(pitch);
  return {
    handX: mix(from.x, to.x),
    handY: mix(from.y, to.y),
    axisX: level * Math.cos(yaw),
    axisY: Math.sin(pitch) - CONFIG.blade.depthDip * level * Math.sin(yaw),
  };
}

/** The blade `progress` through a strike, for a fighter whose feet are at (x, y). */
function bladeAt(kind: SlashKind, progress: number, x: number, y: number, facing: 1 | -1): Segment {
  const { length, guardOffset } = CONFIG.blade;
  const { handX, handY, axisX, axisY } = bladePose(kind, progress);
  return {
    ax: x + facing * (handX + guardOffset * axisX),
    ay: y - (handY + guardOffset * axisY),
    bx: x + facing * (handX + (guardOffset + length) * axisX),
    by: y - (handY + (guardOffset + length) * axisY),
  };
}

/** How far ahead of the attacker's feet the blade tip ends a slash (lunge not included). */
export function bladeReach(kind: SlashKind): number {
  const { handX, axisX } = bladePose(kind, 1);
  return handX + (CONFIG.blade.guardOffset + CONFIG.blade.length) * axisX;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
