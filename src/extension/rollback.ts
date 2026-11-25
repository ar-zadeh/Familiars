// Undo: puts a session's changes back. No vscode import: tests run this file.
//
// The rules, in order of importance:
//   - It never deletes a path that existed at the baseline. Only a file the session created, and
//     only when the baseline says for certain that the path did not exist, is deleted.
//   - It never writes a file it has no bytes for.
//   - It does not follow links, and does not overwrite a deleted file that has come back.
//   - Every file it could not undo is reported with a reason.

import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { ChangedFile, UndoReport } from '../shared/review';
import { absoluteInside, baselineBytes, existedAt, goesThroughLink, loadHookIndex } from './baseline';
import type { Baseline } from './baseline';

function codeOf(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null ? (error as NodeJS.ErrnoException).code : undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Undoes each file of a session's changes. Never throws: a file that cannot be undone is left
 * as it is and listed in `failed`.
 */
export async function undoChanges(baseline: Baseline, files: readonly ChangedFile[]): Promise<UndoReport> {
  const report: UndoReport = { restored: [], removed: [], failed: [] };
  const fail = (file: ChangedFile, reason: string): void => {
    report.failed.push({ path: file.path, reason });
  };

  if (baseline.failed !== undefined || baseline.tooMany) {
    for (const file of files) {
      fail(file, 'Undo is off for this run');
    }
    return report;
  }
  await loadHookIndex(baseline);

  for (const file of files) {
    try {
      await undoOne(baseline, file, report, fail);
    } catch (error) {
      fail(file, messageOf(error));
    }
  }
  return report;
}

async function undoOne(
  baseline: Baseline,
  file: ChangedFile,
  report: UndoReport,
  fail: (file: ChangedFile, reason: string) => void,
): Promise<void> {
  const { root } = baseline;
  const rel = file.path;
  const absolute = absoluteInside(root, rel);
  if (absolute === undefined) {
    return fail(file, 'the path is outside the workspace');
  }
  if (!file.restorable) {
    return fail(file, file.reason ?? 'no copy of the original was stored');
  }
  if (await goesThroughLink(root, rel)) {
    return fail(file, 'the path goes through a link');
  }

  let current: import('node:fs').Stats | undefined;
  try {
    current = await fs.lstat(absolute);
  } catch (error) {
    if (codeOf(error) !== 'ENOENT' && codeOf(error) !== 'ENOTDIR') {
      return fail(file, messageOf(error));
    }
  }
  if (current !== undefined && !current.isFile()) {
    return fail(file, 'it is not a plain file now');
  }

  if (file.kind === 'modified' && file.renamedFrom !== undefined) {
    return undoRename(baseline, file, file.renamedFrom, absolute, current !== undefined, report, fail);
  }

  if (file.kind === 'created') {
    // Only a path that certainly did not exist at the baseline may be deleted.
    if (existedAt(baseline, rel) !== false) {
      return fail(file, 'it may have existed before the run');
    }
    if (current !== undefined) {
      await fs.unlink(absolute);
    }
    report.removed.push(rel);
    return;
  }

  const bytes = await baselineBytes(baseline, rel);
  if (bytes === undefined) {
    return fail(file, 'no copy of the original was stored');
  }

  if (file.kind === 'deleted') {
    if (current !== undefined) {
      return fail(file, 'a file with this name has come back since');
    }
    await fs.mkdir(path.dirname(absolute), { recursive: true });
    // 'wx' refuses to overwrite, in case the file appeared a moment ago.
    await fs.writeFile(absolute, bytes, { flag: 'wx' });
  } else {
    if (current === undefined) {
      return fail(file, 'the file is gone now');
    }
    const now = await fs.readFile(absolute);
    if (now.equals(bytes)) {
      report.restored.push(rel);
      return;
    }
    await fs.writeFile(absolute, bytes);
  }

  const written = await fs.readFile(absolute);
  if (!written.equals(bytes)) {
    return fail(file, 'the restored file did not match its copy');
  }
  report.restored.push(rel);
}

/** Puts a case-only rename back: the original name first, then the original bytes. */
async function undoRename(
  baseline: Baseline,
  file: ChangedFile,
  original: string,
  absolute: string,
  present: boolean,
  report: UndoReport,
  fail: (file: ChangedFile, reason: string) => void,
): Promise<void> {
  const { root } = baseline;
  const target = absoluteInside(root, original);
  if (target === undefined) {
    return fail(file, 'the original path is outside the workspace');
  }
  if (!present) {
    return fail(file, 'the file is gone now');
  }
  if (await goesThroughLink(root, original)) {
    return fail(file, 'the path goes through a link');
  }
  // Nothing is renamed unless the bytes to restore are in hand.
  const bytes = await baselineBytes(baseline, original);
  if (bytes === undefined) {
    return fail(file, 'no copy of the original was stored');
  }
  // On a case-insensitive disk the original name is this same file. If it is not, leave both alone.
  try {
    const there = await fs.lstat(target, { bigint: true });
    const here = await fs.lstat(absolute, { bigint: true });
    if (there.ino === 0n || there.ino !== here.ino || there.dev !== here.dev) {
      return fail(file, 'a different file with the original name exists');
    }
  } catch (error) {
    if (codeOf(error) !== 'ENOENT') {
      return fail(file, messageOf(error));
    }
  }
  await fs.rename(absolute, target);
  const names = await fs.readdir(path.dirname(target));
  if (!names.includes(path.basename(target))) {
    return fail(file, 'the original name could not be restored');
  }
  await fs.writeFile(target, bytes);
  const written = await fs.readFile(target);
  if (!written.equals(bytes)) {
    return fail(file, 'the restored file did not match its copy');
  }
  report.restored.push(file.path);
}