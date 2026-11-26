// The studio core. It owns all state and runs unchanged in the extension host and in the
// browser preview. Hosts pass an Adapter for every effect: posting, storage, folders, runners,
// config and time. Plain TypeScript: no vscode, no DOM, no node: imports.

import { demoSpecName, startDemo, startDemoMember } from './demoRunner';
import { startCrewRun } from './crewRun';
import { NightController } from './night/controller';
import type { NightPorts } from './night/controller';
import type { NightHost } from './night/nightRun';
import type { CrewHooks, CrewRunScope, MemberLauncher, MemberRunHandle, MemberRunHooks, MemberRunRequest } from './crewRun';
import { approvalAction } from './hookEvents';
import { QUESTION_CONTEXT_MAX, cleanOptions, cleanQuestionText, plainTextQuestion, tail } from './questionText';
import { autoAnswer, buildPrompt as specBuildPrompt, gateAnswer, gateOf, phaseAfterAnswer } from './specFlow';
import type { GateAction } from './specFlow';
import type { ApprovalNeededLine, BridgeEvent, HookLine } from './hookEvents';
import { isWebviewMessage } from './protocol';
import type { HostToWebview, WebviewToHost } from './protocol';
import { generateCharacter } from './characterGen';
import {
  ORDERS_MAX,
  ROOKERY_ID,
  STARTER_CREW,
  crewFromDraft,
  hydrateCrews,
  normaliseDraft,
  taskTitle,
  validateDraft,
} from './crew';
import type { CrewDraft } from './crew';
import {
  SKIPPED,
  cleanRoomName,
  isAbsolutePath,
  isInsidePath,
  joinPath,
  normalizePath,
  pathKey,
  pinRoom,
  roomAtPath,
  roomFor,
  roomForAbsolute,
  suggestFolder,
  folderLabel,
} from './rooms';
import { agentName, nameOf, plainText } from './roomText';
import { clipAtWord, stripMarkdown } from './markdown';
import { parseVerdict } from './verdict';
import type { Finding, Verdict } from './verdict';
import { AUTO_MODEL, EFFORT_SEED, cleanEffort, cleanModelId, cleanModels, effortFor, mergeModels } from './models';
import { buildId } from './snapshot';
import { buildSpecModel, tickTask } from './specModel';
import {
  TODO_ITEM_MAX,
  addTodo,
  clearDoneTodos,
  cleanTitle,
  editTodo,
  findTodo,
  hydrateTodos,
  indentTodo,
  itemCount,
  moveTodo,
  parseTodoMarkdown,
  removeTodo,
  sampleTodos,
  setTodoStatus,
  type TodoTask,
} from './todo';
import type { SpecFileKind, SpecModel, SpecSourceFiles } from './specModel';
import type { ChangedFile, ReviewCollected, ReviewHost, ReviewScope, UndoReport } from './review';
import { hookToolKind, isStillWorking, toolStatusLine } from './status';
import type {
  Ambience,
  Config,
  Crew,
  CrewMember,
  EngineInfo,
  Engine,
  FocusStats,
  GameStateMap,
  ModelInfo,
  Note,
  Onboarding,
  Notification,
  NotificationKind,
  PendingApproval,
  Preferences,
  QuestionOption,
  Room,
  RoomOffer,
  Runner,
  Session,
  SessionQuestion,
  SessionState,
  Slot,
  Snapshot,
  SpecType,
} from './types';

/** A question a runner hands to the core. */
export interface RunnerQuestion {
  /** The runner's handle for the answer: the JSON-RPC request id, or 'plain' for a plain-text question. */
  id: string;
  toolCallId?: string;
  text: string;
  options: QuestionOption[];
  /** The agent's text of the turn so far. The core keeps the last 4000 characters. */
  context: string;
  source: 'user-input' | 'permission-fallback' | 'plain-text';
}

/** One question in a session's queue, head first. */
interface AskEntry {
  question: SessionQuestion;
  /** RunnerQuestion.id, or '' for a question of a hooked chat. */
  runnerId: string;
  toolCallId?: string;
  /** For a plain-text question: the summary the run would have shown as done. */
  summary?: string;
}

/** The most characters of an answer the core accepts. */
const ANSWER_MAX = 8000;

/** Phases in the order a spec run goes through them. */
const PHASE_ORDER: readonly string[] = ['requirements', 'design', 'tasks', 'building', 'done'];

function isSpecType(value: unknown): value is SpecType {
  return value === 'ask' || value === 'feature' || value === 'bugfix' || value === 'quick';
}

/** One approval request that waits for an answer. A session's queue holds them earliest first. */
interface PendingRequest {
  requestId: string;
  /** The command from the hook, or '' when the request has none. */
  command: string;
  /** One-line text such as "edit src/app.ts". */
  action: string;
  /** The state the agent was in before the first request. Restored when the queue empties. */
  priorState: SessionState;
}

/** Handed to a runner so it can report progress. The core applies each call and emits a snapshot. */
export interface RunnerHooks {
  setState(state: SessionState, statusLine?: string): void;
  log(line: string): void;
  touch(file: string): void;
  diff(file: string, added: number, removed: number): void;
  /** The agent asks to use a tool. action, such as "edit src/a.ts", is shown on the card. */
  askApproval(command: string, action?: string): void;
  /** The agent asks the user something. The runner registers the request before calling, because the core may answer at once. */
  ask?(question: RunnerQuestion): void;
  /** A spec phase document was written or revised. */
  specCheckpoint?(checkpoint: { spec: string; phase: SpecFileKind; path: string }): void;
  /** Reports the Kiro session id the stream names. Lets the core match a hook request to a run it launched. */
  kiroSession?(kiroSessionId: string): void;
  /** Reports context window use, 0 to 100. */
  context(percent: number): void;
  /** The stream's session config: the model in use and the models it lists, with rates and effort levels. */
  model?(report: { current: string; models: ModelInfo[] }): void;
  /**
   * The run ended well. The summary, when given, becomes the status line and the last log entry.
   * The report, when given, is the agent's whole final answer as markdown.
   */
  finish(summary?: string, report?: string): void;
  /** The exact prompt the run was started with, for the first entry of the timeline. */
  prompt?(text: string): void;
  /** The run failed. The message becomes the status line and the last log entry. */
  fail(message: string): void;
}

/** Returned by a runner so the core can answer an approval or stop the runner. */
export interface RunnerHandle {
  answer(allow: boolean): void;
  cancel(): void;
  /** Sends more text to the same agent. Throws a UserError when the agent cannot take it now. Demo runs have none. */
  followUp?(text: string, options?: { model?: string; effort?: string; keepBaseline?: boolean }): void;
  /**
   * Delivers the answer to a question made by `ask`. A live request is replied to. A plain-text
   * question becomes the next prompt of the session. Throws a UserError when it cannot be delivered.
   */
  answerQuestion?(id: string, text: string): void;
}

/** Everything the core needs from its host. */
export interface Adapter {
  /** Posts one message to the webview. Called with each snapshot and each effect. */
  post(msg: HostToWebview): void;
  /** Synchronous read of saved data for a versioned key. Undefined when nothing is saved. */
  load(key: string): unknown;
  /** Saves data under a versioned key. */
  save(key: string, value: unknown): void;
  /**
   * Top-level folder names of the first workspace folder, that folder's name and its absolute
   * path. With no workspace open, the name and path are empty and there are no folders.
   */
  listFolders(): Promise<{ rootName: string; rootPath: string; folders: string[] }>;
  /** Creates a folder at an absolute path, whose parent must exist. Rejects when the folder cannot be made. */
  createFolder(path: string): Promise<void>;
  /**
   * Opens the native folder picker, which can choose any folder on disk. Resolves with the
   * absolute path, or undefined when the user cancels.
   */
  pickFolder(options: { title: string; defaultPath?: string }): Promise<string | undefined>;
  /** For each absolute path, whether a folder is there now. */
  foldersExist(paths: string[]): Promise<boolean[]>;
  /**
   * Tells the host which room folders lie outside the workspace, so it can let chats in them find
   * this window and open their files. Called each time the rooms change.
   */
  syncRoomFolders?(outside: string[]): void;
  /**
   * Checks that hook events from a chat in an outside room folder will reach this window.
   * Resolves with a sentence about what will not work, or undefined when all is well.
   */
  checkHookLink?(folder: string): Promise<string | undefined>;
  /**
   * Opens a file, given its path relative to the workspace root, or an absolute path inside a
   * room folder. When `line` is given, the cursor goes to that zero-based line. Rejects when it
   * cannot be opened.
   */
  openFile(path: string, line?: number): Promise<void>;
  /**
   * Opens text as a markdown document in the editor beside the panel. Nothing is written to disk.
   * Hosts without an editor, such as the browser preview, leave it out.
   */
  openReport?(title: string, text: string): Promise<void>;
  /**
   * Starts a runner for a session in a room. The core applies the hooks' calls to state. The
   * runner calls `prepare` before each launch and each follow-up, and starts when it resolves.
   */
  startRunner(session: Session, note: Note, hooks: RunnerHooks, room: Room, prepare: () => Promise<void>): RunnerHandle;
  /**
   * Starts one crew member as a kiro-cli run. Hosts without kiro-cli, such as the browser
   * preview, leave it out, and every crew run then uses the demo launcher.
   */
  startMemberRun?(req: MemberRunRequest, hooks: MemberRunHooks): MemberRunHandle;
  /**
   * Reads and writes the real files behind the dossier's review buttons. Hosts without a file
   * system, such as the browser preview, leave it out, and demo agents pretend.
   */
  review?: ReviewHost;
  /**
   * Writes .kiro/agents/semantic_reviewer.json from the copy bundled in the extension, into
   * `folder` (the folder kiro-cli runs in for an outside room) or the workspace when it is left
   * out. Never overwrites a file. Resolves true when it wrote the file, and false when one was there.
   */
  ensureReviewerAgent?(folder?: string): Promise<boolean>;
  /**
   * Reads every folder directly under `.kiro/specs/` of the workspace. Hosts without a workspace
   * leave it out, and the core then has no specs.
   */
  listSpecs?(): Promise<SpecSourceFiles[]>;
  /**
   * Calls the listener once for each create, change or delete under `.kiro/specs/`. The call has
   * no payload, since the core always rescans everything. Returns a function that stops the calls.
   */
  onSpecsChanged?(listener: () => void): () => void;
  /** Writes new text to one spec's tasks.md. Throws a UserError when the write fails. */
  writeTasksFile?(folder: string, text: string): Promise<void>;
  /** Checks whether Kiro CLI is installed and logged in. Hosts without kiro-cli leave it out. */
  probeKiroCli?(): Promise<EngineInfo>;
  /** The models kiro-cli lists, with credit rates. Hosts without kiro-cli leave it out. */
  listModels?(): Promise<ModelInfo[]>;
  /** True when listModels gives a made-up list, as in the browser preview. */
  modelsAreDemo?: boolean;
  /** True while the Kiro hooks are connected and watched. Hosts without hooks leave it out. */
  hooksConnected?(): boolean;
  /**
   * Names of the agent personas in .kiro/agents of `folder` (the folder kiro-cli runs in for an
   * outside room), or of the workspace when it is left out. Hosts without a workspace leave it out.
   */
  listPersonas?(folder?: string): Promise<string[]>;
  /** True lets a demo run tick tasks.md, for hosts where the file is in memory (the browser preview). */
  tickDemoRuns?: boolean;
  /** True gives a workspace with no saved to-do list a short sample one, as in the browser preview and the pages demo. */
  sampleTodos?: boolean;
  /** Current kiroFamiliars settings. Missing values fall back to the defaults. */
  config(): Partial<Config>;
  /** Current time in milliseconds. */
  now(): number;
  /** Runs fn after ms milliseconds. Returns a function that cancels it. */
  setTimer(fn: () => void, ms: number): () => void;
  /**
   * Delivers each hook event read from the runtime event log. Returns a function that stops
   * delivery. Hosts without Kiro hooks, such as the browser preview, leave it out.
   */
  onHookEvent?(listener: (event: BridgeEvent) => void): () => void;
  /**
   * Writes the decision file that answers an approval request. 'pass' tells the bridge to print
   * nothing, so Kiro shows its own prompt. Throws a UserError when the write fails, and the core
   * then keeps the request pending.
   */
  writeDecision?(requestId: string, answer: boolean | 'pass'): void;
  /** Installs the Kiro hooks in the workspace. Hosts without hooks leave it out. */
  connectHooks?(): Promise<void>;
  /** Removes the Kiro hooks that Kiro Familiars installed. Hosts without hooks leave it out. */
  removeHooks?(): Promise<void>;
  /** Focuses the Kiro chat input. Rejects with a UserError when the command fails. Hosts without Kiro leave it out. */
  focusKiroChat?(): Promise<void>;
  /** True while hooks are connected but the installed hook file lacks the question hooks. */
  hooksOutdated?(): boolean;
  /** Writes one fake spec file into the host's in-memory specs. Only the browser preview has it. */
  writeDemoSpecFile?(spec: string, file: SpecFileKind, text: string): void;
  /** Reads user-level saved data (not per workspace) for a versioned key. Hosts without it keep nothing. */
  loadGlobal?(key: string): unknown;
  /** Saves user-level data under a versioned key. */
  saveGlobal?(key: string, value: unknown): void;
  /** The Night Workshop's host: settings, store, turns and validator. A host without it has no Night Workshop. */
  night?: NightHost;
}

/**
 * A failure with a plain-language reason. The core shows the message in a toast.
 * Any other error shows a generic toast.
 */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UserError';
  }
}

const GENERIC_FAILURE = 'Kiro Familiars could not do that. Try again.';

/** Defaults from the kiroFamiliars settings in package.json. */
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
  defaultModel: AUTO_MODEL,
};

const DEFAULT_PREFERENCES: Preferences = {
  reducedMotion: false,
  brighterHouse: false,
  soundEnabled: true,
  ambience: 'hearth',
};

const AMBIENCES: readonly Ambience[] = ['off', 'hearth', 'rain'];

/** The most focus slots the Rule of 4 allows, as package.json says. */
const MAX_FOCUS_SLOTS = 6;

/** Calling cards kept at once. The webview shows the newest two. */
const MAX_NOTIFICATIONS = 8;

const DEFAULT_REVIEWER = 'semantic_reviewer';

/** A rescan waits this long after the last change under .kiro/specs. */
const SPEC_RESCAN_MS = 450;

/** The times that decide whether tasks.md is stale (Decision 7). Milliseconds since the epoch. */
interface SpecClock {
  /** The requirements and design text, joined, so one comparison shows whether either changed. */
  sourceKey: string;
  /** When requirements or design last changed. */
  sourceAt: number;
  /** When tasks.md was last written by something other than the Grimoire. */
  tasksAt: number;
}

/** What the last scan kept for one spec: its source, its stale flag, its clock and its active lines. */
interface SpecRecord extends SpecClock {
  source: SpecSourceFiles;
  stale: boolean;
  /** The active task lines the model was last built with, as a key. See activeKeyOf. */
  activeKey: string;
}

/** A stable key for a set of task lines, so that a change to the set shows as a change of key. */
function activeKeyOf(lines: ReadonlySet<number>): string {
  return [...lines].sort((a, b) => a - b).join(',');
}

/** The Spec_File paths a hook event can name: `.kiro/specs/<folder>/<file>`, matched case-insensitively. */
const SPEC_FILE_PATH = /^\.kiro\/specs\/([^/]+)\/(requirements|bugfix|design|tasks)\.md$/i;

/** How long the quill stays on the Lectern after a Spec_File write. */
const QUILL_MS = 5000;
/** Least time between two quill toasts for the same spec and file. */
const QUILL_TOAST_GAP_MS = 30000;

/** The file name a quill toast gives for each file kind. */
const SPEC_FILE_NAMES: Record<SpecFileKind, string> = {
  requirements: 'requirements.md',
  design: 'design.md',
  tasks: 'tasks.md',
};

/**
 * The spec and file kind of a path that Kiro wrote, or undefined for any other path. bugfix.md
 * counts as the requirements file, so its plaque reads REQUIREMENTS.
 */
function specWriteOf(path: string): { spec: string; file: SpecFileKind } | undefined {
  const match = SPEC_FILE_PATH.exec(path);
  if (match === null) {
    return undefined;
  }
  const name = match[2].toLowerCase();
  const file: SpecFileKind = name === 'design' ? 'design' : name === 'tasks' ? 'tasks' : 'requirements';
  return { spec: match[1], file };
}

/** The familiar hops this long after sign-off, then the next queued note starts. */
const CELEBRATE_MS = 1600;
/** The familiar then walks out this long before it is removed. */
const DEPART_MS = 1600;
/** A builder with Build to Review ticked hands over this long after it succeeds. */
const HANDOFF_DELAY_MS = 900;
/** Return-to-code times kept in the stats. */
const MAX_RETURN_SAMPLES = 50;
/** A gap longer than this is not a return to code, so it is not counted. */
const MAX_RETURN_MS = 10 * 60 * 1000;
/** Longest title of a reviewer note. */
const REVIEW_TITLE_MAX = 80;
/** Longest builder summary put in a reviewer's prompt. */
const REVIEW_SUMMARY_MAX = 600;
/** Longest title a note gets from its prompt. The dossier shows it in full on hover. */
const NOTE_TITLE_MAX = 80;
/** Longest report kept on a session. The snapshot carries it on every change. */
const REPORT_MAX = 40000;
/** What every reviewer prompt ends with, so a verdict can be read whatever persona reviews. */
const REVIEW_FORMAT = [
  'End your reply with a line that reads exactly "Verdict: Approve" or "Verdict: Changes needed".',
  'When the verdict is Changes needed, put a numbered list of findings right after that line, most severe first.',
  'Each finding names the file (with the line), what is wrong, and a suggested fix. Write nothing after the list.',
  'You are read-only: never edit a file.',
].join('\n');

const DEMO_ENGINE: EngineInfo = { engine: 'demo', available: true, note: '' };

/** Local day as YYYY-MM-DD. */
function localDayKey(ms: number): string {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function emptyStats(now: number): FocusStats {
  return {
    dayKey: localDayKey(now),
    completedToday: 0,
    completedByRoom: {},
    protectedWaitSeconds: 0,
    returnToCodeMs: [],
    mugs: 0,
    handoffs: 0,
    undos: 0,
  };
}

/** Versioned storage keys. Only Game_State, Focus_Stats and Preferences are saved. */
export const KEYS = {
  games: 'kiroFamiliars.v1.games',
  stats: 'kiroFamiliars.v1.stats',
  prefs: 'kiroFamiliars.v1.prefs',
  rooms: 'kiroFamiliars.v1.rooms',
  crews: 'kiroFamiliars.v1.crews',
  models: 'kiroFamiliars.v1.models',
  onboarding: 'kiroFamiliars.v1.onboarding',
  todos: 'kiroFamiliars.v1.todos',
  nightConsent: 'kiroFamiliars.v1.nightConsent',
} as const;

const DEFAULT_ONBOARDING: Onboarding = { dismissed: false, demoTried: false };

/** Saved room assignments: whether the user has chosen, and the absolute folder of each slot ('' for an empty slot). */
const DEFAULT_SAVED_ROOMS = { assigned: false, slots: ['', '', '', ''] as string[] };

/** A saved folder path longer than this is ignored. */
const MAX_SAVED_PATH = 1024;

/** A game id: a lower-case word, so it can never be __proto__ or another object key with a special meaning. */
const GAME_ID = /^[a-z][a-z0-9-]{0,39}$/;

/** True for a non-null object that is not an array. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True for a Spec_Link: a string spec, a whole-number line index from 0, and a string title. */
function isSpecLink(value: unknown): value is { spec: string; lineIndex: number; title: string } {
  return (
    isPlainObject(value) &&
    typeof value.spec === 'string' &&
    typeof value.lineIndex === 'number' &&
    Number.isInteger(value.lineIndex) &&
    value.lineIndex >= 0 &&
    typeof value.title === 'string'
  );
}

/** True when a saved value has the same kind as its default. Numbers must also be finite. */
function fitsDefault(defaultValue: unknown, saved: unknown): boolean {
  if (Array.isArray(defaultValue)) {
    return Array.isArray(saved);
  }
  if (typeof defaultValue === 'number') {
    return typeof saved === 'number' && Number.isFinite(saved);
  }
  return typeof saved === typeof defaultValue;
}

/**
 * Merges saved data over defaults field by field. Only the fields named in the defaults are kept.
 * A saved value is used only when it has the kind of its default. Anything else gives the default.
 * Saved data that is missing or not an object gives the defaults.
 */
function mergeDefaults<T extends object>(defaults: T, saved: unknown): T {
  const fields = defaults as Record<string, unknown>;
  const source = isPlainObject(saved) ? saved : {};
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(fields)) {
    const fallback = fields[key];
    const value = source[key];
    if (isPlainObject(fallback)) {
      out[key] = mergeDefaults(fallback, value);
    } else {
      out[key] = fitsDefault(fallback, value) ? value : fallback;
    }
  }
  return out as T;
}

