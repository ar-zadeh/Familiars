// Makes any snapshot safe to render. The webview can load while Kiro still runs an older extension
// host, whose snapshots lack the newer fields. normaliseSnapshot fills every list and map with an
// empty one and every record with its defaults, so no panel ever reads undefined.
// Plain TypeScript: no vscode, no DOM, no node: imports.

import { emptyNightSnapshot, resolveNightSettings } from './night/types';
import type { NightGameInfo, NightSnapshot, NightState } from './night/types';
import { TODO_ITEM_MAX, cleanNotes, cleanTitle, type TodoItem, type TodoTask } from './todo';
import type {
  Config,
  Crew,
  FocusStats,
  Note,
  Notification,
  Preferences,
  Room,
  Session,
  Snapshot,
} from './types';

/** Set at build time by esbuild, once per build, so the host and the webview of one build agree. */
declare const __BUILD_ID__: string;

/** The build this code was bundled in. 'dev' when no build set it (tests, type checks). */
export function buildId(): string {
  return typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
}

/** True when the snapshot came from a host of another build than this webview. */
export function hostIsStale(snapshot: Pick<Snapshot, 'version'>): boolean {
  return snapshot.version !== buildId();
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function map<T extends object>(value: unknown): T {
  return (isObject(value) ? value : {}) as T;
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function count(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

const DEFAULT_STATS: FocusStats = {
  dayKey: '',
  completedToday: 0,
  completedByRoom: {},
  protectedWaitSeconds: 0,
  returnToCodeMs: [],
  mugs: 0,
  handoffs: 0,
  undos: 0,
};

const DEFAULT_PREFS: Preferences = { reducedMotion: false, brighterHouse: false, soundEnabled: true, ambience: 'hearth' };

const DEFAULT_CONFIG: Config = {
  kiroCliPath: 'kiro-cli',
  defaultMode: 'default',
  trustAllTools: true,
  maxFocusSlots: 4,
  soundEnabled: true,
  reducedMotion: false,
  brighterHouse: false,
  approvalGate: true,
  demoAsksPermission: false,
  defaultModel: 'auto',
};

function stats(raw: unknown): FocusStats {
  const r = isObject(raw) ? raw : {};
  return {
    dayKey: text(r.dayKey),
    completedToday: count(r.completedToday, 0),
    completedByRoom: map(r.completedByRoom),
    protectedWaitSeconds: count(r.protectedWaitSeconds, 0),
    returnToCodeMs: list<number>(r.returnToCodeMs),
    mugs: count(r.mugs, 0),
    handoffs: count(r.handoffs, 0),
    undos: count(r.undos, 0),
  };
}

function prefs(raw: unknown): Preferences {
  const r = isObject(raw) ? raw : {};
  const ambience = r.ambience === 'off' || r.ambience === 'hearth' || r.ambience === 'rain' ? r.ambience : DEFAULT_PREFS.ambience;
  const out: Preferences = {
    reducedMotion: flag(r.reducedMotion, DEFAULT_PREFS.reducedMotion),
    brighterHouse: flag(r.brighterHouse, DEFAULT_PREFS.brighterHouse),
    soundEnabled: flag(r.soundEnabled, DEFAULT_PREFS.soundEnabled),
    ambience,
  };
  if (typeof r.reducedMotionSet === 'boolean') out.reducedMotionSet = r.reducedMotionSet;
  return out;
}

function config(raw: unknown): Config {
  const r = isObject(raw) ? raw : {};
  return {
    kiroCliPath: text(r.kiroCliPath, DEFAULT_CONFIG.kiroCliPath),
    defaultMode: r.defaultMode === 'spec' ? 'spec' : 'default',
    trustAllTools: flag(r.trustAllTools, DEFAULT_CONFIG.trustAllTools),
    maxFocusSlots: count(r.maxFocusSlots, DEFAULT_CONFIG.maxFocusSlots),
    soundEnabled: flag(r.soundEnabled, DEFAULT_CONFIG.soundEnabled),
    reducedMotion: flag(r.reducedMotion, DEFAULT_CONFIG.reducedMotion),
    brighterHouse: flag(r.brighterHouse, DEFAULT_CONFIG.brighterHouse),
    approvalGate: flag(r.approvalGate, DEFAULT_CONFIG.approvalGate),
    demoAsksPermission: flag(r.demoAsksPermission, DEFAULT_CONFIG.demoAsksPermission),
    defaultModel: text(r.defaultModel, DEFAULT_CONFIG.defaultModel) || DEFAULT_CONFIG.defaultModel,
  };
}

function session(raw: Session): Session {
  const out: Session = {
    ...raw,
    task: text(raw.task),
    statusLine: text(raw.statusLine),
    log: list<string>(raw.log),
    touched: list<string>(raw.touched),
    diff: map(raw.diff),
  };
  if (raw.crew !== undefined && raw.crew !== null) {
    out.crew = {
      ...raw.crew,
      stages: list(raw.crew.stages),
      report: text(raw.crew.report),
      scopeLabel: text(raw.crew.scopeLabel),
    };
  }
  if (raw.review !== undefined && raw.review !== null) {
    out.review = { ...raw.review, files: list(raw.review.files) };
  }
  return out;
}

function note(raw: Note): Note {
  return { ...raw, persona: text(raw.persona), reviewer: text(raw.reviewer) };
}

function crew(raw: Crew): Crew {
  return { ...raw, members: list(raw.members), name: text(raw.name), lastOrders: text(raw.lastOrders) };
}

function todoItem(raw: unknown): TodoItem | undefined {
  if (!isObject(raw) || typeof raw.id !== 'string') return undefined;
  const status = raw.status === 'in-progress' || raw.status === 'done' ? raw.status : 'to-do';
  const item: TodoItem = { id: raw.id, title: cleanTitle(raw.title), status, optional: raw.optional === true, notes: cleanNotes(raw.notes) };
  if (typeof raw.doneAt === 'number') item.doneAt = raw.doneAt;
  return item;
}

function todos(value: unknown): TodoTask[] {
  const out: TodoTask[] = [];
  for (const entry of list<unknown>(value).slice(0, TODO_ITEM_MAX)) {
    const item = todoItem(entry);
    if (item === undefined) continue;
    const subtasks = list<unknown>(isObject(entry) ? entry.subtasks : undefined).flatMap((sub) => todoItem(sub) ?? []);
    out.push({ ...item, subtasks });
  }
  return out;
}

const NIGHT_STATES: readonly NightState[] = ['off', 'needs-consent', 'asleep', 'at-work', 'stopped'];

/** Fills every Night field, so an older host (no `night`) gives state 'off' and empty lists. */
export function normaliseNight(raw: unknown): NightSnapshot {
  const base = emptyNightSnapshot();
  if (!isObject(raw)) return base;
  const games: NightGameInfo[] = [];
  for (const g of list<unknown>(raw.games)) {
    if (!isObject(g) || typeof g.id !== 'string') continue;
    const status = g.status === 'kept' || g.status === 'failed' ? g.status : 'new';
    games.push({
      id: g.id,
      title: text(g.title),
      blurb: text(g.blurb),
      created: text(g.created),
      status,
      changed: g.changed === true,
    });
  }
  const note = isObject(raw.note) && typeof raw.note.text === 'string' ? { at: count(raw.note.at, 0), text: raw.note.text } : null;
  const card = isObject(raw.parcelCard) && typeof raw.parcelCard.id === 'string'
    ? { id: raw.parcelCard.id, title: text(raw.parcelCard.title) }
    : null;
  return {
    settings: resolveNightSettings(isObject(raw.settings) ? (raw.settings as Parameters<typeof resolveNightSettings>[0]) : undefined),
    consent: raw.consent === 'valid' || raw.consent === 'stale' ? raw.consent : 'missing',
    consentOpen: flag(raw.consentOpen, false),
    state: NIGHT_STATES.includes(raw.state as NightState) ? (raw.state as NightState) : 'off',
    stoppedReason: text(raw.stoppedReason),
    hourLabel: text(raw.hourLabel, base.hourLabel),
    usedCredits: count(raw.usedCredits, 0),
    note,
    games,
    checking: list<string>(raw.checking).filter((x) => typeof x === 'string'),
    parcels: list<string>(raw.parcels).filter((x) => typeof x === 'string').slice(0, 3),
    parcelCard: card,
    demo: flag(raw.demo, false),
  };
}

/**
 * Returns a snapshot with every field present. The only place that guards against an older host:
 * every consumer after it can rely on the Snapshot type.
 */
export function normaliseSnapshot(input: unknown): Snapshot {
  const r: Json = isObject(input) ? input : {};
  const onboarding = isObject(r.onboarding) ? r.onboarding : {};
  const snapshot: Snapshot = {
    rooms: list<Room>(r.rooms),
    notes: list<Note>(r.notes).map(note),
    sessions: list<Session>(r.sessions).map(session),
    notifications: list<Notification>(r.notifications),
    games: map(r.games),
    stats: stats(r.stats),
    prefs: prefs(r.prefs),
    config: config(r.config),
    engines: list(r.engines),
    personas: list<string>(r.personas),
    personasByRoom: map(r.personasByRoom),
    otherFolders: list<string>(r.otherFolders),
    workspaceName: text(r.workspaceName),
    specs: list(r.specs),
    crews: list<Crew>(r.crews).map(crew),
    todos: todos(r.todos),
    night: normaliseNight(r.night),
    models: list(r.models),
    modelsDemo: flag(r.modelsDemo, false),
    onboarding: { dismissed: flag(onboarding.dismissed, false), demoTried: flag(onboarding.demoTried, false) },
    hooksConnected: flag(r.hooksConnected, false),
    roomOffers: list(r.roomOffers),
    canFocusChat: flag(r.canFocusChat, false),
    hooksStale: flag(r.hooksStale, false),
    loaded: flag(r.loaded, false),
  };
  if (typeof r.version === 'string') snapshot.version = r.version;
  if (isObject(r.specsQuill)) snapshot.specsQuill = r.specsQuill as unknown as Snapshot['specsQuill'];
  return snapshot;
}
