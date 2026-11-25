// The extension host's Adapter for the studio core: workspace state, the first workspace folder,
// the kiroFamiliars settings, the open panel, and timers. Only src/extension imports vscode.

import * as vscode from 'vscode';
import * as path from 'node:path';
import { promises as fsp } from 'node:fs';
import { UserError } from '../shared/studioCore';
import type { Adapter, RunnerHandle } from '../shared/studioCore';
import type { BridgeEvent } from '../shared/hookEvents';
import type { HostToWebview } from '../shared/protocol';
import type { Config, EngineInfo } from '../shared/types';
import { runtimeFolder } from '../shared/runtimeKey';
import { listPersonas, probeKiroCli, startKiroCliRunner } from './kiroCliRunner';
import * as approvalGate from './approvalGate';
import * as installer from './hooks/installer';
import type { HookRuntime } from './hooks/runtime';
import { ReviewStore } from './reviewStore';
import { VsCodeReviewHost } from './reviewHost';
import reviewerAgent from './agents/semantic_reviewer.json';

/** The Adapter the extension host gives the core, plus a way to connect the open panel and the hook runtime. */
export interface HostAdapter extends Adapter {
  /**
   * Sets where post() sends messages: the open panel's postMessage, or undefined once the
   * panel closes. Messages posted while no panel is attached are dropped.
   */
  attachPanel(post: ((message: HostToWebview) => void) | undefined): void;
  /**
   * Gives the adapter the HookRuntime that connectHooks starts and removeHooks stops. The
   * extension builds the runtime and passes it here. Until this is called, connect and remove
   * only change files.
   */
  setHookRuntime(runtime: HookRuntime | undefined): void;
  /** Delivers one hook event to every subscribed listener. The HookRuntime calls this for each event it reads. */
  emitHookEvent(event: BridgeEvent): void;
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
  let hookRuntime: HookRuntime | undefined;
  const hookListeners = new Set<(event: BridgeEvent) => void>();
  const review = new VsCodeReviewHost(
    new ReviewStore(() => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath, runtimeFolder),
  );
  context.subscriptions.push(review);

  return {
    review,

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

    startRunner(session, note, hooks, room, prepare): RunnerHandle {
      const config = readConfig();
      return startKiroCliRunner(session, note, hooks, {
        cliPath: config.kiroCliPath?.trim() || 'kiro-cli',
        // kiro-cli runs in the workspace root, where it finds agents, steering and hooks.
        root: firstWorkspaceFolder().uri.fsPath,
        room,
        trustAllTools: config.trustAllTools ?? true,
        notify: (text) => panelPost?.({ type: 'effect:toast', text }),
        prepare,
      });
    },

    probeKiroCli(): Promise<EngineInfo> {
      return probeKiroCli(readConfig().kiroCliPath?.trim() || 'kiro-cli');
    },

    async listPersonas(): Promise<string[]> {
      return listPersonas(firstWorkspaceFolder().uri.fsPath);
    },

    async ensureReviewerAgent(): Promise<boolean> {
      if (!vscode.workspace.isTrusted) {
        throw new UserError('Trust this workspace so Kiro Familiars can add the reviewer agent.');
      }
      const dir = path.join(firstWorkspaceFolder().uri.fsPath, '.kiro', 'agents');
      try {
        await fsp.mkdir(dir, { recursive: true });
        // Flag wx: an existing file is never overwritten.
        await fsp.writeFile(path.join(dir, 'semantic_reviewer.json'), `${JSON.stringify(reviewerAgent, null, 2)}\n`, {
          flag: 'wx',
        });
        return true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          return false;
        }
        throw new UserError('Could not write .kiro/agents/semantic_reviewer.json.');
      }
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

    setHookRuntime(runtime: HookRuntime | undefined): void {
      hookRuntime = runtime;
    },

    emitHookEvent(event: BridgeEvent): void {
      // Copy the set first, so a listener that unsubscribes during the call cannot skip another listener.
      for (const listener of [...hookListeners]) {
        try {
          listener(event);
        } catch (error) {
          // One bad listener must not stop the runtime's watcher or the other listeners.
          console.error('Kiro Familiars could not handle a hook event:', error);
        }
      }
    },

    onHookEvent(listener: (event: BridgeEvent) => void): () => void {
      hookListeners.add(listener);
      return () => {
        hookListeners.delete(listener);
      };
    },

    writeDecision(requestId: string, allow: boolean): void {
      try {
        const folder = vscode.workspace.workspaceFolders?.[0];
        if (!folder) {
          throw new Error('No workspace folder is open.');
        }
        approvalGate.writeDecision(folder.uri.fsPath, requestId, allow);
      } catch (error) {
        console.error('Kiro Familiars could not write an approval decision:', error);
        throw new UserError('Could not send your answer to Kiro. Try again.');
      }
    },

    async connectHooks(): Promise<void> {
      const connected = await installer.connectHooks(context.extensionUri);
      // The runtime is started only when connect succeeded, and never twice.
      if (connected && hookRuntime && !hookRuntime.running) {
        hookRuntime.start();
      }
    },

    async removeHooks(): Promise<void> {
      // Remove always stops the runtime and so deletes the heartbeat (Requirement 2.4), even when
      // installer.removeHooks returned false or threw.
      try {
        await installer.removeHooks();
      } finally {
        hookRuntime?.stop();
      }
    },
  };
}
