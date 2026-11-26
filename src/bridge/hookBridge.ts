// The Bridge_Script. Kiro runs `node hook-bridge.cjs <category>` for each hook event and writes the
// hook payload to stdin. While Kiro Familiars is open (a fresh heartbeat), it appends one line to
// the run-time event log. Otherwise it exits 0 at once. It prints nothing and makes no network
// request. Node built-ins only, and it imports only the shared helper files below.

import { createHash, randomUUID } from 'node:crypto';
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  type Stats,
} from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  approvalAction,
  clip,
  type ApprovalExpiredLine,
  type ApprovalNeededLine,
  type HookLine,
} from '../shared/hookEvents';
import { findRuntime, isFresh, isRecord, readJson } from '../shared/runtimeLookup';

/** Safety_Timer: exit 0 after this long, so a hung read never stalls Kiro. */
const SAFETY_MS = 2500;
const COMMAND_MAX = 200;
const PROMPT_MAX = 240;
const ASK_QUESTION_MAX = 400;
const ASK_OPTIONS_MAX = 8;
const ASK_OPTION_MAX = 80;
/** Files over this size are indexed but not copied. */
const BASELINE_MAX_BYTES = 1048576;
const SID_MAX = 80;
/** How often a waiting approval checks for its decision file. */
const POLL_MS = 250;
/** The heartbeat is re-read on every fourth poll, which is once a second. */
const HEARTBEAT_EVERY = 4;
/** Expire a request after this long. Kiro's approval hook times out at 600 s, so this comes first. */
const WAIT_MS = 585000;
const DENIED_MESSAGE = 'Denied from Kiro Familiars';

type Record_ = Record<string, unknown>;

/** One row of a turn folder's index.json. */
interface BaselineEntry {
  path: string;
  existed: boolean;
  size: number;
}

function main(): void {
  const safety = setTimeout(exit, SAFETY_MS);
  readStdin((text) => {
    try {
      handle(text, safety);
    } catch {
      exit();
    }
  });
}

/** Exits with status 0. Every path ends here, so Kiro never sees a failure from the bridge. */
function exit(): never {
  process.exit(0);
}

function readStdin(done: (text: string) => void): void {
  const chunks: Buffer[] = [];
  process.stdin.on('data', (chunk: Buffer) => chunks.push(chunk));
  process.stdin.on('end', () => done(Buffer.concat(chunks).toString('utf8')));
  process.stdin.on('error', exit);
}

function handle(text: string, safety: ReturnType<typeof setTimeout>): void {
  // Invalid JSON throws here and the caller exits 0 without output.
  const payload: unknown = JSON.parse(text);
  if (!isRecord(payload)) return exit();

  const cwd = textOf(payload.cwd);
  if (cwd === '') return exit();

  const found = findRuntime(cwd);
  if (!found) return exit();
  const { root, folder, heartbeat, outside } = found;

  const sid = textOf(payload.session_id);
  if (sid === '') return exit();

  if (payload.hook_event_name === 'PermissionRequest') {
    return permission(payload, { cwd, root, outside, folder, sid, heartbeat, safety });
  }

  const toolInput: Record_ = isRecord(payload.tool_input) ? payload.tool_input : {};
  const cat = process.argv[2] ?? '';
  const paths = targetPaths(toolInput, cwd, root);
  // The ask category: a user_input call. The question and its option titles tell the studio that
  // this chat waits in Kiro's own chat. Nothing is printed, so Kiro asks as it always did.
  const asked =
    cat === 'ask'
      ? {
          q: clip(textOf(toolInput.question), ASK_QUESTION_MAX),
          opts: (Array.isArray(toolInput.options) ? toolInput.options : [])
            .map((option: unknown) => (typeof option === 'string' ? option : isRecord(option) ? textOf(option.title) : ''))
            .filter((title: string) => title !== '')
            .slice(0, ASK_OPTIONS_MAX)
            .map((title: string) => clip(title, ASK_OPTION_MAX)),
        }
      : {};
  const line: HookLine = {
    v: 1,
    t: Date.now(),
    ev: 'hook',
    trg: textOf(payload.hook_event_name),
    cat,
    sid,
    own: process.env.KIRO_FAMILIARS_SESSION ?? '',
    paths,
    ...(outside ? { root } : {}),
    tool: textOf(payload.tool_name),
    cmd: clip(textOf(toolInput.command), COMMAND_MAX),
    prompt: clip(textOf(payload.prompt), PROMPT_MAX),
    ...asked,
  };

  // Only a fresh heartbeat reaches this point, so the folder is created only for a running studio.
  mkdirSync(folder, { recursive: true });
  // Baseline work comes before the append, so a line the core sees implies its baseline exists.
  if (cat === 'prompt') bumpTurn(sessionFolder(folder, sid));
  if (payload.hook_event_name === 'PreToolUse' && cat === 'write') {
    // A path outside the root stays in the event for the host to place, but it has no baseline here.
    baseline(folder, root, sid, paths.filter((rel) => !isOutside(rel)));
  }
  appendFileSync(join(folder, 'events.jsonl'), JSON.stringify(line) + '\n');
  exit();
}

