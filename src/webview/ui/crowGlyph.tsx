// A small inline crow, drawn in ink with a collar in the Role colour.

import { ROLE_INFO } from '../../shared/crew';
import type { Role } from '../../shared/types';

/** A perched crow facing left. The collar and eye glint carry the Role colour. */
export function CrowBadge({ role, size = 20 }: { role: Role; size?: number }) {
  const colour = ROLE_INFO[role].colour;
  return (
    <svg className="crow-badge" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 9.5 8 8.4c.6-2.2 2.4-3.4 4.6-3.4 2.6 0 4.6 1.9 4.6 4.5 0 1.1-.3 2-.8 2.9l3.6 4.2-4.1-.6c-.9 1.9-2.6 3.1-4.9 3.1-1.9 0-3.4-.8-4.3-2.2L8 17.6V21H6.6v-3.3L5.2 18l.3-1.5C4.7 15.4 4.4 14 4.6 12.6L4 9.5z"
        fill="#24192b"
        stroke="#150f13"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M8.6 12.4c1.6 1.2 4.2 1.3 6.6.3" fill="none" stroke={colour} strokeWidth="2" strokeLinecap="round" />
      <circle cx="9.2" cy="9.1" r="1" fill={colour} />
    </svg>
  );
}
