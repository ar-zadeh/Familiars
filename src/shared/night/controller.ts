// The NightController: all Night Workshop state, the schedule, consent, the run and the shelf actions.
// It lives inside the StudioCore and never touches vscode, a file or a process: everything goes through
// NightPorts (the core) and NightHost (the extension or the browser preview). Plain TypeScript.

import { GAME_API_DOC, SAMPLE_MANIFEST, SAMPLE_SOURCE } from 'night-assets';
import type { CrewHooks } from '../crewRun';
import type { HostToWebview, WebviewToHost } from '../protocol';
import type { Crew, ModelInfo } from '../types';
import { cleanModelId } from '../models';
import { emptyLedgerEntry, hydrateIndex, isFailedId, isGameId } from './nightIndex';
import type { NightGameRecord, NightIndex, NightLedgerEntry } from './nightIndex';
import { CreditMeter, startNightRun } from './nightRun';
import type { NightHost, NightOutcome } from './nightRun';
import {
  builtinGamesDoc,
  failureNote,
  makeWorkshopCrew,
  nightGamesDoc,
  NOTHING_NEW_NOTE,
} from './prompts';
import { nightKeyOf, scheduleDue } from './schedule';
import { sha256 } from './sha256';
import { parseManifest } from './staticCheck';
import { LIMITS, NIGHT_ROLES, SAMPLE_TITLE, emptyNightSnapshot, hourText, resolveNightSettings } from './types';
import type { NightGameInfo, NightRole, NightSettings, NightSnapshot, NightState } from './types';

export const NIGHT_CONSENT_KEY = 'kiroFamiliars.v1.nightConsent';

export type NightMessage = Extract<
  WebviewToHost,
  {
    type:
      | 'night:switch'
      | 'night:settings'
      | 'night:consent'
      | 'night:run-now'
      | 'night:play'
      | 'night:keep'
      | 'night:discard'
      | 'night:notes'
      | 'night:card-later';
  }
>;

export interface ConsentRecord {
  version: 1;
  at: number;
  cap: number;
  models: Record<NightRole, string>;
}

/** What the controller needs from the StudioCore, and nothing else. */
export interface NightPorts {
  /** The adapter's Night host. Undefined when the host has none: the Night Workshop is then off for good. */
  host: NightHost | undefined;
  loadGlobal(key: string): unknown;
  saveGlobal(key: string, value: unknown): void;
  now(): number;
  setTimer(fn: () => void, ms: number): () => void;
  /** Kiro CLI is installed and logged in, from the core's own engine check. */
  kiroReady(): boolean;
  maxSlots(): number;
  /** Sessions that hold a focus slot. */
  workingCount(): number;
  models(): ModelInfo[];
  crews: { all(): Crew[]; set(next: Crew[]): void };
  /** Creates the Night session in the Rookery and returns its hooks. `stop` is called when the user stops it. */
  openSession(a: { task: string; demo: boolean; crew: Crew; stop: () => void }): { sessionId: string; hooks: CrewHooks };
  endSession(sessionId: string, how: 'shipped' | 'failed' | 'cancelled', line: string): void;
  removeGameSlice(id: string): void;
  toast(text: string): void;
  emit(): void;
  post(message: HostToWebview): void;
  /** Runs async work and ends it with a snapshot. */
  run(work: () => Promise<void>): void;
  /** Throws the core's UserError. */
  refuse(message: string): never;
}

interface Active {
  cancel(reason: 'turned-off' | 'stopped'): void;
  sessionId: string;
  manual: boolean;
  key: string;
}

function ids(games: readonly NightGameRecord[], failed: boolean): Set<string> {
  return new Set(games.filter((g) => (g.status === 'failed') === failed).map((g) => g.id));
}

function cutNote(text: string): string {
  return text.length > LIMITS.noteBytes ? `${text.slice(0, LIMITS.noteBytes)}\n\n(cut here)` : text;
}

