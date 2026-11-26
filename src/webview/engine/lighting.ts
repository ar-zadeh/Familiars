// The lighting pass. Light is the interface: the house is dark, and light marks what needs you.
//
// The frame loop in world.ts calls applyLighting once per frame, after the world is drawn in world
// space and before the unlit labels. The pass does, in order:
//   1. fog, low over the garden, drawn into the scene so the lights can colour it
//   2. the light map, at half the canvas resolution: base darkness, moonlight, then every light
//      added on top. Multiplied over the scene in one draw.
//   3. bloom: a small halo on the brightest lights
//   4. dust in the moonlight, then the vignette and the paper grain
//
// Nothing is allocated per frame. Sprites, the shaft, fog, vignette and grain are made once and
// reused, and the light map canvas is only resized when the canvas is.

import { STATUS_COLOURS } from '../../shared/status';
import type { RoomStatus } from '../../shared/types';
import { ATRIUM_BOX, SLOTS, WORLD_H, WORLD_W, roomRect } from './geometry';
import { SHAFT_DROP, SHAFT_SLANT, type LightSpot, type MoonShaft } from './lightSpots';
import type { Ctx } from './primitives';

// ---------------------------------------------------------------------------------------------
// Light pool: lights that change every frame (familiars, the player, wisps)
// ---------------------------------------------------------------------------------------------

export interface DynamicLight {
  x: number;
  y: number;
  radius: number;
  colour: string;
  intensity: number;
  bloom: number;
}

/** A reusable list of lights. `reset` empties it without freeing the entries. */
export class LightPool {
  readonly items: DynamicLight[] = [];
  count = 0;

  reset(): void {
    this.count = 0;
  }

  add(x: number, y: number, radius: number, colour: string, intensity: number, bloom = 0): void {
    let light = this.items[this.count];
    if (!light) {
      light = { x: 0, y: 0, radius: 0, colour: '', intensity: 0, bloom: 0 };
      this.items.push(light);
    }
    light.x = x;
    light.y = y;
    light.radius = radius;
    light.colour = colour;
    light.intensity = intensity;
    light.bloom = bloom;
    this.count += 1;
  }
}

export interface LightingFrame {
  /** Drawing context, already in world space. */
  ctx: Ctx;
  /** Seconds since the world started. */
  time: number;
  /** Camera centre and zoom. */
  camera: { x: number; y: number; zoom: number };
  /** Every flame and lamp in the world. */
  lights: readonly LightSpot[];
  /** Each slot's room status. Room lights burn in its colour, and not at all while idle. */
  roomStatus: readonly RoomStatus[];
  /** The moonlight that falls through each window of each room, closed wings included. */
  shafts: readonly MoonShaft[];
  /** Lights that move: familiars, the player, wisps. */
  dynamic: LightPool;
  /** Reduced motion: no flicker, fog drift or dust. */
  reduced: boolean;
  /** Brighter house: a well-lit evening instead of night. Read every frame, so it applies at once. */
  bright: boolean;
}

// ---------------------------------------------------------------------------------------------
// Tuning
// ---------------------------------------------------------------------------------------------

/** What the light map holds where nothing shines: the dark of a house at night. */
const AMBIENT_INDOOR = 'rgb(38,35,60)';
/** Added outside the walls: cool moonlight on the garden. */
const MOON_OUTDOOR = 'rgb(58,76,126)';
const MOON_COLOUR = '#8fa6ff';
const FOG_COLOUR = '#a9b4dc';
const WHITE_MIX = 0.3;
const SPRITE_SIZE = 128;

/**
 * The Brighter house option: the same house on a well-lit evening. The ambient floor rises, the
 * vignette, fog, grain and bloom come down, and the lights keep their colours. Candlelit Ink stays
 * warm, so the floor is a warm dusk and not grey.
 */
interface Tuning {
  ambient: string;
  moonOutdoor: string;
  /** Multiplies the opacity of the fog banks. */
  fog: number;
  /** Multiplies the opacity of the bloom halos. */
  bloom: number;
  /** Opacity of the paper grain. */
  grain: number;
  /**
   * True: a room's status light tints the floor (source-over) and does not add to it. Added to a
   * bright floor, green and rose clip to white and stop telling the rooms apart.
   */
  tintStatus: boolean;
}

const NIGHT: Tuning = { ambient: AMBIENT_INDOOR, moonOutdoor: MOON_OUTDOOR, fog: 1, bloom: 0.5, grain: 1, tintStatus: false };
const BRIGHT: Tuning = { ambient: 'rgb(150,132,138)', moonOutdoor: 'rgb(38,54,96)', fog: 0.35, bloom: 0.3, grain: 0.45, tintStatus: true };

