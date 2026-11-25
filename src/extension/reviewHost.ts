// The extension host's review side: the store of baselines plus VS Code's diff view. The baseline
// side of a diff comes from a read-only virtual document that serves the stored bytes, so it never
// depends on git.

import * as vscode from 'vscode';
import * as path from 'node:path';
import type { ChangedFile, ReviewBegin, ReviewCollected, ReviewHost, ReviewScope, UndoReport } from '../shared/review';
import { absoluteInside } from './baseline';
import { UserError } from '../shared/studioCore';
import type { ReviewStore } from './reviewStore';

/** The URI scheme of the virtual documents. Its paths are /<before|empty|summary>/<session>/<file>. */
export const BASELINE_SCHEME = 'kiro-familiars-baseline';

/** Other changed files named in the toast when several changed. */
const LISTED_IN_TOAST = 4;

const KIND_WORD: Record<ChangedFile['kind'], string> = {
  created: 'created',
  modified: 'modified',
  deleted: 'deleted',
};

export class VsCodeReviewHost implements ReviewHost, vscode.TextDocumentContentProvider, vscode.Disposable {
  private readonly registration: vscode.Disposable;
  private readonly summaries = new Map<string, string>();

  constructor(private readonly store: ReviewStore) {
    this.registration = vscode.workspace.registerTextDocumentContentProvider(BASELINE_SCHEME, this);
  }

  dispose(): void {
    this.registration.dispose();
    this.summaries.clear();
  }

  begin(request: ReviewBegin): Promise<void> {
    return this.store.begin(request);
  }

  collect(sessionId: string, touched: string[], scope: ReviewScope): Promise<ReviewCollected> {
    return this.store.collect(sessionId, touched, scope);
  }

  undo(sessionId: string, files: ChangedFile[]): Promise<UndoReport> {
    if (!vscode.workspace.isTrusted) {
      return Promise.reject(new UserError('Trust this workspace to undo changes. Restricted Mode only lets Kiro Familiars look around.'));
    }
    return this.store.undo(sessionId, files);
  }

  release(sessionId: string): void {
    this.store.release(sessionId);
    for (const key of [...this.summaries.keys()]) {
      if (key.startsWith(`/summary/${sessionId}/`)) {
        this.summaries.delete(key);
      }
    }
  }

  /** Serves the baseline side of a diff, an empty side, or a summary. */
  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const match = /^\/(before|empty|summary)\/([^/]+)\/(.*)$/.exec(uri.path);
    if (match === null) {
      return '';
    }
    const [, kind, sessionId, rel] = match;
    if (kind === 'summary') {
      return this.summaries.get(uri.path) ?? '';
    }
    if (kind === 'empty') {
      return '';
    }
    const view = await this.store.view(sessionId, rel);
    switch (view.kind) {
      case 'text':
        return view.text;
      case 'binary':
        return `Binary file, ${view.size} bytes. It is not shown.\n`;
      case 'absent':
        return '';
      case 'unknown':
        return 'The original of this file was not stored, so there is nothing to compare with.\n';
    }
  }

  async openDiff(sessionId: string, files: ChangedFile[], rel?: string): Promise<string> {
    const baseline = this.store.baselineOf(sessionId);
    if (files.length === 0 || baseline === undefined || baseline.failed !== undefined) {
      await this.openSummary(sessionId, files, baseline?.failed);
      return '';
    }
    const target = rel === undefined ? files[0] : files.find((file) => file.path === rel);
    if (target === undefined) {
      return 'That file is not in this agent\u2019s changes.';
    }
    const absolute = absoluteInside(baseline.root, target.path);
    if (absolute === undefined) {
      return 'That file is outside the workspace.';
    }

    const before = vscode.Uri.from({
      scheme: BASELINE_SCHEME,
      path: `/${target.kind === 'created' ? 'empty' : 'before'}/${sessionId}/${target.path}`,
      query: `v=${baseline.version}`,
    });
    const now =
      target.kind === 'deleted'
        ? vscode.Uri.from({ scheme: BASELINE_SCHEME, path: `/empty/${sessionId}/${target.path}` })
        : vscode.Uri.file(absolute);
    await vscode.commands.executeCommand(
      'vscode.diff',
      before,
      now,
      `${path.posix.basename(target.path)} (before \u2194 now)`,
      { viewColumn: vscode.ViewColumn.Beside, preview: true },
    );

    if (rel !== undefined || files.length === 1) {
      return '';
    }
    const others = files.slice(1).map((file) => file.path);
    const shown = others.slice(0, LISTED_IN_TOAST).join(', ');
    const more = others.length > LISTED_IN_TOAST ? ` and ${others.length - LISTED_IN_TOAST} more` : '';
    return `Opened ${target.path}. Also changed: ${shown}${more}. Use Diff beside a file for the others.`;
  }

  /** A short markdown summary, for a session with no changed files or no baseline to compare with. */
  private async openSummary(sessionId: string, files: ChangedFile[], failed: string | undefined): Promise<void> {
    const lines: string[] = ['# Changes', ''];
    if (files.length === 0) {
      lines.push('No files changed in this session.');
    } else {
      lines.push('This session has no stored baseline, so there is no diff to open. Its changes:', '');
      for (const file of files) {
        const counts = file.counted && !file.binary ? ` (+${file.added} \u2212${file.removed})` : '';
        lines.push(`- \`${file.path}\` ${KIND_WORD[file.kind]}${counts}`);
      }
    }
    if (failed !== undefined) {
      lines.push('', `The baseline could not be taken: ${failed}.`);
    }
    lines.push('');
    const uriPath = `/summary/${sessionId}/summary.md`;
    this.summaries.set(uriPath, lines.join('\n'));
    const uri = vscode.Uri.from({ scheme: BASELINE_SCHEME, path: uriPath });
    await vscode.window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.Beside, preview: true });
  }
}
