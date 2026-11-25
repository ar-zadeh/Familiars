// Art for the Arcane Match charms, and the Spirit Sweeper wisp and flag. All inline SVG, with ink
// outlines in the Candlelit Ink style. Charm colours are copied from Appendix C of the spec.

import type { ReactElement } from 'react';

const INK = '#150f13';

/** Appendix C colours, exact. */
const CHARM_COLOUR = {
  spirit: '#7ee8dc',
  lantern: '#fbbf24',
  mug: '#f59e0b',
  fern: '#4ade80',
  moon: '#c4b5fd',
  key: '#fcd34d',
  book: '#f9a8d4',
  flask: '#38bdf8',
} as const;

/** The spectral token for the wisp body, and the brass tokens for the Sweeper flag (tokens.css). */
const SPECTRAL = '#b9aaff';
const BRASS = '#d6b26e';
const BRASS_DARK = '#c9a04a';

export interface CharmProps {
  size?: number;
}

/** Kiro Spirit: a sheet ghost with a wavy hem and two eyes. */
export function SpiritCharm({ size = 34 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <path
        d="M9 27V15a8 8 0 0 1 16 0v12l-2.7-2.2-2.6 2.2-2.7-2.2-2.7 2.2-2.6-2.2z"
        fill={CHARM_COLOUR.spirit}
        stroke={INK}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="16" r="1.5" fill={INK} />
      <circle cx="20" cy="16" r="1.5" fill={INK} />
    </svg>
  );
}

/** Brass Lantern: a hooded lantern with a handle, a flame and a base. */
export function LanternCharm({ size = 34 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <path d="M13 12V9.5a4 4 0 0 1 8 0V12" fill="none" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
      <rect x="10" y="12" width="14" height="14" rx="2" fill={CHARM_COLOUR.lantern} stroke={INK} strokeWidth="1.2" />
      <path d="M17 15.5c1.8 1.6 1.8 3.4 0 5-1.8-1.6-1.8-3.4 0-5z" fill="#fff7d6" stroke={INK} strokeWidth="0.8" />
      <rect x="12" y="26" width="10" height="2.5" rx="0.8" fill={INK} />
    </svg>
  );
}

/** Spiced Mug: a steaming mug with a loop handle. */
export function MugCharm({ size = 34 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <path d="M12 9c-1.4-1.3 1.4-2.3 0-4" fill="none" stroke={INK} strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
      <path d="M17 9c-1.4-1.3 1.4-2.3 0-4" fill="none" stroke={INK} strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
      <path d="M24 14h2.5a3.5 3.5 0 0 1 0 7H24" fill="none" stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="8" y="12" width="16" height="16" rx="2.5" fill={CHARM_COLOUR.mug} stroke={INK} strokeWidth="1.2" />
      <path d="M8 16h16" stroke={INK} strokeWidth="0.8" opacity="0.4" />
    </svg>
  );
}

