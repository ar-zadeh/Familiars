// scripts/quiet-check.mjs: the development check behind the Agent Stop hook.
// Checks that .kiro/ isn't git-ignored, then runs `npm run typecheck` and `npm test`.
// Output reaches Kiro only when something fails, so a passing check costs no credits.
//
//   npm run check                        For you: always runs and prints the result.
//   node scripts/quiet-check.mjs --hook  For the hook: silent when everything passes, and
//                                        skipped when nothing changed since the last pass.
//                                        On a failure it prints at most 20 lines and exits 1,
//                                        so Kiro fixes it once. If the next check fails too,
//                                        it tells Kiro in one line to stop and report, then
//                                        stays silent until a check passes.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const MAX_LINES = 20;
const WATCHED = ['src', 'tests', 'scripts', 'package.json', 'tsconfig.json', 'esbuild.config.mjs', '.gitignore'];
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'dist-tests', '.git']);
const KIRO_PROBES = [
  '.kiro/steering/x.md', '.kiro/specs/x/tasks.md', '.kiro/hooks/x.json',
  '.kiro/agents/x.json', '.kiro/skills/x/SKILL.md', '.kiro/settings/mcp.json',
  '.kiro/hooks/kiro-familiars-bridge.json', '.kiro/hooks/kiro-familiars-approval.json',
  '.kiro/kiro-familiars/hook-bridge.cjs', '.kiro/kiro-familiars/x',
];
const hook = process.argv.includes('--hook');
const root = resolve(process.cwd());

let scripts = {};
try {
  scripts = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).scripts ?? {};
} catch { /* no package.json yet: only the .kiro check runs */ }

const stateFile = join(tmpdir(), 'kiro-familiars-check',
  `${createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16)}.json`);
const readState = () => {
  try { return JSON.parse(readFileSync(stateFile, 'utf8')); } catch { return {}; }
};
const writeState = (value) => {
  try {
    mkdirSync(dirname(stateFile), { recursive: true });
    writeFileSync(stateFile, JSON.stringify(value));
  } catch { /* a check that can't save state still works, it just never skips */ }
};

// Newest modification time under a path, ignoring build output and dependencies.
const newest = (path) => {
  let info;
  try { info = statSync(path); } catch { return 0; }
  if (!info.isDirectory()) return info.mtimeMs;
  let latest = info.mtimeMs;
  for (const name of readdirSync(path)) {
    if (!SKIPPED_DIRS.has(name)) latest = Math.max(latest, newest(join(path, name)));
  }
  return latest;
};

const state = readState();
if (hook && state.passedAt && Math.max(...WATCHED.map((p) => newest(join(root, p)))) <= state.passedAt) {
  process.exit(0); // nothing changed since the last pass
}
const startedAt = Date.now();

// Keep what explains a failure: the failing-tests section when there is one,
// without progress dots, Node's internal stack frames or assertion-object fields.
const NOISE = [/^[.X]+$/, /^at .*(node:|internal\/)/, /^(generatedMessage|code|operator|diff):/, /^[{}]$/];
const usefulLines = (text) => {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^(✖ failing tests:|Failed tests:)/.test(line.trim()));
  return lines.slice(Math.max(start, 0))
    .filter((line) => line.trim() && !NOISE.some((pattern) => pattern.test(line.trim())))
    .slice(0, MAX_LINES);
};

const hasModules = existsSync(join(root, 'node_modules'));
const checks = [
  {
    name: 'the .kiro check',
    run: () => {
      // Kiroween rule: .kiro/ and every folder under it must stay in the repo.
      const git = spawnSync('git', ['check-ignore', '--no-index', ...KIRO_PROBES], { cwd: root, encoding: 'utf8' });
      if (git.error || git.status !== 0) return []; // no git, not a repo, or nothing ignored
      const ignored = git.stdout.split(/\r?\n/).filter(Boolean);
      return [`.gitignore hides ${ignored.join(', ')}. The Kiroween rules require .kiro/ and everything under it to be committed: remove the rule that matches.`];
    },
  },
  // A fresh clone has no node_modules, so typecheck and test can't run yet. They are skipped
  // (see below) instead of failing.
  ...['typecheck', 'test'].filter((name) => scripts[name] && hasModules).map((name) => ({
    name: `npm run ${name}`,
    run: () => {
      const run = spawnSync(`npm run -s ${name}`, { cwd: root, shell: true, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
      return run.status === 0 ? [] : usefulLines(`${run.stdout ?? ''}\n${run.stderr ?? ''}`);
    },
  })),
];

for (const check of checks) {
  const problems = check.run();
  if (problems.length === 0) continue;
  const report = [`quiet-check: ${check.name} failed`, ...problems].join('\n');
  if (!hook) {
    console.error(report);
    process.exit(1);
  }
  const streak = (state.streak ?? 0) + 1;
  writeState({ streak });
  if (streak === 1) {
    console.error(report);
    process.exit(1);
  }
  if (streak === 2) {
    console.log('quiet-check: still failing after one fix attempt. Stop and tell the user; they can run "npm run check" to see the failure.');
  }
  process.exit(0);
}
if (!hasModules && Object.keys(scripts).some((name) => name === 'typecheck' || name === 'test')) {
  // Nothing was type-checked or tested, so this is not a pass: don't record one.
  console.log(hook
    ? 'quiet-check: node_modules is missing, so typecheck and test were skipped.'
    : 'quiet-check: node_modules is missing, so typecheck and test did not run. Run npm install first.');
  process.exit(hook ? 0 : 1);
}
writeState({ passedAt: startedAt, streak: 0 });
if (!hook) console.log(`quiet-check: ${checks.map((check) => check.name).join(', ')}: passed`);
