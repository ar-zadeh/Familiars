// Lantern Nonogram. A picture drawn in filled tiles, with number clues for every row and column.
// Left click follows the mode: Fill makes a tile filled, Mark makes it a mark. Right click always
// toggles a mark. A clue turns green while its line matches. When every clue matches, the filled
// tiles glow in the puzzle's colour and the artifact is revealed. The board stays editable after
// that, and no other puzzle starts by itself.

import type { CSSProperties } from 'react';
import { NONOGRAM_PUZZLES } from '../../shared/games/nonogramData';
import {
  clickCell,
  colClues,
  colMatches,
  emptyGrid,
  isSolved,
  puzzleById,
  rightClickCell,
  rowClues,
  rowMatches,
  shelfLabel,
  type NonogramCell,
  type NonogramMode,
  type NonogramPuzzle,
} from '../../shared/games/nonogram';
import { playSound } from '../audio/sounds';
import type { GameProps } from './types';
import { useSaved } from './useSaved';

export const NONOGRAM_DEFAULTS: Record<string, unknown> = {
  puzzleId: 'tiny-ghost',
  grid: [],
  mode: 'fill',
  moves: 0,
  solvedIds: [],
};

interface Slice {
  puzzle: NonogramPuzzle;
  grid: NonogramCell[];
  mode: NonogramMode;
  moves: number;
  solvedIds: string[];
}

function toCell(value: unknown): NonogramCell {
  return value === 1 ? 1 : value === 2 ? 2 : 0;
}

/** Reads the saved slice. An unknown puzzle id is the first puzzle, and a grid of the wrong length is empty. */
function readSlice(raw: Record<string, unknown>): Slice {
  const puzzle = puzzleById(typeof raw.puzzleId === 'string' ? raw.puzzleId : '') ?? NONOGRAM_PUZZLES[0];
  const grid =
    Array.isArray(raw.grid) && raw.grid.length === puzzle.size * puzzle.size
      ? raw.grid.map(toCell)
      : emptyGrid(puzzle.size);
  const moves = typeof raw.moves === 'number' && Number.isFinite(raw.moves) ? Math.max(0, raw.moves) : 0;
  const solvedIds = Array.isArray(raw.solvedIds)
    ? raw.solvedIds.filter((id): id is string => typeof id === 'string')
    : [];
  return { puzzle, grid, mode: raw.mode === 'mark' ? 'mark' : 'fill', moves, solvedIds };
}

function cellLabel(cell: NonogramCell): string {
  if (cell === 1) return 'filled';
  if (cell === 2) return 'marked';
  return 'empty';
}

export function LanternNonogram({ state, patch, frozen }: GameProps) {
  const { current, save } = useSaved(state, patch);
  const view = readSlice(current());
  const { puzzle, grid, mode, solvedIds } = view;
  const size = puzzle.size;

  const rows = rowClues(puzzle.rows);
  const cols = colClues(puzzle.rows);
  const rowOk = rowMatches(grid, size, rows);
  const colOk = colMatches(grid, size, cols);
  const solved = isSolved(grid, puzzle);

  /** One cell, one move. A cell click or a right click is ignored while the curtain is down. */
  const onCell = (index: number, right: boolean): void => {
    if (frozen) return;
    const now = readSlice(current());
    const before = isSolved(now.grid, now.puzzle);
    const next = right ? rightClickCell(now.grid, index) : clickCell(now.grid, index, now.mode);
    const fields: Record<string, unknown> = { grid: next, moves: now.moves + 1 };
    if (isSolved(next, now.puzzle)) {
      if (!before) playSound('chime');
      if (!now.solvedIds.includes(now.puzzle.id)) {
        fields.solvedIds = [...now.solvedIds, now.puzzle.id];
      }
    }
    save(fields);
  };

  const onMode = (next: NonogramMode): void => {
    if (frozen) return;
    if (readSlice(current()).mode === next) return;
    save({ mode: next });
  };

  const onClear = (): void => {
    if (frozen) return;
    save({ grid: emptyGrid(readSlice(current()).puzzle.size) });
  };

  const onPick = (id: string): void => {
    if (frozen) return;
    const now = readSlice(current());
    const picked = puzzleById(id);
    if (!picked || picked.id === now.puzzle.id) return;
    save({ puzzleId: picked.id, grid: emptyGrid(picked.size), moves: 0 });
  };

  const banner = `Revealed artifact: ${puzzle.artifact}! Pick another calm grid whenever you wait next.`;

  return (
    <div className="nonogram">
      <header className="game-title-block">
        <h3 className="game-title">Lantern Nonogram</h3>
        <p className="game-lede">Fill tiles so that every row and column matches its clue. A clue turns green when its line is right.</p>
      </header>

      <div className="nono-controls" role="group" aria-label="Tile mode">
        <button
          type="button"
          className={`tool${mode === 'fill' ? ' tool-picked' : ''}`}
          aria-pressed={mode === 'fill'}
          disabled={frozen}
          onClick={() => onMode('fill')}
        >
          Fill tile
        </button>
        <button
          type="button"
          className={`tool${mode === 'mark' ? ' tool-picked' : ''}`}
          aria-pressed={mode === 'mark'}
          disabled={frozen}
          onClick={() => onMode('mark')}
        >
          Mark × (right-click)
        </button>
        <button type="button" className="button-outline" disabled={frozen} onClick={onClear}>
          Clear
        </button>
      </div>

      {solved ? (
        <p className="nono-banner" role="status">
          {banner}
        </p>
      ) : null}

      <div className="nono-board">
        <table className="nono-table" aria-label={`${puzzle.title}, ${size} by ${size}`}>
          <thead>
            <tr>
              <td className="nono-corner" aria-hidden="true" />
              {cols.map((clue, c) => (
                <th key={c} scope="col" className={`nono-clue nono-clue-col${colOk[c] ? ' nono-clue-ok' : ''}`}>
                  {clue.join(' ')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((clue, r) => (
              <tr key={r}>
                <th scope="row" className={`nono-clue nono-clue-row${rowOk[r] ? ' nono-clue-ok' : ''}`}>
                  {clue.join(' ')}
                </th>
                {Array.from({ length: size }, (_, c) => {
                  const index = r * size + c;
                  const cell = grid[index];
                  const glow = solved && cell === 1;
                  const style = glow ? ({ '--glow': puzzle.glow } as CSSProperties) : undefined;
                  return (
                    <td key={c}>
                      <button
                        type="button"
                        className={`nono-cell nono-cell-${cellLabel(cell)}${glow ? ' nono-glow' : ''}`}
                        style={style}
                        aria-label={`Row ${r + 1}, column ${c + 1}: ${cellLabel(cell)}`}
                        onClick={() => onCell(index, false)}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          onCell(index, true);
                        }}
                      >
                        {cell === 2 ? '×' : null}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="nono-shelf" aria-label="Lounge shelf">
        <h4 className="game-label">{shelfLabel(solvedIds)}</h4>
        <ul className="nono-shelf-list">
          {NONOGRAM_PUZZLES.map((entry) => {
            const picked = entry.id === puzzle.id;
            const done = solvedIds.includes(entry.id);
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  className={`nono-shelf-item${picked ? ' nono-shelf-picked' : ''}`}
                  aria-pressed={picked}
                  disabled={frozen}
                  onClick={() => onPick(entry.id)}
                >
                  {entry.title}, {entry.size}×{entry.size}
                  {done ? <span className="nono-solved"> [Solved]</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
