// The parcel from the night crew: a small kraft box tied with brass twine and shut with a wax seal. It waits on the
// floor of the atrium, by the lounge game shelf, until its game is played. The seal has a slow candle-amber glint
// that stands still under reduced motion. Ink outline, contact shadow; no canvas or listener of its own.

import type { Vec } from './geometry';
import type { Ctx } from './primitives';

const INK = '#150f13';
const KRAFT = '#b88a58';
const KRAFT_LIGHT = '#d3a874';
const KRAFT_DARK = '#8c6338';
const TWINE = '#c9a04a';
const WAX = '#8c2f45';
const AMBER = '#f2b45a';

/** Draws one parcel with its foot at `at`. */
export function drawParcel(ctx: Ctx, at: Vec, t: number, still: boolean): void {
  ctx.save();
  ctx.translate(at.x, at.y);

  // Contact shadow.
  ctx.fillStyle = 'rgba(7, 6, 10, 0.45)';
  ctx.beginPath();
  ctx.ellipse(1, 1, 12, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();

  // The box: a front face and a lighter lid seen from above.
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = INK;
  ctx.fillStyle = KRAFT;
  ctx.beginPath();
  ctx.rect(-9, -9, 18, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = KRAFT_LIGHT;
  ctx.beginPath();
  ctx.moveTo(-9, -9);
  ctx.lineTo(-6, -13);
  ctx.lineTo(12, -13);
  ctx.lineTo(9, -9);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = KRAFT_DARK;
  ctx.beginPath();
  ctx.moveTo(9, -9);
  ctx.lineTo(12, -13);
  ctx.lineTo(12, -4);
  ctx.lineTo(9, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Brass twine, round the box and across the lid.
  ctx.strokeStyle = TWINE;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(0, 0);
  ctx.moveTo(1.5, -13);
  ctx.lineTo(0, -9);
  ctx.stroke();

  // The wax seal where the twine crosses.
  ctx.fillStyle = WAX;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(0, -4.5, 2.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // A slow candle-amber glint on the seal.
  const glint = still ? 0.5 : 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(t * 1.6));
  ctx.fillStyle = AMBER;
  ctx.globalAlpha = glint;
  ctx.beginPath();
  ctx.arc(-0.9, -5.4, 1.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.restore();
}