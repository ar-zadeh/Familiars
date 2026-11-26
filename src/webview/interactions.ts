// The one place where using a thing in the world is handled. The task board, the dossier, the
// grimoire and the games open from here.

import { NIGHT_TAB_ID } from '../shared/night/types';
import type { Slot } from '../shared/types';
import type { Interaction } from './engine/interactables';

export interface InteractionContext {
  toast(text: string): void;
  openBoard(roomId: string): void;
  /** Opens the folder picker for the slot of a closed wing. */
  openWing(slot: Slot): void;
  openBook(): void;
  openLedger(): void;
  openTodo(): void;
  openCrews(): void;
  openGame(gameId: string): void;
  openDossier(sessionId: string): void;
}

export function openInteraction(target: Interaction, ctx: InteractionContext): void {
  switch (target.kind) {
    case 'task-board':
      ctx.openBoard(target.roomId);
      break;
    case 'open-wing':
      ctx.openWing(target.slot);
      break;
    case 'agent':
      ctx.openDossier(target.sessionId);
      break;
    case 'grimoire':
      ctx.openBook();
      break;
    case 'ledger':
      ctx.openLedger();
      break;
    case 'todo':
      ctx.openTodo();
      break;
    case 'roster-board':
      ctx.openCrews();
      break;
    case 'game':
      ctx.openGame(target.gameId);
      break;
    case 'parcel':
      ctx.openGame(NIGHT_TAB_ID);
      break;
  }
}