// The Rookery's still art. The ground (worn lawn, council ring, flagstone lane, feathers, pebbles,
// the earth under the tree) is painted into the garden layer once, by drawRookeryGround. The props
// (tree, council table with stools, bell post, two lantern poles, Roster_Board) are drawn once each
// into a small offscreen sprite, and the scene blits them. Positions come from rookeryGeometry.ts.

import { mulberry32 } from '../../shared/characterGen';
import { FOREYARD, type Rect } from './geometry';
import { drawDeadTree } from './gardenLayer';
import { BRASS_DARK, GRASS_DARK, GRASS_LIGHT, TABLE_WOOD, TABLE_WOOD_LIGHT } from './palette';
import { BRASS, INK, PARCHMENT_BOTTOM, PARCHMENT_TOP, contactShadow, ellipseInk, line, polyInk, rectInk, type Ctx } from './primitives';
import {
  BELL_HANG,
  BELL_POST,
  COUNCIL_RING,
  DECAL_SEED,
  FEATHER_COUNT,
  NEST,
  NEST_RADIUS,
  PEBBLE_COUNT,
  POLE_A,
  POLE_B,
  POLE_GLASS_RISE,
  ROOKERY_BLOCKERS,
  ROOKERY_FLOOR,
  ROOKERY_LANE,
  ROOKERY_TREE_BASE,
  ROOKERY_TREE_SCALE,
  ROSTER_CANDLE,
  ROSTER_PLATE,
  ROSTER_POST,
  STOOLS,
  STOOL_RADIUS,
  TABLE_CENTRE,
  TABLE_DRUM_BOTTOM,
  TABLE_RX,
  TABLE_RY,
} from './rookeryGeometry';

const IRON = '#2a2530';
const IRON_LIGHT = '#4a4150';
const STONE = '#8b8189';
const STONE_DARK = '#6a6169';
const STONE_DEEP = '#564e55';
const PATCH = '#202b1c';
const PATCH_LIGHT = '#2a3522';
const EARTH = '#2a241d';
const MOSS = 'rgba(60,92,50,0.45)';
const GLASS_UNLIT = '#2c2631';
const SLATE = '#2b2830';

/** Where the candle's wick is: the scene puts its flame and light here. */
export const ROSTER_WICK = { x: ROSTER_CANDLE.x, y: ROSTER_CANDLE.y - 9 } as const;
/** The centre of a pole's lantern glass. */
export function poleGlass(base: { x: number; y: number }): { x: number; y: number } {
  return { x: base.x, y: base.y - POLE_GLASS_RISE };
}

// ---------------------------------------------------------------------------------------------
// Ground
// ---------------------------------------------------------------------------------------------

/** The part of the lane that is painted: south of the foreyard, so the foreyard's flags are left alone. */
const LANE_PAINT: Rect = {
  x: ROOKERY_LANE.x,
  y: FOREYARD.y + FOREYARD.h,
  w: ROOKERY_LANE.w,
  h: ROOKERY_LANE.y + ROOKERY_LANE.h - (FOREYARD.y + FOREYARD.h),
};

/** Paints the Rookery's ground. Everything stays inside ROOKERY_FLOOR and the painted lane. */
export function drawRookeryGround(ctx: Ctx): void {
  const rng = mulberry32(DECAL_SEED + 1);
  ctx.save();
  ctx.beginPath();
  ctx.rect(ROOKERY_FLOOR.x, ROOKERY_FLOOR.y, ROOKERY_FLOOR.w, ROOKERY_FLOOR.h);
  ctx.rect(LANE_PAINT.x, LANE_PAINT.y, LANE_PAINT.w, LANE_PAINT.h);
  ctx.clip();

  paintLawnPatch(ctx, rng);
  paintCouncilRing(ctx, rng);
  paintNestGround(ctx, rng);
  paintLane(ctx, rng);
  paintDecals(ctx);

  ctx.restore();
}

