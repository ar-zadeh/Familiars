// Cheap surface detail for the pre-rendered layers: wood grain, tile bevels, stone edges and rug
// weave. Everything here runs once when a layer is drawn, never per frame.

import type { Rect } from './geometry';
import type { Ctx } from './primitives';

const GRAIN_DARK = 'rgba(21,15,19,';
const GRAIN_LIGHT = 'rgba(255,224,176,';

/**
 * Long, slightly wavy grain lines inside a board. `along` is the board's long axis.
 * `count` lines are spread across the board's width.
 */
export function woodGrain(ctx: Ctx, r: Rect, rng: () => number, along: 'x' | 'y', count: number, strength = 1): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.lineWidth = 0.8;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i += 1) {
    const dark = rng() < 0.65;
    ctx.strokeStyle = `${dark ? GRAIN_DARK : GRAIN_LIGHT}${((dark ? 0.1 + rng() * 0.16 : 0.05 + rng() * 0.07) * strength).toFixed(3)})`;
    ctx.beginPath();
    if (along === 'x') {
      const y = r.y + ((i + 0.5 + (rng() - 0.5) * 0.7) / count) * r.h;
      const x0 = r.x + rng() * r.w * 0.25;
      const x1 = r.x + r.w - rng() * r.w * 0.25;
      ctx.moveTo(x0, y);
      ctx.bezierCurveTo(x0 + (x1 - x0) * 0.3, y + (rng() - 0.5) * 1.6, x0 + (x1 - x0) * 0.7, y + (rng() - 0.5) * 1.6, x1, y + (rng() - 0.5));
    } else {
      const x = r.x + ((i + 0.5 + (rng() - 0.5) * 0.7) / count) * r.w;
      const y0 = r.y + rng() * r.h * 0.25;
      const y1 = r.y + r.h - rng() * r.h * 0.25;
      ctx.moveTo(x, y0);
      ctx.bezierCurveTo(x + (rng() - 0.5) * 1.6, y0 + (y1 - y0) * 0.3, x + (rng() - 0.5) * 1.6, y0 + (y1 - y0) * 0.7, x + (rng() - 0.5), y1);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** A faint lighter or darker wash over a board, so neighbours differ a little. */
export function toneWash(ctx: Ctx, r: Rect, rng: () => number, amount = 0.07): void {
  const v = (rng() - 0.5) * 2;
  ctx.fillStyle = v > 0 ? `rgba(255,224,176,${(v * amount).toFixed(3)})` : `rgba(21,15,19,${(-v * amount * 1.4).toFixed(3)})`;
  ctx.fillRect(r.x, r.y, r.w, r.h);
}

/** A raised edge: light along the top and left, dark along the bottom and right. */
export function bevel(ctx: Ctx, r: Rect, light = 0.1, dark = 0.22): void {
  ctx.lineWidth = 1;
  ctx.strokeStyle = `rgba(255,236,200,${light})`;
  ctx.beginPath();
  ctx.moveTo(r.x + 0.5, r.y + r.h - 1);
  ctx.lineTo(r.x + 0.5, r.y + 0.5);
  ctx.lineTo(r.x + r.w - 1, r.y + 0.5);
  ctx.stroke();
  ctx.strokeStyle = `rgba(21,15,19,${dark})`;
  ctx.beginPath();
  ctx.moveTo(r.x + 1, r.y + r.h - 0.5);
  ctx.lineTo(r.x + r.w - 0.5, r.y + r.h - 0.5);
  ctx.lineTo(r.x + r.w - 0.5, r.y + 1);
  ctx.stroke();
}

/** Woven thread: fine crossing lines over a rectangle. */
export function weave(ctx: Ctx, r: Rect, step = 3, alpha = 0.07): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(r.x, r.y, r.w, r.h);
  ctx.clip();
  ctx.lineWidth = 1;
  ctx.strokeStyle = `rgba(21,15,19,${alpha})`;
  ctx.beginPath();
  for (let y = r.y + 1; y < r.y + r.h; y += step) {
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + r.w, y);
  }
  ctx.stroke();
  ctx.strokeStyle = `rgba(255,236,200,${alpha * 0.7})`;
  ctx.beginPath();
  for (let x = r.x + 1; x < r.x + r.w; x += step * 2) {
    ctx.moveTo(x, r.y);
    ctx.lineTo(x, r.y + r.h);
  }
  ctx.stroke();
  ctx.restore();
}

/** Small specks on stone. */
export function speckle(ctx: Ctx, r: Rect, rng: () => number, count: number): void {
  for (let i = 0; i < count; i += 1) {
    ctx.fillStyle = rng() < 0.5 ? 'rgba(21,15,19,0.22)' : 'rgba(255,236,200,0.12)';
    ctx.fillRect(r.x + rng() * r.w, r.y + rng() * r.h, 1.2, 1.2);
  }
}

/** A short jagged crack. */
export function crack(ctx: Ctx, x: number, y: number, rng: () => number, length = 12): void {
  ctx.strokeStyle = 'rgba(21,15,19,0.4)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(x, y);
  let cx = x;
  let cy = y;
  for (let i = 0; i < 4; i += 1) {
    cx += (rng() - 0.3) * (length / 3);
    cy += (rng() - 0.3) * (length / 3);
    ctx.lineTo(cx, cy);
  }
  ctx.stroke();
}
