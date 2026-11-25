/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * world.ts: port of source/src/world.js. The world layout (rock walls, arches, tunnels, kelp forests, sponge
 * gardens, fish schools, mantas, the ship and the whale tail) and every procedural mesh. Load-time only.
 * Changes from the original:
 *  - TypeScript; the generator yields to the browser every few milliseconds (see yielder.ts);
 *  - leaves and instances are collected in growable Float32 stores instead of JS number arrays (about half the
 *    peak memory), and packed one store at a time by the engine;
 *  - nearFly() looks up the camera path through a small grid instead of scanning all 600 points;
 *  - the camera path and viewpoints live here (they were in main.js) so the generator and the engine share them.
 * The random streams, constants and placement rules are unchanged, so the world is the same one.
 */
import {
  CELLS, CELLW, NCHUNK, NX, NY, NZ, OX, OY, OZ, PI, TAU, VS,
  abs, atan2, clamp, cos, exp, fbm, floor, fract, hypot, icosphere, max, min, mix, pow, qAxis, qFromY, qMul, qRand,
  round, rnd, rr, rseed, sampler3, sin, sqrt, sstep, surfaceNets,
  Mesh, type BuiltMesh, type Quat, type Sampler3, type Vec3,
} from './math';
import type { Quality } from './quality';
import type { Yielder } from './yielder';

type N = number;

// designed rock masses: ax, az, bx, bz, radius, top, overhang, waist
export const MESAS: N[][] = [
  [-37, -42, -33, -22, 9, -7, 3.5, 2], [-29, -15, -33, 5, 12, -14, 3, 2], [-36, 11, -30, 27, 9, -5, 4, 2], // west wall of the main canyon
  [30, -45, 35, -27, 9, -9, 4, 2], [37, -20, 31, -3, 11, -16, 3, 2], [32, 5, 35, 9, 7, -8, 4, 2], // east wall
  [19, -15, 19, -15, 4.4, -6, 2, 1.5], // pillar with window
  [6, -88, 6, -88, 10, -34, 0, 0], // mound in the kelp basin
  [0, -106, 0, -106, 8, 3, 2, 2], // pillar reaching the surface
  [44, 6, 47, -8, 7, -17, 3, 1], // ship supports
  [33, 29, 37, 12, 9, -19, -6.5, 0], // sloped sunlit wall beside the wreck
  [74, 14, 74, 14, 8, -15, 3, 1],
  [-84, -34, -80, -12, 10, -7, 6, 2], [-78, -6, -83, 12, 12, -13, 5, 2], [-82, 18, -79, 32, 9, -8, 6, 2], // sponge canyon west wall
  [-17, 62, -19, 78, 10, -6, 9, 3], [-21, 84, -18, 100, 11, -9, 8, 3], // grotto overhang cliff
  [22, 67, 24, 80, 7, -11, 6, 2], // grotto coral rock
  [-16, 122, 34, 122, 9, -27, 3, 2], // grotto far wall
];
// vertical ring arches: cx, cy, cz, yaw, major radius, minor radius, y squash
export const ARCHES: N[][] = [
  [-23, -9.5, -16, 0.3, 4.2, 1.4, 1.2],
  [0, -45, -34, 1.57, 14, 2.7, 1.2],
  [-40, -45, 44, 1.57, 10, 2.2, 1.3],
];
// carved tunnels: ax, ay, az, radius, bx, by, bz
export const HOLES: N[][] = [
  [19, -21, -23, 2.5, 19, -21, -7],
  [9, -37, 108, 4.2, 9, -34, 136],
];
// regions kept free of random mesas: ax, az, bx, bz, radius, softness
export const CLEARS: N[][] = [
  [0, -45, 0, 35, 22, 10], [0, -86, 0, -86, 46, 12], [42, 24, 74, 6, 22, 10], [72, -26, 72, -26, 26, 10],
  [-60, -36, -60, 36, 13, 8], [-60, 42, -18, 46, 12, 8], [4, 58, 8, 100, 24, 10], [-34, -74, -56, -46, 11, 8],
];
export const PURPLE = [6, 84];
export const zoneP = (x: N, z: N): N => sstep(44, 26, hypot(x - PURPLE[0], z - PURPLE[1]));
const MAGENTA: N[][] = [[14, 6, 13], [-4, 20, 9], [6, 84, 30], [-58, 8, 10], [50, 30, 12], [8, -70, 10], [-12, -98, 9], [-36, 44, 9], [-46, -60, 9], [24, 42, 8], [-56, 26, 9], [-44, 38, 8], [-10, 44, 8], [12, 24, 8], [-50, -45, 8]];
const magAt = (x: N, z: N): N => {
  let m = sstep(0.54, 0.66, fbm(x * 0.03, 7, z * 0.03, 3)) * 0.9;
  for (const p of MAGENTA) m = max(m, sstep(p[2], p[2] * 0.45, hypot(x - p[0], z - p[1])));
  return m * sstep(0.3, 0.55, fbm(x * 0.17, 1, z * 0.17, 2) + m * 0.25);
};
/** Kelp zones: x, z, radius, density (also used to seed the kelp-floor treasure spots). */
export const KELPZ: N[][] = [[-32, -5, 13, 0.85], [0, -86, 46, 1], [72, -26, 27, 0.9], [-60, -4, 11, 0.8], [0, -36, 12, 0.55], [-17, -8, 6, 0.8], [15, -8, 6, 0.8], [-4, 120, 20, 0.4], [-45, -63, 15, 0.9], [62, -26, 12, 0.9], [-100, 70, 30, 0.8], [100, 60, 30, 0.8], [-95, -90, 32, 0.8], [105, -85, 30, 0.7]];

/** Uniform data for the density pass: 64 vec4 (mesas, arches, holes, clears; two vec4 each). */
export function primBuffer(): Float32Array {
  const a: N[] = [];
  for (const m of MESAS) a.push(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7]);
  for (const m of ARCHES) a.push(m[0], m[1], m[2], m[3], m[4], m[5], m[6], 0);
  for (const m of HOLES) a.push(m[0], m[1], m[2], m[3], m[4], m[5], m[6], 0);
  for (const m of CLEARS) a.push(m[0], m[1], m[2], m[3], m[4], m[5], 0, 0);
  return new Float32Array(a);
}

// ---------------------------------------------------------------- viewpoints + camera path (from main.js)
/** Preset viewpoints (position, look-at), keys 1-6; the y of the position is above the local floor. */
export const POSES0: N[][] = [
  [10, 1.3, 7, -9, -31, -10],
  [50, 1.3, 34, 58, -23, 8],
  [-26, 2.2, -100, 0, -9, -108],
  [-55, 1.5, -18, -60, -30, 8],
  [10, 1.2, -62, 6, -22, -90],
  [3, 1.6, 62, 1, -28, 100],
];
/** 60 s camera path (position + look-at, Catmull-Rom); the world generator keeps it clear. */
const FLY = new Float32Array([
  10, -42.2, 7, -9, -31, -10,
  7.5, -41.8, 5.5, -10, -31, -12,
  9, -40.5, 18, 17, -37, 42,
  22, -39.2, 40, 48, -36, 45,
  38, -39.2, 46, 57, -27, 18,
  50, -40.4, 35, 58, -24, 8,
  55, -39, 20, 60, -18, -10,
  58, -34, -12, 40, -26, -60,
  50, -30, -44, 10, -26, -80,
  30, -30, -70, 4, -28, -90,
  12, -38.5, -62, 6, -27, -90,
  -4, -36.5, -70, 0, -14, -100,
  -16, -37, -84, 0, -22, -108,
  -29, -38, -90, -44, -34, -60,
  -41, -38, -70, -56, -34, -40,
  -53, -38, -50, -60, -34, -20,
  -58, -38, -28, -60, -32, 0,
  -57, -38, -10, -60, -30, 16,
  -60, -38, 10, -50, -36, 40,
  -52, -37, 36, -20, -35, 44,
  -22, -38, 43, 4, -38, 52,
  -6, -39.2, 44.5, 4, -37, 70,
  3, -40.6, 53, 3, -35, 84,
  3, -41.5, 62, 1, -30, 100,
  4, -39, 76, 3, -22, 100,
]);

/** Points along the camera path (every 0.1 s of the 60 s flight) plus the viewpoints, kept clear of clutter. */
export function flyPoints(): N[][] {
  const FLYN = FLY.length / 6, FLYT = 60, LUTN = 1024, flyLUT = new Float32Array(LUTN + 1);
  const P6 = new Float64Array(6);
  const cam = [0, 0, 0];
  const flyRaw = (s: N) => {
    let i = floor(s) | 0;
    if (i > FLYN - 2) i = FLYN - 2;
    const u = s - i, i0 = (i > 0 ? i - 1 : 0) * 6, i1 = i * 6, i2 = (i + 1) * 6, i3 = (i + 2 < FLYN ? i + 2 : FLYN - 1) * 6;
    for (let o = 0; o < 6; o++) {
      const a = FLY[i0 + o], b = FLY[i1 + o], c = FLY[i2 + o], d = FLY[i3 + o];
      P6[o] = 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u);
    }
    cam[0] = P6[0]; cam[1] = P6[1]; cam[2] = P6[2];
  };
  { // arc-length table: flyLUT[k] = spline parameter at fraction k/LUTN of the total path length
    const M = 4096, len = new Float32Array(M + 1);
    let px = 0, py = 0, pz = 0;
    for (let k = 0; k <= M; k++) {
      flyRaw((k / M) * (FLYN - 1));
      if (k) len[k] = len[k - 1] + hypot(cam[0] - px, cam[1] - py, cam[2] - pz);
      px = cam[0]; py = cam[1]; pz = cam[2];
    }
    for (let k = 0, j = 0; k <= LUTN; k++) {
      const d = (k / LUTN) * len[M];
      while (j < M - 1 && len[j + 1] < d) j++;
      flyLUT[k] = ((j + (d - len[j]) / max(len[j + 1] - len[j], 1e-6)) / M) * (FLYN - 1);
    }
  }
  const pts: N[][] = [];
  for (let t = 0; t <= FLYT; t += 0.1) {
    let s = t / FLYT;
    s = s < 0 ? 0 : s > 1 ? 1 : s;
    s = s * s * (3 - 2 * s) * 0.25 + s * 0.75;
    s *= LUTN;
    let k = floor(s) | 0;
    if (k > LUTN - 1) k = LUTN - 1;
    flyRaw(flyLUT[k] + (flyLUT[k + 1] - flyLUT[k]) * (s - k));
    pts.push([cam[0], cam[1], cam[2]]);
  }
  for (const p of POSES0) pts.push([p[0], -40, p[2]]);
  return pts;
}

