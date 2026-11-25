// A familiar's life on the map: where it stands, how it walks there, and the one-time arrival.
// Plain TypeScript: no DOM, so it can be tested later.

import { generateCharacter, type Character } from '../../shared/characterGen';
import { withCostume } from '../../shared/costumes';
import type { Session, SessionState, Slot } from '../../shared/types';
import { distance, type Facing, type RoomLayout, type Vec } from './geometry';
import { GHOST_SECONDS, STUCK_SECONDS, steer, type Body } from './crowd';
import type { NavGrid } from './nav';
import { carryFor, placeFor, poseFor, startsAtDoor, type Carry, type Place, type Pose } from './placement';

export const WALK_SPEED = 62;
/** Seconds the sheet takes to lift. */
export const REVEAL_SECONDS = 1.7;
const SIT_SECONDS = 0.35;
const FADE_SECONDS = 1;
/** The speech tag shows from this long after the reveal starts. */
const INTRO_FROM = 0.7;
const INTRO_FOR = 3;
const NAME_FROM = 0.3;
const NAME_FOR = 4.6;

type Leg =
  | { kind: 'walk'; path: Vec[] }
  | { kind: 'sit'; from: Vec; to: Vec; t: number }
  | { kind: 'stand'; from: Vec; to: Vec; t: number; s0: number };

export type RevealPhase = 'ghost' | 'revealing' | 'revealed';

export interface Actor {
  id: string;
  look: Character;
  /** The persona that costumes the look. Empty for the default agent. */
  persona: string;
  /** True for a reviewer: its name tag says (Rev). */
  reviewer: boolean;
  slot: Slot;
  roomId: string;
  state: SessionState;
  /** Place among the room's sessions, in snapshot order. Picks the seat. */
  order: number;
  pos: Vec;
  /** Where the ghost waits before the hood lifts: just inside the door. */
  ghostAt: Vec;
  facing: Facing;
  place: Place;
  planKey: string;
  /** Where the familiar actually stands at a shared place. Differs from place.at when that spot is taken. */
  spot: Vec | null;
  /** Seconds without headway while walking. */
  stuck: number;
  /** Seconds left in which the familiar passes through others, after being stuck. */
  ghosting: number;
  legs: Leg[];
  walking: boolean;
  arrived: boolean;
  /** 0 standing, 1 seated. */
  seated: number;
  /** Where the chair's back is, to stand up to. */
  standAt: Vec | null;
  phase: RevealPhase;
  /** Seconds since the reveal began. Counts on after the reveal ends. */
  sinceReveal: number;
  /** Set when the reveal begins. The world clears it after bursting sparkles. */
  revealStarted: boolean;
  /** The session is gone: put the hood back on and leave by the door. */
  leaving: boolean;
  /** 1 visible, 0 gone. */
  fade: number;
  clock: number;
}

/** The persona of a session's note, and whether the note is a reviewer's. */
export interface Who {
  persona: string;
  reviewer: boolean;
}

/**
 * rrive makes a familiar whose session is already past its arrival (a chat seen through Kiro's
 * hooks) come in as a ghost at the door, lift its hood and walk to its seat, like any other.
 */
export function createActor(session: Session, slot: Slot, layout: RoomLayout, order: number, roomId: string, who: Who, arrive = false): Actor {
  const place = placeFor(session.state, layout, order);
  const atDoor = startsAtDoor(session.state) || arrive;
  const start = atDoor ? layout.doorway : place.at;
  const seatedNow = !atDoor && place.kind === 'seat';
  const ghost = session.state === 'spawning' || session.state === 'hood-reveal' || arrive;
  return {
    id: session.id,
    look: withCostume(generateCharacter(session.id), who.persona),
    persona: who.persona,
    reviewer: who.reviewer,
    slot,
    roomId,
    state: session.state,
    order,
    pos: { x: start.x, y: start.y },
    ghostAt: { x: layout.doorway.x, y: layout.doorway.y },
    facing: place.facing,
    place,
    planKey: atDoor ? '' : `${place.key}|`,
    spot: null,
    stuck: 0,
    ghosting: 0,
    legs: [],
    walking: false,
    arrived: !atDoor,
    seated: seatedNow ? 1 : 0,
    standAt: seatedNow ? (place.approach ?? null) : null,
    // A session first seen after its arrival has no reveal to play.
    phase: ghost ? 'ghost' : 'revealed',
    sinceReveal: ghost ? 0 : 99,
    revealStarted: false,
    leaving: false,
    fade: 1,
    clock: Math.random() * 10,
  };
}

