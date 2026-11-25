// Costume pieces for a familiar, drawn in the same ink outline as the figure. The head is centred
// at (0, -24.5) and the feet at (0, 0), like characterRenderer.ts. Each part is drawn by the
// figure at the right moment: face and head pieces with the head, the rest with the body.

import type { Character } from '../../shared/characterGen';
import type { CostumePiece } from '../../shared/costumes';
import { INK, ellipseInk, fillInk, line, polyInk, rectInk, type Ctx } from './primitives';

export type CostumeView = 'front' | 'back' | 'side';

const HEAD_Y = -24.5;
const BRASS_GOLD = '#d6b26e';
const CANDLE = '#f2b45a';

function has(look: Character, piece: CostumePiece): boolean {
  return look.costume?.includes(piece) === true;
}

function star(ctx: Ctx, x: number, y: number, r: number, fill: string): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? r : r * 0.45;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  fillInk(ctx, fill, 0.8);
}

/** Star trim along the cloak. Drawn right after the cloak body, before the hood and head. */
export function drawCloakCostume(ctx: Ctx, look: Character, view: CostumeView): void {
  if (!has(look, 'star-trim')) return;
  const half = view === 'side' ? 4.4 : 6.2;
  line(ctx, -half - 0.6, -4.7, half + 0.6, -4.7, CANDLE, 1.1);
  const xs = view === 'side' ? [-3.6, -1.2, 1.2, 3.6] : [-5.4, -2.7, 0, 2.7, 5.4];
  xs.forEach((x, i) => star(ctx, x, -4.7 + (i % 2 === 0 ? 0.9 : -0.1), 1.45, BRASS_GOLD));
}

/** Bow tie and shoulder pet. Drawn after the head, so they sit on top of the hood and neck. */
export function drawBodyCostume(ctx: Ctx, look: Character, view: CostumeView, time: number, bob: boolean): void {
  if (has(look, 'bow-tie') && view !== 'back') {
    const x = view === 'side' ? 3.4 : 0;
    polyInk(ctx, [[x, -16.4], [x - 4.6, -19], [x - 4.6, -13.8]], '#8a2f3a', 1);
    polyInk(ctx, [[x, -16.4], [x + 4.6, -19], [x + 4.6, -13.8]], '#8a2f3a', 1);
    ellipseInk(ctx, x, -16.4, 1.5, 1.5, '#a5483f', 0.9);
  }
  const hop = bob ? Math.max(0, Math.sin(time * 1.7)) * 0.5 : 0;
  const px = view === 'side' ? -3.6 : -8.2;
  const py = -19.6 - hop;
  if (has(look, 'raven')) {
    // Tail, body, head, beak and eye.
    polyInk(ctx, [[px - 2, py + 1], [px - 5.4, py + 4.6], [px - 0.8, py + 3.6]], '#2a2030', 1);
    ellipseInk(ctx, px, py, 3.2, 2.5, '#2a2030', 1.2);
    ellipseInk(ctx, px + 2.2, py - 2.4, 1.9, 1.8, '#2a2030', 1.1);
    polyInk(ctx, [[px + 3.8, py - 2.8], [px + 6, py - 2], [px + 3.8, py - 1.4]], CANDLE, 0.8);
    ctx.fillStyle = '#efe4cc';
    ctx.fillRect(px + 2.3, py - 3, 0.9, 0.9);
    line(ctx, px - 0.5, py + 2.4, px - 0.5, py + 3.6, INK, 0.9);
  } else if (has(look, 'owl')) {
    // Ear tufts, round body, two big eyes and a beak.
    polyInk(ctx, [[px - 2.4, py - 2.4], [px - 2.8, py - 5.4], [px - 0.6, py - 3.2]], '#b9783a', 0.9);
    polyInk(ctx, [[px + 2.4, py - 2.4], [px + 2.8, py - 5.4], [px + 0.6, py - 3.2]], '#b9783a', 0.9);
    ellipseInk(ctx, px, py, 3.2, 3.8, '#b9783a', 1.2);
    ellipseInk(ctx, px, py + 1.4, 1.9, 1.8, '#efe4cc', 0.7);
    if (view !== 'back') {
      for (const dx of [-1.4, 1.4]) {
        ellipseInk(ctx, px + dx, py - 1.2, 1.15, 1.15, '#efe4cc', 0.8);
        ctx.fillStyle = INK;
        ctx.fillRect(px + dx - 0.35, py - 1.5, 0.8, 0.8);
      }
      polyInk(ctx, [[px - 0.7, py - 0.2], [px + 0.7, py - 0.2], [px, py + 0.9]], CANDLE, 0.6);
    }
  }
}

