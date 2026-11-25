// The extension host's Adapter for the studio core: workspace state, the first workspace folder,
// the kiroFamiliars settings, the open panel, and timers. Only src/extension imports vscode.

import * as vscode from 'vscode';
import * as path from 'node:path';
import { UserError } from '../shared/studioCore';
import type { Adapter, RunnerHandle } from '../shared/studioCore';
import type { HostToWebview } from '../shared/protocol';
import type { Config, EngineInfo } from '../shared/types';
import { listPersonas, probeKiroCli, startKiroCliRunner } from './kiroCliRunner';

/** The Adapter the extension host gives the core, plus a way to connect the open panel. */
export interface HostAdapter extends Adapter {
  /**
   * Sets where post() sends messages: the open panel's postMessage, or undefined once the
   * panel closes. Messages posted while no panel is attached are dropped.
   */
  attachPanel(post: ((message: HostToWebview) => void) | undefined): void;
}

const CONFIG_SECTION = 'kiroFamiliars';

/** Reads each kiroFamiliars setting. A value of the wrong type is left out, so the core uses its default. */
function readConfig(): Partial<Config> {
  const section = vscode.workspace.getConfiguration(CONFIG_SECTION);
  const text = (key: string): string | undefined => {
    const value = section.get<unknown>(key);
    return typeof value === 'string' ? value : undefined;
  };
  const flag = (key: string): boolean | undefined => {
    const value = section.get<unknown>(key);
    return typeof value === 'boolean' ? value : undefined;
  };
  const mode = section.get<unknown>('defaultMode');
  const slots = section.get<unknown>('maxFocusSlots');
  return {
    kiroCliPath: text('kiroCliPath'),
    defaultMode: mode === 'default' || mode === 'spec' ? mode : undefined,
    trustAllTools: flag('trustAllTools'),
    maxFocusSlots: typeof slots === 'number' ? slots : undefined,
    soundEnabled: flag('soundEnabled'),
    reducedMotion: flag('reducedMotion'),
    approvalGate: flag('approvalGate'),
  };
}

/** The first workspace folder. Throws a UserError when no folder is open. */
function firstWorkspaceFolder(): vscode.WorkspaceFolder {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    throw new UserError('Open a folder to see rooms.');
  }
  return folder;
}

/** Builds the core's Adapter on top of one extension context. */
export function createHostAdapter(context: vscode.ExtensionContext): HostAdapter {
  let panelPost: ((message: HostToWebview) => void) | undefined;

  return {
    post(message: HostToWebview): void {
      panelPost?.(message);
    },

    load(key: string): unknown {
      return context.workspaceState.get<unknown>(key);
    },

    save(key: string, value: unknown): void {
      // workspaceState keeps the value in memory at once. A failed disk write only logs.
      context.workspaceState.update(key, value).then(undefined, (error: unknown) => {
        console.error(`Kiro Familiars could not save ${key}:`, error);
      });
    },

    async listFolders(): Promise<{ rootName: string; folders: string[] }> {
      const root = firstWorkspaceFolder();
      let entries: [string, vscode.FileType][];
      try {
        entries = await vscode.workspace.fs.readDirectory(root.uri);
      } catch {
        throw new UserError('Could not read the workspace folder.');
      }
      const folders = entries
        .filter(([, type]) => (type & vscode.FileType.Directory) !== 0)
        .map(([name]) => name)
        .sort();
      return { rootName: root.name, folders };
    },

    async createFolder(name: string): Promise<void> {
      // The core already cleans room names. This check stops a name that would leave the workspace root.
      if (name === '' || name === '.' || name === '..' || /[\\/]/.test(name)) {
        throw new UserError('That folder name will not work. Try a different name.');
      }
      const root = firstWorkspaceFolder();
      await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(root.uri, name));
    },

    async openFile(relativePath: string): Promise<void> {
      const root = firstWorkspaceFolder();
      const rootPath = path.resolve(root.uri.fsPath);
      const target = path.resolve(rootPath, relativePath);
      // A path that leaves the workspace folder is refused.
      if (target !== rootPath && !target.startsWith(rootPath + path.sep)) {
        throw new UserError('That file is outside the workspace.');
      }
      try {
        await vscode.window.showTextDocument(vscode.Uri.file(target), { preview: true, viewColumn: vscode.ViewColumn.Beside });
      } catch {
        throw new UserError(`Could not open ${relativePath}.`);
      }
    },

    startRunner(session, note, hooks, room): RunnerHandle {
      const config = readConfig();
      return startKiroCliRunner(session, note, hooks, {
        cliPath: config.kiroCliPath?.trim() || 'kiro-cli',
        // kiro-cli runs in the workspace root, where it finds agents, steering and hooks.
        root: firstWorkspaceFolder().uri.fsPath,
        room,
        trustAllTools: config.trustAllTools ?? true,
        notify: (text) => panelPost?.({ type: 'effect:toast', text }),
      });
    },

    probeKiroCli(): Promise<EngineInfo> {
      return probeKiroCli(readConfig().kiroCliPath?.trim() || 'kiro-cli');
    },

    async listPersonas(): Promise<string[]> {
      return listPersonas(firstWorkspaceFolder().uri.fsPath);
    },

    config(): Partial<Config> {
      return readConfig();
    },

    now(): number {
      return Date.now();
    },

    setTimer(fn: () => void, ms: number): () => void {
      const handle = setTimeout(fn, ms);
      return () => clearTimeout(handle);
    },

    attachPanel(post: ((message: HostToWebview) => void) | undefined): void {
      panelPost = post;
    },
  };
}