/** Takes in a new snapshot's view of the session. */
export function syncActor(actor: Actor, session: Session, slot: Slot, layout: RoomLayout, order: number, roomId: string, who: Who): void {
  if (actor.persona !== who.persona) {
    actor.look = withCostume(generateCharacter(session.id), who.persona);
    actor.persona = who.persona;
  }
  actor.reviewer = who.reviewer;
  actor.state = session.state;
  actor.slot = slot;
  actor.order = order;
  actor.roomId = roomId;
  if (actor.leaving) {
    // The session came back before it finished leaving.
    actor.leaving = false;
    actor.fade = 1;
  }
  actor.place = placeFor(session.state, layout, order);
}

/** The session is gone from the snapshot. The actor walks out and fades. */
export function sendOut(actor: Actor, layout: RoomLayout): void {
  if (actor.leaving) {
    return;
  }
  actor.leaving = true;
  actor.place = placeFor('departing', layout, actor.order);
}

/** Small steps beside a shared spot, tried in order, so two familiars never stack. */
const SPOT_OFFSETS: readonly Vec[] = [
  { x: 0, y: 0 },
  { x: 14, y: 0 },
  { x: -14, y: 0 },
  { x: 0, y: 14 },
  { x: 14, y: 14 },
  { x: -14, y: 14 },
  { x: 28, y: 0 },
  { x: -28, y: 0 },
];
const SPOT_GAP = 12;

/** The first spot beside a place that is walkable and not claimed by another familiar. */
function chooseSpot(actor: Actor, nav: NavGrid, others: readonly Actor[]): Vec {
  const at = actor.place.at;
  const shared = actor.place.kind === 'board' || actor.place.kind === 'shelf' || actor.place.kind === 'apparatus' || actor.place.kind === 'standby';
  if (!shared) {
    return at;
  }
  const taken = others
    .filter((o) => o.id !== actor.id && !o.leaving && o.phase !== 'ghost')
    .map((o) => o.spot ?? o.pos);
  for (const offset of SPOT_OFFSETS) {
    const candidate = { x: at.x + offset.x, y: at.y + offset.y };
    const walkable = nav.nearestWalkable(candidate);
    if (!walkable || distance(walkable, candidate) > 2) continue;
    if (taken.every((t) => distance(t, candidate) >= SPOT_GAP)) {
      return candidate;
    }
  }
  return at;
}

function planRoute(actor: Actor, nav: NavGrid, others: readonly Actor[]): void {
  const target = actor.place;
  const legs: Leg[] = [];
  let from = actor.pos;
  actor.spot = chooseSpot(actor, nav, others);
  if (actor.seated > 0.001 && actor.standAt) {
    legs.push({ kind: 'stand', from: actor.pos, to: actor.standAt, t: 0, s0: actor.seated });
    from = actor.standAt;
  }
  const walkTo = target.approach ?? actor.spot;
  if (distance(from, walkTo) > 1.5) {
    const path = nav.findPath(from, walkTo) ?? [walkTo];
    legs.push({ kind: 'walk', path });
    // The route may end a little short of a spot against a wall. Sitting starts from where it ends.
    from = path[path.length - 1];
  }
  if (target.kind === 'seat') {
    legs.push({ kind: 'sit', from, to: target.at, t: 0 });
  }
  actor.legs = legs;
  actor.arrived = false;
}

function faceToward(actor: Actor, dx: number, dy: number): void {
  if (Math.abs(dx) > Math.abs(dy) * 0.8) {
    actor.facing = dx > 0 ? 'east' : 'west';
  } else {
    actor.facing = dy > 0 ? 'south' : 'north';
  }
}

