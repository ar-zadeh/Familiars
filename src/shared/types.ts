// Plain data models shared by the studio core, the extension host and the browser preview.
// No vscode, DOM or node: imports belong in this folder.

import type { NightSnapshot } from './night/types';
import type { ReviewInfo } from './review';
import type { SpecFileKind, SpecModel } from './specModel';
import type { TodoTask } from './todo';
import type { Verdict } from './verdict';

export type Runner = 'kiro-cli' | 'kiro-hook' | 'demo';

export type SessionState =
  | 'spawning'
  | 'hood-reveal'
  | 'walking-to-board'
  | 'picking-up-note'
  | 'walking-to-desk'
  | 'thinking'
  | 'reading'
  | 'editing'
  | 'running-command'
  | 'waiting-approval'
  /** The agent asked a question and waits for the user's answer. It keeps its slot (status.ts). */
  | 'waiting-answer'
  | 'error-recovery'
  | 'done'
  | 'in-review'
  | 'celebrating'
  | 'departing';

export type RoomStatus = 'approval' | 'question' | 'ready' | 'error' | 'working' | 'summoning' | 'idle';

export type Theme = 'docs' | 'tests' | 'frontend' | 'backend' | 'general';

export type Slot = 0 | 1 | 2 | 3;

export type NoteState = 'queued' | 'started' | 'signed-off';

/** Which engine runs a note. A kiro-cli note runs as a demo when Kiro CLI is not ready. */
export type Engine = 'kiro-cli' | 'demo';

export type NoteMode = 'default' | 'spec';

/** What a spec-driven note answers to Kiro's opening questions. 'ask' shows them as cards. */
export type SpecType = 'ask' | 'feature' | 'bugfix' | 'quick';

/** Where a spec run is. The three phase documents, then the build, then the end. */
export type SpecPhase = SpecFileKind | 'building' | 'done' | 'stopped';

export interface QuestionOption {
  title: string;
  description?: string;
  recommended?: boolean;
}

/** A plain question, a spec phase gate, or a hooked chat that waits in Kiro's own chat. */
export type QuestionKind = 'question' | 'gate' | 'chat';

/** The question a session waits on. Only the head of the session's queue is in the snapshot. */
export interface SessionQuestion {
  /** 'q-<n>', made by the core. */
  id: string;
  kind: QuestionKind;
  /** Markdown, at most 2000 characters. */
  text: string;
  /** At most 8, in the order Kiro gave them. A gate keeps Kiro's options, but the webview shows gate buttons. */
  options: QuestionOption[];
  /** Markdown: the last 4000 characters of the agent's text before the question. */
  context: string;
  /** Gates only. */
  phase?: SpecFileKind;
  /** True for a question found in the final text. "Not a question" is offered. */
  plain: boolean;
  /** Questions waiting behind this one. */
  queued: number;
  at: number;
}

export interface SpecFlow {
  specType: SpecType;
  /** The feature name from the latest phase checkpoint. */
  spec?: string;
  /** Unset until the first checkpoint. */
  phase?: SpecPhase;
}

export type Ambience = 'off' | 'hearth' | 'rain';

export interface Room {
  id: string;
  name: string;
  /**
   * The folder's path inside the workspace, or the workspace root name for the (root) room.
   * For a room outside the workspace it is the absolute path.
   */
  folder: string;
  /** The absolute folder, with '/' separators. */
  path: string;
  slot: Slot;
  theme: Theme;
  isRoot: boolean;
  /** True when the folder is outside the workspace root. */
  external: boolean;
  /** True when the folder is no longer on disk. The room is shown closed and takes no notes. */
  missing: boolean;
}

export interface Note {
  id: string;
  roomId: string;
  title: string;
  prompt: string;
  state: NoteState;
  /** True lets the note start past the Rule of 4. */
  overdrive: boolean;
  engine: Engine;
  mode: NoteMode;
  /** Name of an agent persona from .kiro/agents. Empty for the default agent. */
  persona: string;
  /** True asks for a reviewer to join the builder when it finishes. */
  review: boolean;
  /** The reviewer persona for a Build to Review handoff. */
  reviewer: string;
  /** The kiro-cli model id. Always set: the default model setting fills it in when the note is made. */
  model?: string;
  /** Reasoning effort (low, medium, high, xhigh, max). '' lets the model use its own default. */
  effort?: string;
  /** The model the reviewer runs on. '' means the same model as the builder. */
  reviewerModel?: string;
  /** The effort the reviewer runs with, when it has a model of its own. */
  reviewerEffort?: string;
  createdAt: number;
  sessionId?: string;
  /** Set on a reviewer note: the builder session it reviews. */
  handoffFrom?: string;
  /** Set on a note made from a reviewer's findings, when the builder was already gone: the two sessions it follows up. */
  fixOf?: { reviewer: string; builder: string };
  /** For a spec-driven note: what to answer to Kiro's opening questions. Unset means 'ask'. */
  specType?: SpecType;
  /** The spec task this note came from, so sign-off can tick it. Set by the Book or the Task Board. */
  specTask?: { spec: string; lineIndex: number; title: string };
  /** The to-do item this note came from, so a real, successful sign-off ticks it on the user's list. */
  todoLink?: { id: string; title: string };
}

