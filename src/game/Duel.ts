import { CONFIG, type SlashKind } from '../config';
import { Fighter, type Box, type Intent } from './Fighter';

/** Something that happened between two fighters during a sim step. (x, y) is where blade met its mark. */
export type DuelEvent =
  | { type: 'kill'; attacker: Fighter; victim: Fighter; kind: SlashKind; x: number; y: number }
  | { type: 'parry'; attacker: Fighter; defender: Fighter; x: number; y: number }
  | { type: 'clash'; x: number; y: number };

/**
 * The rules between the player and one or more enemies: they face each other,
 * cannot walk through one another, and a blade that reaches a body ends it.
 * Enemies never cut each other.
 */
export class Duel {
  /** The player first, then every enemy. */
  readonly fighters: Fighter[];
  /** What happened during the latest step. Replaced on every step. */
  events: DuelEvent[] = [];
  /** Blades that have touched a body and are not yet answered: each kills when its time runs out. */
  private pending: Array<{ attacker: Fighter; target: Fighter; at: Point; leftMs: number }> = [];

  constructor(enemies = 1) {
    const marks = startMarks(enemies);
    this.fighters = marks.map((x, i) => new Fighter(x, i === 0 ? 1 : -1));
  }

  get player(): Fighter {
    return this.fighters[0];
  }

  get enemies(): Fighter[] {
    return this.fighters.slice(1);
  }

  /** Stand everyone back on their marks for a new round. */
  reset(): void {
    const marks = startMarks(this.fighters.length - 1);
    this.fighters.forEach((fighter, i) => fighter.reset(marks[i], i === 0 ? 1 : -1));
    this.events = [];
    this.pending = [];
  }

  /** True once the player, or every enemy, has been cut down. */
  get over(): boolean {
    return this.player.action === 'dead' || this.enemies.every((enemy) => enemy.action === 'dead');
  }

  /** The enemy closest to the player: a living one if there is any. */
  nearestEnemy(): Fighter {
    const { player, enemies } = this;
    const living = enemies.filter((enemy) => enemy.action !== 'dead');
    const pool = living.length > 0 ? living : enemies;
    return pool.reduce((best, enemy) => (Math.abs(enemy.x - player.x) < Math.abs(best.x - player.x) ? enemy : best));
  }

  /** `intents` are in the same order as `fighters`. */
  step(intents: readonly Intent[], stepMs: number): void {
    const { player, enemies, fighters } = this;
    this.events = [];
    // The player squares up to the nearest enemy; every enemy squares up to the player.
    player.step(intents[0], stepMs, this.nearestEnemy());
    enemies.forEach((enemy, i) => enemy.step(intents[i + 1], stepMs, player));

    for (let i = 0; i < fighters.length; i++) {
      for (let j = i + 1; j < fighters.length; j++) keepApart(fighters[i], fighters[j]);
    }
    this.settle(stepMs);
    for (const enemy of enemies) {
      keepInView(player, enemy);
      this.resolveBlades(player, enemy);
    }
  }

  /** Blades already on a body: a guard raised in time still stops one; otherwise, when its time is up, it kills. */
  private settle(stepMs: number): void {
    this.pending = this.pending.filter((hit) => {
      if (hit.attacker.action === 'dead' || hit.target.action === 'dead') return false;
      if (hit.target.guards(hit.attacker)) {
        this.deflect(hit.attacker, hit.target);
        return false;
      }
      hit.leftMs -= stepMs;
      if (hit.leftMs > 0) return true;
      // (A flash step begun in time carries the body out from under the blade.)
      if (hit.target.hurtBox()) this.kill(hit.attacker, hit.target, hit.at);
      return false;
    });
  }

  private resolveBlades(a: Fighter, b: Fighter): void {
    const aReaches = contact(a, b);
    const bReaches = contact(b, a);
    if (aReaches) this.touch(a, b, aReaches);
    if (bReaches) this.touch(b, a, bReaches);
  }

  /** `attacker`'s blade has just touched `target`'s body at `at`. */
  private touch(attacker: Fighter, target: Fighter, at: Point): void {
    attacker.spendSlash();
    if (target.guards(attacker)) {
      this.deflect(attacker, target);
      return;
    }
    // Each has a blade on the other before either cut has counted: steel meets steel, and nobody dies.
    const answered = this.pending.findIndex((hit) => hit.attacker === target && hit.target === attacker);
    if (answered >= 0) {
      this.pending.splice(answered, 1);
      const middle = (attacker.x + target.x) / 2;
      attacker.stagger(CONFIG.clash.staggerMs, CONFIG.clash.pushback, middle);
      target.stagger(CONFIG.clash.staggerMs, CONFIG.clash.pushback, middle);
      this.events.push({ type: 'clash', x: middle, y: (attacker.y + target.y) / 2 - 28 });
      return;
    }
    this.pending.push({ attacker, target, at, leftMs: CONFIG.contact.damageDelayMs });
  }

