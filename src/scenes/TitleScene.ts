import * as Phaser from 'phaser';
import { session } from '../game/session';
import { hideMenu, showTitle } from '../ui/menu';

/** The opening poster. Picking a mode leads to the select screen. */
export class TitleScene extends Phaser.Scene {
  constructor() {
    super('title');
  }

  create(): void {
    showTitle(this.game.canvas, (mode) => {
      session.mode = mode;
      this.scene.start('select');
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, hideMenu);
  }
}
