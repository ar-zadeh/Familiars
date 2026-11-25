// Lantern Circuit. A small grid of brass pipes, one source and some lamps. Click a pipe to turn it a
// quarter turn clockwise. Light spreads from the source along connected ports, and a lamp lights when
// the light reaches it. When every lamp is lit, the board is solved and joins the lit blueprints. The
// board stays editable after that, and no other board starts by itself.

import type { CSSProperties } from 'react';
import {
  boardById,
  CIRCUIT_BOARDS,
  isSolved,
  lampCount,
  poweredLamps,
  powered,
  portsOf,
  rotateTile,
  shelfLabel,
  startRotations,
  type CircuitBoard,
  type CircuitKind,
  type Dir,
} from '../../shared/games/circuit';
import { playSound } from '../audio/sounds';
import type { GameProps } from './types';
import { useSaved } from './useSaved';

export const CIRCUIT_DEFAULTS: Record<string, unknown> = {
  boardId: 'hallway-sconce',
  rots: [],
  litIds: [],
};

const TILE = 48;
const CENTRE = TILE / 2;
const LAMP_RADIUS = 9;
const SOURCE_RADIUS = 8;

/** Where each port's arm ends, on the edge of the tile. Directions are 0 N, 1 E, 2 S, 3 W. */
const ARM_END: Record<Dir, readonly [number, number]> = {
  0: [CENTRE, 0],
  1: [TILE, CENTRE],
  2: [CENTRE, TILE],
  3: [0, CENTRE],
};

const KIND_NAME: Record<CircuitKind, string> = {
  P: 'source',
  B: 'lamp',
  S: 'pipe',
  L: 'pipe',
  T: 'pipe',
  X: 'pipe',
  '.': 'empty',
};

interface Slice {
  board: CircuitBoard;
  rots: number[];
  litIds: string[];
}

function isRot(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 3;
}

/**
 * Reads the saved slice. An unknown board id is the first board. Rotations of the wrong length, or
 * with a value outside 0 to 3, are the board's start rotations.
 */
function readSlice(raw: Record<string, unknown>): Slice {
  const board = boardById(typeof raw.boardId === 'string' ? raw.boardId : '') ?? CIRCUIT_BOARDS[0];
  const valid = Array.isArray(raw.rots) && raw.rots.length === board.tiles.length && raw.rots.every(isRot);
  const rots = valid ? (raw.rots as number[]).slice() : startRotations(board);
  const litIds = Array.isArray(raw.litIds)
    ? raw.litIds.filter((id): id is string => typeof id === 'string')
    : [];
  return { board, rots, litIds };
}

/** One tile as an SVG: its arms from the centre, and a source or lamp disc where it has one. */
function TileArt({ kind, rot, lit }: { kind: CircuitKind; rot: number; lit: boolean }) {
  const arms = portsOf(kind, rot);
  const armClass = lit ? 'circuit-arm circuit-arm-lit' : 'circuit-arm';
  return (
    <svg width={TILE} height={TILE} viewBox={`0 0 ${TILE} ${TILE}`} aria-hidden="true" focusable="false">
      <rect className="circuit-face" x="0.5" y="0.5" width={TILE - 1} height={TILE - 1} />
      {arms.map((dir) => {
        const [x2, y2] = ARM_END[dir];
        return (
          <g key={dir}>
            <line className={armClass} x1={CENTRE} y1={CENTRE} x2={x2} y2={y2} />
            {lit ? <line className="circuit-arm-core" x1={CENTRE} y1={CENTRE} x2={x2} y2={y2} /> : null}
          </g>
        );
      })}
      {kind === 'P' ? <circle className="circuit-source" cx={CENTRE} cy={CENTRE} r={SOURCE_RADIUS} /> : null}
      {kind === 'B' ? (
        <circle
          className={lit ? 'circuit-lamp circuit-lamp-lit' : 'circuit-lamp'}
          cx={CENTRE}
          cy={CENTRE}
          r={LAMP_RADIUS}
        />
      ) : null}
    </svg>
  );
}

