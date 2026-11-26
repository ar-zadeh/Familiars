// Typed messages between the webview and the studio core. Both hosts use these unions.
// Plain TypeScript: no vscode, no DOM, no node: imports.

import type { CrewDraft } from './crew';
import type { NightRole } from './night/types';
import type { GateAction } from './specFlow';
import type { SpecFileKind } from './specModel';
import type { TodoStatus } from './todo';
import type { Ambience, Engine, NoteMode, Slot, Snapshot, SpecType } from './types';

/** Messages the webview sends to the host. The only way the webview asks for a change. */
export type WebviewToHost =
  | { type: 'ready' }
  | { type: 'panel:open' }
  /** Asks the host to check Kiro CLI and the personas again. Sent when the task board opens. */
  | { type: 'engines:refresh' }
  /** Asks the host to scan .kiro/specs again. Sent by the Book's refresh button. */
  | { type: 'specs:refresh' }
  | { type: 'room:pin'; roomId: string; slot: Slot }
  | { type: 'room:pin-folder'; folder: string; slot: Slot }
  | { type: 'room:create'; name: string; /** Absolute folder to create it in. The workspace root when left out. */ parent?: string }
  /** Opens the native folder picker for a slot, then gives the chosen folder to the room in that slot. */
  | { type: 'room:assign'; slot: Slot }
  /** Empties a slot. The room in it must have no agents or notes. */
  | { type: 'room:clear'; slot: Slot }
  /** Opens the native folder picker and answers with a folder:picked message. */
  | { type: 'folder:pick'; purpose: 'new-room-parent' }
  | {
      type: 'note:create';
      roomId: string;
      title?: string;
      prompt: string;
      startNow: boolean;
      overdrive?: boolean;
      engine?: Engine;
      mode?: NoteMode;
      /** For a spec-driven note: what to answer to Kiro's opening questions. Left out, it is 'ask'. */
      specType?: SpecType;
      persona?: string;
      review?: boolean;
      reviewer?: string;
      /** kiro-cli model id. Left out, it is the defaultModel setting. */
      model?: string;
      /** low, medium, high, xhigh or max. Left out, the model uses its own default. */
      effort?: string;
      /** Model of the reviewer. Left out, the reviewer runs on the builder's model. */
      reviewerModel?: string;
      /** Effort of the reviewer, when it has a model of its own. */
      reviewerEffort?: string;
      specLink?: { spec: string; lineIndex: number; title: string };
      /** A to-do item this note comes from. Sign-off ticks it. */
      todoLink?: { id: string };
    }
  | { type: 'note:start'; noteId: string }
  | { type: 'note:delete'; noteId: string }
  | { type: 'note:signoff'; noteId: string }
  | { type: 'demo:add'; roomId: string }
  | { type: 'approval:answer'; sessionId: string; allow: boolean }
  /** Answers the question a session waits on: an option title, or the text the user typed. */
  | { type: 'question:answer'; sessionId: string; text: string }
  /** A gate button of a spec run. text is the revision for 'revise'. */
  | { type: 'gate:choose'; sessionId: string; action: GateAction; text?: string }
  /** "Not a question": the agent's last paragraph was not a question for the user. */
  | { type: 'question:not-a-question'; sessionId: string }
  /** Opens requirements.md, design.md or tasks.md of the spec a run is working on. */
  | { type: 'spec:open-file'; sessionId: string; file: SpecFileKind }
  /** Focuses the Kiro IDE chat input. */
  | { type: 'chat:focus' }
  | { type: 'notification:dismiss'; id: string }
  | { type: 'session:stop'; sessionId: string }
  | { type: 'session:signoff'; sessionId: string }
  | { type: 'session:keep'; sessionId: string }
  /** Removes a failed agent without signing it off. Counts nothing and ticks nothing. */
  | { type: 'session:dismiss'; sessionId: string }
  /** model and effort, when given, replace those of the run for this follow-up and the ones after it. */
  | { type: 'session:followup'; sessionId: string; text: string; model?: string; effort?: string }
  | { type: 'session:handoff'; sessionId: string }
  /** Opens the diff of one file, or of the first changed file when path is left out. */
  | { type: 'review:diff'; sessionId: string; path?: string }
  | { type: 'review:undo'; sessionId: string }
  /** Sends a reviewer's findings back to its builder. indings are indexes into the verdict's list, all of them when left out. */
  | { type: 'review:send-findings'; sessionId: string; findings?: number[] }
  /** The builder's fixes go back to its reviewer. Sent with the builder's session id. */
  | { type: 'review:rereview'; sessionId: string }
  /** Signs off a reviewer and the builder it reviewed. Sent with the reviewer's session id. */
  | { type: 'review:approve-both'; sessionId: string }
  /** Opens an agent's whole report as a markdown document beside the panel. */
  | { type: 'report:open'; sessionId: string }
  /** A path relative to the workspace, or to the room of \sessionId\ when that room is outside the workspace. */
  | { type: 'file:open'; path: string; line?: number; sessionId?: string }
  /** Gives each folder to an empty slot, in order. The webview sends only folders the user ticked. */
  | { type: 'rooms:assign-folders'; folders: string[] }
  /** Gives the folder of a roomless chat to a slot. Without a slot it takes the first empty one. */
  | { type: 'offer:accept'; id: string; slot?: Slot }
  /** Drops an offer, and offers nothing for that folder again until the studio reloads. */
  | { type: 'offer:decline'; id: string }
  /** Stops showing the first-run card in this workspace. */
  | { type: 'onboarding:dismiss' }
  | { type: 'hooks:connect' }
  | { type: 'hooks:remove' }
  | { type: 'prefs:set'; reducedMotion?: boolean; brighterHouse?: boolean; soundEnabled?: boolean; ambience?: Ambience }
  | { type: 'minigame:patch'; game: string; patch: Record<string, unknown> }
  /** Adds seconds of wait time spent in a game while an agent worked. The core keeps at most 30 per message. */
  | { type: 'focus:protect'; seconds: number }
  /** A brewed mug was left by an agent's laptop. Adds a line to its timeline and counts a mug. */
  | { type: 'mug:deliver'; sessionId: string; flavour: string }
  /** Defines a crew, or edits the one named by draft.id. The core normalises and validates the draft. */
  | { type: 'crew:save'; draft: CrewDraft }
  /** Removes a crew. A run in progress finishes. */
  | { type: 'crew:retire'; crewId: string }
  /** Sends one task to a crew. */
  | { type: 'crew:send'; crewId: string; orders: string; engine?: Engine; overdrive?: boolean }
  /** Adds a to-do. With parentId it is a subtask of that task. It goes after afterId (a sibling) when given, and at the end otherwise. */
  | { type: 'todo:add'; title: string; parentId?: string; afterId?: string }
  | { type: 'todo:edit'; id: string; title?: string; notes?: string; optional?: boolean }
  /** Ticking a task ticks its subtasks, and a parent follows its subtasks. */
  | { type: 'todo:status'; id: string; status: TodoStatus }
  /** Removes a to-do. A task takes its subtasks with it. */
  | { type: 'todo:remove'; id: string }
  /** Moves a to-do to an index among its siblings. */
  | { type: 'todo:move'; id: string; toIndex: number }
  /** Tab (indent: true) makes a task a subtask of the task above it. Shift+Tab (false) makes a subtask a task. */
  | { type: 'todo:indent'; id: string; indent: boolean }
  /** Removes the finished top-level tasks. */
  | { type: 'todo:clear-done' }
  /** Adds the tasks of a pasted tasks.md, or replaces the list with them. */
  | { type: 'todo:import'; text: string; replace?: boolean }
  /** Night Workshop. The switch only opens the consent card; the card is the only way on. */
  | { type: 'night:switch'; on: boolean }
  | { type: 'night:settings'; hour?: number; creditCap?: number; models?: Partial<Record<NightRole, string>> }
  | { type: 'night:consent'; accept: boolean }
  | { type: 'night:run-now' }
  /** Asks the host to check a night game and send its text with night:game. */
  | { type: 'night:play'; id: string }
  | { type: 'night:keep'; id: string }
  | { type: 'night:discard'; id: string }
  /** Asks for the notes of a game; the host answers with night:notes. */
  | { type: 'night:notes'; id: string }
  | { type: 'night:card-later'; id: string };