interface PermissionContext {
  cwd: string;
  root: string;
  /** True when `root` is an outside room folder, so the event names it. */
  outside: boolean;
  folder: string;
  sid: string;
  heartbeat: Record_;
  safety: ReturnType<typeof setTimeout>;
}

/**
 * PermissionRequest: records an approval request, then waits for its decision file. Kiro only
 * gets an answer on stdout when there is a decision. Every other path exits 0 with no output, so
 * Kiro shows its own prompt.
 */
function permission(payload: Record_, ctx: PermissionContext): void {
  const { cwd, root, outside, folder, sid, heartbeat, safety } = ctx;
  if (heartbeat.approvalGate !== true || heartbeat.panelOpen !== true) return exit();

  const own = process.env.KIRO_FAMILIARS_SESSION ?? '';
  // Our own run with trust-all never asks, so the bridge stays out of it.
  if (own !== '' && process.env.KIRO_FAMILIARS_TRUST_ALL === '1') return exit();

  // The wait can be long, so the Safety_Timer must not end it.
  clearTimeout(safety);

  const rid = randomUUID();
  const perm: Record_ = isRecord(payload.permission) ? payload.permission : {};
  const capability = textOf(perm.capability);
  const paths = capability === 'fs_write' ? targetPaths({ path: perm.resource }, cwd, root) : [];
  const cmd = capability === 'shell' ? clip(textOf(perm.command), COMMAND_MAX) : '';
  const tool = textOf(payload.tool_name);

  const line: ApprovalNeededLine = {
    v: 1,
    t: Date.now(),
    ev: 'approval_needed',
    trg: 'PermissionRequest',
    cat: 'permission',
    sid,
    own,
    rid,
    tool,
    paths,
    ...(outside ? { root } : {}),
    cmd,
    summary: approvalAction(tool, paths, cmd),
  };
  appendFileSync(join(folder, 'events.jsonl'), JSON.stringify(line) + '\n');
  waitForDecision(folder, rid, sid);
}

/**
 * Polls for the decision file every 250 ms. An allow or deny is answered on stdout and exits.
 * Every second the heartbeat is re-read: a stale heartbeat or a closed panel expires the request.
 * After 585 s the request expires too.
 */
function waitForDecision(folder: string, rid: string, sid: string): void {
  const decisionFile = join(folder, 'decisions', `${rid}.json`);
  const heartbeatFile = join(folder, 'heartbeat.json');
  const start = Date.now();
  let polls = 0;

  const timer = setInterval(() => {
    try {
      polls += 1;
      const decision = readDecision(decisionFile);
      if (decision !== undefined) {
        clearInterval(timer);
        removeQuietly(decisionFile);
        // 'pass': the host will not hold this request, so Kiro shows its own prompt.
        if (decision === 'pass') return exit();
        process.stdout.write(answerFor(decision), () => exit());
        return;
      }

      const now = Date.now();
      if (now - start >= WAIT_MS) return expire(timer, folder, sid, rid);
      if (polls % HEARTBEAT_EVERY === 0) {
        const heartbeat = readJson(heartbeatFile);
        if (!isFresh(heartbeat, now) || heartbeat.panelOpen !== true) {
          return expire(timer, folder, sid, rid);
        }
      }
    } catch {
      exit();
    }
  }, POLL_MS);
}

/** The answer in a decision file, or undefined when the file is missing, invalid or has no answer. 'pass' means print nothing. */
function readDecision(file: string): 'allow' | 'deny' | 'pass' | undefined {
  const value = readJson(file);
  const decision = isRecord(value) ? value.decision : undefined;
  return decision === 'allow' || decision === 'deny' || decision === 'pass' ? decision : undefined;
}

/** The exact answer JSON from kiro-platform.md. */
function answerFor(decision: 'allow' | 'deny'): string {
  const behavior =
    decision === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message: DENIED_MESSAGE };
  return JSON.stringify({ hookSpecificOutput: { decision: behavior } });
}

/** Records that a request expired without a decision. Prints nothing. */
function expire(
  timer: ReturnType<typeof setInterval>,
  folder: string,
  sid: string,
  rid: string,
): never {
  clearInterval(timer);
  const line: ApprovalExpiredLine = { v: 1, t: Date.now(), ev: 'approval_expired', sid, rid };
  appendFileSync(join(folder, 'events.jsonl'), JSON.stringify(line) + '\n');
  return exit();
}

