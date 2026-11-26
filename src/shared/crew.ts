// Pure crew logic: roles, presets, names, drafts, hydration, prompts, notes and the report.
// Plain TypeScript. No vscode, no DOM, no node imports.

import { mulberry32 } from './characterGen';
import { cleanEffort, cleanModelId } from './models';
import type { Crew, CrewMember, CrewScope, CrewStage, Role } from './types';

export const ROOKERY_ID = 'rookery';
export const MAX_CREWS = 12;
export const MAX_MEMBERS = 4;
export const CREW_NAME_MAX = 40;
export const CROW_NAME_MAX = 18;
export const STANDING_ORDERS_MAX = 400;
export const ORDERS_MAX = 4000;
export const HANDOFF_MAX = 1200;

export const ROLES: readonly Role[] = ['scout', 'builder', 'tester', 'reviewer', 'scribe'];

export interface RoleInfo {
  label: string;
  colour: string;
  blurb: string;
  working: string;
  brief: string;
}

export const ROLE_INFO: Record<Role, RoleInfo> = {
  scout: {
    label: 'Scout',
    colour: '#8ec8ff',
    blurb: 'reads the code and writes the plan',
    working: 'surveying the code',
    brief:
      'Survey the code this task touches. Do not edit any files. Write a short plan: the files to change, the order of the work and the risks.',
  },
  builder: {
    label: 'Builder',
    colour: '#f2a541',
    blurb: 'makes the change',
    working: 'building the change',
    brief:
      "Carry out the task. Follow the scout's plan if there is one, keep the change focused, and make sure it builds.",
  },
  tester: {
    label: 'Tester',
    colour: '#93e2b6',
    blurb: 'adds tests and runs them',
    working: 'testing the change',
    brief:
      "Add or update focused tests for the crew's change and run them. Fix what fails, or explain why it cannot pass yet.",
  },
  reviewer: {
    label: 'Reviewer',
    colour: '#b9aaff',
    blurb: 'checks the work for bugs',
    working: 'reviewing the work',
    brief:
      "Review the crew's changes for bugs, edge cases and regressions. Fix small problems yourself and report anything bigger.",
  },
  scribe: {
    label: 'Scribe',
    colour: '#efe4cc',
    blurb: 'writes the docs and the summary',
    working: 'writing it up',
    brief:
      'Update the documentation the change affects (README, comments, changelog) and write the summary the user will read.',
  },
};

/**
 * The info for a role, or the Builder's when the role is not one of ROLES. Drawing code uses this,
 * so a crew with an odd role from saved data or a newer host still draws.
 */
export function roleInfo(role: unknown): RoleInfo {
  return typeof role === 'string' && Object.prototype.hasOwnProperty.call(ROLE_INFO, role) ? ROLE_INFO[role as Role] : ROLE_INFO.builder;
}

export interface Preset {
  id: string;
  label: string;
  roles: readonly Role[];
}

export const PRESETS: readonly Preset[] = [
  { id: 'sbr', label: 'Scout → Builder → Reviewer', roles: ['scout', 'builder', 'reviewer'] },
  { id: 'bt', label: 'Builder → Tester', roles: ['builder', 'tester'] },
  { id: 'sbts', label: 'Scout → Builder → Tester → Scribe', roles: ['scout', 'builder', 'tester', 'scribe'] },
  { id: 'r', label: 'Reviewer only', roles: ['reviewer'] },
];

export const CROW_NAMES: readonly string[] = [
  'Corvin',
  'Morrow',
  'Vesper',
  'Sable',
  'Cinder',
  'Quoth',
  'Hollow',
  'Ebon',
  'Nyx',
  'Rook',
  'Soot',
  'Jet',
  'Bramble',
  'Inkwing',
  'Thistle',
  'Grimsby',
];

