import { CONFIG } from './config';

/**
 * The single audio module. Every sound is synthesized with Web Audio, unless a
 * recorded sample named public/sfx/<name>.ogg (or .wav / .mp3) exists, which
 * then replaces it. Playback is silent until the first key press or click
 * unlocks the AudioContext.
 */

export type Category = keyof typeof CONFIG.audio.volume;

export type SoundName =
  | 'ambience'
  | 'footstep'
  | 'jump'
  | 'land'
  | 'whooshHigh'
  | 'whooshLow'
  | 'clash'
  | 'fleshCut'
  | 'bloodSpray'
  | 'sever'
  | 'bodyFall'
  | 'roundStart'
  | 'roundEnd';

interface Def {
  category: Category;
  seconds: number;
  /** Fill a mono buffer sampled at `rate`. */
  make: (data: Float32Array, rate: number) => void;
  /** Vary the pitch a little on every play. */
  jitter: boolean;
}

// ---------------------------------------------------------------- synthesis helpers

const noise = () => Math.random() * 2 - 1;
const env = (t: number, attack: number, decay: number) => Math.min(1, t / attack) * Math.exp(-t / decay);

/** One-pole low-pass state, so noise can be coloured without a filter node. */
function lowpass(cutoffHz: number, rate: number): (x: number) => number {
  const a = 1 - Math.exp((-2 * Math.PI * cutoffHz) / rate);
  let y = 0;
  return (x) => (y += a * (x - y));
}

function fill(data: Float32Array, rate: number, f: (t: number, i: number) => number): void {
  for (let i = 0; i < data.length; i++) data[i] = f(i / rate, i);
}

/**
 * Blade through air. The two cuts are made to be told apart by ear:
 *   high: short, thin, bright "shing" that rises in pitch (steel partials ~3 kHz, airy hiss)
 *   low:  longer, heavy, dark "fwoom" that falls in pitch (deep body ~250 Hz, little steel)
 */
function whoosh(low: boolean) {
  return (data: Float32Array, rate: number) => {
    const dur = data.length / rate;
    const air = lowpass(low ? 700 : 9000, rate);
    const airCut = lowpass(low ? 120 : 3000, rate);
    const partials = low ? [1, 1.5] : [1, 1.51, 2.32, 3.18];
    fill(data, rate, (t) => {
      const x = t / dur;
      const shape = low ? Math.sin(Math.PI * Math.pow(x, 0.9)) ** 1.5 : Math.sin(Math.PI * Math.pow(x, 0.45)) ** 3;
      const n = noise();
      const hiss = (air(n) - airCut(n)) * shape * (low ? 2.6 : 1.1);
      const f = low ? 380 * (1 - 0.55 * x) : 2600 * (0.75 + 0.7 * x);
      let tone = 0;
      partials.forEach((p, k) => (tone += Math.sin(2 * Math.PI * f * p * t + k) / (1 + k * (low ? 1.5 : 0.8))));
      return hiss + tone * shape * (low ? 0.5 : 0.4);
    });
  };
}

