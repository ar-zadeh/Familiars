// Webview side of the message channel.
// Inside VS Code, messages go out through acquireVsCodeApi(). In the browser preview there is no
// such API, so messages go through window.postMessage to the same window, where the preview host listens.
// Host messages always arrive as window 'message' events in both cases.
// Plain DOM code: no vscode import, no node: imports.

import type { HostToWebview, WebviewToHost } from '../shared/protocol';

interface VsCodeApi {
  postMessage(message: unknown): void;
}

/** Every type in HostToWebview. The Record forces this table to list each one. */
const HOST_MESSAGE_TYPES: Record<HostToWebview['type'], true> = {
  'state:snapshot': true,
  'effect:bell': true,
  'effect:handoff': true,
  'effect:focus-room': true,
  'effect:open-dossier': true,
  'effect:toast': true,
  'folder:picked': true,
  'night:game': true,
  'night:notes': true,
};

function isHostMessage(x: unknown): x is HostToWebview {
  if (typeof x !== 'object' || x === null) {
    return false;
  }
  const type = (x as { type?: unknown }).type;
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(HOST_MESSAGE_TYPES, type);
}

// The window of the open night game's frame. A message from it is never read as a host message: outside the
// preview this listener does not check where a message came from, so a game could otherwise post a fake
// state:snapshot to its parent.
let sealedWindow: Window | null = null;

/** Registers the Game_Frame's window (or null when it closes). */
export function registerSealedWindow(win: Window | null): void {
  sealedWindow = win;
}

// acquireVsCodeApi may be called only once per webview, so the result is cached.
// undefined means not yet looked up; null means there is no VS Code API (browser preview).
let vscodeApi: VsCodeApi | null | undefined;

function getVsCodeApi(): VsCodeApi | null {
  if (vscodeApi === undefined) {
    const acquire = (globalThis as { acquireVsCodeApi?: () => VsCodeApi }).acquireVsCodeApi;
    vscodeApi = typeof acquire === 'function' ? acquire() : null;
  }
  return vscodeApi;
}

/** Sends a typed message to the host. */
export function send(message: WebviewToHost): void {
  const api = getVsCodeApi();
  if (api) {
    api.postMessage(message);
    return;
  }
  window.postMessage(message, window.location.origin);
}

/**
 * Calls listener for each host message. Returns a function that removes the listener.
 * In the preview, only messages posted by this same window are accepted.
 */
export function onMessage(listener: (message: HostToWebview) => void): () => void {
  const inPreview = getVsCodeApi() === null;
  const handle = (event: MessageEvent): void => {
    if (sealedWindow !== null && event.source === sealedWindow) {
      return;
    }
    if (inPreview && event.source !== window) {
      return;
    }
    if (isHostMessage(event.data)) {
      listener(event.data);
    }
  };
  window.addEventListener('message', handle);
  return () => window.removeEventListener('message', handle);
}
