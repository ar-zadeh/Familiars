// Night Workshop: shared types, limits and settings. Plain TypeScript: no vscode, no DOM, no node: imports.

import { cleanModelId } from '../models';

export type NightRole = 'scout' | 'builder' | 'tester' | 'reviewer';
export const NIGHT_ROLES: readonly NightRole[] = ['scout', 'builder', 'tester', 'reviewer'];

export interface NightSettings {
  enabled: boolean;
  /** Local hour, 0 to 23. */
  hour: number;
  /** Credits a night, 1 to 50. */
  creditCap: number;
  models: Record<NightRole, string>;
}

export const DEFAULT_NIGHT_SETTINGS: NightSettings = {
  enabled: false,
  hour: 2,
  creditCap: 3,
  models: {
    scout: 'claude-haiku-5.5',
    builder: 'claude-sonnet-5.5',
    tester: 'claude-haiku-5.5',
    reviewer: 'claude-haiku-5.5',
  },
};

/** A value outside its range or of the wrong kind gives that setting's default. */
export function resolveNightSettings(raw: Partial<NightSettings> | undefined | null): NightSettings {
  const d = DEFAULT_NIGHT_SETTINGS;
  const r: Partial<NightSettings> = raw !== null && typeof raw === 'object' ? raw : {};
  const hour =
    typeof r.hour === 'number' && Number.isInteger(r.hour) && r.hour >= 0 && r.hour <= 23 ? r.hour : d.hour;
  const creditCap =
    typeof r.creditCap === 'number' && Number.isFinite(r.creditCap) && r.creditCap >= 1 && r.creditCap <= 50
      ? r.creditCap
      : d.creditCap;
  const models = {} as Record<NightRole, string>;
  for (const role of NIGHT_ROLES) {
    const given = r.models !== undefined && r.models !== null ? cleanModelId(r.models[role]) : '';
    models[role] = given !== '' ? given : d.models[role];
  }
  return { enabled: r.enabled === true, hour, creditCap, models };
}

export const LIMITS = {
  manifestBytes: 4096,
  sourceBytes: 153600,
  noteBytes: 61440,
  saveBytes: 16384,
  reportBytes: 4096,
  title: 40,
  blurb: 140,
  designNote: 600,
  morningNote: 1200,
  repairRounds: 3,
  trialMax: 3,
  keptMax: 12,
  failedMax: 10,
  turnMs: 20 * 60_000,
  runMs: 90 * 60_000,
  retryWindowMs: 6 * 3_600_000,
  hourTickMs: 10 * 60_000,
  retryEveryMs: 10 * 60_000,
  tickMs: 60_000,
  frameFps: 30,
  logicalW: 480,
  logicalH: 360,
  maxPixels: 1920 * 1080,
} as const;

/** The id of the Night Workshop tab in the game overlay. */
export const NIGHT_TAB_ID = 'night-workshop';
export const SAMPLE_TITLE = 'Moth Meadow';

export type NightGameStatus = 'new' | 'kept' | 'failed';

export interface NightGameInfo {
  id: string;
  title: string;
  blurb: string;
  /** ISO date. */
  created: string;
  status: NightGameStatus;
  /** A play was refused: the game changed since it was checked. */
  changed: boolean;
}

export type NightState = 'off' | 'needs-consent' | 'asleep' | 'at-work' | 'stopped';

export interface NightSnapshot {
  settings: NightSettings;
  consent: 'valid' | 'missing' | 'stale';
  consentOpen: boolean;
  state: NightState;
  stoppedReason: string;
  /** "02:00", for "Asleep until 02:00". */
  hourLabel: string;
  usedCredits: number;
  note: { at: number; text: string } | null;
  games: NightGameInfo[];
  /** Ids whose seal is being checked. */
  checking: string[];
  /** At most 3 game ids: the newest unopened new games. */
  parcels: string[];
  parcelCard: { id: string; title: string } | null;
  /** The host is a browser host (no kiro-cli). */
  demo: boolean;
}

export function emptyNightSnapshot(): NightSnapshot {
  return {
    settings: resolveNightSettings(undefined),
    consent: 'missing',
    consentOpen: false,
    state: 'off',
    stoppedReason: '',
    hourLabel: '02:00',
    usedCredits: 0,
    note: null,
    games: [],
    checking: [],
    parcels: [],
    parcelCard: null,
    demo: false,
  };
}

export function hourText(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}