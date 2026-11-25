// How a Kiro chat finds the studio that watches it. The hook bridge and the extension both call
// this, so a check made when a room is assigned is the lookup the bridge will really do.
// Node built-ins only: no vscode, no DOM.

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { runtimeFolder } from './runtimeKey';

/** A heartbeat counts as fresh for this long after it was written. */
export const FRESH_MS = 15000;

type Record_ = Record<string, unknown>;

/** What a lookup found. */
export interface RuntimeMatch {
  /** The folder that file paths are relative to: the workspace root, or the room folder for an outside chat. */
  root: string;
  /** The run-time folder of the workspace that owns the studio. The event log and the decisions live there. */
  folder: string;
  heartbeat: Record_;
  /** True when `root` is an outside room folder, found through the alias heartbeat the studio writes for it. */
  outside: boolean;
}

export function isRecord(value: unknown): value is Record_ {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

export function isFresh(heartbeat: unknown, now: number): heartbeat is Record_ {
  return isRecord(heartbeat) && typeof heartbeat.at === 'number' && now - heartbeat.at < FRESH_MS;
}

/**
 * Looks for a fresh heartbeat for `cwd`, then for each parent folder in turn. The workspace
 * root has a heartbeat of its own. A room folder outside the workspace has an alias heartbeat
 * that names the workspace (`workspace`), so a chat there still reaches the studio.
 */
export function findRuntime(cwd: string, now: number = Date.now()): RuntimeMatch | undefined {
  let dir = resolve(cwd);
  for (;;) {
    const own = runtimeFolder(dir);
    const heartbeat = readJson(join(own, 'heartbeat.json'));
    if (isFresh(heartbeat, now)) {
      const workspace = typeof heartbeat.workspace === 'string' ? heartbeat.workspace : '';
      if (workspace !== '') {
        return { root: dir, folder: runtimeFolder(workspace), heartbeat, outside: true };
      }
      return { root: dir, folder: own, heartbeat, outside: false };
    }
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}
