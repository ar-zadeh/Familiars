/**
 * Abyssal Garden (7th wait-time game): daily treasure hunt state and pure helpers.
 * The 3D dive itself lives in src/webview/games/abyssal/ (WebGL2 port of Abyssal Garden by
 * Maksymilian Dendura, MIT). Everything here is pure so the host, the browser bridge and the
 * tests can share it. Days are the player's LOCAL calendar days.
 */

export type AbyssalQuality = 'low' | 'medium' | 'high';

export interface AbyssalPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface AbyssalState {
  /** Local calendar day (YYYY-MM-DD) that `foundToday` belongs to. */
  day: string;
  /** Ids of today's treasures already found. Ids look like `2026-11-23#4`. */
  foundToday: string[];
  /** Treasures found per local day, e.g. { '2026-11-23': 4 }. Pruned to the last HISTORY_DAYS days. */
  history: Record<string, number>;
  /** Every treasure ever found. */
  totalFound: number;
  /** Detail level of the dive (Low / Medium / High in the original). */
  quality: AbyssalQuality;
  /** Where the diver was when the game was last closed, so a dive resumes in place. */
  pose?: AbyssalPose;
}

/** Treasures hidden in the ocean each day. */
export const ABYSSAL_TREASURES_PER_DAY = 10;
/** Days of history kept for the scoreboard. */
export const ABYSSAL_HISTORY_DAYS = 60;

export interface TreasureKind {
  id: string;
  name: string;
}

/** The five collectible kinds; each day's treasures cycle through them in a seeded order. */
export const ABYSSAL_TREASURE_KINDS: TreasureKind[] = [
  { id: 'pearl', name: 'moon pearl' },
  { id: 'seaglass', name: 'sea-glass lantern' },
  { id: 'key', name: 'brass key' },
  { id: 'shell', name: 'ghost shell' },
  { id: 'coin', name: 'sigil coin' },
];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Local calendar day as YYYY-MM-DD. */
export function localDayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Day key `offset` days before (negative) or after `day`, using local calendar arithmetic. */
export function shiftDayKey(day: string, offset: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return localDayKey(new Date(y, m - 1, d + offset));
}

/** Stable 32-bit seed for a day (FNV-1a over the key), used to place that day's treasures. */
export function dailySeed(day: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < day.length; i++) {
    h ^= day.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function treasureId(day: string, index: number): string {
  return `${day}#${index}`;
}

/** Kind of the `index`-th treasure of `day` (seeded rotation so days differ). */
export function treasureKind(day: string, index: number): TreasureKind {
  const k = ABYSSAL_TREASURE_KINDS.length;
  return ABYSSAL_TREASURE_KINDS[(dailySeed(day) + index) % k];
}

export function createDefaultAbyssalState(today: string = localDayKey()): AbyssalState {
  return { day: today, foundToday: [], history: {}, totalFound: 0, quality: 'medium' };
}

/** Merge a saved (possibly older or partial) state over the defaults. */
export function hydrateAbyssalState(saved?: Partial<AbyssalState>, today: string = localDayKey()): AbyssalState {
  const base = createDefaultAbyssalState(today);
  if (!saved || typeof saved !== 'object') {
    return base;
  }
  const quality: AbyssalQuality = saved.quality === 'low' || saved.quality === 'high' ? saved.quality : 'medium';
  return rollAbyssalDay(
    {
      day: typeof saved.day === 'string' ? saved.day : today,
      foundToday: Array.isArray(saved.foundToday) ? saved.foundToday.filter((id) => typeof id === 'string') : [],
      history: saved.history && typeof saved.history === 'object' ? { ...saved.history } : {},
      totalFound: typeof saved.totalFound === 'number' ? saved.totalFound : 0,
      quality,
      pose: saved.pose,
    },
    today
  );
}

/** Start a new day if the calendar moved on: today's finds reset, history stays. */
export function rollAbyssalDay(state: AbyssalState, today: string = localDayKey()): AbyssalState {
  if (state.day === today) {
    return state;
  }
  return { ...state, day: today, foundToday: [] };
}

function pruneHistory(history: Record<string, number>, today: string): Record<string, number> {
  const oldest = shiftDayKey(today, -(ABYSSAL_HISTORY_DAYS - 1));
  const next: Record<string, number> = {};
  for (const [day, count] of Object.entries(history)) {
    if (day >= oldest && day <= today) {
      next[day] = count;
    }
  }
  return next;
}

/**
 * Record a found treasure. Idempotent: finding the same id twice changes nothing.
 * Ids from another day are ignored (a treasure only counts on its own day).
 */
export function recordTreasureFound(state: AbyssalState, id: string, today: string = localDayKey()): AbyssalState {
  const current = rollAbyssalDay(state, today);
  if (!id.startsWith(`${today}#`) || current.foundToday.includes(id)) {
    return current;
  }
  const history = pruneHistory({ ...current.history, [today]: (current.history[today] ?? 0) + 1 }, today);
  return {
    ...current,
    foundToday: [...current.foundToday, id],
    history,
    totalFound: current.totalFound + 1,
  };
}

export interface ScoreboardDay {
  day: string;
  found: number;
  isToday: boolean;
}

/** The last `count` days, oldest first, including days with nothing found. */
export function scoreboardDays(state: AbyssalState, today: string = localDayKey(), count = 14): ScoreboardDay[] {
  const rows: ScoreboardDay[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const day = shiftDayKey(today, -i);
    rows.push({ day, found: state.history[day] ?? 0, isToday: i === 0 });
  }
  return rows;
}
