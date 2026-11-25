import * as vscode from 'vscode';
import { openPanel, closePanel } from './panel';
import { createHostAdapter } from './hostAdapter';
import { StudioCore } from '../shared/studioCore';
import { isStillWorking, roomStatus } from '../shared/status';
import type { Snapshot } from '../shared/types';

/** A room in the Demo_Agent picker. */
interface RoomPick extends vscode.QuickPickItem {
  roomId: string;
}

/** "N ready" while any session is done, otherwise "N/M working" with M from maxFocusSlots. */
function statusBarText(snapshot: Snapshot): string {
  const ready = snapshot.sessions.filter((session) => roomStatus([session]) === 'ready').length;
  if (ready > 0) {
    return `${ready} ready`;
  }
  const working = snapshot.sessions.filter((session) => isStillWorking(session.state)).length;
  return `${working}/${snapshot.config.maxFocusSlots} working`;
}

/** Creates the core, shows the Status_Bar_Item, and registers the open and demo commands. */
export function activate(context: vscode.ExtensionContext): void {
  const host = createHostAdapter(context);
  const core = new StudioCore(host);

  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
  statusBarItem.command = 'kiroFamiliars.open';
  statusBarItem.text = statusBarText(core.getSnapshot());
  statusBarItem.show();

  const unsubscribe = core.onChange((snapshot) => {
    statusBarItem.text = statusBarText(snapshot);
  });

  const openCommand = vscode.commands.registerCommand('kiroFamiliars.open', () => {
    openPanel(context.extensionUri, core, host);
  });

  const demoCommand = vscode.commands.registerCommand('kiroFamiliars.demoAgent', async () => {
    // Rooms exist only after the core has read the folders. The start-up 'ready' below reads them.
    const rooms = core.getSnapshot().rooms;
    if (rooms.length === 0) {
      void vscode.window.showInformationMessage('Kiro Familiars has no rooms yet. Open the panel and try again.');
      return;
    }
    const items: RoomPick[] = rooms.map((room) => ({ label: room.name, roomId: room.id }));
    const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Room for the demo agent' });
    if (picked) {
      core.handle({ type: 'demo:add', roomId: picked.roomId });
    }
  });

  // Reads the workspace folders now, so the demo command has rooms. The core ignores a repeat.
  core.handle({ type: 'ready' });

  const panelDisposable = new vscode.Disposable(() => closePanel());

  context.subscriptions.push(
    statusBarItem,
    openCommand,
    demoCommand,
    panelDisposable,
    new vscode.Disposable(unsubscribe),
  );
}

/** The subscriptions pushed in activate release everything, so there is nothing to do here. */
export function deactivate(): void {}
