// The game registry. The shelf, the tabs, the atrium stations and each game's default state all come
// from this list, so adding a game is one entry here: id, tab label, shelf icon, station, opening
// sound, component and defaults.

import { createElement } from 'react';
import type { ComponentType } from 'react';
import { setStations } from '../engine/geometry';
import { NIGHT_TAB_ID } from '../../shared/night/types';
import type { NightGameInfo } from '../../shared/night/types';
import { NightSection } from '../ui/NightSection';
import { Abyssal, ABYSSAL_DEFAULTS, ABYSSAL_ID } from './Abyssal';
import { ArcaneMatch, MATCH_DEFAULTS } from './ArcaneMatch';
import { Greenhouse, GREENHOUSE_DEFAULTS } from './Greenhouse';
import { CIRCUIT_DEFAULTS, LanternCircuit } from './LanternCircuit';
import { LanternNonogram, NONOGRAM_DEFAULTS } from './LanternNonogram';
import { NightGameHost } from './NightGameHost';
import { CircuitIcon, MatchIcon, NightIcon, NonogramIcon, SandIcon, ScallopIcon, SproutIcon, SweeperIcon } from './icons';
import { SandTray, SAND_TRAY_DEFAULTS } from './SandTray';
import { SpiritSweeper, SWEEPER_DEFAULTS } from './SpiritSweeper';
import type { Snapshot } from '../../shared/types';
import type { GameDef, GameProps } from './types';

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
  // The Night Workshop: the on/off switch, the settings and the list of night games. It has no table.
  {
    id: NIGHT_TAB_ID,
    tab: 'Night Workshop',
    icon: NightIcon,
    sound: 'night-open',
    component: NightSection,
    defaults: {},
  },
];

// The engine draws and wires a station for each game. It reads this list when it builds.
setStations(
  GAMES.flatMap((game) =>
    game.station === undefined ? [] : [{ id: game.id, label: game.stationLabel ?? game.tab, slot: game.station }],
  ),
);

export function gameById(id: string | undefined): GameDef | undefined {
  return GAMES.find((game) => game.id === id);
}

const nightWrappers = new Map<string, ComponentType<GameProps>>();

/** One cached component per night game, so a game keeps its identity between renders. */
function nightComponent(id: string): ComponentType<GameProps> {
  let component = nightWrappers.get(id);
  if (component === undefined) {
    component = (props: GameProps) => createElement(NightGameHost, { gameId: id, ...props });
    nightWrappers.set(id, component);
  }
  return component;
}

/** The night games as game definitions: a tab each, with one saved string, and no table in the atrium. */
export function nightGameDefs(entries: readonly NightGameInfo[]): GameDef[] {
  return entries
    .filter((entry) => entry.status !== 'failed')
    .map((entry) => ({
      id: entry.id,
      tab: entry.title,
      icon: NightIcon,
      sound: 'night-open' as const,
      component: nightComponent(entry.id),
      defaults: { saved: '' },
    }));
}

/** A built-in game, or one of the night games of the snapshot. */
export function resolveGame(snapshot: Snapshot, id: string | undefined): GameDef | undefined {
  return gameById(id) ?? nightGameDefs(snapshot.night.games).find((game) => game.id === id);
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
