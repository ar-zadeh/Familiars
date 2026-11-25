// The run-time folder that the extension and the hook bridge share. Both compute the same key
// from the workspace root, so they find each other. Node built-ins only: no vscode, no DOM.
// studioCore.ts must not import this file, so the browser preview bundle stays free of node: modules.

import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, parse, resolve } from 'node:path';

const KEY_LENGTH = 16;

/**
 * The first 16 hex digits of the SHA-256 of the resolved workspace path. Trailing separators are
 * removed, except from a drive or filesystem root. On Windows, `\` becomes `/` and the path is
 * lower-cased, so `C:\Repo` and `c:/repo/` give the same key.
 */
export function runtimeKey(workspacePath: string): string {
  let path = stripTrailingSeparators(resolve(workspacePath));
  if (process.platform === 'win32') {
    path = path.replace(/\\/g, '/').toLowerCase();
  }
  return createHash('sha256').update(path).digest('hex').slice(0, KEY_LENGTH);
}

/** `<os.tmpdir()>/kiro-familiars/<runtimeKey(root)>`. */
export function runtimeFolder(workspaceRoot: string): string {
  return join(tmpdir(), 'kiro-familiars', runtimeKey(workspaceRoot));
}

function stripTrailingSeparators(path: string): string {
  const root = parse(path).root;
  let end = path.length;
  while (end > root.length && (path[end - 1] === '/' || path[end - 1] === '\\')) {
    end -= 1;
  }
  return path.slice(0, end);
}
