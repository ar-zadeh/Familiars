// Turns the lines of `kiro-cli chat --output-format stream-json` into events. Pure: no vscode,
// no node: imports, no I/O. The line shapes come from the recordings in tests/fixtures/kiro-cli/,
// where every line is { "type": ..., "data": ... }.

import { clipAtWord, stripMarkdown } from '../shared/markdown';
import { classifyTool } from '../shared/status';
import type { ToolKind } from '../shared/status';
import type { ModelInfo } from '../shared/types';

// The status line moved to shared/status.ts. Re-exported so existing imports keep working.
export { toolStatusLine } from '../shared/status';

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed';

export type StreamEvent =
  /** The run began. */
  | { type: 'run-started' }
  /** The kiro session id, reported once, the first time a line carries it. */
  | { type: 'session'; sessionId: string }
  /** A tool call or an update of one. `kind` comes from the ACP kind, never from the title. */
  | {
      type: 'tool';
      id: string;
      acpKind: string;
      kind: ToolKind;
      status: ToolStatus;
      title: string;
      /** Paths from the tool's locations. Absolute, as kiro-cli sends them. */
      files: string[];
      command?: string;
    }
  /** A piece of the agent's answer. */
  | { type: 'text'; text: string }
  /** The agent is reasoning. The text is not kept. */
  | { type: 'thought' }
  /** Context window use, 0 to 100. */
  | { type: 'context'; percent: number }
  /** The session config: the model in use, and the models it lists with rates and effort levels. */
  | { type: 'models'; current: string; models: ModelInfo[] }
  | { type: 'error'; message: string }
  | { type: 'finished'; sessionId?: string; success: boolean; status: string; finalText: string; error?: string };

