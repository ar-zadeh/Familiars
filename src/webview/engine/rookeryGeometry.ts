// The Rookery, as numbers: the lawn patch west of the path where crews work, its walkable rects,
// blockers and prop positions. All values are world units in the 1400 x 860 world. Plain data, no DOM.
//
// Clearances, checked against geometry.ts and gardenLayer.ts:
//   house and wings end at y 590; the front hedge row (bushes at y 604, r 15) is drawn to about
//   y 621 and x 491; the path hedge column (x 596, r 15 with side bumps) is drawn from x 575;
//   pumpkins start at x 624; the bottom hedge row (y 770, r 17) is drawn from y 750; the lamp posts
//   at (140, 801) and (380, 801) have their heads from y 747; the fence rails start at y 793.

import type { Rect, Vec } from './geometry';

/** The lawn the crews use. East edge x 570: the path hedge's side bumps reach x 575. */
export const ROOKERY_FLOOR: Rect = { x: 150, y: 632, w: 420, h: 108 };
/** The worn strip from the foreyard's south-west corner down to the lawn. */
export const ROOKERY_LANE: Rect = { x: 520, y: 560, w: 50, h: 86 };

/** Used to detect the player leaving the Rookery. */
export const ROOKERY_AREA: Rect = { x: 130, y: 556, w: 470, h: 196 };
/** What the camera frames. */
export const ROOKERY_VIEW: Rect = { x: 136, y: 572, w: 458, h: 180 };

export const ROOKERY_WALKABLE: readonly Rect[] = [ROOKERY_FLOOR, ROOKERY_LANE];

// Gnarled dead tree (the existing drawDeadTree at scale 1.15).
export const ROOKERY_TREE_BASE: Vec = { x: 190, y: 724 };
export const ROOKERY_TREE_SCALE = 1.15;
export const TREE_BLOCK: Rect = { x: 182, y: 712, w: 16, h: 14 };
/** Perch branches P0 to P3: where the crows' feet go. */
export const PERCHES: readonly Vec[] = [
  { x: 156, y: 657 },
  { x: 168, y: 643 },
  { x: 211, y: 641 },
  { x: 229, y: 664 },
];
export const NEST: Vec = { x: 195, y: 658 };
export const NEST_RADIUS = 9;

// Round stone council table.
export const TABLE_CENTRE: Vec = { x: 330, y: 688 };
export const TABLE_RX = 32;
export const TABLE_RY = 13;
export const TABLE_DRUM_BOTTOM = 709;
export const TABLE_BLOCK: Rect = { x: 298, y: 675, w: 64, h: 34 };
export const TABLE_SORT_Y = 680;
export const STOOLS: readonly Vec[] = [
  { x: 300, y: 708 },
  { x: 318, y: 714 },
  { x: 342, y: 714 },
  { x: 360, y: 708 },
];
export const STOOL_RADIUS = 6;
/** Crow feet on the table top, T0 to T3. */
export const TABLE_SEATS: readonly Vec[] = [
  { x: 302, y: 689 },
  { x: 319, y: 694 },
  { x: 341, y: 694 },
  { x: 358, y: 689 },
];
/** Where the player stands to open the crew's dossier. */
export const TABLE_STAND: Vec = { x: 330, y: 724 };

// Bell on a post.
export const BELL_POST: Vec = { x: 262, y: 708 };
export const BELL_HANG: Vec = { x: 266, y: 678 };
export const BELL_PERCH: Vec = { x: 262, y: 668 };
export const BELL_BLOCK: Rect = { x: 258, y: 701, w: 8, h: 7 };

// Lantern poles. The glass centre is POLE_GLASS_RISE above the base.
export const POLE_GLASS_RISE = 44;
export const POLE_A: Vec = { x: 236, y: 712 };
export const POLE_B: Vec = { x: 400, y: 712 };
export const POLE_A_BLOCK: Rect = { x: 232, y: 706, w: 8, h: 7 };
export const POLE_B_BLOCK: Rect = { x: 396, y: 706, w: 8, h: 7 };

// Roster board: a slate plate on a wooden post.
export const ROSTER_PLATE: Rect = { x: 420, y: 640, w: 40, h: 28 };
export const ROSTER_POST: Vec = { x: 440, y: 676 };
export const ROSTER_BLOCK: Rect = { x: 435, y: 670, w: 10, h: 8 };
export const ROSTER_CANDLE: Vec = { x: 466, y: 676 };
export const ROSTER_AT: Vec = { x: 440, y: 654 };
export const ROSTER_STAND: Vec = { x: 440, y: 690 };
export const ROSTER_ANCHOR: Vec = { x: 440, y: 634 };
export const ROSTER_HIT: Rect = { x: 418, y: 638, w: 44, h: 40 };

// Ground dressing.
export const COUNCIL_RING = { centre: { x: 330, y: 694 } as Vec, rx: 74, ry: 30 };
export const DECAL_SEED = 1131;
export const FEATHER_COUNT = 7;
export const PEBBLE_COUNT = 12;
/** Where the arriving ghost roosts. */
export const GHOST_ROOST: Vec = { x: 164, y: 704 };

/** Lookout crows on three tombstones in the graveyard courtyard. */
export const LOOKOUTS: readonly Vec[] = [
  { x: 566, y: 80 },
  { x: 706, y: 78 },
  { x: 760, y: 94 },
];

/** Everything on the lawn that blocks walking. */
export const ROOKERY_BLOCKERS: readonly Rect[] = [
  TREE_BLOCK,
  TABLE_BLOCK,
  BELL_BLOCK,
  POLE_A_BLOCK,
  POLE_B_BLOCK,
  ROSTER_BLOCK,
];
