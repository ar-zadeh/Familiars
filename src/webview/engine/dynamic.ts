// Things drawn every frame on top of the static layers: flames, the hearth fire, room plaques and
// lanterns, chairs, laptops with their trinkets, will-o'-wisps, mist and the parchment prompts.

import type { Trinket } from '../../shared/characterGen';
import type { RoomStatus, Slot } from '../../shared/types';
import { STATUS_COLOURS } from '../../shared/status';
import {
  ATRIUM_BOX,
  HOUSE_RECT,
  LECTERN,
  ROOM_ORIGIN,
  doorLantern,
  type SeatSpec,
  type Vec,
} from './geometry';
import type { LightSpot } from './lightSpots';
import { BRASS, INK, contactShadow, ellipseInk, fillInk, line, parchmentTag, rectInk, rrPath, setLetterSpacing, type Ctx } from './primitives';

// ---------------------------------------------------------------------------------------------
// Soft glow sprites, made once per colour
// ---------------------------------------------------------------------------------------------

const glowSprites = new Map<string, HTMLCanvasElement>();
const GLOW_SIZE = 64;

function glowSprite(colour: string): HTMLCanvasElement {
  let sprite = glowSprites.get(colour);
  if (!sprite) {
    sprite = document.createElement('canvas');
    sprite.width = GLOW_SIZE;
    sprite.height = GLOW_SIZE;
    const g = sprite.getContext('2d');
    if (g) {
      const mid = GLOW_SIZE / 2;
      g.fillStyle = colour;
      g.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
      // Keep the colour only where a soft round mask is opaque.
      const mask = g.createRadialGradient(mid, mid, 0, mid, mid, mid);
      mask.addColorStop(0, 'rgba(0,0,0,1)');
      mask.addColorStop(0.45, 'rgba(0,0,0,0.45)');
      mask.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = mask;
      g.fillRect(0, 0, GLOW_SIZE, GLOW_SIZE);
    }
    glowSprites.set(colour, sprite);
  }
  return sprite;
}

export function drawGlow(ctx: Ctx, x: number, y: number, radius: number, colour: string, alpha: number): void {
  const outer = ctx.globalAlpha;
  ctx.globalAlpha = outer * alpha;
  ctx.drawImage(glowSprite(colour), x - radius, y - radius, radius * 2, radius * 2);
  ctx.globalAlpha = outer;
}

export function disposeDynamic(): void {
  for (const sprite of glowSprites.values()) {
    sprite.width = 0;
    sprite.height = 0;
  }
  glowSprites.clear();
}

// ---------------------------------------------------------------------------------------------
// Flames
// ---------------------------------------------------------------------------------------------

const FLAME_CORE = new Map<string, string>();

