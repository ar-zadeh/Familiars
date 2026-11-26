// The crew run orchestrator: plays the arrival, runs the members one after another, passes
// hand-off notes on, and reports to the core through CrewHooks.
// Plain TypeScript: no vscode, no DOM, no node imports. Imports from studioCore are type-only,
// so there is no runtime cycle.

import { buildCrewReport, handOffNote, memberPrompt, ROLE_INFO, runSummary, taskTitle } from './crew';
import { demoDiffs } from './demoRunner';
import { plainTextQuestion } from './questionText';
import type { ToolKind } from './status';
import type { Adapter, RunnerHandle, RunnerHooks, RunnerQuestion } from './studioCore';
import type { Crew, CrewMember, CrewStage, ModelInfo, Role, SessionState, StageStatus } from './types';

export const STAGE_GAP_MS = 1600;

/** Where the crew works. A folder inside the workspace runs from the workspace root. */
export type CrewRunScope =
  | { kind: 'workspace' }
  | { kind: 'folder'; path: string; inWorkspace: boolean };

export interface MemberRunRequest {
  /** Becomes KIRO_FAMILIARS_SESSION, so approval hooks reach the crew session. */
  sessionId: string;
  scope: CrewRunScope;
  prompt: string;
  persona: string;
  /** The kiro-cli model id for this member. */
  model: string;
  /** The effort level, or '' for the model's own default. */
  effort: string;
  /** Set for a follow-up, and for the answer to a question: the Kiro session to load. */
  resumeId?: string;
  /** True when the run goes on after a question: the baseline of the crew run is kept, not retaken. */
  keepBaseline?: boolean;
  member: { name: string; role: Role; index: number; of: number };
  /** The demo launcher reads the risky words from it. */
  orders: string;
}

export interface MemberRunHooks {
  activity(kind: ToolKind, line: string): void;
  log(line: string): void;
  touch(file: string): void;
  context(percent: number): void;
  /** The stream's session config: the model in use and the models it lists. */
  model?(report: { current: string; models: ModelInfo[] }): void;
  /** Demo runs only; real runs use the hook bridge. */
  askApproval(command: string, action?: string): void;
  /** The member asks the user something and waits. */
  ask?(question: RunnerQuestion): void;
  /** The Kiro session id the stream names, so the core can match a hook request to this run. */
  kiroSession?(kiroSessionId: string): void;
  finished(result: { finalText: string; kiroSessionId?: string }): void;
  failed(message: string): void;
}

export interface MemberRunHandle {
  answer?(allow: boolean): void;
  /** Delivers the user's answer to a question the member asked. */
  answerQuestion?(id: string, text: string): void;
  cancel(): void;
}

/** How a member run was started: in turn, to carry on after an answer, or to follow up a finished crew. */
type MemberMode = 'normal' | 'answer' | 'followup';

export type MemberLauncher = (req: MemberRunRequest, hooks: MemberRunHooks) => MemberRunHandle;

/** RunnerHooks plus the crew parts. The core builds it from hooksFor and changeSession. */
export interface CrewHooks extends RunnerHooks {
  stage(index: number, status: StageStatus, note?: string): void;
  current(index: number): void;
  report(text: string): void;
  /** Sets the model shown on a member's stage chip. */
  stageModel(index: number, model: string): void;
  /** The core adds 1 to the crew's runs and saves. */
  completed(): void;
}

export interface CrewRunArgs {
  sessionId: string;
  /** A copy taken at send time, so Retire cannot change the run. */
  crew: Crew;
  orders: string;
  scope: CrewRunScope;
  scopeText: string;
  demo: boolean;
  hooks: CrewHooks;
  /** The model and effort a member runs on: its own, else the crew's, else the setting's. */
  resolveMember: (member: CrewMember) => { model: string; effort: string };
  launch: MemberLauncher;
  /** The core's prepareReview: takes the baseline. */
  prepare: () => Promise<void>;
  setTimer: Adapter['setTimer'];
  /** Throws the core's UserError. */
  refuse: (message: string) => never;
}

