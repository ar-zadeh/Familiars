// The event lines that the Bridge_Script appends to events.jsonl, and the pure helpers that read
// and describe them. The bridge and the extension both use this file, so it imports nothing.

/** One hook event that is not a permission request. Short keys keep each line small. */
export interface HookLine {
  v: 1;
  t: number;
  ev: 'hook';
  /** payload.hook_event_name */
  trg: string;
  /** argv[2]: session | prompt | task | stop | read | write | shell | web | mcp */
  cat: string;
  /** payload.session_id */
  sid: string;
  /** env KIRO_FAMILIARS_SESSION, '' when unset */
  own: string;
  /** Relative to the workspace root, or to oot when that is set. '/' separators. */
  paths: string[];
  /** Set only for a chat in a folder outside the workspace: the absolute folder that paths are relative to. */
  root?: string;
  /** payload.tool_name, or '' */
  tool: string;
  /** tool_input.command, cut to 200 characters */
  cmd: string;
  /** payload.prompt, whitespace collapsed, cut to 240 characters */
  prompt: string;
  /** For the ask category: the question text of a user_input call, cut to 400 characters. */
  q?: string;
  /** For the ask category: the option titles of a user_input call, at most 8, each cut to 80 characters. */
  opts?: string[];
}

/** A PermissionRequest that the bridge recorded and is waiting to answer. */
export interface ApprovalNeededLine {
  v: 1;
  t: number;
  ev: 'approval_needed';
  trg: 'PermissionRequest';
  cat: 'permission';
  sid: string;
  own: string;
  /** Request id: a UUID that names the decision file. */
  rid: string;
  tool: string;
  paths: string[];
  /** As on HookLine. */
  root?: string;
  cmd: string;
  /** approvalAction(tool, paths, cmd) */
  summary: string;
}

/** The bridge stopped waiting for a request without a decision. */
export interface ApprovalExpiredLine {
  v: 1;
  t: number;
  ev: 'approval_expired';
  sid: string;
  rid: string;
}

export type BridgeEvent = HookLine | ApprovalNeededLine | ApprovalExpiredLine;

/** Collapses every run of whitespace to one space and trims both ends. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * Reads one line of events.jsonl. Returns undefined for invalid JSON, a version other than 1,
 * an unknown event, a field of the wrong type, or an empty session id.
 * The result holds only the fields named in the interfaces above.
 */
export function parseEventLine(line: string): BridgeEvent | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (!isRecord(value) || value.v !== 1) return undefined;

  const { t, ev, sid } = value;
  if (typeof t !== 'number' || typeof sid !== 'string' || sid === '') return undefined;

  if (ev === 'hook') {
    const { trg, cat, own, paths, tool, cmd, prompt, root, q, opts } = value;
    if (
      typeof trg !== 'string' ||
      typeof cat !== 'string' ||
      typeof own !== 'string' ||
      !isStringArray(paths) ||
      typeof tool !== 'string' ||
      typeof cmd !== 'string' ||
      typeof prompt !== 'string' ||
      (root !== undefined && typeof root !== 'string')
    ) {
      return undefined;
    }
    const line: HookLine =
      root === undefined
        ? { v: 1, t, ev, trg, cat, sid, own, paths, tool, cmd, prompt }
        : { v: 1, t, ev, trg, cat, sid, own, paths, root, tool, cmd, prompt };
    // A question field of the wrong type is dropped, and the line still counts.
    if (typeof q === 'string') line.q = q;
    if (isStringArray(opts)) line.opts = opts;
    return line;
  }

  if (ev === 'approval_needed') {
    const { trg, cat, own, rid, tool, paths, cmd, summary, root } = value;
    if (
      trg !== 'PermissionRequest' ||
      cat !== 'permission' ||
      typeof own !== 'string' ||
      typeof rid !== 'string' ||
      typeof tool !== 'string' ||
      !isStringArray(paths) ||
      typeof cmd !== 'string' ||
      typeof summary !== 'string' ||
      (root !== undefined && typeof root !== 'string')
    ) {
      return undefined;
    }
    return root === undefined
      ? { v: 1, t, ev, trg, cat, sid, own, rid, tool, paths, cmd, summary }
      : { v: 1, t, ev, trg, cat, sid, own, rid, tool, paths, root, cmd, summary };
  }

  if (ev === 'approval_expired') {
    const { rid } = value;
    if (typeof rid !== 'string') return undefined;
    return { v: 1, t, ev, sid, rid };
  }

  return undefined;
}

/**
 * Makes text one line of at most `max` characters: whitespace is collapsed and trimmed, and
 * longer text is cut and ends with an ellipsis (counted inside `max`).
 */
export function clip(text: string, max: number): string {
  const flat = oneLine(text);
  if (max <= 0) return '';
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max - 1).trimEnd()}…`;
}

/**
 * The one-line description of what an approval request asks for:
 * `edit <first path>`, else ``run `<command>` `` (command cut to 60 characters), else `use <tool>`.
 */
export function approvalAction(tool: string, paths: string[], cmd: string): string {
  const path = paths.length > 0 ? oneLine(paths[0]) : '';
  if (path !== '') return `edit ${path}`;

  const command = clip(cmd, 60);
  if (command !== '') return `run \`${command}\``;

  const name = oneLine(tool);
  return `use ${name === '' ? 'a tool' : name}`;
}
