// The pre-rendered static layers. The garden is drawn once. The house shell and the furniture are
// drawn again only when a slot's room or theme changes. Each layer is an offscreen canvas that the
// frame loop copies to the screen.

import type { Room, Slot, Theme } from '../../shared/types';
import { SLOTS, WORLD_H, WORLD_W } from './geometry';
import { drawFurniture, type LecternView } from './furnitureLayer';
import { drawGarden } from './gardenLayer';
import { drawShell } from './shellLayer';

export interface RoomSpec {
  theme: Theme;
  name: string;
}

/** The room in each slot, or null for a closed wing. */
export function roomSpecs(rooms: readonly Room[]): Array<RoomSpec | null> {
  const specs: Array<RoomSpec | null> = [null, null, null, null];
  for (const room of rooms) {
    specs[room.slot] = { theme: room.theme, name: room.name };
  }
  return specs;
}

/** Changes when a slot gains or loses a room, or a room changes theme. */
export function layoutSignature(specs: ReadonlyArray<RoomSpec | null>): string {
  return SLOTS.map((slot: Slot) => specs[slot]?.theme ?? 'closed').join('|');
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

  /** `scale` is canvas pixels per world unit. */
  constructor(private readonly scale: number) {
    const garden = createLayer(scale);
    drawGarden(garden.ctx);
    this.garden = garden.canvas;
  }

  /** Redraws the shell and furniture when the layout or the Lectern's view changed. Returns true when it did. */
  update(specs: ReadonlyArray<RoomSpec | null>, lectern: LecternView): boolean {
    const signature = `${layoutSignature(specs)}#${JSON.stringify(lectern)}`;
    if (signature === this.signature) {
      return false;
    }
    this.signature = signature;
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

  dispose(): void {
    freeCanvas(this.garden);
    if (this.shell) freeCanvas(this.shell);
    if (this.furniture) freeCanvas(this.furniture);
  }
}

function freeCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}
