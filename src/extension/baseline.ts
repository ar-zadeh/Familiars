// Baselines and change detection for review and Undo. No vscode import: tests run this file.
//
// A baseline is taken when a session starts a run or a turn:
//   - a path baseline of the whole workspace (relative path, size, mtime; stat only), and
//   - for kiro-cli runs, the raw bytes of the room's files, kept in memory, or
//   - for hook sessions, the copies the hook bridge saves in baselines/<session>/<turn>/.
// When the session completes, `collectChanges` compares the workspace with the baseline.

import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { ChangedFile, ReviewCollected, ReviewScope } from '../shared/review';

/** Directory names the path baseline never enters, at any depth. */
export const SKIP_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  '.kiro',
  'dist',
  'dist-tests',
  'out',
  'build',
  '.venv',
  'venv',
]);

/** With more files than this, no baseline is kept and Undo is not offered. */
export const MAX_PATH_FILES = 50_000;
/** A file over this size is never stored. */
export const MAX_FILE_BYTES = 1_048_576;
/** All stored bytes of one run together. */
export const MAX_TOTAL_BYTES = 33_554_432;
/** A current file over this size is not read to count lines. */
const MAX_COUNT_BYTES = 8 * MAX_FILE_BYTES;
/** Changed files listed for one session. */
export const MAX_CHANGES = 500;
const STAT_BATCH = 32;
const CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin';

export interface PathEntry {
  size: number;
  mtimeMs: number;
}

/** One row of a hook turn folder's index.json. */
export interface HookIndexEntry {
  path: string;
  existed: boolean;
  size: number;
}

export interface Baseline {
  root: string;
  scope: ReviewScope;
  /** Every file of the workspace outside the skipped folders. */
  paths: Map<string, PathEntry>;
  /** True when the workspace had too many files. `paths` is then incomplete. */
  tooMany: boolean;
  /** Folders that could not be read. Files under them are unknown, never "created". */
  unreadable: string[];
  /** Raw bytes of the room's files (kiro-cli runs). */
  bytes: Map<string, Buffer>;
  /** Room files that existed but whose bytes were not stored. */
  notStored: Set<string>;
  /** Files whose lstat failed during the walk. They existed, so they are never "created". */
  unknownPaths: Set<string>;
  /** Set for hook sessions: the bridge's folder for this turn, and its index once read. */
  hook?: { turnDir: string; index: Map<string, HookIndexEntry> };
  /** Why the baseline could not be taken, when it could not. */
  failed?: string;
  /** Changes with each baseline, so a virtual document can tell old from new. */
  version: number;
}

let versionCounter = 0;

// ---- Paths -----------------------------------------------------------------------------------

/** True when any folder name of a relative path is one the baseline skips. */
export function isSkippedPath(rel: string): boolean {
  const parts = rel.split('/');
  parts.pop();
  return parts.some((part) => SKIP_DIRS.has(part.toLowerCase()));
}

/** True when a relative path is inside the scope: the room's folder, or for (root) every folder that is not another room. */
export function inScope(scope: ReviewScope, rel: string): boolean {
  const lower = rel.toLowerCase();
  if (scope.folder !== '') {
    const folder = scope.folder.toLowerCase();
    return lower === folder || lower.startsWith(`${folder}/`);
  }
  return !scope.otherFolders.some((other) => {
    const folder = other.toLowerCase();
    return lower === folder || lower.startsWith(`${folder}/`);
  });
}

/**
 * A path from a tool location as a path relative to the root with '/' separators. Returns
 * undefined for a path outside the root, or the root itself.
 */
export function normalizeTouched(root: string, raw: string): string | undefined {
  if (typeof raw !== 'string' || raw === '' || raw.includes('\0')) {
    return undefined;
  }
  const absolute = path.isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw);
  let rel = absolute ? path.relative(root, raw) : path.normalize(raw);
  rel = rel.split(path.sep).join('/').replace(/\\/g, '/');
  while (rel.startsWith('./')) {
    rel = rel.slice(2);
  }
  if (rel === '' || rel === '.' || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) {
    return undefined;
  }
  return rel;
}

