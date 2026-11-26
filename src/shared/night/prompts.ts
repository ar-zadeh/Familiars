// The Night Workshop's words: the four briefs, member prompts, the context files the host writes into the
// workbench, and the texts of notes and failures. Plain TypeScript: no vscode, no DOM, no node: imports.
// Nothing from the user's workspace goes into any of it.

import { buildCrewReport, CROW_NAME_MAX } from '../crew';
import type { Crew, CrewStage } from '../types';
import { LIMITS, SAMPLE_TITLE } from './types';
import type { NightRole } from './types';

export const WORKSHOP_NAME = 'The Night Workshop';
export const NIGHT_TASK = 'Make one new calm lounge game for tonight.';
export const NIGHT_SCOPE_TEXT = 'the Night Workshop workbench, which is your current folder';
export const WORKSHOP_FILES = ['design.md', 'game.js', 'manifest.json', 'morning-note.md'] as const;

/** The built-in lounge games, by title, for `context/builtin-games.md`. Kept in step with the game registry by hand. */
export const BUILTIN_GAME_TITLES: readonly string[] = [
  'Greenhouse',
  'Sand Tray',
  'Lantern Nonogram',
  'Lantern Circuit',
  'Arcane Match',
  'Spirit Sweeper',
  'Abyssal Garden',
];

export const GUARDRAILS = [
  'no timers or countdowns that pressure the player, and no streaks',
  'no fail state that punishes (no game over, no lives, no lost progress)',
  'it saves on every action (api.save) and restores with api.load',
  'it works with mouse and keyboard',
  'it respects api.reducedMotion with a still variant',
  'it is original: never a copy or clone of an existing commercial game, its name or its look',
  'it uses the Candlelit Ink palette (api.palette)',
] as const;

/** The Workshop briefs of Requirements 7.5 to 7.8. */
export const WORKSHOP_BRIEFS: Record<NightRole, string> = {
  scout:
    'Read the files in context/ first: game-api.md (the game API and its limits), builtin-games.md, night-games.md ' +
    'and reference/ (a small finished game). Then write design.md: a one-page design note for ONE new calm lounge ' +
    'game. It must be original: copy no existing commercial game, its name or its look. It must meet every ' +
    `guardrail (${GUARDRAILS.join('; ')}), use the Candlelit Ink colours, and fit the game API. Name the game, ` +
    'say how it is played with mouse and with keyboard, what is saved, and what the still variant looks like.',
  builder:
    'Read design.md and context/game-api.md. Implement the game as game.js and manifest.json in the current ' +
    'folder, against the game API, following design.md. game.js is one module with exactly one export, ' +
    '"export function create(api) {", that returns an object. Check it against the list of banned words in ' +
    'context/game-api.md before you finish, because a banned word fails the check even in a comment.',
  tester:
    'The extension ran the validator on your crew\'s files. Read the validation report below, fix game.js and ' +
    'manifest.json in the current folder so that the validator passes, and say in your note what you changed. ' +
    'You cannot run anything yourself: you have no shell. Fix only what the report names, and keep the game as ' +
    'designed.',
  reviewer:
    'Check the game (game.js and manifest.json) against design.md and the guardrails. Fix small problems only. ' +
    'Do not rewrite the game, and do not add anything banned by context/game-api.md. Then write morning-note.md ' +
    `of at most ${LIMITS.morningNote} characters for the user: what the game is, how to play it, and what the ` +
    'crew is unsure about.',
};

/** The crew that The Night Workshop is made of. */
export function makeWorkshopCrew(id: string): Crew {
  const members: Array<[string, NightRole]> = [
    ['Corvin', 'scout'],
    ['Morrow', 'builder'],
    ['Vesper', 'tester'],
    ['Sable', 'reviewer'],
  ];
  return {
    id,
    name: WORKSHOP_NAME,
    members: members.map(([name, role]) => ({ name: name.slice(0, CROW_NAME_MAX), role, persona: '', orders: '' })),
    scope: { kind: 'workspace' },
    lastOrders: '',
    runs: 0,
    night: true,
  };
}