function paintLawnPatch(ctx: Ctx, rng: () => number): void {
  const f = ROOKERY_FLOOR;
  const inset = 16;
  const left = f.x + inset;
  const top = f.y + inset;
  const right = f.x + f.w - inset;
  const bottom = f.y + f.h - inset;

  // Body of the patch, then a scalloped edge so it reads as trampled grass, not a rectangle.
  ctx.fillStyle = PATCH;
  ctx.fillRect(left, top, right - left, bottom - top);
  const blob = (x: number, y: number): void => {
    ctx.beginPath();
    ctx.ellipse(x, y, 8 + rng() * 5, 6 + rng() * 4, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let x = left; x <= right; x += 13) {
    blob(x, top + (rng() - 0.5) * 3);
    blob(x, bottom + (rng() - 0.5) * 3);
  }
  for (let y = top; y <= bottom; y += 13) {
    blob(left + (rng() - 0.5) * 3, y);
    blob(right + (rng() - 0.5) * 3, y);
  }

  // Worn middle, lighter where feet pass.
  ctx.fillStyle = PATCH_LIGHT;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.ellipse(f.x + f.w / 2, f.y + f.h / 2 + 4, f.w * 0.4, f.h * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();
  // A worn trail from the lane toward the council ring.
  ctx.fillStyle = '#34342a';
  ctx.globalAlpha = 0.5;
  for (let i = 0; i <= 12; i += 1) {
    const t = i / 12;
    ctx.beginPath();
    ctx.ellipse(548 - t * 140, 642 + t * 40 + Math.sin(t * 6) * 3, 10 + rng() * 4, 4 + rng() * 2, -0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Mottling and tufts, kept off the very edge.
  for (let i = 0; i < 40; i += 1) {
    ctx.fillStyle = rng() < 0.5 ? GRASS_DARK : GRASS_LIGHT;
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.ellipse(left + rng() * (right - left), top + rng() * (bottom - top), 8 + rng() * 14, 3 + rng() * 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1;
  for (let i = 0; i < 260; i += 1) {
    const x = left - 6 + rng() * (right - left + 12);
    const y = top - 6 + rng() * (bottom - top + 12);
    ctx.strokeStyle = rng() < 0.5 ? '#2a3f24' : '#0d150f';
    ctx.beginPath();
    ctx.moveTo(x - 2, y + 2);
    ctx.lineTo(x - 1, y - 2);
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x + 1, y - 3);
    ctx.moveTo(x + 2, y + 2);
    ctx.lineTo(x + 3, y - 1);
    ctx.stroke();
  }
}

function paintCouncilRing(ctx: Ctx, rng: () => number): void {
  const { centre, rx, ry } = COUNCIL_RING;
  // Bare earth inside the ring, with a soft darker rim.
  ctx.fillStyle = EARTH;
  ctx.beginPath();
  ctx.ellipse(centre.x, centre.y, rx - 4, ry - 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(7,6,10,0.28)';
  ctx.beginPath();
  ctx.ellipse(centre.x, centre.y + 1, rx - 12, ry - 8, 0, 0, Math.PI * 2);
  ctx.fill();
  // Specks of grit in the earth.
  for (let i = 0; i < 40; i += 1) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng());
    ctx.fillStyle = rng() < 0.5 ? '#3d352c' : '#1d1813';
    ctx.fillRect(centre.x + Math.cos(a) * (rx - 8) * d, centre.y + Math.sin(a) * (ry - 5) * d, 2, 1.5);
  }
  // A ring of stones, a few missing so it looks old. Drawn back to front.
  const count = 34;
  const stones: Array<{ x: number; y: number; w: number; h: number; c: string }> = [];
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.08;
    const keep = rng() > 0.14;
    const w = 2.6 + rng() * 1.8;
    const h = 1.8 + rng() * 1.2;
    const c = [STONE, STONE_DARK, '#7c7078'][Math.floor(rng() * 3)];
    if (keep) stones.push({ x: centre.x + Math.cos(a) * rx, y: centre.y + Math.sin(a) * ry, w, h, c });
  }
  stones.sort((a, b) => a.y - b.y);
  for (const s of stones) {
    contactShadow(ctx, s.x + 0.5, s.y + 1.4, s.w + 0.8, s.h * 0.6, 0.3);
    ellipseInk(ctx, s.x, s.y, s.w, s.h, s.c, 1.2);
  }
}

function paintNestGround(ctx: Ctx, rng: () => number): void {
  const x = ROOKERY_TREE_BASE.x;
  const y = ROOKERY_TREE_BASE.y;
  // Dark earth and leaf litter under the tree.
  ctx.fillStyle = 'rgba(21,15,19,0.55)';
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 3, 30, 9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = EARTH;
  ctx.beginPath();
  ctx.ellipse(x + 2, y + 2, 24, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Fallen twigs and a few dead leaves.
  for (let i = 0; i < 9; i += 1) {
    const tx = x - 26 + rng() * 54;
    const ty = y - 1 + rng() * 9;
    const a = (rng() - 0.5) * 1.6;
    const len = 4 + rng() * 6;
    line(ctx, tx - Math.cos(a) * len, ty - Math.sin(a) * len * 0.4, tx + Math.cos(a) * len, ty + Math.sin(a) * len * 0.4, INK, 2.2);
    line(ctx, tx - Math.cos(a) * len, ty - Math.sin(a) * len * 0.4, tx + Math.cos(a) * len, ty + Math.sin(a) * len * 0.4, '#5a4636', 1);
  }
  for (let i = 0; i < 7; i += 1) {
    ctx.fillStyle = rng() < 0.5 ? '#4a3524' : '#3a2a1f';
    ctx.beginPath();
    ctx.ellipse(x - 24 + rng() * 52, y + 1 + rng() * 7, 2.4, 1.3, rng() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = MOSS;
  ctx.beginPath();
  ctx.ellipse(x - 14, y + 5, 7, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
}

function paintLane(ctx: Ctx, rng: () => number): void {
  const r = LANE_PAINT;
  const bottom = r.y + r.h;
  // Worn ground under the flags.
  ctx.fillStyle = '#2d272b';
  ctx.fillRect(r.x, r.y, r.w, r.h);
  const rowH = 18;
  let row = 0;
  for (let y = r.y; y < bottom; y += rowH) {
    // Stones thin out toward the lawn so the lane frays into the patch.
    const fray = Math.max(0, (y + rowH - (bottom - 22)) / 22);
    let x = r.x + (row % 2) * 11 - 4;
    while (x < r.x + r.w) {
      const w = 22 + rng() * 10;
      if (rng() >= fray * 0.7) {
        const fill = rng() < 0.5 ? '#554b51' : '#4f464c';
        const sx = Math.max(r.x, x + 1);
        const sw = Math.min(r.x + r.w, x + w - 1) - sx;
        const sy = y + 1;
        const sh = Math.min(rowH - 2, bottom - sy);
        if (sw > 3 && sh > 3) {
          ctx.fillStyle = fill;
          ctx.fillRect(sx, sy, sw, sh);
          // Worn highlight on the north edge and a shadowed south edge.
          ctx.fillStyle = 'rgba(239,228,204,0.07)';
          ctx.fillRect(sx, sy, sw, 1.5);
          ctx.fillStyle = 'rgba(7,6,10,0.28)';
          ctx.fillRect(sx, sy + sh - 1.5, sw, 1.5);
          ctx.strokeStyle = 'rgba(21,15,19,0.75)';
          ctx.lineWidth = 1;
          ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
          if (rng() < 0.2) {
            line(ctx, sx + 3, sy + 4, sx + sw * 0.6, sy + sh - 4, 'rgba(21,15,19,0.55)', 0.8);
          }
        }
      }
      x += w;
    }
    row += 1;
  }
  // Moss in the joints.
  ctx.fillStyle = MOSS;
  for (let i = 0; i < 6; i += 1) {
    ctx.beginPath();
    ctx.ellipse(r.x + rng() * r.w, r.y + rng() * r.h, 4 + rng() * 5, 2 + rng() * 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Edging stones along both sides.
  for (let y = r.y + 6; y < bottom - 10; y += 16) {
    ellipseInk(ctx, r.x + 3, y + rng() * 3, 3.2, 2.6, '#7c7078', 1.2);
    ellipseInk(ctx, r.x + r.w - 3, y + rng() * 3, 3.2, 2.6, '#7c7078', 1.2);
  }
}

function paintDecals(ctx: Ctx): void {
  const rng = mulberry32(DECAL_SEED);
  const f = ROOKERY_FLOOR;
  const margin = 14;
  const clear = 10;
  const free = (x: number, y: number): boolean =>
    ROOKERY_BLOCKERS.every((b) => x < b.x - clear || x > b.x + b.w + clear || y < b.y - clear || y > b.y + b.h + clear);
  const spot = (): { x: number; y: number } => {
    let x = 0;
    let y = 0;
    for (let tries = 0; tries < 12; tries += 1) {
      x = f.x + margin + rng() * (f.w - margin * 2);
      y = f.y + margin + rng() * (f.h - margin * 2);
      if (free(x, y)) break;
    }
    return { x, y };
  };

  for (let i = 0; i < PEBBLE_COUNT; i += 1) {
    const p = spot();
    const rx = 1.5 + rng() * 1.8;
    const ry = rx * (0.6 + rng() * 0.25);
    const c = [STONE, STONE_DARK, '#7c7078'][Math.floor(rng() * 3)];
    contactShadow(ctx, p.x + 0.5, p.y + ry * 0.8, rx + 0.5, ry * 0.5, 0.3);
    ellipseInk(ctx, p.x, p.y, rx, ry, c, 1);
  }
  for (let i = 0; i < FEATHER_COUNT; i += 1) {
    const p = spot();
    const angle = rng() * Math.PI * 2;
    const length = 9 + rng() * 4;
    const width = 2.2 + rng() * 1;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    ctx.scale(1, 0.7);
    ctx.beginPath();
    ctx.moveTo(-length / 2, 0);
    ctx.quadraticCurveTo(0, -width * 1.6, length / 2, 0);
    ctx.quadraticCurveTo(0, width * 1.2, -length / 2, 0);
    ctx.closePath();
    ctx.fillStyle = '#221b2e';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.stroke();
    line(ctx, -length / 2 - 2, 0, length / 2 - 1, 0, '#6b5f86', 0.8);
    line(ctx, -length * 0.1, -width * 0.6, length * 0.3, -width * 0.2, 'rgba(185,170,255,0.45)', 0.8);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------------------------
// Prop sprites
// ---------------------------------------------------------------------------------------------

export interface RookerySprite {
  canvas: HTMLCanvasElement;
  /** Top-left corner and size in world units. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RookerySprites {
  tree: RookerySprite;
  /** The council table with its four stools. */
  table: RookerySprite;
  /** The post and arm. The bell hangs from the arm and is drawn by drawRookeryBell. */
  bellPost: RookerySprite;
  poleA: RookerySprite;
  poleB: RookerySprite;
  /** The slate board on its post, with the candle stand beside it. The flame is the scene's. */
  roster: RookerySprite;
}

function makeSprite(scale: number, rect: Rect, draw: (ctx: Ctx) => void): RookerySprite {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(rect.w * scale));
  canvas.height = Math.max(1, Math.ceil(rect.h * scale));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(scale, scale);
    ctx.translate(-rect.x, -rect.y);
    draw(ctx);
  }
  return { canvas, x: rect.x, y: rect.y, w: rect.w, h: rect.h };
}

/** Builds every prop sprite once, at the layer scale. */
export function makeRookerySprites(scale: number): RookerySprites {
  return {
    tree: makeSprite(scale, { x: ROOKERY_TREE_BASE.x - 52, y: ROOKERY_TREE_BASE.y - 100, w: 104, h: 112 }, drawTreeProp),
    table: makeSprite(scale, { x: TABLE_CENTRE.x - 44, y: TABLE_CENTRE.y - 18, w: 88, h: 52 }, drawTableProp),
    bellPost: makeSprite(scale, { x: BELL_POST.x - 12, y: BELL_POST.y - 48, w: 32, h: 60 }, drawBellPostProp),
    poleA: makeSprite(scale, poleRect(POLE_A), (ctx) => drawPoleProp(ctx, POLE_A.x, POLE_A.y)),
    poleB: makeSprite(scale, poleRect(POLE_B), (ctx) => drawPoleProp(ctx, POLE_B.x, POLE_B.y)),
    roster: makeSprite(scale, { x: ROSTER_POST.x - 28, y: ROSTER_PLATE.y - 8, w: 66, h: 60 }, drawRosterProp),
  };
}

/** Draws a sprite at its home place. */
export function drawRookerySprite(ctx: Ctx, sprite: RookerySprite): void {
  if (sprite.canvas.width > 0 && sprite.canvas.height > 0) {
    ctx.drawImage(sprite.canvas, sprite.x, sprite.y, sprite.w, sprite.h);
  }
}

/** Frees a sprite's pixels. */
export function disposeRookerySprites(sprites: RookerySprites): void {
  for (const s of [sprites.tree, sprites.table, sprites.bellPost, sprites.poleA, sprites.poleB, sprites.roster]) {
    s.canvas.width = 0;
    s.canvas.height = 0;
  }
}

function poleRect(base: { x: number; y: number }): Rect {
  return { x: base.x - 12, y: base.y - POLE_GLASS_RISE - 22, w: 24, h: POLE_GLASS_RISE + 32 };
}

/** Thin wood grain lines inside a rectangle. */
function grain(ctx: Ctx, x: number, y: number, w: number, h: number, vertical: boolean, rng: () => number, alpha = 0.4): void {
  const count = Math.max(2, Math.round((vertical ? w : h) / 2.6));
  ctx.strokeStyle = `rgba(21,15,19,${alpha})`;
  ctx.lineWidth = 0.7;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i += 1) {
    const t = (i + 0.5) / count;
    const wob = (rng() - 0.5) * 1.4;
    ctx.beginPath();
    if (vertical) {
      const gx = x + t * w;
      ctx.moveTo(gx, y);
      ctx.quadraticCurveTo(gx + wob, y + h / 2, gx, y + h);
    } else {
      const gy = y + t * h;
      ctx.moveTo(x, gy);
      ctx.quadraticCurveTo(x + w / 2, gy + wob, x + w, gy);
    }
    ctx.stroke();
  }
}

function drawTreeProp(ctx: Ctx): void {
  drawDeadTree(ctx, ROOKERY_TREE_BASE.x, ROOKERY_TREE_BASE.y, ROOKERY_TREE_SCALE);
  // A nest of twigs in the fork.
  const rng = mulberry32(DECAL_SEED + 10);
  const r = NEST_RADIUS + 1;
  ellipseInk(ctx, NEST.x, NEST.y + 2, r, 4.4, '#4a3a2c', 1.8);
  for (let i = 0; i < 9; i += 1) {
    const a = rng() * Math.PI * 2;
    const x1 = NEST.x + Math.cos(a) * r * 0.9;
    const y1 = NEST.y + 2 + Math.sin(a) * 3.6;
    const x2 = NEST.x + Math.cos(a + 0.9) * r * 0.5;
    const y2 = NEST.y + 2 + Math.sin(a + 0.9) * 2;
    line(ctx, x1, y1, x2, y2, '#6b5240', 1);
  }
  ctx.fillStyle = '#1b1410';
  ctx.beginPath();
  ctx.ellipse(NEST.x, NEST.y + 0.6, r - 2.6, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawTableProp(ctx: Ctx): void {
  const rng = mulberry32(DECAL_SEED + 11);
  const { x: cx, y: cy } = TABLE_CENTRE;
  const sideH = TABLE_DRUM_BOTTOM - TABLE_RY - cy;

  contactShadow(ctx, cx + 3, TABLE_DRUM_BOTTOM + 1, TABLE_RX + 8, 8, 0.4);

  // Drum: the stone side, a half ellipse below the top. The stools sit south of it and come last.
  ctx.beginPath();
  ctx.moveTo(cx - TABLE_RX, cy);
  ctx.lineTo(cx - TABLE_RX, cy + sideH);
  ctx.ellipse(cx, cy + sideH, TABLE_RX, TABLE_RY, 0, Math.PI, 0, true);
  ctx.lineTo(cx + TABLE_RX, cy);
  ctx.closePath();
  const drum = ctx.createLinearGradient(cx - TABLE_RX, 0, cx + TABLE_RX, 0);
  drum.addColorStop(0, STONE_DARK);
  drum.addColorStop(0.45, '#7a7078');
  drum.addColorStop(1, STONE_DEEP);
  ctx.fillStyle = drum;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Mortar lines in the drum.
  for (let i = -3; i <= 3; i += 1) {
    const x = cx + i * 9;
    const y0 = cy + TABLE_RY * Math.sqrt(Math.max(0, 1 - ((x - cx) / TABLE_RX) ** 2));
    line(ctx, x, y0 + 1, x, y0 + sideH - 1, 'rgba(21,15,19,0.4)', 1);
  }
  // Moss at the foot.
  ctx.fillStyle = MOSS;
  ctx.beginPath();
  ctx.ellipse(cx - 18, cy + sideH + TABLE_RY * 0.85, 8, 2.4, 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Top slab.
  const topGrad = ctx.createLinearGradient(cx - TABLE_RX, cy - TABLE_RY, cx + TABLE_RX, cy + TABLE_RY);
  topGrad.addColorStop(0, '#9b919a');
  topGrad.addColorStop(1, STONE);
  ellipseInk(ctx, cx, cy, TABLE_RX, TABLE_RY, topGrad, 2);
  // A brass inlay ring and carved marks around it.
  ctx.beginPath();
  ctx.ellipse(cx, cy, TABLE_RX - 6, TABLE_RY - 2.6, 0, 0, Math.PI * 2);
  ctx.strokeStyle = BRASS_DARK;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    const x = cx + Math.cos(a) * (TABLE_RX - 3);
    const y = cy + Math.sin(a) * (TABLE_RY - 1.3);
    line(ctx, x - Math.cos(a) * 1.4, y - Math.sin(a) * 0.6, x + Math.cos(a) * 1.4, y + Math.sin(a) * 0.6, STONE_DEEP, 1);
  }
  // Hairline cracks and a pale highlight on the north-west rim.
  line(ctx, cx - 10, cy - 3, cx - 3, cy + 1, 'rgba(21,15,19,0.5)', 0.9);
  line(ctx, cx - 3, cy + 1, cx + 1, cy + 5, 'rgba(21,15,19,0.5)', 0.9);
  line(ctx, cx + 14, cy - 2, cx + 20, cy + 2, 'rgba(21,15,19,0.4)', 0.8);
  ctx.beginPath();
  ctx.ellipse(cx, cy, TABLE_RX - 1.5, TABLE_RY - 1, 0, Math.PI * 1.05, Math.PI * 1.55);
  ctx.strokeStyle = 'rgba(239,228,204,0.28)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Wax drips and a dark ring stain on the stone.
  ctx.fillStyle = 'rgba(239,228,204,0.55)';
  ctx.beginPath();
  ctx.ellipse(cx + 1, cy - 1, 2.6, 1.1, 0, 0, Math.PI * 2);
  ctx.fill();

  // Log stools, nearest the back first.
  const stools = [...STOOLS].sort((a, b) => a.y - b.y);
  for (const s of stools) {
    drawStool(ctx, s.x, s.y, rng);
  }
}

/** A cut-log stool whose foot centre is (x, y). */
function drawStool(ctx: Ctx, x: number, y: number, rng: () => number): void {
  const r = STOOL_RADIUS;
  const top = y - 6;
  contactShadow(ctx, x + 1.5, y + 1, r + 3, 2.6, 0.4);
  ctx.beginPath();
  ctx.moveTo(x - r, top);
  ctx.lineTo(x - r, y);
  ctx.ellipse(x, y, r, 2.5, 0, Math.PI, 0, true);
  ctx.lineTo(x + r, top);
  ctx.closePath();
  ctx.fillStyle = TABLE_WOOD;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.stroke();
  grain(ctx, x - r + 1, top + 1, r * 2 - 2, y - top, true, rng, 0.45);
  // Cut top with growth rings.
  ellipseInk(ctx, x, top, r, 2.6, TABLE_WOOD_LIGHT, 1.6);
  ctx.strokeStyle = 'rgba(21,15,19,0.45)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.ellipse(x, top, r * 0.62, 1.6, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x, top, r * 0.25, 0.8, 0, 0, Math.PI * 2);
  ctx.stroke();
}

function drawBellPostProp(ctx: Ctx): void {
  const rng = mulberry32(DECAL_SEED + 12);
  const x = BELL_POST.x;
  const base = BELL_POST.y;
  const topY = 668;
  contactShadow(ctx, x + 2, base + 1, 9, 3, 0.4);
  // Footing stone.
  rectInk(ctx, x - 6, base - 5, 12, 6, STONE_DARK, 2, 1.8);
  line(ctx, x - 3, base - 4, x - 3, base - 1, 'rgba(21,15,19,0.4)', 0.8);
  // Post.
  rectInk(ctx, x - 2.5, topY, 5, base - topY - 3, TABLE_WOOD, 1, 1.8);
  grain(ctx, x - 1.5, topY + 2, 3, base - topY - 8, true, rng, 0.5);
  rectInk(ctx, x - 4.5, topY, 9, 4, TABLE_WOOD_LIGHT, 1.5, 1.8);
  // Arm, with a brace, that the bell hangs from.
  rectInk(ctx, x + 2, topY + 3, BELL_HANG.x - x + 6, 4.4, TABLE_WOOD, 1, 1.8);
  grain(ctx, x + 3, topY + 4.2, BELL_HANG.x - x + 4, 2.2, false, rng, 0.5);
  line(ctx, x + 2.5, topY + 14, x + 9, topY + 7, INK, 3.4);
  line(ctx, x + 2.5, topY + 14, x + 9, topY + 7, TABLE_WOOD, 1.8);
  // Brass hook and ring under the arm.
  ellipseInk(ctx, BELL_HANG.x, topY + 8.6, 1.8, 1.8, BRASS, 1.2);
}

/** The bell. Hang it from (BELL_HANG.x, BELL_HANG.y - 4); `swing` is an angle in radians. */
export function drawRookeryBell(ctx: Ctx, swing = 0): void {
  const px = BELL_HANG.x;
  const py = BELL_HANG.y - 4;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(swing);
  // Crown loop.
  ctx.beginPath();
  ctx.arc(0, 1, 2, Math.PI, 0);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // Body.
  ctx.beginPath();
  ctx.moveTo(-2.8, 2);
  ctx.quadraticCurveTo(-3.4, 7, -6, 10);
  ctx.lineTo(6, 10);
  ctx.quadraticCurveTo(3.4, 7, 2.8, 2);
  ctx.closePath();
  const g = ctx.createLinearGradient(-6, 0, 6, 0);
  g.addColorStop(0, BRASS_DARK);
  g.addColorStop(0.4, '#e3c577');
  g.addColorStop(1, BRASS_DARK);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.stroke();
  line(ctx, -5, 8.2, 5, 8.2, 'rgba(21,15,19,0.45)', 0.8);
  // Clapper.
  ellipseInk(ctx, 0, 11.2, 1.5, 1.5, IRON_LIGHT, 1);
  ctx.restore();
}

function drawPoleProp(ctx: Ctx, bx: number, by: number): void {
  const cy = by - POLE_GLASS_RISE;
  contactShadow(ctx, bx + 2, by + 1, 8, 2.8, 0.4);
  // Foot plate and shaft.
  rectInk(ctx, bx - 4.5, by - 4, 9, 5, IRON, 1.5, 1.8);
  rectInk(ctx, bx - 1.6, cy + 9, 3.2, by - cy - 12, IRON, 0.8, 1.8);
  line(ctx, bx - 0.5, cy + 12, bx - 0.5, by - 6, IRON_LIGHT, 0.8);
  // Collars on the shaft.
  rectInk(ctx, bx - 3, by - 12, 6, 2.6, IRON_LIGHT, 1, 1.4);
  // Lantern cage: base plate, unlit glass, cap and ring.
  rectInk(ctx, bx - 6.5, cy + 7, 13, 3.2, IRON, 1, 1.6);
  rectInk(ctx, bx - 5, cy - 7, 10, 14, GLASS_UNLIT, 2, 1.8);
  line(ctx, bx - 1.7, cy - 7, bx - 1.7, cy + 7, 'rgba(21,15,19,0.8)', 1);
  line(ctx, bx + 1.7, cy - 7, bx + 1.7, cy + 7, 'rgba(21,15,19,0.8)', 1);
  line(ctx, bx - 3.8, cy - 5, bx - 3.8, cy - 1, 'rgba(185,170,255,0.25)', 1);
  polyInk(
    ctx,
    [
      [bx - 7.5, cy - 7],
      [bx, cy - 14],
      [bx + 7.5, cy - 7],
    ],
    IRON,
    1.8,
  );
  ellipseInk(ctx, bx, cy - 16, 2.3, 2.3, IRON_LIGHT, 1.4);
}

function drawRosterProp(ctx: Ctx): void {
  const rng = mulberry32(DECAL_SEED + 13);
  const p = ROSTER_PLATE;
  const px = ROSTER_POST.x;
  const py = ROSTER_POST.y;
  contactShadow(ctx, px + 2, py + 2, 11, 3, 0.4);
  // Post on a small stone.
  rectInk(ctx, px - 6, py - 3, 12, 5, STONE_DARK, 1.5, 1.8);
  rectInk(ctx, px - 2.5, p.y + p.h - 2, 5, py - (p.y + p.h) + 0, TABLE_WOOD, 1, 1.8);
  grain(ctx, px - 1.5, p.y + p.h, 3, py - p.y - p.h - 3, true, rng, 0.5);

  // Frame and slate.
  rectInk(ctx, p.x - 3, p.y - 3, p.w + 6, p.h + 6, TABLE_WOOD, 2, 2);
  grain(ctx, p.x - 2, p.y - 2, p.w + 4, 2, false, rng, 0.5);
  grain(ctx, p.x - 2, p.y + p.h, p.w + 4, 2, false, rng, 0.5);
  rectInk(ctx, p.x, p.y, p.w, p.h, SLATE, 1, 1.6);
  ctx.fillStyle = 'rgba(239,228,204,0.06)';
  ctx.fillRect(p.x + 1, p.y + 1, p.w - 2, 5);
  // Chalked lines of names, and a tiny crow in the corner.
  for (let i = 0; i < 3; i += 1) {
    const y = p.y + 8 + i * 6.5;
    const w = 14 + rng() * 10;
    line(ctx, p.x + 5, y, p.x + 5 + w, y, 'rgba(203,189,164,0.55)', 1);
  }
  const cx = p.x + p.w - 8;
  const cyy = p.y + 7;
  ctx.fillStyle = 'rgba(203,189,164,0.75)';
  ctx.beginPath();
  ctx.ellipse(cx, cyy, 3.2, 2.1, -0.2, 0, Math.PI * 2);
  ctx.moveTo(cx + 2.4, cyy - 1.6);
  ctx.lineTo(cx + 5, cyy - 0.4);
  ctx.lineTo(cx + 2.6, cyy);
  ctx.fill();
  // A pinned scrap of parchment.
  const scrap = ctx.createLinearGradient(0, p.y + 14, 0, p.y + 24);
  scrap.addColorStop(0, PARCHMENT_TOP);
  scrap.addColorStop(1, PARCHMENT_BOTTOM);
  rectInk(ctx, p.x + p.w - 15, p.y + 14, 9, 8, scrap, 0.5, 1.2);
  ctx.fillStyle = BRASS;
  ctx.beginPath();
  ctx.arc(p.x + p.w - 10.5, p.y + 15.2, 1, 0, Math.PI * 2);
  ctx.fill();
  // Nail heads in the frame corners.
  for (const [nx, ny] of [
    [p.x - 1.2, p.y - 1.2],
    [p.x + p.w + 1.2, p.y - 1.2],
    [p.x - 1.2, p.y + p.h + 1.2],
    [p.x + p.w + 1.2, p.y + p.h + 1.2],
  ] as const) {
    ctx.fillStyle = IRON_LIGHT;
    ctx.beginPath();
    ctx.arc(nx, ny, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Candle stand beside the board: iron spike, brass dish, a wax stub.
  const cx2 = ROSTER_CANDLE.x;
  const cy2 = ROSTER_CANDLE.y;
  contactShadow(ctx, cx2 + 1, cy2 + 6, 5, 1.8, 0.4);
  line(ctx, cx2, cy2 + 1, cx2, cy2 + 6, INK, 3);
  line(ctx, cx2, cy2 + 1, cx2, cy2 + 6, IRON, 1.4);
  ctx.beginPath();
  ctx.ellipse(cx2, cy2, 4.6, 1.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = BRASS;
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = INK;
  ctx.stroke();
  rectInk(ctx, cx2 - 1.7, cy2 - 7, 3.4, 7, '#efe4cc', 0.8, 1.3);
  line(ctx, cx2 + 0.4, cy2 - 7, cx2 + 0.4, cy2 - 8.6, INK, 1);
}