/** The absolute path of a relative path, or undefined when it would leave the root. */
export function absoluteInside(root: string, rel: string): string | undefined {
  const absolute = path.resolve(root, ...rel.split('/'));
  const inside = path.relative(root, absolute);
  if (inside === '' || inside.startsWith('..') || path.isAbsolute(inside)) {
    return undefined;
  }
  return absolute;
}

function sameText(a: string, b: string): boolean {
  return CASE_INSENSITIVE ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/**
 * True when a file's folders go through a link or the folder cannot be resolved. Such a path is
 * never treated as created, and Undo never touches it.
 */
export async function goesThroughLink(root: string, rel: string): Promise<boolean> {
  const parts = rel.split('/');
  parts.pop();
  let realRoot: string;
  try {
    realRoot = await fs.realpath(root);
  } catch {
    return true;
  }
  // Walk down from the root while the folders exist. The first missing folder ends the check:
  // a folder that is not there cannot be a link.
  let current = root;
  let expected = realRoot;
  for (const part of parts) {
    current = path.join(current, part);
    expected = path.join(expected, part);
    let real: string;
    try {
      real = await fs.realpath(current);
    } catch (error) {
      return (error as NodeJS.ErrnoException).code !== 'ENOENT' && (error as NodeJS.ErrnoException).code !== 'ENOTDIR';
    }
    if (!sameText(real, expected)) {
      return true;
    }
  }
  return false;
}

// ---- Walking ---------------------------------------------------------------------------------

export interface Walk {
  files: Map<string, PathEntry>;
  tooMany: boolean;
  unreadable: string[];
  unknownPaths: Set<string>;
}

/** Stats every file of the workspace outside the skipped folders. Stat only: no file is read. */
export async function walkWorkspace(root: string, limit: number = MAX_PATH_FILES): Promise<Walk> {
  const files = new Map<string, PathEntry>();
  const unreadable: string[] = [];
  const unknownPaths = new Set<string>();
  const pending: string[] = [''];
  while (pending.length > 0) {
    const relDir = pending.pop() as string;
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(relDir === '' ? root : path.join(root, ...relDir.split('/')), { withFileTypes: true });
    } catch {
      if (relDir !== '') {
        unreadable.push(relDir);
      }
      continue;
    }
    const names: string[] = [];
    for (const entry of entries) {
      const rel = relDir === '' ? entry.name : `${relDir}/${entry.name}`;
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name.toLowerCase())) {
          pending.push(rel);
        }
      } else if (entry.isFile()) {
        names.push(rel);
      }
    }
    for (let start = 0; start < names.length; start += STAT_BATCH) {
      const batch = names.slice(start, start + STAT_BATCH);
      const stats = await Promise.all(
        batch.map((rel) => fs.lstat(path.join(root, ...rel.split('/'))).then((stat) => stat, () => undefined)),
      );
      batch.forEach((rel, index) => {
        const stat = stats[index];
        if (stat === undefined) {
          unknownPaths.add(rel);
        } else if (stat.isFile()) {
          files.set(rel, { size: stat.size, mtimeMs: stat.mtimeMs });
        }
      });
      if (files.size > limit) {
        return { files: new Map(), tooMany: true, unreadable, unknownPaths };
      }
    }
  }
  return { files, tooMany: false, unreadable, unknownPaths };
}

// ---- Taking a baseline -----------------------------------------------------------------------

export interface CaptureOptions {
  root: string;
  scope: ReviewScope;
  /** 'memory' also reads the room's bytes. 'hook' reads the bridge's copies later. */
  source: 'memory' | 'hook';
  /** For hook sessions: the bridge's folder for this turn. */
  hookTurnDir?: string;
}