export class NightController {
  private index: NightIndex = hydrateIndex(undefined);
  private consent: ConsentRecord | undefined;
  private consentOpen = false;
  private active: Active | undefined;
  private stoppedReason = '';
  private checking = new Set<string>();
  private tickCancel: (() => void) | undefined;
  private unsubscribe: (() => void) | undefined;
  private chain: Promise<void> = Promise.resolve();
  private disposed = false;
  private loaded = false;

  constructor(private readonly ports: NightPorts) {}

  private get host(): NightHost | undefined {
    return this.ports.host;
  }

  private settings(): NightSettings {
    return this.host === undefined ? resolveNightSettings(undefined) : resolveNightSettings(this.host.settings());
  }

  // ---- Start-up ---------------------------------------------------------------------------------

  async init(): Promise<void> {
    const host = this.host;
    if (host === undefined) {
      this.loaded = true;
      return;
    }
    let text: string | undefined;
    try {
      text = await host.store.readIndex();
    } catch {
      text = undefined;
    }
    this.index = hydrateIndex(text);
    if (text !== undefined && text.trim() !== '') {
      let parses = true;
      try {
        JSON.parse(text);
      } catch {
        parses = false;
      }
      if (!parses) {
        this.note("The night workshop's list was unreadable, so it started a new one.");
      }
    }
    if (this.index.runInProgress !== null) {
      this.index.runInProgress = null;
      this.note(failureNote('kiro-closed'));
      this.persist();
    }
    this.consent = this.readConsent(this.ports.loadGlobal(NIGHT_CONSENT_KEY));
    this.unsubscribe = host.onSettingsChanged(() => this.ports.run(async () => this.onSettings()));
    this.loaded = true;
    this.ensureCrew();
    this.arm();
    this.ports.emit();
  }

  dispose(): void {
    this.disposed = true;
    this.tickCancel?.();
    this.tickCancel = undefined;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.active?.cancel('turned-off');
  }

  private readConsent(raw: unknown): ConsentRecord | undefined {
    if (typeof raw !== 'object' || raw === null) return undefined;
    const r = raw as Record<string, unknown>;
    if (r.version !== 1 || typeof r.at !== 'number' || typeof r.cap !== 'number') return undefined;
    const models = typeof r.models === 'object' && r.models !== null ? (r.models as Record<string, unknown>) : {};
    const out = {} as Record<NightRole, string>;
    for (const role of NIGHT_ROLES) {
      const id = cleanModelId(models[role]);
      if (id === '') return undefined;
      out[role] = id;
    }
    return { version: 1, at: r.at, cap: r.cap, models: out };
  }

  /** valid: the record covers the current cap and models. stale: a record exists but not for these. */
  private consentStatus(s: NightSettings): 'valid' | 'missing' | 'stale' {
    const c = this.consent;
    if (c === undefined) return 'missing';
    if (s.creditCap > c.cap) return 'stale';
    for (const role of NIGHT_ROLES) {
      if (s.models[role] !== c.models[role]) return 'stale';
    }
    return 'valid';
  }

  private live(): boolean {
    const s = this.settings();
    return this.host !== undefined && s.enabled && this.consentStatus(s) === 'valid';
  }

  /** True for a game that is on the shelf (not a failed one). */
  hasGame(id: string): boolean {
    return this.index.games.some((g) => g.id === id && g.status !== 'failed');
  }

  /** The enabled setting, for the core's Retire rule. */
  enabled(): boolean {
    return this.settings().enabled;
  }

  // ---- The snapshot -----------------------------------------------------------------------------

