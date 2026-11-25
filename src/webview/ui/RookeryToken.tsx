// The Rookery's token in the top bar: the room token's look, with a small crow in place of the
// lantern. Its status and line come from rookeryLine; key 5 focuses the Rookery.

import type { CSSProperties } from 'react';
import { rookeryLine } from '../../shared/roomText';
import { STATUS_COLOURS } from '../../shared/status';
import type { Snapshot } from '../../shared/types';

interface RookeryTokenProps {
  snapshot: Snapshot;
  onFocus: () => void;
}

export function RookeryToken({ snapshot, onFocus }: RookeryTokenProps) {
  const { status, line } = rookeryLine(snapshot);
  const style = { '--lamp': STATUS_COLOURS[status] } as CSSProperties;
  return (
    <button
      type="button"
      className={`room-token room-token-${status} rookery-token`}
      style={style}
      onClick={onFocus}
      title="Focus the Rookery (5)"
    >
      <svg className="rookery-token__crow" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
        <path d="M2 11c0-3 2-5.500 5-6l3-2.500 1 1.500 3 .5-2.500 1.500c0 3.500-2.500 6-6 6H4z" />
        <circle cx="10.500" cy="4.500" r=".8" fill="#150f13" />
      </svg>
      <span className="room-token-text">
        <span className="room-token-name">The Rookery</span>
        <span className="room-token-line">{line}</span>
      </span>
      <kbd className="key-chip">5</kbd>
    </button>
  );
}
