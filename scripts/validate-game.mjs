// Checks a night game folder (manifest.json + game.js) with the same validator the extension uses.
// Usage: node scripts/validate-game.mjs <game folder>
// It builds dist/night-runcheck.cjs (node esbuild.config.mjs --validator), runs the static check and the run
// check in it, prints the report, and exits 1 on any failure. No network.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const folder = process.argv[2];
if (folder === undefined) {
  console.error('usage: node scripts/validate-game.mjs <game folder>');
  process.exit(2);
}

const built = spawnSync(process.execPath, [path.join(root, 'esbuild.config.mjs'), '--validator'], {
  cwd: root,
  stdio: ['ignore', 'inherit', 'inherit'],
});
if (built.status !== 0) {
  console.error('could not build the validator');
  process.exit(2);
}

const result = spawnSync(
  process.execPath,
  ['--max-old-space-size=128', path.join(root, 'dist', 'night-runcheck.cjs'), '--cli', path.resolve(folder)],
  { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ELECTRON_RUN_AS_NODE: '1', SystemRoot: process.env.SystemRoot ?? '' } },
);
process.stdout.write(result.stdout ?? '');
process.stderr.write(result.stderr ?? '');
process.exit(result.status === 0 ? 0 : 1);