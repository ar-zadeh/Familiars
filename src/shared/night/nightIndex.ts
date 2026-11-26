// The Night Workshop's Index_File: its shape, hydration and game ids. Plain TypeScript.

import { LIMITS } from './types';
import type { NightGameStatus } from './types';

export const GAME_ID = /^night-[0-9]{8}-[a-z0-9-]{1,22}(-\d+)?$/;
export const FAILED_ID = /^failed-[0-9]{8}-[0-9]{4}(-\d+)?$/;

export function isGameId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && GAME_ID.test(value);
}

export function isFailedId(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && FAILED_ID.test(value);
}

export interface NightGameRecord {
  id: string;
  title: string;
  blurb: string;
  /** ISO date. */
  created: string;
  status: NightGameStatus;
  /** True after the first play: hides the parcel. */
  opened: boolean;
  /** True until Play, Later, Keep or Discard. */
  cardPending: boolean;
  /** Hex SHA-256; '' for a failed game. */
  manifestHash: string;
  sourceHash: string;
  /** Set when a play was refused. */
  refusal?: string;
  failReason?: string;
}

export interface NightLedgerEntry {
  /** Credits used in that Night, scheduled and manual runs together. */
  credits: number;
  attempts: number;
  lastAttemptAt: number;
  /** A scheduled run started. */
  started: boolean;
  /** Nothing more will be tried tonight. */
  settled: boolean;
}

export interface NightIndex {
  version: 1;
  games: NightGameRecord[];
  /** Keyed by Night_Key. The last 14 nights are kept. */
  nights: Record<string, NightLedgerEntry>;
  runInProgress: { startedAt: number; manual: boolean } | null;
  note: { at: number; text: string } | null;
}

export function emptyIndex(): NightIndex {
  return { version: 1, games: [], nights: {}, runInProgress: null, note: null };
}

export function emptyLedgerEntry(): NightLedgerEntry {
  return { credits: 0, attempts: 0, lastAttemptAt: 0, started: false, settled: false };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

const KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Field by field. Bad data gives the empty index. */
export function hydrateIndex(text: string | undefined): NightIndex {
  if (text === undefined || text === '') {
    return emptyIndex();
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return emptyIndex();
  }
  if (!isObject(raw)) {
    return emptyIndex();
  }
  const games: NightGameRecord[] = [];
  if (Array.isArray(raw.games)) {
    for (const item of raw.games) {
      if (!isObject(item)) continue;
      const status = item.status;
      if (status !== 'new' && status !== 'kept' && status !== 'failed') continue;
      const id = item.id;
      if (status === 'failed' ? !isFailedId(id) : !isGameId(id)) continue;
      if (games.some((g) => g.id === id)) continue;
      const record: NightGameRecord = {
        id: id as string,
        title: str(item.title, LIMITS.title),
        blurb: str(item.blurb, LIMITS.blurb),
        created: str(item.created, 32),
        status,
        opened: item.opened === true,
        cardPending: item.cardPending === true,
        manifestHash: str(item.manifestHash, 64),
        sourceHash: str(item.sourceHash, 64),
      };
      if (typeof item.refusal === 'string' && item.refusal !== '') record.refusal = item.refusal.slice(0, 200);
      if (typeof item.failReason === 'string' && item.failReason !== '') record.failReason = item.failReason.slice(0, 40);
      games.push(record);
      if (games.length >= 40) break;
    }
  }
  const nights: Record<string, NightLedgerEntry> = {};
  if (isObject(raw.nights)) {
    const keys = Object.keys(raw.nights)
      .filter((k) => KEY.test(k))
      .sort()
      .slice(-14);
    for (const key of keys) {
      const e = raw.nights[key];
      if (!isObject(e)) continue;
      nights[key] = {
        credits: num(e.credits),
        attempts: Math.floor(num(e.attempts)),
        lastAttemptAt: num(e.lastAttemptAt),
        started: e.started === true,
        settled: e.settled === true,
      };
    }
  }
  const run = raw.runInProgress;
  const runInProgress =
    isObject(run) && typeof run.startedAt === 'number'
      ? { startedAt: run.startedAt, manual: run.manual === true }
      : null;
  const note =
    isObject(raw.note) && typeof raw.note.text === 'string' && typeof raw.note.at === 'number'
      ? { at: raw.note.at, text: raw.note.text.slice(0, 400) }
      : null;
  return { version: 1, games, nights, runInProgress, note };
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, '0');
}

/** YYYYMMDD of the local date of `now`. */
export function dateStamp(now: number): string {
  const d = new Date(now);
  return `${pad(d.getFullYear(), 4)}${pad(d.getMonth() + 1, 2)}${pad(d.getDate(), 2)}`;
}

/** YYYY-MM-DD of the local date of `now`. */
export function isoDate(now: number): string {
  const s = dateStamp(now);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

export function slugOf(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 22)
    .replace(/-+$/g, '');
  return slug === '' ? 'game' : slug;
}

/** `night-<YYYYMMDD>-<slug>`, with a `-2` to `-99` suffix when the id exists. */
export function buildGameId(now: number, title: string, taken: ReadonlySet<string>): string {
  const base = `night-${dateStamp(now)}-${slugOf(title)}`;
  if (!taken.has(base)) {
    return base;
  }
  for (let n = 2; n <= 99; n += 1) {
    const id = `${base}-${n}`;
    if (!taken.has(id)) {
      return id;
    }
  }
  return `${base}-99`;
}

/** `failed-<YYYYMMDD>-<HHMM>`, with a numeric suffix when taken. */
export function buildFailedId(now: number, taken: ReadonlySet<string>): string {
  const d = new Date(now);
  const base = `failed-${dateStamp(now)}-${pad(d.getHours(), 2)}${pad(d.getMinutes(), 2)}`;
  if (!taken.has(base)) {
    return base;
  }
  for (let n = 2; n <= 99; n += 1) {
    if (!taken.has(`${base}-${n}`)) {
      return `${base}-${n}`;
    }
  }
  return `${base}-99`;
}