export interface DiffStat {
  added: number;
  removed: number;
}

export interface PendingApproval {
  command: string;
  /** One-line text such as "edit src/app.ts" or "run `npm test`". Set for hook approvals. */
  action?: string;
  /** Id of the approval request that the Bridge_Script is waiting on. */
  requestId?: string;
}

export interface Session {
  id: string;
  /** Null until a Room is assigned. */
  roomId: string | null;
  task: string;
  runner: Runner;
  state: SessionState;
  statusLine: string;
  /** Last 60 entries only. */
  log: string[];
  /** File paths, each listed once. */
  touched: string[];
  /** Keyed by file path. */
  diff: Record<string, DiffStat>;
  /** Context window used, 0 to 100. Set only by a real kiro-cli run. */
  contextPercent?: number;
  pendingApproval?: PendingApproval;
  /** The question the agent waits on. Set while the state is waiting-answer. */
  question?: SessionQuestion;
  /** Set on a spec-driven run: its spec type, spec name and phase. */
  specFlow?: SpecFlow;
  /** The files this session changed. Set when it finishes, and cleared when a new turn starts. */
  review?: ReviewInfo;
  /** True once a reviewer was called for this builder. A builder gets one. */
  handedOff?: boolean;
  /** True once a brewed mug was left by this agent's laptop. It stays until the agent leaves. */
  mug?: boolean;
  /** Set on the one Session that stands for a crew run. */
  crew?: CrewRunInfo;
  /** True on the Night Workshop's session: it has no review, no Undo and no calling card. */
  night?: true;
  /** The agent's whole final answer, as markdown. The last log entry is only its first line. */
  report?: string;
  /** The reviewer's verdict, read from its report. Set only on a reviewer's session. */
  verdict?: Verdict;
  /** The exact prompt the run was started with. */
  sentPrompt?: string;
  /** True while the reviewer's findings were sent back and the builder has not yet been shown to its reviewer again. */
  awaitingRereview?: boolean;
  /** True on a reviewer's session once its findings were sent back to the builder. */
  findingsSent?: boolean;
  /** The model this run asked kiro-cli for. Set only for a kiro-cli run. */
  model?: string;
  /** The effort this run asked for. Unset when none was asked for. */
  effort?: string;
  /** The model the stream reported. It wins over model, since 'auto' hides the real choice. */
  actualModel?: string;
}

export type Role = 'scout' | 'builder' | 'tester' | 'reviewer' | 'scribe';

export type CrewScope = { kind: 'workspace' } | { kind: 'room'; path: string };

export interface CrewMember {
  /** Crow_Name, at most 18 characters, unique in the crew. */
  name: string;
  role: Role;
  /** '' for the default agent; passed with --agent otherwise. */
  persona: string;
  /** Standing_Orders, at most 400 characters. */
  orders: string;
  /** A kiro-cli model id. '' or unset uses the crew's default model. */
  model?: string;
  /** Reasoning effort. '' or unset uses the model's own default. */
  effort?: string;
}

export interface Crew {
  /** 'crew-<n>' */
  id: string;
  /** At most 40 characters. */
  name: string;
  /** 1 to 4. */
  members: CrewMember[];
  scope: CrewScope;
  lastOrders: string;
  /** Completed runs. */
  runs: number;
  /** The crew's default model. '' or unset uses the defaultModel setting. */
  model?: string;
  /** True on The Night Workshop crew: its roles, order and scope are fixed, and it cannot be retired while the workshop is on. */
  night?: true;
}

export type StageStatus = 'waiting' | 'working' | 'done' | 'snag' | 'skipped';

export interface CrewStage {
  name: string;
  role: Role;
  status: StageStatus;
  /** The Hand_Off_Note; '' until the member finishes. */
  note: string;
  /** The model this member runs on: what it asked for, then what the stream reported. */
  model?: string;
}

/** Set on the one Session that stands for a crew run. */
export interface CrewRunInfo {
  crewId: string;
  crewName: string;
  /** "the whole workspace", "docs/", or the absolute folder of an outside room. */
  scopeLabel: string;
  /** The id of the room the Scope names, or null for the whole workspace. Used by the Undo warning. */
  scopeRoomId: string | null;
  stages: CrewStage[];
  /** Index of the stage at work, or -1 while none is. */
  current: number;
  /** The Crew_Report. '' until the run finishes. */
  report: string;
  startedAt: number;
}

export interface FocusStats {
  /** Local day as YYYY-MM-DD. */
  dayKey: string;
  completedToday: number;
  /** Keyed by Room id. */
  completedByRoom: Record<string, number>;
  protectedWaitSeconds: number;
  returnToCodeMs: number[];
  mugs: number;
  handoffs: number;
  undos: number;
}