/** Takes a baseline. Never throws: a failure is recorded in `failed`. */
export async function captureBaseline(options: CaptureOptions): Promise<Baseline> {
  versionCounter += 1;
  const baseline: Baseline = {
    root: options.root,
    scope: options.scope,
    paths: new Map(),
    tooMany: false,
    unreadable: [],
    bytes: new Map(),
    notStored: new Set(),
    unknownPaths: new Set(),
    version: versionCounter,
  };
  if (options.source === 'hook' && options.hookTurnDir !== undefined) {
    baseline.hook = { turnDir: options.hookTurnDir, index: new Map() };
  }
  try {
    const walk = await walkWorkspace(options.root);
    baseline.paths = walk.files;
    baseline.tooMany = walk.tooMany;
    baseline.unreadable = walk.unreadable;
    baseline.unknownPaths = walk.unknownPaths;
    if (options.source === 'memory' && !walk.tooMany) {
      await readRoomBytes(baseline);
    }
  } catch (error) {
    baseline.failed = error instanceof Error ? error.message : String(error);
  }
  return baseline;
}

/** Reads the bytes of every file in the room: at most 1 MB each and 32 MB together, smallest first. */
async function readRoomBytes(baseline: Baseline): Promise<void> {
  const room = [...baseline.paths.entries()]
    .filter(([rel]) => inScope(baseline.scope, rel))
    .sort((a, b) => a[1].size - b[1].size);
  let total = 0;
  for (const [rel, entry] of room) {
    if (entry.size > MAX_FILE_BYTES || total + entry.size > MAX_TOTAL_BYTES) {
      baseline.notStored.add(rel);
      continue;
    }
    try {
      const data = await fs.readFile(path.join(baseline.root, ...rel.split('/')));
      if (data.length > MAX_FILE_BYTES || total + data.length > MAX_TOTAL_BYTES) {
        baseline.notStored.add(rel);
        continue;
      }
      total += data.length;
      baseline.bytes.set(rel, data);
    } catch {
      baseline.notStored.add(rel);
    }
  }
}

// ---- Hook baselines --------------------------------------------------------------------------

/** The bridge's baselines/<session>/ name: characters outside [A-Za-z0-9_-] become _, cut to 80. */
export function hookSessionFolder(runtimeFolder: string, hookSessionId: string): string {
  return path.join(runtimeFolder, 'baselines', hookSessionId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80));
}

/** The folder of the session's current turn: baselines/<session>/<prompt count, at least 1>/. */
export async function hookTurnFolder(runtimeFolder: string, hookSessionId: string): Promise<string> {
  const sessionDir = hookSessionFolder(runtimeFolder, hookSessionId);
  let prompts = 0;
  try {
    const value: unknown = JSON.parse(await fs.readFile(path.join(sessionDir, 'turn.json'), 'utf8'));
    const n = typeof value === 'object' && value !== null ? (value as { prompts?: unknown }).prompts : undefined;
    prompts = typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 0;
  } catch {
    prompts = 0;
  }
  return path.join(sessionDir, String(Math.max(1, prompts)));
}

/** The copy file name the bridge uses: the first 16 hex digits of the SHA-256 of the relative path. */
export function hookCopyName(rel: string): string {
  return `${createHash('sha256').update(rel).digest('hex').slice(0, 16)}.bin`;
}

/** Reads the turn folder's index.json again, so writes made since the baseline are in it. */
export async function loadHookIndex(baseline: Baseline): Promise<void> {
  const hook = baseline.hook;
  if (hook === undefined) {
    return;
  }
  const index = new Map<string, HookIndexEntry>();
  try {
    const value: unknown = JSON.parse(await fs.readFile(path.join(hook.turnDir, 'index.json'), 'utf8'));
    if (Array.isArray(value)) {
      for (const row of value) {
        if (
          typeof row === 'object' &&
          row !== null &&
          typeof (row as HookIndexEntry).path === 'string' &&
          typeof (row as HookIndexEntry).existed === 'boolean' &&
          typeof (row as HookIndexEntry).size === 'number'
        ) {
          const entry = row as HookIndexEntry;
          if (!index.has(entry.path)) {
            index.set(entry.path, { path: entry.path, existed: entry.existed, size: entry.size });
          }
        }
      }
    }
  } catch {
    // No index means the bridge saw no write in this turn.
  }
  hook.index = index;
}

