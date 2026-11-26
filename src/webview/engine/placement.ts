// Where a familiar belongs for each session state, and what it does there. Plain TypeScript, no DOM.
//
//   doorway       spawning, hood-reveal, departing
//   board         walking-to-board, picking-up-note
//   seat          walking-to-desk, thinking, editing, error-recovery, in-review
//   shelf         reading
//   apparatus     running-command
//   behind seat   waiting-approval, waiting-answer, done, celebrating

import type { Session, SessionState } from '../../shared/types';
import type { Facing, RoomLayout, SeatSpec, Vec } from './geometry';

export type PlaceKind = 'doorway' | 'board' | 'seat' | 'shelf' | 'apparatus' | 'behind-seat' | 'standby';

export interface Place {
  kind: PlaceKind;
  /** Where the familiar ends up. For a seat, the seated position. */
  at: Vec;
  /** For a seat: the point to walk to first, behind the chair. */
  approach?: Vec;
  facing: Facing;
  /** Changes when the target changes, so the walker knows to plan a new route. */
  key: string;
}

export type Pose = 'idle' | 'type' | 'think' | 'read' | 'run' | 'pickup' | 'hop' | 'slump' | 'hooded';
export type Carry = 'none' | 'note' | 'lantern-green' | 'lantern-rose' | 'lantern-violet';

/** The seat for a session's place in its room's session order, or null when the table is full. */
export function seatFor(layout: RoomLayout, orderInRoom: number): SeatSpec | null {
  return layout.seats[orderInRoom] ?? null;
}

/** The sessions of a room, in snapshot order. */
export function sessionsInRoom(sessions: readonly Session[], roomId: string): Session[] {
  return sessions.filter((session) => session.roomId === roomId);
}

export function placeFor(state: SessionState, layout: RoomLayout, orderInRoom: number): Place {
  const seat = seatFor(layout, orderInRoom);
  const standby = layout.standby[Math.max(0, orderInRoom - layout.seats.length) % layout.standby.length];
  const key = (kind: PlaceKind): string => `${layout.slot}:${kind}:${orderInRoom}`;

  switch (state) {
    case 'spawning':
    case 'hood-reveal':
    case 'departing':
      return { kind: 'doorway', at: layout.doorway, facing: 'south', key: key('doorway') };
    case 'walking-to-board':
    case 'picking-up-note':
      return { kind: 'board', at: layout.boardStand, facing: 'north', key: key('board') };
    case 'reading':
      return { kind: 'shelf', at: layout.shelfStand, facing: 'north', key: key('shelf') };
    case 'running-command':
      return { kind: 'apparatus', at: layout.apparatusStand, facing: layout.apparatusFacing, key: key('apparatus') };
    case 'waiting-approval':
    case 'waiting-answer':
    case 'done':
    case 'celebrating':
      return seat
        ? { kind: 'behind-seat', at: seat.behind, facing: 'south', key: key('behind-seat') }
        : { kind: 'standby', at: standby, facing: 'south', key: key('standby') };
    case 'walking-to-desk':
    case 'thinking':
    case 'editing':
    case 'error-recovery':
    case 'in-review':
      return seat
        ? { kind: 'seat', at: seat.pos, approach: seat.behind, facing: seat.facing, key: key('seat') }
        : { kind: 'standby', at: standby, facing: 'south', key: key('standby') };
  }
}

/** What the familiar does once it has arrived. */
export function poseFor(state: SessionState): Pose {
  switch (state) {
    case 'editing':
      return 'type';
    case 'thinking':
      return 'think';
    case 'reading':
    case 'in-review':
      return 'read';
    case 'running-command':
      return 'run';
    case 'picking-up-note':
      return 'pickup';
    case 'celebrating':
      return 'hop';
    case 'error-recovery':
      return 'slump';
    case 'departing':
      return 'hooded';
    default:
      return 'idle';
  }
}

/** What the familiar holds, whether it walks or stands. */
export function carryFor(state: SessionState): Carry {
  switch (state) {
    case 'done':
    case 'celebrating':
      return 'lantern-green';
    case 'waiting-approval':
      return 'lantern-rose';
    case 'waiting-answer':
      // A small violet lantern with a "?": the agent asked, and waits for the user.
      return 'lantern-violet';
    case 'picking-up-note':
    case 'walking-to-desk':
      return 'note';
    default:
      return 'none';
  }
}

/** States before the first one that settles. A familiar first seen here starts at the door and walks. */
export function startsAtDoor(state: SessionState): boolean {
  return (
    state === 'spawning' ||
    state === 'hood-reveal' ||
    state === 'walking-to-board' ||
    state === 'picking-up-note'
  );
}

/** How full the agent's context is: the real usage of a kiro-cli run, or a guess from the log and touched files. */
export function contextFill(session: Session): number {
  if (session.contextPercent !== undefined) {
    return Math.min(1, Math.max(0, session.contextPercent / 100));
  }
  return Math.min(1, (session.log.length + session.touched.length * 4) / 60);
}
