# 斬 ZAN

A 2D side-view samurai duel where every hit is lethal. Read your opponent's wind-up, guard high or low, slip away with a flash step — one clean cut ends the round.

**▶ Play in your browser: https://jsluvdog.github.io/zan/**

No download or install. Keyboard required (no touch controls yet). Sound starts after your first key press.

## Modes

- **Single player** — duel computer-controlled samurai. Every enemy rolls its own temperament, so no two fight quite alike. A story campaign is planned.
- **Two players** — local versus on one keyboard. Online play is planned.

From the title screen pick a mode, then choose your samurai and sword and ready up.

## Controls

| Action | Player 1 | Player 2 |
| --- | --- | --- |
| Move | `A` / `D` | `←` / `→` |
| Jump | `W` | `↑` |
| High slash | `J` | `,` |
| Low slash | `K` | `.` |
| High guard | `L` | `/` |
| Low guard | `S` | `↓` |
| Flash step | double-tap `A` or `D` | double-tap `←` or `→` |

| Anywhere | Key |
| --- | --- |
| Restart the duel | `R` |
| Back to the title screen | `Esc` |

Menus: `A` / `D` (or arrow keys) to choose, `J` or `Enter` to confirm. Player 2 uses the arrow keys and `,` on the select screen.

## How to fight

- **One hit kills.** A blade only counts when it actually touches the body, and only in front of the swordsman — get behind someone and their swing passes you by.
- **Guard is a reaction.** Each slash has a visible wind-up. Raise the guard at the right height (high for the overhead cut, low for the leg sweep) as the blade comes down. A parry that catches the blade staggers the attacker; one that catches nothing leaves you open for a moment.
- **Switch guard once.** While a guard is up, press the other guard key to move it to the other height and restart its timer. Only once per guard.
- **Charge a slash.** Hold `J` or `K` to keep the blade raised; release to cut. Use it to bait a guard.
- **Flash step to escape.** Double-tap a direction for a short invulnerable dash. It also gets you out of a failed parry or a parried slash, but it has a cooldown.
- **Jump.** A jump clears a low sweep, and you can guard and slash in the air.
- When blades land on each other at the same moment, they clash and both fighters are thrown back.

## Run it locally

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # type-check and bundle into dist/
```

Every push to `main` rebuilds the game and publishes it to GitHub Pages.

The development build adds creator-only keys in single player: `[` / `]` change the number of enemies, `-` / `=` change difficulty, `\` toggles a practice drill. They are not in the published game.

## Under the hood

Phaser 3, TypeScript and Vite. The game renders at 320×180 and scales up with crisp pixels. Fighters are posed from a small procedural skeleton and drawn as silhouettes every frame — there are no sprite sheets. The simulation runs at a fixed 60 Hz with render interpolation; fallen fighters become Matter.js ragdolls that can lose limbs. Sound is synthesized in the browser.

All tunable values live in [`src/config.ts`](src/config.ts). [`FILEMAP.md`](FILEMAP.md) lists what every file does.

All art and audio are original.