// ---------------------------------------------------------------- growable stores
/** Per-cell lists of fixed-size records in growable Float32Arrays. */
export class CellStore {
  readonly buf: Float32Array[];
  readonly n: Int32Array;
  constructor(readonly cells: N, readonly rec: N) {
    this.buf = Array.from({ length: cells }, () => new Float32Array(rec * 4));
    this.n = new Int32Array(cells);
  }
  slot(c: N): { b: Float32Array; k: N } {
    let b = this.buf[c];
    const k = this.n[c];
    if (k + this.rec > b.length) {
      const nb = new Float32Array(b.length * 2);
      nb.set(b);
      this.buf[c] = b = nb;
    }
    this.n[c] = k + this.rec;
    return { b, k };
  }
}

export interface CellPack {
  /** Instance data, cell-sorted. */
  data: ArrayBuffer;
  /** Instance count. */
  n: N;
  /** start[c] = first instance of cell c (start[cells] = n). */
  start: Uint32Array;
  /** Height range of each cell's contents, for culling. */
  lo: Float32Array;
  hi: Float32Array;
}

/** Leaves: 12 floats per leaf -> 36-byte instances (8 floats + 4 unorm8), sorted by cell. step/wm thin + widen. */
export function packLeaves(L: CellStore, step = 1, wm = 1): CellPack {
  const nCells = L.cells;
  let n = 0;
  const start = new Uint32Array(nCells + 1);
  for (let c = 0; c < nCells; c++) {
    start[c] = n;
    n += Math.ceil(L.n[c] / 12 / step);
  }
  start[nCells] = n;
  const buf = new ArrayBuffer(n * 36), f = new Float32Array(buf), u8 = new Uint8Array(buf);
  const lo = new Float32Array(nCells).fill(1e9), hi = new Float32Array(nCells).fill(-1e9);
  let k = 0;
  for (let c = 0; c < nCells; c++) {
    const a = L.buf[c], len = L.n[c];
    for (let i = 0; i < len; i += 12 * step, k++) {
      for (let j = 0; j < 8; j++) f[k * 9 + j] = a[i + j];
      f[k * 9 + 6] *= wm;
      u8[k * 36 + 32] = a[i + 8]; u8[k * 36 + 33] = a[i + 9] * 255; u8[k * 36 + 34] = a[i + 10] * 255; u8[k * 36 + 35] = a[i + 11] * 255;
      const y = a[i + 1], l = a[i + 3];
      if (y - l < lo[c]) lo[c] = y - l;
      if (y + l > hi[c]) hi[c] = y + l;
    }
  }
  return { data: buf, n, start, lo, hi };
}

/** Solid instances: 12 floats (48 bytes) each, sorted by cell. */
export function packSolids(L: CellStore): CellPack {
  const nCells = L.cells;
  let n = 0;
  const start = new Uint32Array(nCells + 1);
  for (let c = 0; c < nCells; c++) {
    start[c] = n;
    n += L.n[c] / 12;
  }
  start[nCells] = n;
  const data = new Float32Array(n * 12), lo = new Float32Array(nCells).fill(1e9), hi = new Float32Array(nCells).fill(-1e9);
  let k = 0;
  for (let c = 0; c < nCells; c++) {
    const a = L.buf[c], len = L.n[c];
    for (let i = 0; i < len; i += 12) {
      for (let j = 0; j < 12; j++) data[k++] = a[i + j];
      lo[c] = min(lo[c], a[i + 1] - 3);
      hi[c] = max(hi[c], a[i + 1] + 3);
    }
  }
  return { data: data.buffer, n, start, lo, hi };
}

// ---------------------------------------------------------------- terrain mesh from the density grid
export interface Terrain {
  vb: ArrayBuffer;
  ib: Uint32Array;
  nv: N;
  /** World positions and normals of the terrain vertices (the generator scatters things on them). */
  wp: Float32Array;
  wn: Float32Array;
  smp: Sampler3;
  start: Uint32Array;
  lo: Float32Array;
  hi: Float32Array;
}

export async function buildTerrain(D: Float32Array, yl: Yielder, onProgress: (f: N) => void): Promise<Terrain> {
  const sn = await surfaceNets(D, NX, NY, NZ, yl, (f) => onProgress(f * 0.8));
  const nv = sn.nv, gp = sn.pos;
  const smp = sampler3(D, NX, NY, NZ);
  const vb = new ArrayBuffer(nv * 16), vf = new Float32Array(vb), v8 = new Int8Array(vb);
  const wp = new Float32Array(nv * 3), wn = new Float32Array(nv * 3);
  for (let k = 0; k < nv; k++) {
    if ((k & 4095) === 0 && yl.due()) {
      onProgress(0.8 + (0.2 * k) / nv);
      await yl.yield();
    }
    const x = gp[k * 3], y = gp[k * 3 + 1], z = gp[k * 3 + 2], e = 0.8;
    let nx = smp(x - e, y, z) - smp(x + e, y, z), ny = smp(x, y - e, z) - smp(x, y + e, z), nz = smp(x, y, z - e) - smp(x, y, z + e);
    const l = hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const X = OX + x * VS, Y = OY + y * VS, Z = OZ + z * VS;
    wp[k * 3] = vf[k * 4] = X; wp[k * 3 + 1] = vf[k * 4 + 1] = Y; wp[k * 3 + 2] = vf[k * 4 + 2] = Z;
    wn[k * 3] = nx; wn[k * 3 + 1] = ny; wn[k * 3 + 2] = nz;
    v8[k * 16 + 12] = round(nx * 127); v8[k * 16 + 13] = round(ny * 127); v8[k * 16 + 14] = round(nz * 127); v8[k * 16 + 15] = 127;
  }
  // bucket quads into the XZ culling grid
  const nq = sn.ni / 6, key = new Uint8Array(nq), cnt = new Uint32Array(CELLS * CELLS + 1);
  const lo = new Float32Array(CELLS * CELLS).fill(1e9), hi = new Float32Array(CELLS * CELLS).fill(-1e9);
  for (let q = 0; q < nq; q++) {
    if ((q & 16383) === 0 && yl.due()) await yl.yield();
    const a = sn.idx[q * 6] * 3;
    const c = clamp(floor((wp[a] - OX) / CELLW), 0, CELLS - 1) + CELLS * clamp(floor((wp[a + 2] - OZ) / CELLW), 0, CELLS - 1);
    key[q] = c;
    cnt[c + 1]++;
    for (let j = 0; j < 6; j++) {
      const y = wp[sn.idx[q * 6 + j] * 3 + 1];
      if (y < lo[c]) lo[c] = y;
      if (y > hi[c]) hi[c] = y;
    }
  }
  for (let c = 0; c < CELLS * CELLS; c++) cnt[c + 1] += cnt[c];
  const ib = new Uint32Array(sn.ni), fill = cnt.slice();
  for (let q = 0; q < nq; q++) {
    if ((q & 16383) === 0 && yl.due()) await yl.yield();
    const o = fill[key[q]]++ * 6;
    for (let j = 0; j < 6; j++) ib[o + j] = sn.idx[q * 6 + j];
  }
  return { vb, ib, nv, wp, wn, smp, start: cnt, lo, hi };
}

// ---------------------------------------------------------------- instance stores
export interface WorldData {
  /** Floor height under (x, z); only valid until the generator's memory is released. */
  gy: ((x: N, z: N) => N) | null;
  glints: Float32Array;
  chunks: CellPack[];
  props: CellPack[];
  /** Unpacked leaf stores (the engine packs and uploads them one at a time). */
  big: CellStore | null;
  small: CellStore | null;
  /** Solid instances by mesh id 0-11 (boulders 0-3, whale fluke 10, ship 11). */
  solids: { data: Float32Array; ranges: Array<[N, N]> };
  bubbles: Float32Array;
  /** Half-res volume: r = openness, g = skylight. */
  volD: Uint8Array;
  /** Ground map: r magenta cover, b purple zone, a sand. */
  gm: Uint8Array;
  fish: Float32Array;
  mantas: Float32Array;
  snow: Float32Array;
}

