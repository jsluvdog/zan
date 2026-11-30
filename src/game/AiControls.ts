import * as Phaser from 'phaser';
import { CONFIG, type SlashKind } from '../config';
import { dev } from './dev';
import { bladeReach, noIntent, type Fighter, type Intent } from './Fighter';
import type { Controls } from './KeyboardControls';

type Rng = Phaser.Math.RandomDataGenerator;
type Range = readonly [number, number];

/**
 * What the enemy is up to:
 *   approach  closing the distance
 *   bait      hovering just out of reach, stepping in and out, waiting for an opening
 *   attack    committed: walking into range and slashing
 *   defend    has seen a slash coming and is about to answer it
 */
type Mode = 'approach' | 'bait' | 'attack' | 'defend';
type Answer = 'parry' | 'dodge' | 'jump' | 'nothing';

/**
 * The computer opponent: a small state machine that plays by exactly the same
 * rules as a keyboard player — it only ever returns an Intent. Each instance
 * rolls its own temperament, so every enemy fights a little differently.
 */
export class AiControls implements Controls {
  private mode: Mode = 'approach';
  /** Time before it stirs at the start of the round. */
  private idleMs: number = CONFIG.round.startDelayMs;

  // Temperament, rolled once per enemy.
  private readonly reaction: Range;
  private readonly patience: Range;
  private readonly parryChance: number;
  private readonly dodgeChance: number;
  private readonly lowChance: number;
  private readonly antiAirChance: number;
  /** Practice drill: the cut that follows its jumping parry is still owed. */
  private drillSlash = false;

  // anti-air
  /** Whether the foe's current jump has already been judged (each one is judged once). */
  private jumpSeen = false;
  /** How long until it cuts at the jumping foe, or null. */
  private antiAirInMs: number | null = null;

  // bait
  /** The distance it is currently trying to hold, and how long until it picks another. */
  private holdAt = 0;
  private shiftMs = 0;
  /** How much longer it will wait before attacking unprompted. */
  private patienceMs = 0;

  // attack
  private slashKind: SlashKind = 'high';
  /** How long it has been chasing a retreating foe. */
  private chaseMs = 0;

  // defend
  private answer: Answer = 'nothing';
  private answerInMs = 0;
  /** Whether the foe's current slash has already been noticed (each one is judged once). */
  private slashSeen = false;

  constructor(
    private readonly self: Fighter,
    private readonly foe: Fighter,
    private readonly rng: Rng,
    /** 0 (easiest) … 1 (hardest). */
    difficulty = 0.5,
  ) {
    const { ai } = CONFIG;
    // Each trait is half luck, half difficulty: harder enemies are sharper, keener and defend more, but still differ.
    const trait = () => 0.5 * rng.frac() + 0.5 * difficulty;
    const within = (range: Range, amount: number) => range[0] + (range[1] - range[0]) * amount;
    this.reaction = blend(ai.reactionMs.dull, ai.reactionMs.sharp, trait());
    this.patience = blend(ai.patienceMs.patient, ai.patienceMs.eager, trait());
    this.parryChance = within(ai.parryChance, trait());
    this.dodgeChance = within(ai.dodgeChance, trait());
    this.lowChance = roll(rng, ai.lowChance);
    this.antiAirChance = within(ai.antiAirChance, trait());
  }

