import { CONFIG } from '../config';

/**
 * The creator's own controls: how many enemies there are and how hard they
 * fight. The keys and the readout only exist in a development build
 * (`npm run dev`); a built game always runs on the defaults.
 */

const STORE_KEY = 'zhan-dev';

export const dev = {
  enemies: CONFIG.dev.enemies as number,
  difficulty: CONFIG.dev.difficulty as number,
  /** Practice drill: enemies never attack first; they answer every slash with a jumping parry, then cut back. */
  drill: false,
};

if (import.meta.env.DEV) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as Partial<typeof dev>;
    if (typeof saved.enemies === 'number') dev.enemies = clamp(saved.enemies, 1, CONFIG.dev.maxEnemies);
    if (typeof saved.difficulty === 'number') dev.difficulty = clamp(saved.difficulty, 1, CONFIG.dev.maxDifficulty);
  } catch {
    // No saved settings, or storage is unavailable: the defaults stand.
  }
}

/** Difficulty as 0 (easiest) … 1 (hardest). */
export function difficultyLevel(): number {
  return CONFIG.dev.maxDifficulty > 1 ? (dev.difficulty - 1) / (CONFIG.dev.maxDifficulty - 1) : 0.5;
}

/** Change a setting by `by`, within its limits. Returns true if it changed. */
export function adjust(what: 'enemies' | 'difficulty', by: number): boolean {
  const max = what === 'enemies' ? CONFIG.dev.maxEnemies : CONFIG.dev.maxDifficulty;
  const next = clamp(dev[what] + by, 1, max);
  if (next === dev[what]) return false;
  dev[what] = next;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ enemies: dev.enemies, difficulty: dev.difficulty }));
  } catch {
    // Not saved; it still applies until the page is reloaded.
  }
  return true;
}

/** Turn the practice drill on or off. (Not saved: it is off again after a reload.) */
export function toggleDrill(): void {
  dev.drill = !dev.drill;
}

/** Show the current settings in a corner of the page (development build only). */
export function showReadout(): void {
  if (!import.meta.env.DEV) return;
  const id = 'zhan-dev-readout';
  let box = document.getElementById(id);
  if (!box) {
    box = document.createElement('div');
    box.id = id;
    box.style.cssText =
      'position:fixed;left:8px;top:8px;z-index:10;padding:4px 8px;font:12px/1.5 monospace;' +
      'color:#d6cfc6;background:rgba(0,0,0,.55);pointer-events:none;white-space:pre';
    document.body.appendChild(box);
  }
  box.textContent =
    `[DEV] 敌人 ${dev.enemies}/${CONFIG.dev.maxEnemies}   [ 减  ] 加\n` +
    `[DEV] 难度 ${dev.difficulty}/${CONFIG.dev.maxDifficulty}   - 减  = 加\n` +
    `[DEV] 练习 ${dev.drill ? '开：敌人只会 跳+格挡→劈砍' : '关'}   \\ 切换`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}