export async function makeWorld(D: Float32Array, T: Terrain, flyPts: N[][], POSES: N[][], Q: Quality, yl: Yielder, onProgress: (f: N) => void): Promise<WorldData> {
  const gi = (x: N, y: N, z: N): N => x + NX * (y + NY * z);
  const smp = T.smp;
  const Dw = (x: N, y: N, z: N): N => smp((x - OX) / VS, (y - OY) / VS, (z - OZ) / VS);
  const nCells = CELLS * CELLS;
  const cellOf = (x: N, z: N): N => clamp(floor((x - OX) / CELLW), 0, CELLS - 1) + CELLS * clamp(floor((z - OZ) / CELLW), 0, CELLS - 1);
  const big = new CellStore(nCells, 12), small = new CellStore(nCells, 12);
  const THIN = Q.thin, LV = Q.lv;
  // Medium and Low keep every 2nd / 4th leaf (but every kelp stem), made wider; the random stream is the same
  let nth = 0;
  const leaf = (L: CellStore, x: N, y: N, z: N, len: N, yaw: N, tilt: N, wid: N, hA: N, type: N, s1: N, s2: N, bend: N): void => {
    if (type === 1 || !(nth++ % THIN)) {
      const { b, k } = L.slot(cellOf(x, z));
      b[k] = x; b[k + 1] = y; b[k + 2] = z; b[k + 3] = len; b[k + 4] = yaw; b[k + 5] = tilt;
      b[k + 6] = type === 1 ? wid : wid * (1 + LV / 2); b[k + 7] = hA; b[k + 8] = type; b[k + 9] = s1; b[k + 10] = s2; b[k + 11] = bend;
    }
  };
  const glints: N[] = [];
  const glint = (a: N, b: N, c: N, d: N, e: N, f: N, g: N, h: N): void => {
    if (!(nth++ % THIN)) glints.push(a, b, c, d, e, f, g, h);
  };
  const solids: N[][] = []; // per mesh id: arrays of 12 floats
  const props = Array.from({ length: 6 }, () => new CellStore(nCells, 12));
  const put12 = (S: CellStore, c: N, x: N, y: N, z: N, sc: N, q: ArrayLike<N>, mat: N, seed: N, ts: N, bob: N): void => {
    const { b, k } = S.slot(c);
    b[k] = x; b[k + 1] = y; b[k + 2] = z; b[k + 3] = sc; b[k + 4] = q[0]; b[k + 5] = q[1]; b[k + 6] = q[2]; b[k + 7] = q[3];
    b[k + 8] = mat; b[k + 9] = seed; b[k + 10] = ts; b[k + 11] = bob;
  };
  const solid = (mesh: N, x: N, y: N, z: N, sc: N, q: Quat, mat: N, seed: N, ts = 1, bob = 0): void => {
    if (mesh > 3 && mesh < 10) put12(props[mesh - 4], cellOf(x, z), x, y, z, sc, q, mat, seed, ts, bob);
    else (solids[mesh] ||= []).push(x, y, z, sc, q[0], q[1], q[2], q[3], mat, seed, ts, bob);
  };
  const chunks = Array.from({ length: NCHUNK }, () => new CellStore(nCells, 12));
  const rel = (i: N, f: N, r: N): N[] => {
    const p = POSES[i];
    let fx = p[3] - p[0], fz = p[5] - p[2];
    const l = hypot(fx, fz);
    fx /= l; fz /= l;
    return [p[0] + fx * f - fz * r, p[2] + fz * f + fx * r];
  };
  const bubbles: N[] = [], kelpAbs = new Float32Array((NX / 2) * (NY / 2) * (NZ / 2));
  let tick = 0;
  /** Hot loops call `if ((++tick & 255) === 0 && yl.due()) await pause(f)`: the await only happens when yielding. */
  const pause = async (frac: N): Promise<void> => {
    onProgress(frac);
    await yl.yield();
  };

  // --- camera path lookup (same answers as scanning every point, much faster)
  const FG = 8, FGN = 48, FG0 = -192;
  const flyGrid: N[][] = Array.from({ length: FGN * FGN }, () => []);
  flyPts.forEach((p, i) => {
    const gx = clamp(floor((p[0] - FG0) / FG), 0, FGN - 1), gz = clamp(floor((p[2] - FG0) / FG), 0, FGN - 1);
    flyGrid[gx + FGN * gz].push(i);
  });
  const flyNear = (x: N, z: N, r: N, test: (p: N[]) => boolean): boolean => {
    const x0 = clamp(floor((x - r - FG0) / FG), 0, FGN - 1), x1 = clamp(floor((x + r - FG0) / FG), 0, FGN - 1);
    const z0 = clamp(floor((z - r - FG0) / FG), 0, FGN - 1), z1 = clamp(floor((z + r - FG0) / FG), 0, FGN - 1);
    for (let gz = z0; gz <= z1; gz++) {
      for (let gx = x0; gx <= x1; gx++) {
        for (const i of flyGrid[gx + FGN * gz]) {
          const p = flyPts[i];
          if (hypot(x - p[0], z - p[2]) < r && test(p)) return true;
        }
      }
    }
    return false;
  };

  // --- surface queries
  const fl: N[] = [];
  const floorsAt = (x: N, z: N): N[] => {
    const ix = clamp(round((x - OX) / VS), 1, NX - 2), iz = clamp(round((z - OZ) / VS), 1, NZ - 2);
    fl.length = 0;
    let ceil = 3;
    for (let gy = NY - 2; gy >= 0; gy--) {
      const d = D[gi(ix, gy, iz)], da = D[gi(ix, gy + 1, iz)];
      if (da <= 0 && d > 0) {
        const y = OY + (gy + d / (d - da)) * VS;
        fl.push(y, min(ceil, 0) - y);
      } else if (da > 0 && d <= 0) ceil = OY + (gy + 0.5) * VS;
    }
    return fl;
  };
  const grad = (x: N, y: N, z: N): Vec3 => {
    const e = 0.6;
    const nx = Dw(x - e, y, z) - Dw(x + e, y, z), ny = Dw(x, y - e, z) - Dw(x, y + e, z), nz = Dw(x, y, z - e) - Dw(x, y, z + e);
    const l = hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  };
  // march from outside along -n to the surface
  const snap = (x: N, y: N, z: N, n: Vec3): N[] | null => {
    let px = x + n[0] * 2.5, py = y + n[1] * 2.5, pz = z + n[2] * 2.5, prev = Dw(px, py, pz);
    if (prev > 0) return null;
    for (let i = 0; i < 24; i++) {
      const qx = px - n[0] * 0.25, qy = py - n[1] * 0.25, qz = pz - n[2] * 0.25, d = Dw(qx, qy, qz);
      if (d > 0) {
        const t = prev / (prev - d);
        const p = [mix(px, qx, t), mix(py, qy, t), mix(pz, qz, t)];
        return p.concat(grad(p[0], p[1], p[2]));
      }
      px = qx; py = qy; pz = qz; prev = d;
    }
    return null;
  };
  const pickV = (): N => ((rnd() * T.nv) | 0) * 3;
  const tangent = (n: Vec3): [Vec3, Vec3] => {
    let t: Vec3 = abs(n[1]) < 0.9 ? [n[2], 0, -n[0]] : [1, 0, 0];
    const l = hypot(...t);
    t = [t[0] / l, t[1] / l, t[2] / l];
    return [t, [n[1] * t[2] - n[2] * t[1], n[2] * t[0] - n[0] * t[2], n[0] * t[1] - n[1] * t[0]]];
  };
  const nearFly = (x: N, y: N, z: N, r: N): boolean => flyNear(x, z, r, (p) => y < p[1] + 3 && y > p[1] - 13);
  const nearPose = (x: N, z: N, r = 3): boolean => {
    for (const p of POSES) if (hypot(x - p[0], z - p[2]) < r) return true;
    return false;
  };

  // --- kelp columns
  const column = (x: N, y: N, z: N, H: N, kind: N, dens = 1): void => {
    const strands = 2 + +(rnd() < 0.6) + +(rnd() < 0.3), ph = rnd() * TAU, tw = rr(0.1, 0.28), sr = rr(0.2, 0.55), sc = rr(0.75, 1.25);
    const la = rnd() * TAU, lm = rr(0, 0.11), full = rr(0.55, 1.3) * dens;
    const stem = (s: N, h: N): N[] => {
      const a = ph + (s * TAU) / strands + h * tw, r = sr * (1 - (0.6 * h) / H), ln = (lm * h * h) / H;
      return [x + cos(a) * r + cos(la) * ln, z + sin(a) * r + sin(la) * ln, a];
    };
    for (let s = 0; s < strands; s++) {
      for (let h = 0; h < H - 1; h += 1.7) {
        const p = stem(s, h);
        leaf(big, p[0], y + h, p[1], 2.1, p[2] + PI / 2, 0.1, 0.17, h, 1, rnd(), rnd(), 0.3);
      }
    }
    const n = floor(H * 30 * full);
    for (let i = 0; i < n; i++) {
      const t = pow(rnd(), 0.9), h = t * H, p = stem((rnd() * strands) | 0, h);
      const L = ((0.55 + 0.75 * rnd() * rnd()) * (1 - 0.5 * t * t) * sc + 0.25) * (kind === 1 ? 1.25 : 1.15);
      const tilt = mix(rr(0.4, 1.0), rr(0.15, 0.45), t);
      const type = kind === 1 ? (rnd() < 0.8 ? 3 : 4) : kind === 2 ? (rnd() < 0.5 ? 4 : 0) : 0;
      leaf(big, p[0], y + h, p[1], L, rnd() * TAU, tilt, L * (kind === 1 ? rr(0.09, 0.13) : rr(0.15, 0.21)) + 0.03, h, type, rnd(), rnd(), rr(0.38, 0.95));
    }
    for (let i = floor(H * (kind === 1 ? 16 : 13)); i > 0; i--) {
      const h = rnd() * H, a = rnd() * TAU, r = rr(0.15, 0.8) * (1 - (0.5 * h) / H), ln = (lm * h * h) / H;
      glint(x + cos(a) * r + cos(la) * ln, y + h, z + sin(a) * r + sin(la) * ln, h, rnd(), kind === 1 ? rnd() : rnd() * 0.6, rr(0.018, 0.05), 0);
    }
    // light absorption footprint for the skylight bake
    const hx = round((x - OX) / VS / 2), hz = round((z - OZ) / VS / 2);
    for (let hy = floor((y - OY) / VS / 2); hy <= floor((y + H - OY) / VS / 2); hy++) {
      if (hy >= 0 && hy < NY / 2 && hx > 0 && hx < NX / 2 - 1 && hz > 0 && hz < NZ / 2 - 1) kelpAbs[hx + (NX / 2) * (hy + (NY / 2) * hz)] += 0.17;
    }
  };
  const NOKELP: N[][] = [[-5, -106.5, 8], [4.6, -109.4, 10], [14.2, -112.3, 12], [-26, -100, 6], [-20.5, -101.7, 4.5], [-14.8, -104.5, 6], [-7.5, -107.8, 7], [4, 112, 11], [2, 4, 15], [42, 22, 12], [6, 78, 19], [-58, -16, 8], [9, -66, 9], [8, -76, 8]];
  const kelpDens = (x: N, z: N): N => {
    for (const p of NOKELP) if (hypot(x - p[0], z - p[1]) < p[2]) return 0;
    let d = sstep(0.52, 0.64, fbm(x * 0.022, 4, z * 0.022, 3)) * 0.5;
    for (const p of KELPZ) d = max(d, p[3] * sstep(p[2], p[2] * 0.75, hypot(x - p[0], z - p[1])));
    return d;
  };
  const occ = new Set<N>();
  rseed(1);
  const tryColumn = (x: N, z: N, kind: N, force: boolean, dens = 1): void => {
    const key = floor(x / 2.3) * 4096 + floor(z / 2.3);
    if (occ.has(key)) return;
    const f = floorsAt(x, z);
    const c: N[] = [];
    for (let i = 0; i < f.length; i += 2) if (f[i + 1] > 9) c.push(i);
    if (!c.length) return;
    const i = c[(rnd() * c.length) | 0], y = f[i];
    if (grad(x, y, z)[1] < 0.55) return;
    if (!force && flyNear(x, z, 5, () => true)) return;
    occ.add(key);
    column(x, y - 0.3, z, min(f[i + 1] - rr(0.8, 5), force ? rr(30, 42) : rr(15, 40)), kind, dens);
  };
  // hand-placed columns framing the viewpoints: x, z, kind, density
  for (const p of [[...rel(0, 11, -8.5), 0], [...rel(0, 16, -10.5), 0], [...rel(0, 21, -9), 0], [...rel(0, 9, 7), 0], [...rel(0, 14, 9.5), 0], [...rel(0, 19, 8), 0], [...rel(0, 26, 6), 0],
    [...rel(5, 6.5, 5.2), 1], [...rel(5, 12, 7), 1], [...rel(5, 15, -8), 0], [...rel(5, 22, -5), 1], [...rel(3, 12, -5.5), 0], [...rel(3, 16, 5.5), 0], [...rel(3, 20, -4.5), 0], [...rel(3, 25, 6), 0], [...rel(3, 13, 8), 0], [...rel(3, 30, -7), 0], [24, 62, 1], [-6, 96, 1], [20, 96, 2], [-10, 70, 0], [16, 52, 1],
    [...rel(4, 15, -9), 0, 1.2], [...rel(4, 19, -13), 0, 1.2], [...rel(4, 23, -8.5), 0, 1.2], [...rel(4, 25, -15), 0, 1.2],
    [...rel(4, 25, 0.5), 2, 1.2], [...rel(4, 27, -3), 2, 1.2], [...rel(4, 28, 3.5), 2, 1.2], [...rel(4, 31, 0), 0, 1.3], [...rel(4, 33, -5), 0, 1.3], [...rel(4, 33, 5), 0, 1.3], [...rel(4, 21, 9), 0, 1.2], [...rel(4, 27, 11), 0, 1.2],
    [...rel(2, 6.5, -5.5), 0, 1.5], [...rel(2, 9.5, -8), 0, 1.3], [...rel(2, 8, 6), 0, 1.4], [...rel(2, 12, 3.6), 0, 1.3], [...rel(2, 17, -2.5), 0, 1.2], [...rel(2, 21, 4), 0, 1.2], [...rel(2, 12, -4.5), 2, 1.2], [...rel(2, 27, -9), 0, 1.2], [...rel(2, 30, 8.5), 0, 1.2], [...rel(2, 37, -3), 0, 1.1],
    [...rel(2, 13.5, 6.5), 0, 1.3], [...rel(2, 14.5, -7), 0, 1.3], [...rel(2, 6.5, 6.5), 0, 1.3], [...rel(2, 9, -8), 2, 1.3]]) {
    if (yl.due()) await pause(0.01);
    tryColumn(p[0], p[1], p[2], true, p[3]);
  }
  // random columns across the world
  rseed(2);
  for (let i = 0; i < 15000; i++) {
    if ((++tick & 15) === 0 && yl.due()) await pause(0.02 + (0.18 * i) / 15000); // a column can be ~1500 leaves
    const a = rnd() * TAU, r = sqrt(rnd()) * 170, x = cos(a) * r, z = sin(a) * r;
    if (rnd() < kelpDens(x, z)) tryColumn(x, z, zoneP(x, z) > 0.5 && rnd() < 0.5 ? 1 : rnd() < 0.03 ? 2 : 0, false);
  }

  // --- clusters of ribbon leaves on the ground
  const cluster = (x: N, y: N, z: N, n: N, type: N, lmin: N, lmax: N, wmin: N, wmax: N, tmax: N, sway: N): void => {
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, r = rnd() * 0.5, L = rr(lmin, lmax);
      leaf(big, x + cos(a) * r, y - 0.15, z + sin(a) * r, L, a, rr(0.05, tmax), rr(wmin, wmax), sway, type, rnd(), rnd(), rr(0.3, 0.8));
    }
  };
  const HOT: N[][] = [[0, 5, 30], [42, 30, 24], [6, 82, 34], [-58, 10, 24], [4, -88, 30], [-36, 44, 18], [-46, -60, 20]];
  const hot = (x: N, z: N): N => {
    let h = 0.4;
    for (const p of HOT) h = max(h, sstep(p[2], p[2] * 0.4, hypot(x - p[0], z - p[1])));
    return h;
  };
  rseed(3);
  for (let i = 0; i < 40000; i++) {
    if ((++tick & 255) === 0 && yl.due()) await pause(0.2 + (0.08 * i) / 40000);
    const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2], ny = T.wn[k + 1];
    if (hypot(x, z) > 172 || y > -6) continue;
    const h = hot(x, z), zp = zoneP(x, z), u = rnd();
    if (nearFly(x, y, z, 4) || hypot(x + 1, z - 2) < 9 || nearPose(x, z, 8)) continue;
    if (ny > 0.75 && u < 0.1 * h) cluster(x, y, z, (8 + rnd() * 14) | 0, 2, 1.0, 3.0, 0.13, 0.26, 0.6, 2.5);
    else if (ny > 0.6 && u < 0.1 * h + 0.07 * max(zp, h * 0.4)) cluster(x, y, z, (10 + rnd() * 18) | 0, rnd() < 0.8 ? 3 : 4, 0.9, 2.6, 0.14, 0.28, 0.9, 1.5);
    else if (ny < -0.35 && u < 0.5 * max(zp, 0.2)) { // hanging fronds
      const n = (12 + rnd() * 20) | 0;
      for (let j = 0; j < n; j++) leaf(big, x + rr(-0.6, 0.6), y + 0.2, z + rr(-0.6, 0.6), rr(0.8, 3.2), rnd() * TAU, PI - rr(0, 0.4), rr(0.08, 0.18), 0, zp > 0.3 || rnd() < 0.5 ? 6 : 0, rnd(), rnd(), rr(0.3, 0.6));
    } else if (ny > -0.2 && ny < 0.8 && u < 0.07) { // wall tufts
      const yaw = atan2(T.wn[k + 2], T.wn[k]), n = (5 + rnd() * 7) | 0;
      for (let j = 0; j < n; j++) leaf(big, x, y, z, rr(0.5, 1.4), yaw + rr(-0.9, 0.9), rr(0.3, 1.1), rr(0.06, 0.12), 0.5, zp > 0.4 && rnd() < 0.6 ? 3 : 0, rnd(), rnd(), rr(0.2, 0.6));
    }
  }
  // --- ground cover: dense carpets of small tufts in the magenta patches
  rseed(4);
  for (const p of MAGENTA) {
    for (let i = p[2] * p[2] * PI * 45; i > 0; i--) {
      if ((++tick & 255) === 0 && yl.due()) await pause(0.28 + 0.05 * (MAGENTA.indexOf(p) / MAGENTA.length));
      const a = rnd() * TAU, r = sqrt(rnd()) * p[2], x = p[0] + cos(a) * r, z = p[1] + sin(a) * r;
      if (rnd() > magAt(x, z) + 0.12 || nearPose(x, z)) continue;
      const f = floorsAt(x, z);
      if (!f.length) continue;
      const y = f[f.length - 2];
      if (grad(x, y, z)[1] < 0.7) continue;
      const nl = 2 + ((rnd() * 3) | 0), yw = rnd() * TAU;
      for (let j = 0; j < nl; j++) leaf(small, x, y - 0.03, z, rr(0.08, 0.26), yw + (j * TAU) / nl + rr(-0.4, 0.4), rr(0.15, 0.85), rr(0.035, 0.07), 0, 5, rnd(), rnd(), rr(0.3, 0.7));
      if (rnd() < 0.3) for (let j = 0; j < 2; j++) leaf(small, x + rr(-0.2, 0.2), y - 0.04, z + rr(-0.2, 0.2), rr(0.2, 0.55), rnd() * TAU, rr(0.05, 0.6), rr(0.03, 0.06), 0, 7, rnd(), rnd(), rr(0.3, 0.8));
      if (rnd() < 0.3) glint(x, y + rr(0.08, 0.22), z, 0, rnd(), 0.82 + rnd() * 0.18, rr(0.01, 0.02), 0);
    }
  }
  rseed(5);
  for (let i = 0; i < 620000; i++) {
    if ((++tick & 255) === 0 && yl.due()) await pause(0.33 + (0.2 * i) / 620000);
    const k = pickV(), ny = T.wn[k + 1];
    if (ny < 0.72) continue;
    const x = T.wp[k] + rr(-0.45, 0.45), z = T.wp[k + 2] + rr(-0.45, 0.45), y = T.wp[k + 1];
    if (hypot(x, z) > 170 || nearPose(x, z)) continue;
    const m = magAt(x, z), zp = zoneP(x, z), u = rnd();
    if (m > 0.3 && u < m * 0.9) for (let j = 0; j < 4; j++) leaf(small, x + rr(-0.1, 0.1), y - 0.05, z + rr(-0.1, 0.1), rr(0.12, 0.34), rnd() * TAU, rr(0.05, 0.75), rr(0.04, 0.08), 0, 5, rnd(), rnd(), rr(0.3, 0.7));
    else if (u < m * 0.9 + 0.5 * max(zp, hot(x, z)) * sstep(0.42, 0.6, fbm(x * 0.09, 9, z * 0.09, 2))) for (let j = 0; j < 3; j++) leaf(small, x + rr(-0.1, 0.1), y - 0.05, z + rr(-0.1, 0.1), rr(0.25, 0.7), rnd() * TAU, rr(0.1, 0.8), rr(0.05, 0.1), 0, 7, rnd(), rnd(), rr(0.3, 0.8));
  }

  // --- sponges and coral (clustered on rock)
  const spots: N[][] = [];
  const ZS: N[][] = [[-58, 8, 30, 1], [0, 0, 30, 0.7], [6, 84, 36, 0.9], [4, -88, 22, 0.6], [44, 20, 24, 0.5]];
  const zw = (x: N, z: N): N => {
    let h = 0.45;
    for (const p of ZS) h = max(h, p[3] * sstep(p[2], p[2] * 0.4, hypot(x - p[0], z - p[1])));
    return h;
  };
  rseed(6);
  for (let i = 0; i < 13000; i++) {
    if ((++tick & 255) === 0 && yl.due()) await pause(0.53 + (0.05 * i) / 13000);
    const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2];
    if (hypot(x, z) > 170 || y > -8 || T.wn[k + 1] < -0.15 || rnd() > zw(x, z) || nearFly(x, y, z, 3)) continue;
    const n0: Vec3 = [T.wn[k], T.wn[k + 1], T.wn[k + 2]], [t1, t2] = tangent(n0), coral = T.wn[k + 1] > 0.85 || rnd() < 0.35, cnt = coral ? (2 + rnd() * 5) | 0 : (3 + rnd() * 9) | 0, sd = rnd();
    for (let j = 0; j < cnt; j++) {
      const a = rr(-1, 1) * (0.5 + cnt * 0.13), b = rr(-1, 1) * (0.5 + cnt * 0.13);
      const s = snap(x + t1[0] * a + t2[0] * b, y + t1[1] * a + t2[1] * b, z + t1[2] * a + t2[2] * b, n0);
      if (!s) continue;
      let ux = s[3], uy = s[4] + (coral ? 0.9 : 1.1), uz = s[5];
      const l = hypot(ux, uy, uz);
      ux /= l; uy /= l; uz /= l;
      const q = qMul(qFromY(ux, uy, uz), qAxis(0, 1, 0, rnd() * TAU)), sc = coral ? rr(0.5, 1.5) : rr(0.35, 0.9) * (rnd() < 0.1 ? 1.6 : 1);
      solid(coral ? 7 + ((rnd() * 3) | 0) : 4 + ((rnd() * 3) | 0), s[0] - ux * 0.12 * sc, s[1] - uy * 0.12 * sc, s[2] - uz * 0.12 * sc, sc, q, coral ? 5 : 4, fract(sd + rr(-0.03, 0.03)), 1, 0);
    }
    if (!coral && rnd() < 0.3) spots.push([x + n0[0], y + n0[1] + 0.5, z + n0[2]]);
  }

  // dense sponge / coral gardens: x, z, radius, count
  rseed(7);
  const GARDENS: N[][] = [[-68, -6, 9, 260], [-66, 6, 7, 160], [16, 72, 7, 200], [-6, 74, 6, 120], [-13, -2, 6, 80], [8, -88, 8, 160], [44, 12, 7, 120], [-62, 22, 6, 140], [-47, 40, 6, 140], [-30, 47, 6, 120], [-12, 48, 5, 100], [14, 28, 6, 140], [28, 45, 6, 120], [-36, -76, 6, 130], [-49, -58, 6, 130], [-58, -38, 6, 120]];
  for (let gI = 0; gI < GARDENS.length; gI++) {
    const g = GARDENS[gI];
    let made = 0;
    for (let i = 0; i < 400000 && made < g[3]; i++) {
      if ((++tick & 255) === 0 && yl.due()) await pause(0.58 + (0.07 * gI) / GARDENS.length);
      const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2];
      if (hypot(x - g[0], z - g[1]) > g[2] || y > -14 || T.wn[k + 1] < -0.1 || nearFly(x, y, z, 2.2)) continue;
      made++;
      const coral = T.wn[k + 1] > 0.85 || rnd() < 0.3, nx = T.wn[k], ny = T.wn[k + 1] + (coral ? 0.9 : 1.1), nz = T.wn[k + 2], l = hypot(nx, ny, nz);
      const sc = coral ? rr(0.5, 1.4) : rr(0.35, 0.9) * (rnd() < 0.15 ? 1.7 : 1);
      solid(coral ? 7 + ((rnd() * 3) | 0) : 4 + ((rnd() * 3) | 0), x - (nx / l) * 0.1 * sc, y - (ny / l) * 0.1 * sc, z - (nz / l) * 0.1 * sc, sc, qMul(qFromY(nx / l, ny / l, nz / l), qAxis(0, 1, 0, rnd() * TAU)), coral ? 5 : 4, rnd(), 1, 0);
    }
  }
  // --- rocks: floating boulder clusters + scattered ground rocks
  const BOULD: N[][] = [[-11, -11, -105, 14, 5], [-56, -19, -18, 18, 6], [10, -13, -88, 22, 7], [24, -15, -24, 22, 7], [-18, -12, 4, 14, 6], [30, -14, 30, 16, 6], [36, -12, -70, 22, 8], [-30, -13, -84, 16, 7], [-58, -14, 0, 14, 6], [19, -13, 98, 18, 6], [62, -9, 34, 14, 6]];
  rseed(8);
  for (let i = 0; i < 9; i++) {
    const a = rnd() * TAU, r = rr(60, 150);
    BOULD.push([cos(a) * r, rr(-20, -9), sin(a) * r, (10 + rnd() * 12) | 0, rr(5, 9)]);
  }
  for (const b of BOULD) {
    for (let i = 0; i < b[3]; i++) {
      const sc = rnd() < 0.12 ? rr(1.8, 3.2) : rr(0.35, 1.5);
      const x = b[0] + rr(-1, 1) * b[4], y = b[1] + rr(-1, 1) * b[4] * 0.6, z = b[2] + rr(-1, 1) * b[4];
      if (Dw(x, y, z) > -sc) continue;
      const bob = rr(0.12, 0.4), sd = rnd();
      solid((rnd() * 4) | 0, x, min(y, -2 - sc), z, sc, qRand(), 1, sd, 1, bob);
      if (sc > 1.1) for (let j = 0; j < 7; j++) solid((rnd() * 4) | 0, x + rr(-1.6, 1.6) * sc, min(y, -2 - sc) + rr(-1.4, 1) * sc, z + rr(-1.6, 1.6) * sc, rr(0.1, 0.35), qRand(), 1, sd, 1, bob);
    }
  }
  rseed(9);
  for (let i = 0; i < 2600; i++) {
    const k = pickV();
    if (T.wn[k + 1] < 0.7 || hypot(T.wp[k], T.wp[k + 2]) > 170 || nearFly(T.wp[k], T.wp[k + 1], T.wp[k + 2], 6)) continue;
    const sc = rr(0.25, 1.3) * (rnd() < 0.1 ? 2 : 1);
    solid((rnd() * 4) | 0, T.wp[k], T.wp[k + 1] + sc * 0.2, T.wp[k + 2], sc, qRand(), 1, rnd(), 1, 0);
  }

  rseed(10);
  for (let i = 0; i < 60000; i++) {
    if ((++tick & 255) === 0 && yl.due()) await pause(0.65 + (0.05 * i) / 60000);
    const k = pickV(), x = T.wp[k], y = T.wp[k + 1], z = T.wp[k + 2], ny = T.wn[k + 1];
    if (hypot(x, z) > 172 || y > -3 || (ny > 0.8 && rnd() < 0.6) || nearFly(x, y, z, 3.5)) continue;
    const sc = (0.35 + 2.1 * pow(rnd(), 2.6)) * (ny > 0.8 ? 0.5 : 1), q = qRand();
    put12(chunks[(sc > 1.15 ? 3 : 0) + ((rnd() * 3) | 0)], cellOf(x, z), x - T.wn[k] * sc * 0.3, y - ny * sc * 0.3, z - T.wn[k + 2] * sc * 0.3, sc, q, 1, rnd(), sc > 1.15 ? 0 : 96, 0);
  }
  rseed(11);
  for (let i = 0; i < 170000; i++) { // pebbles and rubble on the sea floor
    if ((++tick & 255) === 0 && yl.due()) await pause(0.7 + (0.06 * i) / 170000);
    const k = pickV(), x = T.wp[k] + rr(-0.4, 0.4), z = T.wp[k + 2] + rr(-0.4, 0.4), y = T.wp[k + 1];
    if (T.wn[k + 1] < 0.8 || hypot(x, z) > 170 || nearFly(x, y, z, 1.3)) continue;
    const sc = 0.05 + 0.3 * pow(rnd(), 2), q = qRand();
    if (!(nth++ % THIN)) put12(chunks[6], cellOf(x, z), x, y - sc * 0.25, z, sc, q, 1, rnd(), 44, 0);
  }
  // --- set pieces
  const gy = (x: N, z: N): N => {
    const f = floorsAt(x, z);
    return f.length ? f[f.length - 2] : -45;
  };
  solid(10, -5, gy(-5, -4) - 0.6, -4, 1, qMul(qAxis(0, 1, 0, 1.2), qMul(qAxis(0, 0, 1, 0.16), qAxis(1, 0, 0, -0.3))), 2, 0.3, 1, 0); // whale fluke
  solid(11, 59.5, -23, 6, 1, qMul(qAxis(0, 1, 0, -PI / 2), qMul(qAxis(0, 0, 1, -0.1), qAxis(1, 0, 0, 0.32))), 3, 0.5, 1, 0); // ship hull
  // barrel sponges in front of viewpoint 4, small sponges around the fluke base
  rseed(12);
  for (const b of [[7, 3.2, 1.3, 4], [8.4, 4.6, 1.0, 6], [9.6, 2.6, 1.5, 4], [11, 5, 1.1, 5], [8, -3.6, 1.2, 4], [12.5, 2, 1.2, 6], [9, 3.9, 0.8, 4]]) {
    const p = rel(3, b[0], b[1]), c = POSES[3];
    const ux = (c[0] - p[0]) * 0.07, uz = (c[2] - p[1]) * 0.07;
    const l = hypot(ux, 1, uz);
    solid(b[3], p[0], gy(p[0], p[1]) - 0.1, p[1], b[2], qFromY(ux / l, 1 / l, uz / l), 4, rnd(), 1, 0);
  }
  for (let i = 0; i < 9; i++) {
    const a = rnd() * TAU;
    const x = -5 + cos(a) * rr(1.2, 2.6), z = -4 + sin(a) * rr(1.5, 4);
    solid(6, x, gy(x, z) + 0.05, z, rr(0.4, 0.9), qAxis(0, 1, 0, rnd() * 6), 4, rnd(), 1, 0);
  }

  // --- bubbles
  const VENTS: N[][] = [[4, -44, -3], [4.5, -44, -3.5], [-1, -44, 2], [2, -44, -1], [5.5, -44, -7], [3, -44, -9], [6, -44, -90], [8, -44, -84], [4, -44, -93], [-9, -44, 3], [5, -35, -86], [9, -37, -92], [40, -44, 20], [-56, -44, 12], [10, -44, 80], [-2, -44, 30], [0, -44, -30], [12, -44, 2], [6, -44, -2], [46, -44, 30], [-20, -44, -103], [-52, -44, -12], [4, -44, 70], [9, -44, -74], [4, -44, -78], [14, -44, 26], [26, -44, 40], [-45, -44, -64], [-55, -44, -40], [-58, -44, 22], [-40, -44, 40], [-14, -44, 45], [-1, -44, -9], [-7, -44, -6]];
  rseed(13);
  for (const s of spots) if (rnd() < 0.28) VENTS.push(s);
  for (const v of VENTS) {
    const n = (90 + rnd() * 70) | 0, y0 = v[1] === -44 ? gy(v[0], v[2]) : v[1];
    for (let i = 0; i < n; i++) {
      const sz = rnd() < 0.24 ? rr(0.1, 0.3) : rr(0.025, 0.08);
      bubbles.push(v[0] + rr(-0.3, 0.3), y0, v[2] + rr(-0.3, 0.3), sz, rnd(), rr(1.1, 2.4) * (0.6 + sz * 3), -y0 - 0.2, rr(0.05, 0.16));
    }
  }

  // --- half-res volume: r = openness, g = skylight
  const hx = NX / 2, hy = NY / 2, hz = NZ / 2, volD = new Uint8Array(hx * hy * hz * 2);
  let Lp = new Float32Array(hx * hz).fill(1), Ln = new Float32Array(hx * hz);
  const tmp = new Float32Array(hx * hz);
  for (let y = hy - 1; y >= 0; y--) {
    if (yl.due()) {
      onProgress(0.76 + (0.1 * (hy - y)) / hy);
      await yl.yield();
    }
    for (let z = 0; z < hz; z++) for (let x = 0; x < hx; x++) { const i = x + hx * z; tmp[i] = (Lp[x > 0 ? i - 1 : i] + 2 * Lp[i] + Lp[x < hx - 1 ? i + 1 : i]) * 0.25; }
    for (let z = 0; z < hz; z++) {
      for (let x = 0; x < hx; x++) {
        const i = x + hx * z, b = (tmp[z > 0 ? i - hx : i] + 2 * tmp[i] + tmp[z < hz - 1 ? i + hx : i]) * 0.25;
        const g0 = gi(x * 2, y * 2, z * 2);
        const d = (D[g0] + D[g0 + 1] + D[g0 + NX] + D[g0 + NX + 1] + D[g0 + NX * NY] + D[g0 + NX * NY + 1] + D[g0 + NX * NY + NX] + D[g0 + NX * NY + NX + 1]) * 0.125;
        const o = x + hx * (y + hy * z);
        const l = b * clamp(0.5 - d / 1.5, 0, 1) * (1 - min(kelpAbs[o], 0.5));
        Ln[i] = l;
        volD[o * 2] = clamp(0.5 - d / 12, 0, 1) * 255;
        volD[o * 2 + 1] = min(1, b) * 255;
      }
    }
    const t = Lp; Lp = Ln; Ln = t;
  }

  // --- ground map: r magenta cover, b purple zone, a sand
  const gm = new Uint8Array(512 * 512 * 4);
  for (let j = 0; j < 512; j++) {
    if (yl.due()) {
      onProgress(0.86 + (0.1 * j) / 512);
      await yl.yield();
    }
    for (let i = 0; i < 512; i++) {
      const x = ((i + 0.5) / 512) * 384 - 192, z = ((j + 0.5) / 512) * 384 - 192, o = (i + 512 * j) * 4;
      gm[o] = magAt(x, z) * 255;
      gm[o + 2] = zoneP(x, z) * 255;
      gm[o + 3] = sstep(0.42, 0.6, fbm(x * 0.04, 3, z * 0.04, 3)) * 255;
    }
  }

  // --- fish schools + mantas
  const fish: N[] = [];
  rseed(14);
  const SCH: N[][] = [[-2, -36, -10, 15, 520, 0.3, 1, 0.945], [8, -30, -70, 22, 420, 0.32, -1], [48, -30, 14, 18, 360, 0.3, 1], [-58, -30, -8, 11, 420, 0.28, -1, 0.3], [8, -36, 84, 16, 320, 0.28, 1],
    [-90, -28, -70, 25, 300, 0.3, 1], [95, -30, 70, 25, 300, 0.3, -1], [0, -22, 20, 30, 380, 0.34, -1], [-30, -30, -100, 18, 300, 0.3, 1], [16, -36, 30, 12, 300, 0.3, 1], [-48, -34, -58, 12, 300, 0.3, -1], [-45, -35, 38, 14, 320, 0.3, 1]];
  for (const s of SCH) {
    const ss = s[7] === undefined ? rnd() : s[7];
    for (let i = 0; i < s[4]; i++) fish.push(s[0], s[1], s[2], s[3], rnd(), (s[6] * 1.9) / s[3], s[5], ss);
  }
  const mantas: N[] = [];
  for (const m of [[1, -28, 3.5, 14, 3.012, 0.085, 3.6, 0.1], [49, -31, 24.5, 5, 0.029, -0.08, 3.7, 0.4], [0, -14, -80, 34, 0.3, 0.06, 5.2, 0.7], [-50, -18, 20, 26, 5, -0.075, 3.8, 0.55], [10, -16, 86, 26, 2.2, 0.07, 4.4, 0.85], [20, -11, -20, 46, 4.2, -0.045, 5.6, 0.25]]) mantas.push(...m);

  // --- drifting particles
  const snow = new Float32Array(9000 * 4);
  for (let i = 0; i < snow.length; i++) snow[i] = rnd();

  const sol: { data: N[]; ranges: Array<[N, N]> } = { data: [], ranges: [] };
  let si = 0;
  for (let m = 0; m < 12; m++) {
    const a = solids[m] || [];
    sol.ranges.push([si, a.length / 12]);
    si += a.length / 12;
    for (let i = 0; i < a.length; i++) sol.data.push(a[i]);
  }
  const packed: CellPack[] = [];
  for (const store of [...chunks, ...props]) {
    if (yl.due()) await pause(0.99);
    packed.push(packSolids(store));
  }
  onProgress(1);
  return {
    gy,
    glints: new Float32Array(glints),
    chunks: packed.slice(0, NCHUNK),
    props: packed.slice(NCHUNK),
    big,
    small,
    solids: { data: new Float32Array(sol.data), ranges: sol.ranges },
    bubbles: new Float32Array(bubbles),
    volD,
    gm,
    fish: new Float32Array(fish),
    mantas: new Float32Array(mantas),
    snow,
  };
}

