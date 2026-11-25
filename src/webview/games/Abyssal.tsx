// The Abyssal Garden entry for the game registry: it adapts the imported dive (components/AbyssalGardenGame.tsx)
// to the overlay's GameProps. The saved slice is read raw from the snapshot (the registry's field-by-field
// merge would drop `pose`) and hydrated over the defaults by hydrateAbyssalState.

import { useMemo } from 'react';
import { createDefaultAbyssalState, hydrateAbyssalState, type AbyssalState } from '../../shared/abyssal';
import { AbyssalGardenGame } from '../components/AbyssalGardenGame';
import type { GameProps } from './types';

export const ABYSSAL_ID = 'abyssal';
export const ABYSSAL_DEFAULTS = createDefaultAbyssalState() as unknown as Record<string, unknown>;

export function Abyssal({ snapshot, patch, frozen }: GameProps) {
  const saved = snapshot.games[ABYSSAL_ID] as Partial<AbyssalState> | undefined;
  const state = useMemo(() => hydrateAbyssalState(saved), [saved]);
  return (
    <AbyssalGardenGame
      state={state}
      onChange={(next) => patch(next as unknown as Record<string, unknown>)}
      paused={frozen}
      soundEnabled={snapshot.prefs.soundEnabled}
      reducedMotion={snapshot.prefs.reducedMotion}
    />
  );
}
