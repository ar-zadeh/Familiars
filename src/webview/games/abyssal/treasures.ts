/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * treasures.ts (new in the port): where the daily treasures can rest, and which ten rest there today.
 *
 * 1. collectTreasureSites() runs once per world build. It looks for resting spots in six areas (kelp floor,
 *    shipwreck, whale tail, arches, purple grotto, floating boulders) using the collision field (signed distance
 *    to rock) and the set-piece meshes, all of which are the same on every build, at every detail level.
 *    A spot is kept only if it is outside the rock and a diver (0.5 m radius) can get within ~1.3 m of it with a
 *    clear path up to open water.
 * 2. selectTreasures(day, sites) is a pure function of the day's seed (dailySeed) and those spots: every area
 *    gets at least one treasure, the rest are spread out, and the result is the same all day and across sessions.
 * Pure: no DOM or WebGL, so tests can drive it with a synthetic world.
 */
import {
  ABYSSAL_TREASURES_PER_DAY,
  ABYSSAL_TREASURE_KINDS,
  dailySeed,
  treasureId,
  treasureKind,
  type TreasureKind,
} from '../../../shared/abyssal';
import { mulberry32, qAxis, qMul, qRot, type Quat } from './math';
import { ARCHES, KELPZ, PURPLE, SHIP } from './world';

export const TREASURE_AREAS = ['kelp', 'ship', 'whale', 'arches', 'grotto', 'boulders'] as const;
export type TreasureArea = (typeof TREASURE_AREAS)[number];

export const AREA_LABEL: Record<TreasureArea, string> = {
  kelp: 'kelp floor',
  ship: 'shipwreck',
  whale: 'whale tail',
  arches: 'stone arches',
  grotto: 'purple grotto',
  boulders: 'floating boulders',
};

/** How close the diver's centre must come to collect a treasure by swimming (metres). */
export const COLLECT_RADIUS = 1.8;
/** How close a treasure must be to collect it with a click (metres). */
export const CLICK_RADIUS = 6;
/** The camera's reach in the original: radius 150 m from the centre, y in [-52, -1.2]. */
const MAX_R = 146, MIN_Y = -51, MAX_Y = -2.5;
/** Height of a treasure's base above the surface it rests on. */
const REST = 0.05;

export interface TreasureSite {
  area: TreasureArea;
  x: number;
  y: number;
  z: number;
  /** Bob amplitude and seed of the boulder it rests on (0 otherwise), matching the boulder's own motion. */
  bob: number;
  bobSeed: number;
}

export interface PlacedTreasure extends TreasureSite {
  id: string;
  index: number;
  kind: TreasureKind;
  /** Index into ABYSSAL_TREASURE_KINDS (selects the mesh). */
  kindIndex: number;
  /** 0..1, phase of the glow pulse and the slow spin. */
  seed: number;
  /** Resting tilt. */
  tilt: Quat;
}

export interface SetPiece {
  /** World position of the mesh origin. */
  pos: [number, number, number];
  /** World rotation (unit quaternion); scale is 1. */
  q: Quat;
  /** Local-space vertex positions, xyz triples. */
  verts: Float32Array;
  /** Bounding radius of verts (computed on first use). */
  radius?: number;
}

export interface Boulder {
  x: number;
  y: number;
  z: number;
  /** Height of the boulder's top above its centre. */
  top: number;
  bob: number;
  seed: number;
}

/** What the site search needs to know about the generated world. */
export interface SiteWorld {
  /** Signed distance to rock in metres (> 0 inside rock); clamped to about ±1 m. */
  sd(x: number, y: number, z: number): number;
  /** Viewpoints (world positions) to keep clear, so a dive never starts on top of a treasure. */
  poses: number[][];
  boulders: Boulder[];
  ship: SetPiece | null;
  whale: SetPiece | null;
  /**
   * Height of the visible ground (the terrain mesh) under (x, z), within about a metre of y. The collision
   * field's zero surface can sit ~0.3 m off the meshed one on ridges and in hollows; this keeps treasures resting
   * on what the diver sees. Optional (tests run without a mesh).
   */
  groundAt?(x: number, y: number, z: number): number | null;
}

// ---------------------------------------------------------------- geometry helpers
const inBounds = (x: number, y: number, z: number): boolean => x * x + z * z <= MAX_R * MAX_R && y >= MIN_Y && y <= MAX_Y;

