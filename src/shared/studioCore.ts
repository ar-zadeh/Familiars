// The studio core. It owns all state and runs unchanged in the extension host and in the
// browser preview. Hosts pass an Adapter for every effect: posting, storage, folders, runners,
// config and time. Plain TypeScript: no vscode, no DOM, no node: imports.

import { startDemo } from './demoRunner';
import { isWebviewMessage } from './protocol';
import type { HostToWebview, WebviewToHost } from './protocol';
import { SKIPPED, buildRooms, cleanRoomName, pinRoom, themeOf } from './rooms';
import { isStillWorking } from './status';
import type {
  Config,
  FocusStats,
  GameStateMap,
  Note,
  Notification,
  Preferences,
  Room,
  Runner,
  Session,
  SessionState,
  Slot,
  Snapshot,
} from './types';

/** Handed to a runner so it can report progress. The core applies each call and emits a snapshot. */
export interface RunnerHooks {
  setState(state: SessionState, statusLine?: string): void;
  log(line: string): void;
  touch(file: string): void;
  diff(file: string, added: number, removed: number): void;
  askApproval(command: string): void;
  finish(): void;
}

/** Returned by a runner so the core can answer an approval or stop the runner. */
export interface RunnerHandle {
  answer(allow: boolean): void;
  cancel(): void;
}

/** Everything the core needs from its host. */
export interface Adapter {
  /** Posts one message to the webview. Called with each snapshot and each effect. */
  post(msg: HostToWebview): void;
  /** Synchronous read of saved data for a versioned key. Undefined when nothing is saved. */
  load(key: string): unknown;
  /** Saves data under a versioned key. */
  save(key: string, value: unknown): void;
  /** Top-level folder names of the first workspace folder, and that folder's name. */
  listFolders(): Promise<{ rootName: string; folders: string[] }>;
  /** Creates a folder in the workspace. Rejects when the folder cannot be made. */
  createFolder(name: string): Promise<void>;
  /** Starts a runner for a session. The core applies the hooks' calls to state. */
  startRunner(session: Session, note: Note, hooks: RunnerHooks): RunnerHandle;
  /** Current kiroFamiliars settings. Missing values fall back to the defaults. */
  config(): Partial<Config>;
  /** Current time in milliseconds. */
  now(): number;
  /** Runs fn after ms milliseconds. Returns a function that cancels it. */
  setTimer(fn: () => void, ms: number): () => void;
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
  approvalGate: true,
};

const DEFAULT_PREFERENCES: Preferences = {
  reducedMotion: false,
  soundEnabled: true,
};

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
const KEYS = {
  games: 'kiroFamiliars.v1.games',
  stats: 'kiroFamiliars.v1.stats',
  prefs: 'kiroFamiliars.v1.prefs',
} as const;

/** A game id: a lower-case word, so it can never be __proto__ or another object key with a special meaning. */
const GAME_ID = /^[a-z][a-z0-9-]{0,39}$/;

/** True for a non-null object that is not an array. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

/** Fills each missing setting with its default. maxFocusSlots must be a whole number of at least 1. */
function resolveConfig(raw: Partial<Config>): Config {
  const slots = raw.maxFocusSlots;
  return {
    kiroCliPath: raw.kiroCliPath ?? DEFAULT_CONFIG.kiroCliPath,
    defaultMode: raw.defaultMode ?? DEFAULT_CONFIG.defaultMode,
    trustAllTools: raw.trustAllTools ?? DEFAULT_CONFIG.trustAllTools,
    maxFocusSlots:
      typeof slots === 'number' && Number.isInteger(slots) && slots >= 1
        ? slots
        : DEFAULT_CONFIG.maxFocusSlots,
    soundEnabled: raw.soundEnabled ?? DEFAULT_CONFIG.soundEnabled,
    reducedMotion: raw.reducedMotion ?? DEFAULT_CONFIG.reducedMotion,
    approvalGate: raw.approvalGate ?? DEFAULT_CONFIG.approvalGate,
  };
}