/** Saved state of each wait-time game, keyed by game id. Each game defines its own fields. */
export type GameStateMap = Record<string, Record<string, unknown>>;

export interface Preferences {
  reducedMotion: boolean;
  /** Lights the whole house up for people who find it too dark. */
  brighterHouse: boolean;
  soundEnabled: boolean;
  ambience: Ambience;
  /** True when the user chose reducedMotion in the studio. Otherwise it comes from the setting, and the OS preference may apply. */
  reducedMotionSet?: boolean;
}

/** Values of the kiroFamiliars settings declared in package.json. */
export interface Config {
  kiroCliPath: string;
  defaultMode: 'default' | 'spec';
  trustAllTools: boolean;
  maxFocusSlots: number;
  soundEnabled: boolean;
  reducedMotion: boolean;
  brighterHouse: boolean;
  approvalGate: boolean;
  /** Whether demo agents pause to ask for a fake approval. Off by default, so a recording never stalls. */
  demoAsksPermission: boolean;
  /** The model a new note asks for. 'auto' lets Kiro choose. */
  defaultModel: string;
}

export type NotificationKind = 'done' | 'error' | 'approval' | 'question';

/** A calling card: an agent finished, hit a snag or needs an answer. */
export interface Notification {
  id: string;
  kind: NotificationKind;
  text: string;
  roomId: string;
  sessionId: string;
  /** First name of the agent. */
  name: string;
  task: string;
  /** For approval cards, the command the agent wants to run. */
  action?: string;
  /** For question cards: a plain question, a spec gate, or a hooked chat waiting in Kiro. */
  ask?: QuestionKind;
  /** On a reviewer's done card: what it decided, and the builder it reviewed. */
  review?: { builderSessionId: string; builder: string; verdict: 'approve' | 'changes'; findings: number };
  /** Milliseconds since the epoch. */
  at: number;
}

/** Whether an engine can start runs right now. */
export interface EngineInfo {
  engine: Engine;
  available: boolean;
  /** Short text shown beside the engine: eady, or why it is not available. */
  note: string;
}

/** One model kiro-cli can run. */
export interface ModelInfo {
  /** The id given to --model. */
  id: string;
  description: string;
  /** Credits per request, as a multiple. */
  rate: number;
  /** The effort levels the model takes. Empty when it takes none. */
  effort: string[];
}

/** What the first-run card needs to know. */
export interface Onboarding {
  /** True once the user chose Don't show again for this workspace. */
  dismissed: boolean;
  /** True once a demo agent has been added in this workspace. */
  demoTried: boolean;
}

/** A Kiro chat that works in a folder with no room, and the folder the core suggests for it. */
export interface RoomOffer {
  id: string;
  sessionId: string;
  /** Absolute folder, with '/' separators. */
  path: string;
  /** How the card names the folder: 'api/', or the absolute path for a folder outside the workspace. */
  label: string;
}

/** The complete state posted to the webview as one state:snapshot message. */
export interface Snapshot {
  /** The build of the host that made this snapshot. A host older than the webview has none. */
  version?: string;
  rooms: Room[];
  notes: Note[];
  sessions: Session[];
  notifications: Notification[];
  games: GameStateMap;
  stats: FocusStats;
  prefs: Preferences;
  config: Config;
  engines: EngineInfo[];
  /** Persona names found in .kiro/agents of the workspace. */
  personas: string[];
  /** Persona names by room id, from the folder kiro-cli runs in for that room. A room that is not listed uses `personas`. */
  personasByRoom: Record<string, string[]>;
  /** Workspace folders that are not rooms, so they can be pinned into a slot. */
  otherFolders: string[];
  /** Name of the workspace folder. */
  workspaceName: string;
  /** Every spec folder under .kiro/specs, sorted by folder name. */
  specs: SpecModel[];
  /** The saved crews. */
  crews: Crew[];
  /** The user's own to-do list. */
  todos: TodoTask[];
  /** The Night Workshop: settings, state, games and the parcel. Metadata only: no game text. */
  night: NightSnapshot;
  /** Set while the quill animates on the Lectern. */
  specsQuill?: { spec: string; file: SpecFileKind; until: number };
  /** The models kiro-cli lists, cached from the last check. */
  models: ModelInfo[];
  /** True when models is a made-up list, as in the browser preview. */
  modelsDemo: boolean;
  onboarding: Onboarding;
  /** True while the Kiro hooks are connected and watched. */
  hooksConnected: boolean;
  /** Chats that work in a folder with no room. */
  roomOffers: RoomOffer[];
  /** True when the host can focus the Kiro IDE chat. The preview cannot. */
  canFocusChat: boolean;
  /** True when hooks are connected but were installed before the question hooks existed. */
  hooksStale: boolean;
  /**
   * True once the host has loaded the saved rooms, crews and preferences, and read the hook status.
   * The first snapshot of a session can be false. The welcome card waits for true before it decides to open.
   */
  loaded: boolean;
}
