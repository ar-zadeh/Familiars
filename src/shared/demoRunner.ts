// The demo runner: a fake agent that moves through its states on chained timers. It needs
// neither kiro-cli nor credits. Timers come from the Adapter, so this file stays plain
// TypeScript: no vscode, no DOM, no node: imports.

import type { Adapter, RunnerHandle, RunnerHooks } from './studioCore';
import type { MemberRunHandle, MemberRunHooks, MemberRunRequest } from './crewRun';
import type { ToolKind } from './status';
import type { Role, Session } from './types';

export interface DemoContext {
  /** Count of demo agents started, counting this one from 1. Even counts ask for approval before the command. */
  demoIndex: number;
  /** Whether the demo may pause for a fake approval. Off, it never asks. */
  asksPermission: boolean;
  /** The Adapter's timer. Returns a function that cancels the timer. */
  setTimer: Adapter['setTimer'];
  /** True for a reviewer: it reads, and reports a verdict. Its first report asks for changes, and a second one approves. */
  reviewer?: boolean;
}

export interface DemoFile {
  path: string;
  added: number;
  removed: number;
}

/** Fixed fake diff counts, so every demo run reports the same numbers. */
const LANTERN_FILE: DemoFile = { path: 'src/lantern.ts', added: 18, removed: 4 };
/** Nothing removed makes it a created file in the dossier. */
const NOTES_FILE: DemoFile = { path: 'docs/notes.md', added: 7, removed: 0 };
const DEMO_FILES: readonly DemoFile[] = [LANTERN_FILE, NOTES_FILE];

/** What the demo builder reports: markdown, so the dossier's renderer has every kind of block to show. */
const BUILDER_REPORT = [
  '## Lantern glow settled',
  '',
  'I changed how the lantern glow behaves and left every public name alone.',
  '',
  '- **`src/lantern.ts`**: the glow now settles instead of flickering for ever.',
  '- **`docs/notes.md`**: a short note on the new behaviour.',
  '',
  'What I did:',
  '',
  '1. Read the flicker code.',
  '2. Replaced the timer with a damped curve.',
  '3. Ran `npm test`, which passed.',
  '',
  '```ts',
  'const glow = settle(previous, target, 0.18);',
  '```',
].join('\n');

const BUILDER_FIX_REPORT = [
  '## Fixed both findings',
  '',
  '1. **`src/lantern.ts`**: `settle()` now returns the target when the lantern is already lit.',
  '2. **`docs/notes.md`**: the note says "under half a second", which is what 0.18 per frame gives.',
  '',
  'Ran `npm test` again. It passes.',
].join('\n');

/** The demo reviewer's first report: it asks for changes, with two findings. */
const REVIEWER_REPORT = [
  '## Review of the lantern change',
  '',
  'The glow settles as asked, but two things need another look. Neither needs a redesign.',
  '',
  'Verdict: Changes needed',
  '',
  '1. **`src/lantern.ts:42`**: `settle()` divides by `target - previous`, which is zero when the lantern is already lit. Fix: return `target` when the two are equal.',
  '2. **`docs/notes.md:7`**: the note says the glow settles in "about a second", but 0.18 per frame is under half a second. Fix: change the number in the note.',
].join('\n');

/** The demo reviewer's report after the builder fixed the findings. */
const REVIEWER_AGAIN_REPORT = [
  '## Second look',
  '',
  'Both findings are fixed: `settle()` handles the lit lantern, and the note matches the code.',
  '',
  'Verdict: Approve',
].join('\n');

const COMMAND = 'npm test';
const COMMAND_SECONDS = 4;
export const RISKY_PROMPT = /\b(deploy|delete|install|push)\b/i;

interface Beat {
  /** Seconds to wait after the previous beat. */
  seconds: number;
  run: () => void;
}

/**
 * Starts a demo run for a session. The session's task is the prompt. The run moves through
 * arrival, reading, thinking, two edits and a command, then reports done. A pause before the
 * command asks for approval when ctx.asksPermission is on and the demo count is even or the prompt has a risky word. The
 * returned handle answers the approval and cancels the run.
 */
