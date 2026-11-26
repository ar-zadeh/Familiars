// The Night Workshop's run orchestrator: Scout, Builder, a validator loop with at most three repair rounds,
// Reviewer, then the ship step. It reports through the existing CrewHooks, so the run is one Session in the
// Rookery. Everything that touches a disk, a process or a setting goes through NightHost. Plain TypeScript.

import { handOffNote, ROLE_INFO } from '../crew';
import type { CrewHooks } from '../crewRun';
import type { ToolKind } from '../status';
import type { Adapter } from '../studioCore';
import type { Crew, CrewStage, StageStatus } from '../types';
import { buildFailedId, buildGameId, isoDate } from './nightIndex';
import type { NightGameRecord } from './nightIndex';
import {
  buildNightReport,
  failureNote,
  morningNote,
  nightMemberPrompt,
  REVIEWER_DROPPED_NOTE,
} from './prompts';
import type { NightFailReason } from './prompts';
import { sha256 } from './sha256';
import { formatReport, parseManifest } from './staticCheck';
import type { CheckReport } from './staticCheck';
import { LIMITS } from './types';
import type { NightRole, NightSettings } from './types';

const STAGE_GAP_MS = 1600;

// ---- The ports ---------------------------------------------------------------------------------------------

export interface NightFile {
  text: string;
  /** True when the file was larger than the cap: `text` is then empty. */
  oversize: boolean;
}

export interface NightStore {
  readIndex(): Promise<string | undefined>;
  /** Atomic: the whole index or nothing. */
  writeIndex(text: string): Promise<void>;
  /** Empties the workbench and writes the context files (name relative to the workbench, with '/'). */
  prepareWorkbench(files: Record<string, string>): Promise<void>;
  readWorkbenchFile(name: string, maxBytes: number): Promise<NightFile | undefined>;
  readGameFile(kind: 'game' | 'failed', id: string, name: string, maxBytes: number): Promise<NightFile | undefined>;
  writeFolder(kind: 'game' | 'failed', id: string, files: Record<string, string>): Promise<void>;
  removeFolder(kind: 'game' | 'failed', id: string): Promise<void>;
}

export interface NightTurnRequest {
  role: NightRole;
  index: number;
  model: string;
  prompt: string;
}

export type NeededYou =
  | { kind: 'permission'; capability: string; resource: string }
  | { kind: 'question'; text: string; options: string[] };

export interface NightTurnSink {
  activity(kind: ToolKind, line: string): void;
  log(line: string): void;
  /** A file the crew wrote, relative to the workbench. */
  touch(file: string): void;
  /** The running credit total of this turn's session. */
  credits(total: number): void;
  finished(result: { finalText: string }): void;
  failed(message: string): void;
  neededYou(what: NeededYou): void;
}

export interface NightTurnHandle {
  cancel(): void;
}

export interface NightHost {
  /** False in the pages demo: no timer ever arms. */
  scheduleEnabled: boolean;
  /** True for a browser host (no kiro-cli). */
  demo: boolean;
  settings(): NightSettings;
  writeSetting(key: 'enabled' | 'hour' | 'creditCap' | `models.${NightRole}`, value: unknown): Promise<void>;
  onSettingsChanged(fn: () => void): () => void;
  store: NightStore;
  startTurn(req: NightTurnRequest, sink: NightTurnSink): NightTurnHandle;
  /** 'full' runs the Static_Check and the Run_Check; 'static' only the Static_Check. */
  validate(files: { manifest: string; source: string }, mode: 'full' | 'static'): Promise<CheckReport>;
}

// ---- Credits -----------------------------------------------------------------------------------------------

export class CreditMeter {
  private turnTotal = 0;
  private added = 0;
  private reported = false;
  private lastNotify = 0;

  constructor(
    private readonly base: number,
    private readonly cap: () => number,
    private readonly onChange: (used: number) => void,
    private readonly now: () => number,
  ) {}

  get used(): number {
    return this.base + this.added;
  }

  startTurn(): void {
    this.turnTotal = 0;
    this.reported = false;
  }