  snapshot(): NightSnapshot {
    const host = this.host;
    if (host === undefined) {
      return emptyNightSnapshot();
    }
    const s = this.settings();
    const consent = this.consentStatus(s);
    const key = nightKeyOf(this.ports.now(), s.hour);
    const entry = this.index.nights[key];
    let state: NightState;
    if (!s.enabled) state = 'off';
    else if (consent !== 'valid') state = 'needs-consent';
    else if (this.active !== undefined) state = 'at-work';
    else if (this.stoppedReason !== '') state = 'stopped';
    else state = 'asleep';
    const games: NightGameInfo[] = this.index.games.map((g) => ({
      id: g.id,
      title: g.title,
      blurb: g.blurb,
      created: g.created,
      status: g.status,
      changed: g.refusal !== undefined,
    }));
    const parcels = this.index.games.filter((g) => g.status === 'new' && !g.opened).slice(0, 3).map((g) => g.id);
    const cardGame = this.index.games.find((g) => g.status === 'new' && g.cardPending);
    return {
      settings: s,
      consent,
      consentOpen: this.consentOpen,
      state,
      stoppedReason: state === 'stopped' ? this.stoppedReason : '',
      hourLabel: hourText(s.hour),
      usedCredits: Math.round((entry?.credits ?? 0) * 1000) / 1000,
      note: this.index.note,
      games,
      checking: [...this.checking],
      parcels,
      parcelCard: cardGame === undefined ? null : { id: cardGame.id, title: cardGame.title },
      demo: host.demo,
    };
  }

  // ---- Messages ---------------------------------------------------------------------------------

  handle(message: NightMessage): void {
    const host = this.host;
    if (host === undefined) {
      this.ports.refuse('The Night Workshop is not available here.');
    }
    switch (message.type) {
      case 'night:switch':
        if (message.on) {
          if (!this.live()) this.consentOpen = true;
        } else {
          this.ports.run(() => this.turnOff());
        }
        this.ports.emit();
        return;
      case 'night:consent':
        this.ports.run(() => this.answerConsent(message.accept === true));
        return;
      case 'night:settings':
        this.ports.run(() => this.changeSettings(message));
        return;
      case 'night:run-now':
        this.tryStart('manual');
        return;
      case 'night:play':
        this.ports.run(() => this.play(message.id));
        return;
      case 'night:keep':
        this.keep(message.id);
        return;
      case 'night:discard':
        this.ports.run(() => this.discard(message.id));
        return;
      case 'night:notes':
        this.ports.run(() => this.sendNotes(message.id));
        return;
      case 'night:card-later': {
        const g = this.find(message.id);
        if (g !== undefined) {
          g.cardPending = false;
          this.persist();
        }
        this.ports.emit();
        return;
      }
    }
  }

  private find(id: unknown): NightGameRecord | undefined {
    return typeof id === 'string' ? this.index.games.find((g) => g.id === id) : undefined;
  }

  private async turnOff(): Promise<void> {
    this.tickCancel?.();
    this.tickCancel = undefined;
    this.consentOpen = false;
    this.stoppedReason = '';
    this.active?.cancel('turned-off');
    await this.host?.writeSetting('enabled', false);
  }

  private async answerConsent(accept: boolean): Promise<void> {
    const host = this.host;
    if (host === undefined) return;
    this.consentOpen = false;
    if (!accept) {
      if (host.settings().enabled) {
        await host.writeSetting('enabled', false);
      }
      return;
    }
    const s = this.settings();
    this.consent = { version: 1, at: this.ports.now(), cap: s.creditCap, models: { ...s.models } };
    this.ports.saveGlobal(NIGHT_CONSENT_KEY, this.consent);
    await host.writeSetting('enabled', true);
    this.ensureCrew();
    this.arm();
  }

  private async changeSettings(message: Extract<NightMessage, { type: 'night:settings' }>): Promise<void> {
    const host = this.host;
    if (host === undefined) return;
    const before = this.settings();
    if (message.hour !== undefined) {
      if (!Number.isInteger(message.hour) || message.hour < 0 || message.hour > 23) {
        this.ports.refuse('Pick an hour from 0 to 23.');
      }
      await host.writeSetting('hour', message.hour);
    }
    if (message.creditCap !== undefined) {
      const cap = message.creditCap;
      if (typeof cap !== 'number' || !Number.isFinite(cap) || cap < 1 || cap > 50) {
        this.ports.refuse('Pick a credit cap from 1 to 50.');
      }
      await host.writeSetting('creditCap', Math.round(cap * 100) / 100);
    }
    if (message.models !== undefined) {
      for (const role of NIGHT_ROLES) {
        const raw = message.models[role];
        if (raw === undefined) continue;
        const id = cleanModelId(raw);
        if (id === '') this.ports.refuse('That is not a model id.');
        await host.writeSetting(`models.${role}`, id);
      }
    }
    const after = this.settings();
    const wider =
      after.creditCap > before.creditCap || NIGHT_ROLES.some((r) => after.models[r] !== before.models[r]);
    if (after.enabled && wider && this.consentStatus(after) !== 'valid') {
      this.consentOpen = true;
    }
    this.arm();
  }

