// The Night Workshop for hosts without kiro-cli (the browser preview and the pages demo): an in-memory store and
// scripted turns. The Builder "writes" the Sample_Game, so the whole flow can be seen: crew at work, validation,
// shipping, the parcel, the card, Play, Keep and Discard. Nothing here uses a credit.

import { SAMPLE_MANIFEST, SAMPLE_SOURCE } from 'night-assets';
import type { NightFile, NightStore, NightTurnHandle, NightTurnRequest, NightTurnSink } from './nightRun';
import type { NightRole } from './types';

type Timer = (fn: () => void, ms: number) => () => void;

export interface MemoryStore extends NightStore {
  /** Writes a file into the workbench, as a crew member's edit would. */
  writeWorkbench(name: string, text: string): void;
}

function bytes(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** A NightStore that lives in memory. */
export function createMemoryStore(): MemoryStore {
  let index: string | undefined;
  let workbench = new Map<string, string>();
  const folders = new Map<string, Map<string, string>>();
  const key = (kind: string, id: string): string => `${kind}/${id}`;
  const read = (map: Map<string, string> | undefined, name: string, max: number): NightFile | undefined => {
    const text = map?.get(name);
    if (text === undefined) return undefined;
    return bytes(text) > max ? { text: '', oversize: true } : { text, oversize: false };
  };
  return {
    async readIndex() {
      return index;
    },
    async writeIndex(text) {
      index = text;
    },
    async prepareWorkbench(files) {
      workbench = new Map(Object.entries(files));
    },
    async readWorkbenchFile(name, max) {
      return read(workbench, name, max);
    },
    async readGameFile(kind, id, name, max) {
      return read(folders.get(key(kind, id)), name, max);
    },
    async writeFolder(kind, id, files) {
      folders.set(key(kind, id), new Map(Object.entries(files)));
    },
    async removeFolder(kind, id) {
      folders.delete(key(kind, id));
    },
    writeWorkbench(name, text) {
      workbench.set(name, text);
    },
  };
}

const DESIGN_NOTE = `# Moth Meadow

A calm sandbox for a night field. There is no goal, no score and no way to lose.

- **Play:** click or press space to light a small lantern. Moths drift to the nearest light and circle it slowly. Click a lantern to put it out; press u to take the last one back.
- **Keyboard:** arrows move a ring, space or Enter lights a lantern.
- **Saved:** the lanterns, on every action.
- **Reduced motion:** the moths hold still beside their lanterns.
- **Look:** Candlelit Ink: ink background, candle-amber lanterns, bone moths.
`;

const MORNING_NOTE = `**Moth Meadow** is a quiet field. Light a few lanterns and watch nine moths find them.

How to play: click or press space to light a lantern, click a lantern to put it out. Arrow keys move the ring.

The crew is unsure about: how the moths look on a very small screen.
`;

const HAND_OFF: Record<NightRole, string> = {
  scout: 'Design note written: Moth Meadow, a lantern sandbox with no goal. Builder: keep every action saved.',
  builder: 'game.js and manifest.json written against the game API. Tester: nothing known to be wrong.',
  tester: 'The validator passed, so nothing needed fixing.',
  reviewer: 'Checked against the design note and the guardrails. Morning note written.',
};

/** Plays one scripted turn of about four seconds. `write` puts a file into the in-memory workbench. */
export function playDemoTurn(
  req: NightTurnRequest,
  sink: NightTurnSink,
  write: (name: string, text: string) => void,
  setTimer: Timer,
): NightTurnHandle {
  const cancels: Array<() => void> = [];
  let stopped = false;
  const at = (ms: number, fn: () => void): void => {
    cancels.push(
      setTimer(() => {
        if (!stopped) fn();
      }, ms),
    );
  };
  switch (req.role) {
    case 'scout':
      at(100, () => sink.activity('reading', 'Reading the game API'));
      at(1200, () => sink.activity('reading', 'Reading the built-in games'));
      at(2300, () => sink.activity('thinking', 'Sketching a calm design'));
      at(3300, () => {
        write('design.md', DESIGN_NOTE);
        sink.touch('design.md');
      });
      break;
    case 'builder':
      at(100, () => sink.activity('reading', 'Reading design.md'));
      at(1200, () => sink.activity('editing', 'Writing game.js'));
      at(2600, () => {
        write('game.js', SAMPLE_SOURCE);
        sink.touch('game.js');
      });
      at(3200, () => {
        write('manifest.json', SAMPLE_MANIFEST);
        sink.touch('manifest.json');
      });
      break;
    case 'tester':
      at(300, () => sink.activity('thinking', 'Reading the validation report'));
      break;
    case 'reviewer':
      at(100, () => sink.activity('reading', 'Checking the game against the guardrails'));
      at(1600, () => sink.activity('editing', 'Writing the morning note'));
      at(2800, () => {
        write('morning-note.md', MORNING_NOTE);
        sink.touch('morning-note.md');
      });
      break;
  }
  at(4000, () => sink.finished({ finalText: HAND_OFF[req.role] }));
  return {
    cancel() {
      stopped = true;
      for (const cancel of cancels) cancel();
    },
  };
}