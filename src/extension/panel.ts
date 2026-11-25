import * as vscode from 'vscode';
import { readFileSync } from 'node:fs';
import { createNonce, renderPanelHtml, type PanelHtmlParts } from './panelHtml';
import type { StudioCore } from '../shared/studioCore';
import type { HostAdapter } from './hostAdapter';

/** The open Panel, or undefined when none is open. */
let panel: vscode.WebviewPanel | undefined;
/** True once the webview has sent ready, so it can take effects. */
let webviewReady = false;
/** A room to frame as soon as the webview can. Set by focusRoom. */
let pendingRoomId: string | undefined;

/** True while the Panel is open, visible and the active editor. */
export function isPanelActive(): boolean {
  return panel !== undefined && panel.visible && panel.active;
}

/** Opens the Panel and frames a room in it. The room is framed when the webview is ready. */
export function focusRoom(extensionUri: vscode.Uri, core: StudioCore, host: HostAdapter, roomId: string): void {
  pendingRoomId = roomId;
  openPanel(extensionUri, core, host);
  flushPendingRoom(host);
}

function flushPendingRoom(host: HostAdapter): void {
  if (webviewReady && pendingRoomId !== undefined) {
    host.post({ type: 'effect:focus-room', roomId: pendingRoomId });
    pendingRoomId = undefined;
  }
}

/**
 * Opens the Panel in the editor area, or reveals it when one is already open.
 * While the Panel is open, webview messages go to `core.handle`, and the core's snapshots and
 * effects reach the webview through `host.attachPanel`. The Panel is detached when it closes.
 */
export function openPanel(extensionUri: vscode.Uri, core: StudioCore, host: HostAdapter): void {
  if (panel) {
    panel.reveal();
    return;
  }

  // Read before the Panel exists, so a missing template throws without leaving an empty Panel.
  const template = readFileSync(
    vscode.Uri.joinPath(extensionUri, 'dist', 'webview', 'index.html').fsPath,
    'utf8',
  );

  const created = vscode.window.createWebviewPanel(
    'kiroFamiliars.panel',
    'Kiro Familiars',
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: false,
      localResourceRoots: [
        vscode.Uri.joinPath(extensionUri, 'dist', 'webview'),
        vscode.Uri.joinPath(extensionUri, 'media'),
      ],
    },
  );
  panel = created;
  // Registered before the HTML is set, so the reference clears on close even if a later step throws.
  created.onDidDispose(() => {
    panel = undefined;
    webviewReady = false;
    host.attachPanel(undefined);
  });

  const { webview } = created;
  host.attachPanel((message) => {
    void webview.postMessage(message);
  });
  webview.onDidReceiveMessage((message: unknown) => {
    core.handle(message);
    if (typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'ready') {
      webviewReady = true;
      flushPendingRoom(host);
    }
  });

  const parts: PanelHtmlParts = {
    cspSource: webview.cspSource,
    nonce: createNonce(),
    styleUri: webview
      .asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview', 'bundle.css'))
      .toString(),
    scriptUri: webview
      .asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview', 'bundle.js'))
      .toString(),
  };
  webview.html = renderPanelHtml(template, parts);
}

/** Disposes the open Panel, if there is one. */
export function closePanel(): void {
  panel?.dispose();
}
