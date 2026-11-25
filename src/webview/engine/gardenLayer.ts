// The night garden, drawn once into an offscreen canvas: grass, the graveyard courtyard, the
// gravel path, hedges, jack-o'-lanterns, the iron fence and the lamp posts. Flat colours and ink.

import { mulberry32 } from '../../shared/characterGen';
import {
  ATRIUM_BOX,
  COURTYARD,
  FENCE_Y,
  FOREYARD,
  HOUSE_RECT,
  WORLD_H,
  WORLD_W,
  rectContains,
} from './geometry';
import { lampPostPositions, pumpkinPositions } from './lightSpots';
import { FLAGSTONE, GRASS, GRASS_DARK, GRASS_LIGHT, GRAVEL, STONE_CAP } from './palette';
import { INK, contactShadow, ellipseInk, fillInk, line, polyInk, rectInk, rrPath, type Ctx } from './primitives';
import { drawRookeryGround } from './rookeryLayer';

const IRON = '#2a2530';
const IRON_LIGHT = '#4a4150';
const HEDGE = '#1e3a22';
const HEDGE_LIGHT = '#2c4d2c';

export function drawGarden(ctx: Ctx): void {
  const rng = mulberry32(1126);
  const inHouse = (x: number, y: number): boolean =>
    rectContains(HOUSE_RECT, x, y) || rectContains(ATRIUM_BOX, x, y) || rectContains(FOREYARD, x, y);

  ctx.fillStyle = GRASS;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);

  // Mottled lawn.
  for (let i = 0; i < 700; i += 1) {
    const x = rng() * WORLD_W;
    const y = rng() * WORLD_H;
    ctx.fillStyle = rng() < 0.5 ? GRASS_DARK : GRASS_LIGHT;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.ellipse(x, y, 18 + rng() * 40, 8 + rng() * 18, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Grass tufts.
  ctx.lineWidth = 1;
  for (let i = 0; i < 1500; i += 1) {
    const x = rng() * WORLD_W;
    const y = rng() * WORLD_H;
    if (inHouse(x, y)) continue;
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

  drawCourtyard(ctx, rng);
  drawForeyardAndPath(ctx, rng);
  drawRookeryGround(ctx);

  // Trees along the margins.
  for (const [x, y] of [
    [34, 130],
    [40, 330],
    [32, 540],
    [44, 720],
  ] as const) {
    drawPine(ctx, x, y, 0.9 + rng() * 0.3);
  }
  for (const [x, y] of [
    [1366, 120],
    [1358, 320],
    [1368, 520],
    [1356, 720],
  ] as const) {
    drawPine(ctx, x, y, 0.9 + rng() * 0.3);
  }
  drawDeadTree(ctx, 250, 26, 0.55);
  drawDeadTree(ctx, 1150, 28, 0.6);

  // Hedges: in front of the wings and along the path.
  for (let x = 96; x < 500; x += 34) {
    drawBush(ctx, x, 604, 15, rng);
  }
  for (let x = 904; x < 1300; x += 34) {
    drawBush(ctx, x, 604, 15, rng);
  }
  for (let y = 620; y < 790; y += 26) {
    drawBush(ctx, 596, y, 15, rng);
    drawBush(ctx, 804, y, 15, rng);
  }
  for (let x = 60; x < 560; x += 40) {
    drawBush(ctx, x, 770, 17, rng);
  }
  for (let x = 840; x < 1340; x += 40) {
    drawBush(ctx, x, 770, 17, rng);
  }

  for (const p of pumpkinPositions()) {
    drawPumpkin(ctx, p.x, p.y);
  }

  drawFence(ctx);
  for (const p of lampPostPositions()) {
    drawLampPost(ctx, p.x, p.y);
  }
}

function drawCourtyard(ctx: Ctx, rng: () => number): void {
  const c = COURTYARD;
  // Flagstone floor.
  ctx.fillStyle = '#2f292d';
  ctx.fillRect(c.x, c.y, c.w, c.h);
  for (let row = 0; row < 5; row += 1) {
    let x = c.x + (row % 2) * 14;
    while (x < c.x + c.w) {
      const w = 26 + rng() * 14;
      ctx.fillStyle = rng() < 0.5 ? '#3a3236' : '#352e32';
      ctx.fillRect(x + 1, c.y + row * 20 + 1, w - 2, 18);
      x += w;
    }
  }
  // Moss patches.
  ctx.fillStyle = 'rgba(60,92,50,0.45)';
  for (let i = 0; i < 18; i += 1) {
    ctx.beginPath();
    ctx.ellipse(c.x + rng() * c.w, c.y + rng() * c.h, 8 + rng() * 10, 4 + rng() * 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Low north wall with caps.
  rectInk(ctx, c.x, c.y - 6, c.w, 12, STONE_CAP, 2, 2);
  for (let x = c.x + 12; x < c.x + c.w; x += 24) {
    line(ctx, x, c.y - 4, x, c.y + 4, INK, 1);
  }

  // Dead tree, then graves in front of it.
  drawDeadTree(ctx, 640, 118, 1);
  const graves: Array<[number, number, 'arch' | 'cross' | 'slab' | 'obelisk']> = [
    [566, 104, 'arch'],
    [598, 128, 'cross'],
    [706, 96, 'slab'],
    [760, 118, 'arch'],
    [812, 100, 'obelisk'],
    [848, 130, 'cross'],
  ];
  for (const [x, y, kind] of graves) {
    // A grass mound under each stone.
    ellipseInk(ctx, x, y + 3, 14, 5, '#243a24', 1.5);
    drawTombstone(ctx, x, y, kind);
  }
}

function drawTombstone(ctx: Ctx, x: number, y: number, kind: 'arch' | 'cross' | 'slab' | 'obelisk'): void {
  contactShadow(ctx, x, y + 1, 10, 3, 0.4);
  const stone = '#8b8189';
  const dark = '#6a6169';
  if (kind === 'arch') {
    ctx.beginPath();
    ctx.moveTo(x - 8, y);
    ctx.lineTo(x - 8, y - 16);
    ctx.arc(x, y - 16, 8, Math.PI, 0);
    ctx.lineTo(x + 8, y);
    ctx.closePath();
    fillInk(ctx, stone, 2);
    line(ctx, x - 3, y - 16, x + 3, y - 16, dark, 1.5);
    line(ctx, x, y - 19, x, y - 11, dark, 1.5);
  } else if (kind === 'cross') {
    rectInk(ctx, x - 3, y - 26, 6, 26, stone, 1, 2);
    rectInk(ctx, x - 9, y - 20, 18, 6, stone, 1, 2);
  } else if (kind === 'slab') {
    rectInk(ctx, x - 10, y - 18, 20, 18, stone, 2, 2);
    line(ctx, x - 6, y - 12, x + 6, y - 12, dark, 1.5);
    line(ctx, x - 6, y - 8, x + 3, y - 8, dark, 1.5);
  } else {
    polyInk(
      ctx,
      [
        [x - 7, y],
        [x - 5, y - 30],
        [x, y - 36],
        [x + 5, y - 30],
        [x + 7, y],
      ],
      stone,
      2,
    );
    line(ctx, x, y - 30, x, y - 4, dark, 1.5);
  }
  // Moss at the foot.
  ctx.fillStyle = 'rgba(60,92,50,0.7)';
  ctx.beginPath();
  ctx.ellipse(x - 3, y - 1, 5, 2, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** A bare tree. (x, y) is the base of the trunk. */
export function drawDeadTree(ctx: Ctx, x: number, y: number, scale: number): void {
  contactShadow(ctx, x, y + 2, 16 * scale, 5 * scale, 0.4);
  const bark = '#3b2c27';
  const limb = (x1: number, y1: number, x2: number, y2: number, w: number): void => {
    line(ctx, x1, y1, x2, y2, INK, w + 3);
    line(ctx, x1, y1, x2, y2, bark, w);
  };
  const s = scale;
  // Draw ink first for every limb, then bark, so joins read as one shape.
  const limbs: Array<[number, number, number, number, number]> = [
    [0, 0, 0, -34, 8],
    [0, -30, -16, -52, 5],
    [-16, -52, -30, -58, 3],
    [-16, -52, -20, -70, 3],
    [0, -34, 4, -58, 5],
    [4, -58, 18, -72, 3],
    [4, -58, -2, -78, 3],
    [2, -42, 22, -54, 4],
    [22, -54, 34, -52, 2.5],
  ];
  for (const [x1, y1, x2, y2, w] of limbs) {
    line(ctx, x + x1 * s, y + y1 * s, x + x2 * s, y + y2 * s, INK, w * s + 3);
  }
  for (const [x1, y1, x2, y2, w] of limbs) {
    line(ctx, x + x1 * s, y + y1 * s, x + x2 * s, y + y2 * s, bark, w * s);
  }
  // A knot hole.
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(x + 1 * s, y - 16 * s, 2 * s, 3 * s, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawPine(ctx: Ctx, x: number, y: number, scale: number): void {
  contactShadow(ctx, x, y + 4, 22 * scale, 7 * scale, 0.4);
  rectInk(ctx, x - 4 * scale, y - 8 * scale, 8 * scale, 14 * scale, '#3b2c27', 1, 2);
  const tiers: Array<[number, number, string]> = [
    [34, -6, '#15291a'],
    [28, -26, '#1a3320'],
    [22, -44, '#20402a'],
    [14, -60, '#274c31'],
  ];
  for (const [w, top, colour] of tiers) {
    polyInk(
      ctx,
      [
        [x - (w * scale) / 2 - 4 * scale, y + (top + 24) * scale],
        [x, y + top * scale - 14 * scale],
        [x + (w * scale) / 2 + 4 * scale, y + (top + 24) * scale],
      ],
      colour,
      2,
    );
  }
}

function drawBush(ctx: Ctx, x: number, y: number, r: number, rng: () => number): void {
  const bumps: Array<[number, number, number]> = [
    [0, 0, r],
    [-r * 0.7, r * 0.2, r * 0.7],
    [r * 0.7, r * 0.2, r * 0.7],
    [-r * 0.2, -r * 0.5, r * 0.65],
  ];
  contactShadow(ctx, x, y + r * 0.7, r * 1.4, r * 0.4, 0.35);
  for (const [dx, dy, br] of bumps) {
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, br, 0, Math.PI * 2);
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  for (const [dx, dy, br] of bumps) {
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, br, 0, Math.PI * 2);
    ctx.fillStyle = HEDGE;
    ctx.fill();
  }
  ctx.fillStyle = HEDGE_LIGHT;
  for (let i = 0; i < 4; i += 1) {
    ctx.beginPath();
    ctx.arc(x - r * 0.4 + rng() * r * 0.8, y - r * 0.5 + rng() * r * 0.5, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawForeyardAndPath(ctx: Ctx, rng: () => number): void {
  const f = FOREYARD;
  // Stone flags in front of the doors.
  ctx.fillStyle = FLAGSTONE;
  ctx.fillRect(f.x, f.y, f.w, f.h);
  for (let row = 0; row < 5; row += 1) {
    let x = f.x + (row % 2) * 18;
    while (x < f.x + f.w) {
      const w = 34 + rng() * 14;
      ctx.fillStyle = rng() < 0.5 ? '#554b51' : '#4f464c';
      ctx.fillRect(x + 1, f.y + row * 20 + 1, w - 2, 18);
      x += w;
    }
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(f.x, f.y, f.w, f.h);

  // Gravel path, widening slightly toward the gate.
  ctx.beginPath();
  ctx.moveTo(650, 590);
  ctx.lineTo(750, 590);
  ctx.lineTo(760, FENCE_Y + 4);
  ctx.lineTo(640, FENCE_Y + 4);
  ctx.closePath();
  fillInk(ctx, GRAVEL, 2);
  for (let i = 0; i < 520; i += 1) {
    const y = 592 + rng() * (FENCE_Y - 596);
    const half = 50 + ((y - 590) / (FENCE_Y - 590)) * 10;
    const x = 700 + (rng() * 2 - 1) * (half - 4);
    ctx.fillStyle = rng() < 0.5 ? '#867868' : '#4f463d';
    ctx.fillRect(x, y, 2, 1.5);
  }
  // Edging stones.
  for (let y = 598; y < FENCE_Y; y += 16) {
    const half = 50 + ((y - 590) / (FENCE_Y - 590)) * 10;
    ellipseInk(ctx, 700 - half - 2, y, 4, 3, '#7c7078', 1.2);
    ellipseInk(ctx, 700 + half + 2, y, 4, 3, '#7c7078', 1.2);
  }
}

function drawPumpkin(ctx: Ctx, x: number, y: number): void {
  contactShadow(ctx, x, y + 8, 11, 3.5, 0.4);
  // Ribs: three overlapping ellipses make the lobes.
  ellipseInk(ctx, x - 5, y, 7, 8.5, '#d9791f', 1.8);
  ellipseInk(ctx, x + 5, y, 7, 8.5, '#d9791f', 1.8);
  ellipseInk(ctx, x, y, 7, 9, '#e8892a', 1.8);
  // Stem.
  rectInk(ctx, x - 1.5, y - 13, 3, 5, '#4a5a2a', 1, 1.5);
  // Carved face: eyes and a jagged mouth.
  ctx.fillStyle = '#ffd27a';
  ctx.beginPath();
  ctx.moveTo(x - 5, y - 3);
  ctx.lineTo(x - 2, y - 3);
  ctx.lineTo(x - 3.5, y - 6);
  ctx.closePath();
  ctx.moveTo(x + 5, y - 3);
  ctx.lineTo(x + 2, y - 3);
  ctx.lineTo(x + 3.5, y - 6);
  ctx.closePath();
  ctx.moveTo(x - 5, y + 2);
  ctx.lineTo(x - 3, y + 5);
  ctx.lineTo(x - 1, y + 3);
  ctx.lineTo(x + 1, y + 5);
  ctx.lineTo(x + 3, y + 3);
  ctx.lineTo(x + 5, y + 2);
  ctx.lineTo(x + 3, y + 1);
  ctx.lineTo(x - 3, y + 1);
  ctx.closePath();
  ctx.fill();
}

function drawFence(ctx: Ctx): void {
  const railTop = FENCE_Y - 22;
  const railBottom = FENCE_Y - 6;
  const gapLeft = 640;
  const gapRight = 760;
  const segments: Array<[number, number]> = [
    [14, gapLeft],
    [gapRight, WORLD_W - 14],
  ];
  // Ink pass.
  for (const [from, to] of segments) {
    line(ctx, from, railTop, to, railTop, INK, 5);
    line(ctx, from, railBottom, to, railBottom, INK, 5);
    for (let x = from + 6; x < to; x += 11) {
      line(ctx, x, FENCE_Y, x, railTop - 8, INK, 4.5);
    }
  }
  // Iron pass.
  for (const [from, to] of segments) {
    line(ctx, from, railTop, to, railTop, IRON, 2);
    line(ctx, from, railBottom, to, railBottom, IRON, 2);
    for (let x = from + 6; x < to; x += 11) {
      line(ctx, x, FENCE_Y, x, railTop - 6, IRON, 2);
      ctx.fillStyle = IRON_LIGHT;
      ctx.beginPath();
      ctx.moveTo(x - 2.2, railTop - 6);
      ctx.lineTo(x, railTop - 11);
      ctx.lineTo(x + 2.2, railTop - 6);
      ctx.closePath();
      ctx.fill();
    }
  }
  // Gate pillars.
  for (const x of [gapLeft - 6, gapRight + 6]) {
    rectInk(ctx, x - 8, FENCE_Y - 38, 16, 40, '#6a5a5e', 2, 2);
    rectInk(ctx, x - 10, FENCE_Y - 44, 20, 8, '#8b8189', 2, 2);
    ellipseInk(ctx, x, FENCE_Y - 48, 4, 4, '#8b8189', 1.5);
  }
}

function drawLampPost(ctx: Ctx, x: number, y: number): void {
  contactShadow(ctx, x, y + 2, 9, 3, 0.4);
  rectInk(ctx, x - 5, y - 4, 10, 6, IRON, 1, 2);
  rectInk(ctx, x - 1.5, y - 32, 3, 30, IRON, 0, 2);
  // Lantern head.
  rrPath(ctx, x - 6, y - 46, 12, 14, 2);
  fillInk(ctx, '#f2c777', 2);
  polyInk(
    ctx,
    [
      [x - 8, y - 46],
      [x, y - 54],
      [x + 8, y - 46],
    ],
    IRON,
    2,
  );
  line(ctx, x, y - 46, x, y - 32, 'rgba(21,15,19,0.6)', 1);
}