/** One member's prompt, in the structure of kiro-crews Requirement 7.4 with the Workshop briefs. */
export function nightMemberPrompt(a: {
  crew: Crew;
  index: number;
  notes: readonly string[];
  /** The Validation_Report, for the Tester only. */
  validation?: string;
  /** Which repair round this is, for the Tester only. */
  round?: number;
}): string {
  const { crew, index, notes } = a;
  const n = crew.members.length;
  const me = crew.members[index];
  if (me === undefined) {
    throw new Error('no such crew member');
  }
  const role = me.role as NightRole;
  const blocks: string[] = [];
  blocks.push(`You are ${me.name}, the ${role} of the Kiro crew "${crew.name}" (member ${index + 1} of ${n}).`);
  blocks.push(`Crew order: ${crew.members.map((m) => `${m.name} (${m.role})`).join('  ')}`);
  blocks.push(`The crew's task: ${NIGHT_TASK}`);
  blocks.push(`Your part: ${WORKSHOP_BRIEFS[role]}`);
  if (role === 'tester') {
    blocks.push(
      `Validation report${a.round !== undefined ? ` (repair round ${a.round} of ${LIMITS.repairRounds})` : ''}:\n` +
        `${(a.validation ?? '(none)').trim()}`,
    );
  }
  if (me.orders.trim() !== '') {
    blocks.push(`Standing orders for you: ${me.orders.trim()}`);
  }
  blocks.push(`Work in ${NIGHT_SCOPE_TEXT}.`);
  const earlier = crew.members
    .slice(0, index)
    .map((m, i) => ({ m, note: notes[i] ?? '' }))
    .filter((x) => x.note !== '');
  if (earlier.length > 0) {
    blocks.push(
      `Hand-off notes from the crew so far:\n${earlier.map((x) => `--- ${x.m.name} (${x.m.role}) ---\n${x.note}`).join('\n\n')}`,
    );
  }
  if (index < n - 1) {
    const next = crew.members[index + 1];
    if (next !== undefined) {
      blocks.push(
        `When you are done, end with a short hand-off note for ${next.name}, the ${next.role}: what you did, what is left and what to watch out for.`,
      );
    }
  } else {
    blocks.push('You are the last member of the crew. When you are done, end with a short summary for the user.');
  }
  blocks.push(`Write only these files: ${WORKSHOP_FILES.join(', ')}. You have no shell and cannot read outside this folder.`);
  return blocks.join('\n\n');
}

// ---- Context files -------------------------------------------------------------------------------------------

export function builtinGamesDoc(): string {
  return (
    '# Built-in lounge games\n\nThe lounge already has these games. Make something that is not like any of them.\n\n' +
    BUILTIN_GAME_TITLES.map((t) => `- ${t}`).join('\n') +
    '\n'
  );
}

export function nightGamesDoc(games: ReadonlyArray<{ title: string; blurb: string; status: string }>): string {
  const rows = games.filter((g) => g.title !== '');
  if (rows.length === 0) {
    return '# Earlier night games\n\nNone yet. The reference game in reference/ is called ' + SAMPLE_TITLE + '. Do not remake it.\n';
  }
  return (
    '# Earlier night games\n\nDo not repeat the idea of any of these.\n\n' +
    rows.map((g) => `- ${g.title}: ${g.blurb} (${g.status})`).join('\n') +
    '\n'
  );
}

// ---- Failures, notes and the report --------------------------------------------------------------------------

export type NightFailReason =
  | 'validator'
  | 'credit-cap'
  | 'needed-you'
  | 'turn-timeout'
  | 'run-timeout'
  | 'kiro-closed'
  | 'kiro-failed'
  | 'slots-busy'
  | 'turned-off'
  | 'stopped'
  | 'save-failed';

export function failureNote(reason: NightFailReason, a: { cap?: number; asked?: string } = {}): string {
  switch (reason) {
    case 'validator':
      return 'The validator never passed.';
    case 'credit-cap':
      return `Stopped at the credit cap of ${a.cap ?? 0} credits.`;
    case 'needed-you':
      return `The Night Workshop needed you: "${(a.asked ?? '').slice(0, 200)}"`;
    case 'turn-timeout':
      return 'A crow ran out of time (20 minutes).';
    case 'run-timeout':
      return 'The night ran out of time (90 minutes).';
    case 'kiro-closed':
      return 'Kiro closed during the night run. Nothing was shipped.';
    case 'kiro-failed':
      return 'kiro-cli failed.';
    case 'slots-busy':
      return 'All focus slots were busy. Nothing ran tonight.';
    case 'turned-off':
      return 'Turned off.';
    case 'stopped':
      return 'Stopped by you.';
    case 'save-failed':
      return 'The night crew could not save its work.';
  }
}

/** The Crew_Report: the stage list, plus why the run ended and the last validation report. */
export function buildNightReport(a: {
  stages: readonly CrewStage[];
  outcome: string;
  validation?: string;
  asked?: string;
}): string {
  const parts = [`# The Night Workshop\n\n${a.outcome}`, buildCrewReport(a.stages)];
  if (a.asked !== undefined && a.asked !== '') {
    parts.push(`## What the crew asked\n\n${a.asked}`);
  }
  if (a.validation !== undefined && a.validation.trim() !== '') {
    parts.push(`## Last validation report\n\n\`\`\`\n${a.validation.trim()}\n\`\`\``);
  }
  return parts.join('\n\n') + '\n';
}

/** The Morning_Note as stored: the crew's text, cut, plus any note of our own. */
export function morningNote(crewText: string, extra: string[]): string {
  const base = crewText.trim().slice(0, LIMITS.morningNote);
  return [base === '' ? '(The crew left no morning note.)' : base, ...extra].join('\n\n');
}

export const NOTHING_NEW_NOTE =
  'The crew has nothing new to show tonight. Discard the sample to see the flow again.';
export const REVIEWER_DROPPED_NOTE = "The reviewer's last edits failed the validator and were dropped.";