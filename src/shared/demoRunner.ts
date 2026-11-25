// The demo runner: a fake agent that moves through its states on chained timers. It needs
// neither kiro-cli nor credits. Timers come from the Adapter, so this file stays plain
// TypeScript: no vscode, no DOM, no node: imports.

import type { Adapter, RunnerHandle, RunnerHooks } from './studioCore';
import type { Session } from './types';

export interface DemoContext {
  /** Count of demo agents started, counting this one from 1. Even counts ask for approval before the command. */
  demoIndex: number;
  /** The Adapter's timer. Returns a function that cancels the timer. */
  setTimer: Adapter['setTimer'];
}

interface DemoFile {
  path: string;
  added: number;
  removed: number;
}

/** Fixed fake diff counts, so every demo run reports the same numbers. */
const LANTERN_FILE: DemoFile = { path: 'src/lantern.ts', added: 18, removed: 4 };
/** Nothing removed makes it a created file in the dossier. */
const NOTES_FILE: DemoFile = { path: 'docs/notes.md', added: 7, removed: 0 };
const DEMO_FILES: readonly DemoFile[] = [LANTERN_FILE, NOTES_FILE];

const COMMAND = 'npm test';
const COMMAND_SECONDS = 4;
const RISKY_PROMPT = /\b(deploy|delete|install|push)\b/i;

interface Beat {
  /** Seconds to wait after the previous beat. */
  seconds: number;
  run: () => void;
}

/**
 * Starts a demo run for a session. The session's task is the prompt. The run moves through
 * arrival, reading, thinking, two edits and a command, then reports done. A pause before the
 * command asks for approval when the demo count is even or the prompt has a risky word. The
 * returned handle answers the approval and cancels the run.
 */
export function startDemo(session: Session, hooks: RunnerHooks, ctx: DemoContext): RunnerHandle {
  const pauseBeforeCommand = ctx.demoIndex % 2 === 0 || RISKY_PROMPT.test(session.task);
  let cancelled = false;
  let awaitingApproval = false;
  let cancelPending: (() => void) | undefined;

  /** Runs `run` after `seconds`. Only one timer is pending at a time. */
  const later = (seconds: number, run: () => void): void => {
    cancelPending = ctx.setTimer(() => {
      cancelPending = undefined;
      if (!cancelled) {
        run();
      }
    }, seconds * 1000);
  };

  const edit = (file: DemoFile): void => {
    hooks.touch(file.path);
    hooks.setState('editing', `Editing ${file.path}`);
  };

  const beats: readonly Beat[] = [
    { seconds: 0, run: () => hooks.setState('spawning', 'Arriving at the door') },
    { seconds: 2, run: () => hooks.setState('hood-reveal', 'Lifting the hood') },
    { seconds: 2, run: () => hooks.setState('walking-to-board', 'Walking to the task board') },
    { seconds: 2, run: () => hooks.setState('picking-up-note', 'Taking the note') },
    { seconds: 2, run: () => hooks.setState('walking-to-desk', 'Walking to the desk') },
    { seconds: 2, run: () => hooks.setState('reading', 'Reading the code') },
    { seconds: 4, run: () => hooks.setState('thinking', 'Thinking it through') },
    { seconds: 4, run: () => edit(LANTERN_FILE) },
    { seconds: 4, run: () => edit(NOTES_FILE) },
  ];

  const playBeat = (index: number): void => {
    const beat = beats[index];
    if (beat === undefined) {
      // All the edits are done. The command step comes four seconds later.
      later(COMMAND_SECONDS, commandStep);
      return;
    }
    later(beat.seconds, () => {
      beat.run();
      playBeat(index + 1);
    });
  };

  const commandStep = (): void => {
    if (!pauseBeforeCommand) {
      runCommand();
      return;
    }
    awaitingApproval = true;
    hooks.askApproval(COMMAND);
  };

  const runCommand = (): void => {
    hooks.setState('running-command', `Running ${COMMAND}`);
    hooks.log(`$ ${COMMAND}`);
    later(COMMAND_SECONDS, finish);
  };

  const finish = (): void => {
    for (const file of DEMO_FILES) {
      hooks.diff(file.path, file.added, file.removed);
    }
    hooks.log('Finished. Ready for review.');
    hooks.finish();
  };

  playBeat(0);

  return {
    answer(allow: boolean): void {
      if (cancelled || !awaitingApproval) {
        return;
      }
      awaitingApproval = false;
      if (allow) {
        runCommand();
      } else {
        hooks.log(`Skipped ${COMMAND}`);
        finish();
      }
    },
    cancel(): void {
      cancelled = true;
      awaitingApproval = false;
      cancelPending?.();
      cancelPending = undefined;
    },
  };
}
