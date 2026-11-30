/**
 * 斩 — the single source of truth for every tunable game constant.
 *
 * Units
 *   distance   internal pixels (the game renders at `view` size and the canvas
 *              is then scaled up to the window with crisp pixels)
 *   speed      px / second
 *   accel      px / second²
 *   time       milliseconds
 *   colour     0xRRGGBB
 */
export const CONFIG = {
  /** Internal render resolution. 16:9, so 6× is exactly 1080p. */
  view: { width: 320, height: 180 },

  /** The simulation advances in fixed steps, independent of the display's refresh rate. */
  sim: {
    stepMs: 1000 / 60,
    /** Longest stretch of real time simulated per rendered frame (tab switches, hitches). */
    maxFrameMs: 100,
  },

  arena: {
    /** World width. Wider than the view, so the camera has room to travel. */
    width: 480,
    /** Y of the ground surface: fighters' feet rest here. */
    groundY: 144,
    /** Distance from each end of the arena to its invisible wall. */
    wallInset: 12,
    /** Fighters cannot get further apart than this, so both always fit on screen. */
    maxSeparation: 250,
  },

  fighter: {
    /** Body box: collides with walls and the other fighter, and is what a blade has to reach. */
    width: 12,
    height: 44,
    walkSpeed: 60,
    /** How fast walking speed builds and sheds on the ground. walkSpeed / groundAccel = 50 ms to full speed. */
    groundAccel: 1200,
    /** The same in mid-air. Equal to groundAccel = full control of direction and speed during a jump. */
    airAccel: 1200,
    /** Upward launch speed. Apex = jumpSpeed² / (2 · gravity) = 30 px; air time = 2 · jumpSpeed / gravity = 500 ms. */
    jumpSpeed: 240,
    gravity: 960,
    /** How quickly a shove (parry, clash, killing blow) bleeds off. */
    knockbackDecel: 420,
    /** A press made this long before the fighter is free to act still counts. */
    inputBufferMs: 130,
  },

  /** Flash step: double-tap a direction. */
  dash: {
    /** Ground covered by one flash step. */
    distance: 28,
    durationMs: 160,
    /**
     * Shape of the burst: distance covered follows 1 − (1 − t)^easePower.
     * 1 = constant speed; higher = harder launch and a longer glide to a stop.
     */
    easePower: 3,
    /** Shortest time from the start of one flash step to the start of the next. */
    cooldownMs: 900,
    /** Longest gap between the two taps that still counts as a double-tap. */
    doubleTapMs: 250,
    /** Allow one flash step per jump while airborne (the fighter hovers for its duration). */
    allowInAir: true,
    /** From the start of a flash step, blades pass through the fighter for this long. */
    invulnerableMs: 110,
  },

  /**
   * Slashes. Each runs wind-up (`startupMs`) → strike (`activeMs`) → recovery.
   * During the strike the blade swings from `blade.from` to `blade.to`, and it
   * only cuts what it actually touches on the way. A blade position is the
   * lead hand (`x` forward of the feet, `y` above them) and the blade's angles:
   * `pitch` above forward-horizontal, `yaw` swung out of the picture plane.
   * `raiseMs` is how long the blade takes to reach its wound-up position; for the rest of the
   * wind-up it waits there, coiled — the pause the opponent gets to read and answer.
   * `lunge` is how far the attacker steps in while swinging.
   */
  attacks: {
    /** Overhead cut. Reaches jumpers. */
    high: {
      startupMs: 280, raiseMs: 210, activeMs: 70, recoveryMs: 240, lunge: 8,
      blade: { from: { x: 2, y: 40.2, pitch: 2.05, yaw: 0 }, to: { x: 14, y: 20, pitch: -0.55, yaw: 0 } },
    },
    /** Leg sweep. Longer, but a jump clears it. Its wind-up is the slower one: answering it takes the low guard, two keys. */
    low: {
      startupMs: 340, raiseMs: 255, activeMs: 70, recoveryMs: 270, lunge: 7,
      blade: { from: { x: -3, y: 18.5, pitch: -0.15, yaw: 2.7 }, to: { x: 13, y: 12.2, pitch: -0.1, yaw: -0.35 } },
    },
  },

  /**
   * A blade that touches a body does not kill at once: the cut only counts this long after
   * contact. A guard that comes up at the right height inside that time still turns it aside.
   */
  contact: { damageDelayMs: 80 },

  /** Holding a slash key keeps the blade wound up; it cuts on release, or by itself after `maxMs`. */
  charge: { maxMs: 1500 },

  /** The sword as the simulation sees it. */
  blade: {
    length: 21,
    /** Distance from the lead hand to where the blade starts. */
    guardOffset: 1.6,
    /** How much a blade swung toward the viewer dips on screen. */
    depthDip: 0.28,
    /** Blade positions tested along the swing per sim step, so a fast cut cannot skip through a body. */
    sweepSamples: 8,
  },

  /** Parry: startup → guard up (`windowMs`) → recovery. It stops a blade that touches the body while the guard is up at the matching height. */
  parry: {
    /** From the press until the guard is up. */
    startupMs: 40,
    /** How long the guard stays up. */
    windowMs: 320,
    /** After the guard drops having caught nothing, the fighter is stuck (and open) this long. */
    recoveryMs: 320,
    /** After a successful parry, the defender is free again this soon. */
    successRecoveryMs: 50,
    /** How long the deflected attacker reels, unable to slash or parry. */
    staggerMs: 600,
    /** This long into that reel, a flash step (and only that) can get the attacker out of it. */
    escapeAfterMs: 120,
    /** Speed the deflected attacker is shoved back at. Kept small, so the riposte still reaches. */
    pushback: 50,
  },

  /** Both blades connect on the same step: they meet instead, and both fighters are thrown back. */
  clash: { staggerMs: 320, pushback: 110 },

  /** Speed a killing blow knocks the body back at. */
  death: { knockback: 120 },

  /** Ghost images a flash step leaves behind. */
  afterimage: {
    /** Distance travelled between one ghost and the next. Under ~12 they smear into a band. */
    spacing: 16,
    /** How long a ghost takes to fade out. */
    fadeMs: 300,
    startAlpha: 0.42,
    colour: 0xd6cfc6,
  },

  /** The crescent a swinging blade leaves in the air. */
  slashTrail: {
    /** How long any part of the crescent lingers after the blade has passed. */
    fadeMs: 150,
    alpha: 0.85,
    colour: 0xf4eee4,
  },

  blood: {
    /** Drops thrown by the killing blow itself. */
    burst: 46,
    /** After the blow each cut end keeps spraying this long, this many drops per sim step. */
    spurtMs: 420,
    spurtPerStep: 2,
    /** Launch speed range of a drop. */
    speed: [40, 190],
    gravity: 520,
    colours: [0xd0161f, 0xa50d16, 0x7a0911],
    /** Colour a drop leaves on the ground where it lands. */
    stain: 0x6d0a10,
  },

  /**
   * The body once it has been cut down: Matter.js parts (head, chest, hips, upper arms,
   * forearms, thighs, shins) held together by soft joints. Speeds are px/s, spins rad/s.
   */
  ragdoll: {
    /** Matter gravity (1 ≈ 1000 px/s²). */
    gravity: 1,
    /** Joint softness, 0..1: lower = floppier and stretchier. */
    stiffness: 0.35,
    /** How quickly a joint stops wobbling, 0..1. */
    damping: 0.15,
    /** How firmly a joint bent past its limit is pushed back, 0..1. Soft, so nothing snaps. */
    limitStiffness: 0.25,
    density: 0.002,
    friction: 0.9,
    airFriction: 0.015,
    bounce: 0.05,
    /**
     * Joint limits: the range of a part's angle relative to the part it hangs from, radians,
     * for a fighter facing right (clockwise on screen is positive). 0 = hanging straight.
     */
    limits: {
      waist: [-0.6, 0.4],
      shoulder: [-3, 1.2],
      elbow: [-2.5, 0.1],
      hip: [-1.9, 0.6],
      knee: [-0.1, 2.4],
    },
    /** Speed the blow gives the whole body: along the cut, and upward. */
    knockback: 110,
    lift: 40,
    /** Extra the severed piece gets on top of that. */
    sever: { speed: [50, 130], lift: [70, 150], spin: [4, 12] },
    /** The dropped sword's tumble. */
    swordSpin: [3, 9],
  },

  /** Sparks thrown when blade meets blade. */
  sparks: { count: 14, speed: [70, 230], lifeMs: 170, gravity: 300, colours: [0xfff6dc, 0xf4eee4, 0xffc46b] },

  /**
   * Sound. Volumes are 0..1 per category, multiplied by `master`.
   * `pitchJitter` is the random pitch spread on repeated sounds (0.06 = ±6 %).
   */
  audio: {
    master: 0.8,
    volume: { ambience: 0.35, footstep: 0.4, movement: 0.5, sword: 0.6, impact: 0.8, gore: 0.7, round: 0.6 },
    pitchJitter: 0.07,
    /** A footstep sounds every time a walking fighter has covered this many px. */
    stepStridePx: 14,
    /** The body hits the ground this long after the killing blow. */
    bodyFallDelayMs: 420,
    /** Replacement samples are looked for at /sfx/<name>.(ogg|wav|mp3). */
    sampleDir: 'sfx',
  },

  round: {
    /** The AI holds off this long at the start of a round. */
    startDelayMs: 600,
    /** Time between the killing blow and the next round. */
    resetDelayMs: 1900,
    fadeMs: 220,
    /** Distance between the fighters when a round starts. */
    startGap: 96,
    /** With several enemies, how far apart they line up behind the first. */
    enemySpacing: 26,
  },

  /**
   * The computer opponent. Every new enemy rolls its own temperament from the
   * [low, high] ranges below, so no two fight quite the same.
   */
  ai: {
    /** Distance it likes to hold while waiting for an opening: just outside sword reach. */
    baitRange: [47, 62],
    /** It starts a slash from inside this distance. */
    strikeRange: 37,
    /** Against a reeling foe it steps in this close before cutting, so a flash step back does not carry them clear. */
    riposteRange: 24,
    /** A foe who jumps toward it inside this distance may be cut out of the air… */
    antiAirRange: 70,
    /** …with this chance per jump… */
    antiAirChance: [0.1, 0.7],
    /** …after this share of its usual reaction time (a jump is easier to see coming than a slash). */
    antiAirHaste: 0.5,
    /** Time it takes to respond to a slash it sees coming: a sharp enemy vs a dull one. */
    reactionMs: { sharp: [140, 210], dull: [250, 340] },
    /** Chance it answers a slash with a parry. */
    parryChance: [0.3, 0.65],
    /** Chance it answers with a flash step back instead. */
    dodgeChance: [0.1, 0.3],
    /** How long it waits at range before committing: an eager enemy vs a patient one. */
    patienceMs: { eager: [350, 800], patient: [1000, 2100] },
    /** Share of its slashes that go low. */
    lowChance: [0.3, 0.6],
  },

  camera: {
    /** Exponential follow rate, 1/second. Higher = tighter on the target. */
    followRate: 5,
  },

  /** Key names are Phaser KeyCodes (`A`, `LEFT`, `SPACE`, `SHIFT`, …). */
  keys: {
    /** `parry` guards high; `down` guards low (and drops a high guard that is already up to low). */
    p1: { left: 'A', right: 'D', jump: 'W', down: 'S', high: 'J', low: 'K', parry: 'L' },
    /** The second player, in two-player mode on one keyboard. */
    p2: { left: 'LEFT', right: 'RIGHT', jump: 'UP', down: 'DOWN', high: 'COMMA', low: 'PERIOD', parry: 'FORWARD_SLASH' },
    /** Leave the duel for the title screen. */
    back: 'ESC',
    /** Start the duel over. */
    restart: 'R',
    /** Creator-only keys (development build): enemy count down / up, difficulty down / up, practice drill on / off. */
    dev: { fewerEnemies: 'OPEN_BRACKET', moreEnemies: 'CLOSED_BRACKET', easier: 'MINUS', harder: 'PLUS', drill: 'BACK_SLASH' },
  },

  /** Creator-only settings: what a game starts with, and how far the dev keys can push them. */
  dev: { enemies: 1, maxEnemies: 4, difficulty: 3, maxDifficulty: 5 },

  palette: {
    /** Sky gradient stops, zenith → horizon. */
    sky: [0x0a0206, 0x1e040a, 0x45070f, 0x791013, 0xa4281a],
    /** Number of flat colour bands the gradient is quantised into (dithered between). */
    skyBands: 14,
    /** Distant ridge line. */
    hills: 0x4a0b11,
    /** Foreground silhouette: ground, grass, fighters. */
    silhouette: 0x050103,
    blade: 0xd6cfc6,
    /** The player's headband and its trailing tail. */
    headband: 0xd6cfc6,
    /** The white a struck fighter flashes for the length of the freeze-frame. */
    hitFlash: 0xfff4e8,
  },
} as const;

export type KeyBindings = Record<keyof typeof CONFIG.keys.p1, string>;
export type SlashKind = keyof typeof CONFIG.attacks;