function reasonFor(error: unknown): string {
  return error instanceof UserError ? error.message : GENERIC_FAILURE;
}

export class StudioCore {
  private readonly listeners = new Set<(snapshot: Snapshot) => void>();

  private rooms: Room[] = [];
  private roomsBuilt = false;
  private notes: Note[] = [];
  private sessions: Session[] = [];
  private notifications: Notification[] = [];
  private games: GameStateMap = {};
  private stats: FocusStats;
  private prefs: Preferences = { ...DEFAULT_PREFERENCES };
  private sessionCount = 0;
  private noteCount = 0;
  /** Demo agents started so far. The next demo is numbered demoCount + 1. */
  private demoCount = 0;
  /** Runner handles by session id, so answers and cancels reach the right runner. */
  private readonly handles = new Map<string, RunnerHandle>();

  constructor(private readonly adapter: Adapter) {
    this.stats = emptyStats(adapter.now());
    this.loadSaved();
  }

  /** The complete state. Each call returns a fresh copy, so callers cannot change the core. */
  getSnapshot(): Snapshot {
    this.rollDay();
    const state: Snapshot = {
      rooms: this.rooms,
      notes: this.notes,
      sessions: this.sessions,
      notifications: this.notifications,
      games: this.games,
      stats: this.stats,
      prefs: this.prefs,
      config: this.config(),
    };
    return structuredClone(state);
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
        return;
      case 'room:pin':
        this.pinRoomTo(message.roomId, message.slot);
        return;
      case 'room:create':
        this.runAsync(() => this.createRoom(message.name));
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
      case 'prefs:set':
        this.setPrefs(message.reducedMotion);
        return;

      // ---- 4.2 Demo: demo:add and approval:answer, with the demo count and the Rule of 4 bypass.
      case 'demo:add':
        this.addDemo(message.roomId);
        return;
      case 'approval:answer':
        this.answerApproval(message.sessionId, message.allow);
        return;

      default:
        // Messages whose section is not written yet change nothing.
        return;
    }
  }

  // ---- 3.3 Rooms and notes. Work that waits on the Adapter (listing folders, creating a folder)
  // runs through runAsync, so each change ends with a snapshot.

  /** Reads the workspace folders and builds the Rooms. Later calls change nothing. */
  private async init(): Promise<void> {
    if (this.roomsBuilt) {
      return;
    }
    const { rootName, folders } = await this.adapter.listFolders();
    this.rooms = buildRooms(rootName, folders);
    this.roomsBuilt = true;
  }

  /** Moves a Room to a Slot. Each Room keeps exactly one Slot. */
  private pinRoomTo(roomId: string, slot: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot > 3) {
      throw new UserError('That slot does not exist. Pick a slot from 0 to 3.');
    }
    if (!this.rooms.some((room) => room.id === roomId)) {
      throw new UserError('That room is not on the map.');
    }
    this.rooms = pinRoom(this.rooms, roomId, slot as Slot);
  }

  /** Creates the Room folder through the Adapter, then adds the Room to a free Slot. */
  private async createRoom(rawName: string): Promise<void> {
    const name = cleanRoomName(typeof rawName === 'string' ? rawName : '');
    this.freeSlotFor(name);
    await this.adapter.createFolder(name);
    // Other messages can run while the folder is made, so the checks run again.
    const slot = this.freeSlotFor(name);
    this.rooms = [
      ...this.rooms,
      {
        id: `folder:${name}`,
        name,
        folder: name,
        slot,
        theme: themeOf(name),
        isRoot: false,
      },
    ];
  }

  /**
   * Checks a cleaned room name and returns the free Slot it would take. Throws a UserError when
   * the name cannot be used or no Slot is free.
   */
  private freeSlotFor(name: string): Slot {
    if (name === '') {
      throw new UserError('That folder name will not work. Try a different name.');
    }
    if ((SKIPPED as readonly string[]).includes(name)) {
      throw new UserError(`${name} is a reserved folder name. Try a different name.`);
    }
    if (this.rooms.some((room) => room.id === `folder:${name}`)) {
      throw new UserError(`A room named ${name} already exists.`);
    }
    const taken = new Set(this.rooms.map((room) => room.slot));
    const free = ([0, 1, 2, 3] as const).find((slot) => !taken.has(slot));
    if (free === undefined) {
      throw new UserError('All four slots are taken. Move a room out of a slot first.');
    }
    return free;
  }

  /** Adds a Note to a Room. It starts at once when startNow is set, and otherwise waits in the queue. */
  private createNote(message: Extract<WebviewToHost, { type: 'note:create' }>): void {
    if (!this.rooms.some((room) => room.id === message.roomId)) {
      throw new UserError('That room is not on the map.');
    }
    const prompt = typeof message.prompt === 'string' ? message.prompt.trim() : '';
    if (prompt === '') {
      throw new UserError('A note needs a prompt.');
    }
    const title = typeof message.title === 'string' ? message.title.trim() : '';
    this.noteCount += 1;
    const note: Note = {
      id: `note-${this.noteCount}`,
      roomId: message.roomId,
      title: title !== '' ? title : prompt.slice(0, 44),
      prompt,
      state: 'queued',
      overdrive: message.overdrive === true,
      createdAt: this.adapter.now(),
    };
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
   * Signs off a started note once its agent has finished. The session is removed, and the
   * oldest queued note of the same Room starts.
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
    this.recordCompleted(note.roomId);
    if (note.sessionId !== undefined) {
      this.removeSession(note.sessionId);
    }
    // The sign-off has already happened, so a failed auto-start is reported on its own.
    try {
      this.startNextQueued(note.roomId);
    } catch (error) {
      this.adapter.post({ type: 'effect:toast', text: reasonFor(error) });
    }
  }

  /**
   * Starts a queued note: creates its Session in the Note's Room and hands the Session to the
   * kiro-cli runner. Returns true when the note started, and false when the Rule of 4 refused
   * it. A refused note stays where it is. The check is skipped for an Overdrive note or when
   * `force` is set.
   */
  private startNote(note: Note, options: { force?: boolean } = {}): boolean {
    if (!options.force && !note.overdrive) {
      const working = this.sessions.filter((session) => isStillWorking(session.state)).length;
      if (working + 1 > this.config().maxFocusSlots) {
        this.adapter.post({
          type: 'effect:toast',
          text: 'The studio is full. Queue this note and it will start when a seat frees.',
        });
        return false;
      }
    }

    const session = this.createSession(note.roomId, note.prompt, 'kiro-cli');
    let handle: RunnerHandle;
    try {
      handle = this.adapter.startRunner(session, note, this.hooksFor(session.id));
    } catch (error) {
      this.removeSession(session.id);
      throw error;
    }
    this.handles.set(session.id, handle);
    note.state = 'started';
    note.sessionId = session.id;
    return true;
  }

  /** Starts the oldest queued note of a Room. The notes list is in creation order, so the first match is the oldest. */
  private startNextQueued(roomId: string): void {
    const next = this.notes.find((note) => note.roomId === roomId && note.state === 'queued');
    if (next !== undefined) {
      this.startNote(next);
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

  /** Removes a Session and cancels its runner. */
  private removeSession(sessionId: string): void {
    this.sessions = this.sessions.filter((session) => session.id !== sessionId);
    this.handles.get(sessionId)?.cancel();
    this.handles.delete(sessionId);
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

  // ---- 3.5 Persistence. Only Game_State, Focus_Stats and Preferences are saved, each under a
  // versioned key. Saved data is merged over the defaults, field by field.

  /** Reads the saved data and merges it over the defaults. Missing or bad data gives the defaults. */
  private loadSaved(): void {
    this.games = gamesOf(this.adapter.load(KEYS.games));
    this.prefs = mergeDefaults(DEFAULT_PREFERENCES, this.adapter.load(KEYS.prefs));
    const rawStats = this.adapter.load(KEYS.stats);
    this.stats = {
      ...mergeDefaults(emptyStats(this.adapter.now()), rawStats),
      completedByRoom: countsOf(isPlainObject(rawStats) ? rawStats.completedByRoom : undefined),
    };
  }

  private saveGames(): void {
    this.adapter.save(KEYS.games, this.games);
  }

  private saveStats(): void {
    this.adapter.save(KEYS.stats, this.stats);
  }

  private savePrefs(): void {
    this.adapter.save(KEYS.prefs, this.prefs);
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
    const current = Object.prototype.hasOwnProperty.call(this.games, game) ? this.games[game] : {};
    this.games = { ...this.games, [game]: { ...current, ...patch } };
    this.saveGames();
  }

  /** Sets the reduced-motion preference. */
  private setPrefs(reducedMotion: unknown): void {
    if (typeof reducedMotion !== 'boolean') {
      throw new UserError('That setting is not valid.');
    }
    this.prefs = { ...this.prefs, reducedMotion };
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
    const demoIndex = this.demoCount + 1;
    const session = this.createSession(roomId, 'Demo agent', 'demo');
    let handle: RunnerHandle;
    try {
      handle = startDemo(session, this.hooksFor(session.id), {
        demoIndex,
        setTimer: (fn, ms) => this.adapter.setTimer(fn, ms),
      });
    } catch (error) {
      this.removeSession(session.id);
      throw error;
    }
    this.demoCount = demoIndex;
    this.handles.set(session.id, handle);
  }

  /** Forwards the user's answer to the session's runner. Only a session waiting for an answer accepts one. */
  private answerApproval(sessionId: unknown, allow: unknown): void {
    if (typeof allow !== 'boolean') {
      throw new UserError('That answer is not valid.');
    }
    const session = this.sessions.find((candidate) => candidate.id === sessionId);
    const handle = typeof sessionId === 'string' ? this.handles.get(sessionId) : undefined;
    if (session === undefined || handle === undefined || session.state !== 'waiting-approval') {
      throw new UserError('That agent is not waiting for an answer.');
    }
    handle.answer(allow);
  }

  // ---- 3.2 Sessions. The protocol has no session message, so this code is not reached from
  // dispatch(). The note and demo paths (3.3, 3.4, 4.2) call createSession and hooksFor.

  /** Adds a Session in the spawning state. A null roomId keeps it without a Room. */
  private createSession(roomId: string | null, task: string, runner: Runner): Session {
    this.sessionCount += 1;
    const session: Session = {
      id: `session-${this.sessionCount}`,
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
   * The hooks a runner uses to report on one session. Each call that changes a session emits a
   * snapshot. A call for a session that no longer exists changes nothing.
   */
  private hooksFor(sessionId: string): RunnerHooks {
    const change = (apply: (session: Session) => void): void => {
      const session = this.sessions.find((candidate) => candidate.id === sessionId);
      if (session === undefined) {
        return;
      }
      apply(session);
      this.emit();
    };
    return {
      setState: (state, statusLine) => change((session) => this.setState(session, state, statusLine)),
      log: (line) => change((session) => this.pushLog(session, line)),
      touch: (file) => change((session) => this.touchFile(session, file)),
      diff: (file, added, removed) => change((session) => {
        session.diff[file] = { added, removed };
      }),
      askApproval: (command) => change((session) => {
        session.pendingApproval = { command };
        session.state = 'waiting-approval';
      }),
      finish: () => change((session) => this.setState(session, 'done')),
    };
  }

  /** Sets the state, and the status line when one is given. Leaving approval clears the pending command. */
  private setState(session: Session, state: SessionState, statusLine?: string): void {
    session.state = state;
    if (statusLine !== undefined) {
      session.statusLine = statusLine;
    }
    if (state !== 'waiting-approval') {
      delete session.pendingApproval;
    }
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
