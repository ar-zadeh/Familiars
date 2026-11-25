// Short sounds, all synthesised with Web Audio. There is no audio file and no network request.
// The audio context exists only while a sound plays: it is made on demand and closed when the last
// sound has faded, so nothing is held open while the house is quiet.

/** Names a game's registry entry can use for its opening sound. */
export type SoundName = 'greenhouse-open' | 'sand-open';

interface Note {
  /** Frequency in hertz. */
  hz: number;
  /** Seconds after the sound starts. */
  at: number;
  /** Seconds the note rings. */
  length: number;
  gain: number;
  wave: OscillatorType;
}

/** A few soft bell notes for each sound. */
const NOTES: Record<SoundName, readonly Note[]> = {
  'greenhouse-open': [
    { hz: 523.25, at: 0, length: 0.9, gain: 0.07, wave: 'sine' },
    { hz: 659.25, at: 0.12, length: 0.9, gain: 0.06, wave: 'sine' },
    { hz: 783.99, at: 0.26, length: 1.2, gain: 0.05, wave: 'sine' },
  ],
  'sand-open': [
    { hz: 196, at: 0, length: 1.1, gain: 0.07, wave: 'triangle' },
    { hz: 293.66, at: 0.18, length: 1.1, gain: 0.05, wave: 'triangle' },
  ],
};

let context: AudioContext | null = null;
let playing = 0;

/** Plays a sound when sound is on. Does nothing when Web Audio is missing. */
export function playSound(name: SoundName, enabled: boolean): void {
  const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!enabled || !Audio) return;
  try {
    context ??= new Audio();
    void context.resume();
    const ctx = context;
    const start = ctx.currentTime + 0.02;
    let end = 0;
    for (const note of NOTES[name]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.wave;
      osc.frequency.value = note.hz;
      const t0 = start + note.at;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(note.gain, t0 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + note.length + 0.05);
      end = Math.max(end, note.at + note.length + 0.1);
    }
    playing += 1;
    window.setTimeout(() => {
      playing -= 1;
      if (playing === 0 && context) {
        void context.close();
        context = null;
      }
    }, (end + 0.1) * 1000);
  } catch {
    // A browser that refuses audio just stays quiet.
  }
}
