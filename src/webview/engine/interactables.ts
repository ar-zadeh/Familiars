// Things the player can use: each room's task board, each familiar, the Spec Grimoire and the
// game stations. Plain TypeScript: no DOM.

import type { Room, Slot } from '../../shared/types';
import {
  LECTERN,
  LECTERN_STAND,
  LEDGER,
  LEDGER_STAND,
  STATIONS,
  SLOTS,
  TODO_SCROLL,
  TODO_STAND,
  STATION_SLOTS,
  roomLayout,
  type Rect,
  type Vec,
} from './geometry';

export type Interaction =
  | { kind: 'task-board'; roomId: string; roomName: string }
  | { kind: 'open-wing'; slot: Slot }
  | { kind: 'agent'; sessionId: string; name: string }
  | { kind: 'grimoire' }
  | { kind: 'ledger' }
  | { kind: 'todo' }
  | { kind: 'roster-board' }
  | { kind: 'game'; gameId: string; label: string }
  /** A parcel from the night crew: opens the Night Workshop on the game shelf. */
  | { kind: 'parcel' };

export interface Interactable {
  target: Interaction;
  /** The text after the key hint, for example "Task board" or "Inspect Ada". */
  label: string;
  /** The middle of the thing. Distance to the player is measured to here. */
  at: Vec;
  /** Where the player walks to before using it. */
  stand: Vec;
  /** Where the parchment prompt floats. */
  anchor: Vec;
  /** The click target. */
  hit: Rect;
}

/** How near the player must be, in world units. */
export const INTERACT_RANGE = 52;

/** Boards, the doors of closed wings, the grimoire and the stations. They do not move. */
export function staticInteractables(rooms: readonly Room[], parcelSpots: readonly Vec[] = []): Interactable[] {
  const list: Interactable[] = [];
  for (const room of rooms) {
    // A room whose folder is gone has no working board. Its wing offers a new folder instead.
    if (room.missing) continue;
    const layout = roomLayout(room.slot);
    const b = layout.board;
    list.push({
      target: { kind: 'task-board', roomId: room.id, roomName: room.name },
      label: 'Task board',
      at: { x: b.x + b.w / 2, y: b.y + b.h / 2 },
      stand: layout.boardStand,
      anchor: { x: b.x + b.w / 2, y: b.y - 4 },
      hit: { x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 },
    });
  }
  for (const slot of SLOTS) {
    const held = rooms.find((room) => room.slot === slot);
    if (held === undefined || held.missing) {
      list.push(...closedWingInteractables(slot, held !== undefined));
    }
  }
  list.push({
    target: { kind: 'grimoire' },
    label: 'Spec Grimoire',
    at: { x: LECTERN.x, y: LECTERN.y - 12 },
    stand: LECTERN_STAND,
    anchor: { x: LECTERN.x, y: LECTERN.y - 32 },
    hit: { x: LECTERN.x - 26, y: LECTERN.y - 28, w: 52, h: 36 },
  });
  list.push({
    target: { kind: 'ledger' },
    label: 'Evening Focus Ledger',
    at: { x: LEDGER.x, y: LEDGER.y - 12 },
    stand: LEDGER_STAND,
    anchor: { x: LEDGER.x, y: LEDGER.y - 32 },
    hit: { x: LEDGER.x - 26, y: LEDGER.y - 28, w: 52, h: 36 },
  });
  list.push({
    target: { kind: 'todo' },
    label: 'To-do scroll',
    at: { x: TODO_SCROLL.x, y: TODO_SCROLL.y + 22 },
    stand: TODO_STAND,
    anchor: { x: TODO_SCROLL.x, y: TODO_SCROLL.y - 8 },
    hit: { x: TODO_SCROLL.x - 16, y: TODO_SCROLL.y - 6, w: 32, h: 56 },
  });
  // The Roster board in the Rookery. Its position matches ROSTER_AT and ROSTER_STAND in rookeryGeometry.ts.
  list.push({
    target: { kind: 'roster-board' },
    label: 'Roster board',
    at: { x: 440, y: 654 },
    stand: { x: 440, y: 690 },
    anchor: { x: 440, y: 634 },
    hit: { x: 418, y: 638, w: 44, h: 40 },
  });
  for (const spot of parcelSpots) {
    list.push({
      target: { kind: 'parcel' },
      label: 'Parcel from the night crew',
      at: { x: spot.x, y: spot.y - 6 },
      stand: { x: spot.x + 14, y: spot.y + 6 },
      anchor: { x: spot.x, y: spot.y - 22 },
      hit: { x: spot.x - 12, y: spot.y - 16, w: 24, h: 20 },
    });
  }
  for (const station of STATIONS) {
    const slot = STATION_SLOTS[station.slot];
    list.push({
      target: { kind: 'game', gameId: station.id, label: station.label },
      label: station.label,
      at: { x: slot.pos.x, y: slot.pos.y },
      stand: slot.stand,
      anchor: { x: slot.pos.x, y: slot.pos.y - 26 },
      hit: { x: slot.pos.x - 20, y: slot.pos.y - 22, w: 40, h: 44 },
    });
  }
  return list;
}

/**
 * What a closed wing offers: its doorway and its bare task board both open the wing, and a click
 * anywhere in the room does too. The room-wide click target comes first, so the board and the
 * doorway win where they overlap it.
 */
function closedWingInteractables(slot: Slot, missing: boolean): Interactable[] {
  const layout = roomLayout(slot);
  const target: Interaction = { kind: 'open-wing', slot };
  const label = missing ? 'Assign a folder' : 'Open this wing';
  const b = layout.board;
  const d = layout.doorWall;
  const room = layout.rect;
  return [
    {
      target,
      label,
      at: layout.doorway,
      stand: layout.doorway,
      anchor: { x: layout.doorway.x, y: d.y - 4 },
      hit: { x: room.x, y: room.y, w: room.w, h: room.h },
    },
    {
      target,
      label,
      at: { x: b.x + b.w / 2, y: b.y + b.h / 2 },
      stand: layout.boardStand,
      anchor: { x: b.x + b.w / 2, y: b.y - 4 },
      hit: { x: b.x - 2, y: b.y - 2, w: b.w + 4, h: b.h + 4 },
    },
  ];
}

/** The nearest interactable within range of `from`, or null. */
export function nearestInRange(list: readonly Interactable[], from: Vec): Interactable | null {
  let best: Interactable | null = null;
  let bestDistance = INTERACT_RANGE;
  for (const item of list) {
    const d = Math.hypot(item.at.x - from.x, item.at.y - from.y);
    if (d <= bestDistance) {
      bestDistance = d;
      best = item;
    }
  }
  return best;
}

/** The interactable under a world point. Later entries win, so agents beat the furniture behind them. */
export function hitTest(list: readonly Interactable[], p: Vec): Interactable | null {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const h = list[i].hit;
    if (p.x >= h.x && p.x <= h.x + h.w && p.y >= h.y && p.y <= h.y + h.h) {
      return list[i];
    }
  }
  return null;
}
