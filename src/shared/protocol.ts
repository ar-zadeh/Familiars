// Typed messages between the webview and the studio core. Both hosts use these unions.
// Plain TypeScript: no vscode, no DOM, no node: imports.

import type { Slot, Snapshot } from './types';

/** Messages the webview sends to the host. The only way the webview asks for a change. */
export type WebviewToHost =
  | { type: 'ready' }
  | { type: 'panel:open' }
  | { type: 'room:pin'; roomId: string; slot: Slot }
  | { type: 'room:create'; name: string }
  | { type: 'note:create'; roomId: string; title?: string; prompt: string; startNow: boolean; overdrive?: boolean }
  | { type: 'note:start'; noteId: string }
  | { type: 'note:delete'; noteId: string }
  | { type: 'note:signoff'; noteId: string }
  | { type: 'demo:add'; roomId: string }
  | { type: 'approval:answer'; sessionId: string; allow: boolean }
  | { type: 'prefs:set'; reducedMotion: boolean }
  | { type: 'minigame:patch'; game: string; patch: Record<string, unknown> };

/** Messages the host sends to the webview. */
export type HostToWebview =
  | { type: 'state:snapshot'; state: Snapshot }
  | { type: 'effect:bell'; roomId: string }
  | { type: 'effect:toast'; text: string };

/** Every type in WebviewToHost. The Record forces this table to list each one. */
const WEBVIEW_MESSAGE_TYPES: Record<WebviewToHost['type'], true> = {
  ready: true,
  'panel:open': true,
  'room:pin': true,
  'room:create': true,
  'note:create': true,
  'note:start': true,
  'note:delete': true,
  'note:signoff': true,
  'demo:add': true,
  'approval:answer': true,
  'prefs:set': true,
  'minigame:patch': true,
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