/** March down from (x, yStart, z) to the first rock; returns the surface height or null. */
export function dropToFloor(w: SiteWorld, x: number, z: number, yStart: number, yMin = -53): number | null {
  if (w.sd(x, yStart, z) > -0.3) return null;
  let y = yStart;
  for (let i = 0; i < 400 && y > yMin; i++) {
    const s = w.sd(x, y, z);
    if (s > 0) {
      let hi = y + 0.2, lo = y;
      if (w.sd(x, hi, z) > 0) hi = y + 1;
      for (let k = 0; k < 10; k++) {
        const mid = (hi + lo) * 0.5;
        if (w.sd(x, mid, z) > 0) lo = mid;
        else hi = mid;
      }
      return hi;
    }
    y -= Math.max(0.15, -s - 0.1);
  }
  return null;
}

/** Upward component of the rock's surface normal at a surface point. */
export function surfaceUp(w: SiteWorld, x: number, y: number, z: number): number {
  const e = 0.375;
  const gx = w.sd(x - e, y, z) - w.sd(x + e, y, z), gy = w.sd(x, y - e, z) - w.sd(x, y + e, z), gz = w.sd(x, y, z - e) - w.sd(x, y, z + e);
  const l = Math.hypot(gx, gy, gz);
  return l > 1e-6 ? gy / l : 1;
}

const APPROACH: number[][] = [[0, 0.9, 0], [0, 1.3, 0], [0.8, 0.6, 0], [-0.8, 0.6, 0], [0, 0.6, 0.8], [0, 0.6, -0.8]];
const ESCAPE: number[][] = [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]];

/**
 * A diver (radius 0.5 m) can reach a point within ~1.3 m of (x, y, z) and swim from there up to open water
 * (straight up or up a 35-degree slope) without touching rock.
 */
export function reachable(w: SiteWorld, x: number, y: number, z: number): boolean {
  for (const a of APPROACH) {
    const px = x + a[0], py = y + a[1], pz = z + a[2];
    if (w.sd(px, py, pz) > -0.55) continue;
    for (const d of ESCAPE) {
      let qx = px, qy = py, qz = pz, ok = true;
      for (let i = 0; i < 120 && qy < -6; i++) {
        qx += d[0] * 0.5; qy += 0.5; qz += d[1] * 0.5;
        if (qx * qx + qz * qz > 150 * 150 || w.sd(qx, qy, qz) > -0.5) { ok = false; break; }
      }
      if (ok) return true;
    }
  }
  return false;
}

const nearPose = (w: SiteWorld, x: number, z: number, r: number): boolean => w.poses.some((p) => Math.hypot(x - p[0], z - p[2]) < r);

/** Highest local-space vertex of a set piece within r of (lx, lz), below yMax. */
export function localTop(piece: SetPiece, lx: number, lz: number, r: number, yMax: number): number | null {
  const v = piece.verts;
  let top = -Infinity;
  for (let i = 0; i < v.length; i += 3) {
    if (Math.abs(v[i] - lx) < r && Math.abs(v[i + 2] - lz) < r && v[i + 1] < yMax && v[i + 1] > top) top = v[i + 1];
  }
  return top === -Infinity ? null : top;
}

export function toWorld(piece: SetPiece, lx: number, ly: number, lz: number): [number, number, number] {
  const r = qRot(piece.q, lx, ly, lz);
  return [piece.pos[0] + r[0], piece.pos[1] + r[1], piece.pos[2] + r[2]];
}

/** True if any vertex of the piece lies within r of the world point (the treasure would sit inside it). */
export function insidePiece(piece: SetPiece | null, x: number, y: number, z: number, r: number): boolean {
  if (!piece) return false;
  if (piece.radius === undefined) {
    let m = 0;
    for (let i = 0; i < piece.verts.length; i += 3) m = Math.max(m, Math.hypot(piece.verts[i], piece.verts[i + 1], piece.verts[i + 2]));
    piece.radius = m;
  }
  if (Math.hypot(x - piece.pos[0], y - piece.pos[1], z - piece.pos[2]) > piece.radius + r) return false;
  const inv: Quat = [-piece.q[0], -piece.q[1], -piece.q[2], piece.q[3]];
  const l = qRot(inv, x - piece.pos[0], y - piece.pos[1], z - piece.pos[2]);
  const v = piece.verts, r2 = r * r;
  for (let i = 0; i < v.length; i += 3) {
    const dx = v[i] - l[0], dy = v[i + 1] - l[1], dz = v[i + 2] - l[2];
    if (dx * dx + dy * dy + dz * dz < r2) return true;
  }
  return false;
}

// ---------------------------------------------------------------- 1. resting spots in the generated world
const PER_AREA = 28;

