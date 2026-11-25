// Writes heartbeat.json in the Runtime_Folder. The Bridge_Script reads it to learn that Kiro
// Familiars is open. Node built-ins only. The caller passes the panel and setting state in,
// so this file has no vscode import.

import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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

  constructor(folder: string, state: () => HeartbeatState) {
    this.folder = folder;
    this.state = state;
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
  }
}
