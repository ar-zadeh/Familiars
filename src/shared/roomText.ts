// Words for rooms and agents, in the voice of the house. The status colours and priority live in
// status.ts. This file only turns them into short lines. Plain TypeScript: no vscode, no DOM.

import { generateCharacter } from './characterGen';
import { ROOKERY_ID } from './crew';
import { isStillWorking, roomStatus } from './status';
import type { Room, RoomStatus, Session, Snapshot } from './types';

/** The first name of the familiar for a session. */
export function nameOf(sessionId: string): string {
  return generateCharacter(sessionId).firstName;
}

/** The name of the agent behind a session: the working crow for a crew run, else the familiar's first name. */
export function agentName(session: Session): string {
  const crew = session.crew;
  if (crew) {
    return crew.stages[crew.current]?.name ?? crew.crewName;
  }
  return nameOf(session.id);
}

/** The status and token line of the Rookery, from roomStatus over the Rookery sessions. */
export function rookeryLine(snapshot: Snapshot): { status: RoomStatus; line: string } {
  const sessions = sessionsOf(snapshot, ROOKERY_ID);
  const status = roomStatus(sessions);
  const crewName = (session: Session): string => session.crew?.crewName ?? 'The crew';
  switch (status) {
    case 'approval':
      return { status, line: 'needs your nod' };
    case 'question':
      return { status, line: 'has a question' };
    case 'ready': {
      const ready = sessions.filter((session) => roomStatus([session]) === 'ready');
      return { status, line: ready.length === 1 ? `${crewName(ready[0])} is ready` : `${ready.length} are ready` };
    }
    case 'error':
      return { status, line: 'hit a snag' };
    case 'working': {
      const working = sessions.filter((session) => isStillWorking(session.state));
      return { status, line: working.length === 1 ? `${crewName(working[0])} at work` : `${working.length} crews at work` };
    }
    case 'summoning':
      return { status, line: 'summoning\u2026' };
    case 'idle':
      return { status, line: 'quiet' };
  }
}

/** The sessions seated in a room. */
export function sessionsOf(snapshot: Snapshot, roomId: string): Session[] {
  return snapshot.sessions.filter((session) => session.roomId === roomId);
}

/** The status line of a room token: "2 at work", "Ada is ready", "summoning\u2026", or "closed" when its folder is gone. */
export function roomLine(snapshot: Snapshot, room: Room): { status: RoomStatus; line: string } {
  if (room.missing) {
    return { status: 'idle', line: 'closed \u00b7 folder missing' };
  }
  const sessions = sessionsOf(snapshot, room.id);
  const status = roomStatus(sessions);
  switch (status) {
    case 'approval':
      return { status, line: 'needs your nod' };
    case 'ready': {
      const ready = sessions.filter((session) => roomStatus([session]) === 'ready');
      return { status, line: ready.length === 1 ? `${nameOf(ready[0].id)} is ready` : `${ready.length} are ready` };
    }
    case 'question':
      return { status, line: 'has a question' };
    case 'error':
      return { status, line: 'hit a snag' };
    case 'working':
      return { status, line: `${sessions.filter((session) => isStillWorking(session.state)).length} at work` };
    case 'summoning':
      return { status, line: 'summoning\u2026' };
    case 'idle':
      return { status, line: 'quiet' };
  }
}

/** The status pill text of one session. */
export function sessionLabel(status: RoomStatus): string {
  switch (status) {
    case 'approval':
      return 'Needs your nod';
    case 'question':
      return 'Has a question';
    case 'ready':
      return 'Ready for review';
    case 'error':
      return 'Hit a snag';
    case 'working':
      return 'At work';
    case 'summoning':
      return 'Summoning';
    case 'idle':
      return 'Quiet';
  }
}

/** Number of agents that still work, over all rooms. */
export function workingCount(snapshot: Snapshot): number {
  return snapshot.sessions.filter((session) => isStillWorking(session.state)).length;
}

/** Text for a card or the dossier: the backticks that mark code in a status line are dropped. */
export function plainText(text: string): string {
  return text.replace(/`/g, '');
}
