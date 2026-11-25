import { NONOGRAM_PUZZLES } from './nonogramData';

/** Game logic for Lantern Nonogram. Pure: no vscode, DOM or React imports. */

export interface NonogramPuzzle {
  id: string;
  title: string;
  size: number;
  artifact: string;
  glow: string;
  /** Rows top to bottom, each a string of '0' and '1' of length `size`. */
  rows: readonly string[];
}

/** 0 empty, 1 filled, 2 marked. The grid is size*size, row-major. */
export type NonogramCell = 0 | 1 | 2;
export type NonogramMode = 'fill' | 'mark';

export function puzzleById(id: string): NonogramPuzzle | undefined {
  return NONOGRAM_PUZZLES.find((p) => p.id === id);
}

/** Run lengths of consecutive filled cells, or [0] when the line has none. */
function lineClue(line: readonly number[]): number[] {
  const runs: number[] = [];
  let run = 0;
  for (const value of line) {
    if (value === 1) {
      run++;
    } else if (run > 0) {
      runs.push(run);
      run = 0;
    }
  }
  if (run > 0) runs.push(run);
  return runs.length > 0 ? runs : [0];
}

function rowOf(row: string): number[] {
  return Array.from(row, (ch) => (ch === '1' ? 1 : 0));
}

export function rowClues(rows: readonly string[]): number[][] {
  return rows.map((row) => lineClue(rowOf(row)));
}

export function colClues(rows: readonly string[]): number[][] {
  const size = rows.length;
  const clues: number[][] = [];
  for (let c = 0; c < size; c++) {
    const column = rows.map((row) => (row[c] === '1' ? 1 : 0));
    clues.push(lineClue(column));
  }
  return clues;
}

function sameClue(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** True when the filled cells of the line give exactly `clue`. A marked cell counts as empty. */
function lineMatches(cells: readonly NonogramCell[], clue: readonly number[]): boolean {
  const filled = cells.map((cell) => (cell === 1 ? 1 : 0));
  return sameClue(lineClue(filled), clue);
}

export function rowMatches(grid: readonly NonogramCell[], size: number, rowClues: number[][]): boolean[] {
  const out: boolean[] = [];
  for (let r = 0; r < size; r++) {
    const cells = grid.slice(r * size, r * size + size);
    out.push(lineMatches(cells, rowClues[r]));
  }
  return out;
}

export function colMatches(grid: readonly NonogramCell[], size: number, colClues: number[][]): boolean[] {
  const out: boolean[] = [];
  for (let c = 0; c < size; c++) {
    const cells: NonogramCell[] = [];
    for (let r = 0; r < size; r++) cells.push(grid[r * size + c]);
    out.push(lineMatches(cells, colClues[c]));
  }
  return out;
}

/** Every row and column clue is matched. A grid that differs from the stored rows but fits all clues is solved. */
export function isSolved(grid: readonly NonogramCell[], puzzle: NonogramPuzzle): boolean {
  const size = puzzle.size;
  if (grid.length !== size * size) return false;
  const rowOk = rowMatches(grid, size, rowClues(puzzle.rows));
  const colOk = colMatches(grid, size, colClues(puzzle.rows));
  return rowOk.every(Boolean) && colOk.every(Boolean);
}

export function emptyGrid(size: number): NonogramCell[] {
  return new Array<NonogramCell>(size * size).fill(0);
}

/**
 * Left click. Fill mode: empty to filled, filled to empty, marked to filled.
 * Mark mode: empty to marked, marked to empty, filled stays filled.
 * Returns a new grid. An out-of-range index returns an unchanged copy.
 */
export function clickCell(grid: readonly NonogramCell[], index: number, mode: NonogramMode): NonogramCell[] {
  const out = grid.slice();
  if (index < 0 || index >= out.length) return out;
  const cur = out[index];
  if (mode === 'fill') {
    out[index] = cur === 0 ? 1 : cur === 1 ? 0 : 1;
  } else {
    out[index] = cur === 0 ? 2 : cur === 2 ? 0 : 1;
  }
  return out;
}

/**
 * Right click, in either mode: empty to marked, marked to empty, filled stays filled.
 * Returns a new grid. An out-of-range index returns an unchanged copy.
 */
export function rightClickCell(grid: readonly NonogramCell[], index: number): NonogramCell[] {
  const out = grid.slice();
  if (index < 0 || index >= out.length) return out;
  const cur = out[index];
  if (cur === 0) out[index] = 2;
  else if (cur === 2) out[index] = 0;
  return out;
}

export function shelfLabel(solvedIds: readonly string[]): string {
  return `Lounge shelf (${solvedIds.length}/10 artifacts)`;
}