export interface CrewDraft {
  /** Set when editing. */
  id?: string;
  name: string;
  scope: CrewScope;
  members: Array<{ name: string; role: Role; persona: string; orders: string; model?: string; effort?: string }>;
  /** The crew's default model. '' uses the defaultModel setting. */
  model?: string;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

function cleanLine(text: unknown, max: number): string {
  return String(text ?? '').replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Picks a Crow_Name seeded by the crew name and position, skipping names already taken. */
export function pickCrowName(crewName: string, position: number, taken: ReadonlySet<string>): string {
  const used = new Set<string>();
  for (const t of taken) used.add(t.toLowerCase());
  const rand = mulberry32(hashString(`${crewName}\u0000${position}`));
  const start = Math.floor(rand() * CROW_NAMES.length);
  for (let k = 0; k < CROW_NAMES.length; k++) {
    const name = CROW_NAMES[(start + k) % CROW_NAMES.length];
    if (!used.has(name.toLowerCase())) return name;
  }
  // Unreachable with at most four members, but stay total.
  let n = 2;
  while (used.has(`${CROW_NAMES[start]} ${n}`.toLowerCase())) n++;
  return `${CROW_NAMES[start]} ${n}`.slice(0, CROW_NAME_MAX);
}

export function normaliseDraft(draft: CrewDraft): CrewDraft {
  const name = cleanLine(draft.name, CREW_NAME_MAX);
  const source = Array.isArray(draft.members) ? draft.members.slice(0, MAX_MEMBERS) : [];
  const seen = new Set<string>();
  const members = source.map((m) => {
    let crow = cleanLine(m.name, CROW_NAME_MAX);
    if (crow && seen.has(crow.toLowerCase())) crow = '';
    if (crow) seen.add(crow.toLowerCase());
    return {
      name: crow,
      role: ROLES.includes(m.role) ? m.role : ('builder' as Role),
      persona: cleanLine(m.persona, 200),
      orders: String(m.orders ?? '').trim().slice(0, STANDING_ORDERS_MAX),
      model: cleanModelId(m.model),
      effort: cleanEffort(m.effort),
    };
  });
  members.forEach((m, i) => {
    if (m.name) return;
    m.name = pickCrowName(name, i, seen);
    seen.add(m.name.toLowerCase());
  });
  const out: CrewDraft = { name, scope: draft.scope, members, model: cleanModelId(draft.model) };
  if (draft.id !== undefined) out.id = draft.id;
  return out;
}

export function validateDraft(draft: CrewDraft, ctx: { crewCount: number; isNew: boolean }): string | undefined {
  if (draft.name.trim() === '' || draft.members.length === 0) {
    return 'A crew needs a name and at least one member.';
  }
  if (ctx.isNew && ctx.crewCount >= MAX_CREWS) {
    return 'The Rookery holds 12 crews. Retire one before defining another.';
  }
  return undefined;
}

export function crewFromDraft(draft: CrewDraft, id: string, previous?: Crew): Crew {
  return {
    id,
    name: draft.name,
    members: draft.members.map((m) => ({
      name: m.name,
      role: m.role,
      persona: m.persona,
      orders: m.orders,
      model: cleanModelId(m.model),
      effort: cleanEffort(m.effort),
    })),
    scope: draft.scope.kind === 'room' ? { kind: 'room', path: draft.scope.path } : { kind: 'workspace' },
    lastOrders: previous?.lastOrders ?? '',
    runs: previous?.runs ?? 0,
    model: cleanModelId(draft.model),
  };
}

export function presetMembers(preset: Preset, crewName: string): CrewDraft['members'] {
  const taken = new Set<string>();
  return preset.roles.map((role, i) => {
    const name = pickCrowName(crewName, i, taken);
    taken.add(name);
    return { name, role, persona: '', orders: '' };
  });
}

export const STARTER_CREW: Omit<Crew, 'id'> = {
  name: 'The Night Shift',
  members: [
    { name: 'Corvin', role: 'scout', persona: '', orders: '' },
    { name: 'Morrow', role: 'builder', persona: '', orders: '' },
    { name: 'Vesper', role: 'reviewer', persona: '', orders: '' },
  ],
  scope: { kind: 'workspace' },
  lastOrders: '',
  runs: 0,
};

const ABSOLUTE = /^(?:[a-zA-Z]:[\\/]|\/|\\\\)/;

function hydrateMember(raw: unknown, seen: Set<string>): CrewMember | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.role !== 'string' || !ROLES.includes(r.role as Role)) return undefined;
  let name = typeof r.name === 'string' ? cleanLine(r.name, CROW_NAME_MAX) : '';
  if (name && seen.has(name.toLowerCase())) name = '';
  return {
    name,
    role: r.role as Role,
    persona: typeof r.persona === 'string' ? cleanLine(r.persona, 200) : '',
    orders: typeof r.orders === 'string' ? r.orders.trim().slice(0, STANDING_ORDERS_MAX) : '',
    model: cleanModelId(r.model),
    effort: cleanEffort(r.effort),
  };
}

