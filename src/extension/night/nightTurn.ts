// One Night Workshop member turn: a fresh `kiro-cli acp --agent-engine v3` process with the workbench as its
// cwd, no --trust-all-tools and no --trust-tools. The client answers every permission request itself with the
// Workshop_Policy. A rejected request or a question ends the turn as "needed you". See kiro-platform.md,
// "Unattended runs: what can be trusted". Reuses the ACP client and the stream parser; AcpRun is not used.

import path from 'node:path';
import { decidePermission, lexicalTarget } from '../../shared/night/policy';
import type { Platform } from '../../shared/night/policy';
import type { NightTurnHandle, NightTurnRequest, NightTurnSink } from '../../shared/night/nightRun';
import { AcpClient } from '../acpClient';
import type { AcpHandlers, RpcId } from '../acpClient';
import { listedFrom, planConfig } from '../acpRun';
import { createStreamParser, toolStatusLine } from '../streamParser';
import type { StreamEvent } from '../streamParser';
import { realPath } from './realPath';

export interface NightTurnOptions {
  cliPath: string;
  /** The absolute path of the workbench folder. */
  workbench: string;
  platform?: Platform;
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function relativeTo(root: string, file: string): string {
  const relative = path.relative(root, path.resolve(root, file));
  const inside = relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  return (inside ? relative : file).split(path.sep).join('/');
}

export function startNightTurn(req: NightTurnRequest, sink: NightTurnSink, o: NightTurnOptions): NightTurnHandle {
  const platform: Platform = o.platform ?? (process.platform === 'win32' ? 'win32' : 'posix');
  const parser = createStreamParser();
  let sessionId: string | undefined;
  let stopped = false;
  let reported = false;
  let accepting = false;
  let text = '';
  let lastMessageId: string | undefined;
  const seenTools = new Set<string>();
  const touched = new Set<string>();
  const workbenchReal = realPath(o.workbench);
  workbenchReal.catch(() => undefined);

  // No KIRO_FAMILIARS_* variable: this process is not one of the studio's own runs.
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('KIRO_FAMILIARS_')) env[key] = value;
  }

  const client: AcpClient = AcpClient.start({ cliPath: o.cliPath, cwd: o.workbench, env }, handlers());

  const end = (report: () => void, closeAfterMs = 500): void => {
    if (reported) return;
    reported = true;
    report();
    client.close(closeAfterMs);
  };

  /** Stops the run for Needed_You: cancel the session, then end the process. */
  const stopForYou = (what: Parameters<NightTurnSink['neededYou']>[0]): void => {
    if (reported) return;
    reported = true;
    if (sessionId !== undefined && !client.closed) {
      client.notify('session/cancel', { sessionId });
    }
    sink.neededYou(what);
    setTimeout(() => client.kill(), 250).unref();
  };

  function handlers(): AcpHandlers {
    return {
      notification: (method, params) => {
        if (stopped || reported || !accepting) return;
        if (method === 'session/update') {
          onEvents(parser.parseRpc({ method, params }), undefined);
        }
      },
      request: (id, method, params) => {
        if (stopped || reported) return;
        if (method === 'session/request_permission' || method === '_kiro/userInput') {
          onEvents(parser.parseRpc({ id, method, params }), id);
          return;
        }
        client.replyError(id, -32601, 'Method not found');
      },
      close: (info) => {
        if (reported || stopped) return;
        reported = true;
        const last = info.stderr.trim().split(/\r?\n/).filter((line) => line !== '').pop() ?? '';
        const detail = info.error ?? last;
        sink.failed(`Kiro CLI exited with code ${info.code ?? info.signal ?? 'unknown'}${detail !== '' ? `: ${detail}` : ''}`);
      },
    };
  }

  function onEvents(events: StreamEvent[], rpcId: RpcId | undefined): void {
    for (const event of events) {
      switch (event.type) {
        case 'session':
          sessionId = event.sessionId;
          break;
        case 'text':
          text +=
            event.messageId !== undefined && lastMessageId !== undefined && event.messageId !== lastMessageId
              ? `\n\n${event.text}`
              : event.text;
          lastMessageId = event.messageId ?? lastMessageId;
          sink.activity('thinking', 'Writing it up');
          break;
        case 'thought':
          sink.activity('thinking', toolStatusLine('thinking'));
          break;
        case 'credits':
          sink.credits(event.usage);
          break;
        case 'error':
          sink.log(`Kiro CLI: ${event.message}`);
          break;
        case 'tool': {
          const files = event.files.map((file) => relativeTo(o.workbench, file));
          const line = toolStatusLine(event.kind, { file: files[0], command: event.command });
          if (event.status === 'failed') {
            sink.log(`Failed: ${line}`);
          } else if (event.status === 'completed') {
            if (event.kind === 'editing') {
              for (const file of files) {
                if (!touched.has(file)) {
                  touched.add(file);
                  sink.touch(file);
                }
              }
            }
          } else {
            if (!seenTools.has(event.id)) {
              seenTools.add(event.id);
              sink.log(line);
            }
            sink.activity(event.kind, line);
          }
          break;
        }
        case 'question':
          if (rpcId !== undefined) {
            // Never answered: an unattended run has nobody to ask.
            if (event.source === 'user-input') {
              client.reply(rpcId, { action: 'cancelled' });
            } else {
              client.reply(rpcId, { outcome: { outcome: 'cancelled' } });
            }
            stopForYou({ kind: 'question', text: event.text, options: event.options.map((option) => option.title) });
          }
          break;
        case 'permission':
          if (rpcId !== undefined) {
            void decide(rpcId, event);
          }
          break;
        default:
          break;
      }
    }
  }

  async function decide(rpcId: RpcId, event: Extract<StreamEvent, { type: 'permission' }>): Promise<void> {
    let targetReal: string | undefined;
    let root: string;
    try {
      root = await workbenchReal;
      const lexical = event.capability === 'fs_write' ? lexicalTarget(event.resource, o.workbench, platform) : undefined;
      targetReal = lexical === undefined ? undefined : await realPath(lexical);
    } catch {
      targetReal = undefined;
      root = o.workbench;
    }
    const decision = decidePermission({ capability: event.capability, targetReal, workbenchReal: root, platform });
    if (reported || stopped) return;
    if (decision.accept) {
      client.reply(rpcId, { outcome: { outcome: 'selected', optionId: 'accept' } });
      return;
    }
    client.reply(rpcId, { outcome: { outcome: 'selected', optionId: 'reject' } });
    stopForYou({ kind: 'permission', capability: event.capability, resource: event.resource.slice(0, 300) });
  }

  async function run(): Promise<void> {
    await client.request(
      'initialize',
      {
        protocolVersion: 1,
        clientInfo: { name: 'kiro-familiars-night', version: '0.1.0' },
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
          _meta: { kiro: { userInput: true } },
        },
      },
      30000,
    );
    if (stopped || reported) return;
    const created = await client.request('session/new', { cwd: o.workbench, mcpServers: [] }, 30000);
    if (stopped || reported) return;
    const id = isObject(created) && typeof created.sessionId === 'string' ? created.sessionId : undefined;
    if (id === undefined) {
      throw new Error('Kiro CLI did not give a session.');
    }
    sessionId = id;
    // A model the session does not list is dropped, and Kiro uses auto.
    const plan = planConfig({ model: req.model }, listedFrom(created), true);
    for (const note of plan.notes) sink.log(note);
    for (const call of plan.calls) {
      try {
        await client.request('session/set_config_option', { sessionId: id, configId: call.configId, value: call.value }, 30000);
      } catch {
        sink.log(`Kiro CLI did not take ${call.configId} ${call.value}, so the default is used.`);
      }
      if (stopped || reported) return;
    }
    accepting = true;
    const result = await client.request('session/prompt', { sessionId: id, prompt: [{ type: 'text', text: req.prompt }] });
    if (stopped || reported) return;
    const stop = isObject(result) && typeof result.stopReason === 'string' ? result.stopReason : 'end_turn';
    if (stop === 'end_turn') {
      end(() => sink.finished({ finalText: text }));
    } else if (stop !== 'cancelled') {
      end(() => sink.failed(`Kiro CLI stopped: ${stop}`));
    }
  }

  run().catch((error: unknown) => {
    if (stopped || reported) return;
    end(() => sink.failed(error instanceof Error ? error.message : String(error)));
  });

  return {
    cancel() {
      if (stopped) return;
      stopped = true;
      if (!client.closed) {
        if (sessionId !== undefined) client.notify('session/cancel', { sessionId });
        setTimeout(() => client.kill(), 250).unref();
      }
    },
  };
}