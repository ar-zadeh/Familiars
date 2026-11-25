import * as vscode from 'vscode';
import { openPanel, closePanel, focusRoom, isPanelActive } from './panel';
import { FamiliarsView } from './familiarsView';
import { createHostAdapter } from './hostAdapter';
import { stopAllKiroRunners } from './kiroCliRunner';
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

  const view = new FamiliarsView(() => core.getSnapshot());
  const viewRegistration = vscode.window.registerTreeDataProvider('kiroFamiliars.view', view);

  // Cards that exist at start-up have been announced already.
  const announced = new Set<string>(core.getSnapshot().notifications.map((card) => card.id));

  const unsubscribe = core.onChange((snapshot) => {
    statusBarItem.text = statusBarText(snapshot);
    view.refresh();
    for (const card of snapshot.notifications) {
      if (announced.has(card.id)) {
        continue;
      }
      announced.add(card.id);
      // The calling card is already in front of the user when the panel is the active editor.
      if (card.kind !== 'done' || isPanelActive()) {
        continue;
      }
      const room = snapshot.rooms.find((candidate) => candidate.id === card.roomId);
      const where = room ? ` in ${room.name}/` : '';
      void vscode.window.showInformationMessage(`${card.text}${where}`, 'Jump to room').then((choice) => {
        if (choice) {
          void vscode.commands.executeCommand('kiroFamiliars.jumpToRoom', card.roomId);
        }
      });
    }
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

  const jumpCommand = vscode.commands.registerCommand('kiroFamiliars.jumpToRoom', (roomId?: unknown) => {
    if (typeof roomId === 'string') {
      focusRoom(context.extensionUri, core, host, roomId);
    } else {
      openPanel(context.extensionUri, core, host);
    }
  });

  const hooksCommand = vscode.commands.registerCommand('kiroFamiliars.connectHooks', () => {
    void vscode.window.showInformationMessage('Connecting Kiro hooks is coming soon.');
  });

  // Reads the workspace folders now, so the demo command has rooms. The core ignores a repeat.
  core.handle({ type: 'ready' });

  const panelDisposable = new vscode.Disposable(() => closePanel());

  context.subscriptions.push(
    statusBarItem,
    openCommand,
    demoCommand,
    jumpCommand,
    hooksCommand,
    viewRegistration,
    view,
    panelDisposable,
    new vscode.Disposable(stopAllKiroRunners),
    new vscode.Disposable(unsubscribe),
  );
}

/** The subscriptions pushed in activate release everything, so there is nothing to do here. */
export function deactivate(): void {}
