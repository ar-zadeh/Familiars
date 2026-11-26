// Delivers the one-off host messages night:game and night:notes to whichever component asked for them.
// They are never part of the snapshot: a game's text is only sent in answer to night:play.

import type { HostToWebview } from '../../shared/protocol';

export type NightGameMessage = Extract<HostToWebview, { type: 'night:game' }>;
export type NightNotesMessage = Extract<HostToWebview, { type: 'night:notes' }>;

const gameListeners = new Set<(message: NightGameMessage) => void>();
const notesListeners = new Set<(message: NightNotesMessage) => void>();

export function onNightGame(listener: (message: NightGameMessage) => void): () => void {
  gameListeners.add(listener);
  return () => gameListeners.delete(listener);
}

export function onNightNotes(listener: (message: NightNotesMessage) => void): () => void {
  notesListeners.add(listener);
  return () => notesListeners.delete(listener);
}

export function publishNight(message: HostToWebview): void {
  if (message.type === 'night:game') {
    for (const listener of [...gameListeners]) listener(message);
  } else if (message.type === 'night:notes') {
    for (const listener of [...notesListeners]) listener(message);
  }
}