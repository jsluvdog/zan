import * as Phaser from 'phaser';
import { CONFIG, type KeyBindings, type SlashKind } from '../config';
import type { Intent } from './Fighter';

/** Anything that can decide what a fighter does on each sim step: a keyboard, the AI. */
export interface Controls {
  /** Called exactly once per sim step. */
  sample(): Intent;
}

/** Turns one player's keys into the intent a fighter acts on each sim step. */
export class KeyboardControls implements Controls {
  private readonly left: Phaser.Input.Keyboard.Key;
  private readonly right: Phaser.Input.Keyboard.Key;
  private readonly high: Phaser.Input.Keyboard.Key;
  private readonly low: Phaser.Input.Keyboard.Key;

  // Presses are latched the moment the key goes down and handed over at the next step,
  // so even a tap shorter than a frame is never missed.
  private jump = false;
  private parry = false;
  private slash: SlashKind | null = null;
  private dash = 0;
  private switchGuard = false;

  /** The most recent direction tap, kept to recognise the second tap of a double-tap. */
  private lastTapDir = 0;
  private lastTapTime = 0;

  constructor(scene: Phaser.Scene, bindings: KeyBindings) {
    const keyboard = scene.input.keyboard!;
    const onPress = (name: string, pressed: (key: Phaser.Input.Keyboard.Key) => void) => {
      const key = keyboard.addKey(name);
      key.on('down', () => pressed(key));
      return key;
    };

    this.left = onPress(bindings.left, (key) => this.tapped(-1, key.timeDown));
    this.right = onPress(bindings.right, (key) => this.tapped(1, key.timeDown));
    // The down key is the low parry — and, pressed while a high guard is up, drops that guard to low.
    onPress(bindings.down, () => (this.switchGuard = true));
    onPress(bindings.jump, () => (this.jump = true));
    this.high = onPress(bindings.high, () => (this.slash = 'high'));
    this.low = onPress(bindings.low, () => (this.slash = 'low'));
    onPress(bindings.parry, () => (this.parry = true));
  }

  sample(): Intent {
    const intent: Intent = {
      moveX: (this.right.isDown ? 1 : 0) - (this.left.isDown ? 1 : 0),
      jump: this.jump,
      dash: this.dash,
      slash: this.slash,
      // One key for each guard: the parry key guards high, the down key guards low.
      parry: this.parry ? 'high' : this.switchGuard ? 'low' : null,
      // A slash key kept down holds that slash wound up; letting go lets it fly.
      hold: this.high.isDown && this.low.isDown ? 'both' : this.high.isDown ? 'high' : this.low.isDown ? 'low' : null,
      switchGuard: this.switchGuard,
    };
    this.switchGuard = false;
    this.jump = this.parry = false;
    this.slash = null;
    this.dash = 0;
    return intent;
  }

  /** A direction key went down at `time`: two quick taps the same way ask for a flash step. */
  private tapped(dir: number, time: number): void {
    // Measured between the key events themselves, so the window is the same at any frame rate.
    const isSecondTap = this.lastTapDir === dir && time - this.lastTapTime <= CONFIG.dash.doubleTapMs;
    if (isSecondTap) this.dash = dir;
    // A completed double-tap starts over; a third tap must not fire again on its own.
    this.lastTapDir = isSecondTap ? 0 : dir;
    this.lastTapTime = time;
  }
}
