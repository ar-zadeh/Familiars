// Every flame and lamp in the world, as plain data. The frame loop draws their flames now, and the
// lighting pass will read the same list for its light map. Plain TypeScript, no DOM.
//
// tier 'room' lights are lit while the room has work or news. tier 'always' lights burn all night.

import type { Slot } from '../../shared/types';
import { FENCE_Y, LECTERN, roomLayout, SLOTS, STATIONS, STATION_SLOTS, type Vec } from './geometry';

export type LightKind =
  | 'candelabra'
  | 'sconce'
  | 'side-candle'
  | 'station-candle'
  | 'lectern-candle'
  | 'hearth'
  | 'lamp-post'
  | 'pumpkin';

export interface LightSpot {
  kind: LightKind;
  pos: Vec;
  /** The room the light belongs to, when it is inside one. */
  slot?: Slot;
  tier: 'room' | 'always';
  /** Reach of the glow, in world units. For the lighting pass. */
  radius: number;
}

const LAMP_POST_X = [140, 380, 622, 778, 1020, 1260] as const;
const PUMPKIN_Y = [610, 660, 710, 760] as const;
export const PUMPKIN_X = [636, 764] as const;
export const LAMP_POST_Y = FENCE_Y - 14;

export function lampPostPositions(): Vec[] {
  return LAMP_POST_X.map((x) => ({ x, y: LAMP_POST_Y }));
}

export function pumpkinPositions(): Vec[] {
  return PUMPKIN_Y.flatMap((y) => PUMPKIN_X.map((x) => ({ x, y })));
}

/** Where the atrium's two wall sconces hang. */
export const ATRIUM_SCONCES: readonly Vec[] = [
  { x: 586, y: 186 },
  { x: 814, y: 186 },
];

/** Lights for the slots that hold a room. The garden, atrium and lectern are always included. */
export function lightSpots(open: readonly boolean[]): LightSpot[] {
  const spots: LightSpot[] = [];
  for (const slot of SLOTS) {
    if (!open[slot]) {
      continue;
    }
    const layout = roomLayout(slot);
    for (const pos of layout.candelabras) {
      spots.push({ kind: 'candelabra', pos: { x: pos.x, y: pos.y - 8 }, slot, tier: 'room', radius: 150 });
    }
    for (const pos of layout.sconces) {
      spots.push({ kind: 'sconce', pos, slot, tier: 'room', radius: 100 });
    }
    spots.push({
      kind: 'side-candle',
      pos: { x: layout.sideCandle.x, y: layout.sideCandle.y - 12 },
      slot,
      tier: 'always',
      radius: 80,
    });
  }
  spots.push({ kind: 'hearth', pos: { x: 700, y: 192 }, tier: 'always', radius: 260 });
  for (const pos of ATRIUM_SCONCES) {
    spots.push({ kind: 'sconce', pos, tier: 'always', radius: 110 });
  }
  for (const station of STATIONS) {
    const slot = STATION_SLOTS[station.slot];
    spots.push({
      kind: 'station-candle',
      pos: { x: slot.pos.x, y: slot.pos.y - 18 },
      tier: 'always',
      radius: 70,
    });
  }
  spots.push({ kind: 'lectern-candle', pos: { x: LECTERN.x - 22, y: LECTERN.y - 14 }, tier: 'always', radius: 70 });
  spots.push({ kind: 'lectern-candle', pos: { x: LECTERN.x + 22, y: LECTERN.y - 14 }, tier: 'always', radius: 70 });
  for (const pos of lampPostPositions()) {
    spots.push({ kind: 'lamp-post', pos: { x: pos.x, y: pos.y - 39 }, tier: 'always', radius: 130 });
  }
  for (const pos of pumpkinPositions()) {
    spots.push({ kind: 'pumpkin', pos: { x: pos.x, y: pos.y - 4 }, tier: 'always', radius: 50 });
  }
  return spots;
}
