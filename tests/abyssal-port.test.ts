// Pure logic of the Abyssal Garden port (src/webview/games/abyssal/): treasure placement and selection, the
// ported mesh helpers, the quality table and the build's cooperative yielder. No DOM or WebGL is loaded here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABYSSAL_TREASURES_PER_DAY,
  treasureId,
  treasureKind,
} from '../src/shared/abyssal';
import {
  TREASURE_AREAS,
  collectTreasureSites,
  dropToFloor,
  reachable,
  selectTreasures,
  treasurePosAt,
  type SiteWorld,
  type TreasureSite,
} from '../src/webview/games/abyssal/treasures';
import { treasureMeshes } from '../src/webview/games/abyssal/treasureMeshes';
import { Mesh, mulberry32, qAxis, qRot, rnd, rseed, surfaceNets } from '../src/webview/games/abyssal/math';
import { CellStore, SHIP, packLeaves } from '../src/webview/games/abyssal/world';
import { qualityFor } from '../src/webview/games/abyssal/quality';
import { BuildCancelled, NO_YIELD, Yielder } from '../src/webview/games/abyssal/yielder';

/** A flat seabed at y = -40 (rock below), signed distance clamped to ±1 m like the real collision field. */
function flatWorld(extra: Partial<SiteWorld> = {}): SiteWorld {
  return {
    sd: (_x, y) => Math.max(-1, Math.min(1, -40 - y)),
    poses: [[10, -38.7, 7]],
    boulders: [],
    ship: null,
    whale: null,
    ...extra,
  };
}

function syntheticSites(): TreasureSite[] {
  const rnd2 = mulberry32(7);
  const sites: TreasureSite[] = [];
  TREASURE_AREAS.forEach((area, a) => {
    for (let i = 0; i < 12; i++) {
      sites.push({ area, x: a * 40 - 100 + rnd2() * 30, y: -40, z: i * 9 - 50, bob: 0, bobSeed: 0 });
    }
  });
  return sites;
}

test('abyssal: each day places exactly ten treasures with the shared ids and kinds, in every area', () => {
  const sites = syntheticSites();
  const day = '2026-11-23';
  const placed = selectTreasures(day, sites);
  assert.equal(placed.length, ABYSSAL_TREASURES_PER_DAY);
  placed.forEach((t, i) => {
    assert.equal(t.index, i);
    assert.equal(t.id, treasureId(day, i));
    assert.equal(t.kind.id, treasureKind(day, i).id);
    assert.ok(t.kindIndex >= 0 && t.kindIndex < 5);
    assert.ok(t.seed >= 0 && t.seed < 1);
  });
  for (const area of TREASURE_AREAS) {
    assert.ok(placed.some((t) => t.area === area), `area ${area} has a treasure`);
  }
  assert.equal(new Set(placed.map((t) => `${t.x},${t.z}`)).size, placed.length, 'no two on one spot');
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const d = Math.hypot(placed[i].x - placed[j].x, placed[i].y - placed[j].y, placed[i].z - placed[j].z);
      assert.ok(d >= 3.5, `treasures ${i} and ${j} are ${d.toFixed(1)} m apart`);
    }
  }
});

test('abyssal: placement holds all day and across sessions, and moves to new spots the next day', () => {
  const sites = syntheticSites();
  const a = selectTreasures('2026-11-23', sites);
  const b = selectTreasures('2026-11-23', sites.slice());
  assert.deepEqual(a, b);
  const c = selectTreasures('2026-11-24', sites);
  const same = c.filter((t, i) => t.x === a[i].x && t.z === a[i].z).length;
  assert.ok(same < 5, 'a new day mostly re-places them');
  assert.ok(c.every((t) => t.id.startsWith('2026-11-24#')));
});

test('abyssal: a thin world still yields ten treasures by topping up from the areas that have spots', () => {
  const sites = syntheticSites().filter((s) => s.area === 'kelp' || s.area === 'grotto');
  const placed = selectTreasures('2026-12-01', sites);
  assert.equal(placed.length, 10);
  assert.ok(placed.every((t) => t.area === 'kelp' || t.area === 'grotto'));
});

