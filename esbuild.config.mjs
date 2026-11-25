// esbuild.config.mjs: bundles the extension host, the webview and the hook bridge into dist/.
// No flag runs build mode. --watch runs watch mode. --tests runs tests mode,
// which bundles tests/*.test.ts into dist-tests/ and the hook bridge into dist/hook-bridge.cjs.
// --preview runs preview mode, which bundles the browser preview into dist/preview/ and leaves
// the rest of dist/ alone. --pages runs pages mode, which builds the GitHub Pages demo into
// dist/pages/ and leaves the rest of dist/ alone.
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

// One id for this run. The extension host and the webview of one build get the same value, so the
// webview can tell when Kiro still runs an older host (see src/shared/snapshot.ts).
const BUILD_ID = JSON.stringify(Date.now().toString(36));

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
  define: { __BUILD_ID__: BUILD_ID },
};

// Hook bridge: the Bridge_Script that Kiro runs for each hook event. It bundles only Node
// built-ins and the two shared helper files, so it has no metafile and no notices entry.
// Each mode adds its own minify setting.
const bridgeOptions = {
  absWorkingDir: root,
  entryPoints: ['src/bridge/hookBridge.ts'],
  outfile: 'dist/hook-bridge.cjs',
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node18',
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

// Browser preview bundle: one IIFE that holds the preview host and the webview. The entry is a
// virtual file that imports the host first, so the host's message listener exists before the
// webview sends its ready message. The bundle goes to dist/preview/ only.
const previewOptions = {
  absWorkingDir: root,
  stdin: {
    contents: "import './preview/browserHost';\nimport './webview/main';\n",
    resolveDir: path.join(root, 'src'),
    sourcefile: 'preview-entry.ts',
    loader: 'ts',
  },
  outfile: 'dist/preview/bundle.js',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  loader: { '.woff2': 'file' },
  assetNames: 'assets/[name]',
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

// Copies the OFL licence of each font package into an assets folder: dist/webview/assets/ for
// build mode (called after the webview and HTML builds), dist/pages/assets/ for pages mode.
// mkdirSync creates the folder when esbuild wrote no asset. A missing LICENSE file throws,
// so the build exits 1.
function copyOflLicences(assetsDir = path.join(root, 'dist', 'webview', 'assets')) {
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

  const extensionResult = await build({ ...extensionOptions, minify: true });

  await build({ ...bridgeOptions, minify: true });

  const webviewResult = await build({
    ...webviewOptions,
    minify: true,
    define: { 'process.env.NODE_ENV': '"production"', __DEBUG_VIEW__: 'false', __BUILD_ID__: BUILD_ID },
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

  const extensionContext = await context({ ...extensionOptions, minify: false });
  const bridgeContext = await context({ ...bridgeOptions, minify: false });
  const webviewContext = await context({
    ...webviewOptions,
    minify: false,
    define: { 'process.env.NODE_ENV': '"development"', __DEBUG_VIEW__: 'true', __BUILD_ID__: BUILD_ID },
  });
  const htmlContext = await context(htmlOptions);

  await extensionContext.watch();
  await bridgeContext.watch();
  await webviewContext.watch();
  await htmlContext.watch();
}

// Preview mode: production build of the browser preview into dist/preview/. It clears only
// that folder, so the extension's output in dist/ is kept. The page is the webview's
// template with the bundle names filled in. {{CSP}} and {{NONCE}} stay in the file:
// scripts/preview-server.mjs fills them, with a new nonce for each response.
async function runPreview() {
  const previewDir = path.join(root, 'dist', 'preview');
  rmSync(previewDir, { recursive: true, force: true });

  await buildPreviewBundle(previewDir, false);

  const template = readFileSync(path.join(root, 'src', 'webview', 'index.html'), 'utf8');
  const page = template
    .replaceAll('{{STYLE_URI}}', () => 'bundle.css')
    .replaceAll('{{SCRIPT_URI}}', () => 'bundle.js');
  mkdirSync(previewDir, { recursive: true });
  writeFileSync(path.join(previewDir, 'index.html'), page);
}

// Builds the browser preview bundle, with its CSS and fonts, into outDir. pagesDemo sets the
// __PAGES_DEMO__ define: true gives the GitHub Pages demo, false gives the local preview.
// The caller clears outDir first.
async function buildPreviewBundle(outDir, pagesDemo) {
  await build({
    ...previewOptions,
    outfile: path.join(outDir, 'bundle.js'),
    minify: true,
    define: {
      'process.env.NODE_ENV': '"production"',
      __BUILD_ID__: BUILD_ID,
      __PAGES_DEMO__: pagesDemo ? 'true' : 'false',
      // The debug view is for the local preview only, not the pages demo.
      __DEBUG_VIEW__: pagesDemo ? 'false' : 'true',
    },
  });
}

// Pages mode: the browser demo as a static site in dist/pages/, for GitHub Pages. The page
// is src/preview/pages.html, which has a banner and a static CSP and no nonce. Its asset paths
// are relative, so the site works under a sub-path such as /Familiars/. It clears only
// dist/pages/. The site also ships THIRD_PARTY_NOTICES.txt (a copy of THIRD_PARTY_NOTICES.md,
// as .txt so the browser shows it instead of downloading it) and the font OFL files in
// assets/. The banner links to the notices.
async function runPages() {
  const pagesDir = path.join(root, 'dist', 'pages');
  rmSync(pagesDir, { recursive: true, force: true });

  await buildPreviewBundle(pagesDir, true);

  mkdirSync(pagesDir, { recursive: true });
  copyFileSync(path.join(root, 'src', 'preview', 'pages.html'), path.join(pagesDir, 'index.html'));
  copyFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(pagesDir, 'THIRD_PARTY_NOTICES.txt'));
  copyOflLicences(path.join(pagesDir, 'assets'));
}

// Tests mode: bundles tests/*.test.ts into dist-tests/ and the hook bridge into dist/hook-bridge.cjs,
// unminified. It clears only dist-tests/, so dist/ is not cleared. It builds no other target.
async function runTests() {
  rmSync(path.join(root, 'dist-tests'), { recursive: true, force: true });

  // The bridge test spawns this file, so it is built before the test list is checked.
  await build({ ...bridgeOptions, minify: false });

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
  const modes = ['--watch', '--tests', '--preview', '--pages'].filter((flag) => flags.has(flag));
  if (modes.length > 1) {
    throw new Error('Pass one of --watch, --tests, --preview or --pages.');
  }
  if (flags.has('--tests')) {
    await runTests();
  } else if (flags.has('--watch')) {
    await runWatch();
  } else if (flags.has('--preview')) {
    await runPreview();
  } else if (flags.has('--pages')) {
    await runPages();
  } else {
    await runBuild();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
