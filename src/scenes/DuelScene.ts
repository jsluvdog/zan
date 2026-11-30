import * as Phaser from 'phaser';
import { audio } from '../audio';
import { CONFIG } from '../config';
import { AiControls } from '../game/AiControls';
import { CameraRig } from '../game/CameraRig';
import { adjust, dev, difficultyLevel, showReadout, toggleDrill } from '../game/dev';
import { Duel, type DuelEvent } from '../game/Duel';
import { Particles } from '../game/effects/Particles';
import { KeyboardControls, type Controls } from '../game/KeyboardControls';
import { headgearFor, session } from '../game/session';
import { buildStage } from '../game/stage';
import { FighterView } from '../game/view/FighterView';
import type { Fighter } from '../game/Fighter';
import type { Headgear } from '../game/view/SamuraiRig';

/** What an enemy may wear; the headband is the player's alone. */
const ENEMY_HEADGEAR: readonly Headgear[] = ['kasa', 'topknot', 'ponytail'];

/** One duel: the player on the left, a computer-controlled enemy on the right. */
export class DuelScene extends Phaser.Scene {
  private duel!: Duel;
  /** Controls and views are in the same order as the duel's fighters: the player, then each enemy. */
  private controls!: Controls[];
  private views!: FighterView[];
  private rig!: CameraRig;
  private particles!: Particles;
  private readonly rng = new Phaser.Math.RandomDataGenerator();

  /**
   * Game time the simulation still owes, ms. Steps run until it is paid off,
   * so afterwards it is ≤ 0: the latest sim state is at, or slightly ahead of,
   * the present.
   */
  private simDebt = 0;
  /** Real time since the killing blow, or -1 while the round is live. */
  private sinceKillMs = -1;
  /** The fade to the next round has begun. */
  private leaving = false;
  private restartAsked = false;
  /** Two-player mode: the opponent is a second person, not the computer. */
  private versus = false;
  /** Sound bookkeeping: what each fighter was doing at the previous step (read only; never feeds back into the sim). */
  private heard: Array<{ grounded: boolean; action: string; stride: number; phase: string | null }> = [];
  private bodyFallInMs = -1;

  constructor() {
    super('duel');
  }

  create(): void {
    this.simDebt = 0;
    this.sinceKillMs = -1;
    this.leaving = false;
    this.restartAsked = false;
    this.bodyFallInMs = -1;
    audio.setAmbience(true);
    audio.play('roundStart');

    buildStage(this);
    this.buildPhysicsGround();
    // Two-player: one opponent, on the same keyboard. Single: the computer's enemies.
    this.versus = session.mode === 'versus';
    this.duel = new Duel(this.versus ? 1 : dev.enemies);
    const { player, enemies } = this.duel;
    this.heard = this.duel.fighters.map((f) => ({ grounded: f.grounded, action: f.action, stride: 0, phase: null }));
    this.views = [
      new FighterView(this, 'fighter-player', player, headgearFor(0)),
      ...enemies.map((enemy, i) => new FighterView(this, `fighter-enemy-${i}`, enemy, this.enemyHeadgear())),
    ];
    this.controls = [
      new KeyboardControls(this, CONFIG.keys.p1),
      ...enemies.map((enemy) => (this.versus ? new KeyboardControls(this, CONFIG.keys.p2) : this.newEnemyMind(enemy))),
    ];
    this.input.keyboard!.addKey(CONFIG.keys.back).on('down', () => this.scene.start('title'));
    this.particles = new Particles(this, this.rng);
    this.rig = new CameraRig(this.cameras.main, this.focusX(1));
    this.input.keyboard!.addKey(CONFIG.keys.restart).on('down', () => (this.restartAsked = true));
    if (import.meta.env.DEV && !this.versus) this.bindDevKeys();
    this.cameras.main.fadeIn(CONFIG.round.fadeMs);
  }

  update(_time: number, delta: number): void {
    const { stepMs, maxFrameMs } = CONFIG.sim;
    const frameMs = Math.min(delta, maxFrameMs);

    if (this.restartAsked) {
      this.scene.restart();
      return;
    }

    const gameMs = frameMs;
    if (this.sinceKillMs >= 0) this.sinceKillMs += frameMs;

    // Simulate in fixed steps, so timing is identical at any refresh rate…
    this.simDebt += gameMs;
    while (this.simDebt > 0) {
      this.simDebt -= stepMs;
      this.step(stepMs);
    }

    // …then draw the present, which lies between the last two steps. When the
    // display runs at the sim rate this is exactly the latest step (alpha = 1),
    // so nothing is drawn a step late.
    const alpha = Math.min(1, 1 + this.simDebt / stepMs);
    this.rig.follow(this.focusX(alpha), frameMs / 1000);
    this.duel.fighters.forEach((fighter, i) => this.views[i].draw(fighter, alpha, this.rig, gameMs));
    this.particles.draw(alpha);

    if (this.sinceKillMs >= CONFIG.round.resetDelayMs && !this.leaving) this.leaveRound();
  }

  private step(stepMs: number): void {
    this.duel.step(this.controls.map((controls) => controls.sample()), stepMs);
    this.particles.step(stepMs);
    this.listen(stepMs);
    for (const event of this.duel.events) this.react(event);

    // Ragdolls move on the same fixed step as everything else.
    for (const view of this.views) view.beforePhysics();
    this.matter.world.step(stepMs);
    for (const view of this.views) view.afterPhysics();
  }

