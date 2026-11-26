// All sound in the studio, synthesised with Web Audio. There is no audio file and no network request.
//
// Rules this module keeps:
// - Nothing plays while the soundEnabled setting is off. Every call returns at once then.
// - The AudioContext is made only after the user's first gesture (a pointer press, a key press or a
//   touch). A browser refuses audio before one. Settings that arrive earlier are remembered and
//   take effect at that gesture.
// - Ambience (hearth or rain) is one looping bed. setAmbience and setSoundEnabled bring the bed in
//   line with the settings, and do nothing when the bed already matches, so loops never stack.

import type { Ambience } from '../../shared/types';

/** The short sounds, plus the game opening sounds and the lounge game sounds that the registry names. */
export type SoundName =
  | 'greenhouse-open'
  | 'sand-open'
  | 'nonogram-open'
  | 'circuit-open'
  | 'match-open'
  | 'sweeper-open'
  | 'night-open'
  | 'wood-tap'
  | 'chalk-pin'
  | 'hood-shimmer'
  | 'paper-slide'
  | 'mist'
  | 'brew'
  | 'arpeggio'
  | 'chime'
  | 'brass-click'
  | 'brass-click-high'
  | 'sand-hush'
  | 'caw';

/** Master level for everything, so each sound can stay quiet on its own. */
const MASTER = 0.8;
/** One bell pitch per room slot: E5, G5, A5 and C6, then C5 for the Rookery. */
const BELL_HZ = [659.25, 783.99, 880, 1046.5, 523.25] as const;
/** The bell slot of the Rookery, the fifth pitch. */
export const ROOKERY_BELL_SLOT = 4;
/** Brew bubbles: an offset in seconds, and the starting pitch in hertz. */
const BREW_BUBBLES: ReadonlyArray<readonly [number, number]> = [
  [0, 280],
  [0.12, 340],
  [0.2, 310],
  [0.31, 400],
  [0.38, 460],
];
const BED_LEVEL: Record<Exclude<Ambience, 'off'>, number> = { hearth: 0.09, rain: 0.06 };
const FADE_IN_SECONDS = 2;
const FADE_OUT_SECONDS = 1.2;
const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;

interface Noise {
  white: AudioBuffer;
  brown: AudioBuffer;
}

interface Stage {
  ctx: AudioContext;
  out: GainNode;
  noise: Noise;
}

interface Tone {
  hz: number;
  /** When set, the pitch glides to this value over the note. */
  endHz?: number;
  length: number;
  gain: number;
  wave: OscillatorType;
}

interface Hiss {
  filter: BiquadFilterType;
  hz: number;
  /** When set, the filter sweeps to this value over the sound. */
  endHz?: number;
  q: number;
  length: number;
  gain: number;
  /** Seconds to reach full gain. */
  attack: number;
}

interface Bed {
  kind: Exclude<Ambience, 'off'>;
  out: GainNode;
  loop: AudioBufferSourceNode;
  /** The next crackle, for hearth. 0 when there is none. */
  timer: number;
  stopped: boolean;
}

let stage: Stage | null = null;
let unlocked = false;
let soundOn = false;
let wanted: Ambience = 'off';
let bed: Bed | null = null;
let suspendTimer = 0;

// ---- Setup ------------------------------------------------------------------------------------

/** Two seconds of noise. Brown noise is a leaky integral of white noise, so it sounds like a low rumble. */
function makeNoise(ctx: AudioContext, brown: boolean): AudioBuffer {
  const length = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    if (brown) {
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 3.5;
    } else {
      data[i] = white;
    }
  }
  return buffer;
}

/** The one context and its master gain. Returns null while sound is off or before the first gesture. */
function currentStage(): Stage | null {
  if (!soundOn || !unlocked) return null;
  if (stage === null) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const out = ctx.createGain();
      out.gain.value = MASTER;
      out.connect(ctx.destination);
      stage = { ctx, out, noise: { white: makeNoise(ctx, false), brown: makeNoise(ctx, true) } };
    } catch {
      return null;
    }
  }
  if (stage.ctx.state !== 'running') void stage.ctx.resume();
  return stage;
}

// ---- Voices -----------------------------------------------------------------------------------