/** The pale heart of a flame: the flame colour mixed halfway to white. */
function flameCore(colour: string): string {
  let core = FLAME_CORE.get(colour);
  if (!core) {
    const n = parseInt(colour.slice(1), 16);
    const mix = (v: number): number => Math.round(v + (255 - v) * 0.6);
    core = `rgb(${mix((n >> 16) & 255)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
    FLAME_CORE.set(colour, core);
  }
  return core;
}

export function drawFlame(ctx: Ctx, x: number, y: number, t: number, seed: number, scale = 1, colour = '#f2a541'): void {
  const flicker = 0.85 + 0.15 * Math.sin(t * 11 + seed * 3.1) + 0.06 * Math.sin(t * 23 + seed);
  const sway = Math.sin(t * 6 + seed) * 0.5;
  const h = 6.5 * scale * flicker;
  const w = 2.4 * scale;
  drawGlow(ctx, x, y - h * 0.4, 9 * scale, colour, 0.28 * flicker);
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.quadraticCurveTo(x + w * 1.4 + sway, y - h * 0.35, x, y + 0.4);
  ctx.quadraticCurveTo(x - w * 1.4 + sway, y - h * 0.35, x, y - h);
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - h * 0.62);
  ctx.quadraticCurveTo(x + w * 0.7, y - h * 0.22, x, y);
  ctx.quadraticCurveTo(x - w * 0.7, y - h * 0.22, x, y - h * 0.62);
  ctx.fillStyle = flameCore(colour);
  ctx.fill();
}

/** Offsets from a light spot's position to where its flames burn. */
function flameOffsets(kind: LightSpot['kind']): ReadonlyArray<readonly [number, number]> {
  switch (kind) {
    case 'candelabra':
      return [
        [0, -9],
        [-7, -6],
        [7, -6],
      ];
    case 'sconce':
      return [[0, -6]];
    case 'side-candle':
      return [[0, -1]];
    case 'station-candle':
      return [[0, 3]];
    case 'lectern-candle':
    case 'todo-candle':
      return [[0, -1]];
    default:
      return [];
  }
}

/**
 * Draws every flame, lamp glow and pumpkin glow. Room-tier lights burn only in rooms that are not
 * idle, and burn in the colour of the room's status.
 */
export function drawLights(ctx: Ctx, spots: readonly LightSpot[], statuses: readonly RoomStatus[], t: number): void {
  spots.forEach((spot, index) => {
    let colour = '#f2a541';
    if (spot.tier === 'room' && spot.slot !== undefined) {
      const status = statuses[spot.slot];
      if (status === 'idle') {
        return;
      }
      colour = STATUS_COLOURS[status];
    }
    if (spot.kind === 'door-lantern') {
      return;
    }
    if (spot.kind === 'hearth') {
      drawHearthFire(ctx, spot.pos.x, spot.pos.y, t);
    } else if (spot.kind === 'lamp-post') {
      const flicker = 0.9 + 0.1 * Math.sin(t * 5 + index);
      drawGlow(ctx, spot.pos.x, spot.pos.y, 22, '#f2c777', 0.4 * flicker);
      ctx.fillStyle = '#ffe3a0';
      ctx.fillRect(spot.pos.x - 3, spot.pos.y - 4, 6, 8);
    } else if (spot.kind === 'pumpkin') {
      const flicker = 0.8 + 0.2 * Math.sin(t * 9 + index * 2);
      drawGlow(ctx, spot.pos.x, spot.pos.y, 16, '#ffb43a', 0.38 * flicker);
    } else {
      for (const [dx, dy] of flameOffsets(spot.kind)) {
        drawFlame(ctx, spot.pos.x + dx, spot.pos.y + dy, t, index + dx, spot.kind === 'candelabra' ? 0.8 : 1, colour);
      }
    }
  });
}

function drawHearthFire(ctx: Ctx, x: number, y: number, t: number): void {
  const base = y + 14;
  drawGlow(ctx, x, y, 46, '#f2a541', 0.32 + 0.05 * Math.sin(t * 7));
  // Logs.
  line(ctx, x - 22, base, x + 22, base - 2, INK, 7);
  line(ctx, x - 22, base, x + 22, base - 2, '#4a2c1e', 4.5);
  // Tongues of flame.
  const tongues: Array<[number, number, string]> = [
    [-18, 15, '#e5533d'],
    [-8, 24, '#f2a541'],
    [4, 28, '#f2a541'],
    [15, 20, '#e5533d'],
    [-2, 17, '#ffe3a0'],
  ];
  tongues.forEach(([dx, height, colour], i) => {
    const h = height * (0.82 + 0.18 * Math.sin(t * 8 + i * 1.7));
    const sway = Math.sin(t * 5 + i) * 2;
    ctx.beginPath();
    ctx.moveTo(x + dx - 7, base - 2);
    ctx.quadraticCurveTo(x + dx - 4 + sway, base - h * 0.5, x + dx + sway, base - h);
    ctx.quadraticCurveTo(x + dx + 4 + sway, base - h * 0.5, x + dx + 7, base - 2);
    ctx.closePath();
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = INK;
    ctx.stroke();
  });
}

// ---------------------------------------------------------------------------------------------
// Room plaques and lanterns
// ---------------------------------------------------------------------------------------------

const NUMERALS = ['I', 'II', 'III', 'IV'] as const;
const MAX_NAME_CHARS = 16;

export function plaqueTitle(slot: Slot, name: string): string {
  const shown = name.length > MAX_NAME_CHARS ? `${name.slice(0, MAX_NAME_CHARS - 1)}\u2026` : name;
  return `${NUMERALS[slot]} \u00b7 ${shown.toUpperCase()}`;
}

/** The brass name plaque on the room's north wall, top-left, with the status text beside it. */
export function drawRoomPlaque(ctx: Ctx, slot: Slot, name: string, status: RoomStatus, statusText: string, t: number): void {
  const o = ROOM_ORIGIN[slot];
  const x = o.x + 14;
  const y = o.y + 3;
  const title = plaqueTitle(slot, name);

  ctx.font = '700 12px "Cormorant Garamond", serif';
  setLetterSpacing(ctx, 1.2);
  const titleW = Math.ceil(ctx.measureText(title).width) + 12;
  rectInk(ctx, x, y, titleW, 15, BRASS, 2, 1.6);
  ctx.fillStyle = '#24160c';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, x + 6, y + 8);

  // A small lantern, then the status in the lantern's colour.
  const lx = x + titleW + 10;
  const glass = STATUS_COLOURS[status];
  const lit = status !== 'idle';
  if (lit) {
    const pulse = status === 'approval' ? 0.7 + 0.3 * Math.sin(t * 4) : status === 'question' ? 0.75 + 0.25 * Math.sin(t * 2.4) : 0.85;
    drawGlow(ctx, lx, y + 8, 14, glass, 0.55 * pulse);
  }
  line(ctx, lx, y, lx, y + 2.5, INK, 1.2);
  rectInk(ctx, lx - 3, y + 2.5, 6, 9, glass, 1.5, 1.4);
  line(ctx, lx - 3.5, y + 2.5, lx + 3.5, y + 2.5, INK, 1.6);

  ctx.font = '700 11px "Cormorant Garamond", serif';
  setLetterSpacing(ctx, 1.4);
  ctx.fillStyle = lit ? glass : '#968a99';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(21,15,19,0.85)';
  ctx.strokeText(statusText, lx + 8, y + 8);
  ctx.fillText(statusText, lx + 8, y + 8);
  setLetterSpacing(ctx, 0);
}

/** The plaque of a closed wing: the slot numeral and CLOSED WING, faded to half, with no status beside it. */
export function drawClosedPlaque(ctx: Ctx, slot: Slot, missing = false): void {
  const o = ROOM_ORIGIN[slot];
  const x = o.x + 14;
  const y = o.y + 3;
  const title = `${NUMERALS[slot]} \u00b7 ${missing ? 'FOLDER MISSING' : 'CLOSED WING'}`;
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.font = '700 12px "Cormorant Garamond", serif';
  setLetterSpacing(ctx, 1.2);
  const titleW = Math.ceil(ctx.measureText(title).width) + 12;
  rectInk(ctx, x, y, titleW, 15, BRASS, 2, 1.6);
  ctx.fillStyle = '#24160c';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, x + 6, y + 8);
  setLetterSpacing(ctx, 0);
  ctx.restore();
}

/** The lantern over a room's door, seen from the atrium. Its glass shows the room's status. */
export function drawDoorLantern(ctx: Ctx, slot: Slot, status: RoomStatus, t: number): void {
  const p = doorLantern(slot);
  const glass = STATUS_COLOURS[status];
  if (status !== 'idle') {
    const pulse = status === 'approval' ? 0.65 + 0.35 * Math.sin(t * 4) : status === 'question' ? 0.75 + 0.25 * Math.sin(t * 2.4) : 0.9;
    drawGlow(ctx, p.x, p.y, 24, glass, 0.5 * pulse);
  }
  line(ctx, p.x, p.y - 8, p.x, p.y - 4, INK, 1.4);
  rectInk(ctx, p.x - 4, p.y - 4, 8, 11, glass, 1.8, 1.6);
  line(ctx, p.x - 4.8, p.y - 4, p.x + 4.8, p.y - 4, INK, 2);
  line(ctx, p.x - 4.8, p.y + 7, p.x + 4.8, p.y + 7, INK, 2);
}

// ---------------------------------------------------------------------------------------------
// Chairs, laptops and trinkets
// ---------------------------------------------------------------------------------------------

export function drawChairSeatAndBack(ctx: Ctx, seat: SeatSpec, colour: string, part: 'whole' | 'seat' | 'back'): void {
  const { x, y } = seat.chair;
  if (seat.row === 'north') {
    // Faces south: the tall arched back stands behind the sitter.
    contactShadow(ctx, x, y + 8, 12, 3, 0.35);
    ctx.beginPath();
    ctx.moveTo(x - 10, y - 2);
    ctx.lineTo(x - 10, y - 13);
    ctx.arc(x, y - 13, 10, Math.PI, 0);
    ctx.lineTo(x + 10, y - 2);
    ctx.closePath();
    fillInk(ctx, colour, 1.8);
    ctx.beginPath();
    ctx.arc(x, y - 13, 5.4, Math.PI, 0);
    ctx.lineTo(x + 5.4, y - 6);
    ctx.lineTo(x - 5.4, y - 6);
    ctx.closePath();
    ctx.fillStyle = 'rgba(21,15,19,0.28)';
    ctx.fill();
    rectInk(ctx, x - 10, y - 4, 20, 11, colour, 3, 1.8);
    return;
  }
  // Faces north: seen from behind. The seat is drawn first, the back after the sitter.
  if (part !== 'back') {
    contactShadow(ctx, x, y + 9, 12, 3, 0.35);
    rectInk(ctx, x - 10, y - 5, 20, 11, colour, 3, 1.8);
  }
  if (part !== 'seat') {
    ctx.beginPath();
    ctx.moveTo(x - 10, y + 9);
    ctx.lineTo(x - 10, y - 2);
    ctx.arc(x, y - 2, 10, Math.PI, 0);
    ctx.lineTo(x + 10, y + 9);
    ctx.closePath();
    fillInk(ctx, colour, 1.8);
    ctx.beginPath();
    ctx.arc(x, y - 2, 5.4, Math.PI, 0);
    ctx.lineTo(x + 5.4, y + 5);
    ctx.lineTo(x - 5.4, y + 5);
    ctx.closePath();
    ctx.fillStyle = 'rgba(21,15,19,0.28)';
    ctx.fill();
  }
}

export interface LaptopOwner {
  /** The owner is typing or running something, so the screen glows. */
  active: boolean;
  /** 0..1, shown on the tiny context meter. */
  fill: number;
}

export function drawLaptop(ctx: Ctx, seat: SeatSpec, owner: LaptopOwner | null, t: number): void {
  const { x, y } = seat.laptop;
  const w = 22;
  if (!owner) {
    rectInk(ctx, x - w / 2, y - 2, w, 6, '#3a3340', 1, 1.4);
    return;
  }
  const meterColour = owner.fill > 0.8 ? '#ff8da2' : '#f2b45a';
  if (seat.row === 'north') {
    // The sitter is north of the laptop, so the lid's back faces the viewer.
    rectInk(ctx, x - w / 2, y - 6, w, 11, '#3a3340', 1.5, 1.6);
    ellipseInk(ctx, x, y - 1.8, 2, 1.6, owner.active ? '#f2b45a' : '#8a6a2c', 0.8);
    ctx.fillStyle = '#151017';
    ctx.fillRect(x - 8, y + 1.2, 16, 2.4);
    ctx.fillStyle = meterColour;
    ctx.fillRect(x - 8, y + 1.2, 16 * owner.fill, 2.4);
    return;
  }
  // The sitter is south of the laptop, so the screen faces the viewer.
  rectInk(ctx, x - w / 2, y - 1, w, 6, '#6a6169', 1, 1.4);
  ctx.fillStyle = 'rgba(21,15,19,0.5)';
  for (let i = 0; i < 4; i += 1) {
    ctx.fillRect(x - 8 + i * 4.5, y + 1, 3, 1.4);
  }
  rectInk(ctx, x - w / 2, y - 13, w, 12, '#241a22', 1.2, 1.6);
  ctx.fillStyle = owner.active ? '#3a2a1f' : '#1d1a3a';
  ctx.fillRect(x - w / 2 + 2, y - 11, w - 4, 8);
  if (owner.active) {
    ctx.fillStyle = '#f2b45a';
    for (let i = 0; i < 3; i += 1) {
      const lineW = 4 + ((Math.floor(t * 3) + i * 3) % 7);
      ctx.fillRect(x - w / 2 + 3, y - 10.2 + i * 2.4, lineW, 1);
    }
  }
  ctx.fillStyle = '#151017';
  ctx.fillRect(x - 8, y - 4.6, 16, 1.6);
  ctx.fillStyle = meterColour;
  ctx.fillRect(x - 8, y - 4.6, 16 * owner.fill, 1.6);
}

export function drawTrinket(ctx: Ctx, kind: Trinket, p: Vec, t: number): void {
  const { x, y } = p;
  switch (kind) {
    case 'mug': {
      rectInk(ctx, x - 3, y - 6, 6, 7, '#efe4cc', 1.2, 1.3);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(x + 3.4, y - 3, 2, -Math.PI / 2, Math.PI / 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(239,228,204,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const sway = Math.sin(t * 2) * 1.2;
      ctx.moveTo(x - 1, y - 7);
      ctx.quadraticCurveTo(x - 2 + sway, y - 10, x, y - 12);
      ctx.stroke();
      break;
    }
    case 'plant':
      rectInk(ctx, x - 3, y - 4, 6, 5, '#a5483f', 1, 1.3);
      ellipseInk(ctx, x - 2, y - 7, 2.6, 1.7, '#4a7a3a', 1);
      ellipseInk(ctx, x + 2, y - 8, 2.6, 1.7, '#5a8a44', 1);
      ellipseInk(ctx, x, y - 10, 1.8, 2.2, '#4a7a3a', 1);
      break;
    case 'duck':
      ellipseInk(ctx, x, y - 2.5, 4, 3, '#f2d24a', 1.2);
      ellipseInk(ctx, x + 2.2, y - 6, 2.4, 2.4, '#f2d24a', 1.2);
      ctx.fillStyle = '#e07a2a';
      ctx.fillRect(x + 4, y - 6, 2.4, 1.4);
      break;
    case 'crystal': {
      drawGlow(ctx, x, y - 5, 9, '#b9aaff', 0.35 + 0.1 * Math.sin(t * 3));
      ctx.beginPath();
      ctx.moveTo(x, y - 10);
      ctx.lineTo(x + 3.4, y - 5);
      ctx.lineTo(x, y);
      ctx.lineTo(x - 3.4, y - 5);
      ctx.closePath();
      fillInk(ctx, '#b9aaff', 1.2);
      break;
    }
    case 'notes':
      rectInk(ctx, x - 4, y - 3, 8, 4, '#e8d7b2', 0.5, 1.1);
      rectInk(ctx, x - 3.4, y - 6, 7.4, 4, '#f5ead2', 0.5, 1.1);
      break;
  }
}

// ---------------------------------------------------------------------------------------------
// Garden wisps and mist
// ---------------------------------------------------------------------------------------------

export interface WispSpec {
  cx: number;
  cy: number;
  ax: number;
  ay: number;
  speed: number;
  phase: number;
  colour: string;
}

export const WISPS: readonly WispSpec[] = [
  { cx: 40, cy: 430, ax: 26, ay: 150, speed: 0.31, phase: 0, colour: '#bfe8c8' },
  { cx: 1362, cy: 410, ax: 26, ay: 170, speed: 0.27, phase: 2.1, colour: '#cbbcff' },
  { cx: 700, cy: 98, ax: 120, ay: 16, speed: 0.36, phase: 4.2, colour: '#bfe8c8' },
  { cx: 380, cy: 690, ax: 140, ay: 40, speed: 0.22, phase: 1.1, colour: '#cbbcff' },
];

export function wispPosition(w: WispSpec, t: number, still: boolean, lag = 0): Vec {
  const time = still ? 0 : t - lag;
  return {
    x: w.cx + Math.sin(time * w.speed + w.phase) * w.ax,
    y: w.cy + Math.sin(time * w.speed * 1.37 + w.phase * 0.7) * w.ay,
  };
}

export function drawWisps(ctx: Ctx, t: number, still: boolean): void {
  for (const w of WISPS) {
    const trail = still ? 0 : 5;
    for (let i = trail; i >= 1; i -= 1) {
      const p = wispPosition(w, t, still, i * 0.12);
      drawGlow(ctx, p.x, p.y, 7 - i, w.colour, 0.14);
    }
    const p = wispPosition(w, t, still);
    const pulse = 0.8 + 0.2 * Math.sin(t * 3 + w.phase);
    drawGlow(ctx, p.x, p.y, 18, w.colour, 0.45 * pulse);
    ctx.fillStyle = '#f4fff4';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

const MIST_COLOUR = '#b0b8de';

/** A cold mist rolling across the floors of the house. `amount` is 0..1. */
export function drawMist(ctx: Ctx, t: number, amount: number, still: boolean): void {
  if (amount <= 0.01) {
    return;
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(HOUSE_RECT.x, HOUSE_RECT.y, HOUSE_RECT.w, HOUSE_RECT.h);
  ctx.rect(ATRIUM_BOX.x, ATRIUM_BOX.y, ATRIUM_BOX.w, ATRIUM_BOX.h);
  ctx.clip();
  const blobs = 9;
  for (let i = 0; i < blobs; i += 1) {
    const speed = 9 + (i % 3) * 5;
    const span = HOUSE_RECT.w + 400;
    const x = HOUSE_RECT.x - 200 + (((i * 197 + (still ? 0 : t * speed)) % span) + span) % span;
    const y = HOUSE_RECT.y + 60 + ((i * 131) % (HOUSE_RECT.h - 120)) + (still ? 0 : Math.sin(t * 0.3 + i) * 12);
    const radius = 130 + (i % 4) * 30;
    drawGlow(ctx, x, y, radius, MIST_COLOUR, 0.2 * amount);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// Prompts and tags
// ---------------------------------------------------------------------------------------------

/** The parchment prompt over the thing the player can use. */
export function drawPrompt(ctx: Ctx, label: string, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  parchmentTag(ctx, `[E] ${label}`, 0, 0, '700 12px "Alegreya Sans", sans-serif', 6, 18);
  // A little tail pointing down at the thing.
  ctx.beginPath();
  ctx.moveTo(-3, 0);
  ctx.lineTo(0, 4);
  ctx.lineTo(3, 0);
  ctx.closePath();
  fillInk(ctx, '#e8d7b2', 1.4);
  ctx.restore();
}

/** A small name tag over a familiar. */
export function drawNameTag(ctx: Ctx, name: string, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  parchmentTag(ctx, name, 0, 0, '600 12px "Cormorant Garamond", serif', 5, 15);
  ctx.restore();
}

/** A tiny ink chip with the model a familiar runs on. Brass text, so it reads as a label and not as a card. */
export function drawModelChip(ctx: Ctx, text: string, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.font = '500 10px "JetBrains Mono", monospace';
  const width = Math.ceil(ctx.measureText(text).width) + 10;
  const height = 13;
  rrPath(ctx, -width / 2, -height, width, height, 3);
  fillInk(ctx, '#1e1621', 1.4);
  ctx.fillStyle = BRASS;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, -height / 2 + 0.5);
  ctx.restore();
}

/** The parchment speech tag that shows the intro line. It wraps onto two lines when long. */
export function drawSpeechTag(ctx: Ctx, text: string, x: number, y: number, scale: number, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.font = 'italic 600 12px "Cormorant Garamond", serif';
  const words = text.split(' ');
  const lines: string[] = [''];
  for (const word of words) {
    const current = lines[lines.length - 1];
    const trial = current ? `${current} ${word}` : word;
    if (ctx.measureText(trial).width > 118 && current) {
      lines.push(word);
    } else {
      lines[lines.length - 1] = trial;
    }
  }
  const width = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14;
  const height = lines.length * 13 + 8;
  const left = -width / 2;
  const top = -height - 6;
  rrPath(ctx, left, top, width, height, 4);
  const gradient = ctx.createLinearGradient(0, top, 0, top + height);
  gradient.addColorStop(0, '#f5ead2');
  gradient.addColorStop(1, '#e8d7b2');
  fillInk(ctx, gradient, 1.6);
  ctx.beginPath();
  ctx.moveTo(-4, top + height - 0.5);
  ctx.lineTo(0, -1);
  ctx.lineTo(4, top + height - 0.5);
  fillInk(ctx, '#e8d7b2', 1.4);
  ctx.fillStyle = '#2b1d14';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, 0, top + 4 + 6.5 + i * 13));
  ctx.restore();
}

/** The "Ready for review" tag over a familiar holding a green lantern. */
export function drawReadyTag(ctx: Ctx, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  parchmentTag(ctx, 'Ready for review', 0, 0, '700 11px "Alegreya Sans", sans-serif', 5, 15);
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// The spectral quill on the Lectern
// ---------------------------------------------------------------------------------------------

/** Pen positions along one written line. The pen starts the line again after the last one. */
const QUILL_STEPS = 8;
/** The written line, across the open book on the Lectern. */
const QUILL_LEFT = LECTERN.x - 12;
const QUILL_RIGHT = LECTERN.x + 12;
const QUILL_Y = LECTERN.y - 17;
/** Top edge of the Quill_Plaque, under the Lectern's desk. */
const QUILL_PLAQUE_TOP = LECTERN.y + 24;

/**
 * The spectral quill writing on the Lectern, and its Quill_Plaque under the desk. The pen moves one
 * step every third of a second, the same beat the laptop typing lines use. `label` is the plaque
 * text. The caller draws it only while the snapshot has a specsQuill.
 */
export function drawQuill(ctx: Ctx, t: number, label: string): void {
  const beat = Math.floor(t * 3) % QUILL_STEPS;
  const nibX = QUILL_LEFT + ((QUILL_RIGHT - QUILL_LEFT) * beat) / (QUILL_STEPS - 1);
  const nibY = QUILL_Y;

  // The ink already laid down on this line.
  line(ctx, QUILL_LEFT, nibY, nibX, nibY, 'rgba(43,29,20,0.6)', 0.9);

  // The feather: a glow, a curved vane down one side of the shaft, then the shaft itself.
  const topX = nibX + 5;
  const topY = nibY - 13;
  drawGlow(ctx, (nibX + topX) / 2, (nibY + topY) / 2, 10, '#b9aaff', 0.4);
  ctx.beginPath();
  ctx.moveTo(nibX, nibY);
  ctx.quadraticCurveTo(nibX + 8, nibY - 7, topX, topY);
  ctx.quadraticCurveTo(nibX + 4, nibY - 4, nibX, nibY);
  ctx.closePath();
  fillInk(ctx, '#efe4cc', 1);
  line(ctx, nibX, nibY, topX, topY, INK, 1.2);

  // The plaque, in the same brass style as the station plaques.
  ctx.font = '600 11px "Cormorant Garamond", serif';
  const width = Math.ceil(ctx.measureText(label).width) + 12;
  rectInk(ctx, LECTERN.x - width / 2, QUILL_PLAQUE_TOP, width, 13, BRASS, 2, 1.5);
  ctx.fillStyle = '#24160c';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, LECTERN.x, QUILL_PLAQUE_TOP + 6.8);
}