const ARRIVAL: ReadonlyArray<readonly [number, SessionState, string]> = [
  [0, 'spawning', 'Summoning the crew'],
  [500, 'hood-reveal', 'The crows unfold'],
  [1000, 'walking-to-board', 'Heading to the board'],
  [1500, 'picking-up-note', 'Taking the note'],
  [2000, 'walking-to-desk', 'Landing at the table'],
];
const FIRST_MEMBER_MS = 2400;

export function startCrewRun(args: CrewRunArgs): RunnerHandle {
  const { crew, orders, hooks, launch, setTimer } = args;
  const n = crew.members.length;
  const statuses: StageStatus[] = crew.members.map(() => 'waiting');
  const notes: string[] = crew.members.map(() => '');

  let index = -1;
  let ended = false;
  let running = false;
  let lastKiroId: string | undefined;
  let member: MemberRunHandle | undefined;
  /** Set while a member's final text asked something, so the hand-off waits for the answer. */
  let paused: { index: number } | undefined;
  let generation = 0;
  const cancelTimers = new Set<() => void>();

  const after = (ms: number, fn: () => void): void => {
    let cancel: () => void = () => undefined;
    cancel = setTimer(() => {
      cancelTimers.delete(cancel);
      fn();
    }, ms);
    cancelTimers.add(cancel);
  };

  const setStage = (i: number, status: StageStatus, note?: string): void => {
    statuses[i] = status;
    hooks.stage(i, status, note);
  };

  const stages = (): CrewStage[] =>
    crew.members.map((m, i) => ({ name: m.name, role: m.role, status: statuses[i], note: notes[i] }));

  const activityLine = (i: number): string => `${crew.members[i].name}: ${ROLE_INFO[crew.members[i].role].working}`;

  const requestFor = (i: number, extra?: { resumeId: string; prompt: string; keepBaseline?: boolean }): MemberRunRequest => {
    const m = crew.members[i];
    const { model, effort } = args.resolveMember(m);
    return {
      sessionId: args.sessionId,
      scope: args.scope,
      prompt:
        extra?.prompt ??
        memberPrompt({ crew, index: i, orders, scopeText: args.scopeText, notes: notes.slice(0, i) }),
      persona: m.persona,
      model,
      effort,
      ...(extra ? { resumeId: extra.resumeId } : {}),
      ...(extra?.keepBaseline === true ? { keepBaseline: true } : {}),
      member: { name: m.name, role: m.role, index: i, of: n },
      orders,
    };
  };

  const snag = (i: number): void => {
    ended = true;
    running = false;
    const m = crew.members[i];
    setStage(i, 'snag');
    for (let j = i + 1; j < n; j++) setStage(j, 'skipped');
    hooks.fail(`${m.name} (${m.role}) hit a snag on "${taskTitle(orders)}"`);
  };

  const completeRun = (again: boolean): void => {
    ended = true;
    running = false;
    hooks.report(buildCrewReport(stages()));
    if (!again) hooks.completed();
    if (args.demo) {
      for (const d of demoDiffs(crew.members.map((m) => m.role))) hooks.diff(d.path, d.added, d.removed);
    }
    hooks.finish(runSummary(stages(), crew.name));
  };

  const memberHooks = (i: number, gen: number, mode: MemberMode): MemberRunHooks => {
    let settled = false;
    let lastLine = '';
    const live = (): boolean => gen === generation && !ended;
    return {
      activity(kind, line) {
        if (!live()) return;
        hooks.setState(kind, activityLine(i));
        const text = `${crew.members[i].name}: ${line}`;
        if (text !== lastLine) {
          lastLine = text;
          hooks.log(text);
        }
      },
      log(line) {
        if (live()) hooks.log(`${crew.members[i].name}: ${line}`);
      },
      touch(file) {
        if (live()) hooks.touch(file);
      },
      context(percent) {
        if (live()) hooks.context(percent);
      },
      model(report) {
        if (!live()) return;
        hooks.stageModel(i, report.current);
        hooks.model?.(report);
      },
      askApproval(command, action) {
        if (live()) hooks.askApproval(command, action);
      },
      ask(question) {
        if (live()) hooks.ask?.(question);
      },
      kiroSession(kiroSessionId) {
        hooks.kiroSession?.(kiroSessionId);
      },
      finished(result) {
        if (settled || !live()) return;
        settled = true;
        running = false;
        member = undefined;
        if (result.kiroSessionId) lastKiroId = result.kiroSessionId;
        // A member whose last words are a question waits for the answer. The hand-off comes after it.
        const asked = args.demo ? undefined : plainTextQuestion(result.finalText);
        if (asked !== undefined && lastKiroId !== undefined) {
          paused = { index: i };
          running = true;
          hooks.ask?.({ id: 'plain', source: 'plain-text', text: asked.question, context: asked.before, options: [] });
          return;
        }
        const note = handOffNote(result.finalText);
        notes[i] = note;
        setStage(i, 'done', note);
        if (i < n - 1 && mode !== 'followup') {
          hooks.setState('thinking', `${crew.members[i].name} hands the note to ${crew.members[i + 1].name}`);
          after(STAGE_GAP_MS, () => {
            if (!ended) startMember(i + 1);
          });
        } else {
          completeRun(mode === 'followup');
        }
      },
      failed(message) {
        if (settled || !live()) return;
        settled = true;
        member = undefined;
        hooks.log(`${crew.members[i].name}: ${message}`);
        snag(i);
      },
    };
  };

  function startMember(i: number, extra?: { resumeId: string; prompt: string; keepBaseline?: boolean }, mode?: MemberMode): void {
    index = i;
    running = true;
    generation += 1;
    hooks.current(i);
    setStage(i, 'working');
    hooks.setState('thinking', activityLine(i));
    hooks.log(mode === 'answer' ? `${crew.members[i].name} carries on.` : `${crew.members[i].name} (${crew.members[i].role}) starts.`);
    try {
      const request = requestFor(i, extra);
      hooks.stageModel(i, args.demo ? '' : request.model);
      member = launch(request, memberHooks(i, generation, mode ?? (extra !== undefined ? 'followup' : 'normal')));
    } catch (error) {
      hooks.log(error instanceof Error ? error.message : String(error));
      snag(i);
    }
  }

  // Arrival, then member 0 once both the timer and prepare() are through.
  let timerDone = false;
  let prepared = false;
  const maybeStart = (): void => {
    if (timerDone && prepared && !ended && index === -1) startMember(0);
  };
  for (const [ms, state, line] of ARRIVAL) {
    after(ms, () => {
      if (!ended) hooks.setState(state, line);
    });
  }
  after(FIRST_MEMBER_MS, () => {
    timerDone = true;
    maybeStart();
  });
  args.prepare().then(
    () => {
      prepared = true;
      maybeStart();
    },
    (error: unknown) => {
      if (ended) return;
      hooks.log(error instanceof Error ? error.message : String(error));
      snag(0);
    },
  );

  const handle: RunnerHandle = {
    answer(allow) {
      member?.answer?.(allow);
    },
    answerQuestion(id, text) {
      if (paused !== undefined && id === 'plain') {
        if (lastKiroId === undefined) {
          args.refuse('The crew has no session to resume yet.');
        }
        const at = paused.index;
        paused = undefined;
        startMember(at, { resumeId: lastKiroId as string, prompt: text, keepBaseline: true }, 'answer');
        return;
      }
      member?.answerQuestion?.(id, text);
    },
    cancel() {
      if (ended) return;
      ended = true;
      running = false;
      paused = undefined;
      for (const cancel of cancelTimers) cancel();
      cancelTimers.clear();
      member?.cancel();
      member = undefined;
      for (let i = 0; i < n; i++) {
        if (statuses[i] === 'working' || statuses[i] === 'waiting') setStage(i, 'skipped');
      }
    },
  };

  if (!args.demo) {
    handle.followUp = (text: string): void => {
      if (running || !ended) {
        args.refuse('The crew is still working. Send the follow-up when it is done.');
      }
      if (lastKiroId === undefined) {
        args.refuse('The crew has no session to resume yet.');
      }
      const resumeId = lastKiroId as string;
      const last = n - 1;
      ended = false;
      running = true;
      args.prepare().then(
        () => {
          if (ended) return;
          startMember(last, { resumeId, prompt: text });
        },
        (error: unknown) => {
          hooks.log(error instanceof Error ? error.message : String(error));
          snag(last);
        },
      );
    };
  }

  return handle;
}