// ---- What the baseline knows -----------------------------------------------------------------

/** The folder prefix of a relative path, for the unreadable-folder check. */
function underUnreadable(baseline: Baseline, rel: string): boolean {
  return baseline.unreadable.some((dir) => rel === dir || rel.startsWith(`${dir}/`));
}

interface LowerNames {
  fixed: Map<string, string>;
  hookIndex: Map<string, HookIndexEntry> | undefined;
  hook: Map<string, string>;
}
const lowerNames = new WeakMap<Baseline, LowerNames>();

function lowerFor(baseline: Baseline): LowerNames {
  let names = lowerNames.get(baseline);
  if (names === undefined) {
    const fixed = new Map<string, string>();
    for (const set of [baseline.paths.keys(), baseline.bytes.keys(), baseline.notStored, baseline.unknownPaths]) {
      for (const name of set) {
        if (!fixed.has(name.toLowerCase())) fixed.set(name.toLowerCase(), name);
      }
    }
    names = { fixed, hookIndex: undefined, hook: new Map() };
    lowerNames.set(baseline, names);
  }
  const index = baseline.hook?.index;
  if (names.hookIndex !== index) {
    names.hookIndex = index;
    names.hook = new Map();
    for (const name of index?.keys() ?? []) {
      if (!names.hook.has(name.toLowerCase())) names.hook.set(name.toLowerCase(), name);
    }
  }
  return names;
}

function knownExactly(baseline: Baseline, rel: string): boolean {
  return (
    baseline.paths.has(rel) ||
    baseline.bytes.has(rel) ||
    baseline.notStored.has(rel) ||
    baseline.unknownPaths.has(rel) ||
    baseline.hook?.index.has(rel) === true
  );
}

/**
 * The spelling the baseline has for a path: the path itself when it knows it, else, on Windows
 * and macOS, the same name with other capitals. Undefined when the baseline never saw it.
 */
export function baselineName(baseline: Baseline, rel: string): string | undefined {
  if (knownExactly(baseline, rel)) {
    return rel;
  }
  if (!CASE_INSENSITIVE) {
    return undefined;
  }
  const names = lowerFor(baseline);
  const lower = rel.toLowerCase();
  return names.fixed.get(lower) ?? names.hook.get(lower);
}

/** The hook index key for a path, matching capitals on Windows and macOS. */
function hookKey(baseline: Baseline, rel: string): string | undefined {
  const index = baseline.hook?.index;
  if (index === undefined) {
    return undefined;
  }
  if (index.has(rel)) {
    return rel;
  }
  return CASE_INSENSITIVE ? lowerFor(baseline).hook.get(rel.toLowerCase()) : undefined;
}

/**
 * Whether a path existed at the baseline: true or false, or undefined when the baseline cannot
 * tell. Undo deletes a file only when this is false.
 */
export function existedAt(baseline: Baseline, rel: string): boolean | undefined {
  const key = hookKey(baseline, rel);
  const indexed = key === undefined ? undefined : baseline.hook?.index.get(key);
  if (indexed !== undefined) {
    return indexed.existed;
  }
  const name = baselineName(baseline, rel);
  if (name !== undefined && baseline.unknownPaths.has(name)) {
    return undefined;
  }
  if (name !== undefined && baseline.paths.has(name)) {
    return true;
  }
  if (baseline.tooMany || baseline.failed !== undefined) {
    return name !== undefined && (baseline.bytes.has(name) || baseline.notStored.has(name)) ? true : undefined;
  }
  if (isSkippedPath(rel) || underUnreadable(baseline, rel)) {
    return undefined;
  }
  return false;
}

