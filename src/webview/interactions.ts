// The one place where using a thing in the world is handled. The task board and the dossier open
// from here. The grimoire and the games do not exist yet, so each of them shows a toast. When one
// is built, replace its case with the call that opens it.

import type { Interaction } from './engine/interactables';

export interface InteractionContext {
  toast(text: string): void;
  openBoard(roomId: string): void;
  openDossier(sessionId: string): void;
}

export function openInteraction(target: Interaction, ctx: InteractionContext): void {
  switch (target.kind) {
    case 'task-board':
      ctx.openBoard(target.roomId);
      break;
    case 'agent':
      ctx.openDossier(target.sessionId);
      break;
    case 'grimoire':
      ctx.toast('Spec Grimoire \u2014 coming soon');
      break;
    case 'game':
      ctx.toast(`${target.label} \u2014 coming soon`);
      break;
  }
}