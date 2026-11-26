// The Run_Check driver loop: loads the assembled game in node:vm and drives it one call at a time.
// node:vm is not a security boundary: the child process around it is the container (see runCheckChild.ts).

import vm from 'node:vm';
import { DRIVER_SOURCE } from '../../shared/night/driverSource';
import { assembleGame } from '../../shared/night/staticCheck';
import type { CheckFailure, CheckReport } from '../../shared/night/staticCheck';

const CALL_MS = 250;
const TOTAL_MS = 5000;
const INPUTS = 300;

class Overrun extends Error {}

function failureOf(message: string): CheckFailure {
  const m = message.replace(/^ERR:/, '');
  if (/^save:/.test(m)) return { code: 'SAVE', message: m };
  if (/^create/.test(m) || /^the game text/.test(m) || /must return an object/.test(m)) return { code: 'CREATE', message: m };
  return { code: 'RUN', message: m };
}

export function runDriver(source: string): CheckReport {
  const failures: CheckFailure[] = [];
  const started = Date.now();
  const assembled = assembleGame(source);
  const add = (f: CheckFailure): void => {
    if (failures.length < 12 && !failures.some((x) => x.code === f.code && x.message === f.message)) {
      failures.push(f);
    }
  };

  const call = (ctx: vm.Context, code: string): string => {
    if (Date.now() - started > TOTAL_MS) {
      throw new Overrun('the check took over 5 seconds');
    }
    try {
      const result = vm.runInContext(code, ctx, { timeout: CALL_MS }) as unknown;
      return typeof result === 'string' ? result : '';
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (/timed out/i.test(text)) {
        throw new Overrun(`one call into the game took over ${CALL_MS} ms`);
      }
      throw new Error(text.slice(0, 200));
    }
  };

  try {
    for (const mode of [0, 1, 2]) {
      const ctx = vm.createContext({}, { microtaskMode: 'afterEvaluate' });
      new vm.Script(DRIVER_SOURCE).runInContext(ctx, { timeout: CALL_MS });
      (ctx as { __src?: string }).__src = assembled;
      const made = call(ctx, `__create(__src, ${mode})`);
      if (made !== 'ok') {
        add(failureOf(made));
        continue;
      }
      if (mode === 0) {
        call(ctx, '__tick(3)');
        for (let i = 0; i < INPUTS; i += 1) {
          call(ctx, `__input(${i})`);
          if (i === 100 || i === 200) {
            call(ctx, '__pause()');
            call(ctx, '__resume()');
          }
        }
      } else {
        call(ctx, '__tick(3)');
      }
      const report = JSON.parse(call(ctx, '__finish()')) as {
        handlers: number;
        draws: number;
        failures: string[];
      };
      for (const message of report.failures) {
        add(failureOf(message));
      }
      if (mode === 0 && report.handlers === 0 && report.draws === 0) {
        add({ code: 'IDLE', message: 'the game registers no input handler and draws nothing' });
      }
    }
  } catch (error) {
    if (error instanceof Overrun) {
      add({ code: 'TIMEOUT', message: error.message });
    } else {
      add({ code: 'RUN', message: error instanceof Error ? error.message : String(error) });
    }
  }
  return { ok: failures.length === 0, failures };
}
