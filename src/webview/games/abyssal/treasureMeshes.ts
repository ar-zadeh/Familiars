/*
 * Abyssal Garden, WebGL2 port for Kiro Manor.
 * Derived from Abyssal Garden (https://github.com/Noniv/abyssal-garden),
 * Copyright (c) 2026 Maksymilian Dendura, MIT License. See THIRD_PARTY_NOTICES.md.
 *
 * treasureMeshes.ts (new in the port): the five collectibles, built from code like everything else in the
 * garden (no image or model files). Sizes are in metres, about hand-sized: 0.2-0.3 m across. The origin is the
 * centre of the base, so a treasure rests on whatever is below its origin. Vertex aux (normal.w) tells the
 * treasure shader which part it is shading (pearl vs shell, glass vs metal, coin face vs rim).
 * Order matches ABYSSAL_TREASURE_KINDS: moon pearl, sea-glass lantern, brass key, ghost shell, sigil coin.
 */
import { Mesh, TAU, cos, icosphere, sin, type BuiltMesh } from './math';

/** Lift a mesh so its lowest point sits on y = 0 (it rests on whatever is under its origin), then build it. */
function rest(m: Mesh): BuiltMesh {
  let lo = Infinity;
  for (let k = 1; k < m.p.length; k += 3) lo = Math.min(lo, m.p[k]);
  for (let k = 1; k < m.p.length; k += 3) m.p[k] -= lo;
  return m.build();
}

/** A ring-by-ring surface of revolution around +y; prof = [radius, height] pairs. */
function lathe(m: Mesh, prof: number[][], seg: number, aux: number, ribs = 0, ribAmp = 0): void {
  const rings: number[][] = [];
  for (const [r, h] of prof) {
    const ring: number[] = [];
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * TAU, rl = r * (1 + ribAmp * cos(ribs * a));
      ring.push(m.v(cos(a) * rl, h, sin(a) * rl, aux));
    }
    rings.push(ring);
  }
  for (let k = 0; k < rings.length - 1; k++) {
    for (let s = 0; s < seg; s++) {
      const s2 = (s + 1) % seg;
      m.quad(rings[k][s], rings[k + 1][s], rings[k + 1][s2], rings[k][s2]);
    }
  }
}

/** Moon pearl resting in an open clam (shell aux 0.4 outside / 0.2 lip, pearl aux 1). */
function pearl(): BuiltMesh {
  const m = new Mesh();
  const dish = [[0, 0], [0.04, 0.003], [0.08, 0.012], [0.115, 0.025], [0.14, 0.038], [0.152, 0.048]];
  lathe(m, dish, 28, 0.4, 16, 0.05);
  // upper valve: the lower one mirrored at the rim, hinged open about the back edge
  const n0 = m.p.length / 3;
  lathe(m, dish.map(([r, h]) => [r, 0.096 - h]), 28, 0.4, 16, 0.05);
  const hy = 0.048, hz = -0.15, th = -1.0, ct = cos(th), st = sin(th);
  for (let k = n0; k < m.p.length / 3; k++) {
    const y = m.p[k * 3 + 1] - hy, z = m.p[k * 3 + 2] - hz;
    m.p[k * 3 + 1] = hy + y * ct - z * st;
    m.p[k * 3 + 2] = hz + y * st + z * ct;
  }
  const pr = 0.056;
  const p = icosphere(2, (x, y, z) => [x * pr, y * pr + pr + 0.006, z * pr + 0.018], 1);
  const base = m.p.length / 3;
  for (let k = 0; k < p.p.length / 3; k++) m.v(p.p[k * 3], p.p[k * 3 + 1], p.p[k * 3 + 2], 1);
  for (const i of p.i) m.i.push(base + i);
  return rest(m);
}

/** Sea-glass lantern: metal base, cap and handle (aux 0.2) around a bulb of green glass (aux 1). */
function lantern(): BuiltMesh {
  const m = new Mesh();
  lathe(m, [[0, 0], [0.058, 0], [0.064, 0.01], [0.06, 0.024], [0.046, 0.028]], 20, 0.2);
  lathe(m, [[0.046, 0.026], [0.062, 0.05], [0.072, 0.09], [0.072, 0.13], [0.06, 0.168], [0.04, 0.186]], 20, 1);
  lathe(m, [[0.04, 0.184], [0.054, 0.19], [0.042, 0.212], [0.016, 0.23], [0, 0.236]], 20, 0.2);
  const arc: number[][] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    arc.push([cos(a) * 0.034, 0.232 + sin(a) * 0.04, 0]);
  }
  m.tube(arc, 0.0055, 6, false, () => 0.2);
  return rest(m);
}

/** Brass key lying flat: ring bow, collar, shaft and a two-tooth bit (aux 1). */
function key(): BuiltMesh {
  const m = new Mesh();
  const ring: number[][] = [];
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * TAU;
    ring.push([-0.075 + cos(a) * 0.045, 0.012, sin(a) * 0.045]);
  }
  m.tube(ring, 0.012, 8, false, () => 1);
  const up = (): number[] => [0, 1, 0];
  m.sweep([[-0.03, 0.012, 0], [0.17, 0.012, 0]], 0.018, 0.016, up);
  m.sweep([[-0.034, 0.012, 0], [-0.016, 0.012, 0]], 0.03, 0.022, up);
  m.sweep([[0.128, 0.012, -0.006], [0.128, 0.012, -0.05]], 0.016, 0.014, up);
  m.sweep([[0.158, 0.012, -0.006], [0.158, 0.012, -0.038]], 0.016, 0.014, up);
  return rest(m);
}

/** Ghost shell: a conch lying on its side, a tube wound along a widening helix (aux from apex 0.3 to lip 1). */
function shell(): BuiltMesh {
  const m = new Mesh();
  const N = 64, pts: number[][] = [], rad: number[] = [];
  for (let k = 0; k <= N; k++) {
    const t = k / N, a = t * 3.1 * TAU, R = 0.008 + 0.05 * t;
    pts.push([0.1 - 0.17 * t, 0.06 + R * cos(a), R * sin(a)]);
    rad.push(0.005 + 0.04 * Math.pow(t, 1.4));
  }
  m.tube(pts, (k) => rad[k], 12, false, (k) => 0.3 + 0.7 * (k / N));
  return rest(m);
}

/** Sigil coin: engraved faces (aux 1) and a milled rim (aux 0.5). */
function coin(): BuiltMesh {
  const m = new Mesh();
  const R = 0.064, T = 0.013;
  lathe(m, [[0, T], [R * 0.5, T], [R - 0.003, T]], 32, 1);
  lathe(m, [[R - 0.003, T], [R, T - 0.003], [R, 0.003], [R - 0.003, 0]], 32, 0.5, 48, 0.012);
  lathe(m, [[R - 0.003, 0], [R * 0.5, 0], [0, 0]], 32, 1);
  return rest(m);
}

/** The five treasure meshes in ABYSSAL_TREASURE_KINDS order. */
export function treasureMeshes(): BuiltMesh[] {
  return [pearl(), lantern(), key(), shell(), coin()];
}
