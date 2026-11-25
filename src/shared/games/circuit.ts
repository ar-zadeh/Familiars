import { CIRCUIT_BOARD_SOURCES, type CircuitBoardSource } from './circuitData';

/** Game logic for Lantern Circuit. Pure: no vscode, DOM or React imports. */

export type CircuitKind = 'P' | 'B' | 'S' | 'L' | 'T' | 'X' | '.';
/** 0 North, 1 East, 2 South, 3 West. */
export type Dir = 0 | 1 | 2 | 3;

interface CircuitTile {
  kind: CircuitKind;
  solutionRot: number;
  startRot: number;
  locked: boolean;
}

export interface CircuitBoard {
  id: string;
  title: string;
  size: number;
  hint: string;
  /** Row-major, size*size tiles. */
  tiles: CircuitTile[];
}

/** Ports of each tile kind at rotation 0. */
const BASE_PORTS: Readonly<Record<CircuitKind, readonly Dir[]>> = {
  '.': [],
  S: [0, 2],
  L: [0, 1],
  T: [0, 1, 2],
  X: [0, 1, 2, 3],
  P: [1],
  B: [3],
};

const CELL_RE = /^([PBSLTX])([0-3])\/([0-3])(\*?)$/;

const STEP: Readonly<Record<Dir, readonly [number, number]>> = {
  0: [-1, 0],
  1: [0, 1],
  2: [1, 0],
  3: [0, -1],
};

function parseCell(cell: string): CircuitTile {
  if (cell === '.') {
    return { kind: '.', solutionRot: 0, startRot: 0, locked: true };
  }
  const m = CELL_RE.exec(cell);
  if (!m) throw new Error(`Bad circuit cell: ${cell}`);
  const kind = m[1] as CircuitKind;
  const solutionRot = Number(m[2]);
  const pinned = kind === 'P' || kind === 'B';
  return {
    kind,
    solutionRot,
    // Sources and lamps always start at their solution rotation.
    startRot: pinned ? solutionRot : Number(m[3]),
    locked: m[4] === '*' || pinned,
  };
}

function parseBoard(src: CircuitBoardSource): CircuitBoard {
  const rows = src.cells.split('|').map((row) => row.trim().split(/\s+/));
  if (rows.length !== src.size || rows.some((row) => row.length !== src.size)) {
    throw new Error(`Circuit board ${src.id} is not ${src.size}x${src.size}`);
  }
  return {
    id: src.id,
    title: src.title,
    size: src.size,
    hint: src.hint,
    tiles: rows.flat().map(parseCell),
  };
}

export const CIRCUIT_BOARDS: readonly CircuitBoard[] = CIRCUIT_BOARD_SOURCES.map(parseBoard);

export function boardById(id: string): CircuitBoard | undefined {
  return CIRCUIT_BOARDS.find((b) => b.id === id);
}

/** Each base port direction d maps to (d + rot) % 4. */
export function portsOf(kind: CircuitKind, rot: number): Dir[] {
  return BASE_PORTS[kind].map((d) => ((d + rot) % 4) as Dir);
}

/** Start rotations of a board, one per tile. */
export function startRotations(board: CircuitBoard): number[] {
  return board.tiles.map((tile) => tile.startRot);
}

/**
 * Breadth-first power spread from every source. A powered tile with a port toward a
 * neighbour powers that neighbour when the neighbour's ports include (dir + 2) % 4.
 * Returns one flag per tile, row-major.
 */
export function powered(board: CircuitBoard, rots: readonly number[]): boolean[] {
  const { size, tiles } = board;
  const lit: boolean[] = new Array<boolean>(tiles.length).fill(false);
  const queue: number[] = [];
  tiles.forEach((tile, i) => {
    if (tile.kind === 'P') {
      lit[i] = true;
      queue.push(i);
    }
  });
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    const row = Math.floor(i / size);
    const col = i % size;
    for (const dir of portsOf(tiles[i].kind, rots[i])) {
      const [dr, dc] = STEP[dir];
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const j = r * size + c;
      if (lit[j]) continue;
      const back = ((dir + 2) % 4) as Dir;
      if (!portsOf(tiles[j].kind, rots[j]).includes(back)) continue;
      lit[j] = true;
      queue.push(j);
    }
  }
  return lit;
}

export function lampCount(board: CircuitBoard): number {
  return board.tiles.filter((tile) => tile.kind === 'B').length;
}

export function poweredLamps(board: CircuitBoard, power: readonly boolean[]): number {
  return board.tiles.reduce((n, tile, i) => (tile.kind === 'B' && power[i] ? n + 1 : n), 0);
}

/** Every lamp is powered, whatever the rotations are the board started with. */
export function isSolved(board: CircuitBoard, rots: readonly number[]): boolean {
  return poweredLamps(board, powered(board, rots)) === lampCount(board);
}

/**
 * Rotates one unlocked non-empty tile one quarter turn clockwise.
 * Returns a new array. A locked or out-of-range tile leaves the rotations unchanged.
 */
export function rotateTile(board: CircuitBoard, rots: readonly number[], index: number): number[] {
  const out = rots.slice();
  const tile = board.tiles[index];
  if (!tile || tile.locked) return out;
  out[index] = (out[index] + 1) % 4;
  return out;
}

export function shelfLabel(litIds: readonly string[]): string {
  return `House blueprints (${litIds.length}/${CIRCUIT_BOARDS.length} lit)`;
}
