import { lcgShuffle } from './lcg';

/**
 * Spirit Sweeper rules (more-lounge-games, Requirements 13 to 15).
 *
 * Every function returns new values and leaves its inputs unchanged. Cells are
 * row-major: index = row * cols + col. Cell state: 0 closed, 1 revealed, 2 flagged.
 */

export interface SweeperSize {
  id: 'cozy' | 'classic';
  label: string;
  cols: number;
  rows: number;
  wisps: number;
}

export const SWEEPER_SIZES: readonly SweeperSize[] = [
  { id: 'cozy', label: 'Cozy 8×8 (10 wisps)', cols: 8, rows: 8, wisps: 10 },
  { id: 'classic', label: 'Classic 10×10 (16 wisps)', cols: 10, rows: 10, wisps: 16 },
];

export type SweeperCell = 0 | 1 | 2;
export type SweeperResult = 'playing' | 'won' | 'lost';

export interface RevealOutcome {
  cells: SweeperCell[];
  result: SweeperResult;
  boardsWon: number;
}

const FALLBACK_SEED = 98765;

interface Board {
  size: SweeperSize;
  total: number;
  /** True for the cells that hold a wisp. */
  mask: boolean[];
  /** Wisp neighbour count for every cell. */
  counts: number[];
}

function inBounds(size: SweeperSize, index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < size.cols * size.rows;
}

/** The first-reveal seed from the clock. Returns 98765 when the seed would be 0. */
export function firstRevealSeed(now: number): number {
  return (Math.floor(now) >>> 0) || FALLBACK_SEED;
}

/** The up to eight cells around `index`, clipped at the board edges, in row-major order. */
function neighbours(size: SweeperSize, index: number): number[] {
  if (!inBounds(size, index)) return [];
  const r = Math.floor(index / size.cols);
  const c = index % size.cols;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nc < 0 || nr >= size.rows || nc >= size.cols) continue;
      out.push(nr * size.cols + nc);
    }
  }
  return out;
}

function analyse(size: SweeperSize, wisps: readonly number[]): Board {
  const total = size.cols * size.rows;
  const mask = new Array<boolean>(total).fill(false);
  for (const w of wisps) {
    if (inBounds(size, w)) mask[w] = true;
  }
  const counts = Array.from({ length: total }, (_, i) =>
    neighbours(size, i).filter((n) => mask[n]).length,
  );
  return { size, total, mask, counts };
}

/** The wisp neighbour count of every cell. */
export function wispCounts(size: SweeperSize, wisps: readonly number[]): number[] {
  return analyse(size, wisps).counts;
}

/**
 * Places the wisps on the first reveal. The 3×3 block around `first` (clipped at the
 * edges) is left out, so the first cell has no wisp neighbour. Returns sorted indexes.
 */
export function placeWisps(size: SweeperSize, first: number, seed: number): number[] {
  if (!inBounds(size, first)) return [];
  const fr = Math.floor(first / size.cols);
  const fc = first % size.cols;
  const outside: number[] = [];
  for (let i = 0; i < size.cols * size.rows; i++) {
    const r = Math.floor(i / size.cols);
    const c = i % size.cols;
    if (Math.abs(r - fr) <= 1 && Math.abs(c - fc) <= 1) continue;
    outside.push(i);
  }
  return lcgShuffle(outside, seed)
    .slice(0, size.wisps)
    .sort((a, b) => a - b);
}

/** Won when every cell without a wisp is revealed. Lost when a wisp cell is revealed. */
function resultOf(board: Board, cells: readonly SweeperCell[]): SweeperResult {
  let allSafeOpen = true;
  for (let i = 0; i < board.total; i++) {
    if (board.mask[i]) {
      if (cells[i] === 1) return 'lost';
    } else if (cells[i] !== 1) {
      allSafeOpen = false;
    }
  }
  return allSafeOpen ? 'won' : 'playing';
}

function unchanged(board: Board, cells: readonly SweeperCell[], boardsWon: number): RevealOutcome {
  return { cells: cells.slice() as SweeperCell[], result: resultOf(board, cells), boardsWon };
}

/** On a win, every wisp cell becomes a flag and the board count goes up by one. */
function settle(board: Board, cells: SweeperCell[], boardsWon: number): RevealOutcome {
  const result = resultOf(board, cells);
  if (result !== 'won') return { cells, result, boardsWon };
  const flagged = cells.map((v, i) => (board.mask[i] ? 2 : v)) as SweeperCell[];
  return { cells: flagged, result, boardsWon: boardsWon + 1 };
}

/**
 * Reveals the closed cells in `starts`, and flood-fills from every zero cell reached.
 * Flagged cells stay closed. Stops at the first wisp, which is revealed.
 */
function openFrom(board: Board, cells: readonly SweeperCell[], starts: readonly number[]): SweeperCell[] {
  const work = cells.slice() as SweeperCell[];
  const queue: number[] = [];
  for (const start of starts) {
    if (work[start] !== 0) continue;
    work[start] = 1;
    if (board.mask[start]) break;
    queue.push(start);
    let c: number | undefined;
    while ((c = queue.pop()) !== undefined) {
      if (board.counts[c] !== 0) continue;
      for (const n of neighbours(board.size, c)) {
        if (work[n] === 0) {
          work[n] = 1;
          queue.push(n);
        }
      }
    }
  }
  return work;
}

/**
 * Reveals one closed cell. A flagged or revealed cell, or any cell on a board that is
 * already won or lost, changes nothing. A zero cell flood-fills its neighbours.
 */
export function reveal(
  size: SweeperSize,
  wisps: readonly number[],
  cells: readonly SweeperCell[],
  index: number,
  boardsWon: number,
): RevealOutcome {
  const board = analyse(size, wisps);
  if (!inBounds(size, index) || cells[index] !== 0 || resultOf(board, cells) !== 'playing') {
    return unchanged(board, cells, boardsWon);
  }
  return settle(board, openFrom(board, cells, [index]), boardsWon);
}

/** Toggles a flag on a closed cell or removes one. A revealed cell is unchanged. */
export function toggleFlag(cells: readonly SweeperCell[], index: number): SweeperCell[] {
  const out = cells.slice() as SweeperCell[];
  if (!Number.isInteger(index) || index < 0 || index >= cells.length) return out;
  if (cells[index] === 0) out[index] = 2;
  else if (cells[index] === 2) out[index] = 0;
  return out;
}

/**
 * On a revealed number whose flagged neighbours equal that number, reveals the other
 * closed neighbours. A wisp among them loses the board, as a direct reveal does.
 */
export function chord(
  size: SweeperSize,
  wisps: readonly number[],
  cells: readonly SweeperCell[],
  index: number,
  boardsWon: number,
): RevealOutcome {
  const board = analyse(size, wisps);
  if (
    !inBounds(size, index) ||
    cells[index] !== 1 ||
    board.mask[index] ||
    resultOf(board, cells) !== 'playing'
  ) {
    return unchanged(board, cells, boardsWon);
  }
  const adjacent = neighbours(size, index);
  const flagged = adjacent.filter((n) => cells[n] === 2).length;
  if (flagged !== board.counts[index]) return unchanged(board, cells, boardsWon);
  const closed = adjacent.filter((n) => cells[n] === 0);
  return settle(board, openFrom(board, cells, closed), boardsWon);
}

/** Wisps not yet matched by a flag: the wisp count minus the number of flags. */
export function wispsLeft(size: SweeperSize, cells: readonly SweeperCell[]): number {
  return size.wisps - cells.filter((c) => c === 2).length;
}
