// The extension host's Adapter for the studio core: workspace state, the first workspace folder,
// the kiroFamiliars settings, the open panel, and timers. Only src/extension imports vscode.

import * as vscode from 'vscode';
import * as path from 'node:path';
import { promises as fsp, readdirSync, readFileSync } from 'node:fs';
import { UserError } from '../shared/studioCore';
import type { Adapter, RunnerHandle } from '../shared/studioCore';
import type { BridgeEvent } from '../shared/hookEvents';
import type { HostToWebview } from '../shared/protocol';
import type { Config, EngineInfo, ModelInfo } from '../shared/types';
import type { SpecSourceFiles } from '../shared/specModel';
import { runtimeFolder } from '../shared/runtimeKey';
import { findRuntime } from '../shared/runtimeLookup';
import { isInsidePath, normalizePath } from '../shared/rooms';
import { MAX_FILE_BYTES } from './baseline';
import type { MemberRunHandle, MemberRunHooks, MemberRunRequest } from '../shared/crewRun';
import { createNightHost } from './night/nightHost';
import { listModels, listPersonas, probeKiroCli, startKiroCliRunner, startKiroMemberRun } from './kiroCliRunner';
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
    brighterHouse: flag('brighterHouse'),
    approvalGate: flag('approvalGate'),
    demoAsksPermission: flag('demoAsksPermission'),
    defaultModel: text('defaultModel'),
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

/** Throws a UserError in Restricted Mode, for the things that run kiro-cli or write to the workspace. */
function requireTrust(what: string): void {
  if (!vscode.workspace.isTrusted) {
    throw new UserError(`Trust this workspace to ${what}. Restricted Mode only lets Kiro Familiars look around and run demo agents.`);
  }
}

/** The text and last-modified time of one spec file. */
interface SpecText {
  text: string;
  mtime: number;
}

/**
 * Reads one spec file as UTF-8. Returns undefined when the file is over 1 MB, cannot be read, or is
 * not valid UTF-8, so the scanner treats it as missing. A byte order mark stays in the text, so a
 * write-back keeps it.
 */
async function readSpecText(uri: vscode.Uri): Promise<SpecText | undefined> {
  try {
    // Check the size before reading, so a large file is never loaded.
    const stat = await vscode.workspace.fs.stat(uri);
    if (stat.size > MAX_FILE_BYTES) {
      return undefined;
    }
    const bytes = await vscode.workspace.fs.readFile(uri);
    if (bytes.byteLength > MAX_FILE_BYTES) {
      return undefined;
    }
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    return { text, mtime: stat.mtime };
  } catch {
    return undefined;
  }
}

/**
 * The files of a folder, keyed by lower-cased name, so a spec file matches case-insensitively.
 * When two names differ only by case, the first in name order is used. A folder that cannot be
 * read gives an empty map.
 */
async function specFileNames(dir: vscode.Uri): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  let entries: [string, vscode.FileType][];
  try {
    entries = await vscode.workspace.fs.readDirectory(dir);
  } catch {
    return names;
  }
  const files = entries
    .filter(([, type]) => (type & vscode.FileType.File) !== 0)
    .map(([name]) => name)
    .sort();
  for (const name of files) {
    const key = name.toLowerCase();
    if (!names.has(key)) {
      names.set(key, name);
    }
  }
  return names;
}

/**
 * Reads one spec folder. requirements.md is replaced by bugfix.md when bugfix.md can be read. A
 * spec file that is missing, too large or unreadable is left out, and the rest still load.
 */
async function readSpecFolder(dir: vscode.Uri, folder: string): Promise<SpecSourceFiles> {
  const names = await specFileNames(dir);
  const read = (wanted: string): Promise<SpecText | undefined> => {
    const name = names.get(wanted);
    return name === undefined ? Promise.resolve(undefined) : readSpecText(vscode.Uri.joinPath(dir, name));
  };
  const [bugfix, requirements, design, tasks, config] = await Promise.all([
    read('bugfix.md'),
    read('requirements.md'),
    read('design.md'),
    read('tasks.md'),
    read('.config.kiro'),
  ]);
  const requirementsSource = bugfix ?? requirements;
  const mtimes: NonNullable<SpecSourceFiles['mtimes']> = {};
  if (requirementsSource !== undefined) {
    mtimes.requirements = requirementsSource.mtime;
  }
  if (design !== undefined) {
    mtimes.design = design.mtime;
  }
  if (tasks !== undefined) {
    mtimes.tasks = tasks.mtime;
  }
  const source: SpecSourceFiles = { folder, isBugfix: bugfix !== undefined, mtimes };
  if (requirementsSource !== undefined) {
    source.requirements = requirementsSource.text;
  }
  if (design !== undefined) {
    source.design = design.text;
  }
  if (tasks !== undefined) {
    source.tasks = tasks.text;
  }
  if (config !== undefined) {
    source.configText = config.text;
  }
  return source;
}

