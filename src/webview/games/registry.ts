// The game registry. The shelf, the tabs, the atrium stations and each game's default state all come
// from this list, so adding a game is one entry here: id, tab label, shelf icon, station, opening
// sound, component and defaults.

import { setStations } from '../engine/geometry';
import { Abyssal, ABYSSAL_DEFAULTS, ABYSSAL_ID } from './Abyssal';
import { ArcaneMatch, MATCH_DEFAULTS } from './ArcaneMatch';
import { Greenhouse, GREENHOUSE_DEFAULTS } from './Greenhouse';
import { CIRCUIT_DEFAULTS, LanternCircuit } from './LanternCircuit';
import { LanternNonogram, NONOGRAM_DEFAULTS } from './LanternNonogram';
import { CircuitIcon, MatchIcon, NonogramIcon, SandIcon, ScallopIcon, SproutIcon, SweeperIcon } from './icons';
import { SandTray, SAND_TRAY_DEFAULTS } from './SandTray';
import { SpiritSweeper, SWEEPER_DEFAULTS } from './SpiritSweeper';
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
  {
    id: 'lantern-nonogram',
    tab: 'Lantern Nonogram',
    icon: NonogramIcon,
    station: 2,
    sound: 'nonogram-open',
    component: LanternNonogram,
    defaults: NONOGRAM_DEFAULTS,
  },
  {
    id: 'lantern-circuit',
    tab: 'Lantern Circuit',
    icon: CircuitIcon,
    station: 3,
    sound: 'circuit-open',
    component: LanternCircuit,
    defaults: CIRCUIT_DEFAULTS,
  },
  {
    id: 'arcane-match',
    tab: 'Arcane Match',
    icon: MatchIcon,
    station: 4,
    sound: 'match-open',
    component: ArcaneMatch,
    defaults: MATCH_DEFAULTS,
  },
  {
    id: 'spirit-sweeper',
    tab: 'Spirit Sweeper',
    icon: SweeperIcon,
    station: 5,
    sound: 'sweeper-open',
    component: SpiritSweeper,
    defaults: SWEEPER_DEFAULTS,
  },
  {
    id: ABYSSAL_ID,
    tab: 'Abyssal Garden',
    stationLabel: 'Abyssal window',
    wide: true,
    icon: ScallopIcon,
    station: 6,
    sound: 'mist',
    component: Abyssal,
    defaults: ABYSSAL_DEFAULTS,
  },
];

// The engine draws and wires a station for each game. It reads this list when it builds.
setStations(GAMES.map((game) => ({ id: game.id, label: game.stationLabel ?? game.tab, slot: game.station })));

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
