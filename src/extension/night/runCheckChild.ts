// The Run_Check child process, bundled to dist/night-runcheck.cjs. Node built-ins only.
// It reads `{ source }` from stdin and writes `{ ok, failures }` to stdout, or with `--cli <folder>` it checks a
// game folder and exits 1 on any failure. The container is this process (heap limit, empty environment,
// wall-clock kill by the parent), because node:vm is not a security boundary.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { formatReport, staticCheck } from '../../shared/night/staticCheck';
import { runDriver } from './runDriver';
function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    process.stdin.on('data', (c: Buffer) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(''));
  });
}

function finish(text: string, code: number): void {
  process.stdout.write(text, () => process.exit(code));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const cli = args.indexOf('--cli');
  if (cli >= 0) {
    const folder = args[cli + 1];
    if (folder === undefined) {
      finish('usage: night-runcheck --cli <game folder>\n', 2);
      return;
    }
    let manifest: string;
    let source: string;
    try {
      manifest = readFileSync(path.join(folder, 'manifest.json'), 'utf8');
      source = readFileSync(path.join(folder, 'game.js'), 'utf8');
    } catch (error) {
      finish(`cannot read the game folder: ${error instanceof Error ? error.message : String(error)}\n`, 1);
      return;
    }
    const first = staticCheck(manifest, source);
    if (!first.ok) {
      finish(`STATIC CHECK FAILED\n${formatReport(first.failures)}`, 1);
      return;
    }
    const second = runDriver(source);
    finish(second.ok ? 'OK: the game passes the static check and the run check\n' : `RUN CHECK FAILED\n${formatReport(second.failures)}`, second.ok ? 0 : 1);
    return;
  }
  let source = '';
  try {
    const parsed = JSON.parse(await readStdin()) as { source?: unknown };
    source = typeof parsed.source === 'string' ? parsed.source : '';
  } catch {
    finish(JSON.stringify({ ok: false, failures: [{ code: 'RUN', message: 'the run check got no game text' }] }), 0);
    return;
  }
  finish(JSON.stringify(runDriver(source)), 0);
}

void main();