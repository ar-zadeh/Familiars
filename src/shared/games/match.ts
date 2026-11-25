import { lcgShuffle } from './lcg';
import { MATCH_CHARM_DATA } from './matchData';

export interface Charm {
  id: string;
  name: string;
  color: string;
}

/** The eight charms of Appendix C, in order. */
export const CHARMS: readonly Charm[] = MATCH_CHARM_DATA;

export type TableSize = 12 | 16;

export const DEFAULT_SEED = 4201;

/** How long a mismatched pair stays face up, in milliseconds. */
export const MISMATCH_MS = 820;

/** Card state per slot: 0 face down, 1 face up (waiting or mismatched), 2 matched. */
export type CardState = 0 | 1 | 2;

export interface Counters {
  turnsTaken: number;
  pairsFound: number;
  boardsCompleted: number;
}

interface FlipResult extends Counters {
  cards: CardState[];
  /** The two slots of a mismatched pair that is showing, or null. Two face-up cards mean a mismatch. */
  mismatch: [number, number] | null;
  cleared: boolean;
}

/**
 * Builds the shuffled deck. The first six charms make 12 cards and all eight make 16.
 * Each charm pushes `<id>_a_<seed>` then `<id>_b_<seed>`, then the deck is shuffled with the seed.
 */
export function buildDeck(size: TableSize, seed: number): string[] {
  const cards: string[] = [];
  for (const charm of CHARMS.slice(0, size / 2)) {
    cards.push(`${charm.id}_a_${seed}`, `${charm.id}_b_${seed}`);
  }
  return lcgShuffle(cards, seed);
}

/** The charm id of a card id, for example `key_b_4201` gives `key`. */
export function charmOf(cardId: string): string {
  return cardId.split('_')[0];
}

function faceUpSlots(cards: readonly CardState[]): number[] {
  const slots: number[] = [];
  cards.forEach((state, i) => {
    if (state === 1) slots.push(i);
  });
  return slots;
}

/**
 * One click on slot `index`. A face-up or matched card changes nothing.
 * When a mismatched pair is showing, a face-down click turns that pair face down at once and
 * starts a new turn with the clicked card face up. When one card is waiting, a face-down click
 * makes the second card, which counts one turn and is checked for a pair.
 */
export function flip(
  deck: readonly string[],
  cards: readonly CardState[],
  index: number,
  counters: Counters,
): FlipResult {
  const next = cards.slice();
  const waiting = faceUpSlots(next);
  const result = (
    counted: Counters,
    mismatch: [number, number] | null,
    cleared = false,
  ): FlipResult => ({ ...counted, cards: next, mismatch, cleared });

  if (!Number.isInteger(index) || index < 0 || index >= next.length || next[index] !== 0) {
    // Face-up and matched cards change nothing. A pending mismatch stays pending.
    return result(counters, waiting.length === 2 ? [waiting[0], waiting[1]] : null);
  }

  if (waiting.length === 2) {
    // A pending mismatch resolves at once, and the clicked card starts a new turn.
    next[waiting[0]] = 0;
    next[waiting[1]] = 0;
    next[index] = 1;
    return result(counters, null);
  }

  next[index] = 1;
  if (waiting.length === 0) {
    return result(counters, null);
  }

  // The clicked card is the second card of the turn.
  const first = waiting[0];
  const turns = counters.turnsTaken + 1;
  if (charmOf(deck[first]) === charmOf(deck[index])) {
    next[first] = 2;
    next[index] = 2;
    const cleared = isCleared(next);
    return result(
      {
        turnsTaken: turns,
        pairsFound: counters.pairsFound + 1,
        boardsCompleted: cleared ? counters.boardsCompleted + 1 : counters.boardsCompleted,
      },
      null,
      cleared,
    );
  }
  return result({ ...counters, turnsTaken: turns }, [first, index]);
}

/**
 * Loaded saved state: a mismatched pair (two face-up cards that are not a pair) turns face down,
 * so no timeout is needed after a reload. A single waiting card stays face up.
 */
export function settleLoaded(deck: readonly string[], cards: readonly CardState[]): CardState[] {
  const next = cards.slice();
  const waiting = faceUpSlots(next);
  if (waiting.length === 2 && charmOf(deck[waiting[0]]) !== charmOf(deck[waiting[1]])) {
    next[waiting[0]] = 0;
    next[waiting[1]] = 0;
  }
  return next;
}

/** True when the table has at least one card and every card is matched. */
export function isCleared(cards: readonly CardState[]): boolean {
  return cards.length > 0 && cards.every((state) => state === 2);
}