/** One oscillator note with a soft attack and a fast release. */
function tone(s: Stage, out: AudioNode, t: number, note: Tone): void {
  const osc = s.ctx.createOscillator();
  const gain = s.ctx.createGain();
  osc.type = note.wave;
  osc.frequency.setValueAtTime(note.hz, t);
  if (note.endHz !== undefined) osc.frequency.exponentialRampToValueAtTime(note.endHz, t + note.length);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(note.gain, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + note.length);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + note.length + 0.05);
}

/** A burst of filtered noise. Starts from a random point in the noise buffer, so repeats differ. */
function hiss(s: Stage, out: AudioNode, t: number, spec: Hiss): void {
  const src = s.ctx.createBufferSource();
  src.buffer = s.noise.white;
  const filter = s.ctx.createBiquadFilter();
  filter.type = spec.filter;
  filter.frequency.setValueAtTime(spec.hz, t);
  if (spec.endHz !== undefined) filter.frequency.exponentialRampToValueAtTime(spec.endHz, t + spec.length);
  filter.Q.value = spec.q;
  const gain = s.ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.linearRampToValueAtTime(spec.gain, t + spec.attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + spec.length);
  src.connect(filter).connect(gain).connect(out);
  // Start at a random point, but never so late that the burst runs past the end of the noise buffer.
  src.start(t, Math.random() * Math.max(0, 1.9 - spec.length));
  src.stop(t + spec.length + 0.05);
}

/** A brass tick: a short bandpass click over a low tone. `pitch` scales both, so the high tick is the same sound. */
function brassClick(s: Stage, out: AudioNode, t: number, pitch: number): void {
  hiss(s, out, t, { filter: 'bandpass', hz: 1200 * pitch, q: 6, length: 0.04, gain: 0.06, attack: 0.002 });
  tone(s, out, t, { hz: 330 * pitch, endHz: 220 * pitch, length: 0.05, gain: 0.03, wave: 'sine' });
}