export function collectTreasureSites(w: SiteWorld): TreasureSite[] {
  const out: TreasureSite[] = [];
  const count: Record<TreasureArea, number> = { kelp: 0, ship: 0, whale: 0, arches: 0, grotto: 0, boulders: 0 };
  /** onPiece: the spot rests on the ship / whale tail itself, so touching that mesh is expected. */
  const add = (area: TreasureArea, x: number, y: number, z: number, bob = 0, bobSeed = 0, onPiece = false): boolean => {
    if (count[area] >= PER_AREA) return false;
    if (!inBounds(x, y, z) || nearPose(w, x, z, 5)) return false;
    // not inside rock, and not a speck of water sealed in it
    if (w.sd(x, y + 0.12, z) > -0.08) return false;
    if (!reachable(w, x, y, z)) return false;
    if (!(onPiece && area === 'ship') && insidePiece(w.ship, x, y + 0.1, z, 0.45)) return false;
    if (!(onPiece && area === 'whale') && insidePiece(w.whale, x, y + 0.1, z, 0.45)) return false;
    for (const s of out) if (s.area === area && Math.hypot(s.x - x, s.y - y, s.z - z) < 2.5) return false;
    out.push({ area, x, y, z, bob, bobSeed });
    count[area]++;
    return true;
  };
  const floorSite = (area: TreasureArea, x: number, z: number, yStart: number, accept: (y: number) => boolean, minUp = 0.5): boolean => {
    const y = dropToFloor(w, x, z, yStart);
    if (y === null || !accept(y) || surfaceUp(w, x, y, z) < minUp) return false;
    const g = w.groundAt ? w.groundAt(x, y, z) : null;
    return add(area, x, (g ?? y) + REST, z);
  };

  // kelp floor: the floors of the kelp forests (not mesa tops)
  {
    const rnd = mulberry32(0x6b656c70);
    const zones = KELPZ.filter((k) => k[2] >= 10 && Math.hypot(k[0], k[1]) < 140);
    for (let i = 0; i < 400 && count.kelp < PER_AREA; i++) {
      const zz = zones[i % zones.length];
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * zz[2] * 0.8;
      floorSite('kelp', zz[0] + Math.cos(a) * r, zz[1] + Math.sin(a) * r, -6, (y) => y < -24, 0.72);
    }
  }

  // purple grotto: its floor, the coral rock and the foot of the overhang
  {
    const rnd = mulberry32(0x67726f74);
    for (let i = 0; i < 300 && count.grotto < PER_AREA; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 26;
      const x = PURPLE[0] + Math.cos(a) * r, z = PURPLE[1] + Math.sin(a) * r;
      if (!floorSite('grotto', x, z, -8, (y) => y < -10, 0.7)) floorSite('grotto', x, z, -36, (y) => y < -30, 0.7);
    }
  }

  // stone arches: on top of each ring, beneath it and at its feet
  {
    for (const [cx, cy, cz, yaw, R, rm, sq] of ARCHES) {
      const sx = Math.cos(yaw), sz = Math.sin(yaw), nx = -sz, nz = sx;
      for (const th of [0, -0.3, 0.3, -0.6, 0.6, -0.9, 0.9]) {
        const x = cx + sx * R * Math.sin(th), z = cz + sz * R * Math.sin(th), top = cy + R * Math.cos(th) * sq + rm;
        floorSite('arches', x, z, top + 3, (y) => y > top - 3.5 && y < top + 2.5, 0.55);
      }
      for (const off of [0, -1.5, 1.5, -3, 3]) {
        const x = cx + nx * off, z = cz + nz * off;
        floorSite('arches', x, z, cy + R * sq * 0.45, (y) => y < cy + R * sq * 0.3, 0.7);
      }
      for (const s of [-1, 1]) {
        for (const off of [0, -1.2, 1.2]) {
          const x = cx + sx * s * (R + rm + 1.2) + nx * off, z = cz + sz * s * (R + rm + 1.2) + nz * off;
          floorSite('arches', x, z, cy + 4, (y) => y < cy + 3, 0.7);
        }
      }
    }
  }

  // whale tail: in the notch between the flukes, and on the sand around its base
  if (w.whale) {
    const wh = w.whale;
    const notch = localTop(wh, 0, 0.1, 0.45, 9.5);
    if (notch !== null) {
      const p = toWorld(wh, 0, notch + REST, 0.1);
      add('whale', p[0], p[1], p[2], 0, 0, true);
    }
    const rnd = mulberry32(0x77686c65);
    for (let i = 0; i < 80 && count.whale < PER_AREA; i++) {
      const a = rnd() * Math.PI * 2, r = 2.4 + rnd() * 3.6;
      const x = wh.pos[0] + Math.cos(a) * r, z = wh.pos[2] + Math.sin(a) * r;
      floorSite('whale', x, z, wh.pos[1] + 7, (y) => y < wh.pos[1] + 2.5, 0.7);
    }
  }

  // shipwreck: on the deck, on the keel inside the hull and on the sand beside it
  if (w.ship) {
    const sh = w.ship;
    for (const x of [-13, -10, -7, -4, -1, 2, 5, 9, 12]) {
      for (const z of [-2.2, 0, 2.2]) {
        const top = localTop(sh, x, z, 0.32, SHIP.sheer(x) + 0.35);
        if (top === null || top < SHIP.sheer(x) - 0.5) continue;
        const p = toWorld(sh, x, top + REST, z);
        add('ship', p[0], p[1], p[2], 0, 0, true);
      }
    }
    for (const x of [-9, -5, 1, 6]) {
      const top = localTop(sh, x, 0, 0.3, -SHIP.dp(x) + 1.2);
      if (top === null) continue;
      const p = toWorld(sh, x, top + REST, 0);
      add('ship', p[0], p[1], p[2], 0, 0, true);
    }
    for (const side of [-1, 1]) {
      for (const lz of [-12, -6, 0, 6, 12]) {
        const p = toWorld(sh, lz, 0, side * 9.5);
        if (!insidePiece(sh, p[0], p[1], p[2], 0.1)) floorSite('ship', p[0], p[2], sh.pos[1] + 4, (y) => y < sh.pos[1], 0.7);
      }
    }
  }

  // floating boulders: resting on top of the big ones, bobbing with them
  {
    const big = w.boulders.filter((b) => b.top > 0.6).slice(0, 120);
    for (const b of big) {
      if (count.boulders >= PER_AREA) break;
      add('boulders', b.x, b.y + b.top + REST, b.z, b.bob, b.seed);
    }
  }
  return out;
}