/** Messages the host sends to the webview. */
export type HostToWebview =
  | { type: 'state:snapshot'; state: Snapshot }
  | { type: 'effect:bell'; roomId: string }
  /** A golden note slides from the builder's seat to the reviewer's seat. */
  | { type: 'effect:handoff'; roomId: string; fromSessionId: string; toSessionId: string }
  | { type: 'effect:focus-room'; roomId: string }
  | { type: 'effect:open-dossier'; sessionId: string }
  | { type: 'effect:toast'; text: string }
  /** The folder the user chose in the native picker, for a dialog that asked for one. */
  | { type: 'folder:picked'; purpose: 'new-room-parent'; path: string }
  /** The text of one night game, sent only in answer to night:play, after the host's checks. Never in the snapshot. */
  | { type: 'night:game'; id: string; manifest: string; source: string }
  /** The notes of one night game, for the "Read the crew's notes" view. */
  | { type: 'night:notes'; id: string; morning: string; design: string; report: string; validation: string };

/** Every type in WebviewToHost. The Record forces this table to list each one. */
const WEBVIEW_MESSAGE_TYPES: Record<WebviewToHost['type'], true> = {
  ready: true,
  'panel:open': true,
  'engines:refresh': true,
  'specs:refresh': true,
  'room:pin': true,
  'room:pin-folder': true,
  'room:create': true,
  'room:assign': true,
  'room:clear': true,
  'folder:pick': true,
  'note:create': true,
  'note:start': true,
  'note:delete': true,
  'note:signoff': true,
  'demo:add': true,
  'approval:answer': true,
  'question:answer': true,
  'gate:choose': true,
  'question:not-a-question': true,
  'spec:open-file': true,
  'chat:focus': true,
  'notification:dismiss': true,
  'session:stop': true,
  'session:signoff': true,
  'session:keep': true,
  'session:dismiss': true,
  'session:followup': true,
  'session:handoff': true,
  'review:diff': true,
  'review:undo': true,
  'review:send-findings': true,
  'review:rereview': true,
  'review:approve-both': true,
  'report:open': true,
  'file:open': true,
  'rooms:assign-folders': true,
  'offer:accept': true,
  'offer:decline': true,
  'onboarding:dismiss': true,
  'hooks:connect': true,
  'hooks:remove': true,
  'prefs:set': true,
  'minigame:patch': true,
  'focus:protect': true,
  'mug:deliver': true,
  'crew:save': true,
  'crew:retire': true,
  'crew:send': true,
  'todo:add': true,
  'todo:edit': true,
  'todo:status': true,
  'todo:remove': true,
  'todo:move': true,
  'todo:indent': true,
  'todo:clear-done': true,
  'todo:import': true,
  'night:switch': true,
  'night:settings': true,
  'night:consent': true,
  'night:run-now': true,
  'night:play': true,
  'night:keep': true,
  'night:discard': true,
  'night:notes': true,
  'night:card-later': true,
};

/**
 * True when x is an object whose `type` is a known WebviewToHost type.
 * Unknown types are ignored by the core. Payload fields are not checked here.
 */
export function isWebviewMessage(x: unknown): x is WebviewToHost {
  if (typeof x !== 'object' || x === null) {
    return false;
  }
  const type = (x as { type?: unknown }).type;
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(WEBVIEW_MESSAGE_TYPES, type);
}
