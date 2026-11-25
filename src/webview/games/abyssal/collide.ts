/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * collide.ts: the collision field and camera collision from source/src/main.js, unchanged in behaviour.
 * Distance to the rock in 1/127 m (> 0 in rock, clamped to ±1 m), kept only in the 4x4x4-voxel bricks near the
 * surface within the camera's reach (~2 MB). CI per brick: 0 all water, 1 all rock, n brick n-2 in CG.
 * New: sd() is also the treasure placement's view of the seabed, and the build yields between brick slices.
 */
import { NX, NY, OX, OY, OZ, VS, clamp, floor, hypot, max, round, sqrt } from './math';
import type { Yielder } from './yielder';

const CO = 52, CN = 102;

export class Collider {
  private constructor(private readonly CI: Uint16Array, private readonly CG: Int8Array) {}

  static async build(D: Float32Array, yl: Yielder): Promise<Collider> {
    const CI = new Uint16Array((CN * CN * NY) / 4);
    let CG = new Int8Array(64 * 65534);
    let n = 0;
    for (let bz = 0; bz < CN; bz++) {
      if (yl.due()) await yl.yield();
      for (let by = 1; by < NY / 4 - 1; by++) {
        for (let bx = 0; bx < CN; bx++) {
          if (hypot(bx - CN / 2 + 0.5, bz - CN / 2 + 0.5) > 52) continue; // more than 156 m out: never reached
          let lo = 127, hi = -127;
          for (let z = 0; z < 4; z++) {
            for (let y = 0; y < 4; y++) {
              for (let x = 0; x < 4; x++) {
                const i = CO + bx * 4 + x + NX * (by * 4 + y + NY * (CO + bz * 4 + z)), gz = D[i + NX * NY] - D[i - NX * NY];
                const gx = D[i + 1] - D[i - 1], g = D[i + NX] - D[i - NX], l = sqrt(gx * gx + g * g + gz * gz) / 1.5;
                const q = round(clamp(D[i] / max(l, 0.05), -1, 1) * 127);
                CG[n * 64 + x + 4 * y + 16 * z] = q;
                if (q < lo) lo = q;
                if (q > hi) hi = q;
              }
            }
          }
          CI[bx + CN * (by + (NY / 4) * bz)] = lo === hi && lo * lo === 16129 ? +(lo > 0) : (n++, n + 1);
        }
      }
    }
    CG = CG.slice(0, n * 64);
    return new Collider(CI, CG);
  }

  private cv(x: number, y: number, z: number): number {
    const b = this.CI[(x >> 2) + CN * ((y >> 2) + (NY / 4) * (z >> 2))];
    return b > 1 ? this.CG[b * 64 - 128 + (x & 3) + 4 * (y & 3) + 16 * (z & 3)] : b * 254 - 127;
  }

  /** Signed distance to rock in metres (> 0 inside rock, about ±1 m at most), trilinear. Safe anywhere. */
  sd(px: number, py: number, pz: number): number {
    let x = (px - OX) / VS - CO, y = (py - OY) / VS, z = (pz - OZ) / VS - CO;
    x = clamp(x, 0, CN * 4 - 1.001);
    y = clamp(y, 0, NY - 1.001);
    z = clamp(z, 0, CN * 4 - 1.001);
    const ix = x | 0, iy = y | 0, iz = z | 0, u = x - ix, v = y - iy;
    const a = this.cv(ix, iy, iz), b = this.cv(ix, iy + 1, iz), c = this.cv(ix, iy, iz + 1), d = this.cv(ix, iy + 1, iz + 1);
    const p = a + (this.cv(ix + 1, iy, iz) - a) * u, q = b + (this.cv(ix + 1, iy + 1, iz) - b) * u;
    const r = c + (this.cv(ix + 1, iy, iz + 1) - c) * u, s = d + (this.cv(ix + 1, iy + 1, iz + 1) - d) * u;
    const e = p + (q - p) * v;
    return (e + (r + (s - r) * v - e) * (z - iz)) / 127;
  }
}

/** Camera collision radius. */
export const CR = 0.5;
// the camera, then ±0.375 m on each axis for the gradient
const CE = new Float64Array([0, 0, 0, 0.375, 0, 0, -0.375, 0, 0, 0, 0.375, 0, 0, -0.375, 0, 0, 0, 0.375, 0, 0, -0.375]);
const CS = new Float64Array(7);

/**
 * Moves pos by move in steps shorter than the camera radius (so it can't pass through thin rock), pushing it
 * back out after each step and dropping velocity into the rock, so it slides along. pos and vel are xyz.
 */
export function collide(col: Collider, pos: Float64Array, vel: Float64Array, mx: number, my: number, mz: number): void {
  const n = floor(sqrt(mx * mx + my * my + mz * mz) / 0.4) + 1;
  for (let i = 0; i < n; i++) {
    pos[0] += mx / n;
    pos[1] += my / n;
    pos[2] += mz / n;
    for (let k = 0; k < 2; k++) {
      CS[0] = col.sd(pos[0], pos[1], pos[2]);
      const s = CS[0] + CR;
      if (s <= 0) break;
      for (let j = 1; j < 7; j++) CS[j] = col.sd(pos[0] + CE[j * 3], pos[1] + CE[j * 3 + 1], pos[2] + CE[j * 3 + 2]);
      let gx = CS[1] - CS[2], gy = CS[3] - CS[4], gz = CS[5] - CS[6];
      const l = sqrt(gx * gx + gy * gy + gz * gz);
      if (l < 0.075) break; // flat: deep in rock
      gx /= l; gy /= l; gz /= l;
      const vn = vel[0] * gx + vel[1] * gy + vel[2] * gz;
      pos[0] -= gx * s;
      pos[1] -= gy * s;
      pos[2] -= gz * s;
      if (vn > 0) {
        vel[0] -= gx * vn;
        vel[1] -= gy * vn;
        vel[2] -= gz * vn;
      }
    }
  }
}
