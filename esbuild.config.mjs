// esbuild.config.mjs: bundles the extension host and the webview into dist/.
// No flag runs build mode. --watch runs watch mode. --tests runs tests mode,
// which bundles tests/*.test.ts into dist-tests/.
// Every path resolves from the folder that holds this file.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, context } from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));

// Extension host bundle. VS Code provides the vscode module, so it stays external.
// Each mode adds its own minify setting.
const extensionOptions = {
  absWorkingDir: root,
  entryPoints: ['src/extension/extension.ts'],
  outfile: 'dist/extension.js',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  external: ['vscode'],
  metafile: true,
};

// Webview bundle: one IIFE. Font files go to assets/. Each mode adds its own
// minify setting and the React define.
const webviewOptions = {
  absWorkingDir: root,
  entryPoints: ['src/webview/main.tsx'],
  outdir: 'dist/webview',
  entryNames: 'bundle',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  loader: { '.woff2': 'file' },
  assetNames: 'assets/[name]',
  metafile: true,
};

// Panel template. The copy loader writes it unchanged, and the Extension fills
// its tokens at run time.
const htmlOptions = {
  absWorkingDir: root,
  entryPoints: { index: 'src/webview/index.html' },
  outdir: 'dist/webview',
  loader: { '.html': 'copy' },
};

// OFL licence copies for the bundled fonts. Each entry copies the LICENSE file of one
// font package to a target name that keeps the package name. The + stands in for the /
// of a scoped name, so the three copies do not overwrite each other.
const oflCopies = [
  {
    package: '@fontsource/cormorant-garamond',
    source: 'node_modules/@fontsource/cormorant-garamond/LICENSE',
    target: 'OFL-@fontsource+cormorant-garamond.txt',
  },
  {
    package: '@fontsource/alegreya-sans',
    source: 'node_modules/@fontsource/alegreya-sans/LICENSE',
    target: 'OFL-@fontsource+alegreya-sans.txt',
  },
  {
    package: '@fontsource/jetbrains-mono',
    source: 'node_modules/@fontsource/jetbrains-mono/LICENSE',
    target: 'OFL-@fontsource+jetbrains-mono.txt',
  },
];

// Writes the hook bridge placeholder, dist/hook-bridge.cjs. esbuild does not build
// this file. Build and watch mode call this after they clear dist/. mkdirSync
// creates dist/ when esbuild has not written it yet.
function writeHookBridgePlaceholder() {
  const distDir = path.join(root, 'dist');
  mkdirSync(distDir, { recursive: true });
  writeFileSync(
    path.join(distDir, 'hook-bridge.cjs'),
    '// Kiro Familiars hook bridge: added in a later spec.\n',
  );
}

// Copies the OFL licence of each font package into dist/webview/assets/. Build mode
// calls this after the webview and HTML builds. mkdirSync creates the assets folder
// when esbuild wrote no asset. A missing LICENSE file throws, so the build exits 1.
function copyOflLicences() {
  const assetsDir = path.join(root, 'dist', 'webview', 'assets');
  mkdirSync(assetsDir, { recursive: true });
  for (const entry of oflCopies) {
    const sourcePath = path.join(root, entry.source);
    if (!existsSync(sourcePath)) {
      throw new Error(`Kiro Familiars build: LICENSE missing for ${entry.package}`);
    }
    copyFileSync(sourcePath, path.join(assetsDir, entry.target));
  }
}

// Licence file names that the notices step accepts in a package root.
const licenceFilePattern = /^licen[cs]e(\.(md|txt))?$/i;

// Packages that every build bundles, so the notices always cover them (Requirement 12.2).
const requiredNoticePackages = [
  'react',
  'react-dom',
  'scheduler',
  '@fontsource/cormorant-garamond',
  '@fontsource/alegreya-sans',
  '@fontsource/jetbrains-mono',
];

// Returns the npm package name of a metafile input key, or null when the key has no
// node_modules/ segment. The key is normalised to forward slashes first, so Windows paths
// parse the same way. The name is the path after the last node_modules/ segment, cut to one
// segment, or to two when the first segment is a scope such as @fontsource.
function packageNameOf(inputKey) {
  const marker = '/node_modules/';
  // The leading slash lets the marker match when the key starts with node_modules/.
  const padded = `/${inputKey.replace(/\\/g, '/')}`;
  const index = padded.lastIndexOf(marker);
  if (index === -1) return null;
  const segments = padded.slice(index + marker.length).split('/');
  const count = segments[0].startsWith('@') ? 2 : 1;
  return segments.slice(0, count).join('/');
}

