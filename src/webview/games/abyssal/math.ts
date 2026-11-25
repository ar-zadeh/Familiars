/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * math.ts: port of source/src/math.js. Noise, seeded random numbers and mesh-building helpers (load-time only
 * unless noted). Changes from the original: TypeScript types, and surfaceNets() yields to the browser between
 * slices so a 21-million-voxel sweep cannot freeze the webview.
 */
import type { Yielder } from './yielder';

export const { sin, cos, sqrt, min, max, abs, floor, PI, pow, atan2, hypot, exp, round } = Math;
export const TAU = PI * 2;

let seed = 20261110;
/** The world generator's random stream (mulberry32). Only the world build may draw from it. */
export const rnd = (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const rr = (a: number, b: number): number => a + (b - a) * rnd();
/** Each generator system starts its own random stream, so the systems stay independent. */
export const rseed = (s: number): void => {
  seed = (20261110 + Math.imul(s, 7919)) | 0;
};
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const sstep = (a: number, b: number, x: number): number => {
  x = clamp((x - a) / (b - a), 0, 1);
  return x * x * (3 - 2 * x);
};
export const fract = (x: number): number => x - floor(x);

/** A separate mulberry32 stream for things that must not disturb the world's (treasures, tests). */
export function mulberry32(s: number): () => number {
  let a = s | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const ihash = (x: number, y: number, z: number): number => {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const vnoise = (x: number, y: number, z: number): number => {
  const ix = floor(x), iy = floor(y), iz = floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const a = mix(mix(ihash(ix, iy, iz), ihash(ix + 1, iy, iz), fx), mix(ihash(ix, iy + 1, iz), ihash(ix + 1, iy + 1, iz), fx), fy);
  const b = mix(mix(ihash(ix, iy, iz + 1), ihash(ix + 1, iy, iz + 1), fx), mix(ihash(ix, iy + 1, iz + 1), ihash(ix + 1, iy + 1, iz + 1), fx), fy);
  return mix(a, b, fz);
};
export const fbm = (x: number, y: number, z: number, o = 4): number => {
  let a = 0.5, s = 0;
  for (let i = 0; i < o; i++) {
    s += a * vnoise(x, y, z);
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 31.7;
    z = z * 2.03 + 5.3;
    a *= 0.5;
  }
  return s / (1 - 2 * a);
};

// quaternion helpers (plain arrays; load-time only)
export type Quat = [number, number, number, number];
export type Vec3 = [number, number, number];
export const qAxis = (x: number, y: number, z: number, a: number): Quat => {
  const l = hypot(x, y, z) || 1, s = sin(a / 2) / l;
  return [x * s, y * s, z * s, cos(a / 2)];
};
export const qMul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export const qRand = (): Quat => {
  const q: Quat = [rr(-1, 1), rr(-1, 1), rr(-1, 1), rr(-1, 1)];
  const l = hypot(...q) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
/** Shortest rotation taking +Y to n. */
export const qFromY = (nx: number, ny: number, nz: number): Quat => {
  if (ny < -0.9999) return [1, 0, 0, 0];
  const q: Quat = [nz, 0, -nx, 1 + ny];
  const l = hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
/** v rotated by unit quaternion q (same formula as the shaders' qrot). */
export const qRot = (q: ArrayLike<number>, x: number, y: number, z: number, out: number[] | Float64Array = [0, 0, 0]): number[] | Float64Array => {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  // t = cross(q.xyz, v) + w v ; v' = v + 2 cross(q.xyz, t)
  const tx = qy * z - qz * y + qw * x, ty = qz * x - qx * z + qw * y, tz = qx * y - qy * x + qw * z;
  out[0] = x + 2 * (qy * tz - qz * ty);
  out[1] = y + 2 * (qz * tx - qx * tz);
  out[2] = z + 2 * (qx * ty - qy * tx);
  return out;
};

// world grid
export const NX = 512, NY = 80, NZ = 512, VS = 0.75, OX = -192, OY = -56, OZ = -192;
export const CELLS = 16, CELLW = 24; // culling grid over XZ
export const NCHUNK = 7; // 3 small + 3 large rock chunk meshes + pebbles

export interface SurfaceNets {
  pos: Float32Array;
  idx: Uint32Array;
  nv: number;
  ni: number;
}

/**
 * Naive surface nets. D: scalar field (> 0 inside), dims nx, ny, nz. Returns grid-space positions + triangle
 * indices. Yields between z slices when given a Yielder.
 */
export async function surfaceNets(D: Float32Array, nx: number, ny: number, nz: number, y0?: Yielder, onSlice?: (f: number) => void): Promise<SurfaceNets> {
  let pos = new Float32Array(1 << 20), nv = 0;
  let idx = new Uint32Array(1 << 21), ni = 0;
  const sl = nx * ny;
  let cur = new Int32Array(sl), prev = new Int32Array(sl);
  for (let z = 0; z < nz - 1; z++) {
    if (y0 && y0.due()) {
      if (onSlice) onSlice(z / (nz - 1));
      await y0.yield();
    }
    for (let y = 0; y < ny - 1; y++) {
      let i0 = nx * (y + ny * z);
      for (let x = 0; x < nx - 1; x++, i0++) {
        const d0 = D[i0], d1 = D[i0 + 1], d2 = D[i0 + nx], d3 = D[i0 + nx + 1];
        const d4 = D[i0 + sl], d5 = D[i0 + sl + 1], d6 = D[i0 + sl + nx], d7 = D[i0 + sl + nx + 1];
        const m = (+(d0 > 0)) | (+(d1 > 0) << 1) | (+(d2 > 0) << 2) | (+(d3 > 0) << 3) | (+(d4 > 0) << 4) | (+(d5 > 0) << 5) | (+(d6 > 0) << 6) | (+(d7 > 0) << 7);
        if (m === 0 || m === 255) continue;
        let sx = 0, sy = 0, sz = 0, n = 0, t: number;
        if (d0 > 0 !== d1 > 0) { t = d0 / (d0 - d1); sx += t; n++; }
        if (d2 > 0 !== d3 > 0) { t = d2 / (d2 - d3); sx += t; sy += 1; n++; }
        if (d4 > 0 !== d5 > 0) { t = d4 / (d4 - d5); sx += t; sz += 1; n++; }
        if (d6 > 0 !== d7 > 0) { t = d6 / (d6 - d7); sx += t; sy += 1; sz += 1; n++; }
        if (d0 > 0 !== d2 > 0) { t = d0 / (d0 - d2); sy += t; n++; }
        if (d1 > 0 !== d3 > 0) { t = d1 / (d1 - d3); sy += t; sx += 1; n++; }
        if (d4 > 0 !== d6 > 0) { t = d4 / (d4 - d6); sy += t; sz += 1; n++; }
        if (d5 > 0 !== d7 > 0) { t = d5 / (d5 - d7); sy += t; sx += 1; sz += 1; n++; }
        if (d0 > 0 !== d4 > 0) { t = d0 / (d0 - d4); sz += t; n++; }
        if (d1 > 0 !== d5 > 0) { t = d1 / (d1 - d5); sz += t; sx += 1; n++; }
        if (d2 > 0 !== d6 > 0) { t = d2 / (d2 - d6); sz += t; sy += 1; n++; }
        if (d3 > 0 !== d7 > 0) { t = d3 / (d3 - d7); sz += t; sx += 1; sy += 1; n++; }
        if (nv * 3 + 3 > pos.length) { const p2 = new Float32Array(pos.length * 2); p2.set(pos); pos = p2; }
        const vi = nv++;
        pos[vi * 3] = x + sx / n; pos[vi * 3 + 1] = y + sy / n; pos[vi * 3 + 2] = z + sz / n;
        const ci = x + nx * y;
        cur[ci] = vi;
        if (ni + 18 > idx.length) { const i2 = new Uint32Array(idx.length * 2); i2.set(idx); idx = i2; }
        const s0 = d0 > 0;
        let a: number, b: number, c: number, d: number;
        if (d1 > 0 !== s0 && y > 0 && z > 0) {
          a = vi; b = cur[ci - nx]; c = prev[ci - nx]; d = prev[ci];
          if (s0) { idx[ni++] = a; idx[ni++] = b; idx[ni++] = c; idx[ni++] = a; idx[ni++] = c; idx[ni++] = d; }
          else { idx[ni++] = a; idx[ni++] = c; idx[ni++] = b; idx[ni++] = a; idx[ni++] = d; idx[ni++] = c; }
        }
        if (d2 > 0 !== s0 && x > 0 && z > 0) {
          a = vi; b = prev[ci]; c = prev[ci - 1]; d = cur[ci - 1];
          if (s0) { idx[ni++] = a; idx[ni++] = b; idx[ni++] = c; idx[ni++] = a; idx[ni++] = c; idx[ni++] = d; }
          else { idx[ni++] = a; idx[ni++] = c; idx[ni++] = b; idx[ni++] = a; idx[ni++] = d; idx[ni++] = c; }
        }
        if (d4 > 0 !== s0 && x > 0 && y > 0) {
          a = vi; b = cur[ci - 1]; c = cur[ci - 1 - nx]; d = cur[ci - nx];
          if (s0) { idx[ni++] = a; idx[ni++] = b; idx[ni++] = c; idx[ni++] = a; idx[ni++] = c; idx[ni++] = d; }
          else { idx[ni++] = a; idx[ni++] = c; idx[ni++] = b; idx[ni++] = a; idx[ni++] = d; idx[ni++] = c; }
        }
      }
    }
    const tmp = cur; cur = prev; prev = tmp;
  }
  return { pos: pos.subarray(0, nv * 3), idx: idx.subarray(0, ni), nv, ni };
}

export type Sampler3 = (x: number, y: number, z: number) => number;
/** Trilinear sampler factory over a scalar grid (grid coords). */
export const sampler3 = (D: Float32Array, nx: number, ny: number, nz: number): Sampler3 => (x, y, z) => {
  x = clamp(x, 0, nx - 1.001); y = clamp(y, 0, ny - 1.001); z = clamp(z, 0, nz - 1.001);
  const ix = x | 0, iy = y | 0, iz = z | 0, fx = x - ix, fy = y - iy, fz = z - iz;
  const i = ix + nx * (iy + ny * iz), sl = nx * ny;
  const a = mix(mix(D[i], D[i + 1], fx), mix(D[i + nx], D[i + nx + 1], fx), fy);
  const b = mix(mix(D[i + sl], D[i + sl + 1], fx), mix(D[i + sl + nx], D[i + sl + nx + 1], fx), fy);
  return mix(a, b, fz);
};

/** A built mesh in the solid vertex format: f32x3 position, snorm8x4 normal + aux (16 bytes per vertex). */
export interface BuiltMesh {
  vb: ArrayBuffer;
  ib: Uint32Array;
  nv: number;
  /** Filled in when the meshes are packed into one buffer. */
  v0?: number;
  i0?: number;
}

type PtFn<T> = T | ((k: number) => T);
const at = <T>(f: PtFn<T>, k: number): T => (typeof f === 'function' ? (f as (k: number) => T)(k) : f);

/** Mesh builder (solid vertex format: f32x3 pos, snorm8x4 normal + aux). */
export class Mesh {
  p: number[] = [];
  i: number[] = [];
  aux: number[] = [];
  v(x: number, y: number, z: number, aux = 1): number {
    this.p.push(x, y, z);
    this.aux.push(aux);
    return this.p.length / 3 - 1;
  }
  tri(a: number, b: number, c: number): void {
    this.i.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.i.push(a, b, c, a, c, d);
  }
  /** Box-section sweep along a polyline; faces get their own vertices (hard edges). */
  sweep(pts: number[][], w: PtFn<number>, h: PtFn<number>, upFn?: (p: number[], k: number) => number[], caps = true, aux = 1): void {
    const rings: number[][] = [];
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], a = pts[max(k - 1, 0)], b = pts[min(k + 1, pts.length - 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
      const tl = hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      const u0 = upFn ? upFn(p, k) : [0, 1, 0];
      let sx = u0[1] * tz - u0[2] * ty, sy = u0[2] * tx - u0[0] * tz, sz = u0[0] * ty - u0[1] * tx;
      const sl = hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      const ux = ty * sz - tz * sy, uy = tz * sx - tx * sz, uz = tx * sy - ty * sx;
      const ww = at(w, k), hh = at(h, k);
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([e, f]) => [
        p[0] + (sx * e * ww) / 2 + (ux * f * hh) / 2,
        p[1] + (sy * e * ww) / 2 + (uy * f * hh) / 2,
        p[2] + (sz * e * ww) / 2 + (uz * f * hh) / 2,
      ]);
      const r: number[] = [];
      for (let s = 0; s < 4; s++) {
        const c0 = c[s], c1 = c[(s + 1) % 4];
        r.push(this.v(c0[0], c0[1], c0[2], aux), this.v(c1[0], c1[1], c1[2], aux));
      }
      rings.push(r);
      if (caps && (k === 0 || k === pts.length - 1)) {
        const q = c.map((cc) => this.v(cc[0], cc[1], cc[2], aux));
        if (k === 0) this.quad(q[0], q[1], q[2], q[3]);
        else this.quad(q[3], q[2], q[1], q[0]);
      }
    }
    for (let k = 0; k < rings.length - 1; k++) {
      for (let s = 0; s < 4; s++) {
        const a = rings[k][s * 2], b = rings[k][s * 2 + 1], c = rings[k + 1][s * 2 + 1], d = rings[k + 1][s * 2];
        this.quad(a, d, c, b);
      }
    }
  }
  /** Round tube along a polyline with a radius function. */
  tube(pts: number[][], rad: PtFn<number>, sides = 6, capEnd = true, auxFn: ((k: number) => number) | null = null): void {
    const rings: number[][] = [];
    let ux = 0.31, uy = 0.9, uz = 0.3;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], a = pts[max(k - 1, 0)], b = pts[min(k + 1, pts.length - 1)];
      let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
      const tl = hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      let sx = uy * tz - uz * ty, sy = uz * tx - ux * tz, sz = ux * ty - uy * tx;
      const sl = hypot(sx, sy, sz) || 1;
      sx /= sl; sy /= sl; sz /= sl;
      ux = ty * sz - tz * sy; uy = tz * sx - tx * sz; uz = tx * sy - ty * sx;
      const r = at(rad, k), ring: number[] = [];
      for (let s = 0; s < sides; s++) {
        const an = (s / sides) * TAU;
        ring.push(this.v(p[0] + (sx * cos(an) + ux * sin(an)) * r, p[1] + (sy * cos(an) + uy * sin(an)) * r, p[2] + (sz * cos(an) + uz * sin(an)) * r,
          auxFn ? auxFn(k) : min(1, 0.35 + (0.65 * k) / (pts.length - 1))));
      }
      rings.push(ring);
    }
    for (let k = 0; k < rings.length - 1; k++) {
      for (let s = 0; s < sides; s++) {
        const s2 = (s + 1) % sides;
        this.quad(rings[k][s], rings[k][s2], rings[k + 1][s2], rings[k + 1][s]);
      }
    }
    if (capEnd) {
      const e = pts[pts.length - 1], c = this.v(e[0], e[1], e[2], auxFn ? auxFn(pts.length - 1) : 1);
      const r = rings[rings.length - 1];
      for (let s = 0; s < sides; s++) this.tri(r[s], r[(s + 1) % sides], c);
    }
  }
  /** Returns { vb, ib, nv }; normals area-weighted; aux -> normal.w. */
  build(nrmFn?: (x: number, y: number, z: number, nx: number, ny: number, nz: number) => number[]): BuiltMesh {
    const n = this.p.length / 3, P = this.p, I = this.i, N = new Float32Array(n * 3);
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      N[a] += nx; N[a + 1] += ny; N[a + 2] += nz;
      N[b] += nx; N[b + 1] += ny; N[b + 2] += nz;
      N[c] += nx; N[c + 1] += ny; N[c + 2] += nz;
    }
    const vb = new ArrayBuffer(n * 16), f = new Float32Array(vb), s = new Int8Array(vb);
    for (let k = 0; k < n; k++) {
      let nx = N[k * 3], ny = N[k * 3 + 1], nz = N[k * 3 + 2];
      if (nrmFn) {
        const q = nrmFn(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], nx, ny, nz);
        nx = q[0]; ny = q[1]; nz = q[2];
      }
      const l = hypot(nx, ny, nz) || 1;
      f[k * 4] = P[k * 3]; f[k * 4 + 1] = P[k * 3 + 1]; f[k * 4 + 2] = P[k * 3 + 2];
      s[k * 16 + 12] = round((nx / l) * 127); s[k * 16 + 13] = round((ny / l) * 127); s[k * 16 + 14] = round((nz / l) * 127);
      s[k * 16 + 15] = round(clamp(this.aux[k], -1, 1) * 127);
    }
    return { vb, ib: new Uint32Array(I), nv: n };
  }
}

/** Icosphere with shared vertices; fn maps each unit-sphere vertex. */
export function icosphere(sub: number, fn?: (x: number, y: number, z: number) => number[], aux = 1): Mesh {
  const m = new Mesh(), t = (1 + sqrt(5)) / 2;
  const V: number[][] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((v) => {
    const l = hypot(v[0], v[1], v[2]);
    return v.map((c) => c / l);
  });
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < sub; s++) {
    const cache = new Map<number, number>(), F2: number[][] = [];
    const mid = (a: number, b: number): number => {
      const key = a < b ? a * 65536 + b : b * 65536 + a;
      let r = cache.get(key);
      if (r === undefined) {
        const p = [0, 1, 2].map((k) => V[a][k] + V[b][k]);
        const l = hypot(p[0], p[1], p[2]);
        V.push(p.map((c) => c / l));
        r = V.length - 1;
        cache.set(key, r);
      }
      return r;
    };
    for (const [a, b, c] of F) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      F2.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    F = F2;
  }
  for (const v of V) {
    const p = fn ? fn(v[0], v[1], v[2]) : v;
    m.v(p[0], p[1], p[2], aux);
  }
  for (const f of F) m.tri(f[0], f[1], f[2]);
  return m;
}
