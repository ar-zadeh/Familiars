// The "Familiars" view in the Activity Bar: three actions, then one line for each room with its
// status. A tree view is the smallest thing that does this, and it needs no webview of its own.

import * as vscode from 'vscode';
import { roomLine } from '../shared/roomText';
import type { RoomStatus, Snapshot } from '../shared/types';

/** Theme colours that stand for the lantern colours. A tree icon can only use theme colours. */
const STATUS_THEME_COLOUR: Record<RoomStatus, string> = {
  approval: 'charts.red',
  question: 'charts.purple',
  ready: 'charts.green',
  error: 'errorForeground',
  working: 'charts.orange',
  summoning: 'charts.purple',
  idle: 'disabledForeground',
};

type Node =
  | { kind: 'action'; label: string; icon: string; command: string }
  | { kind: 'rooms' }
  | { kind: 'room'; roomId: string; label: string; line: string; status: RoomStatus };

export class FamiliarsView implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(private readonly snapshot: () => Snapshot) {}

  refresh(): void {
    this.changed.fire();
  }

  dispose(): void {
    this.changed.dispose();
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === 'action') {
      const item = new vscode.TreeItem(node.label);
      item.iconPath = new vscode.ThemeIcon(node.icon);
      item.command = { command: node.command, title: node.label };
      return item;
    }
    if (node.kind === 'rooms') {
      return new vscode.TreeItem('Rooms', vscode.TreeItemCollapsibleState.Expanded);
    }
    const item = new vscode.TreeItem(`${node.label}/`);
    item.description = node.line;
    item.iconPath = new vscode.ThemeIcon('circle-filled', new vscode.ThemeColor(STATUS_THEME_COLOUR[node.status]));
    item.tooltip = `${node.label}/: ${node.line}`;
    item.command = { command: 'kiroFamiliars.jumpToRoom', title: 'Jump to room', arguments: [node.roomId] };
    return item;
  }

  getChildren(node?: Node): Node[] {
    if (node === undefined) {
      return [
        { kind: 'action', label: 'Open the panel', icon: 'eye', command: 'kiroFamiliars.open' },
        { kind: 'action', label: 'Run a demo agent', icon: 'play', command: 'kiroFamiliars.demoAgent' },
        { kind: 'action', label: 'Connect Kiro hooks', icon: 'plug', command: 'kiroFamiliars.connectHooks' },
        { kind: 'action', label: 'Remove Kiro hooks', icon: 'debug-disconnect', command: 'kiroFamiliars.removeHooks' },
        { kind: 'rooms' },
      ];
    }
    if (node.kind !== 'rooms') {
      return [];
    }
    const snapshot = this.snapshot();
    return [...snapshot.rooms]
      .sort((a, b) => a.slot - b.slot)
      .map((room) => {
        const { status, line } = roomLine(snapshot, room);
        return { kind: 'room', roomId: room.id, label: room.name, line, status };
      });
  }
}
