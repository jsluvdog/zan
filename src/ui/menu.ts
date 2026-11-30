import { CONFIG } from '../config';
import { SAMURAI, session, SWORDS, type Mode } from '../game/session';
import { MENU_CSS } from './menuStyle';

/**
 * The menus, as HTML laid over the game picture: text this small is only
 * legible when the browser sets it, not when it is drawn at 320×180.
 * One menu shows at a time; each takes the keyboard while it is up.
 */

let root: HTMLElement | null = null;
/** Undoes whatever the menu on screen set up (key handling, resize tracking). */
let dismiss: (() => void) | null = null;

/** Put `html` up, sized and placed exactly over the game canvas. */
function open(canvas: HTMLCanvasElement, html: string, onKey: (code: string) => void): HTMLElement {
  hideMenu();
  if (!root) {
    const style = document.createElement('style');
    style.textContent = MENU_CSS;
    document.head.appendChild(style);
    root = document.createElement('div');
    root.id = 'zhan-menu';
    document.body.appendChild(root);
  }
  const box = root;
  box.innerHTML = html;
  box.classList.add('on');

  const fit = () => {
    const rect = canvas.getBoundingClientRect();
    box.style.left = `${rect.left}px`;
    box.style.top = `${rect.top}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    box.style.setProperty('--u', `${rect.width / CONFIG.view.width}px`);
  };
  fit();
  const watch = window.setInterval(fit, 250); // the canvas is re-fitted by the game, not by us
  const key = (event: KeyboardEvent) => {
    if (!event.repeat) onKey(event.code);
  };
  window.addEventListener('resize', fit);
  window.addEventListener('keydown', key);
  dismiss = () => {
    window.clearInterval(watch);
    window.removeEventListener('resize', fit);
    window.removeEventListener('keydown', key);
  };
  return box;
}

export function hideMenu(): void {
  dismiss?.();
  dismiss = null;
  if (root) {
    root.classList.remove('on');
    root.innerHTML = '';
  }
}

const MODES: ReadonlyArray<{ mode: Mode; no: string; name: string; note: string }> = [
  { mode: 'single', no: '壹', name: '單人', note: '對戰電腦・劇情篇籌備中' },
  { mode: 'versus', no: '貳', name: '雙人', note: '同屏對決・連線籌備中' },
];

/** The opening poster: pick single or two-player. */
export function showTitle(canvas: HTMLCanvasElement, onPick: (mode: Mode) => void): void {
  let chosen = Math.max(0, MODES.findIndex((entry) => entry.mode === session.mode));
  const pick = () => onPick(MODES[chosen].mode);

  const box = open(
    canvas,
    `<div class="zm-title">
      <div class="zm-abs zm-sun"></div>
      <div class="zm-abs zm-head">昭和劍戟活劇</div>
      <div class="zm-abs zm-tag2 zm-v">總天然色・全一卷</div>
      <div class="zm-abs zm-logo">斬</div>
      <div class="zm-abs zm-tag zm-v">一刀必殺　武士決鬥繪卷</div>
      <div class="zm-abs zm-seal">必殺<br>一閃</div>
      <div class="zm-abs zm-modes">${MODES.map(
        (entry, i) =>
          `<div class="zm-mode" data-i="${i}"><span class="zm-no">${entry.no}</span><b class="zm-v">${entry.name}</b><i class="zm-v">${entry.note}</i></div>`,
      ).join('')}</div>
      <div class="zm-abs zm-hint">A・D／←・→　選擇　　J／Enter　決定</div>
      <div class="zm-frame"></div>
    </div>`,
    (code) => {
      if (code === 'KeyA' || code === 'KeyD' || code === 'ArrowLeft' || code === 'ArrowRight') {
        chosen = 1 - chosen;
        paint();
      } else if (code === 'KeyJ' || code === 'Enter' || code === 'Space') pick();
    },
  );
  const banners = [...box.querySelectorAll<HTMLElement>('.zm-mode')];
  const paint = () => banners.forEach((banner, i) => banner.classList.toggle('sel', i === chosen));
  banners.forEach((banner, i) => {
    banner.addEventListener('mouseenter', () => {
      chosen = i;
      paint();
    });
    banner.addEventListener('click', () => {
      chosen = i;
      pick();
    });
  });
  paint();
}

/** Keys each player uses on the select screen. */
const PICK_KEYS = [
  { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', ok: 'KeyJ', help: 'W・S 選項 A・D 更換 J 準備' },
  { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ok: 'Comma', help: '↑・↓ 選項 ←・→ 更換 , 準備' },
] as const;

const ROWS = [
  { label: '武士', field: 'samurai', list: SAMURAI },
  { label: '佩刀', field: 'sword', list: SWORDS },
] as const;

/**
 * Choose a samurai and a sword for each of `players` players. `onChange` fires whenever a
 * choice changes (the scene behind redraws its fighters); `onStart` once everyone is ready.
 */
export function showSelect(
  canvas: HTMLCanvasElement,
  players: 1 | 2,
  onChange: () => void,
  onStart: () => void,
  onBack: () => void,
): void {
  const state = [0, 1].slice(0, players).map(() => ({ row: 0, ready: false }));
  let started = false;

  const card = (p: number) => {
    const loadout = session.loadouts[p];
    const rows = ROWS.map((row, r) => {
      const item = row.list[loadout[row.field]];
      return `<div class="zm-row${state[p].row === r && !state[p].ready ? ' sel' : ''}" data-p="${p}" data-r="${r}">
          <span>${row.label}</span><em data-d="-1">◀</em><b>${item.name}</b><em data-d="1">▶</em>
        </div><div class="zm-blurb">${item.blurb}</div>`;
    }).join('');
    const who = players === 1 ? '劍客' : p === 0 ? '壹之太刀' : '貳之太刀';
    return `<div class="zm-abs zm-card p${p + 1}">
        <div class="zm-who">${who}</div>${rows}
        <div class="zm-ready${state[p].ready ? ' on' : ''}" data-p="${p}">${state[p].ready ? '準備完了' : '按下準備'}</div>
      </div>`;
  };
  const html = () =>
    `<div class="zm-select">
      <div class="zm-abs zm-bar">選定武士與佩刀</div>
      ${state.map((_, p) => card(p)).join('')}
      <div class="zm-abs zm-foot">${state.map((_, p) => (players === 2 ? `${p === 0 ? '壹' : '貳'}：` : '') + PICK_KEYS[p].help).join('　｜　')}　｜　Esc 返回</div>
    </div>`;

  const change = (p: number, by: number) => {
    if (state[p].ready) return;
    const row = ROWS[state[p].row];
    const count = row.list.length;
    session.loadouts[p][row.field] = (session.loadouts[p][row.field] + by + count) % count;
    onChange();
  };
  const toggleReady = (p: number) => {
    state[p].ready = !state[p].ready;
    if (state.every((player) => player.ready) && !started) {
      started = true;
      window.setTimeout(onStart, 350); // long enough to see the last "ready" land
    }
  };

  const box = open(canvas, html(), (code) => {
    if (started) return;
    if (code === 'Escape') return onBack();
    state.forEach((player, p) => {
      const keys = PICK_KEYS[p];
      if (code === keys.ok || (players === 1 && (code === 'Enter' || code === 'Space'))) toggleReady(p);
      else if (player.ready) return;
      else if (code === keys.up || code === keys.down) player.row = 1 - player.row;
      else if (code === keys.left) change(p, -1);
      else if (code === keys.right) change(p, 1);
    });
    box.innerHTML = html();
  });

  // Mouse: click a row to focus it, its arrows to change it, the bottom strip to ready up.
  box.addEventListener('click', (event) => {
    if (started) return;
    const target = event.target as HTMLElement;
    const ready = target.closest<HTMLElement>('.zm-ready');
    const row = target.closest<HTMLElement>('.zm-row');
    if (ready) toggleReady(Number(ready.dataset.p));
    else if (row) {
      const p = Number(row.dataset.p);
      if (!state[p].ready) state[p].row = Number(row.dataset.r);
      if (target.dataset.d) change(p, Number(target.dataset.d));
    } else return;
    box.innerHTML = html();
  });
}
