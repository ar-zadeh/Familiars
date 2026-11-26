// Small drawn things shared by the panels: the crest, lamps, candles, wax seals and icons.
// All are inline SVG or CSS, so there is no image to load.

import type { CSSProperties } from 'react';
import { STATUS_COLOURS } from '../../shared/status';
import type { NotificationKind, RoomStatus } from '../../shared/types';

/** A small ghost in a brass ring. */
export function Crest({ size = 38 }: { size?: number }) {
  return (
    <svg className="crest" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <circle cx="20" cy="20" r="18" fill="#150f13" stroke="#d6b26e" strokeWidth="2" />
      <circle cx="20" cy="20" r="14.5" fill="none" stroke="rgba(214,178,110,.45)" strokeWidth="0.8" />
      <path
        d="M12.5 29V19.5a7.5 7.5 0 0 1 15 0V29l-2.5-2.3L22.5 29 20 26.7 17.5 29l-2.5-2.3z"
        fill="#efe4cc"
        stroke="#150f13"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="17.2" cy="20" r="1.5" fill="#150f13" />
      <circle cx="22.8" cy="20" r="1.5" fill="#150f13" />
    </svg>
  );
}

/** The lantern glass: lit in the status colour, dark when idle. */
export function Lamp({ status, size = 12 }: { status: RoomStatus; size?: number }) {
  const style = { '--lamp': STATUS_COLOURS[status], width: size, height: size } as CSSProperties;
  return <span className={`lamp lamp-${status}`} style={style} aria-hidden="true" />;
}

/** One focus candle. Lit while an agent works in that slot. */
export function FocusCandle({ lit }: { lit: boolean }) {
  return (
    <svg className={`focus-candle${lit ? ' focus-candle-lit' : ''}`} width="14" height="30" viewBox="0 0 14 30" aria-hidden="true">
      {lit ? (
        <>
          <ellipse className="candle-halo" cx="7" cy="8" rx="7" ry="8" fill="#f2b45a" opacity="0.22" />
          <path className="candle-flame" d="M7 1.5c2.6 3 3.4 4.6 3.4 6.2a3.4 3.4 0 0 1-6.8 0C3.6 6.1 4.6 4.5 7 1.5z" fill="#f7c977" stroke="#150f13" strokeWidth="0.9" />
        </>
      ) : null}
      <rect x="4.5" y="12" width="5" height="16" rx="1" fill={lit ? '#e8d7b2' : '#4a3f48'} stroke="#150f13" strokeWidth="1.2" />
      <path d="M7 10.5v2" stroke="#150f13" strokeWidth="1.2" />
    </svg>
  );
}

/** A tall candle that burns down as the context window fills. `fill` runs from 0 to 1. */
export function BurningCandle({ fill }: { fill: number }) {
  const height = 84;
  const wax = Math.max(6, Math.round(height * (1 - Math.min(1, Math.max(0, fill)))));
  const top = 24 + (height - wax);
  return (
    <svg className="burning-candle" width="44" height="124" viewBox="0 0 44 124" aria-hidden="true">
      <ellipse cx="22" cy="110" rx="19" ry="6" fill="#8a6a2c" stroke="#150f13" strokeWidth="1.4" />
      <ellipse cx="22" cy="107" rx="15" ry="4.5" fill="#d6b26e" stroke="#150f13" strokeWidth="1.2" />
      <rect x="12" y={top} width="20" height={wax + 4} rx="2" fill="#efe4cc" stroke="#150f13" strokeWidth="1.5" />
      <path d={`M15 ${top + 2}v${Math.min(14, wax)}`} stroke="#cbbda4" strokeWidth="2" strokeLinecap="round" />
      <ellipse cx="22" cy={top} rx="10" ry="2.6" fill="#f5ead2" stroke="#150f13" strokeWidth="1.2" />
      <path d={`M22 ${top - 1}v-6`} stroke="#150f13" strokeWidth="1.4" />
      <ellipse className="candle-halo" cx="22" cy={top - 16} rx="15" ry="17" fill="#f2b45a" opacity="0.2" />
      <path
        className="candle-flame"
        d={`M22 ${top - 30}c5 5.5 6.5 8.5 6.5 11.5a6.5 6.5 0 0 1-13 0c0-3 1.5-6 6.5-11.5z`}
        fill="#f7c977"
        stroke="#150f13"
        strokeWidth="1.3"
      />
    </svg>
  );
}

