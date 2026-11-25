// Path finding over the walkable areas: a grid of 8-unit cells, A* with 8 neighbours, then a
// straight-line pass that removes needless turns. Plain TypeScript: no DOM.

import { canStand, slideMove, WORLD_H, WORLD_W, type NavWorld, type Vec } from './geometry';

const CELL = 8;
const COLS = Math.ceil(WORLD_W / CELL);
const ROWS = Math.ceil(WORLD_H / CELL);
const SQRT2 = Math.SQRT2;
/** A cell is open only when a character can stand on all of it with this much room to spare, so routes keep off walls. */
const CLEARANCE = 4;

/** A binary min-heap of cells. Each entry keeps the score it was pushed with, so stale entries are harmless. */
class Heap {
  private readonly cells: number[] = [];
  private readonly scores: number[] = [];

  get size(): number {
    return this.cells.length;
  }

  push(cell: number, score: number): void {
    const { cells, scores } = this;
    cells.push(cell);
    scores.push(score);
    let i = cells.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (scores[parent] <= scores[i]) {
        break;
      }
      [cells[parent], cells[i]] = [cells[i], cells[parent]];
      [scores[parent], scores[i]] = [scores[i], scores[parent]];
      i = parent;
    }
  }

  pop(): number {
    const { cells, scores } = this;
    const top = cells[0];
    const lastCell = cells.pop() as number;
    const lastScore = scores.pop() as number;
    if (cells.length > 0) {
      cells[0] = lastCell;
      scores[0] = lastScore;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < cells.length && scores[l] < scores[smallest]) smallest = l;
        if (r < cells.length && scores[r] < scores[smallest]) smallest = r;
        if (smallest === i) break;
        [cells[smallest], cells[i]] = [cells[i], cells[smallest]];
        [scores[smallest], scores[i]] = [scores[i], scores[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}
export class NavGrid {
  private readonly open = new Uint8Array(COLS * ROWS);

  constructor(private readonly world: NavWorld) {
    for (let row = 0; row < ROWS; row += 1) {
      for (let col = 0; col < COLS; col += 1) {
        if (this.clearAt(col * CELL + CELL / 2, row * CELL + CELL / 2)) {
          this.open[row * COLS + col] = 1;
        }
      }
    }
  }

  /** True when a character can stand at (x, y) and also CLEARANCE away in every direction. */
  private clearAt(x: number, y: number): boolean {
    for (let ix = -1; ix <= 1; ix += 1) {
      for (let iy = -1; iy <= 1; iy += 1) {
        if (!canStand(this.world, x + ix * CLEARANCE, y + iy * CLEARANCE)) return false;
      }
    }
    return true;
  }

  /** Moves by (dx, dy), sliding along walls. */
  slide(from: Vec, dx: number, dy: number): Vec {
    return slideMove(this.world, from, dx, dy);
  }

  private cellOf(p: Vec): number {
    const col = Math.min(COLS - 1, Math.max(0, Math.floor(p.x / CELL)));
    const row = Math.min(ROWS - 1, Math.max(0, Math.floor(p.y / CELL)));
    return row * COLS + col;
  }

  private centreOf(cell: number): Vec {
    return { x: (cell % COLS) * CELL + CELL / 2, y: Math.floor(cell / COLS) * CELL + CELL / 2 };
  }

  /** True when p is on an open cell, with room to spare around it. */
  isOpen(p: Vec): boolean {
    return this.open[this.cellOf(p)] === 1 && canStand(this.world, p.x, p.y);
  }

  /** The walkable point nearest to p, or null when nothing is within about 90 units. */
  nearestWalkable(p: Vec): Vec | null {
    if (this.open[this.cellOf(p)] && canStand(this.world, p.x, p.y)) {
      return { x: p.x, y: p.y };
    }
    const start = this.cellOf(p);
    const c0 = start % COLS;
    const r0 = Math.floor(start / COLS);
    for (let ring = 1; ring <= 11; ring += 1) {
      let best: Vec | null = null;
      let bestDistance = Infinity;
      for (let dr = -ring; dr <= ring; dr += 1) {
        for (let dc = -ring; dc <= ring; dc += 1) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
          const col = c0 + dc;
          const row = r0 + dr;
          if (col < 0 || row < 0 || col >= COLS || row >= ROWS) continue;
          if (!this.open[row * COLS + col]) continue;
          const centre = this.centreOf(row * COLS + col);
          const d = Math.hypot(centre.x - p.x, centre.y - p.y);
          if (d < bestDistance) {
            bestDistance = d;
            best = centre;
          }
        }
      }
      if (best) {
        return best;
      }
    }
    return null;
  }

  /**
   * For a walker that has made no headway: a fresh route to goal from where it stands. A walker
   * that is not on an open cell (against a wall or in a corner) is first moved to the nearest one.
   */
  unstick(pos: Vec, goal: Vec): { pos: Vec; path: Vec[] } {
    const here = this.open[this.cellOf(pos)] ? { x: pos.x, y: pos.y } : (this.nearestWalkable(pos) ?? { x: pos.x, y: pos.y });
    const path = this.findPath(here, goal) ?? [this.nearestWalkable(goal) ?? goal];
    return { pos: here, path };
  }

  /** True when the straight line from a to b crosses only open cells. */
  lineClear(a: Vec, b: Vec): boolean {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(length / 3));
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      if (!this.open[this.cellOf({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })]) {
        return false;
      }
    }
    return true;
  }

  /**
   * A route from `from` to `to`, as points to walk through (the start is not included).
   * Both ends are moved to the nearest walkable point when they are not walkable. Returns null
   * when no route exists.
   */
  findPath(from: Vec, to: Vec): Vec[] | null {
    const start = this.nearestWalkable(from);
    const goal = this.nearestWalkable(to);
    if (!start || !goal) {
      return null;
    }
    if (this.lineClear(start, goal)) {
      return [goal];
    }
    const startCell = this.cellOf(start);
    const goalCell = this.cellOf(goal);
    const cost = new Float32Array(COLS * ROWS).fill(Infinity);
        const came = new Int32Array(COLS * ROWS).fill(-1);
    const heap = new Heap();
    const goalCentre = this.centreOf(goalCell);
    const heuristic = (cell: number): number => {
      const c = this.centreOf(cell);
      const dx = Math.abs(c.x - goalCentre.x);
      const dy = Math.abs(c.y - goalCentre.y);
      return (Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy));
    };
    cost[startCell] = 0;
    heap.push(startCell, heuristic(startCell));

    let found = false;
    while (heap.size > 0) {
      const current = heap.pop();
      if (current === goalCell) {
        found = true;
        break;
      }
      const col = current % COLS;
      const row = Math.floor(current / COLS);
      for (let dr = -1; dr <= 1; dr += 1) {
        for (let dc = -1; dc <= 1; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          const nc = col + dc;
          const nr = row + dr;
          if (nc < 0 || nr < 0 || nc >= COLS || nr >= ROWS) continue;
          const next = nr * COLS + nc;
          if (!this.open[next]) continue;
          // No cutting corners: both side cells of a diagonal step must be open too.
          if (dr !== 0 && dc !== 0 && (!this.open[row * COLS + nc] || !this.open[nr * COLS + col])) continue;
          const step = dr !== 0 && dc !== 0 ? SQRT2 : 1;
          const candidate = cost[current] + step * CELL;
          if (candidate < cost[next]) {
            cost[next] = candidate;
            came[next] = current;
            heap.push(next, candidate + heuristic(next));
          }
        }
      }
    }
    if (!found) {
      return null;
    }

    const cells: Vec[] = [];
    for (let cell = goalCell; cell !== -1; cell = came[cell]) {
      cells.push(this.centreOf(cell));
    }
    cells.reverse();
    cells[0] = start;
    cells[cells.length - 1] = goal;

    // Greedy straight-line pass.
    const route: Vec[] = [];
    let i = 0;
    while (i < cells.length - 1) {
      let j = cells.length - 1;
      while (j > i + 1 && !this.lineClear(cells[i], cells[j])) {
        j -= 1;
      }
      route.push(cells[j]);
      i = j;
    }
    return route;
  }
}
