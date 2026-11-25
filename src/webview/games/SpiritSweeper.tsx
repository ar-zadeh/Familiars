// Spirit Sweeper. A courtyard of closed cells with ghost wisps hidden among them. Reveal a cell to
// open it. A number counts the wisps next to it, and a cell with no wisp next to it opens its
// neighbours. Right-click places a brass lantern flag on a closed cell. A revealed number whose
// flags match its count opens the rest of its neighbours. The first reveal is always safe: wisps are
// placed only after it. Nothing is timed, and a finished board waits for "Fresh board" or "New board".

import type { CSSProperties, MouseEvent } from 'react';
import {
  SWEEPER_SIZES,
  chord as chordCell,
  firstRevealSeed,
  placeWisps,
  reveal as revealCell,
  toggleFlag,
  wispCounts,
  wispsLeft,
  type RevealOutcome,
  type SweeperCell,
  type SweeperResult,
  type SweeperSize,
} from '../../shared/games/sweeper';
import { BrassFlag, GhostWisp } from './charmArt';
import type { GameProps } from './types';
import { useSaved } from './useSaved';

export const SWEEPER_DEFAULTS: Record<string, unknown> = {
  sizeId: 'cozy',
  wisps: [],
  cells: [],
  mode: 'reveal',
  firstReveal: true,
  result: 'playing',
  boardsWon: 0,
};

/** Appendix D: the colour of each number from 1 to 8. */
const NUMBER_COLOUR: Record<number, string> = {
  1: '#7ee8dc',
  2: '#86efac',
  3: '#fbbf24',
  4: '#c4b5fd',
  5: '#fda4af',
  6: '#7dd3fc',
  7: '#e2e8f0',
  8: '#94a3b8',
};

type SweeperMode = 'reveal' | 'flag';

interface Slice {
  size: SweeperSize;
  wisps: number[];
  cells: SweeperCell[];
  mode: SweeperMode;
  firstReveal: boolean;
  result: SweeperResult;
  boardsWon: number;
}

function toCell(value: unknown): SweeperCell {
  return value === 1 ? 1 : value === 2 ? 2 : 0;
}

/**
 * Reads the saved slice. An unknown size id is the cozy board, and a cells array of the wrong length
 * is an empty board. Wisps are ignored until the first reveal has placed them.
 */
function readSlice(raw: Record<string, unknown>): Slice {
  const size = SWEEPER_SIZES.find((entry) => entry.id === raw.sizeId) ?? SWEEPER_SIZES[0];
  const total = size.cols * size.rows;
  const firstReveal = raw.firstReveal !== false;
  const cells: SweeperCell[] =
    Array.isArray(raw.cells) && raw.cells.length === total
      ? raw.cells.map(toCell)
      : new Array<SweeperCell>(total).fill(0);
  const wisps: number[] =
    firstReveal || !Array.isArray(raw.wisps)
      ? []
      : raw.wisps.filter((w: unknown): w is number => typeof w === 'number' && Number.isInteger(w) && w >= 0 && w < total);
  const result: SweeperResult = raw.result === 'won' ? 'won' : raw.result === 'lost' ? 'lost' : 'playing';
  const boardsWon =
    typeof raw.boardsWon === 'number' && Number.isFinite(raw.boardsWon) ? Math.max(0, Math.floor(raw.boardsWon)) : 0;
  return {
    size,
    wisps,
    cells,
    mode: raw.mode === 'flag' ? 'flag' : 'reveal',
    firstReveal,
    result,
    boardsWon,
  };
}

function cellLabel(row: number, col: number, what: string): string {
  return `Row ${row + 1}, column ${col + 1}: ${what}`;
}

