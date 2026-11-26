// The Crow_Renderer: an ink side-view crow, drawn as a pure function of its state. It owns no canvas;
// the only offscreen canvas it touches is the shared glow sprite from drawGlow.

import type { Vec } from './geometry';
import { drawGlow } from './dynamic';
import { BRASS, INK, PARCHMENT_BOTTOM, PARCHMENT_TOP, type Ctx } from './primitives';

export type CrowPose = 'idle' | 'peck' | 'read' | 'pull' | 'write' | 'caw' | 'fly' | 'note' | 'lantern';
export type CrowCarry = 'none' | 'note' | 'lantern-green' | 'lantern-rose' | 'lantern-violet' | 'lantern-ember';

export interface CrowLook {
  collar: string; // the Role colour
  monocle: boolean; // reviewer
  quill: boolean; // scribe
  sheen: number; // 0..1, from a hash of the crow's name
}

export interface CrowState {
  facing: 'east' | 'west';
  pose: CrowPose;
  carry: CrowCarry;
  time: number; // seconds; drives bobs and wing beats
  blink: boolean;
  still: boolean; // reduced motion: no bob, no wing beat
}

const BODY = '#1b1830';
const BODY_LIGHT = '#272247';
const SHEEN = '#4a3f78';
const BEAK = '#2a2140';
const EYE = '#d9ccff';
const LINE = 1.3;
const TAU = Math.PI * 2;

const LANTERN_GLASS: Record<Exclude<CrowCarry, 'none' | 'note'>, string> = {
  'lantern-green': '#86e3b4',
  'lantern-rose': '#ff8da2',
  'lantern-violet': '#b9aaff',
  'lantern-ember': '#e5533d',
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function inkFill(ctx: Ctx, fill: string, width = LINE): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = width;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();
}

function inkLine(ctx: Ctx, x1: number, y1: number, x2: number, y2: number, width = LINE, colour = INK): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineWidth = width;
  ctx.strokeStyle = colour;
  ctx.lineCap = 'round';
  ctx.stroke();
}

function folded(ctx: Ctx, x: number, y: number, w: number, h: number, angle: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.rect(-w / 2, -h / 2, w, h);
  const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  g.addColorStop(0, PARCHMENT_TOP);
  g.addColorStop(1, PARCHMENT_BOTTOM);
  inkFill(ctx, g as unknown as string, 1);
  inkLine(ctx, -w / 2, 0, w / 2, 0, 0.6, '#8a6440');
  ctx.restore();
}

function drawLantern(ctx: Ctx, x: number, y: number, carry: Exclude<CrowCarry, 'none' | 'note'>, time: number, still: boolean): void {
  const glass = LANTERN_GLASS[carry];
  const rate = carry === 'lantern-rose' ? 5 : 2.4;
  const pulse = still ? 0.8 : 0.72 + 0.2 * Math.sin(time * rate);
  const sway = still ? 0 : Math.sin(time * 2.1) * 0.6;
  drawGlow(ctx, x + sway, y + 3, 15, glass, 0.55 * pulse);
  inkLine(ctx, x, y - 3, x + sway, y, 0.9);
  ctx.beginPath();
  ctx.rect(x + sway - 2, y, 4, 5);
  inkFill(ctx, glass, 1);
  inkLine(ctx, x + sway - 2.4, y, x + sway + 2.4, y, 1.2, BRASS);
  inkLine(ctx, x + sway - 2.4, y + 5, x + sway + 2.4, y + 5, 1.2, BRASS);
}

