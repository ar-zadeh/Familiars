// One run of one familiar over `kiro-cli acp`. It holds the Kiro session id across turns and starts
// one process per turn: a turn ends, the process closes, and the next turn (a follow-up, an
// answer to a plain-text question, "Run required tasks") loads the same session in a new process.
// A live question keeps the process open until it is answered. No vscode import. Message shapes:
// tests/fixtures/kiro-cli/acp-spec.jsonl and .kiro/steering/kiro-platform.md.

import * as path from 'node:path';
import { approvalAction } from '../shared/hookEvents';
import type { SpecFileKind } from '../shared/specModel';
import type { ToolKind } from '../shared/status';
import { UserError } from '../shared/studioCore';
import type { RunnerQuestion } from '../shared/studioCore';
import type { ModelInfo } from '../shared/types';
import { AcpClient } from './acpClient';
import type { AcpHandlers, RpcId } from './acpClient';
import { createStreamParser, toolStatusLine } from './streamParser';
import type { StreamEvent, StreamParser } from './streamParser';

export interface AcpRunOptions {
  cliPath: string;
  /** The folder kiro-cli runs in: the workspace root, or the room folder for a room outside the workspace. */
  cwd: string;
  /** Becomes KIRO_FAMILIARS_SESSION. */
  sessionId: string;
  trustAllTools: boolean;
  /** The approvalGate setting. With trustAllTools off and this off too, a tool that needs permission is denied. */
  approvalGate: boolean;
}

export interface AcpRunSink {
  /** A tool started, or the agent is thinking or writing. `line` is the status line. */
  activity(kind: ToolKind, line: string): void;
  log(line: string): void;
  /** A file an editing tool finished with: relative to cwd with '/' separators, or absolute outside it. */
  touch(file: string): void;
  context(percent: number): void;
  models?(report: { current: string; models: ModelInfo[] }): void;
  kiroSession(id: string): void;
  question(question: RunnerQuestion): void;
  /** A tool needs permission and the user decides. */
  approval(command: string, action: string): void;
  checkpoint(checkpoint: { spec: string; phase: SpecFileKind; path: string }): void;
  /** A turn ended well. `text` is the joined agent text of that turn. */
  finished(result: { text: string; kiroSessionId?: string }): void;
  failed(message: string): void;
}

export interface TurnOptions {
  prompt: string;
  /** New session only: 'spec', a persona name, or undefined for the default agent. */
  mode?: string;
  /** A model id. 'auto' and '' are not sent. */
  model?: string;
  /** An effort level, or ''. */
  effort?: string;
}

/** A workspace-relative path with forward slashes, or the absolute path when it is outside the root. */
export function displayPath(root: string, file: string): string {
  const absolute = path.resolve(root, file);
  const relative = path.relative(root, absolute);
  const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  return (inside ? relative : absolute).split(path.sep).join('/');
}

export interface Listed {
  modes?: readonly string[];
  models?: readonly string[];
  efforts?: readonly string[];
}

/**
 * What to send as `session/set_config_option`, in the order mode, model, effortLevel. Pure, so it
 * can be reasoned about without a process. A mode the agent does not list sets `modeMissing`. A
 * model or effort it does not list is left out, with a note, and the run goes on.
 */