  /** A running total for the turn's session. */
  report(total: number): void {
    if (!Number.isFinite(total) || total < 0) return;
    this.reported = true;
    this.added += Math.max(0, total - this.turnTotal);
    this.turnTotal = total;
    const t = this.now();
    if (t - this.lastNotify >= 1000) {
      this.lastNotify = t;
      this.onChange(this.used);
    }
  }

  /** A turn that reported nothing adds a floor of 0.1 credit times the model's rate (Design D8). */
  endTurn(rate: number): void {
    // A rate of 0 is a demo turn: it uses no credits.
    if (!this.reported && rate !== 0) {
      this.added += 0.1 * (rate > 0 ? rate : 1);
    }
    this.lastNotify = this.now();
    this.onChange(this.used);
  }

  capReached(): boolean {
    return this.used >= this.cap();
  }
}

// ---- The run -----------------------------------------------------------------------------------------------

export interface NightRunArgs {
  host: NightHost;
  hooks: CrewHooks;
  /** A copy taken at the start. */
  crew: Crew;
  settings: () => NightSettings;
  credits: CreditMeter;
  now(): number;
  setTimer: Adapter['setTimer'];
  contextFiles: Record<string, string>;
  /** The credit rate of a model id (1 when unknown). */
  rateOf(model: string): number;
  takenGameIds: ReadonlySet<string>;
  takenFailedIds: ReadonlySet<string>;
}

export type NightOutcome =
  | { kind: 'shipped'; record: NightGameRecord; morning: string }
  | {
      kind: 'failed';
      reason: NightFailReason;
      detail: string;
      /** A failed game that was stored, when the Builder had written files. */
      failed?: NightGameRecord;
    };

export type CancelReason = 'turned-off' | 'stopped';

interface MemberFail {
  reason: NightFailReason;
  detail: string;
  asked?: string;
}
type MemberResult = { ok: true; text: string } | { ok: false; fail: MemberFail };

interface Files {
  manifest?: string;
  source?: string;
  design?: string;
  morning?: string;
  oversize: string[];
}

const STORE_FAILED_FOR: ReadonlySet<NightFailReason> = new Set<NightFailReason>([
  'validator',
  'needed-you',
  'credit-cap',
  'turn-timeout',
  'run-timeout',
  'kiro-failed',
]);