// ---------------------------------------------------------------- procedural meshes
export function meshChunk(Q: Quality, sd: N, sub = 2, det: boolean | N = sub > 2): Mesh {
  if (Q.lv > 1 && sub > 1) sub--; // Low: a quarter of the triangles
  rseed(100 + sd);
  const pl: N[][] = [];
  for (let i = 0; i < 4; i++) {
    const q = qRand();
    pl.push([q[0], q[1], q[2], rr(0.8, 0.98)]);
    const l = hypot(q[0], q[1], q[2]) || 1;
    pl[i][0] /= l; pl[i][1] /= l; pl[i][2] /= l;
  }
  return icosphere(sub, (x, y, z) => {
    const r = 1 + (fbm(x * 1.6 + sd, y * 1.6, z * 1.6, 2) - 0.5) * 0.9 + (det ? (fbm(x * 4 + sd, y * 4, z * 4, 2) - 0.5) * 0.25 : 0);
    let px = x * r, py = y * r * 0.8, pz = z * r;
    for (const p of pl) {
      const d = px * p[0] + py * p[1] + pz * p[2] - p[3];
      if (d > 0) { px -= p[0] * d; py -= p[1] * d; pz -= p[2] * d; }
    }
    return [px, py, pz];
  });
}
export function meshLathe(prof: N[][], seg: N, lump: N, ribs = 0): Mesh {
  const m = new Mesh(), rings: N[][] = [];
  for (const [r, h, ao] of prof) {
    const ring: N[] = [];
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * TAU, rl = r * (1 + lump * (fbm(cos(a) * 1.5 + h * 2, h * 3, sin(a) * 1.5, 2) - 0.5) + 0.07 * cos(ribs * a + h * 1.5));
      ring.push(m.v(cos(a) * rl, h, sin(a) * rl, ao));
    }
    rings.push(ring);
  }
  for (let k = 0; k < rings.length - 1; k++) {
    for (let s = 0; s < seg; s++) {
      const s2 = (s + 1) % seg;
      m.quad(rings[k][s], rings[k + 1][s], rings[k + 1][s2], rings[k][s2]);
    }
  }
  return m;
}
export function meshCoral(Q: Quality, fan: N, lo: boolean | N = Q.lv > 1): Mesh {
  rseed(200 + fan);
  const m = new Mesh();
  const nrm = (v: N[]): N[] => {
    const l = hypot(v[0], v[1], v[2]) || 1;
    return v.map((c) => c / l);
  };
  const br = (p: N[], d: N[], r: N, len: N, depth: N): void => {
    const pts: N[][] = [p];
    let q = p;
    for (let i = 0; i < 3; i++) {
      d = nrm([d[0] + rr(-0.3, 0.3), d[1] + rr(-0.1, 0.3), d[2] + (fan ? rr(-0.05, 0.05) : rr(-0.3, 0.3))]);
      q = [q[0] + (d[0] * len) / 3, q[1] + (d[1] * len) / 3, q[2] + (d[2] * len) / 3];
      pts.push(q);
    }
    if (!depth) pts.push([q[0] + d[0] * r * 1.6, q[1] + d[1] * r * 1.6, q[2] + d[2] * r * 1.6]);
    if (lo) m.tube(depth ? [pts[0], pts[3]] : [pts[0], pts[3], pts[4]], (k) => (k > 1 ? r * 0.36 : r * (1 - 0.22 * k)) * 1.25, 3, true, (k) => clamp(1 - (depth + 1 - k) / 5, 0, 1));
    else m.tube(pts, (k) => (k > 3 ? r * 0.36 : r * (1 - (0.22 * k) / 3)), fan ? 5 : 6, true, (k) => clamp(1 - (depth + 1 - k / 3) / 5, 0, 1));
    if (depth > 0) {
      const n = 2 + +(rnd() < 0.5);
      for (let i = 0; i < n; i++) br(q, nrm([d[0] + rr(-0.8, 0.8), d[1] + rr(-0.1, 0.5), d[2] + (fan ? rr(-0.08, 0.08) : rr(-0.8, 0.8))]), r * 0.78, len * 0.8, depth - 1);
    }
  };
  const n0 = fan ? 1 : 2 + ((rnd() * 2) | 0);
  for (let i = 0; i < n0; i++) br([rr(-0.08, 0.08), 0, rr(-0.08, 0.08)], nrm([rr(-0.5, 0.5), 1, fan ? 0 : rr(-0.5, 0.5)]), fan ? 0.06 : 0.08, fan ? 0.5 : 0.45, 3);
  return m;
}
export function meshTubes(): Mesh {
  rseed(210);
  const m = new Mesh();
  for (let i = 0; i < 9; i++) {
    const a = rnd() * TAU, r0 = rr(0, 0.28), h = rr(0.45, 1.1), rad = rr(0.07, 0.12), lean = rr(0.05, 0.3), pts: N[][] = [];
    for (let k = 0; k <= 4; k++) pts.push([cos(a) * (r0 + ((lean * k) / 4) * h), (h * k) / 4, sin(a) * (r0 + ((lean * k) / 4) * h)]);
    m.tube(pts, (k) => rad * (0.8 + (0.25 * k) / 4), 12, false, (k) => 0.35 + (0.65 * k) / 4);
    // rim + dark throat
    const e = pts[4], n = m.p.length / 3, c = m.v(e[0], e[1] - rad * 1.2, e[2], 0.05);
    for (let s2 = 0; s2 < 12; s2++) m.tri(n - 12 + s2, n - 12 + ((s2 + 1) % 12), c);
  }
  return m;
}
/** Stone whale fluke: SDF of tapered capsules -> surface nets. */
export async function meshFluke(yl: Yielder): Promise<BuiltMesh> {
  const C: N[][] = [];
  const chain = (pts: N[][], zs: N): void => {
    for (let i = 0; i < pts.length - 1; i++) C.push([...pts[i], ...pts[i + 1], zs]);
  };
  chain([[0, -1.6, 3.7, 1.2], [0, 1.8, 2.35, 0.98], [0, 4.6, 1.0, 0.76], [0, 6.9, 0.1, 0.6]], 0.8);
  chain([[0, 6.6, 0.1, 0.72], [1.9, 7.9, 0, 0.98], [3.9, 8.8, -0.1, 0.9], [5.7, 9.8, -0.25, 0.64], [7.0, 11.2, -0.4, 0.38], [7.7, 12.8, -0.55, 0.2], [7.9, 14.1, -0.65, 0.1]], 0.18);
  chain([[0, 6.6, 0.1, 0.72], [-1.7, 8.3, 0.05, 0.96], [-3.3, 9.7, -0.05, 0.88], [-4.7, 11.2, -0.2, 0.64], [-5.6, 12.9, -0.4, 0.38], [-6.0, 14.6, -0.5, 0.2], [-5.9, 15.9, -0.6, 0.1]], 0.18);
  const sdf = (x: N, y: N, z: N): N => {
    let d = 1e9;
    for (const c of C) {
      const zs = c[8], pz = z / zs, az = c[2] / zs, bz = c[6] / zs;
      const bax = c[4] - c[0], bay = c[5] - c[1], baz = bz - az, pax = x - c[0], pay = y - c[1], paz = pz - az;
      const h = clamp((pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz), 0, 1);
      const e = (hypot(pax - bax * h, pay - bay * h, paz - baz * h) - mix(c[3], c[7], h)) * zs;
      const k = 0.45, hh = max(k - abs(d - e), 0) / k;
      d = min(d, e) - hh * hh * k * 0.25;
    }
    return d;
  };
  const vs = 0.09, ox = -7.6, oy = -2.6, oz = -2.2, nx = 186, ny = 216, nz = 76, D = new Float32Array(nx * ny * nz);
  for (let z = 0; z < nz; z++) {
    if (yl.due()) await yl.yield();
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) D[x + nx * (y + ny * z)] = -sdf(ox + x * vs, oy + y * vs, oz + z * vs);
  }
  const sn = await surfaceNets(D, nx, ny, nz, yl), smp = sampler3(D, nx, ny, nz);
  const vb = new ArrayBuffer(sn.nv * 16), f = new Float32Array(vb), s = new Int8Array(vb);
  for (let k = 0; k < sn.nv; k++) {
    const x = sn.pos[k * 3], y = sn.pos[k * 3 + 1], z = sn.pos[k * 3 + 2], e = 0.7;
    const ax = smp(x - e, y, z) - smp(x + e, y, z), ay = smp(x, y - e, z) - smp(x, y + e, z), az = smp(x, y, z - e) - smp(x, y, z + e);
    const l = hypot(ax, ay, az) || 1;
    f[k * 4] = ox + x * vs; f[k * 4 + 1] = oy + y * vs; f[k * 4 + 2] = oz + z * vs;
    s[k * 16 + 12] = round((ax / l) * 127); s[k * 16 + 13] = round((ay / l) * 127); s[k * 16 + 14] = round((az / l) * 127); s[k * 16 + 15] = 127;
  }
  return { vb, ib: new Uint32Array(sn.idx), nv: sn.nv };
}
/** Ship hull profile helpers (shared with the treasure placement). */
export const SHIP = {
  Lh: 17,
  B: 5.6,
  Dp: 7.6,
  dp: (x: N): N => 7.6 * (1 - 0.36 * pow(abs(x / 17), 2.5)),
  sheer: (x: N): N => 0.5 + (x > 0 ? 3.0 : 3.8) * pow(abs(x / 17), 2.2),
};
/**
 * Sunken ship (bow at +x): keel with stem and stern posts, curved ribs, hull planking with a breach, raised stern
 * castle with transom, deck remnants, two masts with yards, bowsprit.
 */
