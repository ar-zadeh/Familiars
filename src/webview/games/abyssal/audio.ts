/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * audio.ts: port of source/src/audio.js, the procedural underwater ambience (no sample files).
 * A fixed Web Audio graph, built on the first key / click inside the dive and driven by a 10 Hz timer, not the
 * frame loop. Layers: rumble, surface wash, water rush (follows the diver's speed), drone, bubbles, chimes and
 * distant whale calls. Changes from the original:
 *  - quieter master level (the manor's own sounds are soft foley), and a treasure-found chime;
 *  - its own random numbers (Math.random): the world generator's stream must not be disturbed mid-build;
 *  - it runs only while the dive is visible and not paused, follows the manor's sound setting, and closes its
 *    AudioContext when the game closes.
 */

const VOL = 0.32;
const rand = Math.random;
const rr = (a: number, b: number): number => a + (b - a) * rand();

interface Voice {
  p: StereoPannerNode;
  g: GainNode;
  o: OscillatorNode;
}

export class DiveAudio {
  private ac: AudioContext | null = null;
  private out: GainNode | null = null;
  private wet: ConvolverNode | null = null;
  private update: (() => void) | null = null;
  private timer = 0;
  private running = false;
  private enabled: boolean;
  muted = false;

  /** cam() returns the diver position (x, y, z) for the speed-following water rush. */
  constructor(private readonly cam: () => ArrayLike<number>, enabled: boolean) {
    this.enabled = enabled;
  }

  /** Call from a user gesture (key / pointer): builds the graph once and resumes it. */
  wake(): void {
    if (!this.enabled || this.muted || !this.running) return;
    try {
      if (!this.ac) this.build();
      const ac = this.ac;
      if (ac && ac.state === 'suspended' && !document.hidden) void ac.resume();
    } catch {
      // Audio is optional; a browser that refuses it keeps the dive silent.
    }
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.applyLevel();
  }

  /** Running = the dive is on screen and not paused. Off suspends the context and stops the timer. */
  setRunning(on: boolean): void {
    this.running = on;
    const ac = this.ac;
    if (on) {
      if (ac && this.enabled && !this.muted && ac.state === 'suspended') void ac.resume().catch(() => undefined);
      this.startTimer();
    } else {
      this.stopTimer();
      if (ac && ac.state === 'running') void ac.suspend().catch(() => undefined);
    }
  }

  /** M: mutes / unmutes the dive. A no-op while the manor's sound setting is off. */
  toggleMute(): boolean {
    if (!this.enabled) return this.muted;
    this.muted = !this.muted;
    this.applyLevel();
    if (!this.muted) this.wake();
    return this.muted;
  }

  /** A soft two-note chime (rising fifth) for a found treasure. */
  chime(): void {
    const ac = this.ac, out = this.out, wet = this.wet;
    if (!ac || !out || !wet || !this.enabled || this.muted) return;
    const t = ac.currentTime + 0.03;
    const notes = [587.33, 880];
    notes.forEach((f, i) => {
      const at = t + i * 0.16;
      for (const [mul, vol, type] of [[1, 0.16, 'sine'], [2, 0.05, 'sine'], [3.01, 0.025, 'triangle']] as const) {
        const o = new OscillatorNode(ac, { type, frequency: f * mul });
        const g = new GainNode(ac, { gain: 0 });
        o.connect(g);
        g.connect(out);
        g.connect(wet);
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(vol, at + 0.012);
        g.gain.setTargetAtTime(0, at + 0.012, 0.55);
        o.start(at);
        o.stop(at + 3.5);
        o.onended = () => {
          o.disconnect();
          g.disconnect();
        };
      }
    });
  }

  dispose(): void {
    this.stopTimer();
    this.running = false;
    const ac = this.ac;
    this.ac = null;
    this.out = null;
    this.wet = null;
    this.update = null;
    if (ac) void ac.close().catch(() => undefined);
  }

  private applyLevel(): void {
    const ac = this.ac, out = this.out;
    if (!ac || !out) return;
    const on = this.enabled && !this.muted;
    out.gain.setTargetAtTime(on ? VOL : 0, ac.currentTime, 0.08);
    if (!on) {
      // let the fade finish, then stop the clock so a silent dive costs nothing
      window.setTimeout(() => {
        if (this.ac === ac && !(this.enabled && !this.muted) && ac.state === 'running') void ac.suspend().catch(() => undefined);
      }, 400);
    } else if (this.running && ac.state === 'suspended') {
      void ac.resume().catch(() => undefined);
    }
  }

  private startTimer(): void {
    if (!this.timer && this.update) this.timer = window.setInterval(() => this.update && this.update(), 100);
  }

  private stopTimer(): void {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = 0;
  }

  private build(): void {
    const ac = new AudioContext({ latencyHint: 'playback' });
    this.ac = ac;
    const sr = ac.sampleRate;
    const link = (n: AudioNode, to: Array<AudioNode | AudioParam>): void => {
      for (const d of to) {
        if (d instanceof AudioParam) n.connect(d);
        else n.connect(d);
      }
    };
    const G = (gain: number, ...to: Array<AudioNode | AudioParam>): GainNode => {
      const n = new GainNode(ac, { gain });
      link(n, to);
      return n;
    };
    const BQ = (type: BiquadFilterType, frequency: number, Q: number, ...to: Array<AudioNode | AudioParam>): BiquadFilterNode => {
      const n = new BiquadFilterNode(ac, { type, frequency, Q });
      link(n, to);
      return n;
    };
    const OSC = (o: OscillatorOptions, ...to: Array<AudioNode | AudioParam>): OscillatorNode => {
      const n = new OscillatorNode(ac, o);
      link(n, to);
      n.start();
      return n;
    };
    const lfo = (frequency: number, depth: number, to: AudioParam): OscillatorNode => OSC({ frequency }, G(depth, to));
    const noise = (secs: number, f: (d: Float32Array, n: number) => void): AudioBuffer => {
      const n = (sr * secs) | 0, b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr });
      f(b.getChannelData(0), n);
      f(b.getChannelData(1), n);
      return b;
    };
    // seamless brown noise loop (the end cross-fades into the start)
    const nb = noise(11, (d, n) => {
      for (let i = 0, b = 0; i < n + 4096; i++) {
        b = (b + 0.02 * (rand() * 2 - 1)) / 1.02;
        if (i < n) d[i] = b * 3.5;
        else {
          const k = (i - n) / 4096;
          d[i - n] = d[i - n] * k + b * 3.5 * (1 - k);
        }
      }
    });
    // reverb impulse: 5 s of noise that fades out and gets darker
    const ir = noise(5, (d, n) => {
      for (let i = 0, b = 0; i < n; i++) {
        const t = i / sr;
        b += (rand() * 2 - 1 - b) * (0.04 + 0.5 * Math.exp(-t * 2));
        d[i] = b * (1 - Math.exp(-t * 30)) * Math.exp(-t * 1.5) * (1 - i / n);
      }
    });
    const lim = new DynamicsCompressorNode(ac, { threshold: -6, knee: 6, ratio: 20, attack: 0.003, release: 0.3 });
    lim.connect(ac.destination);
    const out = G(0, lim);
    const wet = new ConvolverNode(ac, { buffer: ir });
    wet.connect(out);
    this.out = out;
    this.wet = wet;
    const src = (playbackRate: number, ...to: AudioNode[]): AudioBufferSourceNode => {
      const n = new AudioBufferSourceNode(ac, { buffer: nb, loop: true, playbackRate });
      link(n, to);
      n.start();
      return n;
    };
    // rumble
    const rum = G(0.34, out);
    src(1, BQ('lowpass', 150, 0.7, rum));
    lfo(0.07, 0.11, rum.gain);
    lfo(0.113, 0.08, rum.gain);
    // surface wash + water rush: the same noise played at another speed, so the loops never line up
    const wash = G(0.25, out), wave = G(1, wash), rush = G(0, out), rushF = BQ('bandpass', 300, 0.9, rush);
    src(0.63, BQ('bandpass', 420, 0.5, wave), rushF);
    lfo(0.09, 0.3, wave.gain);
    lfo(0.151, 0.25, wave.gain);
    // drone: stacked fifths on D, each note a pair of slightly detuned sines that slowly beat
    const pad = G(1, out, G(1.5, wet));
    [73.42, 110, 164.81, 246.94, 369.99].forEach((f, i) => {
      const g = G(0.022 - i * 0.003, pad);
      OSC({ frequency: f }, g);
      OSC({ frequency: f + rr(0.03, 0.11) }, g);
    });
    // pooled voices: oscillator -> envelope -> pan -> dry + reverb
    const pool = (n: number, send: number, type: OscillatorType = 'sine'): Voice[] =>
      Array.from({ length: n }, () => {
        const p = new StereoPannerNode(ac, {});
        link(p, [out, G(send, wet)]);
        const g = G(0, p);
        return { p, g, o: OSC({ type }, g) };
      });
    const bub = pool(4, 0.12), chime = pool(3, 1.2), whale = pool(2, 2, 'triangle');
    // one note: pitch glides f0 -> f1 over dur, level rises to vol in att then dies away
    const play = (vs: Voice[], t: number, f0: number, f1: number, dur: number, vol: number, att: number): void => {
      const v = vs.shift()!;
      vs.push(v);
      const f = v.o.frequency, g = v.g.gain;
      v.p.pan.setValueAtTime(rr(-0.7, 0.7), t);
      f.setValueAtTime(f0, t);
      f.exponentialRampToValueAtTime(f1, t + dur);
      g.setValueAtTime(0, t);
      g.linearRampToValueAtTime(vol, t + att);
      g.setTargetAtTime(0, t + att, (dur - att) / 5);
    };
    const NOTES = [0, 2, 5, 7, 9, 12, 14, 17, 19]; // D major pentatonic, in semitones above A4
    const c0 = this.cam();
    let lt = ac.currentTime, tB = lt + 1.5, tC = lt + 5, tW = lt + 12, lx = c0[0], ly = c0[1], lz = c0[2];
    out.gain.setTargetAtTime(this.enabled && !this.muted ? VOL : 0, lt, 1);
    this.update = () => {
      const now = ac.currentTime, t = now + 0.05, dt = now - lt;
      if (dt <= 0) return;
      const c = this.cam();
      let v = Math.hypot(c[0] - lx, c[1] - ly, c[2] - lz) / dt;
      if (v > 60) v = 0; // ignore jumps to a viewpoint
      lt = now;
      lx = c[0];
      ly = c[1];
      lz = c[2];
      rush.gain.setTargetAtTime(0.5 * Math.pow(Math.min(v / 26, 1), 1.2), t, 0.3);
      rushF.frequency.setTargetAtTime(220 + v * 14, t, 0.3);
      const s = Math.min(Math.max(1 + ly / 30, 0), 1);
      wash.gain.setTargetAtTime(0.25 + 0.55 * s * s, t, 0.5);
      if (t > tB) { // a burst of 1-6 bubbles: short rising blips, smaller bubbles higher and shorter
        let tt = t;
        for (let n = (1 + rand() * rand() * 6) | 0; n--; ) {
          const f = rr(380, 1300);
          play(bub, tt, f, f * rr(1.4, 2.2), 0.05 + 40 / f, rr(0.03, 0.08), 0.006);
          tt += rr(0.07, 0.2);
        }
        tB = tt + rr(0.5, 5);
      }
      if (t > tC) {
        const f = 440 * Math.pow(2, NOTES[(rand() * 9) | 0] / 12);
        play(chime, t, f, f, 5, rr(0.02, 0.04), 0.03);
        tC = t + rr(2.5, 9);
      }
      if (t > tW) { // a phrase of 2-3 slow glides
        let tt = t;
        for (let n = (2 + rand() * 2) | 0; n--; ) {
          const f = rr(170, 380), d = rr(1.6, 3.2);
          play(whale, tt, f, f * rr(0.6, 1.7), d, 0.08, d * 0.4);
          tt += d * 0.8;
        }
        tW = tt + rr(20, 50);
      }
    };
    if (this.running) this.startTimer();
  }
}