export function planConfig(
  want: { mode?: string; model?: string; effort?: string },
  listed: Listed,
  isNewSession: boolean,
): { calls: Array<{ configId: 'mode' | 'model' | 'effortLevel'; value: string }>; notes: string[]; modeMissing: boolean } {
  const calls: Array<{ configId: 'mode' | 'model' | 'effortLevel'; value: string }> = [];
  const notes: string[] = [];
  let modeMissing = false;
  if (isNewSession && want.mode !== undefined && want.mode !== '') {
    if (listed.modes !== undefined && !listed.modes.includes(want.mode)) {
      modeMissing = true;
    } else {
      calls.push({ configId: 'mode', value: want.mode });
    }
  }
  const model = want.model ?? '';
  if (model !== '' && model !== 'auto') {
    if (listed.models !== undefined && !listed.models.includes(model)) {
      notes.push(`Model ${model} is not offered, so the default is used.`);
    } else {
      calls.push({ configId: 'model', value: model });
    }
  }
  const effort = want.effort ?? '';
  if (effort !== '') {
    if (listed.efforts !== undefined && !listed.efforts.includes(effort)) {
      notes.push(`Effort ${effort} is not offered, so the default is used.`);
    } else {
      calls.push({ configId: 'effortLevel', value: effort });
    }
  }
  return { calls, notes, modeMissing };
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The values a session lists for mode, model and effort, from the `configOptions` of a result. */
export function listedFrom(result: unknown): Listed {
  const listed: Listed = {};
  const options = isObject(result) && Array.isArray(result.configOptions) ? result.configOptions : [];
  const valuesOf = (option: Json): string[] =>
    (Array.isArray(option.options) ? option.options : []).flatMap((entry) =>
      isObject(entry) && typeof entry.value === 'string' ? [entry.value] : [],
    );
  for (const option of options) {
    if (!isObject(option)) continue;
    if (option.id === 'mode') listed.modes = valuesOf(option);
    else if (option.id === 'model') listed.models = valuesOf(option);
    else if (option.id === 'effortLevel') listed.efforts = valuesOf(option);
  }
  return listed;
}

type PermissionEvent = Extract<StreamEvent, { type: 'permission' }>;

interface LiveQuestion {
  rpcId: RpcId;
  source: 'user-input' | 'permission-fallback';
  options: Array<{ title: string; optionId?: string }>;
}

export class AcpRun {
  private client: AcpClient | undefined;
  private sessionId: string | undefined;
  private turnBusy = false;
  private stopped = false;
  /** False from the start of a turn until session/prompt is sent, so a loaded session's replay is ignored. */
  private accepting = false;
  /** True once the turn's result or failure was reported. Later messages of that process are ignored. */
  private reported = false;
  private token = 0;
  private parser: StreamParser = createStreamParser();
  private turnText = '';
  private lastMessageId: string | undefined;
  private readonly liveQuestions = new Map<string, LiveQuestion>();
  private readonly permissionQueue: Array<{ rpcId: RpcId; event: PermissionEvent }> = [];
  private seenTools = new Set<string>();
  private touched = new Set<string>();
  private readonly loggedOnce = new Set<string>();
  private closeWaiters: Array<() => void> = [];

  constructor(
    private readonly options: AcpRunOptions,
    private readonly sink: AcpRunSink,
    /** A Kiro session to load, for a run that resumes one (a crew member after an answer). */
    seedSessionId?: string,
  ) {
    this.sessionId = seedSessionId;
  }

  get kiroSessionId(): string | undefined {
    return this.sessionId;
  }

  /** True from start() until the turn's result, or a close. */
  get busy(): boolean {
    return this.turnBusy;
  }

  /** Starts a turn: session/new when there is no Kiro session yet, session/load otherwise. */
  start(turn: TurnOptions): void {
    if (this.stopped) {
      throw new UserError('That agent was stopped.');
    }
    if (this.turnBusy) {
      throw new UserError('The agent is still working. Send the follow-up when it is done.');
    }
    this.turnBusy = true;
    this.reported = false;
    this.accepting = false;
    this.turnText = '';
    this.lastMessageId = undefined;
    this.parser = createStreamParser();
    this.seenTools = new Set();
    this.touched = new Set();
    this.liveQuestions.clear();
    this.permissionQueue.length = 0;
    this.token += 1;
    const mine = this.token;
    this.client = AcpClient.start(
      {
        cliPath: this.options.cliPath,
        cwd: this.options.cwd,
        // The flag name is kept because the hook bridge already stays out for this pair. It now means
        // "this run is answered on the connection", whatever the trustAllTools setting says.
        env: { ...process.env, KIRO_FAMILIARS_SESSION: this.options.sessionId, KIRO_FAMILIARS_TRUST_ALL: '1' },
      },
      this.handlers(mine),
    );
    this.runTurn(mine, turn).catch((error: unknown) => this.fail(mine, error));
  }

  hasQuestion(id: string): boolean {
    return this.liveQuestions.has(id);
  }

  /** Replies to a live question. A plain-text question is not one: its answer is the next prompt. */
  answerQuestion(id: string, text: string): void {
    const live = this.liveQuestions.get(id);
    if (live === undefined || this.client === undefined) {
      throw new UserError('That question is no longer open.');
    }
    this.liveQuestions.delete(id);
    if (live.source === 'user-input') {
      this.client.reply(live.rpcId, { action: 'answered', answer: text });
      return;
    }
    // A permission request takes an option, never free text.
    const wanted = text.trim().toLowerCase();
    const option = live.options.find((candidate) => candidate.title.trim().toLowerCase() === wanted);
    if (option?.optionId !== undefined) {
      this.client.reply(live.rpcId, { outcome: { outcome: 'selected', optionId: option.optionId } });
    } else {
      this.client.reply(live.rpcId, { outcome: { outcome: 'cancelled' } });
      this.sink.log('Kiro CLI took only the listed options for that question, so it was left unanswered.');
    }
  }

  /** The user's answer to the head approval request. */
  answerApproval(allow: boolean): void {
    const head = this.permissionQueue.shift();
    if (head === undefined) {
      return;
    }
    this.replyPermission(head.rpcId, allow ? 'accept' : 'reject');
    if (this.permissionQueue.length > 0) {
      this.askHead();
    }
  }

  /** Sends session/cancel, then ends the process. Reports nothing more. */
  cancel(): void {
    if (this.stopped) {
      return;
    }
    this.stopped = true;
    this.turnBusy = false;
    const client = this.client;
    if (client !== undefined && !client.closed) {
      if (this.sessionId !== undefined) {
        client.notify('session/cancel', { sessionId: this.sessionId });
      }
      // A beat for the line to be written, then the whole tree.
      setTimeout(() => client.kill(), 250).unref();
    }
  }

  /** Resolves when the last turn's process is gone. */
  whenClosed(): Promise<void> {
    if (this.client === undefined || this.client.closed) {
      return Promise.resolve();
    }
    return new Promise((resolve) => this.closeWaiters.push(resolve));
  }

  // ---- A turn ----------------------------------------------------------------------------

  private live(token: number): boolean {
    return token === this.token && !this.stopped;
  }

  private async runTurn(token: number, turn: TurnOptions): Promise<void> {
    const client = this.client;
    if (client === undefined) return;
    await client.request(
      'initialize',
      {
        protocolVersion: 1,
        clientInfo: { name: 'kiro-familiars', version: '0.1.0' },
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
          _meta: { kiro: { userInput: true, specPhaseCheckpoints: true } },
        },
      },
      30000,
    );
    if (!this.live(token)) return;
    const isNew = this.sessionId === undefined;
    let listed: Listed = {};
    if (isNew) {
      const created = await client.request('session/new', { cwd: this.options.cwd, mcpServers: [] }, 30000);
      if (!this.live(token)) return;
      const id = isObject(created) && typeof created.sessionId === 'string' ? created.sessionId : undefined;
      if (id === undefined) {
        throw new Error('Kiro CLI did not give a session.');
      }
      this.sessionId = id;
      this.sink.kiroSession(id);
      listed = listedFrom(created);
    } else {
      const loaded = await client.request('session/load', { sessionId: this.sessionId, cwd: this.options.cwd, mcpServers: [] }, 30000);
      if (!this.live(token)) return;
      listed = listedFrom(loaded);
      this.sink.kiroSession(this.sessionId as string);
    }
    const plan = planConfig({ mode: turn.mode, model: turn.model, effort: turn.effort }, listed, isNew);
    if (plan.modeMissing) {
      throw new UserError("This agent doesn't offer that mode.");
    }
    for (const note of plan.notes) this.sink.log(note);
    for (const call of plan.calls) {
      try {
        await client.request('session/set_config_option', { sessionId: this.sessionId, configId: call.configId, value: call.value }, 30000);
      } catch (error) {
        if (call.configId === 'mode') {
          throw new UserError("This agent doesn't offer that mode.");
        }
        this.sink.log(`Kiro CLI did not take ${call.configId} ${call.value}, so the default is used.`);
        void error;
      }
      if (!this.live(token)) return;
    }
    this.accepting = true;
    const result = await client.request('session/prompt', { sessionId: this.sessionId, prompt: [{ type: 'text', text: turn.prompt }] });
    if (!this.live(token) || this.reported) return;
    const stop = isObject(result) && typeof result.stopReason === 'string' ? result.stopReason : 'end_turn';
    this.reported = true;
    this.turnBusy = false;
    if (stop === 'end_turn') {
      this.sink.finished({ text: this.turnText, ...(this.sessionId !== undefined ? { kiroSessionId: this.sessionId } : {}) });
    } else if (stop !== 'cancelled') {
      this.sink.failed(`Kiro CLI stopped: ${stop}`);
    }
    client.close();
  }

  private fail(token: number, error: unknown): void {
    if (!this.live(token) || this.reported) return;
    this.reported = true;
    this.turnBusy = false;
    this.sink.failed(error instanceof Error ? error.message : String(error));
    this.client?.close(500);
  }

  private handlers(token: number): AcpHandlers {
    return {
      notification: (method, params) => {
        if (!this.live(token) || !this.accepting || this.reported) return;
        if (method === 'session/update' || method === '_kiro/spec/phaseCheckpoint') {
          this.events(this.parser.parseRpc({ method, params }), undefined);
        }
      },
      request: (id, method, params) => {
        if (!this.live(token) || this.reported) return;
        if (method === 'session/request_permission' || method === '_kiro/userInput') {
          this.events(this.parser.parseRpc({ id, method, params }), id);
          return;
        }
        // fs/*, terminal/* and the rest: say so, so the agent never waits on it.
        this.client?.replyError(id, -32601, 'Method not found');
      },
      close: (info) => {
        const mine = token === this.token;
        if (mine) {
          this.turnBusy = false;
          if (!this.reported && !this.stopped) {
            this.reported = true;
            const last = info.stderr.trim().split(/\r?\n/).filter((line) => line !== '').pop() ?? '';
            const detail = info.error ?? (last !== '' ? last : '');
            const code = info.code ?? info.signal ?? 'unknown';
            this.sink.failed(`Kiro CLI exited with code ${code}${detail !== '' ? `: ${detail}` : ''}`);
          }
        }
        const waiters = this.closeWaiters;
        this.closeWaiters = [];
        for (const wake of waiters) wake();
      },
    };
  }

  // ---- Events ----------------------------------------------------------------------------

  private events(events: StreamEvent[], rpcId: RpcId | undefined): void {
    for (const event of events) {
      switch (event.type) {
        case 'session':
          this.sessionId = event.sessionId;
          this.sink.kiroSession(event.sessionId);
          break;
        case 'text':
          this.turnText += event.messageId !== undefined && this.lastMessageId !== undefined && event.messageId !== this.lastMessageId ? `\n\n${event.text}` : event.text;
          this.lastMessageId = event.messageId ?? this.lastMessageId;
          this.sink.activity('thinking', 'Writing it up');
          break;
        case 'thought':
          this.sink.activity('thinking', toolStatusLine('thinking'));
          break;
        case 'context':
          this.sink.context(event.percent);
          break;
        case 'models':
          this.sink.models?.({ current: event.current, models: event.models });
          break;
        case 'error':
          this.sink.log(`Kiro CLI: ${event.message}`);
          break;
        case 'tool': {
          const files = event.files.map((file) => displayPath(this.options.cwd, file));
          const line = toolStatusLine(event.kind, { file: files[0], command: event.command });
          if (event.status === 'failed') {
            this.sink.log(`Failed: ${line}`);
          } else if (event.status === 'completed') {
            if (event.kind === 'editing') {
              for (const file of files) {
                if (!this.touched.has(file)) {
                  this.touched.add(file);
                  this.sink.touch(file);
                }
              }
            }
          } else {
            if (!this.seenTools.has(event.id)) {
              this.seenTools.add(event.id);
              this.sink.log(line);
            }
            this.sink.activity(event.kind, line);
          }
          break;
        }
        case 'question':
          if (rpcId !== undefined) {
            // Registered before the sink is called, because the core may answer at once.
            this.liveQuestions.set(event.id, {
              rpcId,
              source: event.source,
              options: event.options.map((option) => ({ title: option.title, ...(option.optionId !== undefined ? { optionId: option.optionId } : {}) })),
            });
            this.sink.question({
              id: event.id,
              toolCallId: event.toolCallId,
              text: event.text,
              options: event.options.map((option) => ({ title: option.title, description: option.description, recommended: option.recommended })),
              context: this.turnText,
              source: event.source,
            });
          }
          break;
        case 'permission':
          if (rpcId !== undefined) {
            this.permission(rpcId, event);
          }
          break;
        case 'spec-checkpoint':
          this.sink.checkpoint({ spec: event.spec, phase: event.phase, path: event.path });
          break;
        default:
          break;
      }
    }
  }

  // ---- Permission ------------------------------------------------------------------------

  private permission(rpcId: RpcId, event: PermissionEvent): void {
    if (this.options.trustAllTools) {
      this.replyPermission(rpcId, 'accept');
      return;
    }
    if (!this.options.approvalGate) {
      this.replyPermission(rpcId, 'reject');
      if (!this.loggedOnce.has('denied')) {
        this.loggedOnce.add('denied');
        this.sink.log('A tool needed permission and was denied.');
      }
      return;
    }
    this.permissionQueue.push({ rpcId, event });
    if (this.permissionQueue.length === 1) {
      this.askHead();
    }
  }

  private askHead(): void {
    const head = this.permissionQueue[0];
    if (head === undefined) return;
    const { event } = head;
    const action = approvalAction(
      event.toolId,
      event.capability === 'fs_write' && event.resource !== '' ? [event.resource] : [],
      event.capability === 'shell' ? event.resource : '',
    );
    this.sink.approval(event.resource !== '' ? event.resource : event.title, action);
  }

  private replyPermission(rpcId: RpcId, optionId: 'accept' | 'reject'): void {
    this.client?.reply(rpcId, { outcome: { outcome: 'selected', optionId } });
  }
}
