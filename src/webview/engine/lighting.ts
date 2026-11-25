// The lighting pass. Not built yet: the next step adds the light map, bloom and fog here.
//
// The frame loop in world.ts calls applyLighting once per frame, after the world is drawn in world
// space and before the screen-space overlays. Everything it needs is in LightingFrame: the lights
// (lightSpots.ts), which room tiers are lit, and the camera.

import type { LightSpot } from './lightSpots';
import type { Ctx } from './primitives';

export interface LightingFrame {
  /** Drawing context, already in world space. */
  ctx: Ctx;
  /** Seconds since the world started. */
  time: number;
  /** Screen size in CSS pixels and the device pixel ratio the canvas is drawn at. */
  viewW: number;
  viewH: number;
  pixelRatio: number;
  /** Camera centre and zoom. */
  camera: { x: number; y: number; zoom: number };
  /** Every flame and lamp in the world. */
  lights: readonly LightSpot[];
  /** True for each slot whose room has work or news, so its 'room' tier lights are on. */
  roomLit: readonly boolean[];
  /** How thick the more-agents-than-slots mist is, 0 to 1. */
  mist: number;
}

/** Placeholder for the final lighting. It draws nothing yet. */
export function applyLighting(_frame: LightingFrame): void {
  // The next step fills this in.
}