export function startDemo(session: Session, hooks: RunnerHooks, ctx: DemoContext): RunnerHandle {
  const pauseBeforeCommand = ctx.asksPermission && (ctx.demoIndex % 2 === 0 || RISKY_PROMPT.test(session.task));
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

  const reviewer = ctx.reviewer === true;
  /** A finished run can take a follow-up. Set while the run is over. */
  let over = false;
  /** How many times the reviewer has reported, so the second report approves. */
  let reports = 0;

  const arrival: readonly Beat[] = [
    { seconds: 0, run: () => hooks.setState('spawning', 'Arriving at the door') },
    { seconds: 2, run: () => hooks.setState('hood-reveal', 'Lifting the hood') },
    { seconds: 2, run: () => hooks.setState('walking-to-board', 'Walking to the task board') },
    { seconds: 2, run: () => hooks.setState('picking-up-note', 'Taking the note') },
    { seconds: 2, run: () => hooks.setState('walking-to-desk', 'Walking to the desk') },
    { seconds: 2, run: () => hooks.setState('reading', 'Reading the code') },
  ];
  const beats: readonly Beat[] = reviewer
    ? [
        ...arrival,
        { seconds: 3, run: () => hooks.setState('reading', 'Reading src/lantern.ts') },
        { seconds: 3, run: () => hooks.setState('thinking', 'Weighing what it found') },
      ]
    : [
        ...arrival,
        { seconds: 4, run: () => hooks.setState('thinking', 'Thinking it through') },
        { seconds: 4, run: () => edit(LANTERN_FILE) },
        { seconds: 4, run: () => edit(NOTES_FILE) },
      ];

  const playBeat = (index: number): void => {
    const beat = beats[index];
    if (beat === undefined) {
      // All the edits are done. The command step comes four seconds later. A reviewer has no command.
      later(reviewer ? 2 : COMMAND_SECONDS, reviewer ? finish : commandStep);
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
    over = true;
    if (reviewer) {
      reports += 1;
      hooks.log('Finished the review.');
      hooks.finish(undefined, reports === 1 ? REVIEWER_REPORT : REVIEWER_AGAIN_REPORT);
      return;
    }
    for (const file of DEMO_FILES) {
      hooks.diff(file.path, file.added, file.removed);
    }
    hooks.log('Finished. Ready for review.');
    hooks.finish('Lantern glow settled', BUILDER_REPORT);
  };

  /** A follow-up: a builder fixes things for a few seconds, and a reviewer looks again. */
  const followUp = (): void => {
    if (cancelled || !over) {
      return;
    }
    over = false;
    hooks.setState('thinking', 'Thinking it through');
    if (reviewer) {
      later(2, () => {
        hooks.setState('reading', 'Reading src/lantern.ts');
        later(3, finish);
      });
      return;
    }
    later(2, () => {
      edit(LANTERN_FILE);
      later(3, () => {
        over = true;
        hooks.diff(LANTERN_FILE.path, 2, 1);
        hooks.log('Fixed the findings.');
        hooks.finish('Fixed both findings', BUILDER_FIX_REPORT);
      });
    });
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
    followUp,
    cancel(): void {
      cancelled = true;
      awaitingApproval = false;
      cancelPending?.();
      cancelPending = undefined;
    },
  };
}

// ---- Demo crew members ----

/** The canned hand-off note each Role finishes with. */
export const DEMO_NOTES: Record<Role, string> = {
  scout:
    'Plan: the lantern flicker lives in src/lantern.ts. Change the glow in one place, keep the public names, and leave the tests alone until the change lands.',
  builder:
    'Built the change following the plan. The glow now settles in src/lantern.ts and no public name moved. The existing command still passes.',
  tester:
    'Added three focused tests for the lantern glow: the steady case, the flicker case and the unlit case. All three pass.',
  reviewer:
    'Reviewed the diff: no regressions found. One comment left on a long line in src/lantern.ts, nothing that blocks sign-off.',
  scribe:
    'Updated the README section on the lantern glow so it matches the new behaviour. No other docs needed a change.',
};

/** Fake diff counts per Role. The scout is told not to edit, so it has none. */
export const DEMO_DIFFS: Record<Role, readonly DemoFile[]> = {
  scout: [],
  builder: [{ path: 'src/lantern.ts', added: 18, removed: 4 }],
  tester: [{ path: 'tests/lantern.test.ts', added: 31, removed: 0 }],
  reviewer: [{ path: 'src/lantern.ts', added: 3, removed: 1 }],
  scribe: [{ path: 'README.md', added: 9, removed: 2 }],
};

/**
 * The fake diff of a demo crew run: the counts of every member's Role, with a repeated path
 * summed. A crew with no edits still reports one file, so a demo run always has a change.
 */
export function demoDiffs(roles: readonly Role[]): DemoFile[] {
  const byPath = new Map<string, DemoFile>();
  for (const role of roles) {
    for (const file of DEMO_DIFFS[role]) {
      const sum = byPath.get(file.path);
      if (sum === undefined) {
        byPath.set(file.path, { ...file });
      } else {
        sum.added += file.added;
        sum.removed += file.removed;
      }
    }
  }
  return byPath.size === 0 ? [{ ...NOTES_FILE }] : [...byPath.values()];
}

const MEMBER_TOOL_KIND: Record<Role, ToolKind> = {
  scout: 'reading',
  builder: 'editing',
  tester: 'running-command',
  reviewer: 'reading',
  scribe: 'editing',
};

/** The files a member touches, so the review sees them. */
const MEMBER_TOUCHES: Record<Role, readonly string[]> = {
  scout: ['src/lantern.ts'],
  builder: ['src/lantern.ts'],
  tester: ['tests/lantern.test.ts'],
  reviewer: ['src/lantern.ts'],
  scribe: ['README.md'],
};

/**
 * Starts a demo run of one crew member. It takes 7 seconds. The first crow asks for approval
 * before its command when ctx.asksPermission is on and the orders hold a risky word. The returned handle answers that
 * approval and cancels the run.
 */
export function startDemoMember(
  req: MemberRunRequest,
  hooks: MemberRunHooks,
  ctx: { setTimer: Adapter['setTimer']; asksPermission: boolean },
): MemberRunHandle {
  const { role, name } = req.member;
  const needsApproval = ctx.asksPermission && req.member.index === 0 && RISKY_PROMPT.test(req.orders);
  let cancelled = false;
  let awaitingApproval = false;
  const cancels = new Set<() => void>();

  const at = (ms: number, run: () => void): void => {
    let cancel: () => void = () => undefined;
    cancel = ctx.setTimer(() => {
      cancels.delete(cancel);
      if (!cancelled) {
        run();
      }
    }, ms);
    cancels.add(cancel);
  };

  /** The 3.5 s beat and what follows it: a log line at 5 s and the finish at 7 s. */
  const rest = (): void => {
    for (const file of MEMBER_TOUCHES[role]) {
      hooks.touch(file);
    }
    hooks.log(`${name}: ${MEMBER_TOUCHES[role].join(', ')}`);
    at(1500, () => hooks.log(`${name}: working through the brief`));
    at(3500, () => hooks.finished({ finalText: DEMO_NOTES[role] }));
  };

  hooks.activity('thinking', `${name} is thinking`);
  at(1500, () => hooks.activity(MEMBER_TOOL_KIND[role], `${name} is working`));
  at(3500, () => {
    if (needsApproval) {
      awaitingApproval = true;
      hooks.askApproval(COMMAND);
      return;
    }
    rest();
  });

  return {
    answer(allow: boolean): void {
      if (cancelled || !awaitingApproval) {
        return;
      }
      awaitingApproval = false;
      if (!allow) {
        hooks.log(`Skipped ${COMMAND}`);
      }
      rest();
    },
    cancel(): void {
      cancelled = true;
      awaitingApproval = false;
      for (const cancel of [...cancels]) {
        cancel();
      }
      cancels.clear();
    },
  };
}