/** Every folder directly under `.kiro/specs/` of the first workspace folder. Empty when there is none. */
async function listSpecSources(): Promise<SpecSourceFiles[]> {
  const root = vscode.workspace.workspaceFolders?.[0];
  if (!root) {
    return [];
  }
  const specsDir = vscode.Uri.joinPath(root.uri, '.kiro', 'specs');
  let entries: [string, vscode.FileType][];
  try {
    entries = await vscode.workspace.fs.readDirectory(specsDir);
  } catch {
    // No .kiro/specs folder means no specs.
    return [];
  }
  const folders = entries
    .filter(([, type]) => (type & vscode.FileType.Directory) !== 0)
    .map(([name]) => name)
    .sort();
  return Promise.all(folders.map((folder) => readSpecFolder(vscode.Uri.joinPath(specsDir, folder), folder)));
}

/** True when a folder exists at `folder`. */
async function isFolder(folder: string): Promise<boolean> {
  try {
    return (await fsp.stat(folder)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Checks whether hook events from a chat in an outside room folder will reach this window.
 * Uses the bridge's own lookup, so the answer is what the bridge will find. Returns a sentence
 * about what will not work, or undefined when all is well.
 */
function hookLinkWarning(folder: string, hooksRunning: boolean): { text: string; offerHooks: boolean } | undefined {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    return undefined;
  }
  if (!hooksRunning) {
    // Nothing watches in this workspace either, so the folder is no worse off.
    return undefined;
  }
  const found = findRuntime(folder);
  if (found === undefined || !found.outside || runtimeFolder(workspace) !== found.folder) {
    return {
      text: `Kiro chats opened in that folder will not reach this window: the hook bridge could not find its heartbeat from ${folder}.`,
      offerHooks: false,
    };
  }
  if (!hasBridgeHooks(folder)) {
    return {
      text: `Kiro reads hooks from the folder a chat is opened in, and ${path.basename(folder) || folder} has no Kiro Familiars hooks, so Kiro chats there will not show up. kiro-cli runs from this room work.`,
      offerHooks: true,
    };
  }
  return undefined;
}

/** True when a hook file in the folder's .kiro/hooks runs the Kiro Familiars bridge. */
function hasBridgeHooks(folder: string): boolean {
  const dir = path.join(folder, '.kiro', 'hooks');
  try {
    return readdirSync(dir)
      .filter((file) => file.toLowerCase().endsWith('.json'))
      .some((file) => readFileSync(path.join(dir, file), 'utf8').includes('hook-bridge'));
  } catch {
    return false;
  }
}

/** A spec folder name that cannot leave `.kiro/specs/`. */
function isSingleFolderName(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name);
}

/** Builds the core's Adapter on top of one extension context. */
export function createHostAdapter(context: vscode.ExtensionContext): HostAdapter {
  let panelPost: ((message: HostToWebview) => void) | undefined;
  let hookRuntime: HookRuntime | undefined;
  const hookListeners = new Set<(event: BridgeEvent) => void>();
  /** The room folders outside the workspace, with '/' separators. The only places outside the workspace that openFile may open. */
  let outsideFolders: string[] = [];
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

    loadGlobal(key: string): unknown {
      return context.globalState.get<unknown>(key);
    },

    saveGlobal(key: string, value: unknown): void {
      context.globalState.update(key, value).then(undefined, (error: unknown) => {
        console.error(`Kiro Familiars could not save ${key}:`, error);
      });
    },

    night: createNightHost(context, { kiroCliPath: () => readConfig().kiroCliPath?.trim() || 'kiro-cli' }),

    save(key: string, value: unknown): void {
      // workspaceState keeps the value in memory at once. A failed disk write only logs.
      context.workspaceState.update(key, value).then(undefined, (error: unknown) => {
        console.error(`Kiro Familiars could not save ${key}:`, error);
      });
    },

    async listFolders(): Promise<{ rootName: string; rootPath: string; folders: string[] }> {
      const root = vscode.workspace.workspaceFolders?.[0];
      if (!root) {
        // With no folder open, every room is one the user assigns.
        return { rootName: '', rootPath: '', folders: [] };
      }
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
      return { rootName: root.name, rootPath: root.uri.fsPath, folders };
    },

    async createFolder(folderPath: string): Promise<void> {
      requireTrust('create folders');
      // The core already cleans room names. This check stops a name that would leave its parent.
      const name = path.basename(folderPath);
      if (name === '' || name === '.' || name === '..' || path.resolve(folderPath) !== path.resolve(path.dirname(folderPath), name)) {
        throw new UserError('That folder name will not work. Try a different name.');
      }
      if (!(await isFolder(path.dirname(folderPath)))) {
        throw new UserError('The folder to create it in does not exist.');
      }
      try {
        await fsp.mkdir(folderPath, { recursive: false });
      } catch (error) {
        // A folder that is already there simply becomes the room.
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !(await isFolder(folderPath))) {
          throw new UserError(`Could not create ${name}.`);
        }
      }
    },

    async pickFolder(options: { title: string; defaultPath?: string }): Promise<string | undefined> {
      const picked = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        canSelectMany: false,
        title: options.title,
        openLabel: 'Choose folder',
        defaultUri: options.defaultPath === undefined ? undefined : vscode.Uri.file(options.defaultPath),
      });
      return picked?.[0]?.fsPath;
    },

    async foldersExist(paths: string[]): Promise<boolean[]> {
      return Promise.all(paths.map((folder) => isFolder(folder)));
    },

    syncRoomFolders(outside: string[]): void {
      outsideFolders = outside.map((folder) => normalizePath(folder));
      hookRuntime?.setAliases(outsideFolders.map((folder) => path.resolve(folder)));
    },

    async checkHookLink(folder: string): Promise<string | undefined> {
      const resolved = path.resolve(folder);
      const warning = hookLinkWarning(resolved, hookRuntime?.running === true);
      if (warning === undefined) {
        return undefined;
      }
      if (warning.offerHooks) {
        // A button installs the same hooks in that folder. The notification replaces the toast text.
        void vscode.window
          .showInformationMessage(warning.text, 'Connect hooks there too')
          .then((choice) => (choice ? installer.connectHooks(context.extensionUri, resolved) : undefined));
        return undefined;
      }
      return warning.text;
    },

    async openFile(relativePath: string, line?: number): Promise<void> {
      // With no folder open, only an absolute path inside an assigned room can be opened.
      const workspace = vscode.workspace.workspaceFolders?.[0];
      const rootPath = workspace ? path.resolve(workspace.uri.fsPath) : undefined;
      if (rootPath === undefined && !path.isAbsolute(relativePath)) {
        throw new UserError('Open a folder, or assign a room, to open files.');
      }
      const target = rootPath === undefined ? path.resolve(relativePath) : path.resolve(rootPath, relativePath);
      // A path that leaves the workspace folder is refused, unless it is inside a room folder the user assigned.
      const inRoom = outsideFolders.some((folder) => isInsidePath(folder, target));
      if (!inRoom && (rootPath === undefined || (target !== rootPath && !target.startsWith(rootPath + path.sep)))) {
        throw new UserError('That file is outside the workspace.');
      }
      // A zero-based line puts the cursor at column 0 of that line. Any other value is ignored.
      const selection =
        line !== undefined && Number.isSafeInteger(line) && line >= 0 ? new vscode.Range(line, 0, line, 0) : undefined;
      try {
        await vscode.window.showTextDocument(vscode.Uri.file(target), {
          preview: true,
          viewColumn: vscode.ViewColumn.Beside,
          selection,
        });
      } catch {
        throw new UserError(`Could not open ${relativePath}.`);
      }
    },

    async openReport(title: string, text: string): Promise<void> {
      // An untitled markdown document: nothing is written to the workspace or to disk.
      try {
        const doc = await vscode.workspace.openTextDocument({ language: 'markdown', content: `# ${title}\n\n${text}\n` });
        await vscode.window.showTextDocument(doc, { preview: true, viewColumn: vscode.ViewColumn.Beside });
      } catch {
        throw new UserError('Could not open the report.');
      }
    },

    async listSpecs(): Promise<SpecSourceFiles[]> {
      return listSpecSources();
    },

    onSpecsChanged(listener: () => void): () => void {
      const root = vscode.workspace.workspaceFolders?.[0];
      if (!root) {
        return () => undefined;
      }
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root, '.kiro/specs/**'));
      // The listener takes no payload: the core rescans everything after each ping.
      const subscriptions = [
        watcher.onDidCreate(() => listener()),
        watcher.onDidChange(() => listener()),
        watcher.onDidDelete(() => listener()),
      ];
      return () => {
        for (const subscription of subscriptions) {
          subscription.dispose();
        }
        watcher.dispose();
      };
    },

    async writeTasksFile(folder: string, text: string): Promise<void> {
      requireTrust('tick tasks.md');
      const failure = new UserError(`Could not write tasks.md in ${folder}.`);
      // The folder must be one name under .kiro/specs/, so the write cannot leave it.
      if (!isSingleFolderName(folder)) {
        throw failure;
      }
      const root = vscode.workspace.workspaceFolders?.[0];
      if (!root) {
        throw failure;
      }
      try {
        const file = vscode.Uri.joinPath(root.uri, '.kiro', 'specs', folder, 'tasks.md');
        await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(text));
      } catch (error) {
        console.error(`Kiro Familiars could not write tasks.md in ${folder}:`, error);
        throw failure;
      }
    },

    startRunner(session, note, hooks, room, prepare): RunnerHandle {
      requireTrust('launch kiro-cli');
      const config = readConfig();
      return startKiroCliRunner(session, note, hooks, {
        cliPath: config.kiroCliPath?.trim() || 'kiro-cli',
        // kiro-cli runs in the workspace root, where it finds agents, steering and hooks. A room
        // outside the workspace is its own working folder.
        root: room.external ? path.resolve(room.path) : firstWorkspaceFolder().uri.fsPath,
        room,
        trustAllTools: config.trustAllTools ?? true,
        approvalGate: config.approvalGate ?? true,
        notify: (text) => panelPost?.({ type: 'effect:toast', text }),
        prepare,
      });
    },

    startMemberRun(req: MemberRunRequest, hooks: MemberRunHooks): MemberRunHandle {
      requireTrust('launch kiro-cli');
      const config = readConfig();
      return startKiroMemberRun(req, hooks, {
        cliPath: config.kiroCliPath?.trim() || 'kiro-cli',
        // Same launch rule as startRunner: the workspace root for the whole workspace and for a
        // folder inside it, the folder itself when it is outside the workspace.
        cwd:
          req.scope.kind === 'folder' && !req.scope.inWorkspace
            ? path.resolve(req.scope.path)
            : firstWorkspaceFolder().uri.fsPath,
        trustAllTools: config.trustAllTools ?? true,
        approvalGate: config.approvalGate ?? true,
        notify: (text) => panelPost?.({ type: 'effect:toast', text }),
      });
    },

    async focusKiroChat(): Promise<void> {
      try {
        // The command of the Kiro agent extension that puts the cursor in the chat input.
        await vscode.commands.executeCommand('kiroAgent.focusChatInput');
      } catch {
        throw new UserError('Open the Kiro chat panel to answer.');
      }
    },

    hooksOutdated(): boolean {
      return hookRuntime?.running === true && !installer.isQuestionHookInstalled();
    },

    probeKiroCli(): Promise<EngineInfo> {
      return probeKiroCli(readConfig().kiroCliPath?.trim() || 'kiro-cli');
    },

    listModels(): Promise<ModelInfo[]> {
      return listModels(readConfig().kiroCliPath?.trim() || 'kiro-cli');
    },

    hooksConnected(): boolean {
      return hookRuntime?.running === true;
    },

    async listPersonas(folder?: string): Promise<string[]> {
      // kiro-cli reads .kiro/agents from the folder it runs in: an outside room's own folder, else the workspace root.
      if (folder !== undefined) {
        return listPersonas(path.resolve(folder));
      }
      const root = vscode.workspace.workspaceFolders?.[0];
      return root ? listPersonas(root.uri.fsPath) : [];
    },

    async ensureReviewerAgent(folder?: string): Promise<boolean> {
      requireTrust('add the reviewer agent');
      const base = folder !== undefined ? path.resolve(folder) : firstWorkspaceFolder().uri.fsPath;
      const dir = path.join(base, '.kiro', 'agents');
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
      runtime?.setAliases(outsideFolders.map((folder) => path.resolve(folder)));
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

    writeDecision(requestId: string, answer: boolean | 'pass'): void {
      try {
        const folder = vscode.workspace.workspaceFolders?.[0];
        if (!folder) {
          throw new Error('No workspace folder is open.');
        }
        approvalGate.writeDecision(folder.uri.fsPath, requestId, answer);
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