const SEAL_MARK: Record<NotificationKind, string> = {
  done: 'M12 21.5l5.5 5.5L28 15',
  error: 'M20 12v10M20 27.5v.5',
  approval: 'M15 15.5a5 5 0 1 1 7 4.6c-1.5.8-2 1.6-2 3.4M20 28v.5',
  question: 'M15 15.5a5 5 0 1 1 7 4.6c-1.5.8-2 1.6-2 3.4M20 28v.5',
};

/** A wax seal on a calling card. Colour and mark both say what happened. */
export function Seal({ kind }: { kind: NotificationKind }) {
  return (
    <span className={`seal seal-${kind}`} aria-hidden="true">
      <svg width="40" height="40" viewBox="0 0 40 40">
        <circle cx="20" cy="20" r="13" fill="none" stroke="rgba(21,15,19,.45)" strokeWidth="1.2" />
        <path d={SEAL_MARK[kind]} fill="none" stroke="#150f13" strokeOpacity="0.75" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

const ICON_PROPS = {
  width: 16,
  height: 16,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.3,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

export function BookIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M2.5 3.2C4.6 2.6 6.7 2.8 8 4c1.3-1.2 3.4-1.4 5.5-.8v9.1c-2.1-.6-4.2-.4-5.5.8-1.3-1.2-3.4-1.4-5.5-.8z" />
      <path d="M8 4v9" />
    </svg>
  );
}

export function LedgerIcon() {
  return (
    <svg {...ICON_PROPS}>
      <rect x="3.2" y="2" width="9.6" height="12" rx="1" />
      <path d="M5.6 2v12M8 5.6h2.8M8 8.2h2.8" />
    </svg>
  );
}

export function ScrollIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M3.4 2.4h9.2M3.4 13.6h9.2" />
      <path d="M4.4 2.4v11.2M11.6 2.4v11.2" />
      <path d="M6.4 6.2l.9.9 1.6-1.8M9.6 6.2h.2M6.4 9.4l.9.9 1.6-1.8M9.6 9.4h.2" />
    </svg>
  );
}

export function FlameIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M8 1.8c2.4 2.6 3.6 4.4 3.6 6.4a3.6 3.6 0 0 1-7.2 0c0-1.2.5-2.2 1.4-3.2.2 1 .7 1.5 1.2 1.7C7 5.5 7.2 3.8 8 1.8z" />
    </svg>
  );
}

export function RainIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M4.5 9.5a2.8 2.8 0 0 1 .3-5.5 3.6 3.6 0 0 1 6.9.8 2.4 2.4 0 0 1-.2 4.7z" />
      <path d="M5.5 11.5l-.8 2M8.5 11.5l-.8 2M11.3 11.5l-.8 2" />
    </svg>
  );
}

export function SilenceIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M8 2.5c-2.5 0-4 1.8-4 4 0 2.5-1.2 3.5-1.8 4.5h11.6C12 10 12 9 12 6.5c0-2.2-1.5-4-4-4z" />
      <path d="M6.5 13a1.6 1.6 0 0 0 3 0M2.5 2.5l11 11" />
    </svg>
  );
}

export function SoundIcon({ on }: { on: boolean }) {
  return (
    <svg {...ICON_PROPS}>
      <path d="M2.5 6v4h2.7L8.5 12.8V3.2L5.2 6z" />
      {on ? <path d="M10.8 5.6a3.6 3.6 0 0 1 0 4.8M12.4 3.8a6.2 6.2 0 0 1 0 8.4" /> : <path d="M11 6l3 4M14 6l-3 4" />}
    </svg>
  );
}

export function DotsIcon() {
  return (
    <svg {...ICON_PROPS} fill="currentColor" stroke="none">
      <circle cx="3.5" cy="8" r="1.3" />
      <circle cx="8" cy="8" r="1.3" />
      <circle cx="12.5" cy="8" r="1.3" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg {...ICON_PROPS}>
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </svg>
  );
}