/** The voice of each short sound. `t` is the start time in the context's clock. */
function voice(name: SoundName, s: Stage, out: AudioNode, t: number): void {
  switch (name) {
    case 'wood-tap':
      hiss(s, out, t, { filter: 'bandpass', hz: 900, q: 4, length: 0.05, gain: 0.09, attack: 0.002 });
      tone(s, out, t, { hz: 170, endHz: 95, length: 0.07, gain: 0.05, wave: 'sine' });
      return;
    case 'chalk-pin':
      hiss(s, out, t, { filter: 'highpass', hz: 3500, q: 0.7, length: 0.03, gain: 0.05, attack: 0.001 });
      tone(s, out, t + 0.004, { hz: 2600, length: 0.02, gain: 0.012, wave: 'sine' });
      return;
    case 'hood-shimmer':
      tone(s, out, t, { hz: 520, endHz: 1040, length: 0.7, gain: 0.018, wave: 'triangle' });
      tone(s, out, t + 0.05, { hz: 780, endHz: 1560, length: 0.65, gain: 0.012, wave: 'triangle' });
      tone(s, out, t + 0.42, { hz: 1568, length: 0.5, gain: 0.012, wave: 'sine' });
      tone(s, out, t + 0.52, { hz: 2093, length: 0.45, gain: 0.008, wave: 'sine' });
      return;
    case 'paper-slide':
      hiss(s, out, t, { filter: 'bandpass', hz: 1400, endHz: 3200, q: 0.9, length: 0.35, gain: 0.04, attack: 0.08 });
      return;
    case 'mist':
      hiss(s, out, t, { filter: 'lowpass', hz: 1600, q: 0.5, length: 1.6, gain: 0.025, attack: 0.5 });
      return;
    case 'brew':
      for (const [offset, hz] of BREW_BUBBLES) {
        tone(s, out, t + offset, { hz, endHz: hz * 1.8, length: 0.1, gain: 0.028, wave: 'sine' });
      }
      return;
    case 'arpeggio':
    case 'chime':
      [523.25, 659.25, 783.99, 1046.5].forEach((hz, index) => {
        tone(s, out, t + index * 0.09, { hz, length: 0.8, gain: 0.04, wave: 'triangle' });
      });
      return;
    case 'brass-click':
      brassClick(s, out, t, 1);
      return;
    case 'brass-click-high':
      brassClick(s, out, t, 1.6);
      return;
    case 'nonogram-open':
      hiss(s, out, t, { filter: 'highpass', hz: 3000, q: 0.7, length: 0.25, gain: 0.03, attack: 0.02 });
      tone(s, out, t, { hz: 220, length: 0.8, gain: 0.05, wave: 'sine' });
      return;
    case 'circuit-open':
      tone(s, out, t, { hz: 392, length: 0.25, gain: 0.05, wave: 'triangle' });
      tone(s, out, t + 0.14, { hz: 523.25, length: 0.3, gain: 0.05, wave: 'triangle' });
      return;
    case 'match-open':
      tone(s, out, t, { hz: 659.25, length: 0.3, gain: 0.04, wave: 'triangle' });
      tone(s, out, t + 0.1, { hz: 783.99, length: 0.3, gain: 0.04, wave: 'triangle' });
      tone(s, out, t + 0.2, { hz: 987.77, length: 0.35, gain: 0.04, wave: 'triangle' });
      return;
    case 'sweeper-open':
      tone(s, out, t, { hz: 110, length: 0.9, gain: 0.06, wave: 'sine' });
      hiss(s, out, t, { filter: 'lowpass', hz: 900, q: 0.5, length: 0.4, gain: 0.02, attack: 0.1 });
      return;
    case 'night-open':
      tone(s, out, t, { hz: 392, length: 1.0, gain: 0.05, wave: 'sine' });
      tone(s, out, t + 0.2, { hz: 587.33, length: 1.2, gain: 0.04, wave: 'sine' });
      hiss(s, out, t, { filter: 'lowpass', hz: 700, q: 0.5, length: 0.5, gain: 0.012, attack: 0.15 });
      return;
    case 'sand-hush':
      hiss(s, out, t, { filter: 'bandpass', hz: 500, endHz: 260, q: 0.8, length: 1.1, gain: 0.035, attack: 0.35 });
      return;
    case 'greenhouse-open':
      tone(s, out, t, { hz: 523.25, length: 0.9, gain: 0.07, wave: 'sine' });
      tone(s, out, t + 0.12, { hz: 659.25, length: 0.9, gain: 0.06, wave: 'sine' });
      tone(s, out, t + 0.26, { hz: 783.99, length: 1.2, gain: 0.05, wave: 'sine' });
      return;
    case 'caw':
      tone(s, out, t, { hz: 780, endHz: 520, length: 0.16, gain: 0.03, wave: 'triangle' });
      tone(s, out, t + 0.18, { hz: 700, endHz: 440, length: 0.2, gain: 0.026, wave: 'triangle' });
      hiss(s, out, t, { filter: 'bandpass', hz: 1500, endHz: 900, q: 2.5, length: 0.38, gain: 0.025, attack: 0.02 });
      return;
    case 'sand-open':
      tone(s, out, t, { hz: 196, length: 1.1, gain: 0.07, wave: 'triangle' });
      tone(s, out, t + 0.18, { hz: 293.66, length: 1.1, gain: 0.05, wave: 'triangle' });
      return;
  }
}

// ---- Public: one-shot sounds ------------------------------------------------------------------

/** Plays one short sound. Does nothing while sound is off or before the first gesture. */
export function playSound(name: SoundName): void {
  const s = currentStage();
  if (!s) return;
  try {
    voice(name, s, s.out, s.ctx.currentTime + 0.02);
  } catch {
    // A browser that refuses a node stays quiet.
  }
}

/** The room bell, one pitch per room slot. Slots past the four pitches use the top one. */
export function playBell(slot: number): void {
  const s = currentStage();
  if (!s) return;
  const index = Math.min(BELL_HZ.length - 1, Math.max(0, Math.round(slot)));
  const hz = BELL_HZ[index];
  const t = s.ctx.currentTime + 0.02;
  try {
    tone(s, s.out, t, { hz, length: 2.2, gain: 0.05, wave: 'sine' });
    tone(s, s.out, t, { hz: hz * 2.76, length: 1.2, gain: 0.012, wave: 'sine' });
    tone(s, s.out, t, { hz: hz * 5.4, length: 0.6, gain: 0.004, wave: 'sine' });
  } catch {
    // A browser that refuses a node stays quiet.
  }
}

// ---- Public: settings -------------------------------------------------------------------------

