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