// Writes dist/THIRD_PARTY_NOTICES.txt from the metafiles of the extension and webview builds.
// Build mode calls this after both builds. It throws when a required package is missing from
// the metafiles, or when a bundled package has no name, version, licence or licence file.
// Every licence is read before the one write, so a failure leaves no partial file.
function writeThirdPartyNotices(extensionMeta, webviewMeta) {
  const inputKeys = [...Object.keys(extensionMeta.inputs), ...Object.keys(webviewMeta.inputs)];
  const packageNames = new Set();
  for (const key of inputKeys) {
    const name = packageNameOf(key);
    if (name !== null) packageNames.add(name);
  }
  for (const required of requiredNoticePackages) {
    if (!packageNames.has(required)) {
      throw new Error(`Kiro Familiars build: Third_Party_Notices is missing ${required}`);
    }
  }

  const notices = [
    'Third-party notices for Kiro Familiars. Each package below is bundled into dist/.\n\n',
  ];
  for (const name of [...packageNames].sort()) {
    const packageDir = path.join(root, 'node_modules', ...name.split('/'));
    const manifest = JSON.parse(readFileSync(path.join(packageDir, 'package.json'), 'utf8'));
    const { name: packageName, version, license } = manifest;
    if ([packageName, version, license].some((field) => typeof field !== 'string')) {
      throw new Error(
        `Kiro Familiars build: Third_Party_Notices found no name, version or license for ${name}`,
      );
    }
    // The first matching file in sorted order is the licence file.
    const licenceFile = readdirSync(packageDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && licenceFilePattern.test(entry.name))
      .map((entry) => entry.name)
      .sort()[0];
    if (licenceFile === undefined) {
      throw new Error(
        `Kiro Familiars build: Third_Party_Notices found no licence file for ${name}`,
      );
    }
    const licenceText = readFileSync(path.join(packageDir, licenceFile), 'utf8');
    // Adds a final newline when the licence lacks one, so the next header starts its own line.
    const finalNewline = licenceText.endsWith('\n') ? '' : '\n';
    notices.push(`===== ${packageName}@${version} (${license}) =====\n`);
    notices.push(`${licenceText}${finalNewline}\n`);
  }

  // One write, after every licence has been read.
  writeFileSync(path.join(root, 'dist', 'THIRD_PARTY_NOTICES.txt'), notices.join(''));
}

// Build mode: minified output with the production React build.
async function runBuild() {
  // Clear the previous output, so no stale file stays in dist/.
  rmSync(path.join(root, 'dist'), { recursive: true, force: true });
  writeHookBridgePlaceholder();

  const extensionResult = await build({ ...extensionOptions, minify: true });

  const webviewResult = await build({
    ...webviewOptions,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"' },
  });

  await build(htmlOptions);

  copyOflLicences();
  // The notices step reads the metafiles of the two builds above.
  writeThirdPartyNotices(extensionResult.metafile, webviewResult.metafile);
}

// Watch mode: unminified output with the development React build. One context
// per target. Each context rebuilds on save, and the process keeps running.
async function runWatch() {
  rmSync(path.join(root, 'dist'), { recursive: true, force: true });
  writeHookBridgePlaceholder();

  const extensionContext = await context({ ...extensionOptions, minify: false });
  const webviewContext = await context({
    ...webviewOptions,
    minify: false,
    define: { 'process.env.NODE_ENV': '"development"' },
  });
  const htmlContext = await context(htmlOptions);

  await extensionContext.watch();
  await webviewContext.watch();
  await htmlContext.watch();
}

// Tests mode: bundles tests/*.test.ts into dist-tests/. It builds no other target.
async function runTests() {
  rmSync(path.join(root, 'dist-tests'), { recursive: true, force: true });

  // List tests/*.test.ts without recursion. A missing tests/ folder has no test files.
  const testsDir = path.join(root, 'tests');
  const testFiles = existsSync(testsDir)
    ? readdirSync(testsDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.test.ts'))
        .map((entry) => `tests/${entry.name}`)
    : [];
  if (testFiles.length === 0) {
    console.log('no test files in tests/; nothing to build');
    return;
  }

  // outExtension turns tests/x.test.ts into dist-tests/x.test.cjs.
  await build({
    absWorkingDir: root,
    entryPoints: testFiles,
    outdir: 'dist-tests',
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    minify: false,
  });
}

async function main() {
  const flags = new Set(process.argv.slice(2));
  if (flags.has('--watch') && flags.has('--tests')) {
    throw new Error('Pass --watch or --tests, not both.');
  }
  if (flags.has('--tests')) {
    await runTests();
  } else if (flags.has('--watch')) {
    await runWatch();
  } else {
    await runBuild();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
