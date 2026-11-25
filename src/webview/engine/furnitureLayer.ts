// Furniture that never moves, drawn once: tables, bookshelves, task boards, each room's apparatus,
// armchairs, candelabra bases, the atrium's stations and lectern, and the dust sheets of closed
// wings. Chairs, laptops and flames are drawn each frame, because they depend on who is seated.

import { mulberry32 } from '../../shared/characterGen';
import { featuredSpec, type SpecModel, type Stage } from '../../shared/specModel';
import type { Theme } from '../../shared/types';
import {
  ATRIUM_BOX,
  LECTERN,
  LEDGER,
  TODO_CANDLE,
  TODO_SCROLL,
  STATIONS,
  STATION_SLOTS,
  SLOTS,
  ROOM_H,
  WALL_T,
  roomLayout,
  type Rect,
  type RoomLayout,
} from './geometry';
import { ATRIUM_SCONCES } from './lightSpots';
import type { RoomSpec } from './layers';
import { bevel, toneWash, woodGrain } from './materials';
import { BRASS_DARK, TABLE_WOOD, TABLE_WOOD_LIGHT } from './palette';
import {
  BRASS,
  INK,
  parchmentGradient,
  contactShadow,
  ellipseInk,
  line,
  polyInk,
  rectInk,
  rrPath,
  type Ctx,
} from './primitives';

export const CLOSED_WING_TEXT = 'This wing is closed \u2014 assign a folder to open it.';
export const MISSING_FOLDER_TEXT = 'The folder is gone from disk \u2014 assign a folder to reopen this wing.';

/** What the Lectern shows of the Spec Grimoire. `lecternView` builds it from the snapshot's specs. */
export interface LecternView {
  /** False when there are no specs: the book is shut, the ribbons are unlit and there is no seal. */
  hasSpecs: boolean;
  /** Fraction of the featured spec's Required_Tasks that are done, from 0 to 1. Scales the glow. */
  doneFraction: number;
  /** Whether requirements (or bugfix), design and tasks exist in the featured spec, in that order. */
  ribbons: readonly [boolean, boolean, boolean];
  /** Number of specs at each stage. Each stage gets one book per spec. */
  stages: Readonly<Record<Stage, number>>;
  /** True when any spec has its Stale_Flag set. */
  stale: boolean;
}

export const CLOSED_LECTERN: LecternView = {
  hasSpecs: false,
  doneFraction: 0,
  ribbons: [false, false, false],
  stages: { requirements: 0, design: 0, tasks: 0, built: 0 },
  stale: false,
};

/** Done Required_Tasks as a fraction of all Required_Tasks of a spec. 0 when it has none. */
export function requiredDoneFraction(spec: SpecModel): number {
  let total = 0;
  let done = 0;
  for (const task of spec.tasks) {
    if (task.optional) {
      continue;
    }
    total += 1;
    if (task.status === 'done') {
      done += 1;
    }
  }
  return total === 0 ? 0 : done / total;
}

/**
 * The Lectern's view of the specs. The featured spec comes from `featuredSpec`, the same rule the
 * Book uses. `activeSpecFolders` names the specs with an agent working on one of their tasks.
 */
export function lecternView(
  specs: readonly SpecModel[],
  activeSpecFolders: ReadonlySet<string>,
  mostRecentChangeFolder: string | undefined,
): LecternView {
  const featured = featuredSpec(specs, activeSpecFolders, mostRecentChangeFolder);
  if (featured === undefined) {
    return CLOSED_LECTERN;
  }
  const stages: Record<Stage, number> = { requirements: 0, design: 0, tasks: 0, built: 0 };
  for (const spec of specs) {
    stages[spec.stage] += 1;
  }
  return {
    hasSpecs: true,
    doneFraction: requiredDoneFraction(featured),
    ribbons: [featured.hasRequirementsSource, featured.hasDesign, featured.hasTasks],
    stages,
    stale: specs.some((spec) => spec.stale),
  };
}

export function drawFurniture(
  ctx: Ctx,
  rooms: ReadonlyArray<RoomSpec | null>,
  lectern: LecternView = CLOSED_LECTERN,
): void {
  for (const slot of SLOTS) {
    const spec = rooms[slot];
    const layout = roomLayout(slot);
    if (spec) {
      drawOpenRoom(ctx, layout, spec.theme);
    } else {
      drawClosedWing(ctx, layout);
    }
  }
  drawAtriumFurniture(ctx, lectern);
}

// ---------------------------------------------------------------------------------------------
// Open rooms
// ---------------------------------------------------------------------------------------------

function drawOpenRoom(ctx: Ctx, layout: RoomLayout, theme: Theme): void {
  drawBookshelf(ctx, layout.shelf, layout.slot);
  drawTable(ctx, layout.table);
  for (const c of layout.candelabras) {
    drawCandelabraBase(ctx, c.x, c.y);
  }
  drawTaskBoard(ctx, layout.board, false);
  drawApparatus(ctx, theme, layout.apparatus);
  drawArmchair(ctx, layout.armchair);
  // Side candle on a round table.
  const s = layout.sideCandle;
  contactShadow(ctx, s.x, s.y + 6, 9, 3, 0.4);
  rectInk(ctx, s.x - 1.5, s.y - 2, 3, 8, '#5b2f22', 0, 1.5);
  ellipseInk(ctx, s.x, s.y - 3, 8, 4.5, TABLE_WOOD_LIGHT, 1.8);
  drawCandleStick(ctx, s.x, s.y - 4, 8);
}

