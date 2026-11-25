// The golden note of a Build to Review handoff: it slides across the table from the builder's seat
// to the reviewer's seat. Plain TypeScript apart from the one draw call.

import type { Vec } from './geometry';
import type { Ctx } from './primitives';

/** Seconds the note takes to cross the table. */
export const HANDOFF_SECONDS = 1.5;
/** A handoff whose familiars never appear is dropped after this long. */
export const HANDOFF_PATIENCE = 12;

export interface Handoff {
  from: string;
  to: string;
  /** Seconds since the note left. Null while it waits for the reviewer to appear. */
  age: number | null;
  /** Seconds spent waiting. */
  waited: number;
  /** Counts down between sparkles of the trail. */
  trail: number;
}

export function newHandoff(from: string, to: string): Handoff {
  return { from, to, age: null, waited: 0, trail: 0 };
}

function ease(p: number): number {
  return p < 0.5 ? 2 * p * p : 1 - ((-2 * p + 2) ** 2) / 2;
}

/** Where the note is at progress p (0 to 1): along the line between the seats, lifted on an arc. */
export function notePosition(from: Vec, to: Vec, p: number): Vec {
  const e = ease(Math.min(1, Math.max(0, p)));
  return {
    x: from.x + (to.x - from.x) * e,
    y: from.y + (to.y - from.y) * e - Math.sin(Math.PI * e) * 18 - 6,
  };
}

/** Draws the note at progress p: a glow, a folded sheet of gold paper with dark ink edges and a wax dot. */
export function drawGoldenNote(ctx: Ctx, from: Vec, to: Vec, p: number): void {
  const at = notePosition(from, to, p);
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.rotate(Math.sin(ease(p) * Math.PI * 2) * 0.35);

  const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, 16);
  glow.addColorStop(0, 'rgba(247, 201, 119, 0.55)');
  glow.addColorStop(1, 'rgba(247, 201, 119, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-16, -16, 32, 32);

  ctx.fillStyle = '#f2c86f';
  ctx.strokeStyle = '#150f13';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.rect(-6, -4, 12, 8);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-6, -4);
  ctx.lineTo(0, 1);
  ctx.lineTo(6, -4);
  ctx.stroke();
  ctx.fillStyle = '#e09b3d';
  ctx.beginPath();
  ctx.arc(0, 1, 1.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}
