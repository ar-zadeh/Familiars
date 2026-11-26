// Runs real kiro-cli sessions for notes and crew members over ACP (kiro-cli acp, see acpRun.ts)
// and tells the studio core what the agent does, asks and waits for. No vscode import: the
// extension host passes in everything it knows (paths, settings, a toast function). Message
// shapes are in .kiro/steering/kiro-platform.md and tests/fixtures/.

import { execFile } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import * as path from 'node:path';
import type { MemberRunHandle, MemberRunHooks, MemberRunRequest } from '../shared/crewRun';
import { UserError } from '../shared/studioCore';
import type { RunnerHandle, RunnerHooks } from '../shared/studioCore';
import type { EngineInfo, ModelInfo, Note, Room, Session, SessionState } from '../shared/types';
import { stopAllKiroProcesses } from './acpClient';
import { AcpRun } from './acpRun';
import type { AcpRunSink, TurnOptions } from './acpRun';
import { summaryOf, toolStatusLine } from './streamParser';

// ---- Detection -------------------------------------------------------------------------------

interface CommandResult {
  /** True when the process could not start, or timed out. */
  failed: boolean;
  code: number | null;
  output: string;
  stdout: string;
}

function runCommand(file: string, args: string[], timeoutMs: number): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 << 20 }, (error, stdout, stderr) => {
      const output = `${stdout}\n${stderr}`;
      if (error === null) {
        resolve({ failed: false, code: 0, output, stdout });
        return;
      }
      const code = typeof error.code === 'number' ? error.code : null;
      resolve({ failed: code === null, code, output, stdout });
    });
  });
}

/** Checks that kiro-cli is installed (`--version`) and logged in (`whoami`). Never rejects. */
export async function probeKiroCli(cliPath: string): Promise<EngineInfo> {
  const version = await runCommand(cliPath, ['--version'], 10000);
  if (version.failed || version.code !== 0) {
    return { engine: 'kiro-cli', available: false, note: 'not found' };
  }
  const who = await runCommand(cliPath, ['whoami'], 10000);
  if (who.failed || who.code !== 0 || /not logged in/i.test(who.output)) {
    return { engine: 'kiro-cli', available: false, note: 'not logged in' };
  }
  return { engine: 'kiro-cli', available: true, note: 'ready' };
}

/**
 * The models `kiro-cli chat --list-models -f json` lists, with their credit rates. The command
 * does not say which models take an effort level, so the entries come back with none. Never rejects.
 */
export async function listModels(cliPath: string): Promise<ModelInfo[]> {
  const result = await runCommand(cliPath, ['chat', '--list-models', '-f', 'json'], 20000);
  if (result.failed || result.code !== 0) {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout.slice(Math.max(0, result.stdout.indexOf('{'))));
  } catch {
    return [];
  }
  const models = typeof parsed === 'object' && parsed !== null ? (parsed as { models?: unknown }).models : undefined;
  if (!Array.isArray(models)) {
    return [];
  }
  const out: ModelInfo[] = [];
  for (const raw of models) {
    const m = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    if (typeof m.model_id !== 'string') {
      continue;
    }
    out.push({
      id: m.model_id,
      description: typeof m.description === 'string' ? m.description : '',
      rate: typeof m.rate_multiplier === 'number' ? m.rate_multiplier : 1,
      effort: [],
    });
  }
  return out;
}

/** The agent personas of a workspace: one per .kiro/agents/*.json, by its `name` or else its file name. */
export function listPersonas(root: string): string[] {
  const dir = path.join(root, '.kiro', 'agents');
  let files: string[];
  try {
    files = readdirSync(dir).filter((file) => file.toLowerCase().endsWith('.json'));
  } catch {
    return [];
  }
  const names = new Set<string>();
  for (const file of files) {
    let name = file.slice(0, -'.json'.length);
    try {
      const parsed: unknown = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
      const given = typeof parsed === 'object' && parsed !== null ? (parsed as { name?: unknown }).name : undefined;
      if (typeof given === 'string' && given.trim() !== '') {
        name = given.trim();
      }
    } catch {
      // An unreadable file still names a persona by its file name.
    }
    names.add(name);
  }
  return [...names].sort();
}

// ---- Launch ----------------------------------------------------------------------------------

/**
 * The first prompt of a note: where the agent works, then the note's instructions. A room outside
 * the workspace is the folder kiro-cli runs in, so the prompt names it.
 */
export function buildPrompt(room: Room, instructions: string): string {
  if (room.external) {
    return `You are working in the folder ${room.path}, which is outside the workspace and is your working directory. Keep your changes inside it unless the task needs otherwise.\n\n${instructions}`;
  }
  const where = room.isRoot ? 'the root folder' : `the ${room.folder}/ folder`;
  return `You are working in ${where} of this workspace. Keep your changes inside it unless the task needs otherwise.\n\n${instructions}`;
}

