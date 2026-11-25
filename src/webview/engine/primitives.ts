// Small canvas helpers: ink-outlined shapes, soft shadows and the ink and paper colours.

export const INK = '#150f13';
export const PARCHMENT_TOP = '#f5ead2';
export const PARCHMENT_BOTTOM = '#e8d7b2';
export const PARCHMENT_TEXT = '#2b1d14';
export const BRASS = '#c9a04a';

export type Ctx = CanvasRenderingContext2D;

/** Starts a rounded-rect path. */
export function rrPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/** Fills the current path, then outlines it in ink. */
export function fillInk(ctx: Ctx, fill: string | CanvasGradient, lineWidth = 2): void {
  ctx.fillStyle = fill;
  ctx.fill();
  if (lineWidth > 0) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

export function rectInk(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string | CanvasGradient,
  radius = 0,
  lineWidth = 2,
): void {
  rrPath(ctx, x, y, w, h, radius);
  fillInk(ctx, fill, lineWidth);
}

export function ellipseInk(
  ctx: Ctx,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string | CanvasGradient,
  lineWidth = 2,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  fillInk(ctx, fill, lineWidth);
}

export function polyInk(
  ctx: Ctx,
  points: ReadonlyArray<readonly [number, number]>,
  fill: string | CanvasGradient,
  lineWidth = 2,
): void {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  fillInk(ctx, fill, lineWidth);
}

/** A soft contact shadow on the floor. */
export function contactShadow(ctx: Ctx, x: number, y: number, rx: number, ry: number, alpha = 0.35): void {
  ctx.fillStyle = `rgba(7,6,10,${alpha})`;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function line(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, colour: string, width = 1): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.stroke();
}

/** Sets the letter spacing where the browser supports it. */
export function setLetterSpacing(ctx: Ctx, px: number): void {
  (ctx as unknown as { letterSpacing?: string }).letterSpacing = `${px}px`;
}

export function parchmentGradient(ctx: Ctx, y: number, h: number): CanvasGradient {
  const gradient = ctx.createLinearGradient(0, y, 0, y + h);
  gradient.addColorStop(0, PARCHMENT_TOP);
  gradient.addColorStop(1, PARCHMENT_BOTTOM);
  return gradient;
}

/** A parchment tag with centred text. (x, y) is the middle of the bottom edge. Returns the width. */
export function parchmentTag(ctx: Ctx, text: string, x: number, y: number, font: string, pad = 5, height = 15): number {
  ctx.font = font;
  const width = Math.ceil(ctx.measureText(text).width) + pad * 2;
  const left = x - width / 2;
  const top = y - height;
  rrPath(ctx, left, top, width, height, 3);
  fillInk(ctx, parchmentGradient(ctx, top, height), 1.5);
  ctx.fillStyle = PARCHMENT_TEXT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, top + height / 2 + 0.5);
  return width;
}
