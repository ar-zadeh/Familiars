// Every flame and lamp in the world, as plain data. The frame loop draws their flames, and the
// lighting pass reads the same list for its light map. Plain TypeScript, no DOM.
//
// tier 'room' lights are lit while the room has work or news, and take the room's status colour.
// tier 'always' lights burn all night in their own colour.

import type { Slot } from '../../shared/types';
import { FENCE_Y, LECTERN, LEDGER, TODO_CANDLE, WALL_FACE, doorLantern, roomLayout, SLOTS, STATIONS, STATION_SLOTS, type Vec } from './geometry';

export type LightKind =
  | 'candelabra'
  | 'sconce'
  | 'side-candle'
  | 'station-candle'
  | 'lectern-candle'
  | 'lectern-book'
  | 'todo-candle'
  | 'hearth'
  | 'lamp-post'
  | 'pumpkin'
  | 'door-lantern';

export interface LightSpot {
  kind: LightKind;
  pos: Vec;
  /** The room the light belongs to, when it is inside one. */
  slot?: Slot;
  tier: 'room' | 'always';
  /** Reach of the glow, in world units. */
  radius: number;
  /** The light's colour. null means the room's status colour. */
  colour: string | null;
  /** 0..1: how much of the light map this light fills at its centre. */
  intensity: number;
  /** 0..1: how much the light wobbles. */
  flicker: number;
  /** 0..1: how strong a halo the light gets after the light map. */
  bloom: number;
}

const CANDLE = '#f2b45a';
const HEARTH_FIRE = '#ff9a4a';
const LAMP = '#f2c777';
const PUMPKIN_GLOW = '#ffb43a';

/** The pool of moonlight that falls from a north window, falling south-east like the floor patches. */
export interface MoonShaft {
  /** Left end of the window, on the floor line. */
  x: number;
  y: number;
  w: number;
}
export const SHAFT_DROP = 96;
export const SHAFT_SLANT = 56;

/** One shaft for each window of each room. A closed wing has its windows too, and its only light. */
export function moonShafts(): MoonShaft[] {
  const shafts: MoonShaft[] = [];
  for (const slot of SLOTS) {
    const layout = roomLayout(slot);
    for (const w of layout.windows) {
      shafts.push({ x: w.x, y: layout.rect.y + WALL_FACE, w: w.w });
    }
  }
  return shafts;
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

/**
 * Lights for the slots that hold a room. The garden, atrium and lectern are always included.
 * `lecternFraction` is the featured spec's done fraction, 0 to 1. It sets the Lectern book's light,
 * which is 0 when there are no specs. `todoLit` lights the candle of the To-do scroll, which burns while
 * the user's list has unfinished tasks.
 */
export function lightSpots(open: readonly boolean[], lecternFraction: number, todoLit = false): LightSpot[] {
  const spots: LightSpot[] = [];
  for (const slot of SLOTS) {
    if (!open[slot]) {
      continue;
    }
    const layout = roomLayout(slot);
    for (const pos of layout.candelabras) {
      spots.push({ kind: 'candelabra', pos: { x: pos.x, y: pos.y - 8 }, slot, tier: 'room', radius: 150, colour: null, intensity: 0.95, flicker: 0.12, bloom: 0.55 });
    }
    for (const pos of layout.sconces) {
      spots.push({ kind: 'sconce', pos, slot, tier: 'room', radius: 100, colour: null, intensity: 0.8, flicker: 0.12, bloom: 0.45 });
    }
    // The lantern by the door, in the atrium. Its glass is drawn by dynamic.ts.
    const lantern = doorLantern(slot);
    spots.push({ kind: 'door-lantern', pos: { x: lantern.x, y: lantern.y + 2 }, slot, tier: 'room', radius: 95, colour: null, intensity: 1, flicker: 0, bloom: 0.8 });
    spots.push({
      kind: 'side-candle',
      pos: { x: layout.sideCandle.x, y: layout.sideCandle.y - 12 },
      slot,
      tier: 'always',
      radius: 80,
      colour: CANDLE,
      intensity: 0.85,
      flicker: 0.14,
      bloom: 0.45,
    });
  }
  spots.push({ kind: 'hearth', pos: { x: 700, y: 192 }, tier: 'always', radius: 260, colour: HEARTH_FIRE, intensity: 1, flicker: 0.2, bloom: 0.7 });
  for (const pos of ATRIUM_SCONCES) {
    spots.push({ kind: 'sconce', pos, tier: 'always', radius: 110, colour: CANDLE, intensity: 0.8, flicker: 0.12, bloom: 0.45 });
  }
  for (const station of STATIONS) {
    const slot = STATION_SLOTS[station.slot];
    spots.push({
      kind: 'station-candle',
      pos: { x: slot.pos.x, y: slot.pos.y - 18 },
      tier: 'always',
      radius: 70,
      colour: CANDLE,
      intensity: 0.8,
      flicker: 0.14,
      bloom: 0.4,
    });
  }
  for (const dx of [-22, 22]) {
    spots.push({ kind: 'lectern-candle', pos: { x: LECTERN.x + dx, y: LECTERN.y - 14 }, tier: 'always', radius: 70, colour: CANDLE, intensity: 0.8, flicker: 0.14, bloom: 0.4 });
  }
  // The ledger lectern has one candle, on its right.
  spots.push({ kind: 'lectern-candle', pos: { x: LEDGER.x + 22, y: LEDGER.y - 14 }, tier: 'always', radius: 70, colour: CANDLE, intensity: 0.8, flicker: 0.14, bloom: 0.4 });
  if (todoLit) {
    spots.push({ kind: 'todo-candle', pos: { x: TODO_CANDLE.x, y: TODO_CANDLE.y - 10 }, tier: 'always', radius: 60, colour: CANDLE, intensity: 0.7, flicker: 0.14, bloom: 0.4 });
  }
  // The open book on the Lectern. It has no flame of its own, so drawLights draws nothing for it.
  spots.push({ kind: 'lectern-book', pos: { x: LECTERN.x, y: LECTERN.y - 16 }, tier: 'always', radius: 70, colour: CANDLE, intensity: lecternFraction, flicker: 0, bloom: 0.3 });
  for (const pos of lampPostPositions()) {
    spots.push({ kind: 'lamp-post', pos: { x: pos.x, y: pos.y - 39 }, tier: 'always', radius: 130, colour: LAMP, intensity: 0.9, flicker: 0.05, bloom: 0.7 });
  }
  for (const pos of pumpkinPositions()) {
    spots.push({ kind: 'pumpkin', pos: { x: pos.x, y: pos.y - 4 }, tier: 'always', radius: 50, colour: PUMPKIN_GLOW, intensity: 0.85, flicker: 0.22, bloom: 0.45 });
  }
  return spots;
}