/**
 * The target paths of a tool call, as paths relative to the workspace root with '/' separators.
 * Reads `path`, `file_path` and `paths`. A path outside the root is kept as an absolute path with
 * '/' separators, so the host can decide its room. The root itself is dropped.
 */
function targetPaths(toolInput: Record_, cwd: string, root: string): string[] {
  const raw: unknown[] = [toolInput.path, toolInput.file_path];
  if (Array.isArray(toolInput.paths)) raw.push(...toolInput.paths);

  const paths: string[] = [];
  for (const value of raw) {
    if (typeof value !== 'string' || value === '') continue;
    const rel = relative(root, resolve(cwd, value));
    if (rel === '') continue;
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) {
      paths.push(resolve(cwd, value).split(sep).join('/'));
      continue;
    }
    paths.push(rel.split(sep).join('/'));
  }
  return paths;
}

/** True for a path that targetPaths kept as absolute: it starts with '/' or a drive letter. */
function isOutside(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:\//.test(path);
}

/** baselines/<sid>/ in the Runtime_Folder. The session id is cleaned to [A-Za-z0-9_-] and cut to 80 characters. */
function sessionFolder(folder: string, sid: string): string {
  const clean = sid.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, SID_MAX);
  return join(folder, 'baselines', clean);
}

/** The prompt count in turn.json. A missing or invalid file counts as 0. */
function promptCount(sidDir: string): number {
  const value = readJson(join(sidDir, 'turn.json'));
  const n = isRecord(value) ? value.prompts : undefined;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

/** UserPromptSubmit: one more prompt for this session, so the next turn folder is new. */
function bumpTurn(sidDir: string): void {
  mkdirSync(sidDir, { recursive: true });
  writeJsonAtomic(join(sidDir, 'turn.json'), { prompts: promptCount(sidDir) + 1 });
}

/**
 * Copies each target before a write into baselines/<sid>/<turn>/. A path that the index already
 * holds keeps its earlier entry.
 */
function baseline(folder: string, root: string, sid: string, paths: string[]): void {
  if (paths.length === 0) return;
  const sidDir = sessionFolder(folder, sid);
  const turnDir = join(sidDir, String(Math.max(1, promptCount(sidDir))));
  mkdirSync(turnDir, { recursive: true });

  const indexFile = join(turnDir, 'index.json');
  const index = readIndex(indexFile);
  for (const rel of paths) {
    if (index.some((entry) => entry.path === rel)) continue;
    index.push(copyTarget(root, turnDir, rel));
  }
  writeJsonAtomic(indexFile, index);
}

/**
 * Describes one target and copies its bytes when the rules allow it. A copy that fails leaves
 * the entry in the index with no .bin file, so Undo reports the file as not undone.
 */
function copyTarget(root: string, turnDir: string, rel: string): BaselineEntry {
  const abs = join(root, rel);
  let st: Stats;
  try {
    st = statSync(abs);
  } catch (err) {
    // Any stat error other than "missing" counts as existing with no copy, so Undo never deletes
    // a file the bridge could not see.
    return { path: rel, existed: !isMissing(err), size: 0 };
  }

  const entry: BaselineEntry = { path: rel, existed: true, size: st.size };
  const skip =
    !st.isFile() || st.size > BASELINE_MAX_BYTES || basename(rel).toLowerCase().startsWith('.env');
  if (skip) return entry;

  const copy = join(turnDir, copyName(rel) + '.bin');
  try {
    copyFileSync(abs, copy);
  } catch {
    removeQuietly(copy); // a partial copy must not look like a valid baseline
  }
  return entry;
}

/** The copy file name: the first 16 hex digits of the SHA-256 of the relative path. */
function copyName(rel: string): string {
  return createHash('sha256').update(rel).digest('hex').slice(0, 16);
}

function readIndex(file: string): BaselineEntry[] {
  const value = readJson(file);
  return Array.isArray(value) ? value.filter(isBaselineEntry) : [];
}

function isBaselineEntry(value: unknown): value is BaselineEntry {
  return (
    isRecord(value) &&
    typeof value.path === 'string' &&
    typeof value.existed === 'boolean' &&
    typeof value.size === 'number'
  );
}

/** Writes through a temp file and renames it into place, so a reader never sees half a file. */
function writeJsonAtomic(file: string, value: unknown): void {
  const tmp = file + '.tmp';
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, file);
}

function isMissing(err: unknown): boolean {
  const code = isRecord(err) ? err.code : undefined;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function removeQuietly(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    // Nothing to remove.
  }
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

main();
