// The house shell, drawn once: floors, rugs, walls, windows, doors, the atrium's floor and carpet,
// the hearth's stonework and the front doors. Furniture goes on a separate layer.

import { mulberry32 } from '../../shared/characterGen';
import {
  ATRIUM_BOX,
  ATRIUM_FLOOR,
  FRONT_DOOR,
  GRAND_CARPET,
  HEARTH,
  ROOM_H,
  ROOM_W,
  SLOTS,
  WALL_FACE,
  WALL_T,
  roomLayout,
  type Rect,
  type RoomLayout,
} from './geometry';
import { BRASS_DARK, CLOSED_STYLE, STONE_CAP, THEME_STYLES, WALL_SIDE, type FloorKind, type ThemeStyle } from './palette';
import { BRASS, INK, ellipseInk, fillInk, line, polyInk, rectInk, rrPath, type Ctx } from './primitives';
import type { RoomSpec } from './layers';
import { bevel, crack, speckle, toneWash, weave, woodGrain } from './materials';

export function drawShell(ctx: Ctx, rooms: ReadonlyArray<RoomSpec | null>): void {
  for (const slot of SLOTS) {
    const spec = rooms[slot];
    drawRoomShell(ctx, roomLayout(slot), spec);
  }
  drawAtriumShell(ctx);
}

// ---------------------------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------------------------

