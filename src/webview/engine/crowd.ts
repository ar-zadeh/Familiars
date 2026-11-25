// Characters as small circles on the floor: walkers steer around each other, and a separation
// step pushes apart any two that overlap. Standing and seated figures are fixed obstacles.
// Plain TypeScript: no DOM.

import { slideMove, type NavWorld, type Vec } from './geometry';

/** Radius of a character's circle on the floor: about half the width of the hooded figure as drawn. */
export const BODY_R = 8;
/** How far ahead a walker looks for someone in its way. */
const LOOK = 32;
/** A walker that makes no headway this long walks through others until it is free. */
export const STUCK_SECONDS = 1.1;
export const GHOST_SECONDS = 1.2;

export interface Body {
  id: string;
  /** Live position. The separation step moves it in place. */
  pos: Vec;
  /** Fixed bodies never give way: seated, standing and arriving figures. */
  fixed: boolean;
}

/** Bends a walking direction (a unit vector) away from bodies ahead, always passing on the same hand. */
export function steer(id: string, pos: Vec, dir: Vec, bodies: readonly Body[]): Vec {
  let sx = 0;
  let sy = 0;
  const px = -dir.y;
  const py = dir.x;
  for (const other of bodies) {
    if (other.id === id) continue;
    const vx = other.pos.x - pos.x;
    const vy = other.pos.y - pos.y;
    const d = Math.hypot(vx, vy);
    if (d > LOOK || d < 0.01) continue;
    if (vx * dir.x + vy * dir.y < -BODY_R * 0.5) continue;
    const lateral = vx * px + vy * py;
    const side = Math.abs(lateral) < 2 ? 1 : lateral > 0 ? -1 : 1;
    const weight = 1 - d / LOOK;
    sx += px * side * weight * 1.6;
    sy += py * side * weight * 1.6;
  }
  if (sx === 0 && sy === 0) {
    return dir;
  }
  const x = dir.x + sx;
  const y = dir.y + sy;
  const length = Math.hypot(x, y) || 1;
  return { x: x / length, y: y / length };
}

/** Pushes overlapping bodies apart. Fixed bodies stay put; walls still stop everyone. */
export function separate(bodies: readonly Body[], world: NavWorld): void {
  const min = BODY_R * 2;
  for (let i = 0; i < bodies.length; i += 1) {
    const a = bodies[i];
    for (let j = i + 1; j < bodies.length; j += 1) {
      const b = bodies[j];
      if (a.fixed && b.fixed) continue;
      let dx = b.pos.x - a.pos.x;
      let dy = b.pos.y - a.pos.y;
      const d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d < 0.001) {
        // Exactly stacked: pick a direction from the pair's indices.
        dx = Math.cos(i * 2.4 + j);
        dy = Math.sin(i * 2.4 + j);
      }
      const overlap = min - d;
      const length = Math.hypot(dx, dy);
      const nx = dx / length;
      const ny = dy / length;
      if (a.fixed) {
        shove(b, world, nx * overlap * 0.8, ny * overlap * 0.8);
      } else if (b.fixed) {
        shove(a, world, -nx * overlap * 0.8, -ny * overlap * 0.8);
      } else {
        shove(a, world, -nx * overlap * 0.25, -ny * overlap * 0.25);
        shove(b, world, nx * overlap * 0.25, ny * overlap * 0.25);
      }
    }
  }
}

function shove(body: Body, world: NavWorld, dx: number, dy: number): void {
  const to = slideMove(world, body.pos, dx, dy);
  body.pos.x = to.x;
  body.pos.y = to.y;
}
