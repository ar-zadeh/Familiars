// Keeps what a game just saved visible until the host's snapshot echoes it back. Without this, two
// quick presses would each start from the same stale snapshot, and the second would undo the first.

import { useRef, useState } from 'react';

export interface Saved {
  /** The saved state with the fields that are still on their way back laid over it. */
  current: () => Record<string, unknown>;
  /** Shows the fields at once and sends them. Only the named fields go out. */
  save: (fields: Record<string, unknown>) => void;
}

export function useSaved(state: Record<string, unknown>, patch: (fields: Record<string, unknown>) => void): Saved {
  const pending = useRef<Record<string, unknown>>({});
  const stateRef = useRef(state);
  stateRef.current = state;
  const patchRef = useRef(patch);
  patchRef.current = patch;
  const [, redraw] = useState(0);

  // A field is no longer pending once the snapshot holds the same value.
  for (const [key, value] of Object.entries(pending.current)) {
    if (JSON.stringify(state[key]) === JSON.stringify(value)) {
      delete pending.current[key];
    }
  }

  return {
    current: () => ({ ...stateRef.current, ...pending.current }),
    save: (fields) => {
      Object.assign(pending.current, fields);
      patchRef.current(fields);
      redraw((tick) => tick + 1);
    },
  };
}