/** The stored bytes of a file as it was at the baseline, or undefined when none were stored. */
export async function baselineBytes(baseline: Baseline, rel: string): Promise<Buffer | undefined> {
  const name = baselineName(baseline, rel) ?? rel;
  const held = baseline.bytes.get(name);
  if (held !== undefined) {
    return held;
  }
  const key = hookKey(baseline, rel);
  const entry = key === undefined ? undefined : baseline.hook?.index.get(key);
  if (baseline.hook === undefined || key === undefined || entry === undefined || !entry.existed) {
    return undefined;
  }
  try {
    const data = await fs.readFile(path.join(baseline.hook.turnDir, hookCopyName(key)));
    // A copy whose size differs from the index is a partial copy, so it is not used.
    return data.length === entry.size ? data : undefined;
  } catch {
    return undefined;
  }
}
// ---- Counting lines --------------------------------------------------------------------------

/** True when the first 8000 bytes hold a NUL byte. */
export function isBinary(data: Buffer): boolean {
  return data.subarray(0, 8000).includes(0);
}

function linesOf(data: Buffer): string[] {
  // latin1 maps each byte to one character, so equal bytes give equal lines for any encoding.
  const text = data.toString('latin1');
  if (text === '') {
    return [];
  }
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

const MAX_EDIT_DISTANCE = 3000;

/** The edit distance (insertions plus deletions) between two arrays, or undefined past `maxD`. */
function editDistance(a: number[], b: number[], maxD: number): number | undefined {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, maxD);
  const v = new Int32Array(2 * max + 2);
  for (let d = 0; d <= max; d += 1) {
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[max + k - 1] < v[max + k + 1])) {
        x = v[max + k + 1];
      } else {
        x = v[max + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x += 1;
        y += 1;
      }
      v[max + k] = x;
      if (x >= n && y >= m) {
        return d;
      }
    }
  }
  return undefined;
}

/** Lines added and removed going from `before` to `after`. */
export function countLines(before: Buffer, after: Buffer): { added: number; removed: number } {
  const a = linesOf(before);
  const b = linesOf(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start += 1;
  }
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const oldLines = a.slice(start, endA);
  const newLines = b.slice(start, endB);
  if (oldLines.length === 0 || newLines.length === 0) {
    return { added: newLines.length, removed: oldLines.length };
  }
  const ids = new Map<string, number>();
  const idOf = (line: string): number => {
    let id = ids.get(line);
    if (id === undefined) {
      id = ids.size;
      ids.set(line, id);
    }
    return id;
  };
  const x = oldLines.map(idOf);
  const y = newLines.map(idOf);
  const distance = editDistance(x, y, MAX_EDIT_DISTANCE);
  if (distance !== undefined) {
    const common = (x.length + y.length - distance) / 2;
    return { added: y.length - common, removed: x.length - common };
  }
  // Too different for the exact count: count lines that have no partner on the other side.
  const left = new Map<number, number>();
  for (const id of x) {
    left.set(id, (left.get(id) ?? 0) + 1);
  }
  let shared = 0;
  for (const id of y) {
    const available = left.get(id) ?? 0;
    if (available > 0) {
      left.set(id, available - 1);
      shared += 1;
    }
  }
  return { added: y.length - shared, removed: x.length - shared };
}

function countOf(data: Buffer): number {
  return linesOf(data).length;
}

// ---- Collecting changes ----------------------------------------------------------------------

/** Why a changed file cannot be put back, in words for the dossier. */
function whyNotRestorable(baseline: Baseline, rel: string): string {
  if (baseline.notStored.has(rel)) {
    return 'the original is too large to store';
  }
  if (baseline.hook !== undefined) {
    const entry = baseline.hook.index.get(rel);
    if (entry !== undefined && entry.size > MAX_FILE_BYTES) {
      return 'the original is too large to store';
    }
    return 'no copy of the original was saved';
  }
  return 'it is outside the room, so no copy was stored';
}

