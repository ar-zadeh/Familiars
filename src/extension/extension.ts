import * as vscode from 'vscode';
import { openPanel, closePanel, focusDossier, focusRoom, isPanelActive, isPanelOpen, onPanelStateChange } from './panel';
import { FamiliarsView } from './familiarsView';
import { createHostAdapter } from './hostAdapter';
import { stopAllKiroRunners } from './kiroCliRunner';
import { ApprovalNotifier } from './approvalGate';
import * as installer from './hooks/installer';
import { HookRuntime } from './hooks/runtime';
import { StudioCore } from '../shared/studioCore';
import { isStillWorking, roomStatus } from '../shared/status';
import type { Snapshot } from '../shared/types';

/** A room in the Demo_Agent picker. */
interface RoomPick extends vscode.QuickPickItem {
  roomId: string;
}

/** The hook runtime of the active extension, so deactivate can stop it. */
let activeRuntime: HookRuntime | undefined;

/** The kiroFamiliars.approvalGate setting. Defaults to on, as package.json says. */
function approvalGateSetting(): boolean {
  return vscode.workspace.getConfiguration('kiroFamiliars').get<boolean>('approvalGate', true);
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
      // A finished agent and a question both wait for the user. An approval has its own toast.
      if ((card.kind !== 'done' && card.kind !== 'question') || isPanelActive()) {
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
      void vscode.window.showInformationMessage('Kiro Familiars has no rooms yet. Open the panel, assign a folder to a room, and try again.');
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

  // Kiro hooks. The runtime writes the heartbeat and reads the event log while the hooks are installed.
  const runtime = new HookRuntime({
    root: () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
    state: () => ({ approvalGate: approvalGateSetting(), panelOpen: isPanelOpen() }),
    deliver: (event) => host.emitHookEvent(event),
  });
  activeRuntime = runtime;
  host.setHookRuntime(runtime);
  if (installer.isInstalled()) {
    // An update of the extension brings a new bridge, so the installed copy is refreshed first.
    installer.refreshBridge(context.extensionUri);
    runtime.start();
  }

  const connectCommand = vscode.commands.registerCommand('kiroFamiliars.connectHooks', async () => {
    await host.connectHooks?.();
  });

  const removeCommand = vscode.commands.registerCommand('kiroFamiliars.removeHooks', async () => {
    await host.removeHooks?.();
  });

  // The heartbeat reports the panel and the setting, so each change is written at once.
  const panelStateSubscription = onPanelStateChange(() => runtime.refresh());
  const settingSubscription = vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('kiroFamiliars.approvalGate')) {
      installer.syncApprovalHook();
      runtime.refresh();
    }
  });

  // An approval request raises a notification. Approve, Deny and Open answer through the core and the panel.
  const notifier = new ApprovalNotifier(
    (sessionId, allow) => core.handle({ type: 'approval:answer', sessionId, allow }),
    (sessionId) => {
      const roomId = core.getSnapshot().sessions.find((session) => session.id === sessionId)?.roomId ?? null;
      focusDossier(context.extensionUri, core, host, roomId, sessionId);
    },
  );
  const unsubscribeNotifier = core.onChange((snapshot) => notifier.update(snapshot));

  // Reads the workspace folders now, so the demo command has rooms. The core ignores a repeat.
  core.handle({ type: 'ready' });

  const panelDisposable = new vscode.Disposable(() => closePanel());

  context.subscriptions.push(
    statusBarItem,
    openCommand,
    demoCommand,
    jumpCommand,
    connectCommand,
    removeCommand,
    panelStateSubscription,
    settingSubscription,
    viewRegistration,
    view,
    panelDisposable,
    new vscode.Disposable(stopAllKiroRunners),
    new vscode.Disposable(unsubscribe),
    new vscode.Disposable(unsubscribeNotifier),
    new vscode.Disposable(() => core.dispose()),
  );
}

/** Stops the hook runtime, which deletes the heartbeat. The subscriptions pushed in activate release the rest. */
export function deactivate(): void {
  activeRuntime?.stop();
  activeRuntime = undefined;
}
