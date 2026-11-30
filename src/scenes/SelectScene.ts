import * as Phaser from 'phaser';
import { CONFIG } from '../config';
import { CameraRig } from '../game/CameraRig';
import { Fighter } from '../game/Fighter';
import { headgearFor, session } from '../game/session';
import { buildStage } from '../game/stage';
import { FighterView } from '../game/view/FighterView';
import { hideMenu, showSelect } from '../ui/menu';

/**
 * Choosing a samurai and a sword. The chosen fighters stand on the stage
 * behind the menu, so what is picked is what is seen.
 */
export class SelectScene extends Phaser.Scene {
  private fighters: Fighter[] = [];
  private views: FighterView[] = [];
  private rig!: CameraRig;

  constructor() {
    super('select');
  }

  create(): void {
    const players = session.mode === 'versus' ? 2 : 1;
    const middle = CONFIG.arena.width / 2;
    const half = CONFIG.round.startGap / 2;

    buildStage(this);
    this.fighters = [new Fighter(middle - half, 1)];
    if (players === 2) this.fighters.push(new Fighter(middle + half, -1));
    this.views = this.fighters.map(
      (fighter, i) => new FighterView(this, `select-fighter-${i}`, fighter, headgearFor(i as 0 | 1)),
    );
    this.rig = new CameraRig(this.cameras.main, middle);
    this.cameras.main.fadeIn(CONFIG.round.fadeMs);

    showSelect(
      this.game.canvas,
      players,
      () => this.views.forEach((view, i) => view.reset(this.fighters[i], headgearFor(i as 0 | 1))),
      () => this.scene.start('duel'),
      () => this.scene.start('title'),
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, hideMenu);
  }

  update(_time: number, delta: number): void {
    const frameMs = Math.min(delta, CONFIG.sim.maxFrameMs);
    this.rig.follow(CONFIG.arena.width / 2, frameMs / 1000);
    this.fighters.forEach((fighter, i) => this.views[i].draw(fighter, 1, this.rig, frameMs));
  }
}