/** Stops every kiro-cli process this extension started. Called when the extension shuts down. */
export function stopAllKiroRunners(): void {
  stopAllKiroProcesses();
}

// ---- The runner ------------------------------------------------------------------------------

/** The arrival plays on timers, as the demo does. Stream states wait until the lock ends. */
const INTRO: ReadonlyArray<readonly [number, SessionState, string]> = [
  [0, 'spawning', 'Arriving at the door'],
  [500, 'hood-reveal', 'Lifting the hood'],
  [1000, 'walking-to-board', 'Walking to the task board'],
  [1500, 'picking-up-note', 'Taking the note'],
  [2000, 'walking-to-desk', 'Walking to the desk'],
];
const INTRO_LOCK_MS = 2400;

export interface KiroRunnerOptions {
  cliPath: string;
  /**
   * The folder kiro-cli runs in. For a room inside the workspace it is the workspace root, never
   * the room folder. For a room outside the workspace it is the room folder itself.
   */
  root: string;
  room: Room;
  trustAllTools: boolean;
  /** The approvalGate setting: with trustAllTools off, off means a tool that needs permission is denied. */
  approvalGate: boolean;
  /** Shows a warning toast. */
  notify(text: string): void;
  /**
   * Runs before each launch and each follow-up, so the core can take its baselines. The run
   * starts when it resolves, also when the baselines could not be taken. Not run for a turn that
   * goes on after an answer or a gate, which keeps the baseline of the run.
   */
  prepare?: () => Promise<void>;
}

/**
 * Starts kiro-cli for a note over ACP and reports its progress through `hooks`. The returned
 * handle answers approvals and questions, stops the process, and `followUp` loads the same Kiro
 * session in a new process with new text.
 */
export function startKiroCliRunner(
  session: Session,
  note: Note,
  hooks: RunnerHooks,
  options: KiroRunnerOptions,
): RunnerHandle {
  // The model and effort the next turn asks for. A follow-up may change them.
  let model = note.model ?? 'auto';
  let effort = note.effort ?? '';
  let stopped = false;
  /** True while the baselines are taken, between a request to run and the launch. */
  let preparing = false;
  let timers: Array<ReturnType<typeof setTimeout>> = [];

  // The state the agent shows. Stream states wait while `locked`, and only the last one is kept.
  let locked = false;
  let held: { state: SessionState; line: string } | undefined;
  let shown: SessionState | undefined;
  let shownLine = '';

  const show = (state: SessionState, line: string): void => {
    if (locked) {
      held = { state, line };
      return;
    }
    if (shown === state && shownLine === line) {
      return;
    }
    shown = state;
    shownLine = line;
    hooks.setState(state, line);
  };

  const clearTimers = (): void => {
    for (const timer of timers) {
      clearTimeout(timer);
    }
    timers = [];
  };

  const unlock = (): void => {
    locked = false;
    if (held) {
      const { state, line } = held;
      held = undefined;
      show(state, line);
    } else {
      show('thinking', toolStatusLine('thinking'));
    }
  };

  const playIntro = (): void => {
    locked = true;
    for (const [at, state, line] of INTRO) {
      timers.push(
        setTimeout(() => {
          shown = state;
          shownLine = line;
          hooks.setState(state, line);
        }, at),
      );
    }
    timers.push(setTimeout(unlock, INTRO_LOCK_MS));
  };

  /** Ends the intro at once, before a final state is shown. */
  const endIntro = (): void => {
    clearTimers();
    locked = false;
    held = undefined;
  };

  const sink: AcpRunSink = {
    activity(kind, line) {
      if (stopped) return;
      if (kind === 'thinking' && shown === 'thinking') return;
      show(kind, line);
    },
    log: (line) => hooks.log(line),
    touch: (file) => hooks.touch(file),
    context: (percent) => hooks.context(percent),
    models: (report) => hooks.model?.(report),
    kiroSession: (id) => hooks.kiroSession?.(id),
    question(question) {
      endIntro();
      // The first state after the answer must not be swallowed by the "same state" check.
      shown = undefined;
      hooks.ask?.(question);
    },
    approval(command, action) {
      endIntro();
      shown = undefined;
      hooks.askApproval(command, action);
    },
    checkpoint: (checkpoint) => hooks.specCheckpoint?.(checkpoint),
    finished({ text }) {
      endIntro();
      hooks.finish(summaryOf(text) || 'Finished. Ready for review.', text);
    },
    failed(message) {
      endIntro();
      hooks.fail(message);
    },
  };

  const run = new AcpRun(
    {
      cliPath: options.cliPath,
      cwd: options.root,
      sessionId: session.id,
      trustAllTools: options.trustAllTools,
      approvalGate: options.approvalGate,
    },
    sink,
  );

  /**
   * Waits for the last process to be gone, takes the baselines unless the run keeps its own, then
   * starts a turn. A run that was stopped meanwhile never starts.
   */
  const startTurn = (turn: TurnOptions, keepBaseline: boolean, intro: boolean): void => {
    preparing = true;
    const ready = run.whenClosed().then(() => (keepBaseline || !options.prepare ? undefined : options.prepare().catch(() => undefined)));
    void ready.then(() => {
      preparing = false;
      if (stopped) return;
      // A new turn always shows its first state, even when the last turn ended on the same one.
      shown = undefined;
      if (intro) {
        playIntro();
      } else {
        locked = false;
        show('thinking', toolStatusLine('thinking'));
      }
      try {
        run.start(turn);
      } catch (error) {
        endIntro();
        hooks.fail(error instanceof UserError ? error.message : `Could not start kiro-cli: ${error instanceof Error ? error.message : String(error)}`);
      }
    });
  };

  // ---- Start ----
  const firstPrompt = buildPrompt(options.room, note.prompt);
  // The dossier's first timeline entry shows exactly this text.
  hooks.prompt?.(firstPrompt);
  startTurn(
    { prompt: firstPrompt, mode: note.mode === 'spec' ? 'spec' : note.persona !== '' ? note.persona : undefined, model, effort },
    false,
    true,
  );

  return {
    answer(allow: boolean): void {
      run.answerApproval(allow);
      shown = undefined;
      show('thinking', toolStatusLine('thinking'));
    },
    answerQuestion(id: string, text: string): void {
      if (stopped) {
        throw new UserError('That agent was stopped.');
      }
      if (run.hasQuestion(id)) {
        run.answerQuestion(id, text);
        shown = undefined;
        return;
      }
      // A plain-text question ended the turn. The answer is the next prompt of the same session.
      if (preparing || run.busy) {
        throw new UserError('The agent is still working. Send the answer when it is done.');
      }
      if (run.kiroSessionId === undefined) {
        throw new UserError('The agent has no session to resume yet.');
      }
      startTurn({ prompt: text, model, effort }, true, false);
    },
    cancel(): void {
      stopped = true;
      endIntro();
      run.cancel();
    },
    followUp(text: string, change?: { model?: string; effort?: string; keepBaseline?: boolean }): void {
      if (stopped) {
        throw new UserError('That agent was stopped.');
      }
      if (preparing || run.busy) {
        throw new UserError('The agent is still working. Send the follow-up when it is done.');
      }
      if (run.kiroSessionId === undefined) {
        throw new UserError('The agent has no session to resume yet.');
      }
      if (change?.model !== undefined) {
        model = change.model;
        effort = change.effort ?? '';
      }
      startTurn({ prompt: text, model, effort }, change?.keepBaseline === true, false);
    },
  };
}