export interface StreamParser {
  /** Parses one line of stdout. A line that is not a JSON object, or is not understood, gives []. */
  parse(line: string): StreamEvent[];
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** File paths from a tool's rawInput. The field name varies by tool. */
function pathsFromInput(raw: unknown): string[] {
  if (!isObject(raw)) {
    return [];
  }
  const found: string[] = [];
  for (const key of ['path', 'file_path', 'filePath', 'target_path']) {
    const value = str(raw[key]);
    if (value) {
      found.push(value);
    }
  }
  if (Array.isArray(raw.paths)) {
    for (const value of raw.paths) {
      if (typeof value === 'string' && value) {
        found.push(value);
      }
    }
  }
  return found;
}

function pathsFromLocations(locations: unknown): string[] {
  if (!Array.isArray(locations)) {
    return [];
  }
  const found: string[] = [];
  for (const location of locations) {
    const value = isObject(location) ? str(location.path) : undefined;
    if (value) {
      found.push(value);
    }
  }
  return found;
}

function unique(list: string[]): string[] {
  return [...new Set(list)];
}

function errorText(value: unknown): string | undefined {
  if (typeof value === 'string' && value !== '') {
    return value;
  }
  if (isObject(value)) {
    return str(value.message) || undefined;
  }
  return undefined;
}

/** The model option of a session config, as a models event. */
function modelsOf(options: unknown): StreamEvent | undefined {
  if (!Array.isArray(options)) {
    return undefined;
  }
  const option = options.find((candidate) => isObject(candidate) && (candidate.id === 'model' || candidate.category === 'model'));
  if (!isObject(option) || typeof option.currentValue !== 'string' || !Array.isArray(option.options)) {
    return undefined;
  }
  const models: ModelInfo[] = [];
  for (const raw of option.options) {
    if (!isObject(raw) || typeof raw.value !== 'string') {
      continue;
    }
    const meta = isObject(raw._meta) && isObject(raw._meta.kiro) ? raw._meta.kiro : {};
    const levels = Array.isArray(meta.effortLevels) ? meta.effortLevels.filter((level): level is string => typeof level === 'string') : [];
    models.push({
      id: raw.value,
      description: str(raw.description) ?? '',
      rate: typeof meta.rateMultiplier === 'number' ? meta.rateMultiplier : 1,
      // hasEffort says whether the model takes an effort level at all.
      effort: meta.hasEffort === true ? levels : [],
    });
  }
  return { type: 'models', current: option.currentValue, models };
}

interface KnownTool {
  acpKind: string;
  files: string[];
  command?: string;
}

/**
 * Creates a parser for one kiro-cli process. It keeps the kind, files and command of each tool
 * call by id, because a tool_call_update does not repeat them.
 */
export function createStreamParser(): StreamParser {
  const tools = new Map<string, KnownTool>();
  let sessionSeen = false;

  const sessionEvent = (id: unknown): StreamEvent[] => {
    const sessionId = str(id);
    if (sessionSeen || !sessionId) {
      return [];
    }
    sessionSeen = true;
    return [{ type: 'session', sessionId }];
  };

  const toolEvent = (update: Json, isCall: boolean): StreamEvent[] => {
    const id = str(update.toolCallId);
    if (!id) {
      return [];
    }
    const known = tools.get(id);
    const acpKind = str(update.kind) ?? known?.acpKind ?? 'other';
    const files = unique([
      ...pathsFromLocations(update.locations),
      ...(isObject(update.rawInput) && !Array.isArray(update.locations) ? pathsFromInput(update.rawInput) : []),
    ]);
    const rawInput = isObject(update.rawInput) ? update.rawInput : undefined;
    const command = str(rawInput?.command) ?? known?.command;
    const remembered: KnownTool = { acpKind, files: files.length > 0 ? files : (known?.files ?? []), command };
    tools.set(id, remembered);
    const given = str(update.status);
    const status: ToolStatus =
      given === 'pending' || given === 'in_progress' || given === 'completed' || given === 'failed'
        ? given
        : isCall
          ? 'pending'
          : 'in_progress';
    const event: StreamEvent = {
      type: 'tool',
      id,
      acpKind,
      kind: classifyTool(acpKind),
      status,
      title: str(update.title) ?? '',
      files: remembered.files,
    };
    if (command !== undefined) {
      event.command = command;
    }
    return [event];
  };

  const sessionUpdate = (data: Json): StreamEvent[] => {
    const events = sessionEvent(data.sessionId);
    const update = data.update;
    if (!isObject(update)) {
      return events;
    }
    switch (update.sessionUpdate) {
      case 'tool_call':
        return [...events, ...toolEvent(update, true)];
      case 'tool_call_update':
        return [...events, ...toolEvent(update, false)];
      case 'agent_message_chunk': {
        const content = update.content;
        const text = isObject(content) ? str(content.text) : undefined;
        return text ? [...events, { type: 'text', text }] : events;
      }
      case 'agent_thought_chunk':
        return [...events, { type: 'thought' }];
      case 'config_option_update': {
        const found = modelsOf(update.configOptions);
        return found === undefined ? events : [...events, found];
      }
      case 'session_info_update': {
        const meta = isObject(update._meta) ? update._meta : undefined;
        const kiro = meta && isObject(meta.kiro) ? meta.kiro : undefined;
        if (kiro?.kind === 'context_usage' && typeof kiro.usagePercentage === 'number' && Number.isFinite(kiro.usagePercentage)) {
          return [...events, { type: 'context', percent: Math.min(100, Math.max(0, kiro.usagePercentage)) }];
        }
        return events;
      }
      default:
        return events;
    }
  };

  return {
    parse(line: string): StreamEvent[] {
      const text = line.trim();
      if (!text.startsWith('{')) {
        return [];
      }
      let message: unknown;
      try {
        message = JSON.parse(text);
      } catch {
        return [];
      }
      if (!isObject(message) || !isObject(message.data)) {
        return [];
      }
      const data = message.data;
      switch (message.type) {
        case 'runStarted':
          return [{ type: 'run-started' }];
        case 'sessionUpdate':
          return sessionUpdate(data);
        case 'error': {
          const reason = str(data.message);
          return reason ? [{ type: 'error', message: reason }] : [];
        }
        case 'runFinished': {
          const status = str(data.status) ?? '';
          const event: StreamEvent = {
            type: 'finished',
            success: status === 'success',
            status,
            finalText: str(data.finalText) ?? '',
          };
          const sessionId = str(data.sessionId);
          if (sessionId) {
            event.sessionId = sessionId;
          }
          const error = errorText(data.error);
          if (error !== undefined) {
            event.error = error;
          }
          return [...sessionEvent(data.sessionId), event];
        }
        default:
          return [];
      }
    },
  };
}

/** Parses a single line with a fresh parser. Use createStreamParser for a whole run. */
export function parseStreamLine(line: string): StreamEvent[] {
  return createStreamParser().parse(line);
}

const SUMMARY_MAX = 180;

/**
 * The first line of the final text that says something, as plain text (no markdown marks), cut to
 * 180 characters. Empty when there is none.
 */
export function summaryOf(finalText: string): string {
  let first = '';
  for (const line of finalText.split(/\r?\n/)) {
    if (/^\s*(`|~~~)/.test(line)) {
      continue;
    }
    first = stripMarkdown(line);
    if (first !== '') {
      break;
    }
  }
  return clipAtWord(first, SUMMARY_MAX);
}
