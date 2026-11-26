// JSON-RPC 2.0 over the stdio of one `kiro-cli acp` process, one JSON object per line. It knows
// nothing of Kiro's methods: acpRun.ts does. No vscode import. The launch flags and the
// handshake are in .kiro/steering/kiro-platform.md ("Questions, spec gates and live answers").

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';

export type RpcId = number | string;

/** `--agent-engine v3`: the engine that has spec mode and the question and gate requests. */
export const ACP_ARGS = ['acp', '--agent-engine', 'v3'] as const;

/** The JSON-RPC error an agent answered a request with. */
export class AcpError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = 'AcpError';
  }
}

export interface AcpHandlers {
  /** A notification: it has no id. */
  notification(method: string, params: unknown): void;
  /** A request from the agent. The handler must answer it with `reply` or `replyError`. */
  request(id: RpcId, method: string, params: unknown): void;
  /** The process ended. `stderr` is its last 2000 characters. Called once. */
  close(info: { code: number | null; signal: NodeJS.Signals | null; stderr: string; error?: string }): void;
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer?: ReturnType<typeof setTimeout>;
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ---- Processes -------------------------------------------------------------------------------

const running = new Set<ChildProcess>();

/** Ends a process and everything it started. On Windows `taskkill /T` walks the whole tree. */
export function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) {
    return;
  }
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    killer.on('error', () => child.kill());
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
  setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    }
  }, 3000).unref();
}

/** Ends every kiro-cli process this extension started. Called when the extension shuts down. */
export function stopAllKiroProcesses(): void {
  for (const child of running) {
    killTree(child);
  }
  running.clear();
}

// ---- The client ------------------------------------------------------------------------------

const STDERR_KEEP = 2000;

export class AcpClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private buffer = '';
  private stderrTail = '';
  private done = false;

  private constructor(
    private readonly child: ChildProcess | undefined,
    private readonly handlers: AcpHandlers,
  ) {}

  /** Spawns `kiro-cli acp --agent-engine v3`. A spawn error reaches `handlers.close`, and never throws. */
  static start(options: { cliPath: string; cwd: string; env: NodeJS.ProcessEnv }, handlers: AcpHandlers): AcpClient {
    let child: ChildProcess | undefined;
    try {
      // No shell: nothing a prompt says can reach a command line, because prompts travel inside JSON.
      child = spawn(options.cliPath, [...ACP_ARGS], {
        cwd: options.cwd,
        env: options.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        detached: process.platform !== 'win32',
      });
    } catch (error) {
      const client = new AcpClient(undefined, handlers);
      const message = error instanceof Error ? error.message : String(error);
      // The caller has not seen the client yet, so report on the next tick.
      setTimeout(() => client.finish({ code: null, signal: null, error: message }), 0);
      return client;
    }
    const client = new AcpClient(child, handlers);
    running.add(child);
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => client.onData(chunk));
    // stderr must be read, or a full pipe would stop the process.
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => {
      client.stderrTail = (client.stderrTail + chunk).slice(-STDERR_KEEP);
    });
    child.stdin?.on('error', () => undefined);
    child.on('error', (error) => {
      running.delete(child);
      client.finish({ code: null, signal: null, error: error.message });
    });
    child.on('close', (code, signal) => {
      running.delete(child);
      client.finish({ code, signal });
    });
    return client;
  }

  get closed(): boolean {
    return this.done;
  }

  /** Sends a request. Rejects with an AcpError on a JSON-RPC error, and with an Error on timeout or close. */
  request<T = unknown>(method: string, params: unknown, timeoutMs?: number): Promise<T> {
    if (this.done) {
      return Promise.reject(new Error('Kiro CLI closed the connection'));
    }
    const id = this.nextId;
    this.nextId += 1;
    return new Promise<T>((resolve, reject) => {
      const entry: Pending = { resolve: resolve as (value: unknown) => void, reject };
      if (timeoutMs !== undefined) {
        entry.timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`Kiro CLI did not answer ${method} in time`));
        }, timeoutMs);
      }
      this.pending.set(id, entry);
      this.write({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    this.write({ jsonrpc: '2.0', method, params });
  }

  reply(id: RpcId, result: unknown): void {
    this.write({ jsonrpc: '2.0', id, result });
  }

  replyError(id: RpcId, code: number, message: string): void {
    this.write({ jsonrpc: '2.0', id, error: { code, message } });
  }

  /** Ends stdin, then the whole process tree after `graceMs` if it is still there. */
  close(graceMs = 1500): void {
    const child = this.child;
    if (child === undefined || this.done) {
      return;
    }
    try {
      child.stdin?.end();
    } catch {
      // The pipe is already closed.
    }
    setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        killTree(child);
      }
    }, graceMs).unref();
  }

  /** Ends the whole process tree now. */
  kill(): void {
    if (this.child !== undefined) {
      killTree(this.child);
    }
  }

  private write(message: Json): void {
    const stdin = this.child?.stdin;
    if (this.done || stdin === undefined || stdin === null || stdin.destroyed || !stdin.writable) {
      return;
    }
    try {
      stdin.write(`${JSON.stringify(message)}\n`);
    } catch {
      // A closed pipe ends the process, and `close` reports it.
    }
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newline + 1);
      this.onLine(line);
      newline = this.buffer.indexOf('\n');
    }
  }

  private onLine(line: string): void {
    if (!line.startsWith('{')) {
      return;
    }
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!isObject(message)) {
      return;
    }
    const id = message.id;
    const hasId = typeof id === 'number' || typeof id === 'string';
    if (typeof message.method === 'string') {
      if (hasId) {
        this.handlers.request(id, message.method, message.params);
      } else {
        this.handlers.notification(message.method, message.params);
      }
      return;
    }
    if (typeof id !== 'number') {
      return;
    }
    const entry = this.pending.get(id);
    if (entry === undefined) {
      return;
    }
    this.pending.delete(id);
    if (entry.timer !== undefined) {
      clearTimeout(entry.timer);
    }
    if (isObject(message.error)) {
      const code = typeof message.error.code === 'number' ? message.error.code : -1;
      entry.reject(new AcpError(code, typeof message.error.message === 'string' ? message.error.message : 'Kiro CLI reported an error'));
    } else {
      entry.resolve(message.result);
    }
  }

  private finish(info: { code: number | null; signal: NodeJS.Signals | null; error?: string }): void {
    if (this.done) {
      return;
    }
    this.done = true;
    for (const entry of this.pending.values()) {
      if (entry.timer !== undefined) {
        clearTimeout(entry.timer);
      }
      entry.reject(new Error('Kiro CLI closed the connection'));
    }
    this.pending.clear();
    this.handlers.close({ ...info, stderr: this.stderrTail });
  }
}