export function meshShip(): Mesh {
  rseed(220);
  const m = new Mesh(), Lh = 17, B = 5.6, Dp = 7.6;
  const hb = (x: N): N => B * pow(max(1 - pow(abs(x / Lh), x < 0 ? 3.6 : 2.6), 0), 0.5);
  const dp = (x: N): N => Dp * (1 - 0.36 * pow(abs(x / Lh), 2.5));
  const sheer = (x: N): N => 0.5 + (x > 0 ? 3.0 : 3.8) * pow(abs(x / Lh), 2.2);
  const pt = (x: N, ph: N, off = 0): N[] => {
    const b = hb(x) + off, d = dp(x) + off, s = sheer(x);
    return [x, s - (d + s) * pow(max(cos(ph), 0), 0.66), b * Math.sign(ph) * pow(abs(sin(ph)), 0.8)];
  };
  const out = (p: N[]): N[] => {
    const l = hypot(p[1] + 0.5, p[2] * 1.3) || 1;
    return [0, (p[1] + 0.5) / l, (p[2] * 1.3) / l];
  };
  const up = (): N[] => [0, 1, 0];
  const keel: N[][] = [];
  for (let i = 0; i <= 44; i++) {
    const x = mix(-Lh - 1.0, Lh + 2.4, i / 44), e = max(abs(x) / Lh - 0.78, 0) * 4.2;
    keel.push([x, -dp(clamp(x, -Lh, Lh)) - 0.3 + e * e * e * 4.2, 0]);
  }
  m.sweep(keel, 0.55, 0.95, up);
  for (let x = -Lh + 0.7; x < Lh - 0.3; x += 0.8) {
    const a0 = rnd() < 0.1 ? rr(-0.9, -0.2) : -PI / 2, a1 = rnd() < 0.1 ? rr(0.2, 0.9) : PI / 2, pts: N[][] = [];
    for (let i = 0; i <= 16; i++) pts.push(pt(x, mix(a0, a1, i / 16)));
    m.sweep(pts, 0.24, 0.3, out);
  }
  const holeX = rr(-6, 2), holeS = rnd() < 0.5 ? 1 : -1;
  const BR = [[holeX, holeS * 0.8, 3.2, 0.42], [7, -holeS * 0.95, 2.4, 0.34], [12, holeS * 0.5, 1.7, 0.28], [-11, -holeS * 0.55, 2.1, 0.3]];
  const holed = (x: N, ph: N): boolean => {
    for (const h of BR) {
      const a = (x - h[0]) / h[2], b = (ph - h[1]) / h[3];
      if (a * a + b * b < 1 + 0.45 * sin(x * 3.1 + ph * 9)) return true;
    }
    return false;
  };
  const NS = 14, xs: N[] = [];
  for (let x = -Lh + 0.35; x <= Lh - 0.3; x += 0.85) xs.push(x);
  for (let j = 0; j < NS; j++) {
    const p0 = mix(-1.5, 1.5, j / NS), p1 = mix(-1.5, 1.5, (j + 1) / NS), sg = p0 + p1 < 0 ? -1 : 1, lo = sg < 0 ? p1 : p0, hi = sg < 0 ? p0 : p1;
    let pv: N[] | null = null;
    for (const x of xs) {
      const a = pt(x, lo, 0.27), b = pt(x, hi, 0.14), c = pt(x, lo, 0.1), d = pt(x, hi, 0.1);
      const cu = [m.v(a[0], a[1], a[2]), m.v(b[0], b[1], b[2]), m.v(c[0], c[1], c[2]), m.v(d[0], d[1], d[2])];
      if (pv && !holed(x - 0.42, (p0 + p1) / 2)) {
        if (sg > 0) { m.quad(pv[0], pv[1], cu[1], cu[0]); m.quad(pv[2], cu[2], cu[3], pv[3]); }
        else { m.quad(pv[0], cu[0], cu[1], pv[1]); m.quad(pv[2], pv[3], cu[3], cu[2]); }
      }
      pv = cu;
    }
  }
  for (const sgn of [-1, 1]) {
    let pts: N[][] = [];
    for (let x = -Lh + 0.6; x <= Lh - 0.6; x += 1) pts.push(pt(x, (sgn * PI) / 2, 0.2));
    m.sweep(pts, 0.3, 0.28, up);
    // stern castle bulwarks
    for (let j = 0; j < 3; j++) {
      pts = [];
      for (let x = -Lh + 0.4; x <= -Lh + 8.5 - j; x += 0.9) pts.push([x, sheer(x) + 0.55 + j * 0.86, sgn * (max(hb(x), 2.6) + 0.15)]);
      m.sweep(pts, 0.82, 0.09, () => [0, 0, sgn]);
    }
  }
  // transom
  for (let y = -3; y < sheer(-Lh) + 3; y += 0.86) {
    const w = max(1.2, 2.9 * sstep(-4.5, 1.5, y));
    if (rnd() < 0.9) m.sweep([[-Lh + 0.35, y, -w], [-Lh + 0.35, y, w]], 0.82, 0.1, () => [1, 0, 0]);
  }
  for (let x = -Lh + 2; x < Lh - 2; x += rr(1.8, 3.2)) m.sweep([[x, sheer(x) - 0.25, -hb(x)], [x, sheer(x) - 0.2, 0], [x, sheer(x) - 0.25, hb(x)]], 0.26, 0.26, up);
  for (let z = -3.9; z <= 3.9; z += 0.62) {
    let x = -Lh + rr(1, 5);
    while (x < Lh - 4) {
      const x1 = min(x + rr(3, 9), Lh - 3.5);
      if (rnd() < 0.6) {
        const pts: N[][] = [];
        for (let xx = x; xx <= x1; xx += 1) if (hb(xx) > abs(z) + 0.3) pts.push([xx, sheer(xx) - 0.05, z]);
        if (pts.length > 1) m.sweep(pts, 0.56, 0.07, up);
      }
      x = x1 + rr(0.5, 3);
    }
  }
  // foremast with yard, broken main mast, bowsprit
  m.sweep([[7, -Dp + 0.6, 0], [7.1, 1, 0], [7.4, 8, 0.3], [7.8, 15, 0.8]], (k) => 0.62 - k * 0.1, (k) => 0.62 - k * 0.1, () => [1, 0, 0]);
  m.sweep([[7.5, 9.5, -5.2], [7.5, 9.6, 0.3], [7.5, 9.2, 5.6]], 0.26, 0.26, up);
  m.sweep([[7.7, 13.2, -3.2], [7.7, 13.3, 3.6]], 0.2, 0.2, up);
  m.sweep([[-3, -Dp + 0.6, 0], [-3.2, 1, 0.2], [-3.9, 6, 1.0], [-5.2, 9.5, 2.6]], (k) => 0.74 - k * 0.1, (k) => 0.74 - k * 0.1, () => [1, 0, 0]);
  m.sweep([[Lh + 1.4, 2.6, 0], [Lh + 8, 5.2, 0.2]], 0.34, 0.34, up);
  return m;
}
/** Manta ray: span along x (half span = 1), nose +z; aux = span coordinate for the flap animation. */
export function meshManta(): Mesh {
  const m = new Mesh(), NU = 72, M = 22, rings: N[][] = [];
  for (let j = 0; j <= NU; j++) {
    const u = (j / NU) * 2 - 1, au = abs(u);
    let zl = 0.52 - 0.74 * pow(au, 1.35) + 0.07 * exp(-pow((au - 0.13) / 0.05, 2)) - 0.05 * exp(-pow(au / 0.05, 2)) - 0.08 * pow(au, 5);
    const zt = -0.5 + 0.3 * pow(au, 0.8) + 0.02 - 0.08 * pow(au, 5);
    if (zl < zt + 0.004) zl = zt + 0.004;
    const th = 0.08 * pow(1 - au, 1.15) + 0.004 + 0.12 * exp(-pow(u / 0.2, 2)), ring: N[] = [];
    for (let k = 0; k < M; k++) {
      const a = (k / M) * TAU;
      ring.push(m.v(u, th * sin(a) * (0.62 + 0.38 * cos(a)), mix(zt, zl, 0.5 + 0.5 * cos(a)), u));
    }
    rings.push(ring);
  }
  for (let j = 0; j < NU; j++) {
    for (let k = 0; k < M; k++) {
      const k2 = (k + 1) % M;
      m.quad(rings[j][k], rings[j + 1][k], rings[j + 1][k2], rings[j][k2]);
    }
  }
  const tail: N[][] = [];
  for (let i = 0; i <= 8; i++) tail.push([0, 0, -0.42 - i * 0.19]);
  const n0 = m.p.length / 3;
  m.tube(tail, (k) => 0.016 * (1 - k / 9), 4, true);
  for (let k = n0; k < m.aux.length; k++) m.aux[k] = 0;
  for (const sx of [-1, 1]) { // cephalic fins
    const n1 = m.p.length / 3;
    m.tube([[sx * 0.12, -0.02, 0.48], [sx * 0.135, -0.05, 0.6], [sx * 0.115, -0.09, 0.69], [sx * 0.085, -0.125, 0.74]], (k) => 0.045 * (1 - k / 4.4), 6, true);
    for (let k = n1; k < m.aux.length; k++) m.aux[k] = sx * 0.1;
  }
  return m;
}
export function meshFish(): Mesh {
  const m = new Mesh();
  const X = [0.5, 0.3, 0.05, -0.22, -0.34], H = [0.01, 0.13, 0.17, 0.09, 0.035], Wd = [0.01, 0.05, 0.065, 0.03, 0.012], rings: N[][] = [];
  for (let i = 0; i < 5; i++) {
    const r: N[] = [];
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU;
      r.push(m.v(X[i], sin(a) * H[i], cos(a) * Wd[i]));
    }
    rings.push(r);
  }
  for (let i = 0; i < 4; i++) {
    for (let k = 0; k < 6; k++) {
      const k2 = (k + 1) % 6;
      m.quad(rings[i][k], rings[i + 1][k], rings[i + 1][k2], rings[i][k2]);
    }
  }
  const a = m.v(-0.33, 0, 0), b = m.v(-0.56, 0.2, 0), c = m.v(-0.47, 0, 0), d = m.v(-0.56, -0.2, 0);
  m.tri(a, b, c);
  m.tri(a, c, d);
  return m;
}
