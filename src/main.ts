import * as Phaser from 'phaser';
import { audio } from './audio';
import { CONFIG } from './config';
import { DuelScene } from './scenes/DuelScene';
import { SelectScene } from './scenes/SelectScene';
import { TitleScene } from './scenes/TitleScene';

audio.init();

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: CONFIG.view.width,
  height: CONFIG.view.height,
  backgroundColor: '#000000',
  // Nearest-neighbour scaling and whole-pixel drawing: the low-res look is the art style.
  pixelArt: true,
  roundPixels: true,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  // Matter.js drives the ragdolls. The scene steps it itself, in time with the fixed sim step.
  physics: {
    default: 'matter',
    matter: { gravity: { x: 0, y: CONFIG.ragdoll.gravity }, autoUpdate: false },
  },
  audio: { noAudio: true },
  banner: false,
  // The first scene listed is the one the game opens on.
  scene: [TitleScene, SelectScene, DuelScene],
});

if (import.meta.env.DEV) {
  // Handle for poking at the running game from the browser console.
  (window as unknown as { __game: Phaser.Game }).__game = game;
}
