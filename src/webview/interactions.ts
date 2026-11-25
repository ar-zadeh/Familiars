// The one place where using a thing in the world is handled. The task board, the dossier, the
// grimoire and the games do not exist yet, so each of them shows a toast. When a panel is built,
// replace its case here with the call that opens it.

import type { Interaction } from './engine/interactables';

export interface InteractionContext {
  toast(text: string): void;
}

export function openInteraction(target: Interaction, ctx: InteractionContext): void {
  switch (target.kind) {
    case 'task-board':
      ctx.toast(`Task board (${target.roomName}) \u2014 coming soon`);
      break;
    case 'agent':
      ctx.toast(`Dossier for ${target.name} \u2014 coming soon`);
      break;
    case 'grimoire':
      ctx.toast('Spec Grimoire \u2014 coming soon');
      break;
    case 'game':
      ctx.toast(`${target.label} \u2014 coming soon`);
      break;
  }
}