  /** Settings changed outside the card (settings.json or the settings UI). */
  private onSettings(): void {
    if (this.disposed) return;
    const s = this.settings();
    if (!s.enabled) {
      this.active?.cancel('turned-off');
      this.tickCancel?.();
      this.tickCancel = undefined;
      return;
    }
    this.ensureCrew();
    this.arm();
  }

  private ensureCrew(): void {
    if (!this.live()) return;
    const crews = this.ports.crews.all();
    if (crews.some((c) => c.night === true)) return;
    this.ports.crews.set([...crews, makeWorkshopCrew('crew-night')]);
  }

  // ---- The schedule -----------------------------------------------------------------------------

  private arm(): void {
    this.tickCancel?.();
    this.tickCancel = undefined;
    const host = this.host;
    if (this.disposed || host === undefined || !host.scheduleEnabled || !this.live()) return;
    this.tickCancel = this.ports.setTimer(() => {
      this.tickCancel = undefined;
      this.ports.run(async () => {
        this.tick();
        this.arm();
      });
    }, LIMITS.tickMs);
  }

  private ledger(key: string): NightLedgerEntry {
    let e = this.index.nights[key];
    if (e === undefined) {
      e = emptyLedgerEntry();
      this.index.nights[key] = e;
      const keys = Object.keys(this.index.nights).sort();
      for (const old of keys.slice(0, Math.max(0, keys.length - 14))) {
        delete this.index.nights[old];
      }
    }
    return e;
  }

  private tick(): void {
    if (!this.live()) return;
    const s = this.settings();
    const now = this.ports.now();
    const key = nightKeyOf(now, s.hour);
    const due = scheduleDue({ now, hour: s.hour, entry: this.index.nights[key] });
    if (due === 'no') return;
    const entry = this.ledger(key);
    if (due === 'expired') {
      entry.settled = true;
      this.note(failureNote('slots-busy'));
      this.persist();
      return;
    }
    entry.attempts += 1;
    entry.lastAttemptAt = now;
    const gate = this.gate();
    if (gate === undefined && this.host?.demo === true && this.index.games.some((g) => g.title === SAMPLE_TITLE && g.status !== 'failed')) {
      entry.settled = true;
      this.note(NOTHING_NEW_NOTE);
    } else if (gate === undefined) {
      this.start(false);
    } else if (gate.settles) {
      entry.settled = true;
      this.note(gate.text);
    }
    this.persist();
  }

  // ---- Starting a run ---------------------------------------------------------------------------

  private gate(): { text: string; settles: boolean } | undefined {
    const host = this.host;
    const s = this.settings();
    if (host === undefined || !s.enabled) return { text: 'Turn the Night Workshop on first.', settles: true };
    if (this.consentStatus(s) !== 'valid') return { text: 'Accept the consent card first.', settles: true };
    if (this.active !== undefined) return { text: 'The night crew is already at work.', settles: false };
    const entry = this.index.nights[nightKeyOf(this.ports.now(), s.hour)];
    if ((entry?.credits ?? 0) >= s.creditCap) return { text: "Tonight's credit cap is reached.", settles: true };
    if (this.index.games.filter((g) => g.status === 'new').length >= LIMITS.trialMax) {
      return { text: 'Judge your trial games first.', settles: true };
    }
    if (!host.demo && !this.ports.kiroReady()) {
      return { text: 'Kiro CLI is needed to run the Night Workshop.', settles: true };
    }
    if (this.ports.workingCount() >= this.ports.maxSlots()) {
      return { text: 'The studio is full. Wait for a seat to free.', settles: false };
    }
    return undefined;
  }