// ---- Crew members ----------------------------------------------------------------------------

export interface MemberRunOptions {
  cliPath: string;
  /** The folder kiro-cli runs in: the workspace root, or the room folder when it is outside the workspace. */
  cwd: string;
  trustAllTools: boolean;
  /** The approvalGate setting. */
  approvalGate: boolean;
  /** Shows a warning toast. */
  notify(text: string): void;
}

/**
 * Starts one kiro-cli run over ACP for a crew member. Exactly one of `hooks.finished` and
 * `hooks.failed` is called, unless the run is cancelled, which reports nothing more. A request
 * with a `resumeId` loads that Kiro session first, which is how a follow-up and an answer go on.
 */
export function startKiroMemberRun(
  req: MemberRunRequest,
  hooks: MemberRunHooks,
  options: MemberRunOptions,
): MemberRunHandle {
  const sink: AcpRunSink = {
    activity: (kind, line) => hooks.activity(kind, line),
    log: (line) => hooks.log(line),
    touch: (file) => hooks.touch(file),
    context: (percent) => hooks.context(percent),
    models: (report) => hooks.model?.(report),
    kiroSession: (id) => hooks.kiroSession?.(id),
    question: (question) => hooks.ask?.(question),
    approval: (command, action) => hooks.askApproval(command, action),
    checkpoint: () => undefined,
    finished: ({ text, kiroSessionId }) => hooks.finished({ finalText: text, ...(kiroSessionId !== undefined ? { kiroSessionId } : {}) }),
    failed: (message) => hooks.failed(message),
  };
  const run = new AcpRun(
    {
      cliPath: options.cliPath,
      cwd: options.cwd,
      sessionId: req.sessionId,
      trustAllTools: options.trustAllTools,
      approvalGate: options.approvalGate,
    },
    sink,
    req.resumeId,
  );
  try {
    run.start({ prompt: req.prompt, mode: req.persona !== '' ? req.persona : undefined, model: req.model, effort: req.effort });
  } catch (error) {
    hooks.failed(error instanceof Error ? error.message : String(error));
  }
  return {
    answer(allow: boolean): void {
      run.answerApproval(allow);
    },
    answerQuestion(id: string, text: string): void {
      run.answerQuestion(id, text);
    },
    cancel(): void {
      run.cancel();
    },
  };
}