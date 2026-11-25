// The approval gate in the extension host: writes the decision file the Bridge_Script waits for,
// and shows a VS Code notification for each approval request. The design is in
// .kiro/specs/hook-bridge/design.md, section "Approval gate (approvalGate.ts)".

import * as vscode from 'vscode';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runtimeFolder } from '../shared/runtimeKey';
import { agentName, plainText } from '../shared/roomText';
import type { Snapshot } from '../shared/types';

/** Request ids come from the event log, so they are checked before they become file names. */
const REQUEST_ID_PATTERN = /^[0-9a-f-]{36}$/;

/**
 * Writes `decisions/<requestId>.json` in the Runtime_Folder of `root`, so the waiting
 * Bridge_Script answers Kiro. The file is written under a .tmp name and then renamed, so the
 * Bridge_Script never reads half a file. 'pass' tells the Bridge_Script to print nothing, so Kiro shows
 * its own prompt. Throws when the id is malformed or the write fails.
 */
export function writeDecision(root: string, requestId: string, answer: boolean | 'pass'): void {
  if (!REQUEST_ID_PATTERN.test(requestId)) {
    throw new Error('Invalid approval request id.');
  }
  const folder = join(runtimeFolder(root), 'decisions');
  mkdirSync(folder, { recursive: true });
  const temp = join(folder, `${requestId}.tmp`);
  const target = join(folder, `${requestId}.json`);
  writeFileSync(temp, JSON.stringify({ v: 1, requestId, decision: answer === 'pass' ? 'pass' : answer ? 'allow' : 'deny' }));
  renameSync(temp, target);
}

/** Shows one warning notification per approval request, and hides it once the request is gone. */
export class ApprovalNotifier {
  /** The latest snapshot. A button click checks it before it acts. */
  private latest: Snapshot | undefined;
  /** The request id shown for each session. */
  private readonly shown = new Map<string, string>();

  constructor(
    private readonly answer: (sessionId: string, allow: boolean) => void,
    private readonly open: (sessionId: string) => void,
  ) {}

  /** Called on each core change. */
  update(snapshot: Snapshot): void {
    this.latest = snapshot;

    const pending = new Map<string, string>();
    for (const session of snapshot.sessions) {
      const requestId = session.pendingApproval?.requestId;
      if (requestId) {
        pending.set(session.id, requestId);
      }
    }

    for (const [sessionId, requestId] of this.shown) {
      if (pending.get(sessionId) !== requestId) {
        // The toast stays until it is closed. VS Code cannot hide one toast, and respond() ignores a stale click.
        this.shown.delete(sessionId);
      }
    }

    for (const session of snapshot.sessions) {
      const approval = session.pendingApproval;
      const requestId = approval?.requestId;
      if (!approval || !requestId || this.shown.get(session.id) === requestId) {
        continue;
      }
      this.shown.set(session.id, requestId);
      const action = plainText(approval.action ?? `run ${approval.command}`);
      const text = `${agentName(session)} asks to ${action}`;
      void vscode.window
        .showWarningMessage(text, 'Approve', 'Deny', 'Open')
        .then((choice) => this.respond(session.id, requestId, choice));
    }
  }

  /** Acts on a button click, but only while the latest snapshot still holds that request. */
  private respond(sessionId: string, requestId: string, choice: string | undefined): void {
    if (choice === undefined) {
      return;
    }
    const current = this.latest?.sessions.find((session) => session.id === sessionId)?.pendingApproval?.requestId;
    if (current !== requestId) {
      return;
    }
    switch (choice) {
      case 'Approve':
        this.answer(sessionId, true);
        break;
      case 'Deny':
        this.answer(sessionId, false);
        break;
      case 'Open':
        this.open(sessionId);
        break;
    }
  }
}
