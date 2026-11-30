/**
 * Look of the menus: a Shōwa-era film poster — aged paper, vermilion sun,
 * heavy Mincho type set vertically, ink frames and a seal. Every size is in
 * `--u`, one game pixel, so the menus scale exactly with the game picture.
 */
export const MENU_CSS = `
#zhan-menu { position: fixed; display: none; overflow: hidden; z-index: 5; user-select: none;
  --ink: #17110e; --paper: #e6d8b8; --paper2: #d6c49c; --red: #bf2a1c;
  color: var(--ink);
  font-family: "Hiragino Mincho ProN", "Songti SC", "STSong", "Noto Serif CJK SC", "SimSun", serif; }
#zhan-menu.on { display: block; }
#zhan-menu * { box-sizing: border-box; }
.zm-abs { position: absolute; }
.zm-v { writing-mode: vertical-rl; text-orientation: upright; }

/* ---- title ---- */
.zm-title { position: absolute; inset: 0;
  background:
    radial-gradient(circle at 50% 50%, transparent 55%, rgba(60, 30, 10, .35) 100%),
    radial-gradient(circle at 1px 1px, rgba(70, 40, 15, .16) 1px, transparent 1.3px) 0 0 / calc(var(--u) * 2.4) calc(var(--u) * 2.4),
    linear-gradient(var(--paper), var(--paper2)); }
.zm-frame { position: absolute; inset: calc(var(--u) * 5); border: calc(var(--u) * .8) solid var(--ink);
  outline: calc(var(--u) * .3) solid var(--ink); outline-offset: calc(var(--u) * 1.4); pointer-events: none; }
.zm-sun { left: calc(var(--u) * 84); top: calc(var(--u) * 34); width: calc(var(--u) * 104); height: calc(var(--u) * 104);
  border-radius: 50%; background: var(--red); }
.zm-logo { left: calc(var(--u) * 92); top: calc(var(--u) * 26); font-size: calc(var(--u) * 92); line-height: 1; font-weight: 900;
  text-shadow: calc(var(--u) * 1.2) calc(var(--u) * 1.2) 0 var(--paper); }
.zm-head { left: calc(var(--u) * 14); right: calc(var(--u) * 14); top: calc(var(--u) * 12); height: calc(var(--u) * 12);
  background: var(--ink); color: var(--paper); font-size: calc(var(--u) * 7); line-height: calc(var(--u) * 12);
  letter-spacing: calc(var(--u) * 5); text-align: center; font-weight: 700; }
.zm-tag { left: calc(var(--u) * 196); top: calc(var(--u) * 34); font-size: calc(var(--u) * 8); letter-spacing: calc(var(--u) * 2.2); font-weight: 700; }
.zm-tag2 { left: calc(var(--u) * 20); top: calc(var(--u) * 34); font-size: calc(var(--u) * 6); letter-spacing: calc(var(--u) * 2); opacity: .8; }
.zm-seal { left: calc(var(--u) * 40); top: calc(var(--u) * 104); width: calc(var(--u) * 22); height: calc(var(--u) * 22);
  background: var(--red); color: var(--paper); font-size: calc(var(--u) * 8); line-height: calc(var(--u) * 10.4);
  text-align: center; font-weight: 900; padding: calc(var(--u) * .6); transform: rotate(-6deg); border-radius: calc(var(--u) * 1); }
.zm-modes { right: calc(var(--u) * 18); top: calc(var(--u) * 34); display: flex; flex-direction: row-reverse; gap: calc(var(--u) * 8); }
.zm-mode { width: calc(var(--u) * 30); height: calc(var(--u) * 112); border: calc(var(--u) * .8) solid var(--ink); cursor: pointer;
  display: flex; flex-direction: column; align-items: center; padding-top: calc(var(--u) * 6); gap: calc(var(--u) * 5);
  background: rgba(230, 216, 184, .7); transition: transform .12s; }
.zm-mode b { font-size: calc(var(--u) * 17); font-weight: 900; letter-spacing: calc(var(--u) * 3); white-space: nowrap; flex: none; line-height: 1; }
.zm-mode i { font-style: normal; font-size: calc(var(--u) * 5.2); letter-spacing: calc(var(--u) * 1); opacity: .85; flex: 1; min-height: 0;
  line-height: 1.3; padding-bottom: calc(var(--u) * 4); }
.zm-mode .zm-no { writing-mode: horizontal-tb; font-size: calc(var(--u) * 6); border-bottom: calc(var(--u) * .4) solid currentColor; padding: 0 calc(var(--u) * 3); }
.zm-mode.sel { background: var(--red); color: var(--paper); border-color: var(--ink); transform: translateY(calc(var(--u) * -3));
  box-shadow: calc(var(--u) * 1.6) calc(var(--u) * 1.6) 0 var(--ink); }
.zm-hint { left: 0; right: 0; bottom: calc(var(--u) * 9); text-align: center; font-size: calc(var(--u) * 5.2); letter-spacing: calc(var(--u) * 1); }

/* ---- select ---- */
.zm-select { position: absolute; inset: 0; }
.zm-bar { left: 0; right: 0; top: 0; height: calc(var(--u) * 16); background: var(--ink); color: var(--paper);
  font-size: calc(var(--u) * 8); line-height: calc(var(--u) * 16); letter-spacing: calc(var(--u) * 6); text-align: center; font-weight: 700;
  border-bottom: calc(var(--u) * 1) solid var(--red); }
.zm-card { top: calc(var(--u) * 21); width: calc(var(--u) * 110); padding: calc(var(--u) * 3) calc(var(--u) * 5);
  background: linear-gradient(var(--paper), var(--paper2)); border: calc(var(--u) * .8) solid var(--ink);
  box-shadow: calc(var(--u) * 1.6) calc(var(--u) * 1.6) 0 rgba(0, 0, 0, .6); }
.zm-card.p1 { left: calc(var(--u) * 12); }
.zm-card.p2 { right: calc(var(--u) * 12); }
.zm-who { font-size: calc(var(--u) * 5.4); letter-spacing: calc(var(--u) * 2); font-weight: 700; text-align: center;
  border-bottom: calc(var(--u) * .4) solid var(--ink); padding-bottom: calc(var(--u) * 1.5); margin-bottom: calc(var(--u) * 1.5); }
.zm-row { display: flex; align-items: center; gap: calc(var(--u) * 3); padding: calc(var(--u) * .8) calc(var(--u) * 2); cursor: pointer; }
.zm-row.sel { background: var(--ink); color: var(--paper); }
.zm-row span { font-size: calc(var(--u) * 5.2); width: calc(var(--u) * 16); opacity: .85; }
.zm-row b { font-size: calc(var(--u) * 8); font-weight: 900; flex: 1; text-align: center; letter-spacing: calc(var(--u) * 2); }
.zm-row em { font-style: normal; font-size: calc(var(--u) * 6); cursor: pointer; }
.zm-blurb { font-size: calc(var(--u) * 4.4); margin: calc(var(--u) * .6) calc(var(--u) * 2) calc(var(--u) * 1.2); opacity: .8; text-align: center; }
.zm-ready { margin-top: calc(var(--u) * 1.5); text-align: center; font-size: calc(var(--u) * 5); letter-spacing: calc(var(--u) * 1.5);
  border: calc(var(--u) * .5) dashed var(--ink); padding: calc(var(--u) * 1); cursor: pointer; }
.zm-ready.on { background: var(--red); color: var(--paper); border-style: solid; font-weight: 900; }
.zm-foot { left: 0; right: 0; bottom: 0; height: calc(var(--u) * 12); background: rgba(23, 17, 14, .82); color: var(--paper);
  font-size: calc(var(--u) * 5); line-height: calc(var(--u) * 12); text-align: center; letter-spacing: calc(var(--u) * 1); }
`;
