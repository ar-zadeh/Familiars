import * as vscode from 'vscode';
import { openPanel, closePanel } from './panel';

/** Shows the Status_Bar_Item and registers the Open_Command. */
export function activate(context: vscode.ExtensionContext): void {
  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
  statusBarItem.text = 'Kiro Familiars';
  statusBarItem.command = 'kiroFamiliars.open';
  statusBarItem.show();

  const openCommand = vscode.commands.registerCommand('kiroFamiliars.open', () => {
    openPanel(context.extensionUri);
  });

  const panelDisposable = new vscode.Disposable(() => closePanel());

  context.subscriptions.push(statusBarItem, openCommand, panelDisposable);
}

/** The subscriptions pushed in activate release everything, so there is nothing to do here. */
export function deactivate(): void {}