async function readCurrent(root: string, rel: string, size: number): Promise<Buffer | undefined> {
  if (size > MAX_COUNT_BYTES) {
    return undefined;
  }
  try {
    return await fs.readFile(path.join(root, ...rel.split('/')));
  } catch {
    return undefined;
  }
}

/**
 * The files a session changed: the differences inside its room, and every file it touched.
 * `touched` are paths as the agent reported them. Never throws.
 */
export async function collectChanges(baseline: Baseline, touched: readonly string[]): Promise<ReviewCollected> {
  try {
    return await collect(baseline, touched);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { files: [], undoable: false, undoNote: `Could not read the changes: ${reason}` };
  }
}

async function collect(baseline: Baseline, touchedRaw: readonly string[]): Promise<ReviewCollected> {
  const { root } = baseline;
  await loadHookIndex(baseline);

  const walk = baseline.tooMany || baseline.failed !== undefined ? undefined : await walkWorkspace(root);
  const current = walk !== undefined && !walk.tooMany ? walk.files : undefined;

  // On Windows and macOS the same file can be named with different capitals. Match on the
  // spelling the workspace really has, so a touched path is never mistaken for a new file.
  const spelling = new Map<string, string>();
  if (CASE_INSENSITIVE) {
    for (const rel of baseline.paths.keys()) spelling.set(rel.toLowerCase(), rel);
    for (const rel of current?.keys() ?? []) spelling.set(rel.toLowerCase(), rel);
  }
  const canonical = (rel: string): string => (CASE_INSENSITIVE ? (spelling.get(rel.toLowerCase()) ?? rel) : rel);

  const candidates = new Set<string>();
  for (const raw of touchedRaw) {
    const rel = normalizeTouched(root, raw);
    if (rel !== undefined) {
      candidates.add(canonical(rel));
    }
  }
  const touchedSet = new Set(candidates);

  if (current !== undefined) {
    for (const [rel, now] of current) {
      if (!inScope(baseline.scope, rel)) continue;
      const before = baseline.paths.get(rel);
      if (before === undefined || before.size !== now.size || before.mtimeMs !== now.mtimeMs) {
        candidates.add(rel);
      }
    }
    for (const rel of baseline.paths.keys()) {
      if (inScope(baseline.scope, rel) && !current.has(rel) && canonical(rel) === rel) {
        candidates.add(rel);
      }
    }
  }

  const files: ChangedFile[] = [];
  const ordered = [...candidates].sort();
  let truncated = false;
  for (const rel of ordered) {
    if (files.length >= MAX_CHANGES) {
      truncated = true;
      break;
    }
    const change = await describe(baseline, rel, current, touchedSet.has(rel));
    if (change !== undefined) {
      files.push(change);
    }
  }

  let undoNote = '';
  let undoable = files.some((file) => file.restorable);
  if (baseline.failed !== undefined) {
    undoable = false;
    undoNote = `Undo is off: the baseline could not be taken (${baseline.failed}).`;
  } else if (baseline.tooMany) {
    undoable = false;
    undoNote = `Undo is off: the workspace has more than ${MAX_PATH_FILES.toLocaleString('en-US')} files.`;
  } else {
    const stuck = files.filter((file) => !file.restorable);
    if (stuck.length > 0) {
      const named = stuck.slice(0, 3).map((file) => file.path).join(', ');
      const more = stuck.length > 3 ? ` and ${stuck.length - 3} more` : '';
      undoNote = `Undo cannot restore ${named}${more}.`;
    }
    if (truncated) {
      undoNote = `${undoNote} Only the first ${MAX_CHANGES} changed files are listed.`.trim();
    }
  }
  return { files, undoable, undoNote };
}