/** Feet at (0, 0), facing east. West flips the context. About 14 wide and 14 tall. */
export function drawCrow(ctx: Ctx, look: CrowLook, s: CrowState): void {
  const t = s.time;
  const moving = !s.still;
  const pose = s.pose;
  const flying = pose === 'fly';

  // Head and body placement, per pose.
  let hx = 5;
  let hy = -12;
  let beakAng = 0.15; // radians, positive is downward
  let beakOpen = 0;
  let lean = 0; // rotation of the whole bird around its feet
  let chest = 1;
  let dip = 0; // 0..1 for the peck

  switch (pose) {
    case 'idle':
    case 'note':
    case 'lantern':
      if (moving) hy += Math.sin(t * TAU * 1.4);
      break;
    case 'peck':
      dip = moving ? Math.sin(t * TAU * 3) * 0.5 + 0.5 : 0.5;
      hx = 6.5;
      hy = -11 + dip * 8;
      beakAng = 0.6 + dip * 0.5;
      break;
    case 'read':
      hx = 6 + (moving ? Math.sin(t * 1.3) * 1.6 : 0);
      hy = -8;
      beakAng = 0.95;
      break;
    case 'pull':
      lean = -0.22;
      hx = 5;
      hy = -12;
      beakAng = 0.3;
      break;
    case 'write':
      hx = 6.5;
      hy = -7;
      beakAng = 1.0;
      break;
    case 'caw': {
      const swell = moving ? 0.5 + 0.5 * Math.sin(t * TAU * 2.2) : 1;
      hx = 3.5;
      hy = -13.5;
      beakAng = -0.55;
      beakOpen = 0.35 + 0.25 * swell;
      chest = 1.12 + 0.06 * swell;
      break;
    }
    case 'fly':
      hx = 5.5;
      hy = -11;
      beakAng = 0.05;
      lean = -0.18;
      break;
  }

  ctx.save();
  if (s.facing === 'west') ctx.scale(-1, 1);

  // ---- Table props under the feet --------------------------------------------------------------
  if (pose === 'peck') {
    ctx.beginPath();
    ctx.rect(8.5, -2.6, 5, 2.6);
    inkFill(ctx, '#7a5a3c', 1);
  } else if (pose === 'read' || pose === 'write') {
    ctx.beginPath();
    ctx.rect(1, -1.8, 13, 1.8);
    const g = ctx.createLinearGradient(0, -1.8, 0, 0);
    g.addColorStop(0, PARCHMENT_TOP);
    g.addColorStop(1, PARCHMENT_BOTTOM);
    inkFill(ctx, g as unknown as string, 1);
    if (pose === 'write') {
      const len = moving ? 3 + (Math.sin(t * 2.6) * 0.5 + 0.5) * 6 : 7;
      inkLine(ctx, 3, -0.9, 3 + len, -0.9, 0.7, '#3a2a40');
    } else {
      inkLine(ctx, 3, -0.9, 12, -0.9, 0.5, '#8a6440');
    }
  } else if (pose === 'pull') {
    const tilt = moving ? Math.sin(t * 3.2) * 0.35 : 0.2;
    ctx.save();
    ctx.translate(15, -1);
    ctx.rotate(-0.5 + tilt);
    inkLine(ctx, 0, 0, 0, -6, 1.5);
    inkLine(ctx, 0, 0, 0, -6, 0.7, BRASS);
    ctx.beginPath();
    ctx.arc(0, -6.4, 1.1, 0, TAU);
    inkFill(ctx, '#e5533d', 0.9);
    ctx.restore();
    ctx.beginPath();
    ctx.rect(12.5, -1.6, 5, 1.6);
    inkFill(ctx, BRASS, 0.9);
  }

  ctx.save();
  if (lean !== 0) ctx.rotate(lean);

  // ---- Legs ------------------------------------------------------------------------------------
  if (flying) {
    inkLine(ctx, -1.5, -4, -3.5, -2.2, 1.2);
    inkLine(ctx, 0.5, -4, -1.5, -2.5, 1.2);
  } else {
    inkLine(ctx, -1.8, -4, -2, -0.2, 1.2);
    inkLine(ctx, 1.2, -4, 1.4, -0.2, 1.2);
    inkLine(ctx, -3, -0.2, -0.8, -0.2, 1.2);
    inkLine(ctx, 0, -0.2, 2.4, -0.2, 1.2);
  }

  // ---- Tail ------------------------------------------------------------------------------------
  ctx.beginPath();
  ctx.moveTo(-4, -8.5);
  ctx.lineTo(-10.5, flying ? -8 : -5.2);
  ctx.lineTo(-9, flying ? -6.2 : -3.6);
  ctx.lineTo(-3.5, -5.6);
  ctx.closePath();
  inkFill(ctx, BODY);

  // ---- Neck (under the body and head) ----------------------------------------------------------
  const nx = 2.6;
  const ny = -8.6;
  ctx.beginPath();
  ctx.moveTo(nx - 2.2, ny - 1);
  ctx.lineTo(hx - 2.4, hy + 1.2);
  ctx.lineTo(hx + 1.6, hy + 2.6);
  ctx.lineTo(nx + 2.4, ny + 1.4);
  ctx.closePath();
  inkFill(ctx, BODY);

  // ---- Body ------------------------------------------------------------------------------------
  ctx.save();
  ctx.translate(0, -7);
  ctx.scale(chest, chest);
  ctx.beginPath();
  ctx.ellipse(0, 0, 5.5, 4, -0.08, 0, TAU);
  inkFill(ctx, BODY);
  // Violet sheen on the back.
  ctx.globalAlpha *= 0.35 + 0.6 * clamp01(look.sheen);
  ctx.beginPath();
  ctx.ellipse(0, 0, 4.2, 3, -0.08, Math.PI * 1.1, Math.PI * 1.85);
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = SHEEN;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // ---- Wing ------------------------------------------------------------------------------------
  const beat = flying && moving ? Math.sin(t * TAU * 9) : 0;
  const wingAng = flying ? -1.1 - beat * 0.9 : 0.12;
  ctx.save();
  ctx.translate(-0.5, -9.2);
  ctx.rotate(wingAng);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-4, -1.2, -9.5, flying ? -0.5 : 2.2);
  ctx.quadraticCurveTo(-5, 2.8, 1, 2.4);
  ctx.closePath();
  inkFill(ctx, BODY_LIGHT);
  inkLine(ctx, -1, 0.6, -6.5, flying ? 0.4 : 1.6, 0.7, SHEEN);
  ctx.restore();

  // ---- Head ------------------------------------------------------------------------------------
  ctx.beginPath();
  ctx.arc(hx, hy, 3.2, 0, TAU);
  inkFill(ctx, BODY);

  // Quill tucked behind the head (a scribe that is not writing).
  if (look.quill && pose !== 'write') {
    ctx.beginPath();
    ctx.moveTo(hx - 1.8, hy - 2);
    ctx.quadraticCurveTo(hx - 5, hy - 6, hx - 8.4, hy - 6.4);
    ctx.quadraticCurveTo(hx - 6, hy - 3.2, hx - 2.4, hy - 0.6);
    ctx.closePath();
    inkFill(ctx, '#efe4cc', 0.9);
    inkLine(ctx, hx - 8.4, hy - 6.4, hx - 6.2, hy - 5, 1.1, '#b9aaff');
  }

  // Beak: a wedge from the head edge, two halves when open.
  const bx = hx + Math.cos(beakAng) * 2.6;
  const by = hy + Math.sin(beakAng) * 2.6;
  const tipX = hx + Math.cos(beakAng) * 6.6;
  const tipY = hy + Math.sin(beakAng) * 6.6;
  const px = -Math.sin(beakAng);
  const py = Math.cos(beakAng);
  ctx.beginPath();
  ctx.moveTo(bx + px * 1.7, by + py * 1.7);
  ctx.lineTo(tipX - px * beakOpen * 2, tipY - py * beakOpen * 2);
  ctx.lineTo(bx - px * 0.2, by - py * 0.2);
  ctx.closePath();
  inkFill(ctx, BEAK, 1);
  ctx.beginPath();
  ctx.moveTo(bx - px * 1.7, by - py * 1.7);
  ctx.lineTo(tipX + px * beakOpen * 2.6, tipY + py * beakOpen * 2.6);
  ctx.lineTo(bx + px * 0.2, by + py * 0.2);
  ctx.closePath();
  inkFill(ctx, BEAK, 1);

  // Eye.
  const ex = hx + 1.3;
  const ey = hy - 0.8;
  if (s.blink) {
    inkLine(ctx, ex - 1, ey, ex + 1, ey, 0.8, EYE);
  } else {
    ctx.beginPath();
    ctx.arc(ex, ey, 1.05, 0, TAU);
    ctx.fillStyle = EYE;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex + 0.3, ey + 0.1, 0.45, 0, TAU);
    ctx.fillStyle = INK;
    ctx.fill();
  }

  // Collar: a band across the neck in the Role colour.
  const cx = (nx + hx) / 2 + 0.2;
  const cy = (ny + hy) / 2 + 1.4;
  const dx = hx - nx;
  const dy = hy - ny;
  const dl = Math.hypot(dx, dy) || 1;
  const cpx = -dy / dl;
  const cpy = dx / dl;
  inkLine(ctx, cx - cpx * 2.6, cy - cpy * 2.6, cx + cpx * 2.6, cy + cpy * 2.6, 2.2, look.collar);

  // Monocle: a brass ring round the eye with a short chain.
  if (look.monocle) {
    ctx.beginPath();
    ctx.arc(ex, ey, 1.9, 0, TAU);
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = BRASS;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ex, ey + 1.9);
    ctx.quadraticCurveTo(ex - 1.5, ey + 4, cx, cy + 1.6);
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }

  // ---- Beak-held things ------------------------------------------------------------------------
  if (pose === 'write' && look.quill) {
    inkLine(ctx, tipX, tipY, tipX + 3.4, tipY - 5.8, 1.6);
    inkLine(ctx, tipX, tipY, tipX + 3.4, tipY - 5.8, 0.8, '#efe4cc');
    inkLine(ctx, tipX + 3.4, tipY - 5.8, tipX + 4.2, tipY - 7.2, 1.2, '#b9aaff');
  } else if (pose === 'pull') {
    inkLine(ctx, tipX, tipY, 15, -1.6, 0.7, '#8a6440');
  }

  const carry: CrowCarry = s.carry === 'none' && pose === 'note' ? 'note' : s.carry;
  if (carry === 'note') {
    folded(ctx, tipX + 1.6, tipY + 0.4, 5, 3.6, flying && moving ? Math.sin(t * 9) * 0.15 : 0.1);
  } else if (carry !== 'none') {
    drawLantern(ctx, tipX + 0.4, tipY + 0.4, carry, t, s.still);
  } else if (pose === 'lantern') {
    drawLantern(ctx, tipX + 0.4, tipY + 0.4, 'lantern-green', t, s.still);
  }

  ctx.restore(); // lean
  ctx.restore(); // facing
}

