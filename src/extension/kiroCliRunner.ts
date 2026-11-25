// Runs real kiro-cli sessions for notes and tells the studio core what the agent does. No vscode
// import: the extension host passes in everything it knows (paths, settings, a toast function).
// Launch flags and stream shapes are in .kiro/steering/kiro-platform.md and tests/fixtures/.

import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import * as path from 'node:path';
import type { MemberRunHandle, MemberRunHooks, MemberRunRequest } from '../shared/crewRun';
import { UserError } from '../shared/studioCore';
import type { RunnerHandle, RunnerHooks } from '../shared/studioCore';
import { isEffort, isModelId } from '../shared/models';
import type { EngineInfo, ModelInfo, Note, Room, Session, SessionState } from '../shared/types';
import { createStreamParser, summaryOf, toolStatusLine } from './streamParser';
import type { StreamEvent } from './streamParser';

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

/** True when a hook file in .kiro/hooks answers PermissionRequest with the Kiro Familiars bridge. */
export function isApprovalGateInstalled(root: string): boolean {
  const dir = path.join(root, '.kiro', 'hooks');
  try {
    return readdirSync(dir)
      .filter((file) => file.toLowerCase().endsWith('.json'))
      .some((file) => {
        const text = readFileSync(path.join(dir, file), 'utf8');
        return text.includes('PermissionRequest') && text.includes('hook-bridge');
      });
  } catch {
    return false;
  }
}

// ---- Launch ----------------------------------------------------------------------------------

export interface LaunchOptions {
  trustAllTools: boolean;
  mode: 'default' | 'spec';
  persona: string;
  /** Passed as --model when it is a model id. */
  model?: string;
  /** Passed as --effort when it is one of the effort levels. */
  effort?: string;
  resumeId?: string;
  prompt: string;
}

/** The arguments of one `kiro-cli chat` run, in the order kiro-platform.md gives them. */
export function buildArgs(options: LaunchOptions): string[] {
  const args = ['chat', '--v3', '--output-format', 'stream-json', '--trust-workspace'];
  if (options.trustAllTools) {
    args.push('--trust-all-tools');
  }
  if (options.mode === 'spec') {
    args.push('--mode', 'spec');
  }
  if (options.persona !== '') {
    args.push('--agent', options.persona);
  }
  if (options.model !== undefined && isModelId(options.model)) {
    args.push('--model', options.model);
  }
  if (options.effort !== undefined && isEffort(options.effort)) {
    args.push('--effort', options.effort);
  }
  if (options.resumeId !== undefined) {
    args.push('--resume-id', options.resumeId);
  }
  // After "--" so a prompt that starts with "-" is never read as a flag.
  args.push('--', options.prompt);
  return args;
}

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

// ---- Processes -------------------------------------------------------------------------------

const running = new Set<ChildProcess>();

/** Ends a process and everything it started. On Windows `taskkill /T` walks the whole tree. */
function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) {
    return;
  }
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    killer.on('error', () => child.kill());
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }
  }, 3000).unref();
}

