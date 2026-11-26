// The only place that defines the status rules: which sessions still work, which room status
// wins, lantern colours, plaque labels and tool classification.
// Plain TypeScript: no vscode, no DOM, no node: imports.

import type { RoomStatus, Session, SessionState } from './types';

export type ToolKind = 'reading' | 'editing' | 'running-command' | 'thinking';

const NOT_STILL_WORKING: ReadonlySet<SessionState> = new Set<SessionState>([
  'done',
  'in-review',
  'celebrating',
  'departing',
  // A failed run has ended: it holds no seat until the user follows up.
  'error-recovery',
]);

/**
 * True while an agent session is still doing work. 'waiting-answer' is not in the list above, so a
 * familiar that waits for an answer still counts as working: it keeps its slot. Stop frees it.
 * A run that failed has stopped, so it is not working.
 */
export function isStillWorking(state: SessionState): boolean {
  return !NOT_STILL_WORKING.has(state);
}

/** Highest priority first. */
export const ROOM_STATUS_PRIORITY: readonly RoomStatus[] = [
  'approval',
  // A question needs the user as much as an approval does. A room with both shows the approval.
  'question',
  'ready',
  'error',
  'working',
  'summoning',
  'idle',
];

/** States with a fixed room status. Other still-working states map to working. */
const FIXED_ROOM_STATUS: Partial<Record<SessionState, RoomStatus>> = {
  'waiting-approval': 'approval',
  'waiting-answer': 'question',
  done: 'ready',
  'error-recovery': 'error',
  spawning: 'summoning',
  'hood-reveal': 'summoning',
};

/**
 * The room status of a set of sessions: the highest priority status any session gives.
 * Sessions in in-review, celebrating or departing give no status. No sessions means idle.
 */
export function roomStatus(sessions: readonly Session[]): RoomStatus {
  const present = new Set<RoomStatus>();
  for (const session of sessions) {
    const fixed = FIXED_ROOM_STATUS[session.state];
    if (fixed) {
      present.add(fixed);
    } else if (isStillWorking(session.state)) {
      present.add('working');
    }
  }
  return ROOM_STATUS_PRIORITY.find((status) => present.has(status)) ?? 'idle';
}

/** Lantern glass colours from art-direction.md (Status = light). */
export const STATUS_COLOURS: Record<RoomStatus, string> = {
  approval: '#ff8da2',
  question: '#b9aaff',
  ready: '#86e3b4',
  error: '#e5533d',
  working: '#f2a541',
  summoning: '#b8a9ff',
  idle: '#2c2631',
};

/** Room label text from art-direction.md. `workingCount` fills the N in working. */
export function plaqueText(status: RoomStatus, workingCount: number): string {
  switch (status) {
    case 'approval':
      return 'NEEDS YOUR NOD';
    case 'question':
      return 'HAS A QUESTION';
    case 'ready':
      return 'READY FOR REVIEW';
    case 'error':
      return 'HIT A SNAG';
    case 'working':
      return `${workingCount} AT WORK`;
    case 'summoning':
      return 'SUMMONING';
    case 'idle':
      return 'QUIET';
  }
}

const TOOL_STEMS: ReadonlyArray<readonly [ToolKind, readonly string[]]> = [
  ['reading', ['read', 'grep', 'glob', 'search', 'list', 'fetch']],
  ['editing', ['write', 'edit', 'create', 'replace', 'patch', 'delete', 'move']],
  ['running-command', ['bash', 'shell', 'execute', 'command', 'run']],
];

/**
 * Classifies a tool name or kind, case-insensitively. Each word in the name (split on
 * non-letters and camelCase boundaries) is matched by its start, so `readFile` and
 * `fs_write` match, but `thread` does not match `read`. Unknown names are thinking.
 */
export function classifyTool(nameOrKind: string): ToolKind {
  const words = nameOrKind
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/);
  for (const [kind, stems] of TOOL_STEMS) {
    if (words.some((word) => stems.some((stem) => word.startsWith(stem)))) {
      return kind;
    }
  }
  return 'thinking';
}

/**
 * The tool kind for a hook category. Classifies by category only, never by tool name or title:
 * `read` and `web` read, `write` edits, `shell` runs a command. Any other category is thinking.
 */
export function hookToolKind(category: string): ToolKind {
  switch (category) {
    case 'read':
    case 'web':
      return 'reading';
    case 'write':
      return 'editing';
    case 'shell':
      return 'running-command';
    default:
      return 'thinking';
  }
}

const COMMAND_MAX = 60;

function shortCommand(command: string): string {
  const first = command.split(/\r?\n/)[0].replace(/\s+/g, ' ').trim();
  return first.length > COMMAND_MAX ? `${first.slice(0, COMMAND_MAX - 1)}\u2026` : first;
}

/**
 * The status line for a tool activity. `file` is the path to show, `command` the command to show.
 * Thinking has no target.
 */
export function toolStatusLine(kind: ToolKind, target: { file?: string; command?: string } = {}): string {
  switch (kind) {
    case 'reading':
      return target.file ? `Reading ${target.file}` : 'Reading the code';
    case 'editing':
      return target.file ? `Editing ${target.file}` : 'Editing files';
    case 'running-command':
      return target.command ? `Running \`${shortCommand(target.command)}\`` : 'Running a command';
    case 'thinking':
      return 'Thinking it through';
  }
}