/** Advances one actor by dt seconds. Returns true while the actor should still be kept. */
export function stepActor(actor: Actor, dt: number, nav: NavGrid, bodies: readonly Body[] = [], all: readonly Actor[] = []): boolean {
  actor.clock += dt;
  actor.ghosting = Math.max(0, actor.ghosting - dt);
  actor.sinceReveal += dt;

  if (actor.phase === 'ghost') {
    actor.pos = { x: actor.ghostAt.x, y: actor.ghostAt.y };
    if (actor.state !== 'spawning' && !actor.leaving) {
      actor.phase = 'revealing';
      actor.sinceReveal = 0;
      actor.revealStarted = true;
    }
    return fadeIfLeaving(actor, dt, true);
  }
  if (actor.phase === 'revealing') {
    if (actor.sinceReveal >= REVEAL_SECONDS) {
      actor.phase = 'revealed';
    }
    return true;
  }

  const planKey = `${actor.place.key}|${actor.leaving ? 'out' : ''}`;
  if (planKey !== actor.planKey) {
    actor.planKey = planKey;
    planRoute(actor, nav, all);
  }

  const leg = actor.legs[0];
  actor.walking = false;
  if (leg) {
    if (leg.kind === 'walk') {
      const next = leg.path[0];
      const dx = next.x - actor.pos.x;
      const dy = next.y - actor.pos.y;
      const length = Math.hypot(dx, dy);
      const step = WALK_SPEED * dt;
      actor.walking = true;
      if (length <= step) {
        actor.pos = { x: next.x, y: next.y };
        leg.path.shift();
        actor.stuck = 0;
        if (leg.path.length === 0) {
          actor.legs.shift();
        }
      } else {
        const dir = { x: dx / length, y: dy / length };
        const heading = actor.ghosting > 0 ? dir : steer(actor.id, actor.pos, dir, bodies);
        let moved = nav.slide(actor.pos, heading.x * step, heading.y * step);
        if (moved.x === actor.pos.x && moved.y === actor.pos.y && heading !== dir) {
          moved = nav.slide(actor.pos, dir.x * step, dir.y * step);
        }
        // A walker that makes no headway for a while walks through others until it is free.
        if (Math.hypot(moved.x - actor.pos.x, moved.y - actor.pos.y) < step * 0.3) {
          actor.stuck += dt;
          if (actor.stuck > STUCK_SECONDS) {
            actor.stuck = 0;
            actor.ghosting = GHOST_SECONDS;
            // Walls too: plan again from here, or from the nearest open spot when against a wall.
            const fresh = nav.unstick(moved, leg.path[leg.path.length - 1]);
            moved = fresh.pos;
            leg.path = fresh.path;
          }
        } else {
          actor.stuck = Math.max(0, actor.stuck - dt);
        }
        actor.pos = moved;
        faceToward(actor, heading.x, heading.y);
      }
    } else if (leg.kind === 'sit') {
      leg.t = Math.min(1, leg.t + dt / SIT_SECONDS);
      actor.pos = { x: leg.from.x + (leg.to.x - leg.from.x) * leg.t, y: leg.from.y + (leg.to.y - leg.from.y) * leg.t };
      actor.seated = leg.t;
      actor.standAt = actor.place.approach ?? leg.from;
      actor.facing = actor.place.facing;
      if (leg.t >= 1) {
        actor.legs.shift();
      }
    } else {
      leg.t = Math.min(1, leg.t + dt / SIT_SECONDS);
      actor.pos = { x: leg.from.x + (leg.to.x - leg.from.x) * leg.t, y: leg.from.y + (leg.to.y - leg.from.y) * leg.t };
      actor.seated = leg.s0 * (1 - leg.t);
      if (leg.t >= 1) {
        actor.seated = 0;
        actor.legs.shift();
      }
    }
  }
  if (actor.legs.length === 0) {
    actor.arrived = true;
    actor.facing = actor.place.facing;
  }

  return fadeIfLeaving(actor, dt, false);
}

function fadeIfLeaving(actor: Actor, dt: number, ghost: boolean): boolean {
  const leaving = actor.leaving || actor.state === 'departing';
  if (leaving && (actor.arrived || ghost)) {
    actor.fade = Math.max(0, actor.fade - dt / FADE_SECONDS);
    return !(actor.leaving && actor.fade <= 0);
  }
  return true;
}

/** What the figure does right now. */
export function actorPose(actor: Actor): Pose {
  if (actor.leaving) {
    return 'hooded';
  }
  if (actor.walking) {
    return actor.state === 'departing' ? 'hooded' : 'idle';
  }
  if (!actor.arrived) {
    return 'idle';
  }
  return poseFor(actor.state);
}

export function actorCarry(actor: Actor): Carry {
  return actor.leaving ? 'none' : carryFor(actor.state);
}

/** True while the speech tag should show. */
export function introVisible(actor: Actor): boolean {
  return actor.phase !== 'ghost' && actor.sinceReveal > INTRO_FROM && actor.sinceReveal < INTRO_FROM + INTRO_FOR;
}

export function nameTagVisible(actor: Actor): boolean {
  return actor.phase !== 'ghost' && actor.sinceReveal > NAME_FROM && actor.sinceReveal < NAME_FOR;
}
