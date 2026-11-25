// A familiar's life on the map: where it stands, how it walks there, and the one-time arrival.
// Plain TypeScript: no DOM, so it can be tested later.

import { generateCharacter, type Character } from '../../shared/characterGen';
import type { Session, SessionState, Slot } from '../../shared/types';
import { distance, type Facing, type RoomLayout, type Vec } from './geometry';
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
  slot: Slot;
  roomId: string;
  state: SessionState;
  /** Place among the room's sessions, in snapshot order. Picks the seat. */
  order: number;
  pos: Vec;
  facing: Facing;
  place: Place;
  planKey: string;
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

export function createActor(session: Session, slot: Slot, layout: RoomLayout, order: number, roomId: string): Actor {
  const place = placeFor(session.state, layout, order);
  const atDoor = startsAtDoor(session.state);
  const start = atDoor ? layout.doorway : place.at;
  const seatedNow = !atDoor && place.kind === 'seat';
  const ghost = session.state === 'spawning' || session.state === 'hood-reveal';
  return {
    id: session.id,
    look: generateCharacter(session.id),
    slot,
    roomId,
    state: session.state,
    order,
    pos: { x: start.x, y: start.y },
    facing: place.facing,
    place,
    planKey: atDoor ? '' : `${place.key}|`,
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
export function syncActor(actor: Actor, session: Session, slot: Slot, layout: RoomLayout, order: number, roomId: string): void {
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

function planRoute(actor: Actor, nav: NavGrid): void {
  const target = actor.place;
  const legs: Leg[] = [];
  let from = actor.pos;
  if (actor.seated > 0.001 && actor.standAt) {
    legs.push({ kind: 'stand', from: actor.pos, to: actor.standAt, t: 0, s0: actor.seated });
    from = actor.standAt;
  }
  const walkTo = target.approach ?? target.at;
  if (distance(from, walkTo) > 1.5) {
    legs.push({ kind: 'walk', path: nav.findPath(from, walkTo) ?? [walkTo] });
    from = walkTo;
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
export function stepActor(actor: Actor, dt: number, nav: NavGrid): boolean {
  actor.clock += dt;
  actor.sinceReveal += dt;

  if (actor.phase === 'ghost') {
    actor.pos = { x: actor.place.at.x, y: actor.place.at.y };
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
    planRoute(actor, nav);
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
        if (leg.path.length === 0) {
          actor.legs.shift();
        }
      } else {
        actor.pos = { x: actor.pos.x + (dx / length) * step, y: actor.pos.y + (dy / length) * step };
        faceToward(actor, dx, dy);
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