/** Stops every kiro-cli process this extension started. Called when the extension shuts down. */
export function stopAllKiroRunners(): void {
  for (const child of running) {
    killTree(child);
  }
  running.clear();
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

const EXIT_NO_MODE = 4;

export interface KiroRunnerOptions {
  cliPath: string;
  /**
   * The folder kiro-cli runs in. For a room inside the workspace it is the workspace root, never
   * the room folder. For a room outside the workspace it is the room folder itself.
   */
  root: string;
  room: Room;
  trustAllTools: boolean;
  /** Shows a warning toast. */
  notify(text: string): void;
  /**
   * Runs before each launch and each follow-up, so the core can take its baselines. The run
   * starts when it resolves, also when the baselines could not be taken.
   */
  prepare?: () => Promise<void>;
}

/** A workspace-relative path with forward slashes, or the absolute path when it is outside the root. */
function displayPath(root: string, file: string): string {
  const absolute = path.resolve(root, file);
  const relative = path.relative(root, absolute);
  const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  return (inside ? relative : absolute).split(path.sep).join('/');
}

/**
 * Starts kiro-cli for a note and reports its progress through `hooks`. The returned handle
 * stops the process, and `followUp` resumes the same kiro session with new text.
 */
export function startKiroCliRunner(
  session: Session,
  note: Note,
  hooks: RunnerHooks,
  options: KiroRunnerOptions,
): RunnerHandle {
  let child: ChildProcess | undefined;
  let kiroSessionId: string | undefined;
  // The model and effort the next launch asks for. A follow-up may change them.
  let model = note.model ?? 'auto';
  let effort = note.effort ?? '';
  let stopped = false;
  /** True from the moment a run reports its end until the next run starts. The process may still be closing. */
  let runEnded = false;
  /** True while the baselines are taken, between a request to run and the launch. */
  let preparing = false;
  /** Bumped for each process, so late events of an older process are ignored. */
  let generation = 0;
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

  const launch = (args: string[], intro: boolean): void => {
    generation += 1;
    const mine = generation;
    const live = (): boolean => mine === generation && !stopped;
    runEnded = false;
    let ended = false;
    let sawFinish = false;
    let buffer = '';
    let answer = '';
    let deniedLogged = false;
    const parser = createStreamParser();
    const seenTools = new Set<string>();
    const touched = new Set<string>();

    // A new run always shows its first state, even when the last run ended on the same one.
    shown = undefined;
    if (intro) {
      playIntro();
    } else {
      locked = false;
      show('thinking', toolStatusLine('thinking'));
    }

    /** The run is over. A process that lingers is ended after a grace period, so none is left behind. */
    const over = (): void => {
      ended = true;
      runEnded = true;
      endIntro();
      const lingering = child;
      if (lingering) {
        setTimeout(() => {
          if (lingering.exitCode === null && lingering.signalCode === null) {
            killTree(lingering);
          }
        }, 10000).unref();
      }
    };
    const succeed = (text: string): void => {
      if (ended) return;
      over();
      const summary = summaryOf(text) || 'Finished. Ready for review.';
      // The summary is the first line. The whole answer goes along for the dossier.
      hooks.finish(summary, text);
    };
    const fail = (message: string): void => {
      if (ended) return;
      over();
      hooks.fail(message);
    };

    const handle = (event: StreamEvent): void => {
      switch (event.type) {
        case 'session':
          kiroSessionId = event.sessionId;
          hooks.kiroSession?.(event.sessionId);
          return;
        case 'text':
          answer += event.text;
          if (shown !== 'thinking') {
            show('thinking', 'Writing it up');
          }
          return;
        case 'thought':
          if (shown !== 'thinking') {
            show('thinking', toolStatusLine('thinking'));
          }
          return;
        case 'context':
          hooks.context(event.percent);
          return;
        case 'models':
          hooks.model?.({ current: event.current, models: event.models });
          return;
        case 'error':
          hooks.log(`Kiro CLI: ${event.message}`);
          return;
        case 'tool': {
          const files = event.files.map((file) => displayPath(options.root, file));
          const line = toolStatusLine(event.kind, { file: files[0], command: event.command });
          if (event.status === 'failed') {
            hooks.log(`Failed: ${line}`);
            return;
          }
          if (event.status === 'completed') {
            if (event.kind === 'editing') {
              for (const file of files) {
                if (!touched.has(file)) {
                  touched.add(file);
                  hooks.touch(file);
                }
              }
            }
            return;
          }
          if (!seenTools.has(event.id)) {
            seenTools.add(event.id);
            hooks.log(line);
          }
          show(event.kind, line);
          return;
        }
        case 'finished':
          sawFinish = true;
          if (event.sessionId) {
            kiroSessionId = event.sessionId;
          }
          if (event.success) {
            succeed(event.finalText || answer);
          } else {
            fail(event.error ?? (event.finalText ? summaryOf(event.finalText) : `Kiro CLI run ${event.status || 'failed'}`));
          }
          return;
        default:
          return;
      }
    };

    const onLine = (line: string): void => {
      if (!live()) return;
      for (const event of parser.parse(line)) {
        handle(event);
      }
    };

    let proc: ChildProcess;
    try {
      proc = spawn(options.cliPath, args, {
        cwd: options.root,
        env: {
          ...process.env,
          KIRO_FAMILIARS_SESSION: session.id,
          KIRO_FAMILIARS_TRUST_ALL: options.trustAllTools ? '1' : '0',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
      });
    } catch (error) {
      fail(`Could not start kiro-cli: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
    child = proc;
    running.add(proc);

    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (chunk: string) => {
      buffer += chunk;
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        onLine(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    });
    // stderr must be read, or a full pipe would stop the process. Denied tools are reported there.
    proc.stderr?.setEncoding('utf8');
    proc.stderr?.on('data', (chunk: string) => {
      if (live() && !deniedLogged && /\[denied\]/.test(chunk)) {
        deniedLogged = true;
        hooks.log('A tool needed permission and was denied.');
      }
    });
    proc.on('error', (error) => {
      running.delete(proc);
      if (live()) {
        fail(`Could not start kiro-cli: ${error.message}`);
      }
    });
    proc.on('close', (code, signal) => {
      running.delete(proc);
      if (child === proc) {
        child = undefined;
      }
      if (!live()) return;
      if (buffer.trim() !== '') {
        onLine(buffer);
        buffer = '';
      }
      if (sawFinish || ended) return;
      if (code === 0) {
        succeed(answer);
      } else if (code === EXIT_NO_MODE) {
        fail("This agent doesn't offer that mode.");
      } else {
        fail(`Kiro CLI exited with code ${code ?? signal ?? 'unknown'}`);
      }
    });
  };

  /** Takes the baselines, then launches. A run that was stopped meanwhile never starts. */
  const prepareAndLaunch = (args: string[], intro: boolean): void => {
    preparing = true;
    const ready = options.prepare ? options.prepare().catch(() => undefined) : Promise.resolve();
    void ready.then(() => {
      preparing = false;
      if (!stopped) {
        launch(args, intro);
      }
    });
  };

  // ---- Start ----
  const gateMissing = !options.trustAllTools && !isApprovalGateInstalled(options.root);
  if (gateMissing) {
    const warning = 'Trust all tools is off and the approval gate is not installed, so tools that need permission will be denied.';
    options.notify(warning);
    hooks.log(warning);
  }
  const firstPrompt = buildPrompt(options.room, note.prompt);
  // The dossier's first timeline entry shows exactly this text.
  hooks.prompt?.(firstPrompt);
  prepareAndLaunch(
    buildArgs({
      trustAllTools: options.trustAllTools,
      mode: note.mode,
      persona: note.persona,
      model,
      effort,
      prompt: firstPrompt,
    }),
    true,
  );

  return {
    answer(): void {
      // Approvals come from the PermissionRequest hook, which a later feature connects.
    },
    cancel(): void {
      stopped = true;
      endIntro();
      if (child) {
        running.delete(child);
        killTree(child);
        child = undefined;
      }
    },
    followUp(text: string, change?: { model?: string; effort?: string }): void {
      if (stopped) {
        throw new UserError('That agent was stopped.');
      }
      if (preparing || (child && !runEnded)) {
        throw new UserError('The agent is still working. Send the follow-up when it is done.');
      }
      if (kiroSessionId === undefined) {
        throw new UserError('The agent has no session to resume yet.');
      }
      if (change?.model !== undefined) {
        model = change.model;
        effort = change.effort ?? '';
      }
      const args = buildArgs({
        trustAllTools: options.trustAllTools,
        mode: note.mode,
        persona: note.persona,
        model,
        effort,
        resumeId: kiroSessionId,
        prompt: text,
      });
      const closing = child;
      if (closing === undefined) {
        prepareAndLaunch(args, false);
        return;
      }
      // The last run has reported its end but its process is still closing. Wait for it, so two
      // processes never hold one session.
      shown = undefined;
      show('thinking', toolStatusLine('thinking'));
      preparing = true;
      closing.once('close', () => {
        preparing = false;
        if (!stopped) {
          prepareAndLaunch(args, false);
        }
      });
    },
  };
}

// ---- Crew members ----------------------------------------------------------------------------

export interface MemberRunOptions {
  cliPath: string;
  /** The folder kiro-cli runs in: the workspace root, or the room folder when it is outside the workspace. */
  cwd: string;
  trustAllTools: boolean;
  /** Shows a warning toast. */
  notify(text: string): void;
}

/**
 * Starts one kiro-cli run for a crew member. Exactly one of `hooks.finished` and `hooks.failed`
 * is called, unless the run is cancelled, which reports nothing more.
 */
export function startKiroMemberRun(
  req: MemberRunRequest,
  hooks: MemberRunHooks,
  options: MemberRunOptions,
): MemberRunHandle {
  let stopped = false;
  let ended = false;
  let sawFinish = false;
  let kiroSessionId: string | undefined;
  let answer = '';
  let buffer = '';
  let deniedLogged = false;
  let proc: ChildProcess | undefined;
  const seenTools = new Set<string>();
  const touched = new Set<string>();
  const live = (): boolean => !stopped && !ended;

  /** The run is over. A process that lingers is ended after a grace period. */
  const over = (): void => {
    ended = true;
    const lingering = proc;
    if (lingering) {
      setTimeout(() => {
        if (lingering.exitCode === null && lingering.signalCode === null) {
          killTree(lingering);
        }
      }, 10000).unref();
    }
  };
  const succeed = (text: string): void => {
    if (!live()) return;
    over();
    hooks.finished({ finalText: text, ...(kiroSessionId !== undefined ? { kiroSessionId } : {}) });
  };
  const fail = (message: string): void => {
    if (!live()) return;
    over();
    hooks.failed(message);
  };

  const parser = createStreamParser();
  const handle = (event: StreamEvent): void => {
    if (!live()) return;
    switch (event.type) {
      case 'session':
        kiroSessionId = event.sessionId;
        hooks.kiroSession?.(event.sessionId);
        return;
      case 'text':
        answer += event.text;
        hooks.activity('thinking', 'Writing it up');
        return;
      case 'thought':
        hooks.activity('thinking', toolStatusLine('thinking'));
        return;
      case 'context':
        hooks.context(event.percent);
        return;
      case 'models':
        hooks.model?.({ current: event.current, models: event.models });
        return;
      case 'error':
        hooks.log(`Kiro CLI: ${event.message}`);
        return;
      case 'tool': {
        const files = event.files.map((file) => displayPath(options.cwd, file));
        const line = toolStatusLine(event.kind, { file: files[0], command: event.command });
        if (event.status === 'failed') {
          hooks.log(`Failed: ${line}`);
          return;
        }
        if (event.status === 'completed') {
          if (event.kind === 'editing') {
            for (const file of files) {
              if (!touched.has(file)) {
                touched.add(file);
                hooks.touch(file);
              }
            }
          }
          return;
        }
        if (!seenTools.has(event.id)) {
          seenTools.add(event.id);
          hooks.log(line);
        }
        hooks.activity(event.kind, line);
        return;
      }
      case 'finished':
        sawFinish = true;
        if (event.sessionId) {
          kiroSessionId = event.sessionId;
        }
        if (event.success) {
          succeed(event.finalText || answer);
        } else {
          fail(event.error ?? (event.finalText ? summaryOf(event.finalText) : `Kiro CLI run ${event.status || 'failed'}`));
        }
        return;
      default:
        return;
    }
  };

  const onLine = (line: string): void => {
    for (const event of parser.parse(line)) {
      handle(event);
    }
  };

  if (req.member.index === 0 && !options.trustAllTools && !isApprovalGateInstalled(options.cwd)) {
    options.notify(
      'Trust all tools is off and the approval gate is not installed, so tools that need permission will be denied.',
    );
  }

  const args = buildArgs({
    trustAllTools: options.trustAllTools,
    mode: 'default',
    persona: req.persona,
    model: req.model,
    effort: req.effort,
    resumeId: req.resumeId,
    prompt: req.prompt,
  });

  let child: ChildProcess;
  try {
    child = spawn(options.cliPath, args, {
      cwd: options.cwd,
      env: {
        ...process.env,
        KIRO_FAMILIARS_SESSION: req.sessionId,
        KIRO_FAMILIARS_TRUST_ALL: options.trustAllTools ? '1' : '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32',
    });
  } catch (error) {
    fail(`Could not start kiro-cli: ${error instanceof Error ? error.message : String(error)}`);
    return { cancel(): void { stopped = true; } };
  }
  proc = child;
  running.add(child);

  child.stdout?.setEncoding('utf8');
  child.stdout?.on('data', (chunk: string) => {
    buffer += chunk;
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      onLine(buffer.slice(0, newline));
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf('\n');
    }
  });
  // stderr must be read, or a full pipe would stop the process. Denied tools are reported there.
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => {
    if (live() && !deniedLogged && /\[denied\]/.test(chunk)) {
      deniedLogged = true;
      hooks.log('A tool needed permission and was denied.');
    }
  });
  child.on('error', (error) => {
    running.delete(child);
    fail(`Could not start kiro-cli: ${error.message}`);
  });
  child.on('close', (code, signal) => {
    running.delete(child);
    if (proc === child) {
      proc = undefined;
    }
    if (stopped) return;
    if (buffer.trim() !== '') {
      const rest = buffer;
      buffer = '';
      onLine(rest);
    }
    if (sawFinish || ended) return;
    if (code === 0) {
      succeed(answer);
    } else if (code === EXIT_NO_MODE) {
      fail("This agent doesn't offer that mode.");
    } else {
      fail(`Kiro CLI exited with code ${code ?? signal ?? 'unknown'}`);
    }
  });

  return {
    cancel(): void {
      if (stopped) return;
      stopped = true;
      if (proc) {
        running.delete(proc);
        killTree(proc);
        proc = undefined;
      }
    },
  };
}