export function SpiritSweeper({ state, patch, frozen }: GameProps) {
  const { current, save } = useSaved(state, patch);
  const view = readSlice(current());
  const { size, wisps, cells, mode, result, boardsWon } = view;

  const mines = new Set<number>(wisps);
  const counts = wispCounts(size, wisps);
  const lost = result === 'lost';
  const won = result === 'won';

  /** Saves the outcome of a reveal or chord, but only when a cell changed. */
  const applyOutcome = (now: Slice, outcome: RevealOutcome, extra: Record<string, unknown>): void => {
    const changed = outcome.cells.some((value, i) => value !== now.cells[i]);
    if (!changed) return;
    save({ ...extra, cells: outcome.cells, result: outcome.result, boardsWon: outcome.boardsWon });
  };

  const revealAt = (now: Slice, index: number): void => {
    const extra: Record<string, unknown> = {};
    let placed = now.wisps;
    if (now.firstReveal) {
      placed = placeWisps(now.size, index, firstRevealSeed(Date.now()));
      extra.wisps = placed;
      extra.firstReveal = false;
    }
    const outcome = revealCell(now.size, placed, now.cells, index, now.boardsWon);
    applyOutcome({ ...now, wisps: placed }, outcome, extra);
  };

  const chordAt = (now: Slice, index: number): void => {
    const outcome = chordCell(now.size, now.wisps, now.cells, index, now.boardsWon);
    applyOutcome(now, outcome, {});
  };

  /**
   * One click or right click on a cell. Every path returns at once while the curtain is down or the
   * board is won or lost. A revealed number chords on either button. A right click, or a left click
   * in Flag mode, toggles a flag on a closed cell. A left click in Reveal mode opens a closed cell.
   */
  const onCell = (index: number, right: boolean): void => {
    if (frozen) return;
    const now = readSlice(current());
    if (now.result !== 'playing') return;
    const cell = now.cells[index];
    if (cell === undefined) return;
    if (cell === 1) {
      chordAt(now, index);
    } else if (now.firstReveal && !right) {
      // A left click on a fresh board always reveals, in either mode. It opens the 3x3 block around the click.
      revealAt(now, index);
    } else if (right || now.mode === 'flag') {
      // No flags before the first reveal.
      if (now.firstReveal) return;
      save({ cells: toggleFlag(now.cells, index) });
    } else if (cell === 0) {
      revealAt(now, index);
    }
  };

  const onMode = (next: SweeperMode): void => {
    if (frozen) return;
    if (readSlice(current()).mode === next) return;
    save({ mode: next });
  };

  /** Deals a closed board of the given size. boardsWon is kept, as it is not named here. */
  const newBoard = (sizeId: string): void => {
    save({ sizeId, wisps: [], cells: [], firstReveal: true, result: 'playing' });
  };

  const onSize = (sizeId: string): void => {
    if (frozen) return;
    if (readSlice(current()).size.id === sizeId) return;
    newBoard(sizeId);
  };

  const onFresh = (): void => {
    if (frozen) return;
    newBoard(readSlice(current()).size.id);
  };

  const left = wispsLeft(size, cells);

  /** Left click and right click for one cell. The context menu is suppressed on every cell. */
  const cellEvents = (index: number) => ({
    onClick: () => onCell(index, false),
    onContextMenu: (event: MouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      onCell(index, true);
    },
  });

  return (
    <div className="sweeper">
      <header className="game-title-block">
        <h3 className="game-title">Spirit Sweeper</h3>
        <p className="game-lede">Open the courtyard without bumping a ghost wisp. The first cell you open is always safe.</p>
      </header>

      <div className="sweep-controls" role="group" aria-label="Board size">
        {SWEEPER_SIZES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            className={`tool${entry.id === size.id ? ' tool-picked' : ''}`}
            aria-pressed={entry.id === size.id}
            disabled={frozen}
            onClick={() => onSize(entry.id)}
          >
            {entry.label}
          </button>
        ))}
        <button type="button" className="button-outline" disabled={frozen} onClick={onFresh}>
          Fresh board
        </button>
      </div>

      <div className="sweep-controls" role="group" aria-label="Click mode">
        <button
          type="button"
          className={`tool${mode === 'reveal' ? ' tool-picked' : ''}`}
          aria-pressed={mode === 'reveal'}
          disabled={frozen}
          onClick={() => onMode('reveal')}
        >
          Reveal
        </button>
        <button
          type="button"
          className={`tool${mode === 'flag' ? ' tool-picked' : ''}`}
          aria-pressed={mode === 'flag'}
          disabled={frozen}
          onClick={() => onMode('flag')}
        >
          Flag (right-click)
        </button>
        <span className="sweep-badge">{`Wisps left: ${left}`}</span>
      </div>

      <p className="sweep-tip">
        Right-click places a brass lantern flag. Clicking a revealed number with matching flags opens its safe neighbours.
      </p>

      {lost ? (
        <div className="sweep-result">
          <p className="sweep-banner" role="status">
            Bumped a sleepy ghost wisp! No rush, try a fresh courtyard whenever you like.
          </p>
          <button type="button" className="button-outline" disabled={frozen} onClick={onFresh}>
            New board
          </button>
        </div>
      ) : null}

      {won ? (
        <p className="sweep-banner" role="status">
          {`Courtyard cleared cleanly! (${boardsWon} boards cleared)`}
        </p>
      ) : null}

      <div className="sweep-board">
        {Array.from({ length: size.rows }, (_, r) => (
          <div className="sweep-row" key={r}>
            {Array.from({ length: size.cols }, (_, c) => {
              const index = r * size.cols + c;
              const cell = cells[index];
              const isWisp = mines.has(index);

              if (cell === 2) {
                return (
                  <button key={c} type="button" className="sweep-cell sweep-cell-flagged" aria-label={cellLabel(r, c, 'flagged')} {...cellEvents(index)}>
                    <BrassFlag />
                  </button>
                );
              }

              if (cell === 1 && isWisp) {
                return (
                  <button key={c} type="button" className="sweep-cell sweep-cell-wisp sweep-cell-hit" aria-label={cellLabel(r, c, 'wisp')} {...cellEvents(index)}>
                    <GhostWisp />
                  </button>
                );
              }

              if (cell === 1) {
                const n = counts[index];
                const style: CSSProperties | undefined = n > 0 ? { color: NUMBER_COLOUR[n] } : undefined;
                return (
                  <button key={c} type="button" className="sweep-cell sweep-cell-revealed" aria-label={cellLabel(r, c, n > 0 ? `revealed ${n}` : 'revealed')} {...cellEvents(index)}>
                    {n > 0 ? (
                      <span className="sweep-number" style={style}>
                        {n}
                      </span>
                    ) : null}
                  </button>
                );
              }

              // A closed cell. After a loss, the closed wisps are shown too.
              const showWisp = lost && isWisp;
              return (
                <button
                  key={c}
                  type="button"
                  className={`sweep-cell sweep-cell-closed${showWisp ? ' sweep-cell-wisp' : ''}`}
                  aria-label={cellLabel(r, c, showWisp ? 'wisp' : 'closed')}
                  {...cellEvents(index)}
                >
                  {showWisp ? <GhostWisp /> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