function drawBookshelf(ctx: Ctx, r: Rect, seed: number): void {
  const rng = mulberry32(300 + seed);
  rectInk(ctx, r.x, r.y, r.w, r.h, '#4a2c1e', 2, 2);
  const rows = 2;
  const rowH = (r.h - 6) / rows;
  const colours = ['#7a2437', '#2f4a3a', '#c98b3a', '#4b2f5e', '#5e3d24', '#a5483f', '#d9c9a0', '#3c3a63'];
  for (let row = 0; row < rows; row += 1) {
    const top = r.y + 3 + row * rowH;
    ctx.fillStyle = '#1a1013';
    ctx.fillRect(r.x + 3, top, r.w - 6, rowH - 2);
    let x = r.x + 5;
    while (x < r.x + r.w - 9) {
      const w = 4 + rng() * 4;
      const h = rowH - 6 - rng() * 6;
      const colour = colours[Math.floor(rng() * colours.length)];
      ctx.fillStyle = colour;
      ctx.fillRect(x, top + rowH - 2 - h, w, h);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(x, top + rowH - 2 - h, w, h);
      x += w + 0.6;
    }
    ctx.fillStyle = '#6b4a2a';
    ctx.fillRect(r.x + 3, top + rowH - 2, r.w - 6, 2);
  }
  // A small skull on top.
  const sx = r.x + r.w - 16;
  ellipseInk(ctx, sx, r.y - 3, 4.5, 4, '#e8dcc0', 1.5);
  ctx.fillStyle = INK;
  ctx.fillRect(sx - 2.5, r.y - 4.5, 1.8, 1.8);
  ctx.fillRect(sx + 0.7, r.y - 4.5, 1.8, 1.8);
}

