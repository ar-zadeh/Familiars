// The game registry. The shelf, the tabs, the atrium stations and each game's default state all come
// from this list, so adding a game is one entry here: id, tab label, shelf icon, station, opening
// sound, component and defaults.

import { setStations } from '../engine/geometry';
import { Greenhouse, GREENHOUSE_DEFAULTS } from './Greenhouse';
import { SandIcon, SproutIcon } from './icons';
import { SandTray, SAND_TRAY_DEFAULTS } from './SandTray';
import type { GameDef } from './types';

export const GAMES: readonly GameDef[] = [
  {
    id: 'greenhouse',
    tab: 'Greenhouse',
    icon: SproutIcon,
    station: 0,
    sound: 'greenhouse-open',
    component: Greenhouse,
    defaults: GREENHOUSE_DEFAULTS,
  },
  {
    id: 'sandtray',
    tab: 'Sand Tray',
    icon: SandIcon,
    station: 1,
    sound: 'sand-open',
    component: SandTray,
    defaults: SAND_TRAY_DEFAULTS,
  },
];

// The engine draws and wires a station for each game. It reads this list when it builds.
setStations(GAMES.map((game) => ({ id: game.id, label: game.tab, slot: game.station })));

export function gameById(id: string | undefined): GameDef | undefined {
  return GAMES.find((game) => game.id === id);
}

/** Saved state over the defaults, field by field. A saved field of another kind than its default is dropped. */
export function gameState(game: GameDef, saved: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = { ...game.defaults };
  if (saved === undefined) return out;
  for (const [key, fallback] of Object.entries(game.defaults)) {
    const value = saved[key];
    if (value === undefined) continue;
    const sameKind = Array.isArray(fallback) ? Array.isArray(value) : typeof value === typeof fallback && value !== null;
    if (sameKind) out[key] = value;
  }
  return out;
}