  private tryStart(kind: 'manual' | 'scheduled'): void {
    const host = this.host;
    if (host === undefined) {
      this.ports.refuse('The Night Workshop is not available here.');
    }
    const gate = this.gate();
    if (gate !== undefined) {
      if (kind === 'manual') this.ports.refuse(gate.text);
      return;
    }
    if (host.demo && this.index.games.some((g) => g.title === SAMPLE_TITLE && g.status !== 'failed')) {
      this.note(NOTHING_NEW_NOTE);
      this.persist();
      this.ports.toast(NOTHING_NEW_NOTE);
      this.ports.emit();
      return;
    }
    this.start(kind === 'manual');
    this.ports.emit();
  }

  private start(manual: boolean): void {
    const host = this.host as NightHost;
    const s = this.settings();
    const now = this.ports.now();
    const key = nightKeyOf(now, s.hour);
    const entry = this.ledger(key);
    if (!manual) entry.started = true;
    this.stoppedReason = '';
    let crew = this.ports.crews.all().find((c) => c.night === true);
    if (crew === undefined) {
      crew = makeWorkshopCrew('crew-night');
      this.ports.crews.set([...this.ports.crews.all(), crew]);
    }
    let cancelRun: (reason: 'turned-off' | 'stopped') => void = () => undefined;
    const { sessionId, hooks } = this.ports.openSession({
      task: 'The Night Workshop at work',
      demo: host.demo,
      crew,
      stop: () => cancelRun('stopped'),
    });
    this.index.runInProgress = { startedAt: now, manual };
    const meter = new CreditMeter(
      entry.credits,
      () => this.settings().creditCap,
      (used) => {
        entry.credits = used;
        this.persist();
        this.ports.emit();
      },
      () => this.ports.now(),
    );
    const rates = this.ports.models();
    const run = startNightRun({
      host,
      hooks,
      crew: structuredClone(crew),
      settings: () => this.settings(),
      credits: meter,
      now: () => this.ports.now(),
      setTimer: (fn, ms) => this.ports.setTimer(fn, ms),
      contextFiles: this.contextFiles(),
      rateOf: (model) => (host.demo ? 0 : (rates.find((m) => m.id === model)?.rate ?? 1)),
      takenGameIds: ids(this.index.games, false),
      takenFailedIds: ids(this.index.games, true),
    });
    cancelRun = run.cancel;
    this.active = { cancel: run.cancel, sessionId, manual, key };
    this.persist();
    void run.done.then((outcome) => this.ports.run(async () => this.finishRun(sessionId, outcome)));
  }

  private contextFiles(): Record<string, string> {
    return {
      'context/game-api.md': GAME_API_DOC,
      'context/builtin-games.md': builtinGamesDoc(),
      'context/night-games.md': nightGamesDoc(this.index.games),
      'context/reference/manifest.json': SAMPLE_MANIFEST,
      'context/reference/game.js': SAMPLE_SOURCE,
    };
  }

  private finishRun(sessionId: string, outcome: NightOutcome): void {
    this.active = undefined;
    this.index.runInProgress = null;
    if (outcome.kind === 'shipped') {
      this.index.games.unshift(outcome.record);
      this.stoppedReason = '';
      this.note(`The night crew made "${outcome.record.title}".`);
      this.ports.endSession(sessionId, 'shipped', `${outcome.record.title} is on the shelf`);
    } else {
      if (outcome.failed !== undefined) {
        this.index.games.push(outcome.failed);
        this.pruneFailed();
      }
      const byUser = outcome.reason === 'turned-off' || outcome.reason === 'stopped';
      this.stoppedReason = byUser ? '' : outcome.detail;
      this.note(outcome.detail);
      this.ports.endSession(sessionId, byUser ? 'cancelled' : 'failed', outcome.detail);
    }
    this.persist();
    this.arm();
  }

  private pruneFailed(): void {
    const failed = this.index.games.filter((g) => g.status === 'failed');
    for (const old of failed.slice(LIMITS.failedMax)) {
      this.index.games = this.index.games.filter((g) => g.id !== old.id);
      void this.host?.store.removeFolder('failed', old.id).catch(() => undefined);
    }
  }

