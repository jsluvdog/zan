# File map

index.html - page shell with the #game mount point, loads src/main.ts
package.json - scripts (dev, build, preview) and dependencies (phaser 3, vite, typescript)
vite.config.ts - Vite config (relative base, dev port 5173)
tsconfig.json - strict TypeScript settings
.github/workflows/deploy.yml - builds the game and publishes it to GitHub Pages on every push to main
.claude/launch.json - preview-server entries (dev 5173, preview 4173)
README.md - project overview, controls, milestone checklist (Chinese)
src/main.ts - bootstrap only: Phaser.Game config, registers DuelScene, dev-only window.__game
src/vite-env.d.ts - Vite client type references
src/audio.ts - audio: Web Audio synthesized sounds (swap in public/sfx/<name>.ogg|wav|mp3), unlock on first input, ambience loop; `audio` singleton, SoundName
src/config.ts - CONFIG, the single file of tunable constants; KeyBindings, SlashKind types
src/scenes/TitleScene.ts - TitleScene: opening poster, picks the mode
src/scenes/SelectScene.ts - SelectScene: samurai and sword choice with the fighters shown on stage
src/ui/menu.ts - HTML menus over the canvas: showTitle, showSelect, hideMenu
src/ui/menuStyle.ts - MENU_CSS: Showa-poster styling for the menus
src/game/session.ts - session (mode, link, stage, loadouts), SAMURAI and SWORDS catalogs, headgearFor
src/scenes/DuelScene.ts - DuelScene: wires duel, controls, views, particles, camera; round reset, restart key
src/game/Fighter.ts - Fighter sim state machine; Intent, noIntent, Action, SlashPhase, ParryPhase, Box, Segment, bladeReach; swept blade, hurt box, phased parry, stagger, die
src/game/dev.ts - dev: creator-only settings (enemy count, difficulty), adjust, difficultyLevel, showReadout; dev build only
src/game/Duel.ts - Duel rules between the player and N enemies (spacing, swept blade-vs-body contact, guard check); DuelEvent (kill/parry/clash)
src/game/KeyboardControls.ts - Controls interface; KeyboardControls (latched key presses, double-tap flash step)
src/game/AiControls.ts - AiControls: enemy state machine (approach, bait, attack, defend) with random temperament
src/game/CameraRig.ts - CameraRig: horizontal follow, arena clamping, whole-pixel screenX snapping
src/game/layers.ts - DEPTH: render depth of each layer
src/game/stage.ts - buildStage: code-generated sky, hills, ground, posts
src/game/ragdoll/Ragdoll.ts - Ragdoll: Matter.js body parts with soft joints, built from the rig's pose on death; severing, joint limits, drawing; Point, JointReader
src/game/effects/Particles.ts - Particles: blood, wound spurts, sparks, flash stars, ground stains
src/game/view/FighterView.ts - FighterView: per-fighter textures, slash trail layer, flash-step ghosts, hit flash tint
src/game/view/SamuraiRig.ts - SamuraiRig: procedural skeleton, key poses, silhouette drawing; RigInput, Headgear, RIG_CANVAS
src/game/view/PixelCanvas.ts - PixelCanvas: software pixel raster (disc, limb, polygon, line); pixel() colour packer
src/game/view/motion.ts - approach, Spring, Trailer, Rope: secondary-motion helpers
