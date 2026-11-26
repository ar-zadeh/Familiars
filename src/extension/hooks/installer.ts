// Connects and removes the Kiro hooks that run the Bridge_Script, and keeps the approval hook in step
// with the kiroFamiliars.approvalGate setting. Extension side only: it uses vscode and node:fs.
// The hook file shapes and the install order are in .kiro/specs/hook-bridge/design.md.

import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/** Workspace-relative paths, always written with `/`. */
const BRIDGE_DIR_REL = '.kiro/kiro-familiars';
const BRIDGE_REL = '.kiro/kiro-familiars/hook-bridge.cjs';
const BRIDGE_HOOK_REL = '.kiro/hooks/kiro-familiars-bridge.json';
const APPROVAL_HOOK_REL = '.kiro/hooks/kiro-familiars-approval.json';

/** The command every hook runs. Kiro uses the workspace root as the working folder. */
const BRIDGE_COMMAND = `node "${BRIDGE_REL}"`;

interface HookEntry {
  name: string;
  trigger: string;
  matcher?: string;
  action: { type: 'command'; command: string };
  timeout: number;
}

interface HookFile {
  version: 'v1';
  hooks: HookEntry[];
}

/** The workspace root, or undefined when no folder is open. */
function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

/** Joins a workspace root with a workspace-relative path that uses `/`. */
function absolute(root: string, rel: string): string {
  return path.join(root, ...rel.split('/'));
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Writes a JSON file with 2-space indentation and a trailing newline, creating its folder. */
function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function approvalGateOn(): boolean {
  return vscode.workspace.getConfiguration('kiroFamiliars').get<boolean>('approvalGate', true);
}

function commandHook(name: string, trigger: string, category: string, matcher?: string): HookEntry {
  return {
    name,
    trigger,
    matcher,
    action: { type: 'command', command: `${BRIDGE_COMMAND} ${category}` },
    timeout: 5,
  };
}

function bridgeHookFile(): HookFile {
  return {
    version: 'v1',
    hooks: [
      commandHook('Kiro Familiars: session start', 'SessionStart', 'session'),
      commandHook('Kiro Familiars: prompt', 'UserPromptSubmit', 'prompt'),
      commandHook('Kiro Familiars: task start', 'PreTaskExec', 'task'),
      commandHook('Kiro Familiars: task end', 'PostTaskExec', 'task'),
      commandHook('Kiro Familiars: stop', 'Stop', 'stop'),
      commandHook('Kiro Familiars: read', 'PreToolUse', 'read', 'read'),
      commandHook('Kiro Familiars: write', 'PreToolUse', 'write', 'write'),
      commandHook('Kiro Familiars: shell', 'PreToolUse', 'shell', 'shell'),
      commandHook('Kiro Familiars: web', 'PreToolUse', 'web', 'web'),
      commandHook('Kiro Familiars: mcp', 'PreToolUse', 'mcp', '@mcp'),
      // A chat that calls the user_input tool waits for an answer in Kiro's own chat.
      commandHook('Kiro Familiars: question', 'PreToolUse', 'ask', 'user_input'),
      commandHook('Kiro Familiars: answered', 'PostToolUse', 'ask', 'user_input'),
    ],
  };
}

function approvalHookFile(): HookFile {
  return {
    version: 'v1',
    hooks: [
      {
        name: 'Kiro Familiars: approval',
        trigger: 'PermissionRequest',
        action: { type: 'command', command: `${BRIDGE_COMMAND} permission` },
        timeout: 600,
      },
    ],
  };
}

/**
 * True when the installed bridge hook file has the question hooks. A file installed before they
 * existed lacks them, and only Connect rewrites it, so the studio asks for a reconnect.
 */
export function isQuestionHookInstalled(): boolean {
  const root = workspaceRoot();
  if (root === undefined) {
    return true;
  }
  try {
    return readFileSync(absolute(root, BRIDGE_HOOK_REL), 'utf8').includes('user_input');
  } catch {
    // No file: the hooks are not connected, so there is nothing outdated.
    return true;
  }
}

/** Writes the approval hook file when `on`, and deletes it when not. Returns true when it wrote the file. */
function setApprovalHook(root: string, on: boolean): boolean {
  const file = absolute(root, APPROVAL_HOOK_REL);
  if (on) {
    writeJson(file, approvalHookFile());
    return true;
  }
  if (existsSync(file)) {
    unlinkSync(file);
  }
  return false;
}

/**
 * Installs the Bridge_Script and the hook files in the workspace, or in `folder` when it is given
 * (a room folder outside the workspace). Returns true when files were written.
 */
export async function connectHooks(extensionUri: vscode.Uri, folder?: string): Promise<boolean> {
  const root = folder ?? workspaceRoot();
  if (root === undefined) {
    void vscode.window.showWarningMessage('Open a folder first, then connect Kiro hooks.');
    return false;
  }
  if (!vscode.workspace.isTrusted) {
    void vscode.window.showWarningMessage('Trust this workspace first, then connect Kiro hooks.');
    return false;
  }
  try {
    await execFileAsync('node', ['--version']);
  } catch {
    void vscode.window.showWarningMessage('Node.js was not found, so no hooks were installed.');
    return false;
  }

  const written: string[] = [];
  try {
    const source = path.join(extensionUri.fsPath, 'dist', 'hook-bridge.cjs');
    const bridge = absolute(root, BRIDGE_REL);
    mkdirSync(absolute(root, BRIDGE_DIR_REL), { recursive: true });
    copyFileSync(source, bridge);
    written.push(BRIDGE_REL);

    writeJson(absolute(root, BRIDGE_HOOK_REL), bridgeHookFile());
    written.push(BRIDGE_HOOK_REL);

    if (setApprovalHook(root, approvalGateOn())) {
      written.push(APPROVAL_HOOK_REL);
    }
  } catch (error) {
    void vscode.window.showWarningMessage(`Kiro Familiars could not install the hooks: ${errorText(error)}`);
    return false;
  }

  const where = folder === undefined ? '' : ` in ${folder}`;
  void vscode.window.showInformationMessage(`Kiro hooks connected${where}. Written: ${written.join(', ')}.`);
  return true;
}

/** Deletes the files that Connect wrote, and the bridge folder when it is empty. Returns true when any file was deleted. */
export async function removeHooks(): Promise<boolean> {
  const root = workspaceRoot();
  const present =
    root === undefined
      ? []
      : [BRIDGE_HOOK_REL, APPROVAL_HOOK_REL, BRIDGE_REL].filter((rel) => existsSync(absolute(root, rel)));
  if (root === undefined || present.length === 0) {
    void vscode.window.showInformationMessage('No Kiro Familiars hooks are installed.');
    return false;
  }

  try {
    for (const rel of present) {
      unlinkSync(absolute(root, rel));
    }
    try {
      // rmdirSync fails when the folder still holds files, so only an empty folder goes.
      rmdirSync(absolute(root, BRIDGE_DIR_REL));
    } catch {
      // Not empty, or already gone: keep it.
    }
  } catch (error) {
    void vscode.window.showWarningMessage(`Kiro Familiars could not remove the hooks: ${errorText(error)}`);
    return false;
  }

  void vscode.window.showInformationMessage(`Kiro Familiars hooks removed: ${present.join(', ')}.`);
  return true;
}

/**
 * Copies the bundled bridge over the installed one when they differ, so an update of the extension
 * does not leave an old bridge running. Does nothing when hooks are not installed or the workspace
 * is not trusted. Returns true when it copied.
 */
export function refreshBridge(extensionUri: vscode.Uri): boolean {
  const root = workspaceRoot();
  if (root === undefined || !vscode.workspace.isTrusted || !isInstalled()) {
    return false;
  }
  try {
    const source = path.join(extensionUri.fsPath, 'dist', 'hook-bridge.cjs');
    const installed = absolute(root, BRIDGE_REL);
    if (existsSync(installed) && readFileSync(installed).equals(readFileSync(source))) {
      return false;
    }
    mkdirSync(path.dirname(installed), { recursive: true });
    copyFileSync(source, installed);
    return true;
  } catch (error) {
    void vscode.window.showWarningMessage(`Kiro Familiars could not update the hook bridge: ${errorText(error)}`);
    return false;
  }
}

/** Writes or deletes the approval hook file to match the setting. Does nothing when hooks are not installed. */
export function syncApprovalHook(): void {
  const root = workspaceRoot();
  if (root === undefined || !vscode.workspace.isTrusted || !isInstalled()) {
    return;
  }
  try {
    setApprovalHook(root, approvalGateOn());
  } catch (error) {
    void vscode.window.showWarningMessage(`Kiro Familiars could not update the approval hook: ${errorText(error)}`);
  }
}

/** True when the Bridge_Hook_File exists in the workspace. */
export function isInstalled(): boolean {
  const root = workspaceRoot();
  return root !== undefined && existsSync(absolute(root, BRIDGE_HOOK_REL));
}