// ---------------------------------------------------------------- 2. today's ten
function shuffle<T>(a: T[], rnd: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

/**
 * The day's treasures: deterministic in (day, sites). Each area that has spots gets at least one treasure,
 * the remaining ones go to areas in a seeded order, and picks keep their distance from each other.
 */
export function selectTreasures(day: string, sites: readonly TreasureSite[], count = ABYSSAL_TREASURES_PER_DAY): PlacedTreasure[] {
  const rnd = mulberry32(dailySeed(day) ^ 0x2545f491);
  const byArea = TREASURE_AREAS.map((a) => shuffle(sites.filter((s) => s.area === a), rnd));
  const quota: number[] = byArea.map((l) => (l.length ? 1 : 0));
  let rest = count - quota.reduce((a, b) => a + b, 0);
  const order = shuffle(TREASURE_AREAS.map((_, i) => i), rnd);
  for (let round = 0; rest > 0 && round < 8; round++) {
    for (const i of order) {
      if (rest > 0 && quota[i] < byArea[i].length && quota[i] < 2 + round) {
        quota[i]++;
        rest--;
      }
    }
  }
  const picked: TreasureSite[] = [];
  const taken = new Set<TreasureSite>();
  for (const gap of [12, 7, 3.5, 0]) {
    for (let i = 0; i < byArea.length; i++) {
      let have = picked.filter((s) => s.area === TREASURE_AREAS[i]).length;
      for (const s of byArea[i]) {
        if (have >= quota[i]) break;
        if (taken.has(s)) continue;
        if (picked.every((p) => Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) >= gap)) {
          picked.push(s);
          taken.add(s);
          have++;
        }
      }
    }
    if (picked.length >= count) break;
  }
  // if some area ran dry, top up from whatever is left
  if (picked.length < count) {
    for (const s of shuffle(sites.filter((x) => !taken.has(x)), rnd)) {
      if (picked.length >= count) break;
      picked.push(s);
      taken.add(s);
    }
  }
  const final = shuffle(picked.slice(0, count), rnd);
  return final.map((s, index) => {
    const kind = treasureKind(day, index);
    const tilt = qMul(qAxis(1, 0, 0, (rnd() - 0.5) * 0.3), qAxis(0, 0, 1, (rnd() - 0.5) * 0.3));
    return {
      ...s,
      id: treasureId(day, index),
      index,
      kind,
      kindIndex: Math.max(0, ABYSSAL_TREASURE_KINDS.findIndex((k) => k.id === kind.id)),
      seed: rnd(),
      tilt,
    };
  });
}

/** Where a treasure is at scene time t (seconds), matching the shaders' trPos(). */
export function treasurePosAt(t: PlacedTreasure, time: number, motion: number, out: number[]): number[] {
  out[0] = t.x;
  out[1] = t.y + Math.sin(time * 0.3 + t.bobSeed * 40) * t.bob + (Math.sin(time * 1.1 + t.seed * 20) * 0.5 + 0.5) * 0.035 * motion;
  out[2] = t.z;
  return out;
}
