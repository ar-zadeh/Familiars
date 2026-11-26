// Pure rules of a spec-driven run: how a phase gate is recognised, what each gate button answers,
// how the phase moves, how the two opening questions are answered for the user, and the phase
// strip. The wording comes from the recordings in tests/fixtures/kiro-cli/ and kiro-platform.md.
// Plain TypeScript: no vscode, no DOM.

import { stripMarkdown } from './markdown';
import type { SpecFileKind } from './specModel';
import type { SpecFlow, SpecPhase, SpecType } from './types';

export type GateAction = 'proceed' | 'run-tasks' | 'pin-tasks' | 'stop-here' | 'revise';

/** The question Kiro usually asks at the gate after each phase document. It varies, so only the demo uses these. */
export const GATE_QUESTION: Record<SpecFileKind, string> = {
  requirements: 'Review the requirements, then:',
  design: 'Review the design, then:',
  tasks: 'Review the tasks, then:',
};

/** The option that moves on from each gate. */
export const GATE_PRIMARY: Record<SpecFileKind, string> = {
  requirements: 'Continue to design phase',
  design: 'Continue to tasks phase',
  tasks: 'Run required tasks',
};

/** The option that ends a spec run at the tasks gate. */
export const NOT_NOW = 'Not now';

const PHASES: readonly SpecFileKind[] = ['requirements', 'design', 'tasks'];

function plainLower(text: string): string {
  return stripMarkdown(text).replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * The phase of a gate, or undefined. Kiro's prompt fixes the option titles ("Continue to design
 * phase", "Continue to tasks phase", "Run required tasks") but not the question line: it said
 * "Review the tasks, then:" in one run and "Review the task list, then:" in the next. So the
 * option titles decide, ignoring case and markdown marks, and the question text is not compared.
 */
export function gateOf(_text: string, options: readonly { title: string }[]): SpecFileKind | undefined {
  const titles = options.map((option) => plainLower(option.title));
  for (const phase of PHASES) {
    if (titles.includes(plainLower(GATE_PRIMARY[phase]))) {
      return phase;
    }
  }
  return undefined;
}

/**
 * The answer a gate button sends. Undefined when the action does not exist at that phase (for
 * example 'run-tasks' at the design gate), or when 'revise' has no text.
 */
export function gateAnswer(phase: SpecFileKind, action: GateAction, text?: string): string | undefined {
  switch (action) {
    case 'proceed':
      return phase === 'tasks' ? undefined : GATE_PRIMARY[phase];
    case 'run-tasks':
      return phase === 'tasks' ? GATE_PRIMARY.tasks : undefined;
    case 'pin-tasks':
    case 'stop-here':
      return phase === 'tasks' ? NOT_NOW : undefined;
    case 'revise': {
      const typed = (text ?? '').trim();
      return typed === '' ? undefined : typed;
    }
  }
}

/**
 * The phase after an answer at a gate: requirements to design, design to tasks, "Run required
 * tasks" to building, "Not now" to stopped. Any other answer is feedback, and the phase stays.
 */
export function phaseAfterAnswer(phase: SpecFileKind, answer: string): SpecPhase {
  const said = plainLower(answer);
  if (phase === 'requirements' && said === plainLower(GATE_PRIMARY.requirements)) return 'design';
  if (phase === 'design' && said === plainLower(GATE_PRIMARY.design)) return 'tasks';
  if (phase === 'tasks' && said === plainLower(GATE_PRIMARY.tasks)) return 'building';
  if (phase === 'tasks' && said === plainLower(NOT_NOW)) return 'stopped';
  return phase;
}

const OPENING_ANSWER: Record<Exclude<SpecType, 'ask'>, string> = {
  feature: 'Build a Feature',
  bugfix: 'Fix a Bug',
  quick: 'Quick Spec',
};

/**
 * The answer the core gives to one of the two opening questions for a Spec type, or undefined to
 * show the question to the user. The question text is matched with "contains", because ACP asks
 * "What do you want to start with?" and the stream-json run asked "... for tiny-greet?". An
 * answer is only given when the option it names is among the options.
 */
export function autoAnswer(specType: SpecType, text: string, options: readonly { title: string }[]): string | undefined {
  if (specType === 'ask') return undefined;
  const asked = plainLower(text);
  const has = (title: string): boolean => options.some((option) => plainLower(option.title) === title.toLowerCase());
  if (asked.includes('new feature or a bugfix')) {
    const answer = OPENING_ANSWER[specType];
    return has(answer) ? answer : undefined;
  }
  if (asked.includes('what do you want to start with')) {
    return has('Requirements') ? 'Requirements' : undefined;
  }
  return undefined;
}

export type StripStep = 'requirements' | 'design' | 'tasks' | 'building';
export type StripMark = 'done' | 'current' | 'waiting' | 'ahead';

const STEPS: readonly StripStep[] = ['requirements', 'design', 'tasks', 'building'];

/**
 * The four steps of the phase strip with a mark each. With no phase all are ahead. A step before
 * the phase is done, the phase is current (waiting while its gate is open), later steps are
 * ahead. Stopped: the three documents are done. Done: all four are.
 */
export function phaseStrip(flow: SpecFlow | undefined, gateOpen: boolean): Array<{ step: StripStep; mark: StripMark }> {
  const phase = flow?.phase;
  return STEPS.map((step, index) => {
    if (phase === undefined) return { step, mark: 'ahead' as const };
    if (phase === 'done') return { step, mark: 'done' as const };
    if (phase === 'stopped') return { step, mark: index < 3 ? ('done' as const) : ('ahead' as const) };
    const at = STEPS.indexOf(phase);
    if (index < at) return { step, mark: 'done' as const };
    if (index > at) return { step, mark: 'ahead' as const };
    return { step, mark: gateOpen && phase !== 'building' ? ('waiting' as const) : ('current' as const) };
  });
}

/** The prompt that starts the build after "Run required tasks". The wording was verified against kiro-cli. */
export function buildPrompt(spec: string | undefined): string {
  const name = spec !== undefined && spec.trim() !== '' ? `the ${spec.trim()} spec` : 'the spec you just wrote';
  return `Run the required tasks of ${name}: implement them one by one and tick each in tasks.md.`;
}
