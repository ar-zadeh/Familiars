// The pre-rendered static layers. The garden is drawn once. The house shell and the furniture are
// drawn again only when a slot's room or theme changes. Each layer is an offscreen canvas that the
// frame loop copies to the screen.

import type { Room, Slot, Theme } from '../../shared/types';
import { SLOTS, WORLD_H, WORLD_W, roomRect } from './geometry';
import { drawFurniture, type LecternView } from './furnitureLayer';
import { drawGarden } from './gardenLayer';
import { drawShell } from './shellLayer';

export interface RoomSpec {
  theme: Theme;
  name: string;
}

/** The room in each slot, or null for a closed wing. A room whose folder is gone is drawn closed too. */
export function roomSpecs(rooms: readonly Room[]): Array<RoomSpec | null> {
  const specs: Array<RoomSpec | null> = [null, null, null, null];
  for (const room of rooms) {
    if (room.missing) continue;
    specs[room.slot] = { theme: room.theme, name: room.name };
  }
  return specs;
}

/** Changes when a slot gains or loses a room, or a room changes theme. */
export function layoutSignature(specs: ReadonlyArray<RoomSpec | null>): string {
  return SLOTS.map((slot: Slot) => specs[slot]?.theme ?? 'closed').join('|');
}

/** How long a closed wing's dust sheets take to fade when a folder is assigned. */
export const OPEN_FADE_SECONDS = 1.2;

/** The old, closed look of a room that just opened. It fades out over the new room. */
interface OpeningFade {
  slot: Slot;
  canvas: HTMLCanvasElement;
  start: number;
}

function createLayer(scale: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(WORLD_W * scale);
  canvas.height = Math.ceil(WORLD_H * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Kiro Familiars: a 2D canvas is not available.');
  }
  ctx.scale(scale, scale);
  return { canvas, ctx };
}

export class StaticLayers {
  readonly garden: HTMLCanvasElement;
  /** Null until the first update. */
  shell: HTMLCanvasElement | null = null;
  furniture: HTMLCanvasElement | null = null;
  private signature = '';
  private closed: boolean[] | null = null;
  private fades: OpeningFade[] = [];

  /** `scale` is canvas pixels per world unit. */
  constructor(private readonly scale: number) {
    const garden = createLayer(scale);
    drawGarden(garden.ctx);
    this.garden = garden.canvas;
  }

  /**
   * Redraws the shell and furniture when the layout or the Lectern's view changed. Returns true
   * when it did. With `animate`, a slot that goes from closed to open keeps its closed look as a
   * fade, which `drawFades` draws until it is gone. `now` is the world clock, in seconds.
   */
  update(specs: ReadonlyArray<RoomSpec | null>, lectern: LecternView, now = 0, animate = false): boolean {
    const signature = `${layoutSignature(specs)}#${JSON.stringify(lectern)}`;
    if (signature === this.signature) {
      return false;
    }
    this.signature = signature;
    const closed = SLOTS.map((slot) => specs[slot] === null);
    if (animate && this.closed && this.shell && this.furniture) {
      for (const slot of SLOTS) {
        if (this.closed[slot] && !closed[slot]) {
          this.fades.push({ slot, canvas: this.cropRoom(slot), start: now });
        }
      }
    } else {
      this.clearFades();
    }
    this.closed = closed;
    const shell = createLayer(this.scale);
    drawShell(shell.ctx, specs);
    const furniture = createLayer(this.scale);
    drawFurniture(furniture.ctx, specs, lectern);
    if (this.shell) freeCanvas(this.shell);
    if (this.furniture) freeCanvas(this.furniture);
    this.shell = shell.canvas;
    this.furniture = furniture.canvas;
    return true;
  }

  /** Draws the closed looks that are fading out, over the room that just opened. */
  drawFades(ctx: CanvasRenderingContext2D, now: number): void {
    for (let i = this.fades.length - 1; i >= 0; i -= 1) {
      const fade = this.fades[i];
      const progress = (now - fade.start) / OPEN_FADE_SECONDS;
      if (progress >= 1) {
        freeCanvas(fade.canvas);
        this.fades.splice(i, 1);
        continue;
      }
      const eased = progress <= 0 ? 0 : progress * progress * (3 - 2 * progress);
      const r = roomRect(fade.slot);
      ctx.globalAlpha = 1 - eased;
      ctx.drawImage(fade.canvas, r.x, r.y, r.w, r.h);
    }
    ctx.globalAlpha = 1;
  }

  /** A copy of one room as the current shell and furniture show it. */
  private cropRoom(slot: Slot): HTMLCanvasElement {
    const r = roomRect(slot);
    const s = this.scale;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(r.w * s);
    canvas.height = Math.ceil(r.h * s);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      for (const layer of [this.shell, this.furniture]) {
        if (layer) {
          ctx.drawImage(layer, r.x * s, r.y * s, r.w * s, r.h * s, 0, 0, canvas.width, canvas.height);
        }
      }
    }
    return canvas;
  }

  private clearFades(): void {
    for (const fade of this.fades) freeCanvas(fade.canvas);
    this.fades = [];
  }
  dispose(): void {
    this.clearFades();
    freeCanvas(this.garden);
    if (this.shell) freeCanvas(this.shell);
    if (this.furniture) freeCanvas(this.furniture);
  }
}

function freeCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}