/** Monocle and goggles. Drawn over the eyes, before the hair and hats. */
export function drawFaceCostume(ctx: Ctx, look: Character, view: CostumeView): void {
  if (view === 'back') {
    if (has(look, 'goggles')) line(ctx, -7.6, HEAD_Y + 0.8, 7.6, HEAD_Y + 0.8, '#5a3a2a', 1.6);
    return;
  }
  const eyeY = HEAD_Y + 0.8;
  if (has(look, 'monocle')) {
    const x = view === 'side' ? 3.6 : 2.9;
    ctx.beginPath();
    ctx.arc(x, eyeY, 3.1, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(239,228,204,0.28)';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.strokeStyle = BRASS_GOLD;
    ctx.lineWidth = 1.1;
    ctx.stroke();
    // The chain hangs down to the collar.
    ctx.beginPath();
    ctx.moveTo(x + 1.2, eyeY + 3);
    ctx.quadraticCurveTo(x + 3.4, eyeY + 6, x + 1.6, eyeY + 9);
    ctx.strokeStyle = BRASS_GOLD;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  } else if (has(look, 'goggles')) {
    const xs = view === 'side' ? [3.6] : [-2.9, 2.9];
    // Strap round the head, then a lens over each eye.
    if (view === 'side') line(ctx, -7, eyeY, 1, eyeY, '#5a3a2a', 1.6);
    else {
      line(ctx, -7.7, eyeY, -5, eyeY, '#5a3a2a', 1.6);
      line(ctx, 5, eyeY, 7.7, eyeY, '#5a3a2a', 1.6);
      line(ctx, -1, eyeY, 1, eyeY, INK, 1.6);
    }
    for (const x of xs) {
      ellipseInk(ctx, x, eyeY, 3, 3, BRASS_GOLD, 1.3);
      ctx.beginPath();
      ctx.arc(x, eyeY, 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(134,227,180,0.55)';
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillRect(x - 1.2, eyeY - 1.4, 0.9, 0.9);
    }
  }
}

/** Hats and the feather. Drawn last on the head. Not drawn while the hood is up. */
export function drawHeadCostume(ctx: Ctx, look: Character, view: CostumeView): void {
  const cx = view === 'side' ? 0.6 : 0;
  const cy = HEAD_Y;
  if (has(look, 'wizard-hat')) {
    ctx.beginPath();
    ctx.ellipse(cx, cy - 6.2, 10.4, 2.8, 0, 0, Math.PI * 2);
    fillInk(ctx, '#3a2f55', 1.4);
    ctx.beginPath();
    ctx.moveTo(cx - 6.6, cy - 6.6);
    ctx.quadraticCurveTo(cx - 4.4, cy - 17, cx + 3.4, cy - 25);
    ctx.quadraticCurveTo(cx + 3.6, cy - 14, cx + 6.6, cy - 6.6);
    ctx.quadraticCurveTo(cx, cy - 4.4, cx - 6.6, cy - 6.6);
    ctx.closePath();
    fillInk(ctx, '#4b2f5e', 1.5);
    line(ctx, cx - 6.2, cy - 7.4, cx + 6.2, cy - 7.4, BRASS_GOLD, 1.4);
    if (view !== 'back') star(ctx, cx - 0.6, cy - 13, 1.5, BRASS_GOLD);
  } else if (has(look, 'crown')) {
    polyInk(
      ctx,
      [
        [cx - 5.2, cy - 6.6],
        [cx - 5.8, cy - 12.2],
        [cx - 2.8, cy - 9.4],
        [cx, cy - 13.4],
        [cx + 2.8, cy - 9.4],
        [cx + 5.8, cy - 12.2],
        [cx + 5.2, cy - 6.6],
      ],
      BRASS_GOLD,
      1.4,
    );
    if (view !== 'back') {
      ellipseInk(ctx, cx, cy - 8.1, 1, 1, '#ff8da2', 0.7);
      ellipseInk(ctx, cx - 3.2, cy - 7.9, 0.8, 0.8, '#93e2b6', 0.6);
      ellipseInk(ctx, cx + 3.2, cy - 7.9, 0.8, 0.8, '#b9aaff', 0.6);
    }
  } else if (has(look, 'mortarboard')) {
    rectInk(ctx, cx - 5.8, cy - 10.2, 11.6, 4.8, '#2a2030', 1.4, 1.4);
    polyInk(
      ctx,
      [
        [cx - 10.6, cy - 10.4],
        [cx, cy - 14.2],
        [cx + 10.6, cy - 10.4],
        [cx, cy - 6.8],
      ],
      '#3a2f55',
      1.4,
    );
    ellipseInk(ctx, cx, cy - 10.6, 1.1, 1.1, BRASS_GOLD, 0.8);
    // The tassel hangs from the middle button over the right corner.
    const tx = cx + 8.2;
    line(ctx, cx, cy - 10.6, tx, cy - 10.4, BRASS_GOLD, 0.9);
    line(ctx, tx, cy - 10.4, tx, cy - 5.6, BRASS_GOLD, 1);
    rectInk(ctx, tx - 0.9, cy - 6, 1.8, 2.6, CANDLE, 0.6, 0.8);
  }
  if (has(look, 'feather')) {
    // A plume tucked into the hood: quill, then the vane.
    const bx = cx + 5.2;
    const by = cy - 6.4;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(0.55);
    ctx.beginPath();
    ctx.ellipse(0, -7, 2.4, 7.4, 0, 0, Math.PI * 2);
    fillInk(ctx, '#b9aaff', 1.2);
    line(ctx, 0, 0.6, 0, -13, INK, 1);
    line(ctx, 0, -1, 0, -12, '#efe4cc', 0.5);
    ctx.restore();
    ellipseInk(ctx, bx, by, 1.6, 1.2, BRASS_GOLD, 0.8);
  }
}