function hydrateCrew(raw: unknown): Crew | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id === '') return undefined;
  const name = typeof r.name === 'string' ? cleanLine(r.name, CREW_NAME_MAX) : '';
  if (!name || !Array.isArray(r.members)) return undefined;
  const seen = new Set<string>();
  const members: CrewMember[] = [];
  for (const m of r.members) {
    if (members.length >= MAX_MEMBERS) break;
    const member = hydrateMember(m, seen);
    if (!member) continue;
    if (member.name) seen.add(member.name.toLowerCase());
    members.push(member);
  }
  if (members.length === 0) return undefined;
  members.forEach((m, i) => {
    if (m.name) return;
    m.name = pickCrowName(name, i, seen);
    seen.add(m.name.toLowerCase());
  });
  let scope: CrewScope = { kind: 'workspace' };
  const s = r.scope as Record<string, unknown> | null | undefined;
  if (s && typeof s === 'object' && s.kind === 'room' && typeof s.path === 'string' && ABSOLUTE.test(s.path)) {
    scope = { kind: 'room', path: s.path };
  }
  const runs = typeof r.runs === 'number' && Number.isInteger(r.runs) && r.runs >= 0 ? r.runs : 0;
  return {
    id: r.id,
    name,
    members,
    scope,
    lastOrders: typeof r.lastOrders === 'string' ? r.lastOrders.slice(0, ORDERS_MAX) : '',
    runs,
    model: cleanModelId(r.model),
    ...(r.night === true ? { night: true as const } : {}),
  };
}

/**
 * Reads saved crews: `{ seeded: true, crews }` or a bare array.
 * Returns undefined when nothing usable was saved, so the core can create the starter crew.
 */
export function hydrateCrews(saved: unknown): Crew[] | undefined {
  let list: unknown;
  let seeded = false;
  if (Array.isArray(saved)) {
    list = saved;
  } else if (saved && typeof saved === 'object') {
    const o = saved as Record<string, unknown>;
    list = o.crews;
    seeded = o.seeded === true;
  }
  if (!Array.isArray(list)) return undefined;
  const crews: Crew[] = [];
  const ids = new Set<string>();
  for (const raw of list) {
    if (crews.length >= MAX_CREWS) break;
    const crew = hydrateCrew(raw);
    if (!crew || ids.has(crew.id)) continue;
    ids.add(crew.id);
    crews.push(crew);
  }
  if (crews.length === 0 && !(seeded && list.length === 0)) return undefined;
  return crews;
}

export function memberPrompt(a: {
  crew: Crew;
  index: number;
  orders: string;
  scopeText: string;
  notes: readonly string[];
}): string {
  const { crew, index, orders, scopeText, notes } = a;
  const n = crew.members.length;
  const me = crew.members[index];
  const blocks: string[] = [];
  blocks.push(`You are ${me.name}, the ${me.role} of the Kiro crew "${crew.name}" (member ${index + 1} of ${n}).`);
  blocks.push(`Crew order: ${crew.members.map((m) => `${m.name} (${m.role})`).join(' → ')}`);
  blocks.push(`The crew's task: ${orders}`);
  blocks.push(`Your part: ${ROLE_INFO[me.role].brief}`);
  if (me.orders.trim() !== '') blocks.push(`Standing orders for you: ${me.orders.trim()}`);
  blocks.push(`Work in ${scopeText}.`);
  if (index > 0) {
    const earlier = crew.members
      .slice(0, index)
      .map((m, i) => `--- ${m.name} (${m.role}) ---\n${notes[i] ?? '(no hand-off note)'}`);
    blocks.push(`Hand-off notes from the crew so far:\n${earlier.join('\n\n')}`);
  }
  if (index < n - 1) {
    const next = crew.members[index + 1];
    blocks.push(
      `When you are done, end with a short hand-off note for ${next.name}, the ${next.role}: what you did, what is left and what to watch out for.`,
    );
  } else {
    blocks.push(
      'You are the last member of the crew. When you are done, end with a short summary for the user: what the crew changed and anything they should check.',
    );
  }
  return blocks.join('\n\n');
}

export function handOffNote(finalText: string): string {
  const collapsed = String(finalText ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n[ \t]*(?:\n[ \t]*)+/g, '\n\n')
    .trim();
  if (collapsed === '') return '(no hand-off note)';
  return collapsed.length > HANDOFF_MAX ? collapsed.slice(collapsed.length - HANDOFF_MAX).trim() : collapsed;
}

export function runSummary(stages: readonly CrewStage[], crewName: string): string {
  const done = stages.filter((s) => s.status === 'done').length;
  return `${crewName} finished: ${done} of ${stages.length} crows done.`;
}

export function buildCrewReport(stages: readonly CrewStage[]): string {
  return stages
    .map((s) => {
      let body = s.note;
      if (!body) {
        body =
          s.status === 'skipped'
            ? '(skipped)'
            : s.status === 'snag'
              ? '(hit a snag)'
              : s.status === 'working'
                ? '(at work)'
                : '(waiting)';
      }
      return `## ${s.name} (${s.role})\n${body}`;
    })
    .join('\n\n');
}

export function taskTitle(orders: string): string {
  const line = String(orders ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .find((l) => l !== '');
  if (!line) return 'the task';
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line;
}
