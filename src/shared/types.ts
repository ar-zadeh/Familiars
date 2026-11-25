// Plain data models shared by the studio core, the extension host and the browser preview.
// No vscode, DOM or node: imports belong in this folder.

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
  | 'error-recovery'
  | 'done'
  | 'in-review'
  | 'celebrating'
  | 'departing';

export type RoomStatus = 'approval' | 'ready' | 'error' | 'working' | 'summoning' | 'idle';

export type Theme = 'docs' | 'tests' | 'frontend' | 'backend' | 'general';

export type Slot = 0 | 1 | 2 | 3;

export type NoteState = 'queued' | 'started' | 'signed-off';

export interface Room {
  id: string;
  name: string;
  /** Folder name in the workspace, or the workspace root name for the (root) room. */
  folder: string;
  slot: Slot;
  theme: Theme;
  isRoot: boolean;
}

export interface Note {
  id: string;
  roomId: string;
  title: string;
  prompt: string;
  state: NoteState;
  /** True lets the note start past the Rule of 4. */
  overdrive: boolean;
  createdAt: number;
  sessionId?: string;
}

export interface DiffStat {
  added: number;
  removed: number;
}

export interface PendingApproval {
  command: string;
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
  pendingApproval?: PendingApproval;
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
  soundEnabled: boolean;
}

/** Values of the kiroFamiliars settings declared in package.json. */
export interface Config {
  kiroCliPath: string;
  defaultMode: 'default' | 'spec';
  trustAllTools: boolean;
  maxFocusSlots: number;
  soundEnabled: boolean;
  reducedMotion: boolean;
  approvalGate: boolean;
}

export interface Notification {
  id: string;
  text: string;
}

/** The complete state posted to the webview as one state:snapshot message. */
export interface Snapshot {
  rooms: Room[];
  notes: Note[];
  sessions: Session[];
  notifications: Notification[];
  games: GameStateMap;
  stats: FocusStats;
  prefs: Preferences;
  config: Config;
}
