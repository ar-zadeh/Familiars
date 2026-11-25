// Arcane Match. A table of face-down cards, each pair a charm. Turn two cards to find a matching
// pair. A miss shows both for 820 ms, then turns them back. A click during that wait turns them back
// at once. Nothing is timed for the player, and no score counts against them. When every pair is
// found, the table is cleared and the banner shows the turns taken.

import { useEffect, useRef } from 'react';
import {
  CHARMS,
  DEFAULT_SEED,
  MISMATCH_MS,
  buildDeck,
  charmOf,
  flip,
  isCleared,
  settleLoaded,
  type CardState,
  type Counters,
  type TableSize,
} from '../../shared/games/match';
import { CharmIcon } from './charmArt';
import type { GameProps } from './types';
import { useSaved } from './useSaved';

export const MATCH_DEFAULTS: Record<string, unknown> = {
  size: 12,
  seed: DEFAULT_SEED,
  cards: [],
  pairsFound: 0,
  turnsTaken: 0,
  boardsCompleted: 0,
};

const SIZES: ReadonlyArray<{ size: TableSize; label: string }> = [
  { size: 12, label: '4×3 cozy' },
  { size: 16, label: '4×4 full' },
];

interface Slice extends Counters {
  size: TableSize;
  seed: number;
  cards: CardState[];
}

function toCard(value: unknown): CardState {
  return value === 1 ? 1 : value === 2 ? 2 : 0;
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Reads the saved slice. An unknown size is 12 cards, and a cards array of the wrong length is all face down. */
function readSlice(raw: Record<string, unknown>): Slice {
  const size: TableSize = raw.size === 16 ? 16 : 12;
  const seed = typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? Math.trunc(raw.seed) : DEFAULT_SEED;
  const cards: CardState[] =
    Array.isArray(raw.cards) && raw.cards.length === size
      ? raw.cards.map(toCard)
      : new Array<CardState>(size).fill(0);
  return {
    size,
    seed,
    cards,
    pairsFound: count(raw.pairsFound),
    turnsTaken: count(raw.turnsTaken),
    boardsCompleted: count(raw.boardsCompleted),
  };
}

export function ArcaneMatch({ state, patch, frozen }: GameProps) {
  const { current, save } = useSaved(state, patch);
  /** The pending 820 ms timeout, and the two slots it will turn face down. */
  const timer = useRef<number | null>(null);
  const waiting = useRef<[number, number] | null>(null);

  const cancelTimer = (): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  /**
   * The cards the player sees. During a mismatch wait the saved cards are shown as they are.
   * Otherwise a mismatch left from before a reload is drawn face down.
   */
  const shownCards = (slice: Slice, deck: readonly string[]): CardState[] =>
    waiting.current !== null ? slice.cards : settleLoaded(deck, slice.cards);

  /** The timeout ends: the mismatched pair turns face down and is saved. */
  const onWaitEnd = (): void => {
    timer.current = null;
    const pair = waiting.current;
    waiting.current = null;
    if (pair === null) return;
    const cards = readSlice(current()).cards.slice();
    for (const slot of pair) {
      if (cards[slot] === 1) cards[slot] = 0;
    }
    save({ cards });
  };

  /** Ends a wait early, for a freeze or a hide. The pair turns face down at once and is saved. */
  const settleWait = (): void => {
    cancelTimer();
    if (waiting.current === null) return;
    waiting.current = null;
    const slice = readSlice(current());
    save({ cards: settleLoaded(buildDeck(slice.size, slice.seed), slice.cards) });
  };

  const settleRef = useRef(settleWait);
  settleRef.current = settleWait;

  // Freezing and hiding end a wait at once. Closing or unmounting only cancels the timeout, and a
  // mismatch left in the saved state is drawn face down the next time the game loads.
  useEffect(() => {
    if (frozen) settleRef.current();
  }, [frozen]);

  useEffect(() => {
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') settleRef.current();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      cancelTimer();
      waiting.current = null;
    };
    // The refs are stable, so this listener is set up once.
  }, []);

  /** One click on a face-down card. Face-up and matched cards change nothing and keep the wait. */
  const onCard = (index: number): void => {
    if (frozen) return;
    const slice = readSlice(current());
    const deck = buildDeck(slice.size, slice.seed);
    const cards = shownCards(slice, deck);
    if (cards[index] !== 0) return;

    cancelTimer();
    waiting.current = null;
    const result = flip(deck, cards, index, slice);
    if (result.mismatch !== null) {
      waiting.current = result.mismatch;
      timer.current = window.setTimeout(onWaitEnd, MISMATCH_MS);
    }
    save({
      cards: result.cards,
      turnsTaken: result.turnsTaken,
      pairsFound: result.pairsFound,
      boardsCompleted: result.boardsCompleted,
    });
  };

  /** A new table. The seed is the clock, and boardsCompleted is kept. */
  const deal = (size: TableSize): void => {
    if (frozen) return;
    cancelTimer();
    waiting.current = null;
    save({ size, seed: Date.now(), cards: [], pairsFound: 0, turnsTaken: 0 });
  };

  const slice = readSlice(current());
  const deck = buildDeck(slice.size, slice.seed);
  const cards = shownCards(slice, deck);
  const cleared = isCleared(cards);

  return (
    <div className="match">
      <header className="game-title-block">
        <h3 className="game-title">Arcane Match</h3>
        <p className="game-lede">Turn two cards to find a matching pair. A miss turns back calmly, and nothing is timed.</p>
      </header>

      <div className="match-tools" role="group" aria-label="Table size">
        {SIZES.map((option) => (
          <button
            key={option.size}
            type="button"
            className={`tool${slice.size === option.size ? ' tool-picked' : ''}`}
            aria-pressed={slice.size === option.size}
            disabled={frozen}
            onClick={() => deal(option.size)}
          >
            {option.label}
          </button>
        ))}
        <button type="button" className="button-outline" disabled={frozen} onClick={() => deal(slice.size)}>
          Reshuffle
        </button>
      </div>

      {cleared ? (
        <div className="match-banner" role="status">
          <p>{`Table cleared calmly in ${slice.turnsTaken} turns (${slice.boardsCompleted} completed).`}</p>
          <button type="button" className="button-candle" disabled={frozen} onClick={() => deal(slice.size)}>
            Deal fresh table
          </button>
        </div>
      ) : null}

      <div className={`match-board match-board-${slice.size}`}>
        {cards.map((state, index) => {
          if (state === 0) {
            return (
              <button
                key={index}
                type="button"
                className="match-card match-card-down"
                aria-label={`Face-down card ${index + 1}`}
                disabled={frozen}
                onClick={() => onCard(index)}
              >
                <span className="match-star" aria-hidden="true">
                  ✦
                </span>
              </button>
            );
          }
          const charmId = charmOf(deck[index]);
          const charm = CHARMS.find((entry) => entry.id === charmId);
          return (
            <button
              key={index}
              type="button"
              className={`match-card ${state === 2 ? 'match-card-matched' : 'match-card-up'}`}
              aria-label={`${charm?.name ?? charmId}${state === 2 ? ', matched' : ''}`}
              disabled
            >
              <CharmIcon id={charmId} size={34} />
              <span className="match-name">{charm?.name ?? charmId}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