/** Keeps the entries of a Room-keyed count map whose values are counts of 0 or more. */
function countsOf(saved: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isPlainObject(saved)) {
    return out;
  }
  for (const [key, value] of Object.entries(saved)) {
    if (key !== '__proto__' && typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      out[key] = value;
    }
  }
  return out;
}

/** Keeps saved game slices whose ids are valid and whose values are objects. There are no per-game defaults yet. */
function gamesOf(saved: unknown): GameStateMap {
  const out: GameStateMap = {};
  if (!isPlainObject(saved)) {
    return out;
  }
  for (const [id, slice] of Object.entries(saved)) {
    if (GAME_ID.test(id) && isPlainObject(slice)) {
      out[id] = { ...slice };
    }
  }
  return out;
}

/** Fills each missing setting with its default. maxFocusSlots is a whole number from 1 to 6. */
function resolveConfig(raw: Partial<Config>): Config {
  const slots = raw.maxFocusSlots;
  return {
    kiroCliPath: raw.kiroCliPath ?? DEFAULT_CONFIG.kiroCliPath,
    defaultMode: raw.defaultMode ?? DEFAULT_CONFIG.defaultMode,
    trustAllTools: raw.trustAllTools ?? DEFAULT_CONFIG.trustAllTools,
    maxFocusSlots:
      typeof slots === 'number' && Number.isInteger(slots) && slots >= 1
        ? Math.min(MAX_FOCUS_SLOTS, slots)
        : DEFAULT_CONFIG.maxFocusSlots,
    soundEnabled: raw.soundEnabled ?? DEFAULT_CONFIG.soundEnabled,
    reducedMotion: raw.reducedMotion ?? DEFAULT_CONFIG.reducedMotion,
    brighterHouse: raw.brighterHouse ?? DEFAULT_CONFIG.brighterHouse,
    approvalGate: raw.approvalGate ?? DEFAULT_CONFIG.approvalGate,
    demoAsksPermission: raw.demoAsksPermission ?? DEFAULT_CONFIG.demoAsksPermission,
    defaultModel: cleanModelId(raw.defaultModel) || DEFAULT_CONFIG.defaultModel,
  };
}

/** A Kiro session id as a safe part of a core session id: letters, digits, '_' and '-', cut to 80. */
function cleanSid(sid: string): string {
  return sid.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);
}

function reasonFor(error: unknown): string {
  return error instanceof UserError ? error.message : GENERIC_FAILURE;
}

/** The status line for a state that is back in place after an approval. The line the agent had before is not kept, so this gives the general line for the state. */
function restoredStatus(state: SessionState): string {
  switch (state) {
    case 'reading':
    case 'editing':
    case 'running-command':
    case 'thinking':
      return toolStatusLine(state);
    default:
      return toolStatusLine('thinking');
  }
}

export class StudioCore {
  private readonly listeners = new Set<(snapshot: Snapshot) => void>();

  private rooms: Room[] = [];
  /** The one room build, shared by every ready message. */
  private initRun: Promise<void> | undefined;
  /** False until buildInitialRooms has finished. Sent as Snapshot.loaded. */
  private loaded = false;
  private rootName = '';
  /** The absolute path of the workspace root, or '' when no folder is open. */
  private rootPath = '';
  /** Top-level folders that can be rooms: no dot folders and none of the SKIPPED names. */
  private folders: string[] = [];
  private notificationCount = 0;
  private notes: Note[] = [];
  private sessions: Session[] = [];
  private notifications: Notification[] = [];
  private games: GameStateMap = {};
  private stats: FocusStats;
  /** What the user chose in the studio. A preference that is not here follows the kiroFamiliars setting. */
  private prefOverrides: Partial<Preferences> = {};
  private sessionCount = 0;
  private noteCount = 0;
  /** The defined crews. Loaded and seeded by loadSaved. */
  private crews: Crew[] = [];
  private crewIdCount = 0;
  /** The user's own to-do list, and the number its next item gets. */
  private todos: TodoTask[] = [];
  private todoNext = 1;
  private models: ModelInfo[] = [];
  private onboarding: Onboarding = { ...DEFAULT_ONBOARDING };
  /** Chats that work in a folder with no room, each with the folder offered for it. */
  private offers: RoomOffer[] = [];
  private offerCount = 0;
  /** Folders the user declined an offer for, by path key. Lasts until the studio reloads. */
  private readonly declinedFolders = new Set<string>();
  /** The absolute files each roomless chat has touched, to work out the folder to offer. */
  private readonly roomlessFiles = new Map<string, { files: string[]; root?: string }>();
  /** Session id -> the ReviewScope of a crew run, so scopeOf and the host see the Scope, not a room. */
  private readonly crewScopes = new Map<string, ReviewScope>();
  /** Demo agents started so far. The next demo is numbered demoCount + 1. */
  private demoCount = 0;
  /** Runner handles by session id, so answers and cancels reach the right runner. */
  private readonly handles = new Map<string, RunnerHandle>();
  /** Hook session id -> core session id. */
  private readonly hookLinks = new Map<string, string>();
  /** Core ids of the kiro-cli runs this studio launched with trustAllTools on. They never ask. */
  private readonly trustedRuns = new Set<string>();
  /** Kiro session ids (the stream's and the hook payload's) of those runs. */
  private readonly trustedKiroSessions = new Set<string>();
  /** Core session id -> approval requests waiting for an answer, earliest first. */
  private readonly approvals = new Map<string, PendingRequest[]>();
  /** Core session id -> questions waiting for an answer, head first. */
  private readonly asks = new Map<string, AskEntry[]>();
  /** `${session id}:${tool call id}` of the opening questions the core answered itself, once each. */
  private readonly autoAnswered = new Set<string>();
  /** Session id -> the absolute path of each phase document Kiro wrote. Never in the snapshot. */
  private readonly checkpoints = new Map<string, Partial<Record<SpecFileKind, string>>>();
  /** Sessions to prompt for the build when the turn ends ("Run required tasks" was answered). */
  private readonly buildPending = new Set<string>();
  private questionCount = 0;
  /** Spec folders that demo runs made, so a second demo with the same words writes to the same one. */
  private readonly demoSpecNames = new Set<string>();
  /** What the last Kiro CLI check found. A host with no check stays unavailable. */
  private kiroCli: EngineInfo;
  private personas: string[] = [];
  /** Personas by room id, read from the folder kiro-cli runs in for that room. */
  private personasByRoom: Record<string, string[]> = {};
  /** How each run last ended, by session id. Only a run that ended well may tick tasks.md. */
  private readonly outcomes = new Map<string, 'ok' | 'stopped' | 'failed'>();
  private checking: Promise<void> | undefined;
  /** The Night Workshop: its state, schedule and run. All effects go through Adapter.night. */
  private readonly night: NightController;
  /** The hooks of the Night session that is running, by session id. */
  private readonly nightHooks = new Map<string, CrewHooks>();
  /** When each session last finished, for the return-to-code time. */
  private readonly doneAt = new Map<string, number>();
  /** Bumped for each review read of a session, so only the newest result is used. */
  private readonly reviewRuns = new Map<string, number>();
  /** Sessions whose Undo is running. */
  private readonly undoing = new Set<string>();
  /** Sessions that were signed off and are celebrating or leaving. */
  private readonly leaving = new Set<string>();
  /** Builders whose automatic handoff waits for their changes to be read. */
  private readonly pendingHandoff = new Set<string>();
  /** The spec models, sorted by folder name. Rebuilt by each scan, and for a spec whose active lamps change. */
  private specs: SpecModel[] = [];
  /** What the last scan kept for each spec folder. */
  private specRecords = new Map<string, SpecRecord>();
  /** Folder -> the tasks.md text last read from disk or last written by the check-off. tickTask works on it. */
  private readonly rawTasksText = new Map<string, string>();
  /** Folder -> the tasks.md text this core wrote itself. A scan that reads this text does not count it as a change. */
  private readonly ownTasksWrites = new Map<string, string>();
  /** The check-off writes still to run, in order. Each one waits for the one before, so each reads the text that one wrote. */
  private specWrites: Promise<void> = Promise.resolve();
  /** Cancels the pending rescan, when a change under .kiro/specs has started the 450 ms wait. */
  private cancelSpecRescan: (() => void) | undefined;
  /** Stops the watch on .kiro/specs. */
  private unwatchSpecs: (() => void) | undefined;
  /** Counts the scans started. A scan that a newer scan has overtaken changes nothing. */
  private specScanRun = 0;
  /** The quill on the Lectern, or undefined when none is shown. */
  private specsQuill: Snapshot['specsQuill'];
  /** Cancels the timer that clears the quill. A new quill cancels the old timer, so each quill shows for its full time. */
  private cancelQuillClear: (() => void) | undefined;
  /** `${spec}:${file}` -> when a quill toast for that file last went out. */
  private readonly quillToastAt = new Map<string, number>();

  constructor(private readonly adapter: Adapter) {
    this.kiroCli = {
      engine: 'kiro-cli',
      available: false,
      note: adapter.probeKiroCli ? 'checking' : 'not found',
    };
    this.stats = emptyStats(adapter.now());
    this.loadSaved();
    this.night = new NightController(this.nightPorts());
    adapter.onHookEvent?.((event) => this.applyHookEvent(event));
    this.unwatchSpecs = adapter.onSpecsChanged?.(() => this.scheduleRescan());
    this.runAsync(() => this.rescanSpecs());
    this.runAsync(() => this.night.init());
  }

  /** The complete state. Each call returns a fresh copy, so callers cannot change the core. */
  getSnapshot(): Snapshot {
    this.rollDay();
    const state: Snapshot = {
      rooms: this.rooms,
      notes: this.notes,
      // A hook chat with no room is not shown anywhere until it gets one.
      sessions: this.sessions.filter((session) => session.roomId !== null),
      notifications: this.notifications,
      games: this.games,
      stats: this.stats,
      prefs: this.currentPrefs(),
      config: this.config(),
      engines: [this.kiroCli, DEMO_ENGINE],
      personas: this.personas,
      personasByRoom: this.personasByRoom,
      otherFolders: this.folders.filter(
        (folder) => !this.rooms.some((room) => !room.isRoot && !room.external && room.folder === folder),
      ),
      workspaceName: this.rootName,
      specs: this.currentSpecs(),
      crews: this.crews,
      todos: this.todos,
      night: this.night.snapshot(),
      specsQuill: this.specsQuill,
      version: buildId(),
      models: this.models,
      modelsDemo: this.adapter.modelsAreDemo === true,
      onboarding: this.onboarding,
      hooksConnected: this.adapter.hooksConnected?.() === true,
      roomOffers: this.offers,
      canFocusChat: this.adapter.focusKiroChat !== undefined,
      hooksStale: this.adapter.hooksOutdated?.() === true,
      loaded: this.loaded,
    };
    const copy = structuredClone(state);
    markOtherChanged(copy.sessions);
    return copy;
  }