function drawTable(ctx: Ctx, t: Rect): void {
  contactShadow(ctx, t.x + t.w / 2, t.y + t.h + 4, t.w / 2 + 6, 7, 0.4);
  // Legs.
  for (const lx of [t.x + 6, t.x + t.w - 14]) {
    rectInk(ctx, lx, t.y + t.h - 4, 8, 10, '#3b1f17', 1, 1.8);
  }
  // Front apron, then the top.
  rectInk(ctx, t.x, t.y + t.h - 10, t.w, 10, '#3b1f17', 2, 2);
  rectInk(ctx, t.x, t.y, t.w, t.h - 8, TABLE_WOOD, 3, 2.2);
  // Boards with grain, seams and a lit front edge, then a brass inlay.
  const rng = mulberry32(Math.round(t.x * 7 + t.y));
  const top = { x: t.x + 1, y: t.y + 1, w: t.w - 2, h: t.h - 10 };
  const boards = 4;
  for (let i = 0; i < boards; i += 1) {
    const board = { x: top.x, y: top.y + (top.h * i) / boards, w: top.w, h: top.h / boards };
    toneWash(ctx, board, rng, 0.09);
    woodGrain(ctx, board, rng, 'x', 3, 1.1);
    if (i > 0) {
      line(ctx, board.x, board.y, board.x + board.w, board.y, 'rgba(21,15,19,0.4)', 1);
    }
  }
  // A knot or two.
  for (let i = 0; i < 2; i += 1) {
    const kx = t.x + 20 + rng() * (t.w - 40);
    const ky = t.y + 8 + rng() * (t.h - 26);
    ctx.strokeStyle = 'rgba(21,15,19,0.3)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.ellipse(kx, ky, 3.4, 1.8, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(kx, ky, 1.4, 0.8, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  bevel(ctx, { x: t.x, y: t.y, w: t.w, h: t.h - 8 }, 0.16, 0.2);
  rrPath(ctx, t.x + 4, t.y + 4, t.w - 8, t.h - 16, 2);
  ctx.strokeStyle = BRASS_DARK;
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawCandelabraBase(ctx: Ctx, x: number, y: number): void {
  contactShadow(ctx, x, y + 2, 8, 2.5, 0.4);
  rectInk(ctx, x - 6, y - 1, 12, 3, BRASS, 1, 1.4);
  rectInk(ctx, x - 1, y - 9, 2, 9, BRASS, 0, 1.4);
  line(ctx, x - 7, y - 8, x + 7, y - 8, INK, 3);
  line(ctx, x - 7, y - 8, x + 7, y - 8, BRASS, 1.6);
  for (const dx of [-7, 0, 7]) {
    drawCandleStick(ctx, x + dx, y - (dx === 0 ? 9 : 8), dx === 0 ? 7 : 5);
  }
}

/** A short wax candle standing on (x, baseY). The flame is drawn each frame. */
function drawCandleStick(ctx: Ctx, x: number, baseY: number, height: number): void {
  rectInk(ctx, x - 1.6, baseY - height, 3.2, height, '#efe4cc', 0.8, 1.2);
  line(ctx, x, baseY - height, x, baseY - height - 1.5, INK, 1);
}

/** The easel board. mpty is the board of a closed wing: the frame and cork under a film of dust, with no notes. */
function drawTaskBoard(ctx: Ctx, b: Rect, empty: boolean): void {
  contactShadow(ctx, b.x + b.w / 2, b.y + b.h, b.w / 2 + 2, 4, 0.4);
  // Easel legs.
  line(ctx, b.x + 6, b.y + 30, b.x + 2, b.y + b.h, INK, 4);
  line(ctx, b.x + 6, b.y + 30, b.x + 2, b.y + b.h, '#5b2f22', 2);
  line(ctx, b.x + b.w - 6, b.y + 30, b.x + b.w - 2, b.y + b.h, INK, 4);
  line(ctx, b.x + b.w - 6, b.y + 30, b.x + b.w - 2, b.y + b.h, '#5b2f22', 2);
  rectInk(ctx, b.x + 4, b.y + b.h - 14, b.w - 8, 3, '#5b2f22', 0, 1.5);
  // Frame and cork.
  rectInk(ctx, b.x, b.y, b.w, 34, '#5b2f22', 2, 2);
  ctx.fillStyle = '#b98a54';
  ctx.fillRect(b.x + 3, b.y + 3, b.w - 6, 28);
  ctx.fillStyle = 'rgba(21,15,19,0.2)';
  for (const [dx, dy] of [
    [6, 8],
    [14, 22],
    [26, 12],
    [31, 24],
    [20, 6],
  ] as const) {
    ctx.fillRect(b.x + dx, b.y + dy, 1.5, 1.5);
  }
  if (empty) {
    ctx.fillStyle = 'rgba(150,140,130,0.2)';
    ctx.fillRect(b.x + 3, b.y + 3, b.w - 6, 28);
    return;
  }
  // Pinned notes.
  const notes: Array<[number, number, number, number, string]> = [
    [5, 6, 13, 10, '#f5ead2'],
    [21, 5, 13, 12, '#e8d7b2'],
    [9, 19, 14, 9, '#efe4cc'],
    [25, 20, 9, 8, '#f5ead2'],
  ];
  for (const [dx, dy, w, h, colour] of notes) {
    rectInk(ctx, b.x + dx, b.y + dy, w, h, colour, 0.5, 1);
    ctx.fillStyle = '#ff8da2';
    ctx.fillRect(b.x + dx + w / 2 - 0.8, b.y + dy + 0.8, 1.6, 1.6);
  }
}

function drawArmchair(ctx: Ctx, a: Rect): void {
  contactShadow(ctx, a.x + a.w / 2, a.y + a.h + 1, a.w / 2 + 2, 4, 0.4);
  // Back, arms, seat.
  rectInk(ctx, a.x + 2, a.y, a.w - 4, 22, '#5a2230', 8, 2);
  rectInk(ctx, a.x, a.y + 10, 9, a.h - 12, '#6a2a3a', 4, 2);
  rectInk(ctx, a.x + a.w - 9, a.y + 10, 9, a.h - 12, '#6a2a3a', 4, 2);
  rectInk(ctx, a.x + 7, a.y + 18, a.w - 14, a.h - 20, '#7a3345', 3, 2);
  ctx.fillStyle = BRASS;
  for (const dx of [10, a.w / 2, a.w - 10]) {
    ctx.beginPath();
    ctx.arc(a.x + dx, a.y + 9, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------------------------
// Apparatus
// ---------------------------------------------------------------------------------------------

function drawApparatus(ctx: Ctx, theme: Theme, a: Rect): void {
  contactShadow(ctx, a.x + a.w / 2, a.y + a.h - 1, a.w / 2 + 3, 5, 0.4);
  switch (theme) {
    case 'docs':
      drawPrintingPress(ctx, a);
      break;
    case 'tests':
      drawFlasks(ctx, a);
      break;
    case 'frontend':
      drawEasel(ctx, a);
      break;
    case 'backend':
      drawServerRack(ctx, a);
      break;
    case 'general':
      drawWorkbench(ctx, a);
      break;
  }
}

function drawPrintingPress(ctx: Ctx, a: Rect): void {
  const { x, y, w, h } = a;
  // Bed and type tray.
  rectInk(ctx, x + 4, y + h - 34, w - 8, 32, '#5a3a2a', 3, 2);
  rectInk(ctx, x + 8, y + h - 30, w - 16, 12, '#2a2025', 1, 1.5);
  ctx.fillStyle = '#efe4cc';
  for (let i = 0; i < 5; i += 1) {
    ctx.fillRect(x + 11 + i * 7, y + h - 28, 4, 3);
  }
  // Uprights and crossbeam.
  rectInk(ctx, x + 7, y + 12, 8, h - 44, '#6b4a2a', 1, 2);
  rectInk(ctx, x + w - 15, y + 12, 8, h - 44, '#6b4a2a', 1, 2);
  rectInk(ctx, x + 4, y + 8, w - 8, 10, '#7a5638', 2, 2);
  // The screw, handle and platen.
  rectInk(ctx, x + w / 2 - 3, y + 16, 6, 28, '#8a6a2c', 1, 1.8);
  line(ctx, x + w / 2 - 19, y + 28, x + w / 2 + 19, y + 24, INK, 5);
  line(ctx, x + w / 2 - 19, y + 28, x + w / 2 + 19, y + 24, '#6b4a2a', 3);
  ellipseInk(ctx, x + w / 2 - 20, y + 28, 3, 3, BRASS, 1.2);
  ellipseInk(ctx, x + w / 2 + 20, y + 24, 3, 3, BRASS, 1.2);
  rectInk(ctx, x + 12, y + 44, w - 24, 6, '#8b8189', 1, 1.8);
  // A sheet waiting.
  rectInk(ctx, x + 14, y + h - 42, w - 28, 8, '#f5ead2', 0.5, 1.2);
}

function drawFlask(ctx: Ctx, cx: number, baseY: number, h: number, liquid: string): void {
  polyInk(
    ctx,
    [
      [cx - 2.5, baseY - h],
      [cx + 2.5, baseY - h],
      [cx + 2.5, baseY - h * 0.55],
      [cx + 9, baseY],
      [cx - 9, baseY],
      [cx - 2.5, baseY - h * 0.55],
    ],
    'rgba(239,228,204,0.28)',
    1.6,
  );
  ctx.fillStyle = liquid;
  ctx.beginPath();
  ctx.moveTo(cx - 6.5, baseY - h * 0.28);
  ctx.lineTo(cx + 6.5, baseY - h * 0.28);
  ctx.lineTo(cx + 8.2, baseY - 1);
  ctx.lineTo(cx - 8.2, baseY - 1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillRect(cx - 5, baseY - h * 0.2, 1.4, 1.4);
  ctx.fillRect(cx + 2, baseY - h * 0.1, 1.4, 1.4);
}

function drawFlasks(ctx: Ctx, a: Rect): void {
  const { x, y, w, h } = a;
  rectInk(ctx, x + 10, y, w - 10, h, '#5a3a2a', 3, 2);
  ctx.fillStyle = '#7a5638';
  ctx.fillRect(x + 13, y + 3, w - 16, 5);
  const colours = ['#93e2b6', '#f2b45a', '#ff8da2'];
  colours.forEach((colour, i) => {
    drawFlask(ctx, x + 32, y + 28 + i * 28, 20, colour);
  });
  // A rack of tubes at the end.
  for (let i = 0; i < 4; i += 1) {
    rectInk(ctx, x + 14 + i * 4, y + h - 12, 3, 9, 'rgba(239,228,204,0.4)', 1, 1);
  }
}

function drawEasel(ctx: Ctx, a: Rect): void {
  const { x, y, w, h } = a;
  line(ctx, x + 10, y + h, x + w / 2, y + 6, INK, 5);
  line(ctx, x + 10, y + h, x + w / 2, y + 6, '#6b4a2a', 3);
  line(ctx, x + w - 10, y + h, x + w / 2, y + 6, INK, 5);
  line(ctx, x + w - 10, y + h, x + w / 2, y + 6, '#6b4a2a', 3);
  rectInk(ctx, x + 12, y + h - 22, w - 24, 4, '#6b4a2a', 0, 1.5);
  // The monitor.
  rectInk(ctx, x + 4, y + 16, w - 8, 44, '#241a22', 3, 2);
  const screen = ctx.createLinearGradient(0, y + 20, 0, y + 56);
  screen.addColorStop(0, '#2f2547');
  screen.addColorStop(1, '#1d1a3a');
  ctx.fillStyle = screen;
  ctx.fillRect(x + 7, y + 19, w - 14, 38);
  ctx.fillStyle = '#f2b45a';
  ctx.fillRect(x + 9, y + 21, w - 18, 5);
  ctx.fillStyle = '#ff8da2';
  ctx.fillRect(x + 9, y + 29, 14, 12);
  ctx.fillStyle = '#93e2b6';
  ctx.fillRect(x + 26, y + 29, 17, 5);
  ctx.fillStyle = '#b9aaff';
  ctx.fillRect(x + 26, y + 36, 17, 5);
  ctx.fillStyle = '#efe4cc';
  ctx.fillRect(x + 9, y + 45, 30, 2);
  ctx.fillRect(x + 9, y + 49, 22, 2);
  rectInk(ctx, x + w / 2 - 5, y + 60, 10, 4, '#241a22', 1, 1.5);
}

function drawServerRack(ctx: Ctx, a: Rect): void {
  const { x, y, w, h } = a;
  rectInk(ctx, x + 6, y + 2, w - 12, h - 4, '#2a2530', 3, 2.2);
  const units = 5;
  const unitH = (h - 16) / units;
  for (let i = 0; i < units; i += 1) {
    const uy = y + 7 + i * unitH;
    rectInk(ctx, x + 10, uy, w - 20, unitH - 3, '#3a3340', 1, 1.4);
    ctx.fillStyle = [ '#93e2b6', '#f2b45a', '#93e2b6', '#ff8da2', '#93e2b6'][i];
    ctx.fillRect(x + 13, uy + 3, 3, 3);
    ctx.fillStyle = '#93e2b6';
    ctx.fillRect(x + 19, uy + 3, 3, 3);
    ctx.strokeStyle = 'rgba(21,15,19,0.7)';
    ctx.lineWidth = 1;
    for (let k = 0; k < 3; k += 1) {
      ctx.beginPath();
      ctx.moveTo(x + 27, uy + 3 + k * 3);
      ctx.lineTo(x + w - 14, uy + 3 + k * 3);
      ctx.stroke();
    }
  }
  // Cables.
  line(ctx, x + 8, y + h - 4, x + 2, y + h - 12, '#ff8da2', 2);
}

function drawWorkbench(ctx: Ctx, a: Rect): void {
  const { x, y, w, h } = a;
  rectInk(ctx, x + 6, y + 24, w - 6, h - 24, '#6b4a2a', 3, 2);
  ctx.fillStyle = '#8a6a48';
  ctx.fillRect(x + 9, y + 27, w - 12, 8);
  // Vise.
  rectInk(ctx, x + 30, y + 30, 14, 12, '#4a4150', 1, 1.8);
  line(ctx, x + 44, y + 36, x + 52, y + 36, INK, 3);
  // Hammer, saw, jar.
  line(ctx, x + 14, y + 50, x + 36, y + 50, '#7a5638', 2.5);
  rectInk(ctx, x + 10, y + 46, 8, 8, '#8b8189', 1, 1.5);
  polyInk(
    ctx,
    [
      [x + 14, y + 62],
      [x + 46, y + 60],
      [x + 46, y + 66],
      [x + 14, y + 68],
    ],
    '#8b8189',
    1.5,
  );
  rectInk(ctx, x + 36, y + 74, 9, 10, 'rgba(239,228,204,0.35)', 2, 1.5);
  ctx.fillStyle = '#c98b3a';
  ctx.fillRect(x + 38, y + 79, 5, 4);
  // A little lantern.
  rectInk(ctx, x + 14, y + 74, 8, 9, '#f2c777', 2, 1.5);
}

// ---------------------------------------------------------------------------------------------
// Closed wing
// ---------------------------------------------------------------------------------------------

/**
 * One dust sheet thrown over a piece of furniture. `r` is the sheet's box, with the hem at its
 * bottom edge. A dome drapes over a chair, a box over a table or a cupboard. The rng gives each
 * sheet its own hem, folds and lean, and the seed of each room differs, so no two rooms match.
 */
function drawSheet(ctx: Ctx, r: Rect, rng: () => number, dome = false): void {
  const { x, y, w, h } = r;
  const jit = (amount: number): number => (rng() - 0.5) * amount;
  const hemY = y + h;
  const teeth = Math.max(3, Math.round(w / 11 + jit(1.6)));
  const amp = 1.8 + rng() * 2;

  contactShadow(ctx, x + w / 2 + jit(3), hemY + 1.5, w / 2 + 3, 3.5 + rng(), 0.34);

  ctx.beginPath();
  ctx.moveTo(x + jit(2), hemY);
  if (dome) {
    ctx.bezierCurveTo(x - 1, y + h * 0.55, x + w * 0.08, y + jit(2), x + w / 2 + jit(3), y);
    ctx.bezierCurveTo(x + w * 0.92, y + jit(2), x + w + 1, y + h * 0.55, x + w + jit(2), hemY);
  } else {
    const lift = 3 + rng() * 3;
    ctx.quadraticCurveTo(x - 1.5, y + h * 0.55, x + w * 0.03, y + h * 0.3);
    ctx.quadraticCurveTo(x + w * 0.03, y + 3, x + w * 0.2, y + 2);
    ctx.quadraticCurveTo(x + w / 2 + jit(w * 0.1), y - lift, x + w * 0.8, y + 2);
    ctx.quadraticCurveTo(x + w * 0.97, y + 3, x + w * 0.97, y + h * 0.3);
    ctx.quadraticCurveTo(x + w + 1.5, y + h * 0.55, x + w + jit(2), hemY);
  }
  // The hem runs right to left in slightly uneven scallops.
  for (let i = teeth; i > 0; i -= 1) {
    ctx.quadraticCurveTo(
      x + (w * (i - 0.5)) / teeth,
      hemY + amp * (0.5 + rng()),
      x + (w * (i - 1)) / teeth,
      hemY + jit(1.6),
    );
  }
  ctx.closePath();

  const cloth = ctx.createLinearGradient(0, y, 0, hemY);
  cloth.addColorStop(0, '#ece7db');
  cloth.addColorStop(1, '#c8c0b0');
  ctx.fillStyle = cloth;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(21,15,19,0.45)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  // A few soft folds, each a shadow line with a pale edge beside it.
  const folds = w > 60 ? 4 : 2;
  for (let k = 0; k < folds; k += 1) {
    const fx = x + w * (0.14 + (0.72 * (k + 0.2 + rng() * 0.6)) / folds);
    const top = y + h * 0.16 + rng() * 4;
    const bend = jit(9);
    const foot = fx + jit(7);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fx, top);
    ctx.quadraticCurveTo(fx + bend, y + h * 0.55, foot, hemY - 1);
    ctx.strokeStyle = 'rgba(21,15,19,0.14)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx + 1.6, top);
    ctx.quadraticCurveTo(fx + bend + 1.6, y + h * 0.55, foot + 1.6, hemY - 1);
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/** A corner cobweb: spokes from the corner, with sagging threads between them. (sx, sy) points into the room. */
function drawCobweb(ctx: Ctx, cx: number, cy: number, sx: number, sy: number, size: number, rng: () => number): void {
  const spokes = 5;
  const ends: Array<[number, number]> = [];
  for (let k = 0; k < spokes; k += 1) {
    const angle = (k / (spokes - 1)) * (Math.PI / 2);
    const reach = size * (0.85 + rng() * 0.3);
    ends.push([cx + sx * Math.cos(angle) * reach, cy + sy * Math.sin(angle) * reach]);
  }
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(236,230,218,0.5)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (const [ex, ey] of ends) {
    ctx.moveTo(cx, cy);
    ctx.lineTo(ex, ey);
  }
  ctx.stroke();
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (const ring of [0.34, 0.6, 0.86]) {
    for (let k = 0; k < spokes - 1; k += 1) {
      const ax = cx + (ends[k][0] - cx) * ring;
      const ay = cy + (ends[k][1] - cy) * ring;
      const bx = cx + (ends[k + 1][0] - cx) * ring;
      const by = cy + (ends[k + 1][1] - cy) * ring;
      // The thread sags toward the corner.
      ctx.moveTo(ax, ay);
      ctx.quadraticCurveTo(cx + ((ax + bx) / 2 - cx) * 0.82, cy + ((ay + by) / 2 - cy) * 0.82, bx, by);
    }
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * A closed wing's furniture, all under dust sheets: the shelf, apparatus and armchair, one lump
 * for each chair and one big sheet over the table. The task board stays bare, with no notes. Each
 * room seeds its own rng, so the sheets differ a little from room to room.
 */
function drawClosedWing(ctx: Ctx, layout: RoomLayout): void {
  const rng = mulberry32(900 + layout.slot * 17);
  const { shelf, apparatus, armchair, table } = layout;

  drawSheet(ctx, { x: shelf.x - 3, y: shelf.y - 2, w: shelf.w + 6, h: shelf.h + 6 }, rng);
  drawTaskBoard(ctx, layout.board, true);
  drawSheet(ctx, { x: apparatus.x - 2, y: apparatus.y - 4, w: apparatus.w + 4, h: apparatus.h + 8 }, rng);
  drawSheet(ctx, { x: armchair.x - 2, y: armchair.y - 6, w: armchair.w + 4, h: armchair.h + 8 }, rng);

  // Chairs behind the table first, then the table, then the chairs in front of it.
  for (const seat of layout.seats.filter((s) => s.row === 'north')) {
    const { x, y } = seat.chair;
    drawSheet(ctx, { x: x - 12 + (rng() - 0.5) * 2, y: y - 27 - rng() * 3, w: 24 + rng() * 2, h: 36 }, rng, true);
  }
  drawSheet(ctx, { x: table.x - 6, y: table.y - 10, w: table.w + 12, h: table.h + 16 }, rng);
  for (const seat of layout.seats.filter((s) => s.row === 'south')) {
    const { x, y } = seat.chair;
    drawSheet(ctx, { x: x - 12 + (rng() - 0.5) * 2, y: y - 17 - rng() * 3, w: 24 + rng() * 2, h: 28 }, rng, true);
  }

  // Cobwebs: both north corners, and the south corner away from the door.
  const r = layout.rect;
  const left = r.x + WALL_T + 1;
  const right = r.x + r.w - WALL_T - 1;
  drawCobweb(ctx, left, r.y + 5, 1, 1, 38, rng);
  drawCobweb(ctx, right, r.y + 5, -1, 1, 38, rng);
  drawCobweb(ctx, layout.right ? right : left, r.y + ROOM_H - WALL_T - 1, layout.right ? -1 : 1, -1, 34, rng);
}

/** The line in the middle of a closed wing's floor. The frame loop draws it unlit, small and faded. */
export function drawClosedNotice(ctx: Ctx, layout: RoomLayout, missing = false): void {
  const text = missing ? MISSING_FOLDER_TEXT : CLOSED_WING_TEXT;
  const cx = layout.floor.x + layout.floor.w / 2;
  const cy = layout.rect.y + 238;
  ctx.save();
  ctx.font = 'italic 600 13px "Cormorant Garamond", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(14,10,15,0.55)';
  ctx.strokeText(text, cx, cy);
  ctx.fillStyle = 'rgba(203,189,164,0.55)';
  ctx.fillText(text, cx, cy);
  ctx.restore();
}
// ---------------------------------------------------------------------------------------------
// Atrium
// ---------------------------------------------------------------------------------------------

function drawAtriumFurniture(ctx: Ctx, lectern: LecternView): void {
  const b = ATRIUM_BOX;
  // A tall clock and a portrait on the north wall.
  rectInk(ctx, 546, b.y + 8, 22, 48, '#5b2f22', 3, 2);
  ellipseInk(ctx, 557, b.y + 22, 7, 7, '#efe4cc', 1.5);
  line(ctx, 557, b.y + 22, 557, b.y + 17, INK, 1.2);
  line(ctx, 557, b.y + 22, 561, b.y + 23, INK, 1.2);
  ctx.fillStyle = BRASS;
  ctx.fillRect(555.5, b.y + 38, 3, 12);
  rectInk(ctx, 836, b.y + 12, 26, 32, BRASS, 2, 2);
  rectInk(ctx, 840, b.y + 16, 18, 24, '#1a1013', 1, 1.2);
  ellipseInk(ctx, 849, b.y + 25, 5, 6, '#cfc0a8', 1.2);
  ctx.fillStyle = '#4b2f5e';
  ctx.fillRect(842, b.y + 31, 14, 8);

  for (const s of ATRIUM_SCONCES) {
    rectInk(ctx, s.x - 4, s.y - 2, 8, 10, BRASS, 2, 1.5);
    rectInk(ctx, s.x - 3, s.y - 5, 6, 4, '#efe4cc', 1, 1.2);
  }

  for (const station of STATIONS) {
    drawStation(ctx, station.id, station.label, station.slot);
  }
  drawLectern(ctx, lectern);
  drawLedgerLectern(ctx);
  drawTodoScroll(ctx);
}

function drawStation(ctx: Ctx, id: string, label: string, slotIndex: number): void {
  const slot = STATION_SLOTS[slotIndex];
  const { x, y } = slot.pos;
  contactShadow(ctx, x, y + 8, 17, 5, 0.4);
  rectInk(ctx, x - 2, y - 2, 4, 12, '#3b1f17', 0, 1.6);
  ellipseInk(ctx, x, y + 10, 8, 2.5, '#3b1f17', 1.4);
  ellipseInk(ctx, x, y - 2, 16, 8, TABLE_WOOD, 2);
  ctx.strokeStyle = BRASS_DARK;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(x, y - 2, 12, 5.5, 0, 0, Math.PI * 2);
  ctx.stroke();

  // The candle at the middle, and a small prop to the side.
  rectInk(ctx, x - 3.5, y - 5, 7, 2.5, BRASS, 1, 1.2);
  drawCandleStick(ctx, x, y - 5, 9);
  if (id === 'greenhouse') {
    polyInk(
      ctx,
      [
        [x - 12, y - 6],
        [x - 6, y - 6],
        [x - 7, y],
        [x - 11, y],
      ],
      '#a5483f',
      1.2,
    );
    for (const [dx, dy] of [
      [-12, -10],
      [-9, -13],
      [-6, -10],
    ] as const) {
      ellipseInk(ctx, x + dx + 0.5, y + dy, 2.6, 1.8, '#4a7a3a', 1);
    }
  } else if (id === 'sandtray') {
    rectInk(ctx, x + 6, y - 6, 11, 6, '#8a6a48', 1, 1.2);
    ctx.fillStyle = '#d9c28f';
    ctx.fillRect(x + 7.5, y - 4.8, 8, 3.2);
    line(ctx, x + 8, y - 3.6, x + 15, y - 3.6, 'rgba(21,15,19,0.5)', 0.8);
  } else if (id === 'abyssal') {
    drawPorthole(ctx, x + 11, y - 12);
  }

  // The brass plaque under the table.
  ctx.font = '600 11px "Cormorant Garamond", serif';
  const width = Math.ceil(ctx.measureText(label).width) + 12;
  rectInk(ctx, x - width / 2, y + 13, width, 13, BRASS, 2, 1.5);
  ctx.fillStyle = '#24160c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 19.8);
}

/** The Abyssal window: a round brass porthole standing on the table, with a little blue water behind the glass. */
function drawPorthole(ctx: Ctx, cx: number, cy: number): void {
  rectInk(ctx, cx - 1.5, cy + 6, 3, 6, BRASS_DARK, 0, 1.2);
  ellipseInk(ctx, cx, cy, 9, 9, BRASS, 2);
  const water = ctx.createRadialGradient(cx - 2, cy - 3, 1, cx, cy, 6.6);
  water.addColorStop(0, '#2f9ab0');
  water.addColorStop(0.6, '#0e4d63');
  water.addColorStop(1, '#03131c');
  ellipseInk(ctx, cx, cy, 6.6, 6.6, water, 1.4);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 6, 0, Math.PI * 2);
  ctx.clip();
  line(ctx, cx - 6, cy + 1, cx - 2, cy - 0.5, 'rgba(160,230,240,0.5)', 0.8);
  line(ctx, cx + 0.5, cy + 3, cx + 5, cy + 1.6, 'rgba(160,230,240,0.35)', 0.8);
  ctx.fillStyle = 'rgba(190,240,245,0.55)';
  ctx.fillRect(cx + 1.5, cy - 3.5, 1.2, 1.2);
  ctx.restore();
  for (let i = 0; i < 4; i += 1) {
    const a = (Math.PI / 2) * i + Math.PI / 4;
    ctx.fillStyle = BRASS_DARK;
    ctx.fillRect(cx + Math.cos(a) * 7.8 - 0.8, cy + Math.sin(a) * 7.8 - 0.8, 1.6, 1.6);
  }
}

function drawLectern(ctx: Ctx, view: LecternView): void {
  const { x, y } = LECTERN;
  contactShadow(ctx, x, y + 5, 20, 6, 0.4);
  ellipseInk(ctx, x, y + 3, 13, 4, '#3b1f17', 1.6);
  rectInk(ctx, x - 4, y - 8, 8, 12, '#5b2f22', 1, 1.8);
  // The sloped desk.
  polyInk(
    ctx,
    [
      [x - 20, y - 8],
      [x + 20, y - 8],
      [x + 15, y - 24],
      [x - 15, y - 24],
    ],
    '#7a4330',
    2,
  );
  drawBook(ctx, x, y, view);
  // Two candles on either side. Their flames are drawn each frame.
  for (const dx of [-22, 22]) {
    contactShadow(ctx, x + dx, y - 1, 5, 2, 0.35);
    rectInk(ctx, x + dx - 4, y - 5, 8, 3, BRASS, 1, 1.2);
    drawCandleStick(ctx, x + dx, y - 5, 9);
  }
  drawRibbons(ctx, x, y, view);
  if (view.stale) {
    drawSeal(ctx, x, y - 9);
  }
  drawBookStacks(ctx, view.stages);
}

/**
 * The To-do scroll, pinned on the north wall by the hearth: a rolled-down parchment on a rod, with a
 * wax seal, a quill on a small hook and a brass plaque. Its candle stands on a bracket to the left.
 * The candle's flame is drawn each frame, and only while the list has unfinished tasks.
 */
function drawTodoScroll(ctx: Ctx): void {
  const { x, y } = TODO_SCROLL;
  // The paper's shadow on the wall, a little to the south-east.
  ctx.fillStyle = 'rgba(21,15,19,0.35)';
  ctx.fillRect(x - 8, y + 8, 20, 26);
  // Cords from the hook to the rod.
  line(ctx, x, y, x - 11, y + 4, INK, 1.4);
  line(ctx, x, y, x + 11, y + 4, INK, 1.4);
  ellipseInk(ctx, x, y, 2.2, 2.2, BRASS, 1.2);
  // The sheet, with a roll of paper at its foot.
  rectInk(ctx, x - 9, y + 5, 18, 23, parchmentGradient(ctx, y + 5, 23), 0.5, 1.5);
  ctx.strokeStyle = 'rgba(138,100,64,0.75)';
  ctx.lineWidth = 0.9;
  for (let i = 0; i < 3; i += 1) {
    const ly = y + 11 + i * 5;
    ctx.strokeRect(x - 6.5, ly - 1.8, 3, 3);
    ctx.beginPath();
    ctx.moveTo(x - 1.5, ly);
    ctx.lineTo(x + 6.5 - (i === 2 ? 3 : 0), ly);
    ctx.stroke();
  }
  line(ctx, x - 5.2, y + 11.5, x - 4.4, y + 12.8, '#2f7a55', 1);
  line(ctx, x - 4.4, y + 12.8, x - 2.8, y + 9.6, '#2f7a55', 1);
  rectInk(ctx, x - 10.5, y + 27, 21, 4.5, '#e8d7b2', 2, 1.5);
  // The top rod, with brass ends.
  rectInk(ctx, x - 12, y + 3, 24, 3.6, TABLE_WOOD, 1.2, 1.5);
  ellipseInk(ctx, x - 13, y + 4.8, 1.8, 2.3, BRASS, 1.1);
  ellipseInk(ctx, x + 13, y + 4.8, 1.8, 2.3, BRASS, 1.1);
  // The wax seal, with two short ribbons.
  polyInk(ctx, [[x - 3, y + 25], [x - 5.5, y + 33], [x - 2.5, y + 31.5], [x - 0.5, y + 26]], '#8f2a36', 1);
  polyInk(ctx, [[x + 3, y + 25], [x + 5.5, y + 33], [x + 2.5, y + 31.5], [x + 0.5, y + 26]], '#8f2a36', 1);
  ellipseInk(ctx, x, y + 25, 4, 4, '#b8404b', 1.4);
  ellipseInk(ctx, x, y + 25, 2.2, 2.2, '#a2323d', 0.8);
  ctx.fillStyle = 'rgba(255,200,200,0.55)';
  ctx.fillRect(x - 2.2, y + 22.6, 1.4, 1);

  // The quill on its hook, to the right.
  const hx = x + 15.5;
  ellipseInk(ctx, hx, y + 7, 1.6, 1.6, BRASS, 1);
  polyInk(ctx, [[hx, y + 7], [hx + 2.4, y + 14], [hx - 1.4, y + 27], [hx - 3.2, y + 25.5], [hx - 2.4, y + 15]], '#efe4cc', 1.1);
  line(ctx, hx, y + 8, hx - 2.4, y + 27, INK, 0.9);

  // The brass plaque.
  ctx.font = '600 11px "Cormorant Garamond", serif';
  const label = 'TO-DO';
  const width = Math.ceil(ctx.measureText(label).width) + 12;
  rectInk(ctx, x - width / 2, y + 34, width, 13, BRASS, 2, 1.5);
  ctx.fillStyle = '#24160c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 40.8);

  // The candle on its bracket.
  const c = TODO_CANDLE;
  contactShadow(ctx, c.x, c.y + 3, 6, 2, 0.35);
  rectInk(ctx, c.x - 5, c.y, 10, 3, BRASS, 1, 1.2);
  drawCandleStick(ctx, c.x, c.y, 9);
}

/** The ledger's lectern: a closed leather book on a stand, with one candle. */
function drawLedgerLectern(ctx: Ctx): void {
  const { x, y } = LEDGER;
  contactShadow(ctx, x, y + 5, 20, 6, 0.4);
  ellipseInk(ctx, x, y + 3, 13, 4, '#3b1f17', 1.6);
  rectInk(ctx, x - 4, y - 8, 8, 12, '#5b2f22', 1, 1.8);
  polyInk(
    ctx,
    [
      [x - 20, y - 8],
      [x + 20, y - 8],
      [x + 15, y - 24],
      [x - 15, y - 24],
    ],
    '#7a4330',
    2,
  );
  // The closed ledger: dark leather, a brass band and a clasp.
  rectInk(ctx, x - 13, y - 22, 26, 12, '#3a1d22', 1.5, 1.8);
  line(ctx, x - 9, y - 21, x - 9, y - 11, BRASS, 1);
  rectInk(ctx, x + 8, y - 18, 4, 4, BRASS, 1, 1);
  // One candle on the right. Its flame is drawn each frame.
  contactShadow(ctx, x + 22, y - 1, 5, 2, 0.35);
  rectInk(ctx, x + 18, y - 5, 8, 3, BRASS, 1, 1.2);
  drawCandleStick(ctx, x + 22, y - 5, 9);
}

/** The book on the desk: open and glowing once there are specs, shut when there are none. */
function drawBook(ctx: Ctx, x: number, y: number, view: LecternView): void {
  if (!view.hasSpecs) {
    drawShutBook(ctx, x, y);
    return;
  }
  polyInk(
    ctx,
    [
      [x - 15, y - 10],
      [x - 1, y - 11],
      [x - 1, y - 22],
      [x - 13, y - 22],
    ],
    '#f5ead2',
    1.4,
  );
  polyInk(
    ctx,
    [
      [x + 1, y - 11],
      [x + 15, y - 10],
      [x + 13, y - 22],
      [x + 1, y - 22],
    ],
    '#e8d7b2',
    1.4,
  );
  ctx.strokeStyle = 'rgba(43,29,20,0.55)';
  ctx.lineWidth = 0.8;
  for (let i = 0; i < 4; i += 1) {
    const ly = y - 20 + i * 2.6;
    ctx.beginPath();
    ctx.moveTo(x - 12, ly);
    ctx.lineTo(x - 3, ly);
    ctx.moveTo(x + 3, ly);
    ctx.lineTo(x + 12, ly);
    ctx.stroke();
  }
  drawBookGlow(ctx, x, y, view.doneFraction);
}

function drawShutBook(ctx: Ctx, x: number, y: number): void {
  rectInk(ctx, x - 14, y - 21, 28, 11, '#4a2c1e', 1.5, 1.8);
  line(ctx, x - 9, y - 20, x - 9, y - 11, BRASS, 1);
  line(ctx, x + 9, y - 20, x + 9, y - 11, BRASS, 1);
}

/** A warm glow over the open book. Its strength is the featured spec's done fraction, so 0 gives no glow. */
function drawBookGlow(ctx: Ctx, x: number, y: number, fraction: number): void {
  if (fraction <= 0) {
    return;
  }
  const cy = y - 16;
  const radius = 26;
  const glow = ctx.createRadialGradient(x, cy, 0, x, cy, radius);
  glow.addColorStop(0, `rgba(242,180,90,${0.6 * fraction})`);
  glow.addColorStop(1, 'rgba(242,180,90,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, cy, radius, 0, Math.PI * 2);
  ctx.fill();
}

/** Ribbon x offsets from the lectern centre, for requirements, design and tasks. */
const RIBBON_OFFSETS = [-8, 0, 8] as const;
/** Ribbon colours, one per file, shown while there are specs. */
const RIBBON_LIT = ['#efe4cc', '#d6b26e', '#2f7a55'] as const;
/** Ribbon colour when there are no specs. */
const RIBBON_UNLIT = '#4a3f47';
/** Length of a ribbon below the book's lower edge when its file exists, and when it does not. */
const RIBBON_FULL = 13;
const RIBBON_STUB = 4;

function drawRibbons(ctx: Ctx, x: number, y: number, view: LecternView): void {
  for (let i = 0; i < RIBBON_OFFSETS.length; i += 1) {
    const colour = view.hasSpecs ? RIBBON_LIT[i] : RIBBON_UNLIT;
    const length = view.ribbons[i] ? RIBBON_FULL : RIBBON_STUB;
    rectInk(ctx, x + RIBBON_OFFSETS[i] - 1.2, y - 10, 2.4, length, colour, 0, 0.8);
  }
}

/** A rose wax seal on the ribbons, lit when any spec is stale. */
function drawSeal(ctx: Ctx, x: number, y: number): void {
  const radius = 3.4;
  const wax = ctx.createRadialGradient(x - 1, y - 1, 0.5, x, y, radius);
  wax.addColorStop(0, '#ff8da2');
  wax.addColorStop(0.6, '#c95a71');
  wax.addColorStop(1, '#7a2437');
  ellipseInk(ctx, x, y, radius, radius, wax, 1.1);
}

/** Book colours for the stacks. None is rose: rose is for the seal only. */
const STACK_COLOURS = ['#7a2437', '#2f4a3a', '#c98b3a', '#4b2f5e', '#5e3d24', '#d9c9a0'] as const;
const STAGE_ORDER: readonly Stage[] = ['requirements', 'design', 'tasks', 'built'];
/** Stacks sit on the floor to the right of the lectern, between the candle and the station. */
const STACK_X = 732;
const STACK_STEP = 11;
const STACK_BASE = 458;
const STACK_BOOK_W = 9;
const STACK_BOOK_H = 3;

function drawBookStacks(ctx: Ctx, stages: Readonly<Record<Stage, number>>): void {
  STAGE_ORDER.forEach((stage, column) => {
    const count = stages[stage];
    if (count === 0) {
      return;
    }
    const left = STACK_X + column * STACK_STEP;
    contactShadow(ctx, left + STACK_BOOK_W / 2, STACK_BASE + 0.5, 6.5, 1.6, 0.35);
    for (let k = 0; k < count; k += 1) {
      const colour = STACK_COLOURS[(column + k) % STACK_COLOURS.length];
      rectInk(ctx, left, STACK_BASE - (k + 1) * STACK_BOOK_H, STACK_BOOK_W, STACK_BOOK_H, colour, 0, 0.8);
    }
  });
}