  sample(): Intent {
    const { self, foe } = this;
    const { ai, sim } = CONFIG;
    const intent = noIntent();
    if (self.action === 'dead' || foe.action === 'dead') return intent;
    if (this.idleMs > 0) {
      this.idleMs -= sim.stepMs;
      return intent;
    }

    const gap = Math.abs(foe.x - self.x);
    const toward = foe.x >= self.x ? 1 : -1;

    // A slash coming this way overrides everything — if it is noticed in time.
    if (foe.action !== 'slash') this.slashSeen = false;
    else if (!this.slashSeen && foe.slashPhase !== 'recovery' && foe.facing === -toward && gap < threatRange(foe.slashKind)) {
      this.slashSeen = true;
      this.planAnswer();
    }

    // A foe jumping in is judged once per jump: it may decide to cut them out of the air.
    if (foe.grounded) {
      this.jumpSeen = false;
      this.antiAirInMs = null;
    } else if (!this.jumpSeen && foe.vx * toward < 0 && gap < ai.antiAirRange) {
      this.jumpSeen = true;
      if (!dev.drill && this.rng.frac() < this.antiAirChance) this.antiAirInMs = roll(this.rng, this.reaction) * ai.antiAirHaste;
    }

    if (self.action !== 'free') return intent; // committed to something already

    if (dev.drill && this.drillSlash) {
      this.drillSlash = false;
      intent.slash = 'high'; // out of the jumping parry, straight into a cut
      return intent;
    }

    if (this.antiAirInMs !== null) {
      this.antiAirInMs -= sim.stepMs;
      if (this.antiAirInMs <= 0) {
        this.antiAirInMs = null;
        intent.slash = 'high'; // only the overhead cut reaches a jumper
        this.settle();
        return intent;
      }
    }

    // An opponent who cannot defend is an invitation.
    const foeOpen =
      foe.action === 'stagger' ||
      foe.slashPhase === 'recovery' ||
      foe.parryPhase === 'recovery';
    if (foeOpen && this.mode !== 'defend' && gap < ai.strikeRange + 24) this.commit();

    switch (this.mode) {
      case 'approach':
        intent.moveX = toward;
        if (gap <= ai.baitRange[1]) this.settle();
        break;

      case 'bait':
        if (gap > ai.baitRange[1] + 30) {
          this.mode = 'approach';
          break;
        }
        // Drift between distances inside the bait range: half feint, half footwork.
        this.shiftMs -= sim.stepMs;
        if (this.shiftMs <= 0) {
          this.holdAt = roll(this.rng, ai.baitRange);
          this.shiftMs = this.rng.between(350, 900);
        }
        if (gap > this.holdAt + 3) intent.moveX = toward;
        else if (gap < this.holdAt - 3) intent.moveX = -toward;

        this.patienceMs -= sim.stepMs;
        if (this.patienceMs <= 0) this.commit();
        break;

      case 'attack': {
        if (foe.parryPhase === 'startup' || foe.parryPhase === 'active') break; // never swing into a waiting parry
        // Against a helpless foe it swings from as far out as the blade will reach; otherwise it steps well in.
        if (foe.action === 'dash') {
          intent.moveX = toward; // a flash step cannot be cut: follow it, and swing once it is over
          break;
        }
        const range =
          foe.action === 'stagger' ? ai.riposteRange : foeOpen ? threatRange(this.slashKind) - 9 : ai.strikeRange;
        if (gap > range) {
          intent.moveX = toward;
          this.chaseMs += sim.stepMs;
          if (this.chaseMs > 1200) this.settle(); // they keep backing off: stop chasing
        } else {
          intent.slash = foe.grounded ? this.slashKind : 'high'; // a sweep would pass under a jump
          this.settle();
        }
        break;
      }

      case 'defend':
        if (foe.slashPhase === null || foe.slashPhase === 'recovery') {
          this.settle(); // the blade has come and gone
          break;
        }
        this.answerInMs -= sim.stepMs;
        if (this.answerInMs > 0) break;
        if (this.answer === 'parry') {
          intent.parry = foe.slashKind; // guard at the height the blade is coming in
          if (dev.drill) {
            intent.jump = true;
            this.drillSlash = true;
          }
        }
        else if (this.answer === 'dodge') intent.dash = -toward;
        else if (this.answer === 'jump') intent.jump = true;
        this.settle();
        break;
    }
    return intent;
  }

  /** Go back to hovering at range, with a fresh amount of patience. */
  private settle(): void {
    this.mode = 'bait';
    this.patienceMs = roll(this.rng, this.patience);
    this.shiftMs = 0;
    this.chaseMs = 0;
  }

  private commit(): void {
    if (dev.drill) return; // in the practice drill it never attacks first
    this.mode = 'attack';
    this.slashKind = this.rng.frac() < this.lowChance ? 'low' : 'high';
    this.chaseMs = 0;
  }

  /** Decide how to answer the slash the foe has just started, and when. */
  private planAnswer(): void {
    const { foe, rng } = this;
    const attack = CONFIG.attacks[foe.slashKind];
    if (dev.drill) {
      // Practice drill: always the same answer, always on time.
      this.answer = 'parry';
      this.answerInMs = Math.max(0, attack.startupMs - CONFIG.parry.startupMs - 30) - foe.actionMs;
      this.mode = 'defend';
      return;
    }
    const noticedAt = roll(rng, this.reaction); // ms after the slash began

    const pick = rng.frac();
    if (pick < this.parryChance) this.answer = 'parry';
    else if (pick < this.parryChance + this.dodgeChance) this.answer = 'dodge';
    else if (foe.slashKind === 'low' && pick < this.parryChance + this.dodgeChance + 0.25) this.answer = 'jump';
    else this.answer = 'nothing';

    // A parry or a jump is held back until just before the blade lands; a dodge goes at once.
    // Noticing too late simply means answering too late.
    let at = noticedAt;
    if (this.answer === 'parry') at = Math.max(at, attack.startupMs - CONFIG.parry.startupMs - rng.between(20, 90));
    if (this.answer === 'jump') at = Math.max(at, attack.startupMs - rng.between(100, 150));
    this.answerInMs = at - foe.actionMs;
    this.mode = 'defend';
  }
}

/** How far away a slash can still reach, lunge included. */
function threatRange(kind: SlashKind): number {
  return bladeReach(kind) + CONFIG.attacks[kind].lunge + CONFIG.fighter.width / 2 + 6;
}

function roll(rng: Rng, range: Range): number {
  return rng.realInRange(range[0], range[1]);
}

/** A range `amount` of the way from `from` to `to`. */
function blend(from: Range, to: Range, amount: number): Range {
  return [from[0] + (to[0] - from[0]) * amount, from[1] + (to[1] - from[1]) * amount];
}