/** Turns sound on or off. Off stops the ambience and quiets every later call. */
export function setSoundEnabled(enabled: boolean): void {
  if (enabled === soundOn) return;
  soundOn = enabled;
  window.clearTimeout(suspendTimer);
  syncBed();
  if (!enabled && stage) {
    // Suspend the context once the ambience has faded, so the audio device is released.
    suspendTimer = window.setTimeout(() => {
      if (!soundOn && stage) void stage.ctx.suspend();
    }, (FADE_OUT_SECONDS + 0.3) * 1000);
  }
}

/** Sets the ambience. Only a change starts or stops a bed. */
export function setAmbience(kind: Ambience): void {
  if (kind === wanted) return;
  wanted = kind;
  syncBed();
}

// ---- Ambience ---------------------------------------------------------------------------------

/** Brings the playing bed in line with the settings. Called only when a setting changes, or at the first gesture. */
function syncBed(): void {
  const want: Ambience = soundOn && unlocked ? wanted : 'off';
  const current: Ambience = bed ? bed.kind : 'off';
  if (current === want) return;
  if (bed) {
    stopBed(bed);
    bed = null;
  }
  if (want === 'off') return;
  const s = currentStage();
  if (!s) return;
  bed = startBed(want, s);
}

function startBed(kind: Exclude<Ambience, 'off'>, s: Stage): Bed {
  const now = s.ctx.currentTime;
  const out = s.ctx.createGain();
  out.gain.setValueAtTime(0.0001, now);
  out.gain.exponentialRampToValueAtTime(BED_LEVEL[kind], now + FADE_IN_SECONDS);
  out.connect(s.out);

  const loop = s.ctx.createBufferSource();
  loop.loop = true;
  const filter = s.ctx.createBiquadFilter();
  if (kind === 'hearth') {
    loop.buffer = s.noise.brown;
    filter.type = 'lowpass';
    filter.frequency.value = 480;
  } else {
    loop.buffer = s.noise.white;
    filter.type = 'bandpass';
    filter.frequency.value = 2200;
    filter.Q.value = 0.5;
  }
  loop.connect(filter).connect(out);
  loop.start(now);

  const started: Bed = { kind, out, loop, timer: 0, stopped: false };
  if (kind === 'hearth') scheduleCrackle(started, s);
  return started;
}

/** Fades a bed out, then releases its nodes. The fade runs on the audio clock. */
function stopBed(b: Bed): void {
  b.stopped = true;
  window.clearTimeout(b.timer);
  const now = b.out.context.currentTime;
  b.out.gain.cancelScheduledValues(now);
  b.out.gain.setValueAtTime(Math.max(0.0001, b.out.gain.value), now);
  b.out.gain.exponentialRampToValueAtTime(0.0001, now + FADE_OUT_SECONDS);
  window.setTimeout(() => {
    try {
      b.loop.stop();
    } catch {
      // Already stopped.
    }
    b.out.disconnect();
  }, (FADE_OUT_SECONDS + 0.2) * 1000);
}

/** A few random pops from the fire, each 0.9 to 3.5 seconds apart. One timer at a time, so they never stack. */
function scheduleCrackle(b: Bed, s: Stage): void {
  b.timer = window.setTimeout(() => {
    if (b.stopped) return;
    const t0 = s.ctx.currentTime + 0.01;
    const pops = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < pops; i += 1) {
      const at = t0 + i * (0.012 + Math.random() * 0.03);
      const src = s.ctx.createBufferSource();
      src.buffer = s.noise.white;
      const high = s.ctx.createBiquadFilter();
      high.type = 'highpass';
      high.frequency.value = 1400 + Math.random() * 1800;
      const gain = s.ctx.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.12 + Math.random() * 0.12, at + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.02 + Math.random() * 0.03);
      src.connect(high).connect(gain).connect(b.out);
      src.start(at, Math.random());
      src.stop(at + 0.06);
    }
    scheduleCrackle(b, s);
  }, 900 + Math.random() * 2600);
}

// ---- The first gesture ------------------------------------------------------------------------

function onGesture(): void {
  if (unlocked) return;
  unlocked = true;
  for (const type of GESTURES) window.removeEventListener(type, onGesture, true);
  syncBed();
}

if (typeof window !== 'undefined') {
  for (const type of GESTURES) window.addEventListener(type, onGesture, true);
}
