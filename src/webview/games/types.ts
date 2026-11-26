// What the overlay hands to each game. Games are controlled components: they draw from `state` and
// save by sending only their own fields through `patch`, which becomes one minigame:patch message.

import type { ComponentType } from 'react';
import type { Snapshot } from '../../shared/types';
import type { SoundName } from '../audio/sounds';

export interface GameProps {
  /** This game's saved state, merged over the registry defaults field by field. */
  state: Record<string, unknown>;
  /** Saves some of this game's fields. Fields that are not named are left as they are. */
  patch: (fields: Record<string, unknown>) => void;
  snapshot: Snapshot;
  /** True while the freeze curtain is down. A game takes no input then. */
  frozen: boolean;
  /** Opens another game in the overlay (the Night Workshop section uses it for Play). */
  onOpen?: (gameId: string) => void;
  /** A brewed mug goes to an agent's laptop. The overlay closes the game and shows it in the house. */
  onDeliver: (sessionId: string, flavour: string) => void;
}

export interface IconProps {
  size?: number;
}

export interface GameDef {
  /** Also the key of this game's slice in the saved state. Lower case letters, digits and dashes. */
  id: string;
  /** The label on the tab, and on the plaque at the station. */
  tab: string;
  /** The plaque and the [E] prompt at the station, when it should say more than the tab does. */
  stationLabel?: string;
  /** A wider overlay panel, for a game that wants a large view. */
  wide?: boolean;
  /** The round icon on the shelf. */
  icon: ComponentType<IconProps>;
  /** Index into STATION_SLOTS (engine/geometry.ts): where the game's table stands in the atrium. A game with none has no table (the Night Workshop and its games). */
  station?: number;
  /** Plays when the game opens. */
  sound: SoundName;
  component: ComponentType<GameProps>;
  defaults: Record<string, unknown>;
}
