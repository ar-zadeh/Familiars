// The house, as numbers: world size, the H-shaped footprint, each room's layout, the atrium and the
// garden. Everything here is in world units (1400 x 860) and is plain data, so it has no DOM.
//
// Room layouts are written once for a wing on the left (door in its east wall) and mirrored for
// the wings on the right. Seats are listed nearest the door first.

import type { Slot } from '../../shared/types';
import { ROOKERY_BLOCKERS, ROOKERY_WALKABLE } from './rookeryGeometry';

export const WORLD_W = 1400;
export const WORLD_H = 860;

export interface Vec {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Facing = 'north' | 'south' | 'east' | 'west';

export const SLOTS: readonly Slot[] = [0, 1, 2, 3];

export function rectContains(r: Rect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export function rectCentre(r: Rect): Vec {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

export function rectUnion(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export function distance(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// ---------------------------------------------------------------------------------------------
// The house
// ---------------------------------------------------------------------------------------------

export const ROOM_W = 440;
export const ROOM_H = 270;
/** Thickness of the side and south walls of a room. */
export const WALL_T = 12;
/** Height of the north wall's face, which the 3/4 view shows. */
export const WALL_FACE = 58;
export const DOOR_H = 60;

export const ROOM_ORIGIN: Record<Slot, Vec> = {
  0: { x: 80, y: 50 },
  1: { x: 880, y: 50 },
  2: { x: 80, y: 320 },
  3: { x: 880, y: 320 },
};

/** The atrium including its walls. */
export const ATRIUM_BOX: Rect = { x: 520, y: 150, w: 360, h: 340 };
export const ATRIUM_FLOOR: Rect = { x: 520, y: 208, w: 360, h: 270 };
/** The little graveyard between the wings, north of the atrium. */
export const COURTYARD: Rect = { x: 520, y: 50, w: 360, h: 100 };
/** Stone flags between the wings, south of the atrium. */
export const FOREYARD: Rect = { x: 520, y: 490, w: 360, h: 100 };
export const FRONT_DOOR: Rect = { x: 640, y: 478, w: 120, h: 12 };
/** The gravel path from the front doors to the gate. */
export const PATH_RECT: Rect = { x: 650, y: 580, w: 100, h: 230 };
export const PATH_CENTRE_X = 700;
export const FENCE_Y = 815;
export const GATE: Rect = { x: 640, y: FENCE_Y - 6, w: 120, h: 14 };

/** Both wings and the atrium together: the house's footprint. */
export const HOUSE_RECT: Rect = { x: 80, y: 50, w: 1240, h: 540 };

export function roomRect(slot: Slot): Rect {
  const o = ROOM_ORIGIN[slot];
  return { x: o.x, y: o.y, w: ROOM_W, h: ROOM_H };
}

// ---------------------------------------------------------------------------------------------
// Room layout
// ---------------------------------------------------------------------------------------------

export interface SeatSpec {
  index: number;
  /** North seats face south, south seats face north. */
  row: 'north' | 'south';
  /** Where the sitter's feet are. */
  pos: Vec;
  /** Where the sitter stands when behind the chair. Outside the table cluster. */
  behind: Vec;
  facing: Facing;
  /** Centre of the laptop deck. */
  laptop: Vec;
  /** Where the desk trinket sits. */
  trinket: Vec;
  /** Centre of the chair seat. */
  chair: Vec;
}

export interface RoomLayout {
  slot: Slot;
  right: boolean;
  top: boolean;
  rect: Rect;
  floor: Rect;
  /** The opening in the wall. */
  doorWall: Rect;
  /** Walkable strip that joins the room floor to the atrium floor. */
  doorGap: Rect;
  /** A point just inside the door. */
  doorway: Vec;
  /** A point just outside the door, in the atrium. */
  doorOutside: Vec;
  table: Rect;
  rug: Rect;
  /** Blocks walking: the table and its chairs. */
  cluster: Rect;
  seats: SeatSpec[];
  standby: Vec[];
  board: Rect;
  boardBlock: Rect;
  boardStand: Vec;
  shelf: Rect;
  shelfStand: Vec;
  apparatus: Rect;
  apparatusBlock: Rect;
  apparatusStand: Vec;
  apparatusFacing: Facing;
  armchair: Rect;
  armchairBlock: Rect;
  sideCandle: Vec;
  windows: Rect[];
  sconces: Vec[];
  candelabras: Vec[];
  /** Top-left of the name plaque, on the north wall. */
  plaque: Vec;
  /** The room's own blockers. */
  blockers: Rect[];
}

const SEAT_X = [301, 247, 193, 139];

function buildRoomLayout(slot: Slot): RoomLayout {
  const o = ROOM_ORIGIN[slot];
  const right = slot === 1 || slot === 3;
  const top = slot < 2;
  const px = (lx: number, w = 0): number => (right ? o.x + ROOM_W - lx - w : o.x + lx);
  const P = (lx: number, ly: number): Vec => ({ x: px(lx), y: o.y + ly });
  const R = (lx: number, ly: number, w: number, h: number): Rect => ({ x: px(lx, w), y: o.y + ly, w, h });

  const doorY = top ? 180 : 80;
  const seats: SeatSpec[] = [];
  SEAT_X.forEach((lx, column) => {
    seats.push({
      index: column * 2,
      row: 'north',
      pos: P(lx, 130),
      behind: P(lx, 86),
      facing: 'south',
      laptop: P(lx, 142),
      trinket: P(lx + 15, 150),
      chair: P(lx, 120),
    });
    seats.push({
      index: column * 2 + 1,
      row: 'south',
      pos: P(lx, 200),
      behind: P(lx, 236),
      facing: 'north',
      laptop: P(lx, 174),
      trinket: P(lx + 15, 168),
      chair: P(lx, 200),
    });
  });

  const board = top ? R(376, 62, 40, 48) : R(376, 178, 40, 48);
  const boardBlock = top ? R(376, 88, 40, 22) : R(376, 204, 40, 22);
  const apparatus = R(22, 96, 56, 92);
  const apparatusBlock = R(22, 94, 58, 96);
  const armchair = R(26, 208, 40, 42);
  const armchairBlock = R(24, 206, 44, 46);
  const cluster = R(104, 94, 232, 132);

  return {
    slot,
    right,
    top,
    rect: roomRect(slot),
    floor: R(WALL_T, WALL_FACE, ROOM_W - 2 * WALL_T, ROOM_H - WALL_FACE - WALL_T),
    doorWall: R(ROOM_W - WALL_T, doorY, WALL_T, DOOR_H),
    doorGap: R(416, doorY, 36, DOOR_H),
    doorway: P(410, doorY + DOOR_H / 2),
    doorOutside: P(454, doorY + DOOR_H / 2),
    table: R(112, 132, 216, 56),
    rug: R(76, 88, 288, 144),
    cluster,
    seats,
    standby: [P(356, 236), P(388, 238)],
    board,
    boardBlock,
    boardStand: top ? P(396, 128) : P(396, 244),
    shelf: R(22, 26, 120, 40),
    shelfStand: P(74, 84),
    apparatus,
    apparatusBlock,
    apparatusStand: P(94, 142),
    apparatusFacing: right ? 'east' : 'west',
    armchair,
    armchairBlock,
    sideCandle: P(78, 238),
    windows: [R(246, 21, 40, 20), R(322, 21, 40, 20)],
    sconces: [P(186, 36), P(304, 36), P(384, 36)],
    candelabras: [P(166, 160), P(274, 160)],
    plaque: P(14, 6),
    blockers: [cluster, boardBlock, apparatusBlock, armchairBlock],
  };
}

const LAYOUTS: Record<Slot, RoomLayout> = {
  0: buildRoomLayout(0),
  1: buildRoomLayout(1),
  2: buildRoomLayout(2),
  3: buildRoomLayout(3),
};

export function roomLayout(slot: Slot): RoomLayout {
  return LAYOUTS[slot];
}

// ---------------------------------------------------------------------------------------------
// Atrium
// ---------------------------------------------------------------------------------------------

export const HEARTH: Rect = { x: 650, y: 152, w: 100, h: 56 };
export const GRAND_CARPET: Rect = { x: 610, y: 280, w: 180, h: 120 };

/** The Spec Grimoire lectern, just inside the front doors. */
export const LECTERN: Vec = { x: 700, y: 450 };
export const LECTERN_BLOCK: Rect = { x: 686, y: 436, w: 28, h: 18 };
/** Where the player stands to use the lectern. */
export const LECTERN_STAND: Vec = { x: 700, y: 428 };

/** The Evening Focus Ledger lectern, across the front hall from the Spec Grimoire. */
export const LEDGER: Vec = { x: 590, y: 450 };
export const LEDGER_BLOCK: Rect = { x: 576, y: 436, w: 28, h: 18 };
/** Where the player stands to use the ledger. */
export const LEDGER_STAND: Vec = { x: 590, y: 428 };

/**
 * The To-do scroll, pinned on the atrium's north wall to the right of the hearth. `x` is the middle
 * of the scroll and `y` the hook it hangs from. Its candle stands on a small bracket to the left,
 * between the scroll and the chimney breast.
 */
export const TODO_SCROLL: Vec = { x: 792, y: 160 };
export const TODO_CANDLE: Vec = { x: 775, y: 190 };
/** Where the player stands to use the scroll, on the floor below it. */
export const TODO_STAND: Vec = { x: 792, y: 226 };

export interface StationSlot {
  /** Centre of the small table. */
  pos: Vec;
  /** Where the player stands to use it. */
  stand: Vec;
}

function stationSlot(x: number, y: number, standDx: number, standDy: number): StationSlot {
  return { pos: { x, y }, stand: { x: x + standDx, y: y + standDy } };
}

/**
 * Seven places around the grand carpet for the wait-time games. The first two hold the
 * Greenhouse and the Sand Tray. Slots 2 to 6 hold the later games (the last is the Abyssal window).
 */
export const STATION_SLOTS: readonly StationSlot[] = [
  stationSlot(562, 340, 32, 0),
  stationSlot(838, 340, -32, 0),
  stationSlot(606, 266, 0, 32),
  stationSlot(794, 266, 0, 32),
  stationSlot(700, 238, 0, 34),
  stationSlot(606, 396, 0, -32),
  stationSlot(794, 414, 0, -32),
];

export interface StationDef {
  id: string;
  label: string;
  slot: number;
}

/**
 * The stations in use. The game registry (webview/games/registry.ts) fills this list when it loads,
 * so a new game is one registry entry and needs no change here.
 */
export const STATIONS: StationDef[] = [];

export function setStations(defs: readonly StationDef[]): void {
  STATIONS.length = 0;
  STATIONS.push(...defs);
}

export function stationBlock(slot: StationSlot): Rect {
  return { x: slot.pos.x - 15, y: slot.pos.y - 12, w: 30, h: 18 };
}

/** Where the parcels from the night crew wait: the south-west corner of the atrium, by the Ledger. At most three. */
export const PARCEL_SPOTS: readonly Vec[] = [
  { x: 540, y: 464 },
  { x: 562, y: 470 },
  { x: 548, y: 450 },
];

/** The player's start, in the middle of the atrium. */
export const PLAYER_START: Vec = { x: 700, y: 360 };

/** Lantern positions above each room door, in the atrium. */
export function doorLantern(slot: Slot): Vec {
  const layout = roomLayout(slot);
  return { x: layout.right ? ATRIUM_FLOOR.x + ATRIUM_FLOOR.w - 6 : ATRIUM_FLOOR.x + 6, y: layout.doorWall.y - 4 };
}

// ---------------------------------------------------------------------------------------------
// Walkable areas
// ---------------------------------------------------------------------------------------------

export interface NavWorld {
  walkable: Rect[];
  blockers: Rect[];
}

/**
 * Walkable rects and blockers for the whole house. Closed wings are walkable too: the keeper can
 * step into a dusty room, and its furniture under the sheets blocks the way as it does when open.
 */
export function buildNavWorld(): NavWorld {
  const walkable: Rect[] = [
    ATRIUM_FLOOR,
    { x: 640, y: 470, w: 120, h: 40 },
    { x: 560, y: 500, w: 280, h: 90 },
    { x: 650, y: 580, w: 100, h: 220 },
    // The Rookery lawn and the lane that joins it to the foreyard's south-west corner.
    ...ROOKERY_WALKABLE,
  ];
  const blockers: Rect[] = [
    LECTERN_BLOCK,
    LEDGER_BLOCK,
    ...STATION_SLOTS.map(stationBlock),
    ...ROOKERY_BLOCKERS,
  ];
  for (const slot of SLOTS) {
    const layout = roomLayout(slot);
    walkable.push(layout.floor, layout.doorGap);
    blockers.push(...layout.blockers);
  }
  return { walkable, blockers };
}
const FOOT_RX = 7;
const FOOT_RY = 4;

function insideBlocker(r: Rect, x: number, y: number): boolean {
  return x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
}

/** True when a foot-sized box centred on (x, y) is on walkable floor and touches no blocker. */
export function canStand(world: NavWorld, x: number, y: number): boolean {
  for (let ix = -1; ix <= 1; ix += 1) {
    for (let iy = -1; iy <= 1; iy += 1) {
      const sx = x + ix * FOOT_RX;
      const sy = y + iy * FOOT_RY;
      if (!world.walkable.some((r) => rectContains(r, sx, sy))) {
        return false;
      }
      if (world.blockers.some((r) => insideBlocker(r, sx, sy))) {
        return false;
      }
    }
  }
  return true;
}

/** Moves from `from` by (dx, dy), sliding along walls: an axis that is blocked is dropped. */
export function slideMove(world: NavWorld, from: Vec, dx: number, dy: number): Vec {
  if (canStand(world, from.x + dx, from.y + dy)) {
    return { x: from.x + dx, y: from.y + dy };
  }
  if (dx !== 0 && canStand(world, from.x + dx, from.y)) {
    return { x: from.x + dx, y: from.y };
  }
  if (dy !== 0 && canStand(world, from.x, from.y + dy)) {
    return { x: from.x, y: from.y + dy };
  }
  return { x: from.x, y: from.y };
}
