// Which crew sounds a change of snapshot calls for. Pure: App plays what this returns.

import type { Session, Snapshot } from '../../shared/types';
import type { SoundName } from '../audio/sounds';

function crewSessions(snapshot: Snapshot): Map<string, Session> {
  const map = new Map<string, Session>();
  for (const session of snapshot.sessions) if (session.crew) map.set(session.id, session);
  return map;
}

/**
 * One 'caw' for each crew session that is new, and one for each stage that goes from waiting to
 * working in a session that was already known. Nothing on the first snapshot (prev is null).
 */
export function crewCues(prev: Snapshot | null, next: Snapshot): SoundName[] {
  if (prev === null) return [];
  const before = crewSessions(prev);
  const cues: SoundName[] = [];
  for (const session of crewSessions(next).values()) {
    const old = before.get(session.id);
    if (!old?.crew) {
      cues.push('caw');
      continue;
    }
    session.crew?.stages.forEach((stage, index) => {
      if (stage.status === 'working' && old.crew?.stages[index]?.status === 'waiting') cues.push('caw');
    });
  }
  return cues;
}