test('abyssal: dropToFloor finds the seabed and reachable() needs open water above', () => {
  const w = flatWorld();
  const y = dropToFloor(w, 0, 0, -6);
  assert.ok(y !== null && Math.abs(y + 40) < 0.02, `floor at ${y}`);
  assert.equal(reachable(w, 0, -39.95, 0), true);
  // a rock ceiling 1.5 m above the floor seals the spot off
  const sealed: SiteWorld = { ...w, sd: (_x, yy) => Math.max(-1, Math.min(1, Math.max(-40 - yy, yy + 38.5))) };
  assert.equal(reachable(sealed, 0, -39.95, 0), false);
  // starting inside rock is refused
  assert.equal(dropToFloor(w, 0, 0, -41), null);
});

test('abyssal: site search finds reachable resting spots outside the rock, in bounds and away from viewpoints', () => {
  const deck: number[] = [];
  for (let x = -16; x <= 16; x += 0.5) for (let z = -3; z <= 3; z += 0.5) deck.push(x, SHIP.sheer(x) - 0.02, z);
  for (let x = -16; x <= 16; x += 0.5) deck.push(x, -SHIP.dp(x) + 0.17, 0);
  const notch: number[] = [];
  for (let y = -1.5; y <= 7.3; y += 0.1) for (let a = 0; a < 6.28; a += 0.5) notch.push(Math.cos(a) * 0.5, y, 0.1 + Math.sin(a) * 0.3);
  const w = flatWorld({
    boulders: [
      { x: 20, y: -15, z: 30, top: 1.4, bob: 0.2, seed: 0.3 },
      { x: -60, y: -18, z: 10, top: 2.1, bob: 0.3, seed: 0.7 },
    ],
    ship: { pos: [59.5, -30, 6], q: qAxis(0, 1, 0, -Math.PI / 2), verts: new Float32Array(deck) },
    whale: { pos: [-5, -41, -4], q: qAxis(0, 1, 0, 1.2), verts: new Float32Array(notch) },
  });
  const sites = collectTreasureSites(w);
  for (const area of TREASURE_AREAS) {
    assert.ok(sites.some((s) => s.area === area), `found spots for ${area}`);
  }
  for (const s of sites) {
    assert.ok(Math.hypot(s.x, s.z) <= 146 && s.y >= -51 && s.y <= -2.5, `${s.area} spot in bounds`);
    assert.ok(w.sd(s.x, s.y + 0.12, s.z) < -0.05, `${s.area} spot is outside the rock`);
    assert.ok(Math.hypot(s.x - 10, s.z - 7) >= 5, 'not on top of the start view');
  }
  // boulder spots ride on the boulder: same bob as the rock beneath them
  const onBoulder = sites.filter((s) => s.area === 'boulders');
  assert.ok(onBoulder.every((s) => s.bob > 0));
  assert.ok(onBoulder.some((s) => Math.abs(s.y - (-15 + 1.4 + 0.05)) < 1e-6));
  // deterministic
  assert.deepEqual(collectTreasureSites(w), sites);
});

test('abyssal: treasurePosAt follows the boulder bob and stays put under reduced motion', () => {
  const [t] = selectTreasures('2026-11-23', [{ area: 'boulders', x: 1, y: -10, z: 2, bob: 0.25, bobSeed: 0.4 }], 1);
  const p = [0, 0, 0];
  treasurePosAt(t, 0, 0, p);
  assert.ok(Math.abs(p[1] - (-10 + Math.sin(0.4 * 40) * 0.25)) < 1e-9);
  treasurePosAt(t, 12.3, 1, p);
  assert.ok(Math.abs(p[1] + 10) <= 0.25 + 0.035 + 1e-9);
  assert.equal(p[0], 1);
  assert.equal(p[2], 2);
});

test('abyssal: the five treasure meshes are hand-sized and rest on their origin', () => {
  const meshes = treasureMeshes();
  assert.equal(meshes.length, 5);
  for (const m of meshes) {
    const f = new Float32Array(m.vb);
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < m.nv; k++) {
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], f[k * 4 + a]);
        hi[a] = Math.max(hi[a], f[k * 4 + a]);
      }
    }
    const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    assert.ok(size > 0.12 && size < 0.4, `size ${size.toFixed(3)} m`);
    assert.ok(Math.abs(lo[1]) < 0.02, `base at ${lo[1].toFixed(3)}`);
    assert.ok(m.ib.length % 3 === 0 && m.ib.every((i) => i < m.nv));
  }
});