  /** Runs `listener` after each snapshot is posted. Returns a function that removes it. */
  onChange(listener: (snapshot: Snapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Handles one message from the webview. Unknown messages are ignored and change nothing.
   * A message that fails posts a toast with the reason. A snapshot is posted either way.
   */
  handle(message: unknown): void {
    if (!isWebviewMessage(message)) {
      return;
    }
    try {
      this.dispatch(message);
    } catch (error) {
      // Handlers check their input before they change state, so a failure leaves state as it was.
      this.adapter.post({ type: 'effect:toast', text: reasonFor(error) });
    }
    this.emit();
  }

  /** Posts the full snapshot to the webview and tells each listener. */
  private emit(): void {
    const snapshot = this.getSnapshot();
    this.adapter.post({ type: 'state:snapshot', state: snapshot });
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  /**
   * Applies one event from the runtime event log: a hook event, or an approval request or expiry.
   * An event with no session id changes nothing.
   */
  private applyHookEvent(event: BridgeEvent): void {
    if (event.sid === '') {
      return;
    }
    if (event.ev === 'approval_expired') {
      this.expireApproval(event.rid);
      return;
    }
    if (event.ev === 'approval_needed') {
      if (this.isTrustedRun(event)) {
        this.allowTrusted(event.rid);
        return;
      }
      this.addApproval(event);
      return;
    }
    const hook: HookLine = event;
    const sessionId = this.sessionFor(hook);
    this.changeSession(sessionId, (session) => {
      // Only a hook session moves between rooms and changes state. An Own_Session keeps the
      // state and room its runner set, and gets only its touched files and log lines.
      const external = session.runner === 'kiro-hook';
      if (external) {
        this.placeSession(session, hook);
        if (session.roomId === null) {
          this.noteRoomless(session, hook);
        }
      }
      switch (hook.trg) {
        case 'UserPromptSubmit':
          if (external) {
            this.clearChatQuestion(session);
          }
          if (external && (session.state === 'done' || session.state === 'in-review')) {
            this.dropNotifications(session.id, ['done', 'error']);
            this.setState(session, 'thinking', toolStatusLine('thinking'));
          }
          if (external) {
            // A new turn: a new baseline, and the last turn's changes are no longer the current ones.
            void this.prepareReview(session, 'hook', hook.sid);
          }
          if (external && session.task === 'Kiro chat' && hook.prompt !== '') {
            session.task = hook.prompt;
          }
          if (hook.prompt !== '') {
            this.pushLog(session, `You: ${hook.prompt}`);
          }
          return;
        case 'PostToolUse':
          // The user answered in Kiro chat.
          if (external && (hook.cat === 'ask' || hook.tool === 'user_input')) {
            this.clearChatQuestion(session);
          }
          return;
        case 'PreToolUse': {
          if (hook.cat === 'ask') {
            // A hooked chat asks. Only a chat that Kiro Familiars did not launch can wait in Kiro chat.
            if (external) {
              this.askInChat(session, hook);
            }
            return;
          }
          if (external) {
            this.clearChatQuestion(session);
          }
          const kind = hookToolKind(hook.cat);
          const file = hook.paths[0];
          const line = toolStatusLine(kind, { file, command: hook.cmd });
          if (external && session.state !== 'done') {
            this.setState(session, kind, line);
          }
          if (hook.cat === 'write') {
            for (const path of hook.paths) {
              this.touchFile(session, path);
              // The event holds paths only, not file text, so the core cannot compare a tasks.md
              // write with ownTasksWrites. The Grimoire's own check-off never goes through a hook,
              // so its writes never reach this branch.
              const spec = hook.root === undefined ? specWriteOf(path) : undefined;
              if (spec !== undefined) {
                this.showQuill(spec.spec, spec.file);
              }
            }
          }
          this.pushLog(session, line);
          return;
        }
        case 'PreTaskExec':
          this.pushLog(session, 'Task started');
          return;
        case 'PostTaskExec':
          this.pushLog(session, 'Task finished');
          return;
        case 'Stop':
          this.denyAll(session.id);
          if (external) {
            this.clearChatQuestion(session);
          }
          if (external && session.roomId === null) {
            // The turn ended with no room, so there is nothing to show. The next prompt starts afresh.
            this.removeSession(session.id);
          } else if (external) {
            this.setState(session, 'done', 'Finished');
          }
          return;
        default:
          // SessionStart only creates the session, and the other triggers change nothing.
          return;
      }
    });
  }

  /**
   * The core session for a hook event. Uses the session this hook session is linked to, else the
   * Own_Session that the event names, else a new familiar that starts thinking at once.
   */
  private sessionFor(event: {
    sid: string;
    own: string;
    prompt?: string;
    trg?: string;
    cat?: string;
    paths?: string[];
    root?: string;
  }): string {
    const linked = this.hookLinks.get(event.sid);
    if (linked !== undefined && this.sessions.some((session) => session.id === linked)) {
      return linked;
    }
    if (event.own !== '') {
      const own = this.sessions.find(
        (session) => session.id === event.own && session.runner === 'kiro-cli',
      );
      if (own !== undefined) {
        this.hookLinks.set(event.sid, own.id);
        return own.id;
      }
    }
    const session = this.createSession(null, event.prompt || 'Kiro chat', 'kiro-hook', `hook-${cleanSid(event.sid)}`);
    // The room comes first, so the baseline is taken in the folder the chat works in.
    this.placeSession(session, { cat: event.cat ?? '', paths: event.paths ?? [], root: event.root });
    this.setState(session, 'thinking', toolStatusLine('thinking'));
    this.hookLinks.set(event.sid, session.id);
    if (event.trg !== 'UserPromptSubmit') {
      // A chat first seen mid-turn gets its baseline now. A prompt takes its own.
      void this.prepareReview(session, 'hook', event.sid);
    }
    return session.id;
  }

  /**
   * Gives a hook session its room. A session with no room takes the first room that any of the
   * event's paths falls in. A write moves the session to the room of its first path when that
   * room differs. Other categories never move it.
   */
  private placeSession(session: Session, event: { cat: string; paths: string[]; root?: string }): void {
    // A chat in a folder outside the workspace names that folder as `root`. It belongs to the room
    // that holds the folder, or to no room when the folder is no longer a room.
    const base = event.root ?? this.rootPath;
    const rootRoom = event.root === undefined ? undefined : roomAtPath(this.rooms, event.root);
    if (event.root !== undefined && rootRoom === undefined) {
      return;
    }
    const roomOf = (path: string): Room | undefined =>
      roomForAbsolute(this.rooms, isAbsolutePath(path) ? normalizePath(path) : joinPath(base, path));
    if (session.roomId === null) {
      if (rootRoom !== undefined) {
        session.roomId = rootRoom.id;
      }
      for (const path of event.paths) {
        if (session.roomId !== null) {
          break;
        }
        const room = roomOf(path);
        if (room !== undefined) {
          session.roomId = room.id;
        }
      }
    }
    if (event.cat === 'write' && event.paths.length > 0) {
      const room = roomOf(event.paths[0]);
      if (room !== undefined) {
        session.roomId = room.id;
      }
    }
  }

  /**
   * True when the request comes from a run this studio launched with trustAllTools on: it names
   * our session in own, or carries the Kiro session id the run's stream reported. A chat seen
   * only through the hooks (Kiro IDE) is never trusted here and follows the user's own Kiro settings.
   */
  private isTrustedRun(event: { sid: string; own: string }): boolean {
    if (event.own !== '' && this.trustedRuns.has(event.own)) {
      return true;
    }
    if (this.trustedKiroSessions.has(event.sid)) {
      return true;
    }
    const linked = this.hookLinks.get(event.sid);
    return linked !== undefined && this.trustedRuns.has(linked);
  }

  /** Answers a trusted run's request with allow at once, so no lantern, card, curtain or notification appears. */
  private allowTrusted(requestId: string): void {
    try {
      this.adapter.writeDecision?.(requestId, true);
    } catch {
      // The request stays unshown. The bridge steps aside for our runs, and Kiro decides on its own.
    }
  }

  /** Starts or stops treating a run as trusted, from the trustAllTools setting at the moment it launches. */
  private noteTrust(sessionId: string): void {
    if (this.config().trustAllTools) {
      this.trustedRuns.add(sessionId);
    } else {
      this.trustedRuns.delete(sessionId);
    }
  }

  /**
   * Adds an approval request to its session's queue (13.10). A request whose id is already queued
   * is ignored. The first request in the queue becomes the pending approval and gets its card.
   */
  private addApproval(event: ApprovalNeededLine): void {
    if (this.findApproval(event.rid) !== undefined) {
      return;
    }
    const sessionId = this.sessionFor(event);
    this.changeSession(sessionId, (session) => {
      if (session.runner === 'kiro-hook') {
        this.placeSession(session, event);
        if (session.roomId === null) {
          // No room shows this chat, so no card or curtain could ask the user. A 'pass' makes the
          // bridge print nothing, and Kiro shows its own prompt.
          try {
            this.adapter.writeDecision?.(event.rid, 'pass');
          } catch {
            // The bridge then expires the request by itself and Kiro asks as usual.
          }
          return;
        }
      }
      const queue = this.approvals.get(session.id) ?? [];
      const action =
        event.summary !== '' ? event.summary : approvalAction(event.tool, event.paths, event.cmd);
      queue.push({
        requestId: event.rid,
        command: event.cmd,
        action,
        // A request behind another one keeps the state from before the first request.
        priorState: queue.length > 0 ? queue[0].priorState : session.state,
      });
      this.approvals.set(session.id, queue);
      if (queue.length === 1) {
        session.pendingApproval = { command: event.cmd || action, action, requestId: event.rid };
        session.state = 'waiting-approval';
        session.statusLine = 'Waiting for your nod';
      }
    });
  }

  /** Drops a request whose bridge stopped waiting (13.9). A request behind the head only leaves the queue. */
  private expireApproval(requestId: string): void {
    const found = this.findApproval(requestId);
    if (found === undefined) {
      return;
    }
    this.changeSession(found.sessionId, (session) => {
      const queue = this.approvals.get(session.id) ?? [];
      const [removed] = queue.splice(found.index, 1);
      if (found.index === 0 && removed !== undefined) {
        this.settleApprovals(session, removed);
      }
    });
  }

  /** Finds the queued request with this id, in any session. */
  private findApproval(requestId: string): { sessionId: string; index: number } | undefined {
    for (const [sessionId, queue] of this.approvals) {
      const index = queue.findIndex((request) => request.requestId === requestId);
      if (index !== -1) {
        return { sessionId, index };
      }
    }
    return undefined;
  }

  /**
   * Answers the head request of a session's queue through its decision file (13.7). A failed
   * write throws, so the request stays pending and the error is shown.
   */
  private answerQueued(sessionId: string, allow: boolean): void {
    const queue = this.approvals.get(sessionId) ?? [];
    const head = queue[0];
    if (this.adapter.writeDecision === undefined) {
      throw new UserError('This answer cannot be sent from here. Use the Kiro Familiars panel in VS Code.');
    }
    this.adapter.writeDecision(head.requestId, allow);
    queue.shift();
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    if (session === undefined) {
      this.approvals.delete(sessionId);
      return;
    }
    this.settleApprovals(session, head);
  }

  /**
   * Runs after the head request has left the queue. The next request becomes the pending approval
   * with a new card (13.10). When none is left, the session returns to the state it had (13.8).
   */
  private settleApprovals(session: Session, answered: PendingRequest): void {
    const queue = this.approvals.get(session.id) ?? [];
    if (queue.length === 0) {
      this.approvals.delete(session.id);
      this.restoreFromApproval(session, answered.priorState);
      return;
    }
    const next = queue[0];
    // The next request takes over the saved state, so the restore after it is current.
    next.priorState = answered.priorState;
    session.pendingApproval = {
      command: next.command || next.action,
      action: next.action,
      requestId: next.requestId,
    };
    session.state = 'waiting-approval';
    session.statusLine = 'Waiting for your nod';
    this.dropNotifications(session.id, ['approval']);
    this.addNotification(session, 'approval', session.pendingApproval);
  }

  /** Puts a session back in the state it had before its approvals, and removes its approval card. */
  private restoreFromApproval(session: Session, priorState: SessionState): void {
    delete session.pendingApproval;
    session.state = priorState;
    session.statusLine = restoredStatus(priorState);
    this.dropNotifications(session.id, ['approval']);
  }

  /**
   * Denies every queued approval of a session through its decision files, then clears the queue
   * (13.11, 13.12). A failed write is ignored: the bridge then expires that request on its own.
   */
  private denyAll(sessionId: string): void {
    const queue = this.approvals.get(sessionId);
    if (queue === undefined) {
      return;
    }
    this.approvals.delete(sessionId);
    for (const request of queue) {
      try {
        this.adapter.writeDecision?.(request.requestId, false);
      } catch {
        // A failed write is ignored: the bridge expires the request when no decision comes.
      }
    }
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    const head = queue[0];
    if (session !== undefined && head !== undefined && session.state === 'waiting-approval') {
      this.restoreFromApproval(session, head.priorState);
    }
  }

  private config(): Config {
    return resolveConfig(this.adapter.config());
  }

  private dispatch(message: WebviewToHost): void {
    switch (message.type) {
      // ---- 3.3 Rooms and notes: init, room:pin, room:create, note:create, note:start,
      //      note:delete, note:signoff, and queue auto-start.
      case 'ready':
        // The first ready builds the Rooms. handle() posts the snapshot straight away, and the
        // snapshot is posted again when the folders have been read.
        this.runAsync(() => this.init());
        this.runAsync(() => this.refreshEngines());
        return;
      case 'engines:refresh':
        this.runAsync(() => this.refreshEngines());
        this.runAsync(() => this.checkRoomFolders());
        return;
      case 'specs:refresh':
        this.runAsync(() => this.rescanSpecs());
        return;
      case 'room:pin':
        this.pinRoomTo(message.roomId, message.slot);
        return;
      case 'room:pin-folder':
        this.pinFolder(message.folder, message.slot);
        return;
      case 'room:create':
        this.runAsync(() => this.createRoom(message.name, message.parent));
        return;
      case 'room:assign':
        this.runAsync(() => this.assignRoom(message.slot));
        return;
      case 'room:clear':
        this.clearRoom(message.slot);
        return;
      case 'folder:pick':
        this.runAsync(() => this.pickParent(message.purpose));
        return;
      case 'note:create':
        this.createNote(message);
        return;
      case 'note:start':
        this.startQueuedNote(message.noteId);
        return;
      case 'note:delete':
        this.deleteNote(message.noteId);
        return;
      case 'note:signoff':
        this.signOffNote(message.noteId);
        return;

      // ---- 3.2 Sessions: creation, state changes, log cap, touched files, diff stats, runner hooks.

      // ---- 3.4 Rule of 4: the check inside startNote, the Overdrive bypass, and the queue fallback.

      // ---- 3.5 Persistence: minigame:patch and prefs:set. Saves, the day check and the
      //      completed-today count are in the 3.5 helpers below.
      case 'minigame:patch':
        this.patchGame(message.game, message.patch);
        return;
      case 'focus:protect':
        this.protectWait(message.seconds);
        return;
      case 'mug:deliver':
        this.deliverMug(message.sessionId, message.flavour);
        return;
      case 'prefs:set':
        this.setPrefs(message);
        return;

      // ---- 4.2 Demo: demo:add and approval:answer, with the demo count and the Rule of 4 bypass.
      case 'demo:add':
        this.addDemo(message.roomId);
        return;
      case 'approval:answer':
        this.answerApproval(message.sessionId, message.allow);
        return;
      case 'question:answer':
        this.answerQuestionMessage(message.sessionId, message.text);
        return;
      case 'gate:choose':
        this.chooseGate(message.sessionId, message.action, message.text);
        return;
      case 'question:not-a-question':
        this.notAQuestion(message.sessionId);
        return;
      case 'spec:open-file':
        this.openSpecFile(message.sessionId, message.file);
        return;
      case 'chat:focus':
        this.focusChat();
        return;

      // ---- Panels: calling cards, the dossier and the menu.
      case 'notification:dismiss':
        this.notifications = this.notifications.filter((card) => card.id !== message.id);
        return;
      case 'session:stop':
        this.stopSession(message.sessionId);
        return;
      case 'session:signoff':
        this.signOffSession(message.sessionId);
        return;
      case 'session:keep':
        this.keepSession(message.sessionId);
        return;
      case 'session:dismiss':
        this.dismissSession(message.sessionId);
        return;
      case 'session:followup':
        this.followUp(message.sessionId, message.text, message.model, message.effort);
        return;
      case 'session:handoff':
        this.startHandoff(this.requireSession(message.sessionId), false);
        return;
      case 'review:send-findings':
        this.sendFindings(message.sessionId, message.findings);
        return;
      case 'review:rereview':
        this.askRereview(message.sessionId);
        return;
      case 'review:approve-both':
        this.approveBoth(message.sessionId);
        return;
      case 'report:open':
        this.openReport(message.sessionId);
        return;
      case 'review:diff':
        this.openDiff(message.sessionId, message.path);
        return;
      case 'review:undo':
        this.undoSession(message.sessionId);
        return;
      case 'file:open':
        if (typeof message.path !== 'string' || message.path.trim() === '') {
          throw new UserError('That file path is not valid.');
        }
        this.runAsync(() => this.adapter.openFile(this.openPathOf(message.path, message.sessionId), message.line));
        return;
      case 'crew:save':
        this.saveCrew(message.draft);
        return;
      case 'crew:retire':
        this.retireCrew(message.crewId);
        return;
      case 'crew:send':
        this.sendCrew(message);
        return;
      case 'todo:add':
        this.addTodoItem(message);
        return;
      case 'todo:edit':
        this.changeTodos(editTodo(this.todos, message.id, message, this.adapter.now()));
        return;
      case 'todo:status':
        this.changeTodos(setTodoStatus(this.todos, message.id, message.status, this.adapter.now()));
        return;
      case 'todo:remove':
        this.changeTodos(removeTodo(this.todos, message.id, this.adapter.now()));
        return;
      case 'todo:move':
        this.changeTodos(moveTodo(this.todos, message.id, message.toIndex));
        return;
      case 'todo:indent':
        this.changeTodos(indentTodo(this.todos, message.id, message.indent === true, this.adapter.now()));
        return;
      case 'todo:clear-done':
        this.todos = clearDoneTodos(this.todos);
        this.saveTodos();
        return;
      case 'todo:import':
        this.importTodos(message.text, message.replace === true);
        return;
      case 'night:switch':
      case 'night:settings':
      case 'night:consent':
      case 'night:run-now':
      case 'night:play':
      case 'night:keep':
      case 'night:discard':
      case 'night:notes':
      case 'night:card-later':
        this.night.handle(message);
        return;
      case 'rooms:assign-folders':
        this.assignFolders(message.folders);
        return;
      case 'offer:accept':
        this.acceptOffer(message.id, message.slot);
        return;
      case 'offer:decline':
        this.declineOffer(message.id);
        return;
      case 'onboarding:dismiss':
        this.onboarding = { ...this.onboarding, dismissed: true };
        this.adapter.save(KEYS.onboarding, this.onboarding);
        return;
      case 'hooks:connect':
        this.runHookAction('connectHooks');
        return;
      case 'hooks:remove':
        this.runHookAction('removeHooks');
        return;

      default:
        // Messages whose section is not written yet change nothing.
        return;
    }
  }

  // ---- 3.3 Rooms and notes. Work that waits on the Adapter (listing folders, creating a folder)
  // runs through runAsync, so each change ends with a snapshot.

  /** Reads the workspace folders and builds the Rooms. Later calls change nothing. */
  private init(): Promise<void> {
    this.initRun ??= this.buildInitialRooms();
    return this.initRun;
  }

  private async buildInitialRooms(): Promise<void> {
    // Set even when the folders cannot be listed, so the welcome card is not held back for good.
    try {
      const { rootName, rootPath, folders } = await this.adapter.listFolders();
      this.rootName = rootName;
      this.rootPath = rootPath === '' ? '' : normalizePath(rootPath);
      this.folders = folders.filter(
        (folder) => !folder.startsWith('.') && !(SKIPPED as readonly string[]).includes(folder),
      );
      // Rooms start empty (closed wings). Only the folders the user assigned are restored.
      const saved = mergeDefaults(DEFAULT_SAVED_ROOMS, this.adapter.load(KEYS.rooms));
      this.rooms = saved.assigned ? this.roomsFromSaved(saved.slots) : [];
      await this.checkRoomFolders();
      this.adapter.syncRoomFolders?.(this.outsidePaths());
    } finally {
      // Rooms, crews and preferences are loaded in the constructor. The hook status is read
      // synchronously from the hook runtime. So this is the point where the saved state is known.
      this.loaded = true;
    }
  }

  /** The rooms of a saved assignment: one per slot with a usable absolute path, no folder twice. */
  private roomsFromSaved(slots: readonly string[]): Room[] {
    const rooms: Room[] = [];
    const seen = new Set<string>();
    slots.slice(0, 4).forEach((path, slot) => {
      if (typeof path !== 'string' || path === '' || path.length > MAX_SAVED_PATH || !isAbsolutePath(path)) {
        return;
      }
      const key = pathKey(path);
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      rooms.push(roomFor(this.rootName, this.rootPath, path, slot as Slot));
    });
    return rooms;
  }

  /** Marks each room whose folder is gone. A room that comes back opens again. */
  private async checkRoomFolders(): Promise<void> {
    const checked = this.rooms.map((room) => room.path);
    let found: boolean[];
    try {
      found = await this.adapter.foldersExist(checked);
    } catch {
      return;
    }
    const exists = new Map(checked.map((path, index): [string, boolean] => [pathKey(path), found[index] !== false]));
    this.rooms = this.rooms.map((room) => {
      const present = exists.get(pathKey(room.path));
      return present === undefined ? room : { ...room, missing: !present };
    });
  }

  /** The folders of the rooms that lie outside the workspace. */
  private outsidePaths(): string[] {
    return this.rooms.filter((room) => room.external).map((room) => room.path);
  }

  /** Saves which folder holds each slot, so the choice survives a reload, and tells the host about outside folders. */
  private saveRooms(): void {
    const slots = [0, 1, 2, 3].map((slot) => this.rooms.find((room) => room.slot === slot)?.path ?? '');
    this.adapter.save(KEYS.rooms, { assigned: true, slots });
    this.adapter.syncRoomFolders?.(this.outsidePaths());
  }

  /** Checks Kiro CLI and lists the personas. A check already running is reused. */
  private refreshEngines(): Promise<void> {
    this.checking ??= (async () => {
      const { probeKiroCli, listPersonas } = this.adapter;
      if (probeKiroCli) {
        try {
          this.kiroCli = await probeKiroCli.call(this.adapter);
        } catch {
          this.kiroCli = { engine: 'kiro-cli', available: false, note: 'not found' };
        }
      }
      await this.refreshModels();
      if (listPersonas) {
        try {
          this.personas = await listPersonas.call(this.adapter);
        } catch {
          this.personas = [];
        }
        await this.refreshRoomPersonas();
      }
    })().finally(() => {
      this.checking = undefined;
    });
    return this.checking;
  }

  /**
   * Reads the model list from kiro-cli and caches it. The list command does not say which models
   * take an effort level, so a model keeps the levels it had (learned from a stream), else the
   * seed's. A failed or empty list keeps the cached one.
   */
  private async refreshModels(): Promise<void> {
    const list = this.adapter.listModels;
    if (list === undefined || (!this.kiroCli.available && this.adapter.modelsAreDemo !== true)) {
      return;
    }
    let fresh: ModelInfo[];
    try {
      fresh = cleanModels(await list.call(this.adapter));
    } catch {
      return;
    }
    if (fresh.length === 0) {
      return;
    }
    const prior = new Map(this.models.map((model): [string, ModelInfo] => [model.id, model]));
    this.models = fresh.map((model) => {
      const known = prior.get(model.id);
      const effort = known !== undefined ? known.effort : model.effort.length > 0 ? model.effort : [...(EFFORT_SEED[model.id] ?? [])];
      return { ...model, effort };
    });
    this.adapter.save(KEYS.models, this.models);
  }

  /** Takes in the models a stream reported, with their rates and effort levels. */
  private learnModels(reported: readonly ModelInfo[]): void {
    const clean = cleanModels(reported);
    if (clean.length === 0) {
      return;
    }
    this.models = mergeModels(this.models, clean);
    this.adapter.save(KEYS.models, this.models);
  }

  /** Reads the personas of each outside room from its own folder, since kiro-cli runs there. */
  private async refreshRoomPersonas(): Promise<void> {
    const list = this.adapter.listPersonas;
    const byRoom: Record<string, string[]> = {};
    if (list) {
      for (const room of this.rooms) {
        if (!room.external || room.missing) {
          continue;
        }
        try {
          byRoom[room.id] = await list.call(this.adapter, room.path);
        } catch {
          byRoom[room.id] = [];
        }
      }
    }
    this.personasByRoom = byRoom;
  }

  /** Moves a Room to a Slot. Each Room keeps exactly one Slot. */
  private pinRoomTo(roomId: string, slot: number): void {
    this.requireSlot(slot);
    if (!this.rooms.some((room) => room.id === roomId)) {
      throw new UserError('That room is not on the map.');
    }
    this.rooms = pinRoom(this.rooms, roomId, slot as Slot);
    this.saveRooms();
  }

  /** Throws a UserError when a room is not on the map, or its folder is gone. */
  private requireOpenRoom(roomId: string): void {
    const room = this.rooms.find((candidate) => candidate.id === roomId);
    if (room === undefined) {
      throw new UserError('That room is not on the map.');
    }
    if (room.missing) {
      throw new UserError(`${room.name} is closed: its folder ${room.path} is gone. Assign a folder to room ${room.slot + 1} again.`);
    }
  }

  /** Returns a valid slot number, or throws a UserError. */
  private requireSlot(slot: unknown): Slot {
    if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot > 3) {
      throw new UserError('That slot does not exist. Pick a slot from 0 to 3.');
    }
    return slot as Slot;
  }

  /**
   * Pins a workspace folder that is not a room into a slot. A room that holds the slot steps
   * out, and its folder joins the other folders. A room with agents or queued notes cannot step out.
   */
  private pinFolder(folder: unknown, slotValue: unknown): void {
    const slot = this.requireSlot(slotValue);
    if (typeof folder !== 'string' || !this.folders.includes(folder)) {
      throw new UserError('That folder is not in the workspace.');
    }
    const room = roomFor(this.rootName, this.rootPath, joinPath(this.rootPath, folder), slot);
    if (roomAtPath(this.rooms, room.path) !== undefined) {
      throw new UserError('That folder is already a room.');
    }
    const holder = this.rooms.find((candidate) => candidate.slot === slot);
    if (holder !== undefined) {
      this.requireEmptyRoom(holder);
    }
    this.placeRoom(room);
  }

  /** Puts a room in its slot, replacing the room that was there, and saves the assignment. */
  private placeRoom(room: Room): void {
    this.rooms = [...this.rooms.filter((candidate) => candidate.slot !== room.slot), room];
    this.saveRooms();
    this.adoptRoomless();
  }

  /**
   * Gives a room to each chat that had none, when the rooms now cover the files it touched. The
   * familiar then arrives in its room like any other. Offers that are answered by a room go.
   */
  private adoptRoomless(): void {
    for (const session of this.sessions) {
      if (session.roomId !== null || session.runner !== 'kiro-hook') {
        continue;
      }
      const seen = this.roomlessFiles.get(session.id);
      this.placeSession(session, { cat: '', paths: seen?.files ?? [], root: seen?.root });
      if (session.roomId !== null) {
        this.roomlessFiles.delete(session.id);
      }
    }
    this.offers = this.offers.filter((offer) => {
      const session = this.sessions.find((candidate) => candidate.id === offer.sessionId);
      return session !== undefined && session.roomId === null && roomAtPath(this.rooms, offer.path) === undefined;
    });
  }

  /**
   * Gives the ticked workspace folders to the empty slots, in order. The webview shows the folders
   * and the user confirms, so nothing is assigned on its own. Folders past the free slots are left.
   */
  private assignFolders(folders: unknown): void {
    if (!Array.isArray(folders) || folders.some((folder) => typeof folder !== 'string')) {
      throw new UserError('Pick the folders to assign.');
    }
    const wanted = [...new Set(folders as string[])].filter((folder) => this.folders.includes(folder));
    const taken = new Set(this.rooms.map((room) => room.slot));
    const free = ([0, 1, 2, 3] as const).filter((slot) => !taken.has(slot));
    if (wanted.length === 0) {
      throw new UserError('Pick at least one folder.');
    }
    if (free.length === 0) {
      throw new UserError('All four rooms already have a folder. Clear one first.');
    }
    let given = 0;
    for (const folder of wanted) {
      const slot = free[given];
      if (slot === undefined) {
        break;
      }
      const room = roomFor(this.rootName, this.rootPath, joinPath(this.rootPath, folder), slot);
      if (roomAtPath(this.rooms, room.path) !== undefined) {
        continue;
      }
      this.placeRoom(room);
      given += 1;
    }
    this.toast(given === 1 ? 'One room is ready.' : `${given} rooms are ready.`);
  }

  /**
   * Remembers the files a chat with no room touched, and offers a room for the folder they point
   * to. One offer per chat and per folder, and none for a folder the user said not now to.
   */
  private noteRoomless(session: Session, event: { paths: string[]; root?: string }): void {
    if (event.paths.length === 0 && event.root === undefined) {
      return;
    }
    const base = event.root ?? this.rootPath;
    const seen = this.roomlessFiles.get(session.id) ?? { files: [], root: event.root };
    for (const path of event.paths) {
      const absolute = isAbsolutePath(path) ? normalizePath(path) : base === '' ? '' : joinPath(base, path);
      if (absolute !== '' && !seen.files.includes(absolute) && seen.files.length < 50) {
        seen.files.push(absolute);
      }
    }
    this.roomlessFiles.set(session.id, seen);
    if (this.offers.some((offer) => offer.sessionId === session.id)) {
      return;
    }
    const folder = event.root !== undefined ? normalizePath(event.root) : suggestFolder(this.rootPath, seen.files);
    if (folder === undefined || !isAbsolutePath(folder)) {
      return;
    }
    const key = pathKey(folder);
    if (this.declinedFolders.has(key) || this.offers.some((offer) => pathKey(offer.path) === key)) {
      return;
    }
    this.offerCount += 1;
    this.offers.push({
      id: `offer-${this.offerCount}`,
      sessionId: session.id,
      path: folder,
      label: folderLabel(this.rootPath, folder),
    });
  }

  /** Gives the folder of an offer to a slot: the one asked for, else the first empty one. */
  private acceptOffer(id: unknown, slotValue: unknown): void {
    const offer = this.offers.find((candidate) => candidate.id === id);
    if (offer === undefined) {
      throw new UserError('That chat has finished, so there is nothing to give a room.');
    }
    let slot: Slot;
    if (slotValue === undefined) {
      const taken = new Set(this.rooms.map((room) => room.slot));
      const free = ([0, 1, 2, 3] as const).find((candidate) => !taken.has(candidate));
      if (free === undefined) {
        throw new UserError('All four rooms have a folder. Pick the room to replace.');
      }
      slot = free;
    } else {
      slot = this.requireSlot(slotValue);
    }
    this.runAsync(async () => {
      await this.assignPath(slot, offer.path);
    });
  }

  /** Drops an offer, and offers nothing for its folder again until the studio reloads. */
  private declineOffer(id: unknown): void {
    const offer = this.offers.find((candidate) => candidate.id === id);
    if (offer === undefined) {
      return;
    }
    const key = pathKey(offer.path);
    this.declinedFolders.add(key);
    this.offers = this.offers.filter((candidate) => pathKey(candidate.path) !== key);
  }

  /** Throws a UserError when a room still has agents or queued notes. */
  private requireEmptyRoom(room: Room): void {
    const busy =
      this.sessions.some((session) => session.roomId === room.id) ||
      this.notes.some((note) => note.roomId === room.id && note.state !== 'signed-off');
    if (busy) {
      throw new UserError(`${room.name} still has agents or notes. Finish them first.`);
    }
  }

  /** Opens the folder picker for a slot, then gives the chosen folder to that slot. */
  private async assignRoom(slotValue: unknown): Promise<void> {
    const slot = this.requireSlot(slotValue);
    const holder = this.rooms.find((room) => room.slot === slot);
    if (holder !== undefined) {
      // Fail before the picker opens, so the user does not choose a folder that cannot be used.
      this.requireEmptyRoom(holder);
    }
    const picked = await this.adapter.pickFolder({
      title: `Choose the folder for room ${slot + 1}`,
      defaultPath: holder?.path ?? (this.rootPath !== '' ? this.rootPath : undefined),
    });
    if (picked === undefined) {
      return;
    }
    await this.assignPath(slot, picked);
  }

  /** Gives an absolute folder to a slot. A folder can be in only one room. */
  private async assignPath(slot: Slot, rawPath: string): Promise<void> {
    if (typeof rawPath !== 'string' || !isAbsolutePath(rawPath)) {
      throw new UserError('That is not a folder on disk. Pick a folder.');
    }
    const path = normalizePath(rawPath);
    const [exists] = await this.adapter.foldersExist([path]);
    if (exists !== true) {
      throw new UserError(`${path} is not a folder that exists.`);
    }
    // Other messages can run while the picker is open and the folder is checked, so the rules run again.
    const twin = roomAtPath(this.rooms, path);
    if (twin !== undefined && twin.slot !== slot) {
      throw new UserError(`${twin.name} already holds that folder (room ${twin.slot + 1}). A folder can be in only one room.`);
    }
    const holder = this.rooms.find((room) => room.slot === slot);
    if (twin !== undefined) {
      this.toast(`${twin.name} already holds that folder in room ${slot + 1}.`);
      return;
    }
    if (holder !== undefined) {
      this.requireEmptyRoom(holder);
    }
    const room = roomFor(this.rootName, this.rootPath, path, slot);
    this.placeRoom(room);
    await this.announceRoom(room, `${room.name} is now room ${slot + 1}.`);
  }

  /** Toasts a line about a room that was just placed, with a warning when chats in an outside folder will not reach it. */
  private async announceRoom(room: Room, line: string): Promise<void> {
    let warning: string | undefined;
    if (room.external && this.adapter.checkHookLink !== undefined) {
      try {
        warning = await this.adapter.checkHookLink(room.path);
      } catch {
        warning = 'Kiro Familiars could not check whether chats in that folder will reach this room.';
      }
    }
    this.toast(warning === undefined ? line : `${line} ${warning}`);
  }

  /** Empties a slot. The room in it must have no agents or notes. */
  private clearRoom(slotValue: unknown): void {
    const slot = this.requireSlot(slotValue);
    const holder = this.rooms.find((room) => room.slot === slot);
    if (holder === undefined) {
      throw new UserError(`Room ${slot + 1} is already empty.`);
    }
    this.requireEmptyRoom(holder);
    this.rooms = this.rooms.filter((room) => room.slot !== slot);
    this.saveRooms();
    this.toast(`${holder.name} is cleared from room ${slot + 1}.`);
  }

  /** Opens the folder picker for a dialog and sends the chosen folder back. */
  private async pickParent(purpose: 'new-room-parent'): Promise<void> {
    const picked = await this.adapter.pickFolder({
      title: 'Where should the new folder go?',
      defaultPath: this.rootPath !== '' ? this.rootPath : undefined,
    });
    if (picked !== undefined) {
      this.adapter.post({ type: 'folder:picked', purpose, path: normalizePath(picked) });
    }
  }

  /**
   * Creates the Room folder through the Adapter, then adds the Room to a free Slot. The folder
   * goes in `parent`, an absolute folder, or in the workspace root when there is no parent.
   */
  private async createRoom(rawName: string, parent?: string): Promise<void> {
    const name = cleanRoomName(typeof rawName === 'string' ? rawName : '');
    const where = parent === undefined || parent === '' ? this.rootPath : normalizePath(parent);
    if (where === '' || !isAbsolutePath(where)) {
      throw new UserError('Choose a folder to create it in.');
    }
    const path = joinPath(where, name);
    this.freeSlotFor(name, path);
    await this.adapter.createFolder(path);
    // Other messages can run while the folder is made, so the checks run again.
    const slot = this.freeSlotFor(name, path);
    if (pathKey(where) === pathKey(this.rootPath) && !this.folders.includes(name)) {
      this.folders.push(name);
    }
    const room = roomFor(this.rootName, this.rootPath, path, slot);
    this.placeRoom(room);
    if (room.external) {
      await this.announceRoom(room, `${room.name} is now room ${slot + 1}.`);
    }
  }

  /**
   * Checks a cleaned room name and returns the free Slot it would take. Throws a UserError when
   * the name cannot be used or no Slot is free.
   */
  private freeSlotFor(name: string, path: string): Slot {
    if (name === '') {
      throw new UserError('That folder name will not work. Try a different name.');
    }
    if ((SKIPPED as readonly string[]).includes(name)) {
      throw new UserError(`${name} is a reserved folder name. Try a different name.`);
    }
    if (roomAtPath(this.rooms, path) !== undefined) {
      throw new UserError(`A room named ${name} already exists.`);
    }
    const taken = new Set(this.rooms.map((room) => room.slot));
    const free = ([0, 1, 2, 3] as const).find((slot) => !taken.has(slot));
    if (free === undefined) {
      // The (root) room gives its slot to a new folder when nothing is happening in it.
      const root = this.rooms.find((room) => room.isRoot);
      if (root !== undefined) {
        this.requireEmptyRoom(root);
        return root.slot;
      }
      throw new UserError('All four slots are taken. Clear a room or move it out of a slot first.');
    }
    return free;
  }

  /** The path to open for a file the webview named: relative to the workspace, or to the room of the session when that room is outside it. */
  private openPathOf(path: string, sessionId: string | undefined): string {
    const session = sessionId === undefined ? undefined : this.sessions.find((candidate) => candidate.id === sessionId);
    const crewRoot = session === undefined ? undefined : this.crewScopes.get(session.id)?.root;
    const room = session === undefined ? undefined : this.rooms.find((candidate) => candidate.id === session.roomId);
    const outside = crewRoot ?? (room?.external === true ? room.path : undefined);
    if (outside === undefined) {
      return path;
    }
    if (isAbsolutePath(path)) {
      if (!isInsidePath(outside, path)) {
        throw new UserError('That file is outside the room.');
      }
      return normalizePath(path);
    }
    if (normalizePath(path).split('/').includes('..')) {
      throw new UserError('That file is outside the room.');
    }
    return joinPath(outside, normalizePath(path));
  }
  /** Adds a Note to a Room. It starts at once when startNow is set, and otherwise waits in the queue. */
  private createNote(message: Extract<WebviewToHost, { type: 'note:create' }>): void {
    if (!this.rooms.some((room) => room.id === message.roomId)) {
      throw new UserError('That room is not on the map.');
    }
    this.requireOpenRoom(message.roomId);
    const prompt = typeof message.prompt === 'string' ? message.prompt.trim() : '';
    if (prompt === '') {
      throw new UserError('A note needs a prompt.');
    }
    const title = typeof message.title === 'string' ? message.title.trim() : '';
    const specLink: unknown = message.specLink;
    if (specLink !== undefined && !isSpecLink(specLink)) {
      throw new UserError('That spec link is not valid.');
    }
    const todoLink: unknown = message.todoLink;
    let linkedTodo: { id: string; title: string } | undefined;
    if (todoLink !== undefined) {
      const found = isPlainObject(todoLink) ? findTodo(this.todos, todoLink.id) : undefined;
      if (found === undefined) {
        throw new UserError('That to-do is gone from your list.');
      }
      linkedTodo = { id: found.item.id, title: found.item.title };
    }
    this.noteCount += 1;
    const reviewer = typeof message.reviewer === 'string' ? message.reviewer.trim() : '';
    const model = cleanModelId(message.model) || this.config().defaultModel;
    const note: Note = {
      id: `note-${this.noteCount}`,
      roomId: message.roomId,
      title: title !== '' ? title : clipAtWord(prompt, NOTE_TITLE_MAX),
      prompt,
      state: 'queued',
      overdrive: message.overdrive === true,
      engine: message.engine === 'demo' ? 'demo' : 'kiro-cli',
      mode: message.mode === 'spec' ? 'spec' : 'default',
      ...(message.mode === 'spec' && isSpecType(message.specType) ? { specType: message.specType } : {}),
      persona: typeof message.persona === 'string' ? message.persona.trim() : '',
      review: message.review === true,
      reviewer: reviewer !== '' ? reviewer : DEFAULT_REVIEWER,
      model,
      effort: effortFor(this.models, model, cleanEffort(message.effort)),
      reviewerModel: cleanModelId(message.reviewerModel),
      reviewerEffort: cleanEffort(message.reviewerEffort),
      createdAt: this.adapter.now(),
    };
    if (isSpecLink(specLink)) {
      // The link keeps only its three fields, so sign-off ticks exactly the line and title it names.
      note.specTask = { spec: specLink.spec, lineIndex: specLink.lineIndex, title: specLink.title };
    }
    if (linkedTodo !== undefined) {
      note.todoLink = linkedTodo;
    }
    this.notes.push(note);
    if (message.startNow) {
      // If the start is refused, the note stays queued in its Room.
      this.startNote(note);
    }
  }

  /** Starts a queued note on the user's request. */
  private startQueuedNote(noteId: string): void {
    const note = this.findNote(noteId);
    if (note.state !== 'queued') {
      throw new UserError('Only a queued note can start.');
    }
    this.startNote(note);
  }

  /** Removes a queued note. A note that has started stays in place. */
  private deleteNote(noteId: string): void {
    const note = this.findNote(noteId);
    if (note.state !== 'queued') {
      throw new UserError('Only a queued note can be deleted.');
    }
    this.notes = this.notes.filter((candidate) => candidate.id !== note.id);
  }

  /**
   * Signs off a started note once its agent has finished. The familiar celebrates, the oldest
   * queued note of the same Room starts, and the familiar departs and is removed.
   */
  private signOffNote(noteId: string): void {
    const note = this.findNote(noteId);
    if (note.state !== 'started') {
      throw new UserError('Only a note that has started can be signed off.');
    }
    const session = this.sessions.find((candidate) => candidate.id === note.sessionId);
    if (session !== undefined && isStillWorking(session.state)) {
      throw new UserError('This agent is still working. Sign off when it is done.');
    }
    note.state = 'signed-off';
    if (session !== undefined) {
      this.completeSession(session, note);
      return;
    }
    // The agent is already gone, so there is nobody to celebrate, and no run to vouch for a check-off.
    this.recordCompleted(note.roomId);
    // The sign-off has already happened, so a failed auto-start is reported on its own.
    this.startQueuedNotes();
  }

  /**
   * True when a signed-off run may tick its spec task: it finished successfully, was not stopped,
   * and was not undone. A demo run never ticks the real tasks.md, unless the host keeps the file
   * in memory (the browser preview) and says so.
   */
  private mayTick(session: Session): boolean {
    if (session.runner === 'demo' && this.adapter.tickDemoRuns !== true) {
      return false;
    }
    return this.outcomes.get(session.id) === 'ok' && session.review?.undone !== true;
  }

  /**
   * Ticks the spec task that a signed-off note came from, and writes tasks.md. Check-offs run one
   * after another, so each reads the text that the one before it wrote. A note without a Spec_Link
   * does nothing, and a failure never reaches the caller: it becomes a toast.
   */
  private tickSpecTaskFile(note: Note): void {
    const link = note.specTask;
    if (link === undefined) {
      return;
    }
    this.specWrites = this.specWrites
      .then(() => this.writeSpecTick(link))
      .catch((error: unknown) => {
        this.toast(reasonFor(error));
      });
  }

  /**
   * One check-off: ticks the task in the cached tasks.md text and writes the result. Writes nothing
   * when the task is gone, already done, or the host cannot write. A failed write posts a toast that
   * names the spec, and leaves the ledger, the cached text and the scan as they were.
   */
  private async writeSpecTick(link: NonNullable<Note['specTask']>): Promise<void> {
    const write = this.adapter.writeTasksFile;
    const model = this.specs.find((candidate) => candidate.folder === link.spec);
    const text = model?.hasTasks ? this.rawTasksText.get(link.spec) : undefined;
    if (write === undefined || text === undefined) {
      return;
    }
    const newText = tickTask(text, link);
    if (newText === undefined) {
      return;
    }
    try {
      await write.call(this.adapter, link.spec, newText);
    } catch (error) {
      this.toast(error instanceof UserError ? error.message : `Could not write tasks.md for ${link.spec}.`);
      return;
    }
    this.ownTasksWrites.set(link.spec, newText);
    this.rawTasksText.set(link.spec, newText);
    // A scan that began before this write may hold the old text. Bumping the run number drops its result.
    this.specScanRun += 1;
    this.scheduleRescan();
  }

  /**
   * The sign-off itself: the return-to-code time and the completion are counted, the cards go,
   * the spec task is ticked, and the familiar celebrates. When the celebration ends, the room's
   * oldest queued note starts and the familiar departs. It is removed when it has left.
   */
  private completeSession(session: Session, note: Note | undefined): void {
    const id = session.id;
    this.leaving.add(id);
    this.handles.get(id)?.cancel();
    this.handles.delete(id);
    this.denyAll(id);
    this.recordReturnToCode(id);
    const roomId = note?.roomId ?? session.roomId;
    if (roomId !== null) {
      this.recordCompleted(roomId);
    }
    if (note !== undefined && this.mayTick(session)) {
      this.tickSpecTaskFile(note);
    }
    this.notifications = this.notifications.filter((card) => card.sessionId !== id);
    this.pendingHandoff.delete(id);
    this.pushLog(session, 'Signed off.');
    if (note !== undefined && this.mayTick(session)) {
      this.tickTodoOf(note, session);
    }
    this.setState(session, 'celebrating', 'Signed off');

    this.adapter.setTimer(() => {
      if (!this.sessions.some((candidate) => candidate.id === id)) {
        return;
      }
      this.startQueuedNotes();
      this.changeSession(id, (departing) => this.setState(departing, 'departing', 'Leaving'));
      this.adapter.setTimer(() => {
        this.removeSession(id);
        this.emit();
      }, DEPART_MS);
    }, CELEBRATE_MS);
  }

  /** Adds the time from the finished card to the sign-off to the focus stats. */
  private recordReturnToCode(sessionId: string): void {
    const finished = this.doneAt.get(sessionId);
    if (finished === undefined) {
      return;
    }
    const elapsed = Math.max(0, this.adapter.now() - finished);
    if (elapsed > MAX_RETURN_MS) {
      // Too long to be a return to code: the user was away.
      return;
    }
    this.stats = {
      ...this.stats,
      returnToCodeMs: [...this.stats.returnToCodeMs, elapsed].slice(-MAX_RETURN_SAMPLES),
    };
    this.saveStats();
  }

  /**
   * Starts a queued note: creates its Session in the Note's Room and hands the Session to the
   * kiro-cli runner. Returns true when the note started, and false when the Rule of 4 refused
   * it. A refused note stays where it is. The check is skipped for an Overdrive note or when
   * `force` is set.
   */
  private startNote(note: Note, options: { force?: boolean; quiet?: boolean } = {}): boolean {
    if (!options.force && !note.overdrive) {
      // A chat with no room is not on screen, so it holds no seat.
      const working = this.sessions.filter((session) => session.roomId !== null && isStillWorking(session.state)).length;
      if (working + 1 > this.config().maxFocusSlots) {
        if (options.quiet !== true) {
          this.adapter.post({
            type: 'effect:toast',
            text: 'The studio is full. Queue this note and it will start when a seat frees.',
          });
        }
        return false;
      }
    }

    const room = this.rooms.find((candidate) => candidate.id === note.roomId);
    if (room === undefined) {
      throw new UserError('That room is not on the map.');
    }
    this.requireOpenRoom(room.id);
    if (note.engine === 'kiro-cli' && !this.kiroCli.available) {
      // Kiro CLI cannot run this note, so it runs as a demo.
      note.engine = 'demo';
      this.toast(`Kiro CLI is not ready (${this.kiroCli.note}), so '${note.title}' runs as a demo.`);
    }
    const demo = note.engine === 'demo';
    const session = this.createSession(note.roomId, note.prompt, demo ? 'demo' : 'kiro-cli');
    if (note.mode === 'spec') {
      session.specFlow = { specType: note.specType ?? 'ask' };
      if (note.persona !== '') {
        this.pushLog(session, `Persona ${note.persona} is not used in spec mode.`);
      }
    }
    if (demo) {
      session.sentPrompt = note.prompt;
    } else {
      session.model = note.model || this.config().defaultModel;
      if (note.effort) {
        session.effort = note.effort;
      }
    }
    let handle: RunnerHandle;
    try {
      if (!demo) {
        this.noteTrust(session.id);
      }
      handle = demo
        ? this.launchDemo(session, note.handoffFrom !== undefined)
        : this.adapter.startRunner(session, note, this.hooksFor(session.id), room, () =>
            this.prepareReview(session, 'memory'),
          );
    } catch (error) {
      this.removeSession(session.id);
      throw error;
    }
    this.handles.set(session.id, handle);
    note.state = 'started';
    note.sessionId = session.id;
    if (note.fixOf !== undefined) {
      // Its builder left, so this one is made to fix what the reviewer found. It can be shown to that reviewer again.
      session.awaitingRereview = true;
    }
    const slideFrom = note.handoffFrom ?? note.fixOf?.reviewer;
    if (slideFrom !== undefined) {
      this.adapter.post({
        type: 'effect:handoff',
        roomId: note.roomId,
        fromSessionId: slideFrom,
        toSessionId: session.id,
      });
    }
    return true;
  }

  /**
   * Starts the oldest queued notes while seats are free, in any room. Called whenever a seat frees:
   * an agent finishing, failing or being stopped, a sign-off, and a dismissal. A note in a closed
   * room waits, and a note that fails to start is reported and skipped.
   */
  private startQueuedNotes(): void {
    const tried = new Set<string>();
    for (;;) {
      const next = this.notes.find((note) => {
        if (note.state !== 'queued' || tried.has(note.id)) {
          return false;
        }
        const room = this.rooms.find((candidate) => candidate.id === note.roomId);
        return room !== undefined && !room.missing;
      });
      if (next === undefined) {
        return;
      }
      tried.add(next.id);
      try {
        if (!this.startNote(next, { quiet: true })) {
          return;
        }
      } catch (error) {
        this.adapter.post({ type: 'effect:toast', text: reasonFor(error) });
      }
    }
  }

  /** Finds a note by id. Throws a UserError when the note is gone. */
  private findNote(noteId: string): Note {
    const note = this.notes.find((candidate) => candidate.id === noteId);
    if (note === undefined) {
      throw new UserError('That note is gone.');
    }
    return note;
  }

  /** Removes a Session, its hook links and its runner. */
  private removeSession(sessionId: string): void {
    this.denyAll(sessionId);
    this.sessions = this.sessions.filter((session) => session.id !== sessionId);
    this.notifications = this.notifications.filter((card) => card.sessionId !== sessionId);
    this.offers = this.offers.filter((offer) => offer.sessionId !== sessionId);
    this.roomlessFiles.delete(sessionId);
    for (const [hookSession, linked] of this.hookLinks) {
      if (linked === sessionId) {
        this.hookLinks.delete(hookSession);
      }
    }
    this.handles.get(sessionId)?.cancel();
    this.handles.delete(sessionId);
    this.doneAt.delete(sessionId);
    this.outcomes.delete(sessionId);
    this.reviewRuns.delete(sessionId);
    this.leaving.delete(sessionId);
    this.trustedRuns.delete(sessionId);
    this.pendingHandoff.delete(sessionId);
    this.asks.delete(sessionId);
    this.buildPending.delete(sessionId);
    this.checkpoints.delete(sessionId);
    for (const key of [...this.autoAnswered]) {
      if (key.startsWith(`${sessionId}:`)) {
        this.autoAnswered.delete(key);
      }
    }
    this.crewScopes.delete(sessionId);
    this.adapter.review?.release(sessionId);
  }

  /**
   * Runs work that waits on the Adapter. A failure posts a toast with its reason. A snapshot is
   * posted when the work ends, whether or not it worked.
   */
  private runAsync(work: () => Promise<void>): void {
    work()
      .catch((error: unknown) => {
        this.adapter.post({ type: 'effect:toast', text: reasonFor(error) });
      })
      .finally(() => {
        this.emit();
      });
  }

  /**
   * Runs the host's connect or remove action. A host without that action, such as the browser
   * preview, shows a toast instead.
   */
  private runHookAction(action: 'connectHooks' | 'removeHooks'): void {
    this.runAsync(async () => {
      const run = this.adapter[action];
      if (run === undefined) {
        this.toast('Kiro hooks need the VS Code extension.');
        return;
      }
      await run.call(this.adapter);
    });
  }

  // ---- 3.2 Spec scanning. The core keeps the spec models, the stale flags and the tasks.md texts.
  // The Adapter reads the files, and buildSpecModel does the parsing.

  /**
   * Waits 450 ms after the last change under .kiro/specs, then rescans. A change that arrives
   * during the wait restarts it, so a burst of changes gives one rescan.
   */
  private scheduleRescan(): void {
    this.cancelSpecRescan?.();
    this.cancelSpecRescan = this.adapter.setTimer(() => {
      this.cancelSpecRescan = undefined;
      this.runAsync(() => this.rescanSpecs());
    }, SPEC_RESCAN_MS);
  }

  /**
   * Reads every spec through the Adapter and rebuilds the spec models, sorted by folder name.
   * A spec whose folder is gone drops out. A host without specs gives an empty list.
   */
  private async rescanSpecs(): Promise<void> {
    const run = ++this.specScanRun;
    const sources = this.adapter.listSpecs ? await this.adapter.listSpecs() : [];
    if (run !== this.specScanRun) {
      return;
    }
    const now = this.adapter.now();
    const ordered = [...sources].sort((a, b) => (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0));
    const records = new Map<string, SpecRecord>();
    const texts = new Map<string, string>();
    const models: SpecModel[] = [];
    for (const source of ordered) {
      // clockFor reads the previous texts, which are replaced only after the loop.
      const clock = this.clockFor(source, this.specRecords.get(source.folder), now);
      const stale = source.tasks !== undefined && clock.sourceAt > clock.tasksAt;
      const lines = this.activeLinesFor(source.folder);
      records.set(source.folder, { ...clock, source, stale, activeKey: activeKeyOf(lines) });
      if (source.tasks !== undefined) {
        texts.set(source.folder, source.tasks);
      }
      models.push(buildSpecModel(source, stale, lines));
    }
    this.specRecords = records;
    this.specs = models;
    for (const folder of [...this.rawTasksText.keys()]) {
      if (!texts.has(folder)) {
        this.rawTasksText.delete(folder);
      }
    }
    for (const [folder, text] of texts) {
      this.rawTasksText.set(folder, text);
    }
  }

  /**
   * The clock of one spec (Decision 7). A requirements or design file is dated by its time when
   * the host gives one. Otherwise it is dated by this scan, when its text is new or changed.
   * tasks.md counts as written by something else when its text differs from the last scan and
   * is not a text this core wrote. Such a write is dated like the source files. A write by this
   * core leaves the date where it was.
   */
  private clockFor(source: SpecSourceFiles, previous: SpecRecord | undefined, now: number): SpecClock {
    const { mtimes } = source;
    const sourceKey = JSON.stringify([source.requirements ?? null, source.design ?? null]);
    const sourceTimes = [mtimes?.requirements, mtimes?.design].filter(
      (time): time is number => time !== undefined,
    );
    const sourceMtime = sourceTimes.length > 0 ? Math.max(...sourceTimes) : undefined;
    const sourceAt =
      previous !== undefined && previous.sourceKey === sourceKey ? previous.sourceAt : (sourceMtime ?? now);

    const tasks = source.tasks;
    const foreignWrite =
      tasks !== undefined &&
      tasks !== this.rawTasksText.get(source.folder) &&
      tasks !== this.ownTasksWrites.get(source.folder);
    const tasksAt = foreignWrite || previous === undefined ? (mtimes?.tasks ?? now) : previous.tasksAt;
    return { sourceKey, sourceAt, tasksAt };
  }

  /**
   * The task lines of one spec that a working agent is on: the lines of the tasks that the notes
   * of started sessions still at work link to. These tasks give their covering criteria the active lamp.
   */
  private activeLinesFor(folder: string): Set<number> {
    const lines = new Set<number>();
    for (const note of this.notes) {
      const link = note.specTask;
      if (note.state !== 'started' || link === undefined || link.spec !== folder) {
        continue;
      }
      const session = this.sessions.find((candidate) => candidate.id === note.sessionId);
      if (session !== undefined && isStillWorking(session.state)) {
        lines.add(link.lineIndex);
      }
    }
    return lines;
  }

  /**
   * The spec models for a snapshot. A spec is rebuilt only when the active task lines of its
   * folder differ from the lines it was last built with, so its lamps follow a working agent.
   */
  private currentSpecs(): SpecModel[] {
    this.specs = this.specs.map((model) => {
      const record = this.specRecords.get(model.folder);
      if (record === undefined) {
        return model;
      }
      const lines = this.activeLinesFor(model.folder);
      const key = activeKeyOf(lines);
      if (key === record.activeKey) {
        return model;
      }
      record.activeKey = key;
      return buildSpecModel(record.source, record.stale, lines);
    });
    return this.specs;
  }

  /**
   * Stops the watch on .kiro/specs and cancels a pending rescan, so that no scan starts after
   * the host has disposed of the core.
   */
  dispose(): void {
    this.unwatchSpecs?.();
    this.unwatchSpecs = undefined;
    this.cancelSpecRescan?.();
    this.cancelSpecRescan = undefined;
    this.night.dispose();
  }

  /**
   * Shows the quill for a Spec_File that Kiro wrote: the quill and its plaque stay on the Lectern
   * for 5 seconds. A toast names the spec and the file, unless one for the same spec and file
   * went out less than 30 seconds ago.
   */
  private showQuill(spec: string, file: SpecFileKind): void {
    const now = this.adapter.now();
    this.cancelQuillClear?.();
    this.specsQuill = { spec, file, until: now + QUILL_MS };
    this.cancelQuillClear = this.adapter.setTimer(() => {
      this.cancelQuillClear = undefined;
      this.specsQuill = undefined;
      this.emit();
    }, QUILL_MS);

    const key = `${spec}:${file}`;
    const last = this.quillToastAt.get(key);
    if (last === undefined || now - last >= QUILL_TOAST_GAP_MS) {
      this.quillToastAt.set(key, now);
      this.toast(`Kiro is writing ${SPEC_FILE_NAMES[file]} for ${spec}.`);
    }
  }

  /**
   * Shows the quill as a Kiro write to a Spec_File would. Only the browser preview calls it, since
   * its demo runner has no hooks. It takes the same path as the hook branch of applyHookEvent.
   */
  simulateSpecWrite(spec: string, file: SpecFileKind): void {
    this.showQuill(spec, file);
    this.emit();
  }

  // ---- 3.5 Persistence. Only Game_State, Focus_Stats and Preferences are saved, each under a
  // versioned key. Saved data is merged over the defaults, field by field.

  /** Reads the saved data and merges it over the defaults. Missing or bad data gives the defaults. */
  private loadSaved(): void {
    this.games = gamesOf(this.adapter.load(KEYS.games));
    // Only the preferences the user chose are kept as overrides. The rest follow the settings.
    const savedPrefs = this.adapter.load(KEYS.prefs);
    this.prefOverrides = {};
    if (isPlainObject(savedPrefs)) {
      if (typeof savedPrefs.reducedMotion === 'boolean') {
        this.prefOverrides.reducedMotion = savedPrefs.reducedMotion;
      }
      if (typeof savedPrefs.brighterHouse === 'boolean') {
        this.prefOverrides.brighterHouse = savedPrefs.brighterHouse;
      }
      if (typeof savedPrefs.soundEnabled === 'boolean') {
        this.prefOverrides.soundEnabled = savedPrefs.soundEnabled;
      }
      if (AMBIENCES.includes(savedPrefs.ambience as Ambience)) {
        this.prefOverrides.ambience = savedPrefs.ambience as Ambience;
      }
    }
    const rawStats = this.adapter.load(KEYS.stats);
    this.stats = {
      ...mergeDefaults(emptyStats(this.adapter.now()), rawStats),
      completedByRoom: countsOf(isPlainObject(rawStats) ? rawStats.completedByRoom : undefined),
    };
    this.models = cleanModels(this.adapter.load(KEYS.models));
    this.onboarding = mergeDefaults(DEFAULT_ONBOARDING, this.adapter.load(KEYS.onboarding));
    const loadedCrews = hydrateCrews(this.adapter.load(KEYS.crews));
    this.crews = loadedCrews ?? [];
    this.crewIdCount = 0;
    for (const crew of this.crews) {
      const match = /^crew-(\d+)$/.exec(crew.id);
      if (match) this.crewIdCount = Math.max(this.crewIdCount, Number(match[1]));
    }
    const savedTodos = hydrateTodos(this.adapter.load(KEYS.todos));
    if (savedTodos !== undefined) {
      this.todos = savedTodos.tasks;
      this.todoNext = savedTodos.nextId;
    } else if (this.adapter.sampleTodos === true) {
      this.todos = sampleTodos(() => this.newTodoId(), this.adapter.now());
      this.saveTodos();
    }
    if (loadedCrews === undefined) {
      this.crewIdCount += 1;
      this.crews = [{ ...STARTER_CREW, id: `crew-${this.crewIdCount}` }];
      this.saveCrews();
    }
  }

  private saveGames(): void {
    this.adapter.save(KEYS.games, this.games);
  }

  private saveStats(): void {
    this.adapter.save(KEYS.stats, this.stats);
  }

  private newTodoId(): string {
    const id = `todo-${this.todoNext}`;
    this.todoNext += 1;
    return id;
  }

  private saveTodos(): void {
    this.adapter.save(KEYS.todos, { seeded: true, nextId: this.todoNext, tasks: this.todos });
  }

  /** Keeps the new list and saves it. An undefined list means the item was gone, or the change made no sense. */
  private changeTodos(next: TodoTask[] | undefined): void {
    if (next === undefined) {
      throw new UserError('That to-do is gone, or that change does not fit it.');
    }
    this.todos = next;
    this.saveTodos();
  }

  private addTodoItem(message: Extract<WebviewToHost, { type: 'todo:add' }>): void {
    if (cleanTitle(message.title) === '') {
      throw new UserError('A to-do needs a title.');
    }
    if (itemCount(this.todos) >= TODO_ITEM_MAX) {
      throw new UserError(`The list is full at ${TODO_ITEM_MAX} items.`);
    }
    this.changeTodos(addTodo(this.todos, () => this.newTodoId(), message, this.adapter.now()));
  }

  /** Adds the tasks of a pasted tasks.md to the list, or makes them the list. */
  private importTodos(text: unknown, replace: boolean): void {
    if (typeof text !== 'string' || text.trim() === '') {
      throw new UserError('Paste a tasks.md first.');
    }
    const imported = parseTodoMarkdown(text, () => this.newTodoId(), this.adapter.now());
    if (imported.length === 0) {
      throw new UserError('No tasks found. Each task is a line such as "- [ ] 1. Write the README".');
    }
    const kept = replace ? [] : this.todos;
    if (itemCount(kept) + itemCount(imported) > TODO_ITEM_MAX) {
      throw new UserError(`That would make the list longer than ${TODO_ITEM_MAX} items.`);
    }
    this.todos = [...kept, ...imported];
    this.saveTodos();
    this.toast(`Added ${itemCount(imported)} to-dos from your tasks.md.`);
  }

  /** Ticks the to-do item that a signed-off note came from, and writes a line on the agent's timeline. */
  private tickTodoOf(note: Note, session: Session): void {
    const link = note.todoLink;
    const found = link === undefined ? undefined : findTodo(this.todos, link.id);
    if (found === undefined || found.item.status === 'done') {
      return;
    }
    const next = setTodoStatus(this.todos, found.item.id, 'done', this.adapter.now());
    if (next === undefined) {
      return;
    }
    this.todos = next;
    this.saveTodos();
    this.pushLog(session, `Ticked '${found.item.title}' on your to-do list`);
  }

  private saveCrews(): void {
    this.adapter.save(KEYS.crews, { seeded: true, crews: this.crews });
  }

  /** True when a message value has the shape of a CrewDraft. Limits are enforced by normaliseDraft and validateDraft. */
  private isCrewDraft(value: unknown): value is CrewDraft {
    if (!isPlainObject(value) || typeof value.name !== 'string' || !Array.isArray(value.members)) {
      return false;
    }
    if (value.id !== undefined && typeof value.id !== 'string') {
      return false;
    }
    const scope = value.scope;
    if (!isPlainObject(scope) || (scope.kind !== 'workspace' && scope.kind !== 'room')) {
      return false;
    }
    if (scope.kind === 'room' && typeof scope.path !== 'string') {
      return false;
    }
    return value.members.every(
      (m) =>
        isPlainObject(m) &&
        typeof m.name === 'string' &&
        typeof m.role === 'string' &&
        typeof m.persona === 'string' &&
        typeof m.orders === 'string',
    );
  }

  /** Defines a crew, or edits the one named by draft.id. An edit keeps id, lastOrders and runs. */
  private saveCrew(rawDraft: unknown): void {
    if (!this.isCrewDraft(rawDraft)) {
      throw new UserError('That crew is not valid.');
    }
    const draft = normaliseDraft(rawDraft);
    const previous = draft.id === undefined ? undefined : this.crews.find((c) => c.id === draft.id);
    if (draft.id !== undefined && previous === undefined) {
      throw new UserError('That crew is gone.');
    }
    const problem = validateDraft(draft, { crewCount: this.crews.length, isNew: previous === undefined });
    if (problem !== undefined) {
      throw new UserError(problem);
    }
    if (previous !== undefined) {
      let crew = crewFromDraft(draft, previous.id, previous);
      if (previous.night === true) {
        // The Night Workshop keeps its roles, order, persona, scope and name: only crow names and standing orders change.
        crew = {
          ...previous,
          members: previous.members.map((m, i) => ({
            ...m,
            name: crew.members[i]?.name || m.name,
            orders: crew.members[i]?.orders ?? m.orders,
          })),
        };
      }
      this.crews = this.crews.map((c) => (c.id === previous.id ? crew : c));
    } else {
      this.crewIdCount += 1;
      this.crews = [...this.crews, crewFromDraft(draft, `crew-${this.crewIdCount}`)];
    }
    this.saveCrews();
  }

  /** Removes a crew. A running session holds its own copy, so it finishes. */
  private retireCrew(crewId: string): void {
    const target = this.crews.find((c) => c.id === crewId);
    if (target === undefined) {
      throw new UserError('That crew is gone.');
    }
    if (target.night === true && this.night.enabled()) {
      throw new UserError('Turn the Night Workshop off first.');
    }
    this.crews = this.crews.filter((c) => c.id !== crewId);
    this.saveCrews();
  }

  /** What the Night Workshop controller may ask of the core, and nothing else. */
  private nightPorts(): NightPorts {
    const adapter = this.adapter;
    return {
      host: adapter.night,
      loadGlobal: (key) => adapter.loadGlobal?.(key),
      saveGlobal: (key, value) => adapter.saveGlobal?.(key, value),
      now: () => adapter.now(),
      setTimer: (fn, ms) => adapter.setTimer(fn, ms),
      kiroReady: () => this.kiroCli.available,
      maxSlots: () => this.config().maxFocusSlots,
      workingCount: () => this.sessions.filter((s) => s.roomId !== null && isStillWorking(s.state)).length,
      models: () => this.models,
      crews: {
        all: () => this.crews,
        set: (next) => {
          this.crews = next;
          this.saveCrews();
        },
      },
      openSession: ({ task, demo, crew, stop }) => {
        const session = this.createSession(ROOKERY_ID, task, demo ? 'demo' : 'kiro-cli');
        session.night = true;
        session.crew = {
          crewId: crew.id,
          crewName: crew.name,
          scopeLabel: 'the Night Workshop workbench',
          scopeRoomId: 'night-workbench',
          stages: crew.members.map((member) => ({ name: member.name, role: member.role, status: 'waiting' as const, note: '' })),
          current: -1,
          report: '',
          startedAt: adapter.now(),
        };
        const hooks = this.crewHooksFor(session.id);
        this.nightHooks.set(session.id, hooks);
        this.handles.set(session.id, { answer: () => undefined, cancel: stop });
        this.emit();
        return { sessionId: session.id, hooks };
      },
      endSession: (sessionId, how, line) => {
        const hooks = this.nightHooks.get(sessionId);
        this.nightHooks.delete(sessionId);
        this.handles.delete(sessionId);
        const session = this.sessions.find((s) => s.id === sessionId);
        if (session === undefined) {
          return;
        }
        if (how === 'cancelled') {
          this.removeSession(sessionId);
          return;
        }
        if (how === 'failed') {
          hooks?.fail(line);
          this.outcomes.set(sessionId, 'failed');
          return;
        }
        // Shipped: nothing to review or sign off. The crew celebrates and leaves.
        this.outcomes.set(sessionId, 'ok');
        this.leaving.add(sessionId);
        this.changeSession(sessionId, (s) => {
          this.pushLog(s, line);
          this.setState(s, 'celebrating', line);
        });
        adapter.setTimer(() => {
          if (!this.sessions.some((s) => s.id === sessionId)) {
            return;
          }
          this.changeSession(sessionId, (s) => this.setState(s, 'departing', 'Leaving'));
          adapter.setTimer(() => {
            this.removeSession(sessionId);
            this.emit();
          }, DEPART_MS);
        }, CELEBRATE_MS);
      },
      removeGameSlice: (id) => {
        if (Object.prototype.hasOwnProperty.call(this.games, id)) {
          const next = { ...this.games };
          delete next[id];
          this.games = next;
          this.saveGames();
        }
      },
      toast: (text) => this.toast(text),
      emit: () => this.emit(),
      post: (message) => adapter.post(message),
      run: (work) => this.runAsync(work),
      refuse: (message) => {
        throw new UserError(message);
      },
    };
  }
  /**
   * Sends one task to a crew. Order: find the crew, check the orders, resolve the Scope, apply the
   * Rule of 4, choose the engine, create the session and start the run. Nothing changes until the
   * checks pass, and a run that fails to start leaves no session behind.
   */
  private sendCrew(message: Extract<WebviewToHost, { type: 'crew:send' }>): void {
    const crew = this.crews.find((candidate) => candidate.id === message.crewId);
    if (crew === undefined) {
      throw new UserError('That crew is gone.');
    }
    if (crew.night === true) {
      throw new UserError('The Night Workshop runs from the game shelf.');
    }
    const orders = typeof message.orders === 'string' ? message.orders.trim() : '';
    if (orders === '') {
      throw new UserError(`Tell ${crew.name} what to do first.`);
    }
    if (orders.length > ORDERS_MAX) {
      throw new UserError(`Those orders are too long. Keep them under ${ORDERS_MAX} characters.`);
    }

    // The Scope: where the crew works, what the host reviews, and how the prompt and dossier name it.
    let runScope: CrewRunScope;
    let reviewScope: ReviewScope;
    let scopeLabel: string;
    let scopeText: string;
    let scopeRoomId: string | null;
    if (crew.scope.kind === 'workspace') {
      runScope = { kind: 'workspace' };
      reviewScope = { folder: '', otherFolders: [] };
      scopeLabel = 'the whole workspace';
      scopeText = 'the whole workspace';
      scopeRoomId = null;
    } else {
      const room = roomAtPath(this.rooms, crew.scope.path);
      if (room === undefined || room.missing) {
        throw new UserError(`${crew.name} cannot go out: its folder ${normalizePath(crew.scope.path)} is not available.`);
      }
      reviewScope = this.scopeOfRoom(room);
      scopeRoomId = room.id;
      if (room.isRoot) {
        runScope = { kind: 'workspace' };
        scopeLabel = 'the whole workspace';
        scopeText = 'the whole workspace';
      } else if (room.external) {
        runScope = { kind: 'folder', path: room.path, inWorkspace: false };
        scopeLabel = room.path;
        scopeText = `the folder ${room.path}`;
      } else {
        runScope = { kind: 'folder', path: room.path, inWorkspace: true };
        scopeLabel = `${room.folder}/`;
        scopeText = `the folder ${room.folder}/`;
      }
    }

    // Rule of 4: a crew counts as one agent. Overdrive skips the check.
    if (message.overdrive !== true) {
      const working = this.sessions.filter((session) => session.roomId !== null && isStillWorking(session.state)).length;
      if (working + 1 > this.config().maxFocusSlots) {
        throw new UserError('The studio is full. Wait for a seat to free, or send the crew with overdrive.');
      }
    }

    // Engine: Kiro CLI unless the user chose the demo, the host cannot start members, or Kiro CLI is not ready.
    let demo = message.engine === 'demo';
    if (!demo && (!this.kiroCli.available || this.adapter.startMemberRun === undefined)) {
      demo = true;
      this.toast(`Kiro CLI is not ready (${this.kiroCli.note}), so ${crew.name} runs as a demo.`);
    }

    // A member runs on its own model, else the crew's, else the defaultModel setting.
    const resolveMember = (member: CrewMember): { model: string; effort: string } => {
      const model = cleanModelId(member.model) || cleanModelId(crew.model) || this.config().defaultModel;
      return { model, effort: effortFor(this.models, model, cleanEffort(member.effort)) };
    };
    const session = this.createSession(ROOKERY_ID, orders, demo ? 'demo' : 'kiro-cli');
    session.crew = {
      crewId: crew.id,
      crewName: crew.name,
      scopeLabel,
      scopeRoomId,
      stages: crew.members.map((member) => ({
        name: member.name,
        role: member.role,
        status: 'waiting' as const,
        note: '',
        ...(demo ? {} : { model: resolveMember(member).model }),
      })),
      current: -1,
      report: '',
      startedAt: this.adapter.now(),
    };
    this.crewScopes.set(session.id, reviewScope);

    const launch: MemberLauncher = demo
      ? (req, hooks) =>
          startDemoMember(req, hooks, {
            setTimer: (fn, ms) => this.adapter.setTimer(fn, ms),
            asksPermission: this.config().demoAsksPermission,
          })
      : (req, hooks) => {
          // Every launch, a follow-up too, reads the setting the way the host does.
          this.noteTrust(session.id);
          return (this.adapter.startMemberRun as NonNullable<Adapter['startMemberRun']>)(req, hooks);
        };

    let handle: RunnerHandle;
    try {
      handle = startCrewRun({
        sessionId: session.id,
        crew: structuredClone(crew),
        orders,
        scope: runScope,
        scopeText,
        demo,
        hooks: this.crewHooksFor(session.id),
        resolveMember,
        launch,
        prepare: () => this.prepareReview(session, 'memory'),
        setTimer: (fn, ms) => this.adapter.setTimer(fn, ms),
        refuse: (text) => {
          throw new UserError(text);
        },
      });
    } catch (error) {
      this.removeSession(session.id);
      throw error;
    }
    this.handles.set(session.id, handle);
    this.crews = this.crews.map((candidate) => (candidate.id === crew.id ? { ...candidate, lastOrders: orders } : candidate));
    this.saveCrews();
  }

  /** The hooks of a crew run: the runner hooks, plus the stage, current member, report and run count. */
  private crewHooksFor(sessionId: string): CrewHooks {
    const change = (apply: (session: Session) => void): void => this.changeSession(sessionId, apply);
    return {
      ...this.hooksFor(sessionId),
      // A crew has one session but many models, so a report only teaches the core about the list.
      model: (report) => this.learnModels(report.models),
      stageModel: (index, model) =>
        change((session) => {
          const stage = session.crew?.stages[index];
          if (stage !== undefined && model !== '') {
            stage.model = model;
          }
        }),
      stage: (index, status, note) =>
        change((session) => {
          const stage = session.crew?.stages[index];
          if (stage !== undefined) {
            stage.status = status;
            if (note !== undefined) {
              stage.note = note;
            }
          }
        }),
      current: (index) =>
        change((session) => {
          if (session.crew !== undefined) {
            session.crew.current = index;
          }
        }),
      report: (text) =>
        change((session) => {
          if (session.crew !== undefined) {
            session.crew.report = text;
          }
        }),
      completed: () =>
        change((session) => {
          const crewId = session.crew?.crewId;
          if (crewId !== undefined && this.crews.some((candidate) => candidate.id === crewId)) {
            this.crews = this.crews.map((candidate) =>
              candidate.id === crewId ? { ...candidate, runs: candidate.runs + 1 } : candidate,
            );
            this.saveCrews();
          }
        }),
    };
  }

  private savePrefs(): void {
    this.adapter.save(KEYS.prefs, this.prefOverrides);
  }

  /** The preferences in force: the kiroFamiliars settings, with what the user chose in the studio on top. */
  private currentPrefs(): Preferences {
    const config = this.config();
    return {
      reducedMotion: this.prefOverrides.reducedMotion ?? config.reducedMotion,
      brighterHouse: this.prefOverrides.brighterHouse ?? config.brighterHouse,
      soundEnabled: this.prefOverrides.soundEnabled ?? config.soundEnabled,
      ambience: this.prefOverrides.ambience ?? DEFAULT_PREFERENCES.ambience,
      reducedMotionSet: this.prefOverrides.reducedMotion !== undefined,
    };
  }

  /** Resets the completed-today count when the local day has changed since the stats were last set. */
  private rollDay(): void {
    const today = localDayKey(this.adapter.now());
    if (this.stats.dayKey !== today) {
      this.stats = { ...this.stats, dayKey: today, completedToday: 0 };
      this.saveStats();
    }
  }

  /** Counts a signed-off note toward today and toward its Room. */
  private recordCompleted(roomId: string): void {
    this.rollDay();
    const counts = this.stats.completedByRoom;
    const before = Object.prototype.hasOwnProperty.call(counts, roomId) ? counts[roomId] : 0;
    this.stats = {
      ...this.stats,
      completedToday: this.stats.completedToday + 1,
      completedByRoom: { ...counts, [roomId]: before + 1 },
    };
    this.saveStats();
  }

  /** Shallow-merges a patch into one game's slice and leaves every other game as it was. */
  private patchGame(game: unknown, patch: unknown): void {
    if (typeof game !== 'string' || !GAME_ID.test(game)) {
      throw new UserError('That game is not known.');
    }
    if (!isPlainObject(patch)) {
      throw new UserError('That game change is not valid.');
    }
    let data: Record<string, unknown> = patch;
    if (game.startsWith('night-')) {
      // A night game saves one string, and only for a game on the shelf.
      const saved = (patch as Record<string, unknown>).saved;
      if (!this.night.hasGame(game) || typeof saved !== 'string' || saved.length > 65536 || new TextEncoder().encode(saved).length > 16384) {
        throw new UserError('That game change is not valid.');
      }
      data = { saved };
    }
    const current = Object.prototype.hasOwnProperty.call(this.games, game) ? this.games[game] : {};
    this.games = { ...this.games, [game]: { ...current, ...data } };
    this.saveGames();
  }

  /** Adds wait time spent in a game. A bad value is ignored, and one message counts at most 30 seconds. */
  private protectWait(seconds: unknown): void {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
      return;
    }
    this.rollDay();
    this.stats = { ...this.stats, protectedWaitSeconds: this.stats.protectedWaitSeconds + Math.min(30, Math.floor(seconds)) };
    this.saveStats();
  }

  /** A mug was set by an agent's laptop: one line on its timeline and one more mug in the stats. */
  private deliverMug(sessionId: unknown, flavour: unknown): void {
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    if (session === undefined) {
      throw new UserError('That agent is not at a table.');
    }
    const name = typeof flavour === 'string' ? plainText(flavour).trim().slice(0, 40) : '';
    session.mug = true;
    this.pushLog(session, `A steaming mug of ${name || 'tea'} was left by the laptop.`);
    this.stats = { ...this.stats, mugs: this.stats.mugs + 1 };
    this.saveStats();
  }

  /** Sets the preferences that the message carries. A value of the wrong kind is refused. */
  private setPrefs(message: Extract<WebviewToHost, { type: 'prefs:set' }>): void {
    const { reducedMotion, brighterHouse, soundEnabled, ambience } = message;
    if (reducedMotion !== undefined && typeof reducedMotion !== 'boolean') {
      throw new UserError('That setting is not valid.');
    }
    if (brighterHouse !== undefined && typeof brighterHouse !== 'boolean') {
      throw new UserError('That setting is not valid.');
    }
    if (soundEnabled !== undefined && typeof soundEnabled !== 'boolean') {
      throw new UserError('That setting is not valid.');
    }
    if (ambience !== undefined && !AMBIENCES.includes(ambience)) {
      throw new UserError('That setting is not valid.');
    }
    this.prefOverrides = {
      ...this.prefOverrides,
      ...(reducedMotion !== undefined ? { reducedMotion } : {}),
      ...(brighterHouse !== undefined ? { brighterHouse } : {}),
      ...(soundEnabled !== undefined ? { soundEnabled } : {}),
      ...(ambience !== undefined ? { ambience } : {}),
    };
    this.savePrefs();
  }

  // ---- 4.2 Demo. A demo agent skips the Rule of 4 entirely: it never calls startNote, which is
  // the only place that check runs. Demo sessions still count as Still_Working for other notes.

  /**
   * Starts a demo agent in a Room. The demo count is 1-based and includes this demo. The
   * runner's handle is kept so approval answers and cancels reach it.
   */
  private addDemo(roomId: string): void {
    if (!this.rooms.some((room) => room.id === roomId)) {
      throw new UserError('That room is not on the map.');
    }
    const session = this.createSession(roomId, 'Demo agent', 'demo');
    let handle: RunnerHandle;
    try {
      handle = this.launchDemo(session);
    } catch (error) {
      this.removeSession(session.id);
      throw error;
    }
    this.handles.set(session.id, handle);
    if (!this.onboarding.demoTried) {
      this.onboarding = { ...this.onboarding, demoTried: true };
      this.adapter.save(KEYS.onboarding, this.onboarding);
    }
  }

  /** Starts the demo runner for a session. The demo count is 1-based and includes this demo. */
  private launchDemo(session: Session, reviewer = false): RunnerHandle {
    const demoIndex = this.demoCount + 1;
    const flow = session.specFlow;
    let spec: Parameters<typeof startDemo>[2]['spec'];
    if (flow !== undefined && !reviewer) {
      // A fake spec folder for the Grimoire. A name that a real spec has gets "-demo" after it.
      let name = demoSpecName(session.task);
      if (!this.demoSpecNames.has(name) && this.specs.some((candidate) => candidate.folder === name)) {
        name = `${name}-demo`;
      }
      this.demoSpecNames.add(name);
      spec = {
        type: flow.specType,
        name,
        write: (file, text) => {
          this.adapter.writeDemoSpecFile?.(name, file, text);
          this.scheduleRescan();
        },
      };
    }
    const handle = startDemo(session, this.hooksFor(session.id), {
      demoIndex,
      asksPermission: this.config().demoAsksPermission,
      setTimer: (fn, ms) => this.adapter.setTimer(fn, ms),
      reviewer,
      ...(spec !== undefined ? { spec } : {}),
    });
    this.demoCount = demoIndex;
    return handle;
  }

  /**
   * Answers the session's pending approval. A queued request is answered through its decision file.
   * Otherwise the answer goes to the session's runner, and only a session waiting for an answer accepts one.
   */
  private answerApproval(sessionId: unknown, allow: unknown): void {
    if (typeof allow !== 'boolean') {
      throw new UserError('That answer is not valid.');
    }
    if (typeof sessionId === 'string' && (this.approvals.get(sessionId)?.length ?? 0) > 0) {
      this.answerQueued(sessionId, allow);
      return;
    }
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    const handle = typeof sessionId === 'string' ? this.handles.get(sessionId) : undefined;
    if (session === undefined || handle === undefined || session.state !== 'waiting-approval') {
      throw new UserError('That agent is not waiting for an answer.');
    }
    handle.answer(allow);
  }

  // ---- Calling cards and the dossier's actions.

  private toast(text: string): void {
    this.adapter.post({ type: 'effect:toast', text });
  }

  /** Finds a session by id. Throws a UserError when it is gone. */
  private requireSession(sessionId: unknown): Session {
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    if (session === undefined) {
      throw new UserError('That agent is gone.');
    }
    return session;
  }

  /** Removes a session's calling cards of the given kinds. */
  private dropNotifications(sessionId: string, kinds: readonly NotificationKind[]): void {
    this.notifications = this.notifications.filter(
      (card) => !(card.sessionId === sessionId && kinds.includes(card.kind)),
    );
  }

  /**
   * Adds or removes calling cards when a session's state changed. Done, error and approval each
   * get a card, and a card rings the room's bell. An approval card goes away when the answer comes.
   */
  private cardsForChange(session: Session, before: SessionState): void {
    const after = session.state;
    if (after === before || session.night === true) {
      // The Night Workshop raises no calling card and rings no bell (the Parcel_Card is separate).
      return;
    }
    if (before === 'waiting-approval') {
      this.dropNotifications(session.id, ['approval']);
    }
    if (before === 'waiting-answer') {
      this.dropNotifications(session.id, ['question']);
    }
    if (session.roomId === null) {
      return;
    }
    if (after === 'waiting-approval') {
      this.addNotification(session, 'approval', session.pendingApproval);
    } else if (after === 'waiting-answer') {
      this.addNotification(session, 'question');
    } else if (after === 'done') {
      this.addNotification(session, 'done');
    } else if (after === 'error-recovery') {
      this.addNotification(session, 'error');
    }
  }

  private addNotification(session: Session, kind: NotificationKind, approval?: PendingApproval): void {
    if (session.roomId === null) {
      return;
    }
    const crew = session.crew;
    const crowIndex = crew === undefined ? -1 : crew.stages.findIndex((stage) => stage.status === 'snag');
    const crow =
      crew === undefined
        ? undefined
        : (crowIndex >= 0 ? crew.stages[crowIndex] : crew.stages[Math.max(0, crew.current)])?.name;
    const name = crow ?? generateCharacter(session.id).firstName;
    const note = this.notes.find((candidate) => candidate.sessionId === session.id);
    const raw = crew === undefined ? (note?.title ?? session.task) : taskTitle(session.task);
    const task = clipAtWord(raw, 60);
    const action =
      approval === undefined ? undefined : plainText(approval.action ?? `run ${approval.command}`);
    let text: string;
    let review: Notification['review'];
    if (kind === 'question') {
      text = this.questionCardText(session, name);
    } else if (crew === undefined && kind === 'done' && note?.handoffFrom !== undefined && session.verdict !== undefined) {
      // A reviewer's card says what it decided, and about whose work.
      const builder = nameOf(note.handoffFrom);
      const count = session.verdict.findings.length;
      review = { builderSessionId: note.handoffFrom, builder, verdict: session.verdict.verdict, findings: count };
      text =
        session.verdict.verdict === 'approve'
          ? `${name} approved ${builder}'s work`
          : `${name} reviewed ${builder}'s work: changes needed${count > 0 ? ` (${count} ${count === 1 ? 'finding' : 'findings'})` : ''}`;
    } else if (crew !== undefined) {
      text =
        kind === 'done'
          ? `${crew.crewName} finished "${task}"`
          : kind === 'error'
            ? `${name} hit a snag on "${task}"`
            : `${name} asks to ${action ?? 'continue'}`;
    } else {
      text =
        kind === 'done'
          ? `${name} has finished '${task}'`
          : kind === 'error'
            ? `${name} hit a snag on '${task}'`
            : `${name} asks to ${action ?? 'continue'}`;
    }
    this.notificationCount += 1;
    const card: Notification = {
      id: `card-${this.notificationCount}`,
      kind,
      text,
      roomId: session.roomId,
      sessionId: session.id,
      name,
      task,
      at: this.adapter.now(),
    };
    if (action !== undefined) {
      card.action = action;
    }
    if (review !== undefined) {
      card.review = review;
    }
    if (kind === 'question' && session.question !== undefined) {
      card.ask = session.question.kind;
    }
    this.notifications = [...this.notifications, card].slice(-MAX_NOTIFICATIONS);
    this.adapter.post({ type: 'effect:bell', roomId: session.roomId });
  }

  /** Stops a working agent. Its runner is cancelled and it waits at the table as done. */
  private stopSession(sessionId: unknown): void {
    const session = this.requireSession(sessionId);
    if (!isStillWorking(session.state)) {
      throw new UserError('That agent has already finished.');
    }
    this.denyAll(session.id);
    this.clearQuestions(session);
    this.buildPending.delete(session.id);
    this.handles.get(session.id)?.cancel();
    this.handles.delete(session.id);
    this.outcomes.set(session.id, 'stopped');
    this.pushLog(session, 'Stopped by you.');
    this.setState(session, 'done', 'Stopped by you');
    this.dropNotifications(session.id, ['approval', 'error', 'question']);
  }

  /** Signs off a finished agent. When a note started it, the note is signed off too. */
  private signOffSession(sessionId: unknown): void {
    const session = this.requireSession(sessionId);
    const note = this.notes.find((candidate) => candidate.sessionId === session.id);
    if (note !== undefined) {
      this.signOffNote(note.id);
      return;
    }
    if (this.leaving.has(session.id)) {
      throw new UserError('This agent is already signed off.');
    }
    if (isStillWorking(session.state)) {
      throw new UserError('This agent is still working. Sign off when it is done.');
    }
    this.completeSession(session, undefined);
  }

  /**
   * Removes a failed agent. Its note is closed without a count, and nothing is ticked.
   * The seat it held was already free, so the queue is checked for the next note.
   */
  private dismissSession(sessionId: unknown): void {
    const session = this.requireSession(sessionId);
    if (session.state !== 'error-recovery') {
      throw new UserError('Only an agent that hit a snag can be dismissed.');
    }
    const note = this.notes.find((candidate) => candidate.sessionId === session.id);
    if (note !== undefined) {
      note.state = 'signed-off';
    }
    this.removeSession(session.id);
    this.startQueuedNotes();
  }

  /** Puts a finished agent in review: it stays seated and can take follow-ups. */
  private keepSession(sessionId: unknown): void {
    const session = this.requireSession(sessionId);
    this.requireSettled(session);
    this.dropNotifications(session.id, ['done', 'error']);
    if (session.state !== 'in-review') {
      this.setState(session, 'in-review', 'In review');
    }
  }

  /** Throws a UserError for an agent that still works or has been signed off. */
  private requireSettled(session: Session): void {
    if (this.leaving.has(session.id)) {
      throw new UserError('This agent is already signed off.');
    }
    if (isStillWorking(session.state)) {
      throw new UserError('This agent is still working. Try again when it is done.');
    }
  }

  /** Sends a follow-up to the agent's runner, which resumes its session. A demo agent only logs it. */
  private followUp(sessionId: unknown, text: unknown, modelValue?: unknown, effortValue?: unknown): void {
    const session = this.requireSession(sessionId);
    if (this.leaving.has(session.id)) {
      throw new UserError('This agent is already signed off.');
    }
    const line = typeof text === 'string' ? text.trim() : '';
    if (line === '') {
      throw new UserError('Write a follow-up first.');
    }
    const handle = this.handles.get(session.id);
    if (handle?.followUp === undefined) {
      this.pushLog(session, `You: ${line}`);
      this.toast('Noted. This agent cannot take follow-ups.');
      return;
    }
    // A model or effort chosen in the dossier replaces the run's. Without one, the run keeps its own.
    let choice: { model: string; effort: string } | undefined;
    const pickedModel = cleanModelId(modelValue);
    const pickedEffort = cleanEffort(effortValue);
    if (session.runner === 'kiro-cli' && session.crew === undefined && (pickedModel !== '' || pickedEffort !== '')) {
      const model = pickedModel || session.model || this.config().defaultModel;
      choice = { model, effort: effortFor(this.models, model, pickedEffort) };
    }
    handle.followUp(line, choice);
    this.beginTurn(session);
    if (choice !== undefined) {
      if (choice.model !== session.model) {
        // The stream reports the new model with the next run.
        delete session.actualModel;
      }
      session.model = choice.model;
      if (choice.effort !== '') {
        session.effort = choice.effort;
      } else {
        delete session.effort;
      }
    }
    this.dropNotifications(session.id, ['done', 'error']);
    this.pushLog(session, `You: ${line}`);
  }

  // ---- Review: baselines, the diff, Undo and the Build to Review handoff.

  /** The room a session works in, as the host needs to know it. A session with no room counts as (root). */
  private scopeOf(session: Session): ReviewScope {
    // A crew run has the Scope it was sent with, not a room.
    const crewScope = this.crewScopes.get(session.id);
    if (crewScope !== undefined) {
      return { ...crewScope, otherFolders: [...crewScope.otherFolders] };
    }
    return this.scopeOfRoom(this.rooms.find((candidate) => candidate.id === session.roomId));
  }

  /** The ReviewScope of a room. No room counts as (root). */
  private scopeOfRoom(room: Room | undefined): ReviewScope {
    if (room !== undefined && room.external) {
      // An outside room is its own root: its files are named relative to it.
      return { root: room.path, folder: '', otherFolders: [] };
    }
    if (room !== undefined && !room.isRoot) {
      return { folder: room.folder, otherFolders: [] };
    }
    return {
      folder: '',
      otherFolders: this.rooms.filter((other) => !other.isRoot && !other.external).map((other) => other.folder),
    };
  }

  /**
   * Starts a run or a turn for review: the last turn's changes are cleared, and the host takes
   * its baselines. Resolves when they are taken. A new run of a finished agent shows as thinking at once.
   */
  private prepareReview(session: Session, source: 'memory' | 'hook', hookSessionId?: string): Promise<void> {
    this.reviewRuns.set(session.id, (this.reviewRuns.get(session.id) ?? 0) + 1);
    this.pendingHandoff.delete(session.id);
    delete session.review;
    session.diff = {};
    session.touched = [];
    if (source === 'memory' && session.state !== 'spawning') {
      this.setState(session, 'thinking', toolStatusLine('thinking'));
      this.dropNotifications(session.id, ['done', 'error']);
    }
    this.emit();
    const host = this.adapter.review;
    if (host === undefined || session.runner === 'demo') {
      return Promise.resolve();
    }
    return host
      .begin({ sessionId: session.id, scope: this.scopeOf(session), source, hookSessionId })
      .catch(() => undefined);
  }

  /** Runs when a session has just finished or hit a snag: reads what it changed. */
  private settled(session: Session): void {
    if (session.night === true) {
      return;
    }
    if (session.state === 'done') {
      this.doneAt.set(session.id, this.adapter.now());
    }
    if (session.runner === 'demo') {
      this.applyCollected(session, this.demoReview(session));
      return;
    }
    this.collectReview(session, true);
  }

  /**
   * Reads what a session changed. A finished run shows "collecting" until the result comes. A run
   * that waits for an answer keeps showing the last result, so the counts stay on the card.
   */
  private collectReview(session: Session, final: boolean): void {
    const host = this.adapter.review;
    if (host === undefined) {
      return;
    }
    const id = session.id;
    const run = (this.reviewRuns.get(id) ?? 0) + 1;
    this.reviewRuns.set(id, run);
    if (final) {
      session.review = { collecting: true, files: [], undoable: false, undoNote: '', undone: false };
    }
    const touched = [...session.touched];
    const scope = this.scopeOf(session);
    this.runAsync(async () => {
      let result: ReviewCollected;
      try {
        result = await host.collect(id, touched, scope);
      } catch {
        result = { files: [], undoable: false, undoNote: 'The changes could not be read, so Undo is off.' };
      }
      const live = this.sessions.find((candidate) => candidate.id === id);
      if (live !== undefined && this.reviewRuns.get(id) === run) {
        this.applyCollected(live, result);
      }
    });
  }

  /** Stores what the host found, fills in the per-file counts and runs a handoff that was waiting. */
  private applyCollected(session: Session, result: ReviewCollected): void {
    session.review = {
      collecting: false,
      files: result.files,
      undoable: result.undoable,
      undoNote: result.undoNote,
      undone: false,
    };
    session.diff = {};
    for (const file of result.files) {
      if (file.counted) {
        session.diff[file.path] = { added: file.added, removed: file.removed };
      }
      if (!session.touched.includes(file.path)) {
        session.touched.push(file.path);
      }
    }
    if (this.pendingHandoff.delete(session.id) && session.state === 'done') {
      this.autoHandoff(session.id);
    }
  }

  /** A demo agent has no real files. Its fake diff counts become a review that Undo only pretends to undo. */
  private demoReview(session: Session): ReviewCollected {
    const files: ChangedFile[] = Object.entries(session.diff).map(([path, stat]) => ({
      path,
      kind: stat.removed === 0 ? 'created' : 'modified',
      added: stat.added,
      removed: stat.removed,
      counted: true,
      binary: false,
      restorable: true,
    }));
    return {
      files,
      undoable: files.length > 0,
      undoNote: files.length > 0 ? 'This is a demo agent, so Undo only pretends.' : '',
    };
  }

  /** Opens the diff of one file, or of the first changed file. With none, the host opens a short summary. */
  private openDiff(sessionId: unknown, path: unknown): void {
    const session = this.requireSession(sessionId);
    if (path !== undefined && typeof path !== 'string') {
      throw new UserError('That file path is not valid.');
    }
    if (session.review?.collecting) {
      throw new UserError('The changes are still being read. Try again in a moment.');
    }
    const files = session.review?.files ?? [];
    if (path !== undefined && !files.some((file) => file.path === path)) {
      throw new UserError('That file is not in this agent\u2019s changes.');
    }
    const host = this.adapter.review;
    if (host === undefined) {
      const lines = files.map((file) => `${file.path} +${file.added} \u2212${file.removed}`).join(', ');
      this.toast(
        files.length === 0
          ? 'No files changed. In VS Code this opens a short summary.'
          : `In VS Code this opens a diff beside the panel. Changes: ${lines}.`,
      );
      return;
    }
    this.runAsync(async () => {
      const line = await host.openDiff(session.id, files, path);
      if (line !== '') {
        this.toast(line);
      }
    });
  }

  /** Undoes a finished agent's changes. The dossier asks for a second click first. */
  private undoSession(sessionId: unknown): void {
    const session = this.requireSession(sessionId);
    this.requireSettled(session);
    const review = session.review;
    if (review === undefined || review.collecting) {
      throw new UserError('The changes are still being read. Try again in a moment.');
    }
    if (review.undone) {
      throw new UserError('This agent\u2019s changes were already undone.');
    }
    if (!review.undoable) {
      throw new UserError(review.undoNote !== '' ? review.undoNote : 'There is nothing to undo.');
    }
    if (this.undoing.has(session.id)) {
      throw new UserError('Undo is already running.');
    }
    const id = session.id;
    const files = review.files.map((file) => ({ ...file }));
    const host = this.adapter.review;
    this.undoing.add(id);
    this.runAsync(async () => {
      try {
        const report: UndoReport =
          host === undefined || session.runner === 'demo'
            ? {
                restored: files.filter((file) => file.kind !== 'created').map((file) => file.path),
                removed: files.filter((file) => file.kind === 'created').map((file) => file.path),
                failed: [],
              }
            : await host.undo(id, files);
        const live = this.sessions.find((candidate) => candidate.id === id);
        if (live !== undefined) {
          this.applyUndo(live, files, report);
        }
      } finally {
        this.undoing.delete(id);
      }
    });
  }

  /** Marks each file as undone or not, writes the dossier line, shows the toast and counts the undo. */
  private applyUndo(session: Session, files: ChangedFile[], report: UndoReport): void {
    const done = new Set([...report.restored, ...report.removed]);
    const reasons = new Map(report.failed.map((entry) => [entry.path, entry.reason]));
    const marked = files.map((file) => {
      const next: ChangedFile = { ...file };
      if (done.has(file.path)) {
        next.undone = true;
        delete next.reason;
      } else {
        next.undone = false;
        next.reason = reasons.get(file.path) ?? file.reason ?? 'it was not undone';
      }
      return next;
    });
    const failed = marked.filter((file) => file.undone === false);
    const parts: string[] = [];
    if (report.restored.length > 0) {
      parts.push(`restored ${report.restored.length} ${report.restored.length === 1 ? 'file' : 'files'}`);
    }
    if (report.removed.length > 0) {
      parts.push(`removed ${report.removed.length} created ${report.removed.length === 1 ? 'file' : 'files'}`);
    }
    let line = `Undo: ${parts.length > 0 ? parts.join(', ') : 'nothing was changed'}.`;
    if (failed.length > 0) {
      const named = failed.slice(0, 3).map((file) => `${file.path} (${file.reason})`).join('; ');
      const more = failed.length > 3 ? `; and ${failed.length - 3} more` : '';
      line += ` Could not undo ${named}${more}.`;
    }
    session.review = {
      collecting: false,
      files: marked,
      undoable: false,
      undoNote: failed.length > 0 ? line : '',
      undone: true,
    };
    this.pushLog(session, line);
    this.toast(line);
    if (done.size > 0) {
      this.stats = { ...this.stats, undos: this.stats.undos + 1 };
      this.saveStats();
    }
  }

  /** The Hand to reviewer button, and the automatic handoff after a successful builder. Once per builder. */
  private startHandoff(session: Session, auto: boolean): void {
    const refuse = (message: string): void => {
      if (!auto) {
        throw new UserError(message);
      }
    };
    if (session.crew !== undefined) {
      return refuse('A crew has its own reviewers.');
    }
    if (this.reviewerNoteOf(session) !== undefined) {
      return refuse('A reviewer is not reviewed.');
    }
    if (session.handedOff === true) {
      return refuse('A reviewer already has this one.');
    }
    if (this.leaving.has(session.id)) {
      return refuse('This agent is already signed off.');
    }
    if (session.state !== 'done' && session.state !== 'in-review' && session.state !== 'error-recovery') {
      return refuse('Hand over once the agent has finished.');
    }
    if (session.roomId === null) {
      return refuse('This agent has no room for a reviewer to join.');
    }
    session.handedOff = true;
    this.runAsync(async () => {
      let note: Note;
      try {
        note = await this.makeReviewerNote(session);
      } catch (error) {
        // No note was made, so the builder may try again.
        session.handedOff = false;
        throw error;
      }
      this.startNote(note);
    });
  }

  /** The automatic handoff, 900 ms after a successful builder. Waits while its changes are read. */
  private autoHandoff(sessionId: string): void {
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    if (session === undefined || session.state !== 'done') {
      return;
    }
    if (session.review?.collecting) {
      this.pendingHandoff.add(sessionId);
      return;
    }
    try {
      this.startHandoff(session, true);
    } catch (error) {
      this.toast(reasonFor(error));
    }
  }

  /**
   * Makes the reviewer's note: "Review: <task>" in the builder's room, run by the same engine
   * with the chosen persona. Writes .kiro/agents/semantic_reviewer.json first when it is missing.
   * The note is queued and counted as a handoff.
   */
  private async makeReviewerNote(session: Session): Promise<Note> {
    const builderNote = this.notes.find((candidate) => candidate.sessionId === session.id);
    const roomId = session.roomId as string;
    const engine: Engine = builderNote?.engine ?? (session.runner === 'demo' ? 'demo' : 'kiro-cli');
    const reviewer = builderNote?.reviewer || DEFAULT_REVIEWER;

    if (reviewer === DEFAULT_REVIEWER && engine === 'kiro-cli' && this.kiroCli.available) {
      // kiro-cli reads .kiro/agents from the folder it runs in, so the reviewer goes there.
      const room = this.rooms.find((candidate) => candidate.id === roomId);
      const folder = room?.external === true ? room.path : undefined;
      const wrote = (await this.adapter.ensureReviewerAgent?.(folder)) ?? false;
      if (wrote) {
        this.toast(`Added .kiro/agents/semantic_reviewer.json to ${folder === undefined ? 'this workspace' : folder} for the reviewer.`);
        try {
          if (folder === undefined) {
            this.personas = (await this.adapter.listPersonas?.()) ?? this.personas;
          } else if (room !== undefined) {
            this.personasByRoom = { ...this.personasByRoom, [room.id]: (await this.adapter.listPersonas?.(folder)) ?? [] };
          }
        } catch {
          // The persona list refreshes the next time the task board opens.
        }
      }
    }
    if (!this.sessions.some((candidate) => candidate.id === session.id)) {
      throw new UserError('That agent is gone.');
    }

    const task = builderNote?.title ?? session.task;
    this.noteCount += 1;
    const note: Note = {
      id: `note-${this.noteCount}`,
      roomId,
      title: clipAtWord(`Review: ${task}`, REVIEW_TITLE_MAX),
      prompt: this.reviewPrompt(session, builderNote),
      state: 'queued',
      overdrive: false,
      engine,
      mode: 'default',
      persona: reviewer,
      review: false,
      reviewer,
      // The reviewer runs on its own model when the builder's note named one, else on the builder's.
      model: builderNote?.reviewerModel || builderNote?.model || this.config().defaultModel,
      effort: builderNote?.reviewerModel ? effortFor(this.models, builderNote.reviewerModel, builderNote.reviewerEffort ?? '') : (builderNote?.effort ?? ''),
      reviewerModel: '',
      reviewerEffort: '',
      createdAt: this.adapter.now(),
      handoffFrom: session.id,
    };
    this.notes.push(note);
    this.stats = { ...this.stats, handoffs: this.stats.handoffs + 1 };
    this.saveStats();
    return note;
  }

  /** The note of a reviewer's session, or undefined for any other session. */
  private reviewerNoteOf(session: Session): Note | undefined {
    const note = this.notes.find((candidate) => candidate.sessionId === session.id);
    return note?.handoffFrom !== undefined ? note : undefined;
  }

  /**
   * Keeps the agent's whole final answer on its session, and for a reviewer reads its verdict.
   * Returns the verdict when there is one.
   */
  private applyReport(session: Session, report: string | undefined): Verdict | undefined {
    delete session.report;
    delete session.verdict;
    if (report === undefined || report.trim() === '') {
      return undefined;
    }
    session.report = report.length > REPORT_MAX ? `${report.slice(0, REPORT_MAX)}\n\n(The report was cut here.)` : report;
    if (this.reviewerNoteOf(session) !== undefined) {
      const found = parseVerdict(report);
      if (found !== undefined) {
        session.verdict = found;
      }
    }
    return session.verdict;
  }

  /** Forgets the last turn's answer, so the dossier does not show it while the next turn runs. */
  private beginTurn(session: Session): void {
    delete session.report;
    delete session.verdict;
    delete session.findingsSent;
    if (session.runner === 'demo') {
      // A real run clears these when it takes its baselines. The demo has none.
      delete session.review;
      session.diff = {};
      session.touched = [];
    }
  }

  /** What changed and what the builder said about it, as lines for a reviewer's prompt. */
  private describeChange(session: Session): { count: number; listed: string; summary: string } {
    const files = session.review?.files ?? [];
    const listed =
      files.length === 0
        ? 'No changed files were recorded. Look in the room folder for what the builder did.'
        : files
            .map((file) => {
              const counts = file.counted && !file.binary ? `, +${file.added} \u2212${file.removed}` : '';
              return `- ${file.path} (${file.kind}${counts})`;
            })
            .join('\n');
    const report = plainText(session.log[session.log.length - 1] || session.statusLine || '').trim();
    const summary = report.length > REVIEW_SUMMARY_MAX ? `${report.slice(0, REVIEW_SUMMARY_MAX - 1)}\u2026` : report;
    return { count: files.length, listed, summary: summary === '' ? '(none)' : summary };
  }

  /** What the reviewer is asked: the builder's task, the files it changed and its own summary. */
  private reviewPrompt(session: Session, builderNote: Note | undefined): string {
    const task = (builderNote?.prompt ?? session.task).trim();
    const change = this.describeChange(session);
    return [
      "Review the changes the builder just made. Read every changed file, and don't edit anything.",
      '',
      `The builder's task: ${task}`,
      '',
      `Files the builder changed (${change.count}):`,
      change.listed,
      '',
      `The builder's own summary: ${change.summary}`,
      '',
      REVIEW_FORMAT,
    ].join('\n');
  }

  /** What the reviewer is asked when the builder says it has fixed the findings. */
  private reReviewPrompt(builder: Session, builderName: string): string {
    const change = this.describeChange(builder);
    return [
      `${builderName} says the findings are fixed. Review the new changes, and check each finding you raised. Don't edit anything.`,
      '',
      `Files ${builderName} changed this time (${change.count}):`,
      change.listed,
      '',
      `${builderName}'s own summary: ${change.summary}`,
      '',
      REVIEW_FORMAT,
    ].join('\n');
  }

  /** Where a room's files are, as a prompt names it. */
  private whereIs(room: Room | undefined): string {
    if (room === undefined || room.isRoot) {
      return 'the root folder of this workspace';
    }
    return room.external ? room.path : `${room.folder}/`;
  }

  // ---- The review loop: findings go back to the builder, the builder asks again, both sign off.

  /**
   * Sends the ticked findings of a reviewer back to its builder as a follow-up on the builder's own
   * session. A builder that has left gets a new note in the same room instead, linked to the review.
   */
  private sendFindings(sessionId: unknown, picked: unknown): void {
    const reviewer = this.requireSession(sessionId);
    const reviewNote = this.reviewerNoteOf(reviewer);
    if (reviewNote === undefined || reviewNote.handoffFrom === undefined) {
      throw new UserError('Only a reviewer has findings to send.');
    }
    const verdict = reviewer.verdict;
    if (verdict === undefined || verdict.verdict !== 'changes') {
      throw new UserError('This reviewer asked for no changes.');
    }
    this.requireSettled(reviewer);
    let chosen: Finding[] = [];
    if (verdict.findings.length > 0) {
      const all = verdict.findings;
      const indexes = Array.isArray(picked)
        ? [...new Set(picked.filter((value): value is number => Number.isInteger(value) && value >= 0 && value < all.length))]
        : all.map((_, index) => index);
      chosen = indexes.sort((a, b) => a - b).map((index) => all[index]);
      if (chosen.length === 0) {
        throw new UserError('Tick at least one finding to send.');
      }
    }
    const builderId = reviewNote.handoffFrom;
    const builder = this.sessions.find((candidate) => candidate.id === builderId);
    const builderNote = this.notes.find((candidate) => candidate.sessionId === builderId);
    const room = this.rooms.find((candidate) => candidate.id === (builder?.roomId ?? builderNote?.roomId ?? reviewNote.roomId));
    const reviewerName = nameOf(reviewer.id);
    const builderName = nameOf(builderId);
    const where = this.whereIs(room);
    // The findings as the reviewer wrote them, renumbered. A reviewer that wrote no list sends its whole report.
    const listed =
      chosen.length > 0
        ? chosen.map((finding, index) => `${index + 1}. ${finding.text}`).join('\n')
        : (reviewer.report ?? '').trim();

    const handle = builder !== undefined ? this.handles.get(builder.id) : undefined;
    if (builder !== undefined && !this.leaving.has(builder.id) && handle?.followUp !== undefined) {
      if (isStillWorking(builder.state)) {
        throw new UserError(`${builderName} is still working. Send the findings when ${builderName} is done.`);
      }
      const prompt = [
        `Your reviewer ${reviewerName} found these issues in your change. Fix them, stay inside ${where}, and summarise what you changed.`,
        '',
        listed,
      ].join('\n');
      handle.followUp(prompt);
      this.beginTurn(builder);
      builder.awaitingRereview = true;
      this.dropNotifications(builder.id, ['done', 'error']);
      this.pushLog(builder, `You sent ${reviewerName}'s findings (${chosen.length || 'all'}) back.`);
      reviewer.findingsSent = true;
      this.dropNotifications(reviewer.id, ['done']);
      this.pushLog(reviewer, `Findings sent to ${builderName}.`);
      this.adapter.post({ type: 'effect:handoff', roomId: builder.roomId ?? reviewNote.roomId, fromSessionId: reviewer.id, toSessionId: builder.id });
      return;
    }

    // The builder has been signed off, or cannot take a follow-up: a new note carries the findings.
    if (room === undefined) {
      throw new UserError('That room is not on the map.');
    }
    this.requireOpenRoom(room.id);
    const task = (builderNote?.prompt ?? builder?.task ?? reviewNote.title).trim();
    this.noteCount += 1;
    const note: Note = {
      id: `note-${this.noteCount}`,
      roomId: room.id,
      title: clipAtWord(`Fix: ${builderNote?.title ?? task}`, REVIEW_TITLE_MAX),
      prompt: [
        `Another agent, ${builderName}, changed files in ${where} for this task: ${task}`,
        '',
        `${reviewerName} reviewed that change and found these issues. Fix them, stay inside ${where}, and summarise what you changed.`,
        '',
        listed,
      ].join('\n'),
      state: 'queued',
      overdrive: false,
      engine: builderNote?.engine ?? reviewNote.engine,
      mode: 'default',
      persona: builderNote?.persona ?? '',
      review: false,
      reviewer: builderNote?.reviewer || DEFAULT_REVIEWER,
      model: builderNote?.model || this.config().defaultModel,
      effort: builderNote?.effort ?? '',
      reviewerModel: builderNote?.reviewerModel ?? '',
      reviewerEffort: builderNote?.reviewerEffort ?? '',
      createdAt: this.adapter.now(),
      fixOf: { reviewer: reviewer.id, builder: builderId },
    };
    this.notes.push(note);
    reviewer.findingsSent = true;
    this.dropNotifications(reviewer.id, ['done']);
    this.pushLog(reviewer, `${builderName} has left, so the findings went on a new note.`);
    // If the Rule of 4 refuses it, the note waits in the room's queue and starts when a seat frees.
    this.startNote(note);
  }

  /** The Ask to review again button: the reviewer looks at the builder's fixes, in its own session. */
  private askRereview(sessionId: unknown): void {
    const builder = this.requireSession(sessionId);
    this.requireSettled(builder);
    const builderNote = this.notes.find((candidate) => candidate.sessionId === builder.id);
    const reviewerId =
      builderNote?.fixOf?.reviewer ?? this.notes.find((candidate) => candidate.handoffFrom === builder.id)?.sessionId;
    const reviewer = reviewerId !== undefined ? this.sessions.find((candidate) => candidate.id === reviewerId) : undefined;
    const handle = reviewer !== undefined ? this.handles.get(reviewer.id) : undefined;
    if (reviewer === undefined || this.leaving.has(reviewer.id) || handle?.followUp === undefined) {
      // The reviewer has left, so a new one reviews the builder's work.
      builder.handedOff = false;
      try {
        this.startHandoff(builder, false);
      } catch (error) {
        builder.handedOff = true;
        throw error;
      }
      builder.awaitingRereview = false;
      return;
    }
    const reviewerName = nameOf(reviewer.id);
    const builderName = nameOf(builder.id);
    if (isStillWorking(reviewer.state)) {
      throw new UserError(`${reviewerName} is still working. Ask again when ${reviewerName} is done.`);
    }
    handle.followUp(this.reReviewPrompt(builder, builderName));
    this.beginTurn(reviewer);
    builder.awaitingRereview = false;
    this.dropNotifications(reviewer.id, ['done', 'error']);
    this.dropNotifications(builder.id, ['done']);
    this.pushLog(reviewer, `Asked to review ${builderName}'s fixes.`);
    this.pushLog(builder, `Asked ${reviewerName} to review again.`);
    this.adapter.post({ type: 'effect:handoff', roomId: reviewer.roomId ?? builder.roomId ?? '', fromSessionId: builder.id, toSessionId: reviewer.id });
  }

  /** The Approve both button: signs off the reviewer and the builder it reviewed. */
  private approveBoth(sessionId: unknown): void {
    const reviewer = this.requireSession(sessionId);
    const reviewNote = this.reviewerNoteOf(reviewer);
    if (reviewNote === undefined || reviewNote.handoffFrom === undefined) {
      throw new UserError('Only a reviewer can approve a builder with it.');
    }
    this.requireSettled(reviewer);
    const builder = this.sessions.find((candidate) => candidate.id === reviewNote.handoffFrom);
    if (builder !== undefined && !this.leaving.has(builder.id)) {
      const name = nameOf(builder.id);
      if (isStillWorking(builder.state)) {
        throw new UserError(`${name} is still working. Sign off when ${name} is done.`);
      }
      if (builder.state === 'error-recovery') {
        throw new UserError(`${name} hit a snag. Dismiss ${name} or send a follow-up first.`);
      }
      this.signOffSession(builder.id);
    }
    this.signOffSession(reviewer.id);
  }

  /** Opens an agent's whole report as a markdown document beside the panel. */
  private openReport(sessionId: unknown): void {
    const session = this.requireSession(sessionId);
    const text = session.report?.trim() ?? '';
    if (text === '') {
      throw new UserError('This agent has no report yet.');
    }
    const open = this.adapter.openReport;
    if (open === undefined) {
      this.toast('In VS Code this opens the report as a markdown document beside the panel.');
      return;
    }
    const note = this.notes.find((candidate) => candidate.sessionId === session.id);
    const heading = `${agentName(session)}: ${note?.title ?? session.task}`;
    this.runAsync(() => open.call(this.adapter, heading, text));
  }

  // ---- 3.2 Sessions. The protocol has no session message, so this code is not reached from
  // dispatch(). The note and demo paths (3.3, 3.4, 4.2) call createSession and hooksFor.

  /** Adds a Session in the spawning state. A null roomId keeps it without a Room. A given id seeds the familiar's look. */
  private createSession(roomId: string | null, task: string, runner: Runner, givenId?: string): Session {
    this.sessionCount += 1;
    const session: Session = {
      id: givenId !== undefined && !this.sessions.some((other) => other.id === givenId) ? givenId : `session-${this.sessionCount}`,
      roomId,
      task,
      runner,
      state: 'spawning',
      statusLine: '',
      log: [],
      touched: [],
      diff: {},
    };
    this.sessions.push(session);
    return session;
  }

  /**
   * Applies a change to one session, then updates its calling cards and posts a snapshot.
   * A session that no longer exists is left alone.
   */
  private changeSession(sessionId: string, apply: (session: Session) => void): void {
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    if (session === undefined) {
      return;
    }
    const before = session.state;
    apply(session);
    this.cardsForChange(session, before);
    this.emit();
  }

  /**
   * The hooks a runner uses to report on one session. Each call that changes a session emits a
   * snapshot. A call for a session that no longer exists changes nothing.
   */
  private hooksFor(sessionId: string): RunnerHooks {
    const change = (apply: (session: Session) => void): void => this.changeSession(sessionId, apply);
    return {
      setState: (state, statusLine) => change((session) => this.setState(session, state, statusLine)),
      log: (line) => change((session) => this.pushLog(session, line)),
      touch: (file) => change((session) => {
        this.touchFile(session, file);
        // An ACP run fires no hook for a spec file, so the quill comes from the tool event.
        const spec = session.runner === 'kiro-cli' ? specWriteOf(file) : undefined;
        if (spec !== undefined) {
          this.showQuill(spec.spec, spec.file);
        }
      }),
      diff: (file, added, removed) => change((session) => {
        session.diff[file] = { added, removed };
      }),
      kiroSession: (kiroSessionId) => {
        if (this.trustedRuns.has(sessionId) && kiroSessionId !== '') {
          this.trustedKiroSessions.add(kiroSessionId);
        }
      },
      askApproval: (command, action) => change((session) => {
        if (this.trustedRuns.has(sessionId)) {
          return;
        }
        session.pendingApproval = action !== undefined ? { command, action } : { command };
        session.state = 'waiting-approval';
      }),
      ask: (question) => change((session) => this.onAsk(session, question)),
      specCheckpoint: (checkpoint) => change((session) => this.onCheckpoint(session, checkpoint)),
      context: (percent) => change((session) => {
        session.contextPercent = Math.min(100, Math.max(0, percent));
      }),
      model: (report) => change((session) => {
        this.learnModels(report.models);
        const actual = cleanModelId(report.current);
        if (actual !== '') {
          session.actualModel = actual;
        }
      }),
      prompt: (text) => change((session) => {
        session.sentPrompt = text;
      }),
      finish: (summary, report) => change((session) => {
        this.clearQuestions(session);
        const found = this.applyReport(session, report);
        const line = found !== undefined ? verdictLine(found) : summary;
        if (line !== undefined && line !== '') {
          this.pushLog(session, line);
        }
        summary = line;
        this.denyAll(session.id);
        if (this.outcomes.get(session.id) !== 'stopped') {
          this.outcomes.set(session.id, 'ok');
        }
        // A final answer that ends in a question for the user is a question, not a finished run.
        if (
          found === undefined &&
          report !== undefined &&
          session.runner === 'kiro-cli' &&
          session.crew === undefined &&
          this.outcomes.get(session.id) === 'ok' &&
          !this.buildPending.has(session.id) &&
          this.handles.get(session.id)?.answerQuestion !== undefined
        ) {
          const plain = plainTextQuestion(report);
          if (plain !== undefined) {
            this.addQuestion(session, {
              question: this.makeQuestion('question', plain.question, [], plain.before, true),
              runnerId: 'plain',
              summary,
            });
            return;
          }
        }
        if (this.buildPending.delete(session.id) && this.beginBuild(session)) {
          return;
        }
        this.setState(session, 'done', summary);
        if (session.specFlow?.phase === 'building') {
          session.specFlow.phase = 'done';
        }
        // A builder whose note asked for Build to Review calls its reviewer shortly after it succeeds.
        const note = this.notes.find((candidate) => candidate.sessionId === session.id);
        if (note?.review === true && note.handoffFrom === undefined) {
          this.adapter.setTimer(() => this.autoHandoff(session.id), HANDOFF_DELAY_MS);
        }
      }),
      fail: (message) => change((session) => {
        const hadQuestion = this.asks.has(session.id);
        this.clearQuestions(session);
        this.buildPending.delete(session.id);
        this.pushLog(session, message);
        if (hadQuestion) {
          message = `${agentName(session)} stopped before you answered`;
        }
        this.denyAll(session.id);
        this.outcomes.set(session.id, 'failed');
        this.setState(session, 'error-recovery', message);
      }),
    };
  }

  /**
   * Sets the state, and the status line when one is given. Leaving approval clears the pending command.
   * While approval requests are queued, a working state only becomes the state to restore later,
   * so the rose lantern stays on.
   */
  private setState(session: Session, state: SessionState, statusLine?: string): void {
    const asking = this.asks.get(session.id);
    if (asking !== undefined && asking.length > 0 && state !== 'waiting-answer' && isStillWorking(state)) {
      // A late tool or thought event must not lower the lantern while a question is open.
      return;
    }
    const queue = this.approvals.get(session.id);
    if (queue !== undefined && queue.length > 0 && state !== 'waiting-approval' && isStillWorking(state)) {
      queue[0].priorState = state;
      return;
    }
    const before = session.state;
    session.state = state;
    if (statusLine !== undefined) {
      session.statusLine = statusLine;
    }
    if (state !== 'waiting-approval') {
      delete session.pendingApproval;
    }
    if (state !== before && (state === 'done' || state === 'error-recovery')) {
      this.settled(session);
    }
    if (isStillWorking(before) && !isStillWorking(state)) {
      // A seat is free, so the oldest queued note may start.
      this.startQueuedNotes();
    }
  }

  // ---- Questions: a familiar asks, waits for the answer, and carries on.

  private makeQuestion(
    kind: SessionQuestion['kind'],
    text: string,
    options: QuestionOption[],
    context: string,
    plain: boolean,
    phase?: SpecFileKind,
  ): SessionQuestion {
    this.questionCount += 1;
    const question: SessionQuestion = {
      id: `q-${this.questionCount}`,
      kind,
      text: cleanQuestionText(text),
      options: cleanOptions(options),
      context: tail(context, QUESTION_CONTEXT_MAX),
      plain,
      queued: 0,
      at: this.adapter.now(),
    };
    if (phase !== undefined) {
      question.phase = phase;
    }
    return question;
  }

  /**
   * The agent asks the user (RunnerHooks.ask). A spec run answers its two opening questions itself
   * when the note says what to answer. A spec gate is a question the core recognises by its words.
   */
  private onAsk(session: Session, q: RunnerQuestion): void {
    const queue = this.asks.get(session.id);
    if (q.toolCallId !== undefined && q.toolCallId !== '' && queue?.some((entry) => entry.toolCallId === q.toolCallId)) {
      return;
    }
    const options = cleanOptions(q.options);
    const flow = session.specFlow;
    if (flow !== undefined && q.source !== 'plain-text') {
      const answer = autoAnswer(flow.specType, q.text, options);
      const key = `${session.id}:${q.toolCallId !== undefined && q.toolCallId !== '' ? q.toolCallId : q.id}`;
      if (answer !== undefined && !this.autoAnswered.has(key)) {
        this.autoAnswered.add(key);
        this.pushLog(session, `Answered for you: ${clipAtWord(answer, 240)}`);
        this.handles.get(session.id)?.answerQuestion?.(q.id, answer);
        return;
      }
    }
    const gate = flow !== undefined && q.source !== 'plain-text' ? gateOf(q.text, options) : undefined;
    if (gate !== undefined && flow !== undefined && PHASE_ORDER.indexOf(gate) > PHASE_ORDER.indexOf(flow.phase ?? '')) {
      flow.phase = gate;
    }
    const entry: AskEntry = {
      question: this.makeQuestion(gate !== undefined ? 'gate' : 'question', q.text, options, q.context, q.source === 'plain-text', gate),
      runnerId: q.id,
    };
    if (q.toolCallId !== undefined) {
      entry.toolCallId = q.toolCallId;
    }
    this.addQuestion(session, entry);
  }

  /** Adds a question to the session's queue. Only the head shows. */
  private addQuestion(session: Session, entry: AskEntry): void {
    const queue = this.asks.get(session.id) ?? [];
    queue.push(entry);
    this.asks.set(session.id, queue);
    if (queue.length > 1) {
      if (session.question !== undefined) {
        session.question = { ...session.question, queued: queue.length - 1 };
      }
      return;
    }
    this.showHead(session);
  }

  /** Shows the first question of the queue: the lantern, the card and the bell. */
  private showHead(session: Session): void {
    const queue = this.asks.get(session.id);
    if (queue === undefined || queue.length === 0) {
      return;
    }
    const was = session.state;
    session.question = { ...queue[0].question, queued: queue.length - 1 };
    this.setState(session, 'waiting-answer', 'Has a question');
    if (was === 'waiting-answer') {
      // The next question took over: its card replaces the last one.
      this.dropNotifications(session.id, ['question']);
      this.addNotification(session, 'question');
    }
    if (session.runner === 'kiro-cli' && session.crew === undefined) {
      this.collectReview(session, false);
    }
  }

  /** Forgets every question of a session and takes its card away. */
  private clearQuestions(session: Session): void {
    this.asks.delete(session.id);
    delete session.question;
    this.dropNotifications(session.id, ['question']);
  }

  /** A chat that waits in Kiro chat is no longer asked, because the user answered, or went on. */
  private clearChatQuestion(session: Session): void {
    if (this.asks.get(session.id)?.[0]?.question.kind !== 'chat') {
      return;
    }
    this.clearQuestions(session);
    if (session.state === 'waiting-answer') {
      this.setState(session, 'thinking', toolStatusLine('thinking'));
    }
  }

  /** A hooked chat called the user_input tool: it waits in Kiro chat. Familiars cannot answer there. */
  private askInChat(session: Session, hook: HookLine): void {
    const text = hook.q !== undefined && hook.q.trim() !== '' ? hook.q : 'The chat is waiting for your answer.';
    const options = (hook.opts ?? []).map((title) => ({ title }));
    const question = this.makeQuestion('chat', text, options, '', false);
    this.asks.set(session.id, [{ question, runnerId: '' }]);
    session.question = question;
    this.setState(session, 'waiting-answer', 'Is waiting for you in Kiro chat');
  }

  /** The words of a question card. */
  private questionCardText(session: Session, name: string): string {
    const question = session.question;
    if (question === undefined) {
      return `${name} has a question`;
    }
    if (question.kind === 'chat') {
      return `${name} is waiting for you in Kiro chat`;
    }
    if (question.kind === 'gate') {
      const spec = session.specFlow?.spec;
      return `${name} finished the ${question.phase ?? 'phase'}${spec !== undefined ? ` for ${spec}` : ''}`;
    }
    const plain = question.text
      .split('\n')
      .map((line) => stripMarkdown(line))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return `${name} asks: ${clipAtWord(plain, 240)}`;
  }

  /** The user typed an answer, or picked an option. */
  private answerQuestionMessage(sessionId: unknown, text: unknown): void {
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    const entry = session !== undefined ? this.asks.get(session.id)?.[0] : undefined;
    if (session === undefined || entry === undefined) {
      // The question is gone (answered somewhere else, or the agent was stopped). handle() posts the state.
      return;
    }
    const answer = typeof text === 'string' ? text.trim() : '';
    if (answer === '') {
      return;
    }
    if (answer.length > ANSWER_MAX) {
      throw new UserError('That answer is too long.');
    }
    this.deliverAnswer(session, entry, answer);
  }

  /** A gate button. */
  private chooseGate(sessionId: unknown, action: unknown, text: unknown): void {
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    const entry = session !== undefined ? this.asks.get(session.id)?.[0] : undefined;
    if (session === undefined || entry === undefined || entry.question.kind !== 'gate' || entry.question.phase === undefined) {
      return;
    }
    if (action === 'revise' && (typeof text !== 'string' || text.trim() === '')) {
      throw new UserError('Write what to change first.');
    }
    const answer = gateAnswer(entry.question.phase, action as GateAction, typeof text === 'string' ? text : undefined);
    if (answer === undefined) {
      throw new UserError('That button does not belong to this gate.');
    }
    this.deliverAnswer(session, entry, answer);
  }

  /** Sends an answer to the runner, then moves the session on. A failure leaves the question open. */
  private deliverAnswer(session: Session, entry: AskEntry, answer: string): void {
    if (entry.question.kind === 'chat') {
      throw new UserError('Answer this one in Kiro chat.');
    }
    const handle = this.handles.get(session.id);
    if (handle?.answerQuestion === undefined) {
      throw new UserError('That agent cannot take an answer now.');
    }
    handle.answerQuestion(entry.runnerId, answer);
    this.changeSession(session.id, (live) => {
      const queue = this.asks.get(live.id) ?? [];
      queue.shift();
      this.pushLog(live, `You answered: ${clipAtWord(answer, 240)}`);
      const flow = live.specFlow;
      if (entry.question.kind === 'gate' && entry.question.phase !== undefined && flow !== undefined) {
        flow.phase = phaseAfterAnswer(entry.question.phase, answer);
        if (flow.phase === 'building') {
          this.buildPending.add(live.id);
        }
      }
      if (entry.question.plain) {
        this.beginTurn(live);
      }
      if (queue.length > 0) {
        this.showHead(live);
        return;
      }
      this.asks.delete(live.id);
      delete live.question;
      this.setState(live, 'thinking', toolStatusLine('thinking'));
    });
  }

  /** "Not a question": the agent's last paragraph was not for the user, so the run is finished. */
  private notAQuestion(sessionId: unknown): void {
    const session = this.requireSession(sessionId);
    const entry = this.asks.get(session.id)?.[0];
    if (entry === undefined || !entry.question.plain) {
      return;
    }
    this.changeSession(session.id, (live) => {
      this.clearQuestions(live);
      this.setState(live, 'done', entry.summary);
    });
  }

  /** Starts the build turn of a spec run after "Run required tasks". True when it started. */
  private beginBuild(session: Session): boolean {
    const flow = session.specFlow;
    const handle = this.handles.get(session.id);
    if (flow === undefined || handle?.followUp === undefined) {
      return false;
    }
    this.pushLog(session, 'Building the required tasks.');
    try {
      handle.followUp(specBuildPrompt(flow.spec), { keepBaseline: true });
    } catch (error) {
      this.pushLog(session, reasonFor(error));
      return false;
    }
    flow.phase = 'building';
    this.beginTurn(session);
    this.setState(session, 'thinking', 'Building the required tasks');
    return true;
  }

  /** Kiro wrote or revised a phase document. */
  private onCheckpoint(session: Session, c: { spec: string; phase: SpecFileKind; path: string }): void {
    const flow = session.specFlow;
    if (flow === undefined) {
      return;
    }
    flow.spec = c.spec;
    const at = flow.phase === undefined ? -1 : PHASE_ORDER.indexOf(flow.phase);
    if (PHASE_ORDER.indexOf(c.phase) > at) {
      flow.phase = c.phase;
    }
    const known = this.checkpoints.get(session.id) ?? {};
    if (known[c.phase] === undefined) {
      this.pushLog(session, `Kiro wrote the ${c.phase} for ${c.spec}.`);
    }
    known[c.phase] = c.path;
    this.checkpoints.set(session.id, known);
    this.showQuill(c.spec, c.phase);
  }

  /** Opens requirements.md, design.md or tasks.md of the spec a run works on. */
  private openSpecFile(sessionId: unknown, file: unknown): void {
    const session = this.requireSession(sessionId);
    if (session.runner === 'demo') {
      throw new UserError('A demo agent has no files to open.');
    }
    if (file !== 'requirements' && file !== 'design' && file !== 'tasks') {
      throw new UserError('That file is not valid.');
    }
    const path = this.checkpoints.get(session.id)?.[file];
    if (path === undefined) {
      throw new UserError('Kiro has not written that file yet.');
    }
    const target = this.openPathOf(normalizePath(path), session.id);
    this.runAsync(() => this.adapter.openFile(target));
  }

  /** Focuses the Kiro chat, where a hooked chat waits. */
  private focusChat(): void {
    const focus = this.adapter.focusKiroChat;
    if (focus === undefined) {
      this.toast('Open the Kiro chat panel to answer.');
      return;
    }
    this.runAsync(() => focus.call(this.adapter));
  }

  /** Adds a log line and keeps only the last 60 entries. */
  private pushLog(session: Session, line: string): void {
    session.log.push(line);
    session.log = session.log.slice(-60);
  }

  /** Records a touched file once. */
  private touchFile(session: Session, file: string): void {
    if (!session.touched.includes(file)) {
      session.touched.push(file);
    }
  }
}

/** The log line and status of a reviewer that gave a verdict. */
function verdictLine(verdict: Verdict): string {
  if (verdict.verdict === 'approve') {
    return 'Verdict: Approved';
  }
  const count = verdict.findings.length;
  return count > 0 ? `Verdict: Changes needed (${count} ${count === 1 ? 'finding' : 'findings'})` : 'Verdict: Changes needed';
}

/**
 * Undo is room-wide. For each session with a review, lists its files that another session of the
 * same room also changed (or is touching), so the Undo confirm can warn. Display only, so paths
 * are compared lower-cased on every platform. Changes the given copy, never live state.
 */
function markOtherChanged(sessions: Session[]): void {
  const key = (value: string): string => value.replace(/\\/g, '/').toLowerCase();
  // A crew run has the room of its Scope (null for the whole workspace), not the Rookery.
  const scopeKey = (s: Session): string | null => (s.crew !== undefined ? s.crew.scopeRoomId : s.roomId);
  const wholeWorkspace = (s: Session): boolean => s.crew !== undefined && s.crew.scopeRoomId === null;
  const sharesScope = (a: Session, b: Session): boolean =>
    wholeWorkspace(a) || wholeWorkspace(b) || scopeKey(a) === scopeKey(b);
  for (const session of sessions) {
    const review = session.review;
    if (review === undefined || session.roomId === null || session.runner === 'demo' || review.files.length === 0) {
      continue;
    }
    const others: string[] = [];
    for (const other of sessions) {
      if (other === session || other.roomId === null || !sharesScope(session, other) || other.runner === 'demo' || other.review?.undone === true) {
        continue;
      }
      others.push(...(other.review !== undefined && other.review.files.length > 0 ? other.review.files.map((f) => f.path) : other.touched));
    }
    if (others.length === 0) {
      continue;
    }
    const hits = review.files
      .map((file) => file.path)
      .filter((rel) => {
        const mine = key(rel);
        return others.some((other) => {
          const theirs = key(other);
          return theirs === mine || theirs.endsWith(`/${mine}`);
        });
      })
      .sort();
    if (hits.length > 0) {
      review.otherChanged = hits;
    }
  }
}