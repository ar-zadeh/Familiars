// Starts and stops the Heartbeat and the EventWatcher together. It owns the Runtime_Folder for
// the current workspace root. Node built-ins only, and no vscode import, so the class stays
// testable. The caller passes the workspace root and panel/setting state in.

import { mkdirSync, statSync, truncateSync } from 'node:fs';
import { join } from 'node:path';
import { runtimeFolder } from '../../shared/runtimeKey';
import type { BridgeEvent } from '../../shared/hookEvents';
import { Heartbeat } from './heartbeat';
import type { HeartbeatState } from './heartbeat';
import { EventWatcher } from './watcher';

const LOG_LIMIT_BYTES = 2 * 1024 * 1024;

export interface HookRuntimeDeps {
  root: () => string | undefined;
  state: () => HeartbeatState;
  deliver: (e: BridgeEvent) => void;
}

export class HookRuntime {
  private heartbeat: Heartbeat | undefined;
  private watcher: EventWatcher | undefined;
  private isRunning = false;
  private aliases: string[] = [];

  constructor(private readonly deps: HookRuntimeDeps) {}

  get running(): boolean {
    return this.isRunning;
  }

  /** No-op when already running or when there is no workspace folder. */
  start(): void {
    if (this.isRunning) return;
    const root = this.deps.root();
    if (root === undefined) return;

    const folder = runtimeFolder(root);
    mkdirSync(folder, { recursive: true });

    const log = join(folder, 'events.jsonl');
    trimLargeLog(log);

    // The watcher starts first. It begins at the current end of the log, so no event that the
    // bridge writes after the heartbeat appears can fall before the watcher's starting point.
    this.watcher = new EventWatcher(log, this.deps.deliver);
    this.heartbeat = new Heartbeat(folder, this.deps.state, root);
    this.heartbeat.setAliases(this.aliases);
    this.watcher.start();
    this.heartbeat.start();
    this.isRunning = true;
  }

  /** Stops the watcher, then the heartbeat, which deletes heartbeat.json. Safe when not running. */
  stop(): void {
    this.watcher?.stop();
    this.watcher = undefined;
    this.heartbeat?.stop();
    this.heartbeat = undefined;
    this.isRunning = false;
  }

  /** Sets the room folders outside the workspace that get an alias heartbeat. Kept for the next start when not running. */
  setAliases(folders: readonly string[]): void {
    this.aliases = [...folders];
    this.heartbeat?.setAliases(this.aliases);
  }

  /** Writes the heartbeat now. No-op when not running. */
  refresh(): void {
    if (!this.isRunning) return;
    this.heartbeat?.refresh();
  }
}

/** Empties events.jsonl when it is over 2 MB. A missing file is left alone. */
function trimLargeLog(file: string): void {
  let size: number;
  try {
    size = statSync(file).size;
  } catch {
    return;
  }
  if (size > LOG_LIMIT_BYTES) truncateSync(file, 0);
}