  /** `target`'s guard turns `attacker`'s blade aside. */
  private deflect(attacker: Fighter, target: Fighter): void {
    target.catchBlade();
    attacker.stagger(CONFIG.parry.staggerMs, CONFIG.parry.pushback, target.x, true);
    this.events.push({ type: 'parry', attacker, defender: target, x: target.x + target.facing * 9, y: target.y - 31 });
  }

  private kill(attacker: Fighter, target: Fighter, at: Point): void {
    target.die(attacker.facing);
    this.events.push({ type: 'kill', attacker, victim: target, kind: attacker.slashKind, x: at.x, y: at.y });
  }
}

interface Point {
  x: number;
  y: number;
}

/** Two fighters on the ground cannot occupy the same spot. Jumps and flash steps pass through. */
function keepApart(a: Fighter, b: Fighter): void {
  const blocks = (f: Fighter) => f.grounded && f.action !== 'dash' && f.action !== 'dead';
  if (!blocks(a) || !blocks(b)) return;

  const side = b.x >= a.x ? 1 : -1; // which side of `a` the other fighter is on
  let overlap = CONFIG.fighter.width - Math.abs(b.x - a.x);
  if (overlap <= 0) return;
  a.x -= (side * overlap) / 2;
  b.x += (side * overlap) / 2;

  // If a wall stopped one of them, the other gives up the rest of the ground.
  const aWalled = a.stayInArena();
  const bWalled = b.stayInArena();
  overlap = CONFIG.fighter.width - Math.abs(b.x - a.x);
  if (overlap > 0) {
    if (aWalled) b.x += side * overlap;
    else if (bWalled) a.x -= side * overlap;
  }
}

/** Neither fighter can back away further than the camera can frame. */
function keepInView(a: Fighter, b: Fighter): void {
  if (a.action === 'dead' || b.action === 'dead') return;
  const excess = Math.abs(b.x - a.x) - CONFIG.arena.maxSeparation;
  if (excess <= 0) return;
  const side = b.x >= a.x ? 1 : -1;
  a.x += (side * excess) / 2;
  b.x -= (side * excess) / 2;
}

/**
 * Where `attacker`'s blade first touched `target`'s body during the latest step, or null.
 * Tested along the whole swing: the blade at each sampled instant, and the path its tip took between them.
 */
function contact(attacker: Fighter, target: Fighter): Point | null {
  const sweep = attacker.bladeSweep();
  const body = target.hurtBox();
  if (!sweep || !body) return null;
  for (let i = 0; i < sweep.length; i++) {
    const blade = sweep[i];
    const before = i > 0 ? sweep[i - 1] : null;
    const hit =
      (before && enters(before.bx, before.by, blade.bx, blade.by, body)) ??
      enters(blade.ax, blade.ay, blade.bx, blade.by, body);
    // A blade only cuts in front of its wielder: drawn back or raised over the shoulder,
    // it passes harmlessly over someone who has slipped behind.
    if (hit && (hit.x - attacker.x) * attacker.facing > 0) return hit;
  }
  return null;
}

/** Where the segment A→B first meets `box` (A itself if it starts inside), or null if it misses. */
function enters(ax: number, ay: number, bx: number, by: number, box: Box): Point | null {
  const dx = bx - ax;
  const dy = by - ay;
  let t0 = 0;
  let t1 = 1;
  // Liang–Barsky: narrow [t0, t1] to the part of the segment inside each edge in turn.
  const clip = (p: number, q: number): boolean => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  const inside =
    clip(-dx, ax - box.left) && clip(dx, box.right - ax) && clip(-dy, ay - box.top) && clip(dy, box.bottom - ay);
  return inside ? { x: ax + dx * t0, y: ay + dy * t0 } : null;
}

/** Where everyone stands when a round starts: the player, then the enemies in a row behind their front man. */
function startMarks(enemies: number): number[] {
  const middle = CONFIG.arena.width / 2;
  const half = CONFIG.round.startGap / 2;
  const marks = [middle - half];
  for (let i = 0; i < enemies; i++) marks.push(middle + half + i * CONFIG.round.enemySpacing);
  return marks;
}
