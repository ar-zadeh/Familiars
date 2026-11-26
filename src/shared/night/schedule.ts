// The Night Workshop's schedule: which Night a moment belongs to, and what is due. Plain TypeScript.

import type { NightLedgerEntry } from './nightIndex';
import { LIMITS } from './types';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** The local date, as YYYY-MM-DD, of the last `hour`:00 at or before `now`. */
export function nightKeyOf(now: number, hour: number): string {
  const d = new Date(now);
  if (d.getHours() < hour) {
    d.setDate(d.getDate() - 1);
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The local time of `hour`:00 on that date, as a timestamp. */
export function hourStartMs(key: string, hour: number): number {
  const [y, m, d] = key.split('-').map((part) => Number(part));
  return new Date(y as number, (m as number) - 1, d as number, hour, 0, 0, 0).getTime();
}

export type ScheduleDue = 'no' | 'first' | 'retry' | 'expired';

export function scheduleDue(a: {
  now: number;
  hour: number;
  entry: NightLedgerEntry | undefined;
}): ScheduleDue {
  const key = nightKeyOf(a.now, a.hour);
  const start = hourStartMs(key, a.hour);
  const end = start + LIMITS.retryWindowMs;
  const entry = a.entry;
  if (entry !== undefined && (entry.started || entry.settled)) {
    return 'no';
  }
  const attempts = entry?.attempts ?? 0;
  if (a.now >= end) {
    return attempts > 0 ? 'expired' : 'no';
  }
  if (attempts === 0) {
    return a.now < start + LIMITS.hourTickMs ? 'first' : 'no';
  }
  if (a.now - (entry?.lastAttemptAt ?? 0) >= LIMITS.retryEveryMs) {
    return 'retry';
  }
  return 'no';
}