// The camera: overview fits the whole house, room focus frames one room, follow tracks the player.
// It eases toward its target. Insets keep the framed area clear of the UI drawn over the canvas.
// Plain TypeScript: no DOM.

import { ATRIUM_BOX, WORLD_H, WORLD_W, roomRect, type Rect, type Vec } from './geometry';
import { ROOKERY_VIEW } from './rookeryGeometry';
import type { Slot } from '../../shared/types';

export type CameraMode = 'overview' | 'room' | 'atrium' | 'follow' | 'rookery';

/** Screen pixels the UI covers on each side of the canvas. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Height of the top bar and width of the right drawer the later panels will use. */
export const TOP_BAR_HEIGHT = 56;
export const DRAWER_WIDTH = 392;

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3.2;
const FOLLOW_ZOOM = 1.9;
const ROOM_PADDING = 16;
const EASE_RATE = 5.5;

export class Camera {
  /** The world point at the middle of the free area. */
  x = WORLD_W / 2;
  y = WORLD_H / 2;
  zoom = 1;
  mode: CameraMode = 'overview';
  /** The slot of the framed room, while mode is 'room'. */
  roomSlot: Slot | null = null;

  private viewW = 1;
  private viewH = 1;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private tx = WORLD_W / 2;
  private ty = WORLD_H / 2;
  private tz = 1;

  setViewport(width: number, height: number): void {
    this.viewW = Math.max(1, width);
    this.viewH = Math.max(1, height);
  }

  setInsets(insets: Partial<Insets>): void {
    this.insets = { ...this.insets, ...insets };
  }

  overview(): void {
    this.mode = 'overview';
    this.roomSlot = null;
  }

  focusRoom(slot: Slot): void {
    this.mode = 'room';
    this.roomSlot = slot;
  }

  focusAtrium(): void {
    this.mode = 'atrium';
    this.roomSlot = null;
  }

  focusRookery(): void {
    this.mode = 'rookery';
    this.roomSlot = null;
  }

  follow(): void {
    this.mode = 'follow';
    this.roomSlot = null;
  }

  /** Where the framed area's centre is on screen. */
  private freeCentre(): Vec {
    const { top, right, bottom, left } = this.insets;
    return {
      x: left + (this.viewW - left - right) / 2,
      y: top + (this.viewH - top - bottom) / 2,
    };
  }

  private fit(rect: Rect, padding: number): void {
    const { top, right, bottom, left } = this.insets;
    const freeW = Math.max(40, this.viewW - left - right);
    const freeH = Math.max(40, this.viewH - top - bottom);
    const zoom = Math.min(freeW / (rect.w + padding * 2), freeH / (rect.h + padding * 2));
    this.centreOn(rect.x + rect.w / 2, rect.y + rect.h / 2, zoom);
  }

  private centreOn(wx: number, wy: number, zoom: number): void {
    this.tz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    const free = this.freeCentre();
    this.tx = wx - (free.x - this.viewW / 2) / this.tz;
    this.ty = wy - (free.y - this.viewH / 2) / this.tz;
  }

  /** Moves the camera toward its target. `player` is where follow mode looks. */
  update(dt: number, player: Vec, snap = false): void {
    switch (this.mode) {
      case 'overview':
        this.fit({ x: 0, y: 0, w: WORLD_W, h: WORLD_H }, 0);
        break;
      case 'room':
        this.fit(roomRect(this.roomSlot ?? 0), ROOM_PADDING);
        break;
      case 'atrium':
        this.fit(ATRIUM_BOX, ROOM_PADDING * 2);
        break;
      case 'rookery':
        this.fit(ROOKERY_VIEW, ROOM_PADDING);
        break;
      case 'follow':
        this.centreOn(player.x, player.y - 12, FOLLOW_ZOOM);
        break;
    }
    if (snap) {
      this.x = this.tx;
      this.y = this.ty;
      this.zoom = this.tz;
      return;
    }
    const k = 1 - Math.exp(-dt * EASE_RATE);
    this.x += (this.tx - this.x) * k;
    this.y += (this.ty - this.y) * k;
    this.zoom *= Math.pow(this.tz / this.zoom, k);
  }

  worldToScreen(p: Vec): Vec {
    return {
      x: (p.x - this.x) * this.zoom + this.viewW / 2,
      y: (p.y - this.y) * this.zoom + this.viewH / 2,
    };
  }

  screenToWorld(p: Vec): Vec {
    return {
      x: (p.x - this.viewW / 2) / this.zoom + this.x,
      y: (p.y - this.viewH / 2) / this.zoom + this.y,
    };
  }
}