  private note(text: string): void {
    this.index.note = { at: this.ports.now(), text: text.slice(0, 400) };
  }

  private persist(): void {
    const host = this.host;
    if (host === undefined) return;
    const text = JSON.stringify(this.index);
    this.chain = this.chain.then(() => host.store.writeIndex(text)).catch(() => undefined);
  }

  // ---- The shelf --------------------------------------------------------------------------------

  /** Playing a game: the host reads the two files once and uses those bytes to the end. */
  private async play(id: string): Promise<void> {
    const host = this.host;
    const game = this.find(id);
    if (host === undefined || game === undefined || game.status === 'failed' || !isGameId(game.id)) {
      this.ports.refuse('That game is not on the shelf.');
    }
    if (this.checking.has(game.id)) return;
    this.checking.add(game.id);
    this.ports.emit();
    try {
      const manifest = await host.store.readGameFile('game', game.id, 'manifest.json', LIMITS.manifestBytes + 1);
      const source = await host.store.readGameFile('game', game.id, 'game.js', LIMITS.sourceBytes + 1);
      let refusal = '';
      if (manifest === undefined || source === undefined) {
        refusal = 'its files are missing';
      } else if (manifest.oversize || source.oversize) {
        refusal = 'a file is over its size limit';
      } else if (sha256(manifest.text) !== game.manifestHash || sha256(source.text) !== game.sourceHash) {
        refusal = 'it changed since it was checked';
      } else {
        const report = await host.validate({ manifest: manifest.text, source: source.text }, 'full');
        if (!report.ok) {
          const first = report.failures[0];
          refusal = first === undefined ? 'it failed the validator' : `${first.code}: ${first.message}`;
        } else if (!parseManifest(manifest.text).ok) {
          refusal = 'its manifest is not valid';
        }
      }
      if (refusal !== '' || manifest === undefined || source === undefined) {
        game.refusal = refusal;
        this.ports.toast(`${game.title} will not play: ${refusal}.`);
      } else {
        delete game.refusal;
        game.opened = true;
        game.cardPending = false;
        this.ports.post({ type: 'night:game', id: game.id, manifest: manifest.text, source: source.text });
      }
    } finally {
      this.checking.delete(game.id);
      this.persist();
    }
  }

  private keep(id: string): void {
    const game = this.find(id);
    if (game === undefined || game.status !== 'new') {
      this.ports.refuse('Only a new game can be kept.');
    }
    if (this.index.games.filter((g) => g.status === 'kept').length >= LIMITS.keptMax) {
      this.ports.refuse(`The shelf holds ${LIMITS.keptMax} kept games. Discard one first.`);
    }
    game.status = 'kept';
    game.cardPending = false;
    game.opened = true;
    this.persist();
    this.ports.emit();
  }

  private async discard(id: string): Promise<void> {
    const host = this.host;
    const game = this.find(id);
    if (host === undefined || game === undefined) return;
    const kind = game.status === 'failed' ? 'failed' : 'game';
    if (kind === 'game' ? !isGameId(game.id) : !isFailedId(game.id)) return;
    await host.store.removeFolder(kind, game.id).catch(() => undefined);
    this.index.games = this.index.games.filter((g) => g.id !== game.id);
    if (kind === 'game') this.ports.removeGameSlice(game.id);
    this.persist();
  }

  private async sendNotes(id: string): Promise<void> {
    const host = this.host;
    const game = this.find(id);
    if (host === undefined || game === undefined) return;
    const kind = game.status === 'failed' ? 'failed' : 'game';
    const read = async (name: string): Promise<string> => {
      const f = await host.store.readGameFile(kind, game.id, name, LIMITS.noteBytes).catch(() => undefined);
      if (f === undefined) return '';
      return f.oversize ? '(too large to show)' : cutNote(f.text);
    };
    this.ports.post({
      type: 'night:notes',
      id: game.id,
      morning: await read('morning-note.md'),
      design: await read('design.md'),
      report: await read('crew-report.md'),
      validation: kind === 'failed' ? await read('validation-report.txt') : '',
    });
  }
}