export function startNightRun(args: NightRunArgs): { cancel(reason: CancelReason): void; done: Promise<NightOutcome> } {
  const { host, hooks, crew, credits, setTimer } = args;
  const n = crew.members.length;
  const statuses: StageStatus[] = crew.members.map(() => 'waiting');
  const notes: string[] = crew.members.map(() => '');
  const store = host.store;
  const timers = new Set<() => void>();
  let cancelled: CancelReason | undefined;
  let forceEnd: ((reason: NightFailReason, detail: string) => void) | undefined;
  let currentTurn: NightTurnHandle | undefined;
  let lastValidation = '';
  let wrote = false;
  let current = -1;

  const stages = (): CrewStage[] =>
    crew.members.map((m, i) => ({ name: m.name, role: m.role, status: statuses[i] as StageStatus, note: notes[i] as string }));
  const setStage = (i: number, status: StageStatus, note?: string): void => {
    statuses[i] = status;
    hooks.stage(i, status, note);
  };

  const sleep = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      let cancel: () => void = () => undefined;
      cancel = setTimer(() => {
        timers.delete(cancel);
        resolve();
      }, ms);
      timers.add(cancel);
    });

  const activityLine = (i: number): string => {
    const m = crew.members[i];
    return m === undefined ? '' : `${m.name}: ${ROLE_INFO[m.role].working}`;
  };

  const readFiles = async (): Promise<Files> => {
    const out: Files = { oversize: [] };
    const read = async (name: string, max: number): Promise<string | undefined> => {
      const f = await store.readWorkbenchFile(name, max);
      if (f === undefined) return undefined;
      if (f.oversize) {
        out.oversize.push(name);
        return undefined;
      }
      return f.text;
    };
    out.manifest = await read('manifest.json', LIMITS.manifestBytes);
    out.source = await read('game.js', LIMITS.sourceBytes);
    out.design = await read('design.md', LIMITS.noteBytes);
    out.morning = await read('morning-note.md', LIMITS.noteBytes);
    return out;
  };

  const validateFiles = async (files: Files): Promise<CheckReport> => {
    if (files.oversize.length > 0) {
      return {
        ok: false,
        failures: files.oversize.map((name) => ({ code: 'SIZE', message: `${name} is over its size limit` })),
      };
    }
    if (files.manifest === undefined || files.source === undefined) {
      return {
        ok: false,
        failures: [{ code: 'MISSING', message: 'manifest.json and game.js must both exist in the current folder' }],
      };
    }
    const report = await host.validate({ manifest: files.manifest, source: files.source }, 'full');
    lastValidation = formatReport(report.failures);
    return report;
  };

  // One member turn.
  const runMember = (i: number, extra?: { validation: string; round: number }): Promise<MemberResult> =>
    new Promise((resolve) => {
      const m = crew.members[i];
      if (m === undefined) {
        resolve({ ok: false, fail: { reason: 'kiro-failed', detail: 'no such crew member' } });
        return;
      }
      const role = m.role as NightRole;
      credits.startTurn();
      current = i;
      hooks.current(i);
      setStage(i, 'working');
      hooks.setState('thinking', activityLine(i));
      hooks.log(`${m.name} (${m.role}) starts.`);
      const model = args.settings().models[role];
      hooks.stageModel(i, host.demo ? '' : model);
      let settled = false;
      let lastLine = '';
      const end = (r: MemberResult): void => {
        if (settled) return;
        settled = true;
        cancelTurnTimer();
        forceEnd = undefined;
        currentTurn = undefined;
        resolve(r);
      };
      const turnTimer = setTimer(() => {
        currentTurn?.cancel();
        end({ ok: false, fail: { reason: 'turn-timeout', detail: failureNote('turn-timeout') } });
      }, LIMITS.turnMs);
      timers.add(turnTimer);
      const cancelTurnTimer = (): void => {
        turnTimer();
        timers.delete(turnTimer);
      };
      forceEnd = (reason, detail) => {
        currentTurn?.cancel();
        end({ ok: false, fail: { reason, detail } });
      };
      const prompt = nightMemberPrompt({
        crew,
        index: i,
        notes,
        ...(extra !== undefined ? { validation: extra.validation, round: extra.round } : {}),
      });
      try {
        currentTurn = host.startTurn(
          { role, index: i, model, prompt },
          {
            activity(kind, line) {
              if (settled) return;
              hooks.setState(kind, activityLine(i));
              const text = `${m.name}: ${line}`;
              if (text !== lastLine) {
                lastLine = text;
                hooks.log(text);
              }
            },
            log(line) {
              if (!settled) hooks.log(`${m.name}: ${line}`);
            },
            touch(file) {
              if (settled) return;
              wrote = true;
              hooks.log(`${m.name} wrote ${file}`);
            },
            credits(total) {
              if (settled) return;
              credits.report(total);
              if (credits.capReached()) {
                currentTurn?.cancel();
                end({ ok: false, fail: { reason: 'credit-cap', detail: failureNote('credit-cap', { cap: args.settings().creditCap }) } });
              }
            },
            finished(result) {
              if (settled) return;
              credits.endTurn(args.rateOf(model));
              end({ ok: true, text: result.finalText });
            },
            failed(message) {
              if (settled) return;
              hooks.log(`${m.name}: ${message}`);
              end({ ok: false, fail: { reason: 'kiro-failed', detail: message } });
            },
            neededYou(what) {
              if (settled) return;
              const asked =
                what.kind === 'question'
                  ? `${what.text}${what.options.length > 0 ? ` [${what.options.join(' | ')}]` : ''}`
                  : `${what.capability}: ${what.resource}`;
              end({ ok: false, fail: { reason: 'needed-you', detail: failureNote('needed-you', { asked }), asked } });
            },
          },
        );
      } catch (error) {
        end({ ok: false, fail: { reason: 'kiro-failed', detail: error instanceof Error ? error.message : String(error) } });
      }
    });

  const finishMember = (i: number, text: string): void => {
    const note = handOffNote(text);
    notes[i] = note;
    setStage(i, 'done', note);
  };

  const failRun = async (fail: MemberFail): Promise<NightOutcome> => {
    for (const cancel of timers) cancel();
    timers.clear();
    const byUser = fail.reason === 'turned-off' || fail.reason === 'stopped';
    if (current >= 0 && statuses[current] === 'working') setStage(current, byUser ? 'skipped' : 'snag');
    for (let j = 0; j < n; j++) {
      if (statuses[j] === 'waiting') setStage(j, 'skipped');
    }
    const report = buildNightReport({
      stages: stages(),
      outcome: fail.detail,
      validation: lastValidation,
      ...(fail.asked !== undefined ? { asked: fail.asked } : {}),
    });
    hooks.report(report);
    let failed: NightGameRecord | undefined;
    if (wrote && STORE_FAILED_FOR.has(fail.reason)) {
      try {
        const files = await readFiles();
        const manifest = files.manifest !== undefined ? parseManifest(files.manifest) : undefined;
        const id = buildFailedId(args.now(), args.takenFailedIds);
        const folder: Record<string, string> = {
          'crew-report.md': report,
          'failure.txt': `${fail.reason}\n${fail.detail}\n`,
          'validation-report.txt': lastValidation,
        };
        if (files.manifest !== undefined) folder['manifest.json'] = files.manifest;
        if (files.source !== undefined) folder['game.js'] = files.source;
        if (files.design !== undefined) folder['design.md'] = files.design;
        if (files.morning !== undefined) folder['morning-note.md'] = files.morning;
        await store.writeFolder('failed', id, folder);
        failed = {
          id,
          title: manifest?.ok === true ? manifest.manifest.title : 'Untitled game',
          blurb: manifest?.ok === true ? manifest.manifest.blurb : '',
          created: isoDate(args.now()),
          status: 'failed',
          opened: false,
          cardPending: false,
          manifestHash: '',
          sourceHash: '',
          failReason: fail.reason,
        };
      } catch {
        failed = undefined;
      }
    }
    return { kind: 'failed', reason: fail.reason, detail: fail.detail, ...(failed !== undefined ? { failed } : {}) };
  };

  const run = async (): Promise<NightOutcome> => {
    const total = setTimer(() => forceEnd?.('run-timeout', failureNote('run-timeout')), LIMITS.runMs);
    timers.add(total);
    try {
      try {
        await store.prepareWorkbench(args.contextFiles);
      } catch {
        return await failRun({ reason: 'save-failed', detail: failureNote('save-failed') });
      }
      const gate = async (): Promise<MemberFail | undefined> => {
        if (cancelled !== undefined) return { reason: cancelled, detail: failureNote(cancelled) };
        if (credits.capReached()) {
          return { reason: 'credit-cap', detail: failureNote('credit-cap', { cap: args.settings().creditCap }) };
        }
        return undefined;
      };
      const step = async (i: number, extra?: { validation: string; round: number }): Promise<MemberFail | undefined> => {
        const early = await gate();
        if (early !== undefined) return early;
        const r = await runMember(i, extra);
        if (cancelled !== undefined) return { reason: cancelled, detail: failureNote(cancelled) };
        if (!r.ok) return r.fail;
        finishMember(i, r.text);
        return undefined;
      };

      // Arrival, as for any crew.
      hooks.setState('spawning', 'Summoning the crew');
      await sleep(500);
      hooks.setState('hood-reveal', 'The crows unfold');
      await sleep(500);
      hooks.setState('walking-to-desk', 'Landing at the table');
      await sleep(500);

      let bad = await step(0);
      if (bad !== undefined) return await failRun(bad);
      await sleep(STAGE_GAP_MS);
      bad = await step(1);
      if (bad !== undefined) return await failRun(bad);

      // The validator loop: the extension validates, the Tester fixes what it reports.
      let files = await readFiles();
      let report = await validateFiles(files);
      let round = 0;
      while (!report.ok && round < LIMITS.repairRounds) {
        round += 1;
        hooks.log(`The validator found ${report.failures.length} problem${report.failures.length === 1 ? '' : 's'} (round ${round}).`);
        await sleep(STAGE_GAP_MS);
        bad = await step(2, { validation: formatReport(report.failures), round });
        if (bad !== undefined) return await failRun(bad);
        files = await readFiles();
        report = await validateFiles(files);
      }
      if (!report.ok) {
        return await failRun({ reason: 'validator', detail: failureNote('validator') });
      }
      if (round === 0) {
        setStage(2, 'skipped', 'the validator passed the first time');
      }

      // The copy that the Reviewer cannot change.
      const stash = { manifest: files.manifest as string, source: files.source as string, design: files.design ?? '' };
      await sleep(STAGE_GAP_MS);
      bad = await step(3);
      if (bad !== undefined) return await failRun(bad);

      // Re-validate after the Reviewer; ship its files if they pass, the copy if not.
      const after = await readFiles();
      const afterReport = await validateFiles(after);
      const extra: string[] = [];
      let ship = stash;
      if (afterReport.ok) {
        ship = { manifest: after.manifest as string, source: after.source as string, design: stash.design };
      } else {
        extra.push(REVIEWER_DROPPED_NOTE);
      }
      const morning = morningNote(after.morning ?? '', extra);
      return await shipGame(ship, morning);
    } finally {
      for (const cancel of timers) cancel();
      timers.clear();
    }
  };

  const shipGame = async (
    ship: { manifest: string; source: string; design: string },
    morning: string,
  ): Promise<NightOutcome> => {
    const parsed = parseManifest(ship.manifest);
    if (!parsed.ok) {
      return failRun({ reason: 'validator', detail: failureNote('validator') });
    }
    const id = buildGameId(args.now(), parsed.manifest.title, args.takenGameIds);
    const created = isoDate(args.now());
    const manifestText = `${JSON.stringify({ ...parsed.manifest, id, created }, null, 2)}\n`;
    const finalReport = await host.validate({ manifest: manifestText, source: ship.source }, 'full');
    if (!finalReport.ok) {
      lastValidation = formatReport(finalReport.failures);
      return failRun({ reason: 'validator', detail: failureNote('validator') });
    }
    const crewReport = buildNightReport({
      stages: stages(),
      outcome: `Shipped "${parsed.manifest.title}".`,
    });
    try {
      await store.writeFolder('game', id, {
        'manifest.json': manifestText,
        'game.js': ship.source,
        'design.md': ship.design === '' ? '(The scout wrote no design note.)\n' : ship.design,
        'morning-note.md': morning,
        'crew-report.md': crewReport,
      });
      const back = await store.readGameFile('game', id, 'game.js', LIMITS.sourceBytes + 1);
      const backManifest = await store.readGameFile('game', id, 'manifest.json', LIMITS.manifestBytes + 1);
      if (
        back === undefined ||
        backManifest === undefined ||
        sha256(back.text) !== sha256(ship.source) ||
        sha256(backManifest.text) !== sha256(manifestText)
      ) {
        await store.removeFolder('game', id).catch(() => undefined);
        return failRun({ reason: 'save-failed', detail: failureNote('save-failed') });
      }
    } catch {
      await store.removeFolder('game', id).catch(() => undefined);
      return failRun({ reason: 'save-failed', detail: failureNote('save-failed') });
    }
    hooks.report(crewReport);
    hooks.completed();
    const record: NightGameRecord = {
      id,
      title: parsed.manifest.title,
      blurb: parsed.manifest.blurb,
      created,
      status: 'new',
      opened: false,
      cardPending: true,
      manifestHash: sha256(manifestText),
      sourceHash: sha256(ship.source),
    };
    return { kind: 'shipped', record, morning };
  };

  const done = run().catch(
    (error: unknown): Promise<NightOutcome> =>
      failRun({ reason: 'kiro-failed', detail: error instanceof Error ? error.message : String(error) }),
  );

  return {
    cancel(reason) {
      if (cancelled !== undefined) return;
      cancelled = reason;
      // Sleeps are left to run out (at most 1.6 s): the next gate sees cancelled.
      forceEnd?.(reason, failureNote(reason));
      currentTurn?.cancel();
    },
    done,
  };
}