test('abyssal: ported surface nets mesh a sphere close to its radius', async () => {
  const n = 24, r = 8, D = new Float32Array(n * n * n);
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) D[x + n * (y + n * z)] = r - Math.hypot(x - 11.5, y - 11.5, z - 11.5);
  const sn = await surfaceNets(D, n, n, n, NO_YIELD);
  assert.ok(sn.nv > 300 && sn.ni % 6 === 0);
  for (let k = 0; k < sn.nv; k++) {
    const d = Math.hypot(sn.pos[k * 3] - 11.5, sn.pos[k * 3 + 1] - 11.5, sn.pos[k * 3 + 2] - 11.5);
    assert.ok(Math.abs(d - r) < 0.6, `vertex ${k} at radius ${d.toFixed(2)}`);
  }
});

test('abyssal: the world random streams and quaternion helpers match the original', () => {
  rseed(1);
  const a = [rnd(), rnd(), rnd()];
  rseed(1);
  assert.deepEqual([rnd(), rnd(), rnd()], a);
  // mulberry32 seeded like the original's first value (20261110 + 7919)
  const m = mulberry32(20261110 + 7919);
  assert.equal(m(), a[0]);
  const q = qAxis(0, 1, 0, Math.PI / 2);
  const v = qRot(q, 1, 0, 0);
  assert.ok(Math.abs(v[0]) < 1e-12 && Math.abs(v[2] + 1) < 1e-12, 'yaw +90 deg takes +x to -z');
  const box = new Mesh();
  box.sweep([[0, 0, 0], [1, 0, 0]], 0.5, 0.5);
  const built = box.build();
  assert.equal(built.vb.byteLength, built.nv * 16);
});

test('abyssal: leaves pack into 36-byte instances, sorted by culling cell, with every 2nd leaf for far LOD', () => {
  const L = new CellStore(4, 12);
  const put = (c: number, y: number, len: number, type: number) => {
    const { b, k } = L.slot(c);
    b.set([c * 10, y, 0, len, 0.1, 0.2, 0.3, 0.4, type, 0.5, 0.25, 1], k);
  };
  put(2, -30, 2, 3);
  put(0, -20, 1, 1);
  put(2, -10, 1, 5);
  put(2, -12, 1, 0);
  const p = packLeaves(L);
  assert.equal(p.n, 4);
  assert.deepEqual(Array.from(p.start), [0, 1, 1, 4, 4]);
  assert.equal(p.data.byteLength, 4 * 36);
  const f = new Float32Array(p.data), u8 = new Uint8Array(p.data);
  assert.equal(f[0], 0); // cell 0 first
  assert.equal(u8[32], 1); // its type
  assert.equal(u8[33], 127); // s1 0.5 -> 127
  assert.equal(p.lo[2], -32);
  assert.equal(p.hi[2], -9);
  const far = packLeaves(L, 2, 1.5);
  assert.deepEqual(Array.from(far.start), [0, 1, 1, 3, 3]);
  assert.ok(Math.abs(new Float32Array(far.data)[6] - 0.45) < 1e-6, 'far leaves are widened');
});

test('abyssal: detail levels follow the original (High full, Medium half the leaves, Low a quarter and no AA)', () => {
  assert.deepEqual(qualityFor('high'), { lv: 0, thin: 1, shadow: 4096, aa: 4, water: 512, rayn: 34 });
  assert.deepEqual(qualityFor('medium'), { lv: 1, thin: 2, shadow: 2048, aa: 4, water: 512, rayn: 34 });
  assert.deepEqual(qualityFor('low'), { lv: 2, thin: 4, shadow: 2048, aa: 1, water: 256, rayn: 12 });
});

test('abyssal: the build yielder hands the thread back and aborts once cancelled', async () => {
  let cancelled = false;
  const y = new Yielder(() => cancelled, 0);
  await y.yield();
  cancelled = true;
  await assert.rejects(() => y.yield(), BuildCancelled);
  await assert.rejects(() => y.frame(), BuildCancelled);
});