const DEFS: Record<SoundName, Def> = {
  ambience: {
    category: 'ambience',
    seconds: 8,
    jitter: false,
    make(data, rate) {
      // A faint, low breeze (no hiss) and soft night insects.
      const dur = data.length / rate;
      const lp = lowpass(140, rate);
      const lp2 = lowpass(140, rate);
      const w = (2 * Math.PI) / dur; // whole cycles per loop, so the loop is seamless
      fill(data, rate, (t) => {
        const gust = 0.5 + 0.5 * Math.sin(w * t * 2 + 1) * Math.sin(w * t);
        const wind = lp2(lp(noise())) * gust * 5;
        const chirp = (f: number, rateHz: number, phase: number) => {
          const gate = Math.max(0, Math.sin(2 * Math.PI * rateHz * t + phase)) ** 3;
          const slow = Math.max(0, Math.sin(w * 3 * t + phase)) ** 0.5;
          return Math.sin(2 * Math.PI * f * t) * gate * slow;
        };
        const insects = chirp(4200, 18, 0) * 0.16 + chirp(5100, 22, 2) * 0.12 + chirp(3600, 15, 4) * 0.12;
        return wind * 0.25 + insects;
      });
      const fade = Math.floor(rate * 0.25);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        data[i] = data[i] * k + data[data.length - fade + i] * (1 - k);
      }
    },
  },
  footstep: {
    category: 'footstep',
    seconds: 0.16,
    jitter: true,
    make(data, rate) {
      const lp = lowpass(900, rate);
      fill(data, rate, (t) => (lp(noise()) * 1.4 + Math.sin(2 * Math.PI * 85 * t) * 0.6) * env(t, 0.003, 0.03));
    },
  },
  jump: {
    category: 'movement',
    seconds: 0.2,
    jitter: true,
    make(data, rate) {
      const lp = lowpass(1500, rate);
      fill(data, rate, (t) => lp(noise()) * env(t, 0.03, 0.06) * 0.9 + Math.sin(2 * Math.PI * (130 + t * 300) * t) * env(t, 0.005, 0.03) * 0.3);
    },
  },
  land: {
    category: 'movement',
    seconds: 0.22,
    jitter: true,
    make(data, rate) {
      const lp = lowpass(700, rate);
      fill(data, rate, (t) => (lp(noise()) * 1.2 + Math.sin(2 * Math.PI * 62 * t) * 0.9) * env(t, 0.002, 0.05));
    },
  },
  whooshHigh: { category: 'sword', seconds: 0.2, jitter: true, make: whoosh(false) },
  whooshLow: { category: 'sword', seconds: 0.5, jitter: true, make: whoosh(true) },
  clash: {
    category: 'impact',
    seconds: 0.9,
    jitter: true,
    make(data, rate) {
      // Inharmonic ringing partials over a bright noise strike.
      const partials = [1, 2.76, 5.4, 8.93, 11.34];
      fill(data, rate, (t) => {
        let ring = 0;
        partials.forEach((p, k) => (ring += Math.sin(2 * Math.PI * 1180 * p * t + k) * Math.exp(-t / (0.22 / (1 + k * 0.7))) / (1 + k * 0.5)));
        return ring * 0.5 + noise() * env(t, 0.0005, 0.015) * 1.1;
      });
    },
  },
  fleshCut: {
    category: 'gore',
    seconds: 0.3,
    jitter: true,
    make(data, rate) {
      const lp = lowpass(1400, rate);
      const lp2 = lowpass(300, rate);
      fill(data, rate, (t) => (lp(noise()) * env(t, 0.002, 0.04) + lp2(noise()) * env(t, 0.004, 0.09) * 1.5 + Math.sin(2 * Math.PI * (300 - t * 700) * t) * env(t, 0.002, 0.06) * 0.6) * 1.1);
    },
  },
  bloodSpray: {
    category: 'gore',
    seconds: 0.9,
    jitter: true,
    make(data, rate) {
      // Pulsed jets (hard attack, quick fall) of wet band-passed noise, then splatter
      // landing: many tiny water-drop blips and soft slaps.
      const hi = lowpass(2600, rate);
      const lo = lowpass(500, rate);
      const jets = [0, 0.11, 0.24, 0.4].map((at, k) => ({ at, amp: 1 - k * 0.2 }));
      const drops = Array.from({ length: 26 }, () => ({ at: 0.08 + Math.random() * 0.75, f: 700 + Math.random() * 1400, a: 0.2 + Math.random() * 0.4 }));
      fill(data, rate, (t) => {
        const n = noise();
        const wet = hi(n) - lo(n);
        let jet = 0;
        for (const j of jets) {
          const u = t - j.at;
          if (u > 0) jet += env(u, 0.004, 0.05) * j.amp;
        }
        let splat = 0;
        for (const d of drops) {
          const u = t - d.at;
          if (u > 0 && u < 0.05) splat += (Math.sin(2 * Math.PI * (d.f + u * 12000) * u) * 0.7 + noise() * 0.3) * Math.exp(-u / 0.01) * d.a;
        }
        return wet * jet * 2.2 + splat;
      });
    },
  },
  sever: {
    category: 'gore',
    seconds: 0.25,
    jitter: true,
    make(data, rate) {
      const lp = lowpass(1200, rate);
      fill(data, rate, (t) => (lp(noise()) * 1.2 + Math.sin(2 * Math.PI * (210 - t * 400) * t) * 0.7) * env(t, 0.001, 0.035));
    },
  },
  bodyFall: {
    category: 'impact',
    seconds: 0.6,
    jitter: true,
    make(data, rate) {
      const lp = lowpass(500, rate);
      fill(data, rate, (t) => (Math.sin(2 * Math.PI * (55 - t * 30) * t) * 1.2 + lp(noise()) * 1.3) * env(t, 0.004, 0.11));
    },
  },
  roundStart: {
    category: 'round',
    seconds: 1.6,
    jitter: false,
    make(data, rate) {
      // A struck bell-like gong, low.
      const partials = [1, 1.51, 2.02, 2.97];
      fill(data, rate, (t) => {
        let s = 0;
        partials.forEach((p, k) => (s += Math.sin(2 * Math.PI * 196 * p * t) * Math.exp(-t / (0.9 / (1 + k * 0.6))) / (1 + k)));
        return s * Math.min(1, t / 0.004) * 0.7;
      });
    },
  },
  roundEnd: {
    category: 'round',
    seconds: 0.35,
    jitter: false,
    make(data, rate) {
      // The instant of the kill: one short low thump.
      fill(data, rate, (t) => Math.sin(2 * Math.PI * (70 - t * 80) * t) * env(t, 0.002, 0.07));
    },
  },
};

