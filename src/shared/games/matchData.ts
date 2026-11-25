import type { Charm } from './match';

/**
 * The eight Arcane Match charms of more-lounge-games/requirements.md, Appendix C.
 * Copied exactly as written, in order. Charms 1 to 6 make the 12-card table and
 * charms 1 to 8 make the 16-card table.
 */
export const MATCH_CHARM_DATA: readonly Charm[] = [
  { id: 'spirit', name: 'Kiro Spirit', color: '#7ee8dc' },
  { id: 'lantern', name: 'Brass Lantern', color: '#fbbf24' },
  { id: 'mug', name: 'Spiced Mug', color: '#f59e0b' },
  { id: 'fern', name: 'Moon Fern', color: '#4ade80' },
  { id: 'moon', name: 'Crescent', color: '#c4b5fd' },
  { id: 'key', name: 'Attic Key', color: '#fcd34d' },
  { id: 'book', name: 'Spec Book', color: '#f9a8d4' },
  { id: 'flask', name: 'Test Elixir', color: '#38bdf8' },
];