/** A folded note that tumbles from one point to another. p runs from 0 to 1. */
export function drawPaperNote(ctx: Ctx, from: Vec, to: Vec, p: number): void {
  const k = clamp01(p);
  const e = k * k * (3 - 2 * k);
  const x = from.x + (to.x - from.x) * e;
  const y = from.y + (to.y - from.y) * e - Math.sin(k * Math.PI) * 14;
  folded(ctx, x, y, 6, 4.4, Math.sin(k * TAU * 1.5) * 0.7);
}

/** A ring of small sparks for the fold of the ghost into crows. t runs from 0 to 1. */
export function drawGhostCrowSparkle(ctx: Ctx, at: Vec, t: number): void {
  const k = clamp01(t);
  const radius = 3 + k * 11;
  const alpha = Math.sin(k * Math.PI);
  if (alpha <= 0) return;
  drawGlow(ctx, at.x, at.y - 7, 12, '#b9aaff', 0.35 * alpha);
  const outer = ctx.globalAlpha;
  ctx.globalAlpha = outer * alpha;
  ctx.fillStyle = '#e6deff';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + k * 2;
    const r = i % 2 === 0 ? 1.1 : 0.7;
    ctx.beginPath();
    ctx.arc(at.x + Math.cos(a) * radius, at.y - 7 + Math.sin(a) * radius * 0.7, r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = outer;
}
