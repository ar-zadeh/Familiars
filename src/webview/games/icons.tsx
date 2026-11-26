// Shelf icons for the games: small inline SVG in the brass-and-ink style.

import type { IconProps } from './types';

/** A sprout in a pot, for the Greenhouse. */
export function SproutIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 15V9" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M12 10C12 6.5 9.5 5 6 5c0 3.5 2.2 5.2 6 5z" fill="currentColor" opacity="0.85" stroke="#150f13" strokeWidth="1" strokeLinejoin="round" />
      <path d="M12 12c0-3 2.2-4.6 5.6-4.6 0 3.2-2 4.8-5.6 4.6z" fill="currentColor" opacity="0.6" stroke="#150f13" strokeWidth="1" strokeLinejoin="round" />
      <path d="M7 15.5h10l-1.4 5.2a1 1 0 0 1-1 .8H9.4a1 1 0 0 1-1-.8z" fill="currentColor" stroke="#150f13" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

/** A tray with raked lines, for the Sand Tray. */
export function SandIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="6" width="18" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
      <path d="M6 10c2-1.2 3 1.2 5 0s3-1.2 5 0M6 14c2-1.2 3 1.2 5 0s3-1.2 5 0" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <circle cx="17" cy="9" r="1.4" fill="currentColor" />
    </svg>
  );
}

/** A four-by-four picture grid with filled cells, for the Lantern Nonogram. */
export function NonogramIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M8 4v16M12 4v16M16 4v16M4 8h16M4 12h16M4 16h16" fill="none" stroke="currentColor" strokeWidth="0.7" opacity="0.6" />
      <rect x="8" y="8" width="4" height="4" fill="currentColor" />
      <rect x="4" y="12" width="4" height="4" fill="currentColor" />
      <rect x="12" y="12" width="4" height="4" fill="currentColor" />
      <rect x="8" y="16" width="4" height="4" fill="currentColor" />
    </svg>
  );
}

/** A brass pipe running from a source disc to a lit lamp, for the Lantern Circuit. */
export function CircuitIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 12h3V7h6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="4.5" cy="12" r="2" fill="currentColor" stroke="#150f13" strokeWidth="1" />
      <circle cx="18.5" cy="7" r="2.6" fill="currentColor" opacity="0.85" stroke="#150f13" strokeWidth="1" />
      <path d="M9 17.5h6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" opacity="0.6" />
    </svg>
  );
}

/** Two charm cards, one face up with a star, for Arcane Match. */
export function MatchIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5" width="10" height="14" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" transform="rotate(-10 8.5 12)" />
      <rect x="10.5" y="5" width="10" height="14" rx="1.5" fill="currentColor" opacity="0.85" stroke="#150f13" strokeWidth="1" transform="rotate(8 15.5 12)" />
      <path d="M15.5 9.2l.7 1.6 1.7.2-1.3 1.1.4 1.7-1.5-.9-1.5.9.4-1.7-1.3-1.1 1.7-.2z" fill="#150f13" transform="rotate(8 15.5 12)" />
    </svg>
  );
}

/** A small ghost wisp with two eyes, for the Spirit Sweeper's mines. */
export function SweeperIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 20V11a5 5 0 0 1 10 0v9l-2.5-2-2.5 2-2.5-2z" fill="currentColor" stroke="#150f13" strokeWidth="1" strokeLinejoin="round" />
      <circle cx="10" cy="11" r="1" fill="#150f13" />
      <circle cx="14" cy="11" r="1" fill="#150f13" />
    </svg>
  );
}

/** A scallop shell: a fan of ribs over a small hinge, for the Abyssal Garden. */
export function ScallopIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 20.5L3.6 12.2C2.6 8.6 6.4 4 12 4s9.4 4.6 8.4 8.2z" fill="currentColor" stroke="#150f13" strokeWidth="1" strokeLinejoin="round" />
      <path d="M12 20V6.2M12 20L7.2 7.6M12 20L16.8 7.6M12 20L4.8 11.4M12 20l7.2-8.6" fill="none" stroke="#150f13" strokeWidth="0.9" strokeLinecap="round" />
      <path d="M9.4 20.8h5.2l-1-2.4h-3.2z" fill="currentColor" stroke="#150f13" strokeWidth="1" strokeLinejoin="round" />
    </svg>
  );
}

/** A small wrapped parcel with a wax seal, for the Night Workshop and the games it makes. */
export function NightIcon({ size = 22 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="9" width="16" height="11" rx="1.4" fill="currentColor" opacity="0.8" stroke="#150f13" strokeWidth="1.2" />
      <path d="M12 9v11M4 14.5h16" fill="none" stroke="#150f13" strokeWidth="1" opacity="0.7" />
      <path d="M12 9c-1-3-4-4-5-2.4S9.5 9 12 9zM12 9c1-3 4-4 5-2.4S14.5 9 12 9z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <circle cx="12" cy="14.5" r="2.2" fill="#8c2f45" stroke="#150f13" strokeWidth="1" />
    </svg>
  );
}