/** Describes one candidate path, or returns undefined when it did not change. */
async function describe(
  baseline: Baseline,
  rel: string,
  current: Map<string, PathEntry> | undefined,
  wasTouched: boolean,
): Promise<ChangedFile | undefined> {
  const { root } = baseline;
  const absolute = absoluteInside(root, rel);
  if (absolute === undefined) {
    return undefined;
  }
  const linked = await goesThroughLink(root, rel);

  let now: PathEntry | undefined = current?.get(rel);
  if (now === undefined) {
    // Not in the walk: a skipped folder, a missing file, or a path the walk did not enter.
    try {
      const stat = await fs.lstat(absolute);
      if (!stat.isFile()) {
        return undefined;
      }
      now = { size: stat.size, mtimeMs: stat.mtimeMs };
    } catch {
      now = undefined;
    }
  }

  const existed = linked ? undefined : existedAt(baseline, rel);
  const before = await baselineBytes(baseline, rel);

  const file = (partial: Pick<ChangedFile, 'kind'> & Partial<ChangedFile>): ChangedFile => ({
    path: rel,
    added: 0,
    removed: 0,
    counted: false,
    binary: false,
    restorable: false,
    ...partial,
  });

  if (now === undefined) {
    if (existed === false) {
      return undefined; // made and removed again
    }
    if (existed === undefined && before === undefined && !wasTouched) {
      return undefined;
    }
    const gone = file({ kind: 'deleted', restorable: before !== undefined });
    if (before === undefined) {
      gone.reason = whyNotRestorable(baseline, rel);
      return gone;
    }
    if (isBinary(before)) {
      return { ...gone, counted: true, binary: true };
    }
    return { ...gone, counted: true, removed: countOf(before) };
  }

  const after = await readCurrent(root, rel, now.size);

  if (existed === false) {
    const made = file({ kind: 'created', restorable: true });
    if (after === undefined) {
      return made;
    }
    if (isBinary(after)) {
      return { ...made, counted: true, binary: true };
    }
    return { ...made, counted: true, added: countOf(after) };
  }

  // A case-only rename: the baseline knew this file under other capitals. Equal bytes do not
  // hide it, because Undo has to give the original name back.
  const from = linked ? undefined : baselineName(baseline, rel);
  if (from !== undefined && from !== rel) {
    const renamed = file({ kind: 'modified', renamedFrom: from, restorable: before !== undefined });
    if (before === undefined) {
      renamed.reason = whyNotRestorable(baseline, from);
      return renamed;
    }
    if (after === undefined) {
      return renamed;
    }
    if (isBinary(before) || isBinary(after)) {
      return { ...renamed, counted: true, binary: true };
    }
    return { ...renamed, counted: true, ...countLines(before, after) };
  }

  if (before !== undefined) {
    if (after !== undefined && before.equals(after)) {
      return undefined;
    }
    const changed = file({ kind: 'modified', restorable: true });
    if (after === undefined) {
      return changed;
    }
    if (isBinary(before) || isBinary(after)) {
      return { ...changed, counted: true, binary: true };
    }
    return { ...changed, counted: true, ...countLines(before, after) };
  }

  // No stored original. A file whose size and time still match the baseline did not change.
  const stat = baseline.paths.get(rel);
  if (stat !== undefined && stat.size === now.size && stat.mtimeMs === now.mtimeMs) {
    return undefined;
  }
  const unknown = file({ kind: 'modified' });
  unknown.reason = whyNotRestorable(baseline, rel);
  return unknown;
}

// ---- Reading a baseline for display ----------------------------------------------------------

export type BaselineView =
  | { kind: 'text'; text: string }
  | { kind: 'binary'; size: number }
  | { kind: 'absent' }
  | { kind: 'unknown' };

/** The baseline side of a diff: its text, or why there is none. */
export async function viewBaseline(baseline: Baseline, rel: string): Promise<BaselineView> {
  await loadHookIndex(baseline);
  const bytes = await baselineBytes(baseline, rel);
  if (bytes === undefined) {
    return existedAt(baseline, rel) === false ? { kind: 'absent' } : { kind: 'unknown' };
  }
  if (isBinary(bytes)) {
    return { kind: 'binary', size: bytes.length };
  }
  try {
    return { kind: 'text', text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { kind: 'text', text: bytes.toString('latin1') };
  }
}
