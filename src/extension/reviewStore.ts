// Keeps each session's baseline and does the file work behind the dossier's review buttons.
// No vscode import: reviewHost.ts adds the diff view on top of this.

import * as path from 'node:path';
import type { ChangedFile, ReviewBegin, ReviewCollected, ReviewScope, UndoReport } from '../shared/review';
import { captureBaseline, collectChanges, hookTurnFolder, viewBaseline } from './baseline';
import type { Baseline, BaselineView } from './baseline';
import { undoChanges } from './rollback';

interface Entry {
  /** Resolves when the baseline is taken. Never rejects. */
  baseline: Promise<Baseline>;
  resolved?: Baseline;
}

export class ReviewStore {
  private readonly entries = new Map<string, Entry>();

  /**
   * @param workspaceRoot The first workspace folder, or undefined when none is open.
   * @param runtimeFolder The run-time folder of a workspace root, where the hook bridge saves its copies.
   */
  constructor(
    private readonly workspaceRoot: () => string | undefined,
    private readonly runtimeFolder: (root: string) => string,
  ) {}

  /** Takes the baselines of a session. A newer call replaces the older baseline. Never rejects. */
  begin(request: ReviewBegin): Promise<void> {
    const entry: Entry = {
      baseline: this.take(request).then((baseline) => {
        entry.resolved = baseline;
        return baseline;
      }),
    };
    this.entries.set(request.sessionId, entry);
    return entry.baseline.then(() => undefined);
  }

  private async take(request: ReviewBegin): Promise<Baseline> {
    // A room outside the workspace is its own root. The hook bridge still saves its copies in the workspace's run-time folder.
    const workspace = this.workspaceRoot();
    const root = request.scope.root !== undefined ? path.resolve(request.scope.root) : workspace;
    if (root === undefined) {
      return failedBaseline('', request, 'no workspace folder is open');
    }
    try {
      const hookTurnDir =
        request.source === 'hook' && request.hookSessionId !== undefined && workspace !== undefined
          ? await hookTurnFolder(this.runtimeFolder(workspace), request.hookSessionId)
          : undefined;
      return await captureBaseline({ root, scope: request.scope, source: request.source, hookTurnDir });
    } catch (error) {
      return failedBaseline(root, request, error instanceof Error ? error.message : String(error));
    }
  }

  async collect(sessionId: string, touched: string[], scope: ReviewScope): Promise<ReviewCollected> {
    const entry = this.entries.get(sessionId);
    if (entry === undefined) {
      return { files: [], undoable: false, undoNote: 'No baseline was taken for this session, so Undo is off.' };
    }
    const baseline = await entry.baseline;
    // A hook session can change rooms while it works, so it is judged by the room it ended in.
    // That holds only inside the folder its baseline was taken in.
    const scopeRoot = scope.root !== undefined ? path.resolve(scope.root) : this.workspaceRoot();
    if (baseline.hook !== undefined && scopeRoot === baseline.root) {
      baseline.scope = scope;
    }
    return collectChanges(baseline, touched);
  }

  async undo(sessionId: string, files: ChangedFile[]): Promise<UndoReport> {
    const entry = this.entries.get(sessionId);
    if (entry === undefined) {
      return {
        restored: [],
        removed: [],
        failed: files.map((file) => ({ path: file.path, reason: 'no baseline was taken' })),
      };
    }
    return undoChanges(await entry.baseline, files);
  }

  /** The baseline once it is taken. */
  baselineOf(sessionId: string): Baseline | undefined {
    return this.entries.get(sessionId)?.resolved;
  }

  async view(sessionId: string, rel: string): Promise<BaselineView> {
    const baseline = this.baselineOf(sessionId);
    return baseline === undefined ? { kind: 'unknown' } : viewBaseline(baseline, rel);
  }

  release(sessionId: string): void {
    this.entries.delete(sessionId);
  }
}

function failedBaseline(root: string, request: ReviewBegin, reason: string): Baseline {
  return {
    root,
    scope: request.scope,
    paths: new Map(),
    tooMany: false,
    unreadable: [],
    bytes: new Map(),
    notStored: new Set(),
    unknownPaths: new Set(),
    failed: reason,
    version: 0,
  };
}