export function LanternCircuit({ state, patch, frozen }: GameProps) {
  const { current, save } = useSaved(state, patch);
  const { board, rots, litIds } = readSlice(current());
  const power = powered(board, rots);
  const lamps = lampCount(board);
  const lit = poweredLamps(board, power);
  const solved = isSolved(board, rots);

  /** One quarter turn on an unlocked pipe. Locked and empty tiles change nothing. */
  const onTile = (index: number): void => {
    if (frozen) return;
    const now = readSlice(current());
    const tile = now.board.tiles[index];
    if (!tile || tile.locked) return;

    const next = rotateTile(now.board, now.rots, index);
    const wasSolved = isSolved(now.board, now.rots);
    const nowSolved = isSolved(now.board, next);
    if (nowSolved && !wasSolved) {
      playSound('chime');
    } else {
      playSound(powered(now.board, next)[index] ? 'brass-click-high' : 'brass-click');
    }

    const fields: Record<string, unknown> = { rots: next };
    if (nowSolved && !now.litIds.includes(now.board.id)) {
      fields.litIds = [...now.litIds, now.board.id];
    }
    save(fields);
  };

  const onReset = (): void => {
    if (frozen) return;
    save({ rots: startRotations(readSlice(current()).board) });
  };

  const onPick = (id: string): void => {
    if (frozen) return;
    const now = readSlice(current());
    const picked = boardById(id);
    if (!picked || picked.id === now.board.id) return;
    save({ boardId: picked.id, rots: startRotations(picked) });
  };

  return (
    <div className="circuit">
      <header className="game-title-block">
        <h3 className="game-title">Lantern Circuit</h3>
        <p className="game-lede">Turn the brass pipes so that the source lights every lamp.</p>
      </header>

      <div className="circuit-controls">
        <p className="circuit-hint">{board.hint}</p>
        <p className="circuit-badge">
          Lamps {lit}/{lamps}
        </p>
        <button type="button" className="button-outline" disabled={frozen} onClick={onReset}>
          Reset
        </button>
      </div>

      {solved ? (
        <p className="circuit-banner" role="status">
          All lanterns illuminated! Choose another blueprint whenever you wait next.
        </p>
      ) : null}

      <div
        className="circuit-grid"
        role="group"
        aria-label={`${board.title}, ${board.size} by ${board.size}`}
        style={{ '--cols': board.size } as CSSProperties}
      >
        {board.tiles.map((tile, index) => {
          const row = Math.floor(index / board.size) + 1;
          const col = (index % board.size) + 1;
          const isLit = power[index];
          const name = KIND_NAME[tile.kind];
          const flags = [tile.locked ? 'locked' : '', isLit ? 'powered' : ''].filter(Boolean).join(', ');
          return (
            <button
              key={index}
              type="button"
              className={`circuit-tile${tile.locked ? ' circuit-tile-locked' : ''}${isLit ? ' circuit-tile-powered' : ''}`}
              aria-label={`Row ${row}, column ${col}: ${name}${flags ? `, ${flags}` : ''}`}
              onClick={() => onTile(index)}
            >
              <TileArt kind={tile.kind} rot={rots[index]} lit={isLit} />
            </button>
          );
        })}
      </div>

      <section className="circuit-shelf" aria-label="Blueprint shelf">
        <h4 className="game-label">{shelfLabel(litIds)}</h4>
        <ul className="circuit-shelf-list">
          {CIRCUIT_BOARDS.map((entry) => {
            const picked = entry.id === board.id;
            const done = litIds.includes(entry.id);
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  className={`circuit-shelf-item${picked ? ' circuit-shelf-picked' : ''}`}
                  aria-pressed={picked}
                  disabled={frozen}
                  onClick={() => onPick(entry.id)}
                >
                  {entry.title}
                  {done ? <span className="circuit-lit"> [Lit]</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
