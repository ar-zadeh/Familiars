// The host side of the Run_Check: starts the child process with its limits and enforces the 10 s kill.
// The game text goes in on stdin and the report comes back as JSON, so the game cannot read it.

import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import { killTree } from '../acpClient';
import type { CheckReport } from '../../shared/night/staticCheck';

const KILL_MS = 10_000;
const MAX_OUTPUT = 64 * 1024;

let permissionProbe: { childPath: string; flags: string[] } | undefined;

function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ELECTRON_RUN_AS_NODE: '1' };
  if (process.platform === 'win32' && process.env.SystemRoot !== undefined) {
    env.SystemRoot = process.env.SystemRoot;
  }
  return env;
}

/** Node's permission model, when this runtime has it and the child still starts with it. */
function permissionFlags(childPath: string): string[] {
  if (permissionProbe !== undefined && permissionProbe.childPath === childPath) {
    return permissionProbe.flags;
  }
  let flags: string[] = [];
  const names = process.allowedNodeEnvironmentFlags;
  const wanted = names.has('--permission')
    ? ['--permission', `--allow-fs-read=${childPath}`]
    : names.has('--experimental-permission')
      ? ['--experimental-permission', `--allow-fs-read=${childPath}`]
      : [];
  if (wanted.length > 0) {
    try {
      const probe = spawnSync(process.execPath, [...wanted, '-e', '0'], {
        env: childEnv(),
        cwd: os.tmpdir(),
        timeout: 5000,
        windowsHide: true,
        stdio: 'ignore',
      });
      if (probe.status === 0) {
        flags = wanted;
      }
    } catch {
      flags = [];
    }
  }
  permissionProbe = { childPath, flags };
  return flags;
}

function failure(code: string, message: string): CheckReport {
  return { ok: false, failures: [{ code, message }] };
}

/** Runs the Run_Check on the game text. Always resolves: a crash or a timeout is a failed report. */
export function runCheck(source: string, o: { childPath: string }): Promise<CheckReport> {
  return new Promise((resolve) => {
    let done = false;
    let out = '';
    let child: ReturnType<typeof spawn>;
    const end = (report: CheckReport, kill: boolean): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (kill) killTree(child);
      resolve(report);
    };
    const timer = setTimeout(
      () => end(failure('RUNCHECK_TIMEOUT', 'the run check took over 10 seconds'), true),
      KILL_MS,
    );
    try {
      child = spawn(
        process.execPath,
        ['--max-old-space-size=128', ...permissionFlags(o.childPath), o.childPath],
        { env: childEnv(), cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true },
      );
    } catch (error) {
      clearTimeout(timer);
      resolve(failure('RUNCHECK_CRASH', `the run check could not start: ${error instanceof Error ? error.message : String(error)}`));
      return;
    }
    child.stdout?.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
      if (out.length > MAX_OUTPUT) {
        end(failure('RUNCHECK_CRASH', 'the run check wrote too much'), true);
      }
    });
    child.on('error', (error) => end(failure('RUNCHECK_CRASH', `the run check failed: ${error.message}`), true));
    child.on('close', () => {
      try {
        const parsed = JSON.parse(out) as CheckReport;
        if (typeof parsed.ok !== 'boolean' || !Array.isArray(parsed.failures)) {
          throw new Error('bad report');
        }
        end({ ok: parsed.ok, failures: parsed.failures.slice(0, 12) }, false);
      } catch {
        end(failure('RUNCHECK_CRASH', 'the run check ended without a report (out of memory?)'), false);
      }
    });
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(JSON.stringify({ source }));
  });
}