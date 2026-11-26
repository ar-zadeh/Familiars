// scripts/package-vsix.mjs: builds the extension, checks that `vsce ls` lists only the
// Ship_List, then packages the VSIX. Run it with `npm run package`, which puts node_modules/.bin
// on PATH so the local vsce runs. The script uses no prompts.
//
//   1. node esbuild.config.mjs              build; a failure stops the script with its status
//   2. vsce ls --no-dependencies            list the files the VSIX would hold
//   3. compare that list with the Ship_List. An unexpected or missing file exits 1 with no VSIX.
//   4. vsce package --no-dependencies       write the VSIX; its status becomes the script's status
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// The Ship_List (design.md, Data Models). Entries use forward slashes and match whole strings.
// Keep this list in step with .vscodeignore.
const REQUIRED_PATHS = [
  'package.json',
  'README.md',
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'dist/extension.js',
  'dist/hook-bridge.cjs',
  'dist/night-runcheck.cjs',
  'dist/THIRD_PARTY_NOTICES.txt',
  'dist/webview/index.html',
  'dist/webview/bundle.js',
  'dist/webview/bundle.css',
  'dist/webview/assets/cormorant-garamond-latin-500-normal.woff2',
  'dist/webview/assets/cormorant-garamond-latin-600-normal.woff2',
  'dist/webview/assets/cormorant-garamond-latin-700-normal.woff2',
  'dist/webview/assets/alegreya-sans-latin-400-normal.woff2',
  'dist/webview/assets/alegreya-sans-latin-500-normal.woff2',
  'dist/webview/assets/alegreya-sans-latin-700-normal.woff2',
  'dist/webview/assets/jetbrains-mono-latin-400-normal.woff2',
  'dist/webview/assets/jetbrains-mono-latin-500-normal.woff2',
  'dist/webview/assets/OFL-@fontsource+cormorant-garamond.txt',
  'dist/webview/assets/OFL-@fontsource+alegreya-sans.txt',
  'dist/webview/assets/OFL-@fontsource+jetbrains-mono.txt',
  'media/activity.svg',
];

// Optional: may be listed, but need not be. Its absence is not an error.
const OPTIONAL_PATHS = ['media/icon.png'];

function main() {
  // Step 1: build. The build writes to this terminal directly.
  const build = spawnSync(process.execPath, ['esbuild.config.mjs'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (build.status !== 0) return build.status ?? 1;

  // Step 2: list the files. shell: true lets Windows start the vsce.cmd shim that npm installs.
  const ls = spawnSync('vsce', ['ls', '--no-dependencies'], {
    cwd: root,
    shell: true,
    encoding: 'utf8',
  });
  if (ls.status !== 0) {
    process.stdout.write(ls.stdout ?? '');
    process.stderr.write(ls.stderr ?? '');
    if (ls.error) console.error(ls.error.message);
    return 1;
  }

  // Step 3: one path per line. Trim each line, use forward slashes, and skip blank lines.
  const listed = new Set(
    ls.stdout
      .split('\n')
      .map((line) => line.trim().replace(/\\/g, '/'))
      .filter((line) => line !== ''),
  );

  // Step 4: unexpected = listed but in neither set. missing = required but not listed.
  const shipSet = new Set([...REQUIRED_PATHS, ...OPTIONAL_PATHS]);
  const unexpected = [...listed].filter((entry) => !shipSet.has(entry));
  const missing = REQUIRED_PATHS.filter((entry) => !listed.has(entry));

  // Step 5: name each problem, write no VSIX, and stop before vsce package.
  if (unexpected.length > 0 || missing.length > 0) {
    if (unexpected.length > 0) {
      console.error('Unexpected files in the VSIX (not in the Ship_List):');
      for (const entry of unexpected) console.error(`  ${entry}`);
    }
    if (missing.length > 0) {
      console.error('Missing files (in the Ship_List but not listed by vsce ls):');
      for (const entry of missing) console.error(`  ${entry}`);
    }
    console.error('no .vsix was written');
    return 1;
  }

  // Step 6: package. vsce writes to this terminal, and its status becomes the script's status.
  const pkg = spawnSync('vsce', ['package', '--no-dependencies'], {
    cwd: root,
    shell: true,
    stdio: 'inherit',
  });
  return pkg.status ?? 1;
}

process.exitCode = main();
