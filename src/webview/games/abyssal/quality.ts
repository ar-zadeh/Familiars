/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * quality.ts: port of source/src/quality.js. The original picked a level from the device and remembered it in
 * localStorage; the webview has no localStorage, so the level comes from AbyssalState.quality (saved by the host).
 * Medium and Low keep every 2nd / 4th leaf, glint and pebble and bake fewer shadows; Low also drops
 * anti-aliasing and uses coarser meshes, cheaper filtering and fewer light shaft steps.
 */
import type { AbyssalQuality } from '../../../shared/abyssal';

export interface Quality {
  /** 0 High, 1 Medium, 2 Low (the original's LV). */
  lv: 0 | 1 | 2;
  /** Keep every THIN-th leaf / glint / pebble. */
  thin: number;
  /** Shadow map size. */
  shadow: number;
  /** MSAA samples. */
  aa: number;
  /** Water (caustics + surface slope) texture size. */
  water: number;
  /** Light shaft ray-march steps. */
  rayn: number;
}

export function qualityFor(q: AbyssalQuality): Quality {
  const lv: 0 | 1 | 2 = q === 'high' ? 0 : q === 'low' ? 2 : 1;
  return {
    lv,
    thin: 1 << lv,
    shadow: lv ? 2048 : 4096,
    aa: lv > 1 ? 1 : 4,
    water: lv > 1 ? 256 : 512,
    rayn: lv > 1 ? 12 : 34,
  };
}