function drawRoomShell(ctx: Ctx, layout: RoomLayout, spec: RoomSpec | null): void {
  const style = spec ? THEME_STYLES[spec.theme] : CLOSED_STYLE;
  const rng = mulberry32(7000 + layout.slot * 31);
  const r = layout.rect;
  const f = layout.floor;

  // Floor.
  ctx.save();
  ctx.beginPath();
  ctx.rect(f.x, r.y + WALL_FACE - 2, f.w, f.h + 2);
  ctx.clip();
  paintFloor(ctx, style.floor, { x: f.x, y: r.y + WALL_FACE - 2, w: f.w, h: f.h + 2 }, style.floorA, style.floorB, rng);
  ctx.restore();

  if (!spec) {
    wearFloor(ctx, layout, rng);
  }
  drawRug(ctx, layout, style);
  drawMoonPatches(ctx, layout);

  drawWalls(ctx, layout, style);
  drawWindows(ctx, layout);
  drawRoomDoor(ctx, layout, spec === null);

  if (!spec) {
    // A closed wing sits under years of dust: a grey haze over the whole room.
    ctx.fillStyle = 'rgba(70,64,76,0.16)';
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
}

/** Scuffs, stains and a film of dust on the floor of a closed wing. */
function wearFloor(ctx: Ctx, layout: RoomLayout, rng: () => number): void {
  const f = layout.floor;
  ctx.fillStyle = 'rgba(128,118,108,0.1)';
  ctx.fillRect(f.x, f.y, f.w, f.h);
  for (let i = 0; i < 14; i += 1) {
    const x = f.x + 10 + rng() * (f.w - 20);
    const y = f.y + 10 + rng() * (f.h - 20);
    ctx.strokeStyle = rng() < 0.5 ? 'rgba(21,15,19,0.18)' : 'rgba(190,180,168,0.1)';
    ctx.lineWidth = 1 + rng();
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 10 + rng() * 14, y + (rng() - 0.5) * 8, x + 20 + rng() * 26, y + (rng() - 0.5) * 6);
    ctx.stroke();
  }
  for (let i = 0; i < 3; i += 1) {
    const x = f.x + 40 + rng() * (f.w - 80);
    const y = f.y + 30 + rng() * (f.h - 60);
    ctx.fillStyle = 'rgba(21,15,19,0.12)';
    ctx.beginPath();
    ctx.ellipse(x, y, 8 + rng() * 12, 4 + rng() * 5, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintFloor(ctx: Ctx, kind: FloorKind, r: Rect, a: string, b: string, rng: () => number): void {
  ctx.fillStyle = a;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(21,15,19,0.45)';

  if (kind === 'checker') {
    const s = 20;
    for (let y = 0; y * s < r.h; y += 1) {
      for (let x = 0; x * s < r.w; x += 1) {
        const light = (x + y) % 2 === 0;
        const tile = { x: r.x + x * s, y: r.y + y * s, w: s, h: s };
        ctx.fillStyle = light ? a : b;
        ctx.fillRect(tile.x, tile.y, s, s);
        toneWash(ctx, tile, rng, 0.05);
        bevel(ctx, tile, light ? 0.14 : 0.07, light ? 0.16 : 0.26);
        if (rng() < 0.22) {
          // A vein in the marble.
          ctx.strokeStyle = light ? 'rgba(21,15,19,0.1)' : 'rgba(255,236,200,0.07)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(tile.x + rng() * s, tile.y);
          ctx.quadraticCurveTo(tile.x + rng() * s, tile.y + s / 2, tile.x + rng() * s, tile.y + s);
          ctx.stroke();
        }
      }
    }
    return;
  }

  if (kind === 'parquet') {
    const s = 24;
    for (let gy = 0; gy * s < r.h; gy += 1) {
      for (let gx = 0; gx * s < r.w; gx += 1) {
        const horizontal = (gx + gy) % 2 === 0;
        for (let k = 0; k < 4; k += 1) {
          ctx.fillStyle = (k + gx) % 2 === 0 ? a : b;
          if (horizontal) {
            ctx.fillRect(r.x + gx * s, r.y + gy * s + k * 6, s, 6);
          } else {
            ctx.fillRect(r.x + gx * s + k * 6, r.y + gy * s, 6, s);
          }
        }
        const cell = { x: r.x + gx * s, y: r.y + gy * s, w: s, h: s };
        for (let k = 0; k < 4; k += 1) {
          const strip = horizontal ? { x: cell.x, y: cell.y + k * 6, w: s, h: 6 } : { x: cell.x + k * 6, y: cell.y, w: 6, h: s };
          toneWash(ctx, strip, rng, 0.06);
          woodGrain(ctx, strip, rng, horizontal ? 'x' : 'y', 2, 0.8);
        }
        ctx.strokeRect(cell.x, cell.y, s, s);
      }
    }
    return;
  }

  if (kind === 'planks') {
    const h = 14;
    for (let row = 0; row * h < r.h; row += 1) {
      ctx.fillStyle = row % 2 === 0 ? a : b;
      ctx.fillRect(r.x, r.y + row * h, r.w, h);
      line(ctx, r.x, r.y + row * h, r.x + r.w, r.y + row * h, 'rgba(21,15,19,0.5)', 1);
      let x = r.x + rng() * 80;
      let from = r.x;
      while (from < r.x + r.w) {
        const to = Math.min(r.x + r.w, x);
        const board = { x: from, y: r.y + row * h + 1, w: to - from, h: h - 1 };
        if (board.w > 0) {
          toneWash(ctx, board, rng, 0.07);
          woodGrain(ctx, board, rng, 'x', 4, 1);
        }
        if (to < r.x + r.w) {
          line(ctx, to, r.y + row * h, to, r.y + (row + 1) * h, 'rgba(21,15,19,0.4)', 1);
          // Nail heads at the board's end.
          ctx.fillStyle = 'rgba(21,15,19,0.45)';
          ctx.fillRect(to - 3, r.y + row * h + 3, 1.3, 1.3);
          ctx.fillRect(to - 3, r.y + row * h + h - 4, 1.3, 1.3);
        }
        from = to;
        x += 70 + rng() * 60;
      }
    }
    return;
  }

  if (kind === 'wide') {
    const w = 26;
    for (let col = 0; col * w < r.w; col += 1) {
      ctx.fillStyle = col % 2 === 0 ? a : b;
      ctx.fillRect(r.x + col * w, r.y, w, r.h);
      line(ctx, r.x + col * w, r.y, r.x + col * w, r.y + r.h, 'rgba(21,15,19,0.5)', 1);
      let y = r.y + rng() * 60;
      let from = r.y;
      while (from < r.y + r.h) {
        const to = Math.min(r.y + r.h, y);
        const board = { x: r.x + col * w + 1, y: from, w: w - 1, h: to - from };
        if (board.h > 0) {
          toneWash(ctx, board, rng, 0.07);
          woodGrain(ctx, board, rng, 'y', 3, 1);
        }
        if (to < r.y + r.h) {
          line(ctx, r.x + col * w, to, r.x + (col + 1) * w, to, 'rgba(21,15,19,0.35)', 1);
        }
        from = to;
        y += 60 + rng() * 50;
      }
    }
    return;
  }

  // Flagstone: rows of stones of varied size.
  let y = r.y;
  while (y < r.y + r.h) {
    const h = 24 + rng() * 10;
    let x = r.x - rng() * 30;
    while (x < r.x + r.w) {
      const w = 40 + rng() * 30;
      ctx.fillStyle = rng() < 0.5 ? a : b;
      ctx.fillRect(x, y, w, h);
      const stone = { x, y, w, h };
      toneWash(ctx, stone, rng, 0.08);
      speckle(ctx, stone, rng, 6);
      bevel(ctx, stone, 0.1, 0.2);
      if (rng() < 0.12) {
        crack(ctx, x + rng() * w, y + rng() * h * 0.5, rng);
      }
      ctx.strokeRect(x, y, w, h);
      x += w;
    }
    y += h;
  }
}

function drawRug(ctx: Ctx, layout: RoomLayout, style: ThemeStyle): void {
  const g = layout.rug;
  rrPath(ctx, g.x, g.y, g.w, g.h, 8);
  fillInk(ctx, style.rugTrim, 2);
  rrPath(ctx, g.x + 5, g.y + 5, g.w - 10, g.h - 10, 5);
  fillInk(ctx, style.rug, 1.5);
  weave(ctx, { x: g.x + 6, y: g.y + 6, w: g.w - 12, h: g.h - 12 }, 3, 0.08);
  weave(ctx, { x: g.x + 1, y: g.y + 1, w: g.w - 2, h: 3 }, 2, 0.1);
  // Inner border lines.
  ctx.strokeStyle = style.rugTrim;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 1;
  rrPath(ctx, g.x + 11, g.y + 11, g.w - 22, g.h - 22, 3);
  ctx.stroke();
  ctx.globalAlpha = 1;
  // A row of small diamonds along the long edges.
  ctx.fillStyle = style.rugTrim;
  ctx.globalAlpha = 0.6;
  for (let x = g.x + 22; x < g.x + g.w - 18; x += 18) {
    for (const y of [g.y + 8, g.y + g.h - 8]) {
      ctx.beginPath();
      ctx.moveTo(x, y - 2.5);
      ctx.lineTo(x + 2.5, y);
      ctx.lineTo(x, y + 2.5);
      ctx.lineTo(x - 2.5, y);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // Fringe on the short ends.
  for (let y = g.y + 6; y < g.y + g.h - 4; y += 5) {
    line(ctx, g.x - 1, y, g.x - 5, y, style.rugTrim, 1);
    line(ctx, g.x + g.w + 1, y, g.x + g.w + 5, y, style.rugTrim, 1);
  }
}

/** Flat slabs of moonlight on the floor, falling south-east from the north windows in every room. */
function drawMoonPatches(ctx: Ctx, layout: RoomLayout): void {
  const floorTop = layout.rect.y + WALL_FACE;
  ctx.fillStyle = 'rgba(200,208,255,0.07)';
  for (const w of layout.windows) {
    ctx.beginPath();
    ctx.moveTo(w.x, floorTop);
    ctx.lineTo(w.x + w.w, floorTop);
    ctx.lineTo(w.x + w.w + 56, floorTop + 96);
    ctx.lineTo(w.x + 56, floorTop + 96);
    ctx.closePath();
    ctx.fill();
  }
}

function drawWalls(ctx: Ctx, layout: RoomLayout, style: ThemeStyle): void {
  const r = layout.rect;

  // North wall face: wallpaper, crown, wainscot.
  ctx.fillStyle = style.wall;
  ctx.fillRect(r.x, r.y, r.w, WALL_FACE);
  ctx.fillStyle = 'rgba(21,15,19,0.18)';
  for (let x = r.x + 6; x < r.x + r.w; x += 14) {
    ctx.fillRect(x, r.y + 6, 4, WALL_FACE - 22);
  }
  ctx.fillStyle = style.wainscot;
  ctx.fillRect(r.x, r.y + WALL_FACE - 16, r.w, 16);
  for (let x = r.x + 10; x < r.x + r.w - 10; x += 36) {
    ctx.strokeStyle = 'rgba(21,15,19,0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x, r.y + WALL_FACE - 13, 28, 10);
  }
  ctx.fillStyle = BRASS_DARK;
  ctx.fillRect(r.x, r.y + 3, r.w, 3);
  line(ctx, r.x, r.y + WALL_FACE - 16, r.x + r.w, r.y + WALL_FACE - 16, INK, 1.5);
  line(ctx, r.x, r.y + WALL_FACE, r.x + r.w, r.y + WALL_FACE, INK, 2);

  // Side and south walls.
  const sides: Rect[] = [
    { x: r.x, y: r.y, w: WALL_T, h: ROOM_H },
    { x: r.x + ROOM_W - WALL_T, y: r.y, w: WALL_T, h: ROOM_H },
    { x: r.x, y: r.y + ROOM_H - WALL_T, w: ROOM_W, h: WALL_T },
  ];
  for (const s of sides) {
    rectInk(ctx, s.x, s.y, s.w, s.h, WALL_SIDE, 0, 2);
  }
  // Wall caps catch the moon.
  ctx.fillStyle = STONE_CAP;
  ctx.fillRect(r.x + 2, r.y + 2, WALL_T - 4, ROOM_H - 4);
  ctx.fillRect(r.x + ROOM_W - WALL_T + 2, r.y + 2, WALL_T - 4, ROOM_H - 4);
  ctx.fillRect(r.x + 2, r.y + ROOM_H - WALL_T + 2, ROOM_W - 4, WALL_T - 4);

  // Outer outline of the north wall.
  ctx.lineWidth = 2;
  ctx.strokeStyle = INK;
  ctx.strokeRect(r.x, r.y, r.w, WALL_FACE);
}

function drawWindows(ctx: Ctx, layout: RoomLayout): void {
  layout.windows.forEach((w, index) => {
    rectInk(ctx, w.x - 3, w.y - 3, w.w + 6, w.h + 6, '#6b4a2a', 2, 2);
    const sky = ctx.createLinearGradient(0, w.y, 0, w.y + w.h);
    sky.addColorStop(0, '#1d1a3a');
    sky.addColorStop(1, '#2f2547');
    rectInk(ctx, w.x, w.y, w.w, w.h, sky, 0, 1.5);
    // A few stars.
    ctx.fillStyle = '#efe4cc';
    for (const [dx, dy] of [
      [6, 4],
      [31, 6],
      [18, 15],
      [35, 14],
    ] as const) {
      ctx.fillRect(w.x + dx, w.y + dy, 1.5, 1.5);
    }
    if (index === 0) {
      // The little moon, with a bite of shadow.
      ctx.fillStyle = '#efe4cc';
      ctx.beginPath();
      ctx.arc(w.x + 23, w.y + 10, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2a2142';
      ctx.beginPath();
      ctx.arc(w.x + 25.5, w.y + 8.5, 4.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Muntins and sill.
    line(ctx, w.x + w.w / 2, w.y, w.x + w.w / 2, w.y + w.h, '#6b4a2a', 2);
    line(ctx, w.x, w.y + w.h / 2, w.x + w.w, w.y + w.h / 2, '#6b4a2a', 2);
    rectInk(ctx, w.x - 5, w.y + w.h + 2, w.w + 10, 4, '#8a6a4a', 1, 1.5);
  });
  // Sconce brackets. Flames are drawn each frame.
  for (const s of layout.sconces) {
    rectInk(ctx, s.x - 4, s.y - 2, 8, 10, BRASS, 2, 1.5);
    rectInk(ctx, s.x - 3, s.y - 5, 6, 4, '#efe4cc', 1, 1.2);
  }
}

function drawRoomDoor(ctx: Ctx, layout: RoomLayout, dusty: boolean): void {
  const g = layout.doorWall;
  // The opening: a threshold of worn wood, greyer in a closed wing.
  ctx.fillStyle = dusty ? '#3a322f' : '#4a3a2a';
  ctx.fillRect(g.x, g.y, g.w, g.h);
  line(ctx, g.x - 1, g.y, g.x + g.w + 1, g.y, INK, 2);
  line(ctx, g.x - 1, g.y + g.h, g.x + g.w + 1, g.y + g.h, INK, 2);

  // The door leaf, swung into the room, hinged at the top of the opening.
  const inward = layout.right ? 1 : -1;
  const hingeX = g.x + (layout.right ? g.w : 0);
  const leaf: Rect = { x: inward > 0 ? hingeX : hingeX - 26, y: g.y - 2, w: 26, h: 5 };
  rectInk(ctx, leaf.x, leaf.y, leaf.w, leaf.h, dusty ? '#4d3f36' : '#6b4a2a', 1, 1.5);
  ctx.fillStyle = BRASS;
  ctx.fillRect(inward > 0 ? leaf.x + leaf.w - 5 : leaf.x + 3, leaf.y + 1.5, 2, 2);
}

// ---------------------------------------------------------------------------------------------
// Atrium
// ---------------------------------------------------------------------------------------------

function drawAtriumShell(ctx: Ctx): void {
  const f = ATRIUM_FLOOR;
  const b = ATRIUM_BOX;
  const rng = mulberry32(5150);

  // Floor: dark polished stone in a checker.
  ctx.save();
  ctx.beginPath();
  ctx.rect(f.x, f.y - 2, f.w, f.h + 2);
  ctx.clip();
  paintFloor(ctx, 'checker', { x: f.x, y: f.y - 2, w: f.w, h: f.h + 2 }, '#4a3f46', '#3a3036', rng);
  ctx.restore();

  drawGrandCarpet(ctx);

  // North wall face: plum paper with a gold crown.
  ctx.fillStyle = '#44232d';
  ctx.fillRect(b.x, b.y, b.w, WALL_FACE);
  ctx.fillStyle = 'rgba(21,15,19,0.2)';
  for (let x = b.x + 6; x < b.x + b.w; x += 14) {
    ctx.fillRect(x, b.y + 6, 4, WALL_FACE - 22);
  }
  ctx.fillStyle = '#5a3a2a';
  ctx.fillRect(b.x, b.y + WALL_FACE - 16, b.w, 16);
  ctx.fillStyle = BRASS_DARK;
  ctx.fillRect(b.x, b.y + 3, b.w, 3);
  line(ctx, b.x, b.y + WALL_FACE, b.x + b.w, b.y + WALL_FACE, INK, 2);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(b.x, b.y, b.w, WALL_FACE);

  drawHearthStone(ctx);

  // South wall with the front door opening.
  const southY = b.y + b.h - 12;
  const southSegments: Array<[number, number]> = [
    [b.x, FRONT_DOOR.x],
    [FRONT_DOOR.x + FRONT_DOOR.w, b.x + b.w],
  ];
  for (const [from, to] of southSegments) {
    rectInk(ctx, from, southY, to - from, 12, WALL_SIDE, 0, 2);
    ctx.fillStyle = STONE_CAP;
    ctx.fillRect(from + 2, southY + 2, to - from - 4, 8);
  }
  // Stone threshold and a worn mat.
  ctx.fillStyle = '#5a4b52';
  ctx.fillRect(FRONT_DOOR.x, southY, FRONT_DOOR.w, 12);
  line(ctx, FRONT_DOOR.x, southY, FRONT_DOOR.x + FRONT_DOOR.w, southY, INK, 1.5);
  rectInk(ctx, 668, 494, 64, 14, '#6a2a3a', 3, 1.5);
  line(ctx, 672, 501, 728, 501, BRASS_DARK, 1);

  // The doors stand open, swung outward.
  for (const side of [-1, 1] as const) {
    const hingeX = side < 0 ? FRONT_DOOR.x : FRONT_DOOR.x + FRONT_DOOR.w;
    const tipX = hingeX + side * 20;
    polyInk(
      ctx,
      [
        [hingeX, southY + 12],
        [hingeX + side * 5, southY + 12],
        [tipX + side * 5, southY + 12 + 52],
        [tipX, southY + 12 + 52],
      ],
      '#6b4a2a',
      1.8,
    );
    ctx.fillStyle = BRASS;
    ctx.fillRect(tipX - 1 + side * 2, southY + 12 + 44, 2.5, 2.5);
  }
}

function drawGrandCarpet(ctx: Ctx): void {
  const g = GRAND_CARPET;
  rrPath(ctx, g.x, g.y, g.w, g.h, 10);
  fillInk(ctx, '#d6b26e', 2);
  rrPath(ctx, g.x + 5, g.y + 5, g.w - 10, g.h - 10, 7);
  fillInk(ctx, '#5b1f33', 1.5);
  rrPath(ctx, g.x + 12, g.y + 12, g.w - 24, g.h - 24, 4);
  ctx.strokeStyle = '#d6b26e';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Central rosette.
  const cx = g.x + g.w / 2;
  const cy = g.y + g.h / 2;
  ellipseInk(ctx, cx, cy, 30, 20, '#7a2437', 1.5);
  ellipseInk(ctx, cx, cy, 18, 12, '#d6b26e', 1.5);
  ellipseInk(ctx, cx, cy, 8, 5.5, '#5b1f33', 1.2);
  ctx.fillStyle = '#d6b26e';
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * 40, cy + Math.sin(a) * 26, 3, 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Fringe.
  for (let x = g.x + 4; x < g.x + g.w - 2; x += 5) {
    line(ctx, x, g.y - 1, x, g.y - 5, '#d6b26e', 1);
    line(ctx, x, g.y + g.h + 1, x, g.y + g.h + 5, '#d6b26e', 1);
  }
}

/** The stone surround of the hearth. The fire itself is drawn each frame. */
function drawHearthStone(ctx: Ctx): void {
  const h = HEARTH;
  // Chimney breast and mantel.
  rectInk(ctx, h.x - 12, h.y + 2, h.w + 24, h.h - 2, '#6a5a5e', 2, 2);
  rectInk(ctx, h.x - 18, h.y - 2, h.w + 36, 8, '#8b8189', 2, 2);
  // Firebox.
  rrPath(ctx, h.x + 8, h.y + 14, h.w - 16, h.h - 14, 8);
  fillInk(ctx, '#1a1013', 2);
  ctx.fillStyle = '#3a2f34';
  for (const dx of [14, 38, 62]) {
    ctx.fillRect(h.x + dx - 2, h.y + h.h - 8, 14, 5);
  }
  // Stone courses.
  ctx.strokeStyle = 'rgba(21,15,19,0.5)';
  ctx.lineWidth = 1;
  for (let y = h.y + 12; y < h.y + h.h; y += 12) {
    ctx.beginPath();
    ctx.moveTo(h.x - 12, y);
    ctx.lineTo(h.x + 8, y);
    ctx.moveTo(h.x + h.w - 8, y);
    ctx.lineTo(h.x + h.w + 12, y);
    ctx.stroke();
  }
}