/** Moon Fern: a frond with leaflets on a stem. */
export function FernCharm({ size = 34 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <path d="M17 29V7" fill="none" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
      <path
        d="M17 25C10 24 7.5 19 8.5 14.5 13.5 15.5 16.5 19.5 17 23z"
        fill={CHARM_COLOUR.fern}
        stroke={INK}
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M17 19C24 18 26.5 13 25.5 8.5 20.5 9.5 17.5 13.5 17 17z"
        fill={CHARM_COLOUR.fern}
        stroke={INK}
        strokeWidth="1"
        strokeLinejoin="round"
      />
      <path
        d="M17 12.5C12.5 11.5 11 7.5 12 4.5 16 5.5 17 8.5 17 11z"
        fill={CHARM_COLOUR.fern}
        stroke={INK}
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Crescent: a crescent moon. */
export function MoonCharm({ size = 34 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <path
        d="M22 6.5A11 11 0 1 0 27.5 24.5 9 9 0 0 1 22 6.5z"
        fill={CHARM_COLOUR.moon}
        stroke={INK}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Attic Key: a ring bow, a shaft and two teeth. */
export function KeyCharm({ size = 34 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <circle cx="10.5" cy="17" r="5.5" fill={CHARM_COLOUR.key} stroke={INK} strokeWidth="1.2" />
      <circle cx="10.5" cy="17" r="1.7" fill={INK} />
      <rect x="15" y="15.2" width="13" height="3.6" rx="0.6" fill={CHARM_COLOUR.key} stroke={INK} strokeWidth="1.1" />
      <rect x="23" y="18.5" width="2.6" height="4.5" fill={CHARM_COLOUR.key} stroke={INK} strokeWidth="1" />
      <rect x="26.8" y="18.5" width="2.2" height="3.2" fill={CHARM_COLOUR.key} stroke={INK} strokeWidth="1" />
    </svg>
  );
}

/** Spec Book: a bound book with a spine and two ruled lines. */
export function BookCharm({ size = 34 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <rect x="8" y="7" width="18" height="21" rx="1.5" fill={CHARM_COLOUR.book} stroke={INK} strokeWidth="1.2" />
      <path d="M11.5 7v21" stroke={INK} strokeWidth="1.2" />
      <path d="M15 13h6M15 17h6" stroke={INK} strokeWidth="1" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

/** Test Elixir: a flask with a bubbling blue liquid. */
export function FlaskCharm({ size = 34 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true">
      <path d="M14 6.5h6" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />
      <path
        d="M15 6.5v7.5L9.5 24a2.6 2.6 0 0 0 2.3 3.6h10.4a2.6 2.6 0 0 0 2.3-3.6L19 14V6.5"
        fill="none"
        stroke={INK}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M11.2 22.5h11.6l1.6 2.8a1.4 1.4 0 0 1-1.2 2.1H10.8a1.4 1.4 0 0 1-1.2-2.1z" fill={CHARM_COLOUR.flask} stroke={INK} strokeWidth="0.9" strokeLinejoin="round" />
      <circle cx="18" cy="19.5" r="1" fill="#e0f7ff" />
      <circle cx="21" cy="18" r="0.7" fill="#e0f7ff" />
    </svg>
  );
}

/** Spirit Sweeper mine: a small ghost wisp, drawn at the cell size. */
export function GhostWisp({ size = 16 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M5.5 21V11a6.5 6.5 0 0 1 13 0v10l-2.2-1.8-2.3 1.8-2.3-1.8-2.3 1.8z"
        fill={SPECTRAL}
        stroke={INK}
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <circle cx="9.8" cy="11" r="1.2" fill={INK} />
      <circle cx="14.2" cy="11" r="1.2" fill={INK} />
    </svg>
  );
}

/** Spirit Sweeper flag: a little brass lantern on a pole, with a pennant. */
export function BrassFlag({ size = 16 }: CharmProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 22V3" stroke={INK} strokeWidth="1.4" strokeLinecap="round" />
      <path d="M6 4.5l11 3.2-11 3.3z" fill={BRASS} stroke={INK} strokeWidth="1" strokeLinejoin="round" />
      <rect x="15.2" y="13.5" width="4.2" height="5" rx="0.8" fill={BRASS_DARK} stroke={INK} strokeWidth="0.9" />
      <path d="M16.2 13.5v-1.2h2.2v1.2" fill="none" stroke={INK} strokeWidth="0.9" />
    </svg>
  );
}

const CHARM_PARTS: Record<keyof typeof CHARM_COLOUR, (props: CharmProps) => ReactElement> = {
  spirit: SpiritCharm,
  lantern: LanternCharm,
  mug: MugCharm,
  fern: FernCharm,
  moon: MoonCharm,
  key: KeyCharm,
  book: BookCharm,
  flask: FlaskCharm,
};

/** One of the eight Appendix C charms by its id. Returns null for an unknown id. */
export function CharmIcon({ id, size = 34 }: CharmProps & { id: string }): ReactElement | null {
  if (!Object.prototype.hasOwnProperty.call(CHARM_PARTS, id)) return null;
  const Part = CHARM_PARTS[id as keyof typeof CHARM_COLOUR];
  return <Part size={size} />;
}
