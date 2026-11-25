// Writes heartbeat.json in the Runtime_Folder. The Bridge_Script reads it to learn that Kiro
// Familiars is open. Node built-ins only. The caller passes the panel and setting state in,
// so this file has no vscode import.

import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runtimeFolder } from '../../shared/runtimeKey';

const INTERVAL_MS = 5000;

export interface HeartbeatState {
  approvalGate: boolean;
  panelOpen: boolean;
}

export class Heartbeat {
  private timer: NodeJS.Timeout | undefined;
  private readonly folder: string;
  private readonly state: () => HeartbeatState;
  private readonly file: string;
  private readonly tmpFile: string;
  /** Room folders outside the workspace. Each gets an alias heartbeat that names the workspace. */
  private aliases: string[] = [];
  private readonly workspace: string;

  constructor(folder: string, state: () => HeartbeatState, workspace = '') {
    this.folder = folder;
    this.state = state;
    this.workspace = workspace;
    this.file = join(folder, 'heartbeat.json');
    this.tmpFile = join(folder, 'heartbeat.json.tmp');
  }

  /** Creates the folder, writes at once, then writes every 5 seconds. */
  start(): void {
    mkdirSync(this.folder, { recursive: true });
    this.write();
    if (this.timer === undefined) {
      this.timer = setInterval(() => this.write(), INTERVAL_MS);
    }
  }

  /** Writes now. Used when the approval gate setting or the panel state changes. */
  refresh(): void {
    this.write();
  }

  /**
   * Sets the room folders outside the workspace. A chat that works in one of them looks for a
   * heartbeat in its own folder, so each gets an alias that points to the workspace. An alias for
   * a folder that is no longer listed is deleted.
   */
  setAliases(folders: readonly string[]): void {
    for (const gone of this.aliases.filter((old) => !folders.includes(old))) {
      this.removeAlias(gone);
    }
    this.aliases = [...folders];
    if (this.timer !== undefined) {
      this.write();
    }
  }

  /** Clears the timer and deletes heartbeat.json. A missing file is not an error. */
  stop(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    try {
      unlinkSync(this.file);
    } catch {
      // Missing or locked. A stale heartbeat expires on its own after 15 seconds.
    }
    for (const alias of this.aliases) {
      this.removeAlias(alias);
    }
  }

  private removeAlias(folder: string): void {
    try {
      unlinkSync(join(runtimeFolder(folder), 'heartbeat.json'));
    } catch {
      // Missing or locked. It expires on its own after 15 seconds.
    }
  }

  /** Writes to a temporary file, then renames it, so a reader never sees a partial file. */
  private write(): void {
    try {
      const { approvalGate, panelOpen } = this.state();
      const body = { at: Date.now(), pid: process.pid, approvalGate, panelOpen };
      mkdirSync(this.folder, { recursive: true });
      writeFileSync(this.tmpFile, JSON.stringify(body));
      renameSync(this.tmpFile, this.file);
    } catch {
      // One failed write must not crash the extension host. The next write retries.
    }
    this.writeAliases();
  }

  private writeAliases(): void {
    const { approvalGate, panelOpen } = this.state();
    for (const alias of this.aliases) {
      try {
        const dir = runtimeFolder(alias);
        mkdirSync(dir, { recursive: true });
        const tmp = join(dir, 'heartbeat.json.tmp');
        writeFileSync(tmp, JSON.stringify({ at: Date.now(), pid: process.pid, approvalGate, panelOpen, workspace: this.workspace }));
        renameSync(tmp, join(dir, 'heartbeat.json'));
      } catch {
        // One failed alias must not stop the others. The next write retries.
      }
    }
  }
}