// ---------------------------------------------------------------------------------------------
// Offscreen resources, made once
// ---------------------------------------------------------------------------------------------

let lightCanvas: HTMLCanvasElement | null = null;
let lightCtx: CanvasRenderingContext2D | null = null;
let shaftSprite: HTMLCanvasElement | null = null;
let fogSprite: HTMLCanvasElement | null = null;
let vignetteSprite: HTMLCanvasElement | null = null;
let vignetteBrightSprite: HTMLCanvasElement | null = null;
let grainTile: HTMLCanvasElement | null = null;
let grainPattern: CanvasPattern | null = null;
const lightSprites = new Map<string, HTMLCanvasElement>();
const bloomSprites = new Map<string, HTMLCanvasElement>();
const bloomQueue = new LightPool();

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  return ctx ? { canvas, ctx } : null;
}

function rgbOf(colour: string): [number, number, number] {
  const n = parseInt(colour.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function radialSprite(colour: string, mixWhite: number, stops: ReadonlyArray<readonly [number, number]>): HTMLCanvasElement {
  const made = makeCanvas(SPRITE_SIZE, SPRITE_SIZE);
  if (!made) {
    return document.createElement('canvas');
  }
  const [r, g, b] = rgbOf(colour).map((v) => Math.round(v + (255 - v) * mixWhite));
  const mid = SPRITE_SIZE / 2;
  const gradient = made.ctx.createRadialGradient(mid, mid, 0, mid, mid, mid);
  for (const [at, alpha] of stops) {
    gradient.addColorStop(at, `rgba(${r},${g},${b},${alpha})`);
  }
  made.ctx.fillStyle = gradient;
  made.ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  return made.canvas;
}

function lightSprite(colour: string): HTMLCanvasElement {
  let sprite = lightSprites.get(colour);
  if (!sprite) {
    sprite = radialSprite(colour, WHITE_MIX, [
      [0, 1],
      [0.18, 0.8],
      [0.4, 0.5],
      [0.65, 0.2],
      [1, 0],
    ]);
    lightSprites.set(colour, sprite);
  }
  return sprite;
}

function bloomSprite(colour: string): HTMLCanvasElement {
  let sprite = bloomSprites.get(colour);
  if (!sprite) {
    sprite = radialSprite(colour, 0.15, [
      [0, 0.9],
      [0.2, 0.42],
      [0.5, 0.1],
      [1, 0],
    ]);
    bloomSprites.set(colour, sprite);
  }
  return sprite;
}

/** One slanted shaft of moonlight, soft at its edges and fading toward the south. */
function getShaftSprite(): HTMLCanvasElement {
  if (!shaftSprite) {
    const pad = 12;
    const size = SHAFT_DROP + pad * 2 + 24;
    const made = makeCanvas(size, size);
    shaftSprite = made ? made.canvas : document.createElement('canvas');
    if (made) {
      const g = made.ctx;
      g.filter = 'blur(3px)';
      const gradient = g.createLinearGradient(0, pad, 0, pad + SHAFT_DROP);
      gradient.addColorStop(0, 'rgba(170,190,255,0.95)');
      gradient.addColorStop(0.6, 'rgba(170,190,255,0.4)');
      gradient.addColorStop(1, 'rgba(170,190,255,0)');
      g.fillStyle = gradient;
      g.beginPath();
      g.moveTo(pad, pad);
      g.lineTo(pad + 40, pad);
      g.lineTo(pad + 40 + SHAFT_SLANT, pad + SHAFT_DROP);
      g.lineTo(pad + SHAFT_SLANT, pad + SHAFT_DROP);
      g.closePath();
      g.fill();
    }
  }
  return shaftSprite;
}

function getFogSprite(): HTMLCanvasElement {
  if (!fogSprite) {
    fogSprite = radialSprite(FOG_COLOUR, 0, [
      [0, 0.9],
      [0.45, 0.45],
      [0.8, 0.12],
      [1, 0],
    ]);
  }
  return fogSprite;
}

function getVignette(bright: boolean): HTMLCanvasElement {
  const existing = bright ? vignetteBrightSprite : vignetteSprite;
  if (existing) {
    return existing;
  }
  {
    const made = makeCanvas(96, 96);
    const sprite = made ? made.canvas : document.createElement('canvas');
    if (bright) {
      vignetteBrightSprite = sprite;
    } else {
      vignetteSprite = sprite;
    }
    if (made) {
      const gradient = made.ctx.createRadialGradient(48, 48, 22, 48, 48, 68);
      gradient.addColorStop(0, 'rgba(7,6,10,0)');
      gradient.addColorStop(1, bright ? 'rgba(7,6,10,0.14)' : 'rgba(7,6,10,0.66)');
      made.ctx.fillStyle = gradient;
      made.ctx.fillRect(0, 0, 96, 96);
    }
    return sprite;
  }
}

/** A small tile of paper noise, light and dark specks, made once and tiled over the screen. */
function getGrain(ctx: Ctx): CanvasPattern | null {
  if (!grainPattern) {
    const size = 192;
    const made = makeCanvas(size, size);
    if (!made) {
      return null;
    }
    grainTile = made.canvas;
    const image = made.ctx.createImageData(size, size);
    const data = image.data;
    for (let i = 0; i < size * size; i += 1) {
      const dark = Math.random() < 0.55;
      data[i * 4] = dark ? 20 : 255;
      data[i * 4 + 1] = dark ? 14 : 240;
      data[i * 4 + 2] = dark ? 18 : 205;
      data[i * 4 + 3] = Math.random() * (dark ? 15 : 12);
    }
    made.ctx.putImageData(image, 0, 0);
    grainPattern = ctx.createPattern(made.canvas, 'repeat');
  }
  return grainPattern;
}

function ensureLightMap(canvasW: number, canvasH: number): CanvasRenderingContext2D | null {
  const w = Math.max(1, Math.ceil(canvasW / 2));
  const h = Math.max(1, Math.ceil(canvasH / 2));
  if (!lightCanvas) {
    const made = makeCanvas(w, h);
    if (!made) {
      return null;
    }
    lightCanvas = made.canvas;
    lightCtx = made.ctx;
  } else if (lightCanvas.width !== w || lightCanvas.height !== h) {
    lightCanvas.width = w;
    lightCanvas.height = h;
  }
  return lightCtx;
}

/** Frees every offscreen canvas. The next frame makes them again. */
export function disposeLighting(): void {
  for (const sprite of [lightCanvas, shaftSprite, fogSprite, vignetteSprite, vignetteBrightSprite, grainTile]) {
    if (sprite) {
      sprite.width = 0;
      sprite.height = 0;
    }
  }
  for (const sprite of [...lightSprites.values(), ...bloomSprites.values()]) {
    sprite.width = 0;
    sprite.height = 0;
  }
  lightSprites.clear();
  bloomSprites.clear();
  lightCanvas = null;
  lightCtx = null;
  shaftSprite = null;
  fogSprite = null;
  vignetteSprite = null;
  vignetteBrightSprite = null;
  grainTile = null;
  grainPattern = null;
  bloomQueue.reset();
}

// ---------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------

/** A slow, uneven wobble around 1. `amount` is how far it strays. */
function wobble(t: number, seed: number, amount: number): number {
  if (amount === 0) {
    return 1;
  }
  return 1 + amount * (0.5 * Math.sin(t * 9.1 + seed * 2.3) + 0.3 * Math.sin(t * 14.7 + seed * 5.1 + 1) + 0.2 * Math.sin(t * 23.3 + seed * 0.7));
}

/** The hearth: a steady glow, quick shivers, and now and then a pop of fresh flame. */
function crackle(t: number): number {
  const pop = Math.pow(Math.max(0, Math.sin(t * 2.9) * Math.sin(t * 4.7 + 1.3)), 3) * 0.7;
  return 0.84 + 0.09 * Math.sin(t * 7) + 0.06 * Math.sin(t * 17.3 + 1) + 0.04 * Math.sin(t * 31 + 2) + pop * 0.25;
}

/** Adds the outside of the house, as the world rectangle minus the rooms and the atrium, to the path. */
function outdoorsPath(ctx: Ctx): void {
  ctx.rect(-300, -300, WORLD_W + 600, WORLD_H + 600);
  for (const slot of SLOTS) {
    const r = roomRect(slot);
    ctx.rect(r.x, r.y, r.w, r.h);
  }
  ctx.rect(ATRIUM_BOX.x, ATRIUM_BOX.y, ATRIUM_BOX.w, ATRIUM_BOX.h);
}

// ---------------------------------------------------------------------------------------------
// Fog
// ---------------------------------------------------------------------------------------------

/** x, y (centre), width, height, drift speed, phase. Low over the front garden, thinner at the margins. */
const FOG: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [0, 664, 380, 120, 5, 0],
  [300, 724, 440, 130, 4, 1.3],
  [700, 692, 360, 110, 6, 2.1],
  [1000, 764, 420, 130, 4.5, 3.3],
  [1250, 652, 340, 100, 7, 4.2],
  [150, 794, 400, 100, 3.5, 5.1],
  [800, 804, 380, 90, 5.5, 0.7],
  [520, 622, 300, 90, 3, 2.6],
  [60, 300, 260, 200, 3, 1.9],
  [1300, 420, 260, 200, 3.5, 0.4],
  [40, 520, 240, 180, 2.5, 3.7],
  [1340, 200, 240, 180, 3, 5.5],
  [400, 20, 360, 70, 4, 2.2],
  [1000, 25, 360, 70, 3, 4.4],
];

function drawFog(ctx: Ctx, t: number, strength: number, vx0: number, vy0: number, vx1: number, vy1: number): void {
  const sprite = getFogSprite();
  ctx.save();
  ctx.beginPath();
  outdoorsPath(ctx);
  ctx.clip('evenodd');
  for (const [x0, y, w, h, speed, phase] of FOG) {
    const span = WORLD_W + w;
    const x = ((x0 + speed * t) % span) - w / 2;
    if (x + w / 2 < vx0 || x - w / 2 > vx1 || y + h / 2 < vy0 || y - h / 2 > vy1) {
      continue;
    }
    ctx.globalAlpha = 0.3 * strength * (0.75 + 0.25 * Math.sin(t * 0.15 + phase));
    ctx.drawImage(sprite, x - w / 2, y - h / 2, w, h);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------------------------
// The pass
// ---------------------------------------------------------------------------------------------

export function applyLighting(frame: LightingFrame): void {
  const { ctx } = frame;
  const canvas = ctx.canvas;
  if (canvas.width < 2 || canvas.height < 2) {
    return;
  }
  const lm = ensureLightMap(canvas.width, canvas.height);
  if (!lm) {
    return;
  }
  const animate = !frame.reduced;
  const t = animate ? frame.time : 0;
  const m = ctx.getTransform();
  // The part of the world on screen, for culling.
  const vx0 = -m.e / m.a;
  const vy0 = -m.f / m.d;
  const vx1 = vx0 + canvas.width / m.a;
  const vy1 = vy0 + canvas.height / m.d;

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;

  const tuning = frame.bright ? BRIGHT : NIGHT;

  // 1. Fog.
  drawFog(ctx, t, tuning.fog, vx0, vy0, vx1, vy1);

  // 2. The light map.
  paintLightMap(lm, frame, tuning, m, t, animate, vx0, vy0, vx1, vy1);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(lightCanvas as HTMLCanvasElement, 0, 0, canvas.width, canvas.height);

  // 3. Bloom, in world space.
  ctx.setTransform(m);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < bloomQueue.count; i += 1) {
    const b = bloomQueue.items[i];
    const r = Math.max(16, b.radius * 0.28);
    ctx.globalAlpha = Math.min(1, b.intensity * b.bloom * tuning.bloom);
    ctx.drawImage(bloomSprite(b.colour), b.x - r, b.y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;

  // 4. Dust in the moonlight.
  if (animate) {
    drawDust(ctx, frame.shafts, frame.time);
  }

  // 5. Vignette and paper grain, on the screen.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.drawImage(getVignette(frame.bright), 0, 0, canvas.width, canvas.height);
  const grain = getGrain(ctx);
  if (grain) {
    ctx.globalAlpha = tuning.grain;
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** Draws one light into the light map, and queues its halo. Returns nothing when it is off screen. */
function plot(
  lm: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  colour: string,
  intensity: number,
  bloom: number,
  vx0: number,
  vy0: number,
  vx1: number,
  vy1: number,
  tint = false,
): void {
  if (intensity <= 0.01 || x + radius < vx0 || x - radius > vx1 || y + radius < vy0 || y - radius > vy1) {
    return;
  }
  if (tint) {
    // A wider pool, so the colour of the room reads across the floor.
    radius *= 1.35;
    lm.globalCompositeOperation = 'source-over';
    lm.globalAlpha = Math.min(0.85, intensity * 0.85);
  } else {
    lm.globalAlpha = Math.min(1, intensity);
  }
  lm.drawImage(lightSprite(colour), x - radius, y - radius, radius * 2, radius * 2);
  if (tint) {
    lm.globalCompositeOperation = 'lighter';
  }
  if (bloom > 0 && x > vx0 && x < vx1 && y > vy0 && y < vy1) {
    bloomQueue.add(x, y, radius, colour, intensity, bloom);
  }
}

function paintLightMap(
  lm: CanvasRenderingContext2D,
  frame: LightingFrame,
  tuning: Tuning,
  m: DOMMatrix,
  t: number,
  animate: boolean,
  vx0: number,
  vy0: number,
  vx1: number,
  vy1: number,
): void {
  const canvas = lm.canvas;
  bloomQueue.reset();

  // Base darkness everywhere.
  lm.setTransform(1, 0, 0, 1, 0, 0);
  lm.globalCompositeOperation = 'source-over';
  lm.globalAlpha = 1;
  lm.fillStyle = tuning.ambient;
  lm.fillRect(0, 0, canvas.width, canvas.height);

  // The light map is half the size of the canvas, drawn with the same view.
  lm.setTransform(m.a / 2, 0, 0, m.d / 2, m.e / 2, m.f / 2);
  lm.globalCompositeOperation = 'lighter';

  // Moonlight on the garden, and a paler pool over the graveyard.
  lm.fillStyle = tuning.moonOutdoor;
  lm.beginPath();
  outdoorsPath(lm);
  lm.fill('evenodd');
  plot(lm, 700, 100, 280, MOON_COLOUR, 0.4, 0, vx0, vy0, vx1, vy1);

  // Moonlight through the north windows.
  const shaft = getShaftSprite();
  lm.globalAlpha = 0.5 + (animate ? 0.04 * Math.sin(t * 0.3) : 0);
  for (const s of frame.shafts) {
    if (s.x + 160 < vx0 || s.x > vx1 || s.y + 120 < vy0 || s.y > vy1) {
      continue;
    }
    lm.drawImage(shaft, s.x - 12, s.y - 12);
  }

  // Candles, sconces, lamps, pumpkins and the hearth.
  const lights = frame.lights;
  for (let i = 0; i < lights.length; i += 1) {
    const s = lights[i];
    let colour = s.colour ?? '#f2b45a';
    let intensity = s.intensity;
    let tint = false;
    if (s.tier === 'room' && s.slot !== undefined) {
      const status = frame.roomStatus[s.slot];
      if (status === 'idle') {
        continue;
      }
      if (s.colour === null) {
        colour = STATUS_COLOURS[status];
        tint = tuning.tintStatus;
      }
      if (s.kind === 'door-lantern' && status === 'approval') {
        intensity *= animate ? 0.65 + 0.35 * Math.sin(t * 4) : 0.85;
      }
      if (s.kind === 'door-lantern' && status === 'question') {
        intensity *= animate ? 0.75 + 0.25 * Math.sin(t * 2.4) : 0.85;
      }
    }
    const seed = i + s.pos.x * 0.013;
    let radius = s.radius;
    if (s.kind === 'hearth') {
      const level = animate ? crackle(t) : 0.9;
      intensity *= level;
      radius *= 0.94 + 0.06 * level;
    } else if (animate && s.flicker > 0) {
      intensity *= wobble(t, seed, s.flicker);
      radius *= 1 + 0.04 * Math.sin(t * 7.3 + seed * 1.7) * (s.flicker * 6);
    }
    plot(lm, s.pos.x, s.pos.y, radius, colour, intensity, s.bloom, vx0, vy0, vx1, vy1, tint);
  }

  // Lights that move.
  const dyn = frame.dynamic;
  for (let i = 0; i < dyn.count; i += 1) {
    const d = dyn.items[i];
    plot(lm, d.x, d.y, d.radius, d.colour, d.intensity, d.bloom, vx0, vy0, vx1, vy1);
  }

  lm.globalAlpha = 1;
  lm.globalCompositeOperation = 'source-over';
}

const DUST_PER_SHAFT = 3;

/** Specks that drift slowly down each shaft of moonlight. */
function drawDust(ctx: Ctx, shafts: readonly MoonShaft[], time: number): void {
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = '#c8d6ff';
  for (let i = 0; i < shafts.length; i += 1) {
    const s = shafts[i];
    for (let k = 0; k < DUST_PER_SHAFT; k += 1) {
      const u = (time * 0.012 + i * 0.37 + k * 0.31) % 1;
      const v = (k * 0.37 + i * 0.11) % 1;
      const x = s.x + SHAFT_SLANT * u + s.w * v + Math.sin(time * 0.6 + i + k) * 3;
      const y = s.y + SHAFT_DROP * u + Math.sin(time * 0.4 + k * 2) * 2;
      ctx.globalAlpha = 0.55 * Math.sin(Math.PI * u) * (0.6 + 0.4 * Math.sin(time * 1.3 + k + i));
      ctx.fillRect(x, y, 1.4, 1.4);
    }
  }
  ctx.globalAlpha = 1;
}