  /** Footsteps, jumps, landings, whooshes and the falling body, read off the fighters' state. */
  private listen(stepMs: number): void {
    this.duel.fighters.forEach((f: Fighter, i) => {
      const prev = this.heard[i];
      if (f.action !== 'dead') {
        if (prev.grounded && !f.grounded && f.vy < 0 && f.action !== 'dash') audio.play('jump');
        if (!prev.grounded && f.grounded) audio.play('land');
        // A slash sounds twice: the blade lifting, then the cut coming down.
        const whoosh = f.slashKind === 'high' ? 'whooshHigh' : 'whooshLow';
        if (f.action === 'slash' && prev.action !== 'slash') audio.play(whoosh, 0.6);
        if (f.slashPhase === 'active' && prev.phase !== 'active') audio.play(whoosh);
        if (f.action === 'dash' && prev.action !== 'dash') audio.play('whooshHigh', 0.5);
        if (f.action === 'free' && f.grounded && f.vx !== 0) {
          prev.stride += Math.abs(f.vx) * (stepMs / 1000);
          if (prev.stride >= CONFIG.audio.stepStridePx) {
            prev.stride = 0;
            audio.play('footstep', i === 0 ? 1 : 0.7);
          }
        } else prev.stride = 0;
      }
      prev.grounded = f.grounded;
      prev.action = f.action;
      prev.phase = f.slashPhase;
    });
    if (this.bodyFallInMs >= 0 && (this.bodyFallInMs -= stepMs) < 0) audio.play('bodyFall');
  }

  /** What ragdolls land on and are kept in by: the ground and the ends of the arena. */
  private buildPhysicsGround(): void {
    const { arena, view } = CONFIG;
    const solid = { isStatic: true, friction: 1 };
    const thick = 80;
    this.matter.add.rectangle(arena.width / 2, arena.groundY + thick / 2, arena.width + thick * 2, thick, solid);
    this.matter.add.rectangle(-thick / 2, arena.groundY - view.height, thick, view.height * 4, solid);
    this.matter.add.rectangle(arena.width + thick / 2, arena.groundY - view.height, thick, view.height * 4, solid);
  }

  /** Everything the screen does when blades meet something. */
  private react(event: DuelEvent): void {
    if (event.type === 'kill') {
      const dir = event.attacker.facing;
      // The body becomes a ragdoll, cut where the blade touched it; blood comes from the cut.
      const view = this.views[this.duel.fighters.indexOf(event.victim)];
      const ragdoll = view.cutDown(event.victim, { x: event.x, y: event.y }, dir);
      this.particles.blood(ragdoll.cut.x, ragdoll.cut.y, dir);
      audio.play('fleshCut');
      audio.play('bloodSpray');
      if (ragdoll.severedName !== 'chest') audio.play('sever');
      this.bodyFallInMs = CONFIG.audio.bodyFallDelayMs;
      for (const stump of ragdoll.stumps) this.particles.bleed(stump, dir);
      this.particles.flash(event.x, event.y, 13, 90);
      // The round ends when the player falls, or the last enemy does.
      if (this.duel.over && this.sinceKillMs < 0) {
        audio.play('roundEnd');
        this.sinceKillMs = 0;
      }
    } else {
      audio.play('clash');
      this.particles.sparks(event.x, event.y);
      this.particles.flash(event.x, event.y, 17, 100);
    }
  }

  /** The camera frames the point midway between the player and the nearest enemy. */
  private focusX(alpha: number): number {
    return (this.duel.player.renderX(alpha) + this.duel.nearestEnemy().renderX(alpha)) / 2;
  }

  /** A computer enemy is a stranger each time; the second player wears what they chose. */
  private enemyHeadgear(): Headgear {
    return this.versus ? headgearFor(1) : this.rng.pick([...ENEMY_HEADGEAR]);
  }

  private newEnemyMind(enemy: Fighter): AiControls {
    return new AiControls(enemy, this.duel.player, this.rng, difficultyLevel());
  }

  /** Creator-only: keys that change the number of enemies and how hard they fight, and a readout of both. */
  private bindDevKeys(): void {
    const keys = CONFIG.keys.dev;
    const bind = (key: string, what: 'enemies' | 'difficulty', by: number) => {
      this.input.keyboard!.addKey(key).on('down', () => {
        if (!adjust(what, by)) return;
        showReadout();
        this.restartAsked = true; // the new setting takes effect in a fresh duel
      });
    };
    bind(keys.fewerEnemies, 'enemies', -1);
    bind(keys.moreEnemies, 'enemies', 1);
    bind(keys.easier, 'difficulty', -1);
    bind(keys.harder, 'difficulty', 1);
    this.input.keyboard!.addKey(keys.drill).on('down', () => {
      toggleDrill();
      showReadout();
    });
    showReadout();
  }

  private leaveRound(): void {
    const camera = this.cameras.main;
    this.leaving = true;
    camera.fadeOut(CONFIG.round.fadeMs);
    camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.nextRound();
      camera.fadeIn(CONFIG.round.fadeMs);
    });
  }

  /** Both fighters back on their marks; the enemy is someone new. */
  private nextRound(): void {
    const { player, enemies } = this.duel;
    this.duel.reset();
    this.views[0].reset(player);
    enemies.forEach((enemy, i) => {
      this.views[i + 1].reset(enemy, this.enemyHeadgear());
      if (!this.versus) this.controls[i + 1] = this.newEnemyMind(enemy);
    });
    this.particles.settle();
    this.rig.cutTo(this.focusX(1));
    this.simDebt = 0;
    this.sinceKillMs = -1;
    this.leaving = false;
    this.heard.forEach((h, i) => Object.assign(h, { grounded: this.duel.fighters[i].grounded, action: 'free', stride: 0, phase: null }));
    this.bodyFallInMs = -1;
    audio.play('roundStart');
  }
}