// ---------------------------------------------------------------- engine

class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly buffers = new Map<SoundName, AudioBuffer>();
  private ambience: AudioBufferSourceNode | null = null;
  private ambienceWanted = false;
  private unlockBound = false;

  /** Call once at startup: audio unlocks on the first key press, click or touch. */
  init(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        for (const type of ['keydown', 'pointerdown', 'touchend']) window.removeEventListener(type, unlock, true);
      }
    };
    for (const type of ['keydown', 'pointerdown', 'touchend']) window.addEventListener(type, unlock, true);
  }

  private unlock(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = CONFIG.audio.master;
      this.master.connect(this.ctx.destination);
      this.build();
    }
    void this.ctx.resume().then(() => this.syncAmbience());
  }

  /** Synthesize every buffer, then try to swap in recorded samples from /sfx. */
  private build(): void {
    const ctx = this.ctx!;
    for (const name of Object.keys(DEFS) as SoundName[]) {
      const def = DEFS[name];
      const buffer = ctx.createBuffer(1, Math.floor(def.seconds * ctx.sampleRate), ctx.sampleRate);
      def.make(buffer.getChannelData(0), ctx.sampleRate);
      this.normalize(buffer.getChannelData(0));
      this.buffers.set(name, buffer);
      void this.loadSample(name);
    }
  }

  private normalize(data: Float32Array): void {
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    if (peak > 0) for (let i = 0; i < data.length; i++) data[i] = (data[i] / peak) * 0.9;
  }

  private async loadSample(name: SoundName): Promise<void> {
    const base = `${import.meta.env.BASE_URL}${CONFIG.audio.sampleDir}/${name}`;
    for (const ext of ['ogg', 'wav', 'mp3']) {
      try {
        const res = await fetch(`${base}.${ext}`);
        // A dev server answers a missing file with index.html; only audio counts.
        if (!res.ok || !(res.headers.get('content-type') ?? '').match(/audio|ogg|octet/)) continue;
        const buffer = await this.ctx!.decodeAudioData(await res.arrayBuffer());
        this.buffers.set(name, buffer);
        if (name === 'ambience') this.restartAmbience();
        return;
      } catch {
        /* try the next format; the synthesized sound stays */
      }
    }
  }

  /** Play a one-shot with slight random pitch and volume variation. */
  play(name: SoundName, volume = 1): void {
    const ctx = this.ctx;
    const buffer = this.buffers.get(name);
    if (!ctx || !this.master || !buffer || ctx.state !== 'running') return;
    const def = DEFS[name];
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (def.jitter) src.playbackRate.value = 1 + (Math.random() * 2 - 1) * CONFIG.audio.pitchJitter;
    const gain = ctx.createGain();
    gain.gain.value = CONFIG.audio.volume[def.category] * volume * (def.jitter ? 0.9 + Math.random() * 0.2 : 1);
    src.connect(gain).connect(this.master);
    src.start();
  }

  /** Start (or stop) the looping wind and night insects. */
  setAmbience(on: boolean): void {
    this.ambienceWanted = on;
    this.syncAmbience();
  }

  private syncAmbience(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (this.ambienceWanted && !this.ambience) this.restartAmbience();
    else if (!this.ambienceWanted && this.ambience) {
      this.ambience.stop();
      this.ambience = null;
    }
  }

  private restartAmbience(): void {
    const ctx = this.ctx;
    const buffer = this.buffers.get('ambience');
    if (!ctx || !this.master || !buffer || !this.ambienceWanted || ctx.state !== 'running') return;
    this.ambience?.stop();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = CONFIG.audio.volume.ambience;
    src.connect(gain).connect(this.master);
    src.start();
    this.ambience = src;
  }
}

export const audio = new Audio();
