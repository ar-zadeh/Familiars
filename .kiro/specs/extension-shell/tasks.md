# Implementation Plan: extension-shell

## Overview

This plan builds the extension shell for Kiro Familiars, as defined in `requirements.md` and `design.md`. It covers the manifest and dependencies, the esbuild build with build, watch and tests modes, the extension host with one Panel and the strict Webview_CSP, a placeholder webview that uses the bundled fonts, the build outputs, and a VSIX packaged from the Allowlist.

TypeScript is used for `src/`. The build and packaging scripts are ES modules (`.mjs`), as design.md specifies.

This spec writes no tests. Top-level tasks cannot be optional, so the hand checks sit in sub-task 10.1, which is marked optional.

## Tasks

- [x] 1. Set up the project manifest and dependencies
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.7, 1.8, 1.9, 6.1, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8_
  - [x] 1.1 Create package.json
    - Create `package.json` at the repository root with these values:
      - `name` `kiro-familiars`, `displayName` `Kiro Familiars`, `version` `0.1.0`, `publisher` `kiro-familiars`, `license` `MIT`.
      - `description` `Shows Kiro coding agents as spirits in a candlelit studio.`
      - `repository` `{ "type": "git", "url": "https://github.com/ar-zadeh/Familiars" }`.
      - `engines` `{ "vscode": "^1.85.0" }`, `categories` `["Other"]`, `main` `./dist/extension.js`, `activationEvents` `["onStartupFinished"]`.
      - `capabilities.untrustedWorkspaces`: `supported` `"limited"`, and `description` `The Status Bar item and the Kiro Familiars panel work in Restricted Mode. Features that run kiro-cli or write to .kiro/ need a trusted workspace.`
      - `contributes.commands`: `kiroFamiliars.open` with title `Kiro Familiars: Open`.
      - `contributes.configuration`: title `Kiro Familiars`, with the seven settings below. Each setting has the `description` text given in the package.json section of design.md.
        - `kiroFamiliars.kiroCliPath`: string, default `"kiro-cli"`, `scope` `machine`.
        - `kiroFamiliars.defaultMode`: string, `enum` `["default", "spec"]`, default `"default"`. Uses the default window scope.
        - `kiroFamiliars.trustAllTools`: boolean, default `true`, `scope` `machine`.
        - `kiroFamiliars.maxFocusSlots`: integer, default `4`, `minimum` `1`, `maximum` `6`. Uses the default window scope.
        - `kiroFamiliars.soundEnabled`: boolean, default `true`. Uses the default window scope.
        - `kiroFamiliars.reducedMotion`: boolean, default `false`. Uses the default window scope.
        - `kiroFamiliars.approvalGate`: boolean, default `true`, `scope` `machine`.
      - `devDependencies` with these exact versions, with no `^` or `~`: `@fontsource/alegreya-sans` 5.3.0, `@fontsource/cormorant-garamond` 5.3.0, `@fontsource/jetbrains-mono` 5.3.0, `@types/node` 18.19.130, `@types/react` 19.3.1, `@types/react-dom` 19.3.0, `@types/vscode` 1.85.0, `@vscode/vsce` 4.1.1, `esbuild` 0.28.2, `react` 19.3.1, `react-dom` 19.3.1, `typescript` 5.9.3.
      - Do not add a `scripts` block, `dependencies`, `icon`, or `package.nls.json`. Task 8.1 adds the scripts.
      - Check that the file parses as JSON: `node -e "JSON.parse(require('fs').readFileSync('package.json','utf8'))"`.
      - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.7, 1.8, 1.9, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8_
  - [x] 1.2 Install dependencies and create package-lock.json
    - Run `npm install` in the repository root. This creates `package-lock.json` and `node_modules/`, and keeps the exact versions from task 1.1.
    - Node 22 or newer is needed for `@vscode/vsce` 4.1.1. design.md was verified on Node 24.14.1 with npm 11.21.2.
    - npm 11 prints install-script warnings for `esbuild` and `@vscode/vsce-sign`. These warnings do not fail the install.
    - Check that `node -e "console.log(require('esbuild').version)"` prints `0.28.2`, and that `package-lock.json` pins each devDependency to the version in package.json.
    - _Requirements: 1.9, 6.1_
- [x] 2. Set up TypeScript, the Allowlist and the readme
  - _Requirements: 10.2, 10.3, 11.2, 11.4_
  - [x] 2.1 Create tsconfig.json
    - Create `tsconfig.json` with `compilerOptions`: `target` `ES2022`, `lib` `["ES2022", "DOM"]`, `module` `ESNext`, `moduleResolution` `Bundler`, `jsx` `react-jsx`, `strict` `true`, `noEmit` `true`, `isolatedModules` `true`, `skipLibCheck` `true`, `types` `["node", "vscode"]`.
    - Set `include` to `["src", "tests"]`. This spec does not create the `tests` folder.
    - Check that the file parses as JSON. Do not run `tsc`, because the Stop hook runs the typecheck.
    - _Requirements: 10.2, 10.3_
  - [x] 2.2 Create .vscodeignore
    - Create `.vscodeignore` as the Allowlist. The first line is `**`, which excludes every file. Then re-include only the Ship_List, one entry per line, in this order: `!package.json`, `!README.md`, `!LICENSE`, `!dist/extension.js`, `!dist/hook-bridge.cjs`, `!dist/THIRD_PARTY_NOTICES.txt`, `!dist/webview/index.html`, `!dist/webview/bundle.js`, `!dist/webview/bundle.css`, `!dist/webview/assets/*.woff2`, `!dist/webview/assets/OFL-*.txt`, `!media/icon.png`.
    - _Requirements: 11.2_
  - [x] 2.3 Create README.md
    - Write a short readme that ships in the VSIX. Cover what the extension does now (a status bar item and an Open command that show a placeholder page), that the settings are declared but not read yet, how to build with `npm install` and `npm run build`, and that the code is MIT licensed.
    - _Requirements: 11.2, 11.4_
- [x] 3. Create the esbuild configuration
  - _Requirements: 4.1, 4.2, 4.4, 5.1, 5.2, 5.3, 5.4, 10.4_
  - [x] 3.1 Create esbuild.config.mjs with build mode, the extension target and the webview target
    - Create `esbuild.config.mjs` at the repository root. Resolve every path from the folder that holds this file by setting `absWorkingDir` to that folder on each esbuild call.
    - With no flag, the script runs build mode. Build mode deletes `dist/` before it writes. Task 3.2 adds the `--watch` and `--tests` modes.
    - Extension target: entry `src/extension/extension.ts`, output `dist/extension.js`. Options: `bundle` true, `format` `cjs`, `platform` `node`, `target` `node18`, `external` `['vscode']`, `metafile` true, and minification on.
    - Webview target: entry `src/webview/main.tsx`, `outdir` `dist/webview`, `entryNames` `bundle`, so it writes `dist/webview/bundle.js` and `dist/webview/bundle.css`. Options: `format` `iife`, `platform` `browser`, `target` `es2022`, `jsx` `automatic`, `loader` `{ '.woff2': 'file' }`, `assetNames` `assets/[name]`, `metafile` true, minification on, and `define` `process.env.NODE_ENV` as `"production"`.
    - Wrap the main function as `main().catch((error) => { console.error(error); process.exitCode = 1; })`, so any failure exits with status 1.
    - Do not add the HTML copy, the hook bridge, the OFL copies or the notices here. Tasks 6.2 to 6.4 add them.
    - Check the syntax with `node --check esbuild.config.mjs`. Do not run a build yet, because the source files it names are created in tasks 4 and 5.
    - _Requirements: 4.1, 4.2, 4.4, 5.1, 5.2_
  - [x] 3.2 Add watch mode and tests mode to esbuild.config.mjs
    - Watch mode (`--watch`): delete `dist/`, set the webview `define` to `"development"`, and turn minification off. Create one esbuild context each for the extension target and the webview target. Task 6.2 adds a third context for the HTML copy. Call `ctx.watch()` on each context, and never call `ctx.rebuild()`. The process keeps running.
    - Tests mode (`--tests`): delete `dist-tests/` before it writes. Build neither the extension nor the webview target. Turn minification off and set no React define. List `tests/*.test.ts` without recursion. A missing `tests/` folder counts as no test files. If there are none, log `no test files in tests/; nothing to build` and exit 0. Otherwise bundle the files into `dist-tests/` with `outExtension` `{ '.js': '.cjs' }`, `platform` `node`, `format` `cjs` and `target` `node18`.
    - Check the syntax with `node --check esbuild.config.mjs`. Then run `node esbuild.config.mjs --tests` once. It must exit 0 and log the no-test-files message. This runs only the tests-mode step, not the test runner.
    - _Requirements: 5.3, 5.4, 10.4_
- [x] 4. Build the extension host
  - _Requirements: 1.5, 1.6, 2.1, 2.2, 2.3, 2.4, 3.1, 3.2, 3.3, 9.1, 9.2_
  - [x] 4.1 Create src/extension/panelHtml.ts
    - Create the file with no `vscode` import, so the module stays pure.
    - Export `interface PanelHtmlParts { cspSource: string; nonce: string; styleUri: string; scriptUri: string; }`.
    - Export `createNonce(): string`, which returns `randomBytes(16).toString('base64')`, with `randomBytes` from `node:crypto`.
    - Export `renderPanelHtml(template: string, parts: PanelHtmlParts): string`. Build the Webview_CSP as exactly `default-src 'none'; img-src ${cspSource} data:; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${cspSource};`.
    - Replace the tokens `{{CSP}}`, `{{NONCE}}`, `{{STYLE_URI}}` and `{{SCRIPT_URI}}` with `replaceAll`, using the CSP string, `parts.nonce`, `parts.styleUri` and `parts.scriptUri`. Pass a replacer function, so a `$` in a value is inserted as written.
    - Do not escape the values. Base64 nonces and VS Code URIs need no escaping, as design.md explains.
    - _Requirements: 3.1, 3.2_
  - [x] 4.2 Create src/extension/panel.ts
    - Export `openPanel(extensionUri: vscode.Uri): void` and `closePanel(): void`. Keep one module-level reference to the Panel.
    - `openPanel` runs these steps in order:
      1. If the reference exists, call `reveal()` with no column argument, then return.
      2. Read `dist/webview/index.html` under `extensionUri.fsPath` with `readFileSync`, as UTF-8. Do this before the Panel is created. Do not wrap it in try/catch and do not add a missing-file message, so a missing file throws before any Panel exists.
      3. Call `vscode.window.createWebviewPanel('kiroFamiliars.panel', 'Kiro Familiars', vscode.ViewColumn.Active, options)`. Set the options to `enableScripts: true`, `retainContextWhenHidden: false`, and `localResourceRoots` to `vscode.Uri.joinPath(extensionUri, 'dist', 'webview')` and `vscode.Uri.joinPath(extensionUri, 'media')`. Leave the other options at their defaults. Store the Panel in the module reference.
      4. Set `panel.webview.html` to `renderPanelHtml(template, parts)`. Call `createNonce()` each time, so each Panel gets a new nonce. Set `cspSource` to `webview.cspSource`. Set `styleUri` and `scriptUri` to the `toString()` of `webview.asWebviewUri(...)` for `dist/webview/bundle.css` and `dist/webview/bundle.js`.
      5. Register `onDidDispose` so it clears the module reference.
    - `closePanel` disposes the stored Panel, if one exists.
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 3.3_
  - [x] 4.3 Create src/extension/extension.ts
    - Export `activate(context: vscode.ExtensionContext): void`. It runs these steps and no others:
      1. Create a status bar item with `vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left)`. Set its text to `Kiro Familiars` and its `command` to `kiroFamiliars.open`, then call `show()`.
      2. Register the command `kiroFamiliars.open`. Its handler calls `openPanel(context.extensionUri)`.
      3. Push the status bar item, the command registration, and a `vscode.Disposable` that calls `closePanel()`, onto `context.subscriptions`.
    - Export `deactivate(): void` with an empty body.
    - Do not read workspace folders, check trust, or wrap `activate` in try/catch. The shell behaves the same in Restricted Mode and with no folder open.
    - _Requirements: 1.5, 1.6, 2.4, 9.1, 9.2_
- [x] 5. Build the webview source and styles
  - _Requirements: 6.2, 6.3, 6.4, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_
  - [x] 5.1 Create src/webview/styles/tokens.css
    - Declare these 14 custom properties on `:root`, with the values from the UI tokens table in `.kiro/steering/art-direction.md`:
      - `--ink: #0e0a0f`, `--ink-2: #151017`, `--ink-3: #1e1621`, `--ink-4: #2a2030`
      - `--hair: rgba(214,178,110,.20)`, `--hair-strong: rgba(214,178,110,.48)`
      - `--bone: #efe4cc`, `--bone-2: #cbbda4`, `--muted: #968a99`
      - `--brass: #d6b26e`, `--candle: #f2b45a`, `--done: #93e2b6`, `--rose: #ff8da2`, `--spectral: #b9aaff`
    - Do not add the parchment, button, done-seal, canvas or ghost colours. They are outside the tokens table, and design.md leaves them out of this spec.
    - _Requirements: 7.1_
  - [x] 5.2 Create src/webview/styles/fonts.css
    - Add exactly eight `@font-face` rules. Each has `font-style: normal`, `font-display: swap`, no `unicode-range`, and `src: url('<path>') format('woff2')`. Use the bare package path below, so esbuild resolves it through node_modules.
      - `'Cormorant Garamond'`, weight 500: `@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff2`
      - `'Cormorant Garamond'`, weight 600: `@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2`
      - `'Cormorant Garamond'`, weight 700: `@fontsource/cormorant-garamond/files/cormorant-garamond-latin-700-normal.woff2`
      - `'Alegreya Sans'`, weight 400: `@fontsource/alegreya-sans/files/alegreya-sans-latin-400-normal.woff2`
      - `'Alegreya Sans'`, weight 500: `@fontsource/alegreya-sans/files/alegreya-sans-latin-500-normal.woff2`
      - `'Alegreya Sans'`, weight 700: `@fontsource/alegreya-sans/files/alegreya-sans-latin-700-normal.woff2`
      - `'JetBrains Mono'`, weight 400: `@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2`
      - `'JetBrains Mono'`, weight 500: `@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2`
    - Do not import the stylesheets that the Font_Packages ship.
    - _Requirements: 6.2, 6.3, 6.4, 7.7_
  - [x] 5.3 Create src/webview/styles/placeholder.css
    - `html, body` get `background: var(--ink)` and `color: var(--bone)`.
    - `.placeholder-title` uses Cormorant Garamond at weight 600.
    - `.placeholder-body` uses Alegreya Sans at weight 400.
    - `.key-hint` uses JetBrains Mono at weight 400.
    - `.section-label` uses Alegreya Sans at weight 700, with `font-size: 11px`, `text-transform: uppercase`, `letter-spacing: 0.2em` and `color: var(--brass)`.
    - Choose the sizes of the title, body and key hint, because design.md leaves them open. End each `font-family` list with a generic fallback: `serif`, `sans-serif` or `monospace`.
    - _Requirements: 7.2, 7.3, 7.4, 7.5, 7.6_
  - [x] 5.4 Create src/webview/ui/PlaceholderPage.tsx
    - Export `PlaceholderPage`. It renders these four elements in order:
      - `<h1 className="placeholder-title">` with the text `Kiro Familiars`.
      - `<p className="placeholder-body">` with the text `The studio arrives in a later release. This page checks the visual system.`
      - `<p className="key-hint">` with the text `Command Palette: Kiro Familiars: Open`.
      - `<p className="section-label">` with the text `Visual system check`.
    - The class names must match the rules in `placeholder.css` (task 5.3).
    - _Requirements: 7.3, 7.4, 7.5, 7.6_
  - [x] 5.5 Create src/webview/main.tsx
    - Import the styles in this order: `./styles/tokens.css`, `./styles/fonts.css`, `./styles/placeholder.css`. Tokens come first, so the custom properties exist for the other rules.
    - Get the `#root` element. If it is missing, throw `new Error('Kiro Familiars: the #root element is missing.')`.
    - Call `createRoot(root).render(<PlaceholderPage />)`, with `createRoot` from `react-dom/client`.
    - _Requirements: 6.4, 7.1_
- [x] 6. Create the build outputs
  - _Requirements: 3.1, 3.2, 3.5, 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.4, 6.1, 6.2, 6.3, 6.4, 6.5, 12.1, 12.2_
  - [x] 6.1 Create the HTML template src/webview/index.html
    - Create the file with this structure: `<!DOCTYPE html>`, then `<html lang="en">`. The head holds `<meta charset="UTF-8">`, `<meta http-equiv="Content-Security-Policy" content="{{CSP}}">`, `<meta name="viewport" content="width=device-width, initial-scale=1.0">`, `<title>Kiro Familiars</title>` and `<link rel="stylesheet" href="{{STYLE_URI}}">`.
    - The body holds `<div id="root"></div>` and `<script nonce="{{NONCE}}" src="{{SCRIPT_URI}}"></script>`.
    - The four tokens are the only placeholders. The Extension replaces them at run time (task 4.1). Add no other tokens.
    - _Requirements: 3.1, 3.2, 3.5_
  - [x] 6.2 Add the HTML copy to esbuild.config.mjs and write the hook bridge placeholder
    - HTML copy: entry `{ index: 'src/webview/index.html' }`, `outdir` `dist/webview`, `loader` `{ '.html': 'copy' }`. Build mode builds it once. Watch mode adds one context for it, calls `ctx.watch()` and never calls `rebuild()`, so a save to `src/webview/index.html` rewrites `dist/webview/index.html`.
    - Hook bridge: in build mode and watch mode, after the output folder is cleared, create `dist/` if it is missing (`mkdirSync` with `recursive: true`), then write `dist/hook-bridge.cjs` with `fs.writeFileSync`, imported from `node:fs`. The content is the comment line `// Kiro Familiars hook bridge: added in a later spec.` followed by a newline. esbuild does not build this file. Tests mode does not write it.
    - _Requirements: 4.3, 5.1, 5.4_
  - [x] 6.3 Add the OFL copies to build mode
    - In build mode only, after the bundles are written, copy the `LICENSE` file of each Font_Package into `dist/webview/assets/`:
      - `node_modules/@fontsource/cormorant-garamond/LICENSE` to `OFL-@fontsource+cormorant-garamond.txt`
      - `node_modules/@fontsource/alegreya-sans/LICENSE` to `OFL-@fontsource+alegreya-sans.txt`
      - `node_modules/@fontsource/jetbrains-mono/LICENSE` to `OFL-@fontsource+jetbrains-mono.txt`
    - A missing `LICENSE` file fails the build and names the package.
    - _Requirements: 6.1, 6.5_
  - [x] 6.4 Add the Third_Party_Notices step to build mode
    - In build mode only, write `dist/THIRD_PARTY_NOTICES.txt` in this order:
      1. Take the `inputs` keys from the extension and webview metafiles. Keys use forward slashes.
      2. Skip keys without a `node_modules/` segment. For the rest, take the path after the last `node_modules/`, keeping two segments for scoped names, so `@fontsource/cormorant-garamond` stays whole.
      3. Collect the distinct package names. Fail the build, naming the package, if any of these six is missing: `react`, `react-dom`, `scheduler`, `@fontsource/cormorant-garamond`, `@fontsource/alegreya-sans`, `@fontsource/jetbrains-mono`.
      4. For each package, read `name`, `version` and `license` from `node_modules/<name>/package.json`. Find the first file in the package root whose name matches `/^licen[cs]e(\.(md|txt))?$/i`. Fail the build, naming the package, if there is none.
      5. Write the file only after every licence is read. Build the text in memory, then write it once, so no half-written file remains. Start with one header line (wording is free), then one section per package, sorted by name. Each section begins with `===== <name>@<version> (<license>) =====`, followed by the licence text unchanged.
    - _Requirements: 4.4, 12.1, 12.2_
  - [x] 6.5 Verify the build outputs
    - Run `node esbuild.config.mjs` once. The npm scripts are wired later, in task 8.1.
    - Confirm each of these:
      - `dist/extension.js` is CommonJS and contains `require("vscode")`, so the vscode module is not bundled.
      - `dist/hook-bridge.cjs` holds only the comment line from task 6.2.
      - `dist/webview/index.html` is byte-identical to `src/webview/index.html`.
      - `dist/webview/bundle.js` is minified. `dist/webview/bundle.css` holds the eight `@font-face` rules with `./assets/<name>.woff2` URLs.
      - `dist/webview/assets/` holds exactly the eight woff2 files named in task 5.2 and the three `OFL-@fontsource+<family>.txt` files. It holds no other font format.
      - `dist/THIRD_PARTY_NOTICES.txt` has one section for each of the six packages named in task 6.4.
    - _Requirements: 4.1, 4.2, 4.3, 5.1, 5.2, 6.1, 6.2, 6.3, 6.4, 6.5, 12.1, 12.2_
- [x] 7. Create the packaging script
  - _Requirements: 11.1, 11.3, 11.4, 11.5_
  - [x] 7.1 Create scripts/package-vsix.mjs
    - Run these steps in order:
      1. Run `node esbuild.config.mjs` as a child process with inherited stdio. If it exits non-zero, exit non-zero.
      2. Run `vsce ls --no-dependencies` and capture stdout. If it exits non-zero, print its output and exit non-zero. Run `vsce` by name with `shell: true`, which Windows needs to start the `.cmd` shim that npm installs.
      3. Split stdout into lines. Trim each line, convert backslashes to forward slashes, and skip empty lines.
      4. Compare the listed paths with the two sets below. `unexpected` holds the listed paths that are in neither set. `missing` holds the Required paths that are not listed.
      5. If `unexpected` or `missing` is not empty, print each path under a heading that names the problem, print `no .vsix was written`, and exit 1. Do not run `vsce package`.
      6. Otherwise run `vsce package --no-dependencies` with inherited stdio, and exit with its status.
    - Required paths (the Ship_List, exact):
      - `package.json`, `README.md`, `LICENSE`
      - `dist/extension.js`, `dist/hook-bridge.cjs`, `dist/THIRD_PARTY_NOTICES.txt`
      - `dist/webview/index.html`, `dist/webview/bundle.js`, `dist/webview/bundle.css`
      - `dist/webview/assets/cormorant-garamond-latin-500-normal.woff2`, `dist/webview/assets/cormorant-garamond-latin-600-normal.woff2`, `dist/webview/assets/cormorant-garamond-latin-700-normal.woff2`
      - `dist/webview/assets/alegreya-sans-latin-400-normal.woff2`, `dist/webview/assets/alegreya-sans-latin-500-normal.woff2`, `dist/webview/assets/alegreya-sans-latin-700-normal.woff2`
      - `dist/webview/assets/jetbrains-mono-latin-400-normal.woff2`, `dist/webview/assets/jetbrains-mono-latin-500-normal.woff2`
      - `dist/webview/assets/OFL-@fontsource+cormorant-garamond.txt`, `dist/webview/assets/OFL-@fontsource+alegreya-sans.txt`, `dist/webview/assets/OFL-@fontsource+jetbrains-mono.txt`
    - Optional path: `media/icon.png`. The file does not exist yet, so its absence is not an error.
    - Compare source names only. Do not compare archive names, because vsce renames `LICENSE` and `README.md` inside the .vsix.
    - The script uses no prompts, so it finishes without waiting for input.
    - Check the syntax with `node --check scripts/package-vsix.mjs`. Do not run the script here. Task 9.1 runs it.
    - _Requirements: 11.1, 11.3, 11.4, 11.5_
- [x] 8. Wire the npm scripts
  - _Requirements: 4.1, 5.1, 5.2, 5.3, 5.4, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 11.1_
  - [x] 8.1 Add the build, watch, typecheck, test and package scripts to package.json
    - Add a `scripts` block to `package.json` with these entries:
      - `build`: `node esbuild.config.mjs`
      - `watch`: `node esbuild.config.mjs --watch`
      - `typecheck`: `tsc --noEmit`
      - `test`: `node esbuild.config.mjs --tests && node --test --test-reporter=dot dist-tests/*.test.cjs`
      - `package`: `node scripts/package-vsix.mjs`
    - Do not run `npm test` or `npm run typecheck`. The Stop hook runs them. Check only that package.json still parses as JSON.
    - _Requirements: 4.1, 5.1, 5.2, 5.3, 5.4, 10.1, 10.2, 10.3, 10.4, 11.1_
  - [x] 8.2 Add the check and preview scripts and confirm their behaviour
    - Add `check`: `node scripts/quiet-check.mjs`. Do not change `scripts/quiet-check.mjs`.
    - Add `preview`: `node -e "console.error('The browser preview is not available yet.'); process.exit(1)"`.
    - Run `npm run preview` once. It must print the message and exit with status 1.
    - Run `git status --porcelain -- .gitignore LICENSE scripts/quiet-check.mjs`. The command must print nothing. Any output means one of these files is modified or untracked. git diff can't report untracked files, so this check replaces it.
    - Note: `.gitignore`, `LICENSE` and `scripts/quiet-check.mjs` must be committed before this check can pass.
    - Do not run `npm run check` here, because it runs the typecheck and the test step, which the Stop hook already runs.
    - _Requirements: 10.5, 10.6_
- [x] 9. Final verification
  - _Requirements: 11.1, 11.3, 11.4, 11.5_
  - [x] 9.1 Run npm run package and report the .vsix
    - Run `npm run package` from the repository root. It must finish without prompts, and its check must list no unexpected or missing file.
    - Report the .vsix file name and size in bytes. The file is named `kiro-familiars-0.1.0.vsix`.
    - If the check names a file, stop and report it. Do not edit `.vscodeignore` or the Ship_List to make it pass.
    - _Requirements: 11.1, 11.3, 11.4, 11.5_
- [ ] 10. Final checkpoint - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1–12.2_
  - This spec adds no test files. `npm test` passes when it exits 0 with no files in `tests/` (Requirement 10.4).
  - [~] 10.1 Hand checks with the packaged extension
    - _Requirements: 1.1–12.2_
    - The user performs these checks with the packaged extension. Install the .vsix from task 9.1 with Install from VSIX, then run Developer: Reload Window. Checks on files or builds use the repository or the `dist/` output.
    - Requirement 1.1: open a folder in VS Code with the extension installed. The extension activates without running any command.
    - Requirement 1.2: the Command Palette lists `Kiro Familiars: Open`.
    - Requirement 1.3: `engines.vscode` in package.json is `^1.85.0`.
    - Requirement 1.4: `capabilities.untrustedWorkspaces` in package.json has `supported` `limited` and the description text from task 1.1.
    - Requirement 1.5: in Restricted Mode (an untrusted folder), the status bar item `Kiro Familiars` is visible.
    - Requirement 1.6: in Restricted Mode, the Open command and the status bar item each open the Panel.
    - Requirement 1.7: `publisher` in package.json is `kiro-familiars`.
    - Requirement 1.8: `repository` in package.json is `{ "type": "git", "url": "https://github.com/ar-zadeh/Familiars" }`.
    - Requirement 1.9: `@types/vscode` is `1.85.0` in package.json and in package-lock.json.
    - Requirement 2.1: the Open command opens a Panel titled `Kiro Familiars` in the editor area.
    - Requirement 2.2: with the Panel open, the Open command reveals it, and no second Panel opens.
    - Requirement 2.3: close the Panel, then run the Open command. A new Panel opens.
    - Requirement 2.4: with no folder open, the Open command opens the Panel.
    - Requirement 3.1: in Developer: Open Webview Developer Tools, the `Content-Security-Policy` meta tag holds the Webview_CSP string from task 4.1.
    - Requirement 3.2: close the Panel and open it again. Within each Panel, the nonce in the CSP matches the nonce on the `script` element. The second Panel's nonce differs from the first.
    - Requirement 3.3: in `src/extension/panel.ts`, `localResourceRoots` lists `dist/webview` and `media` only.
    - Requirement 3.4: the Webview_Console shows zero Content Security Policy violations when the Panel loads.
    - Requirement 3.5: when the Panel loads, the Webview requests no resource from outside the webview roots, and it contacts no remote host.
    - Requirement 4.1: `npm run build` writes `dist/extension.js` as CommonJS built from `src/extension/`.
    - Requirement 4.2: `dist/extension.js` contains `require("vscode")`, so the vscode module is not bundled.
    - Requirement 4.3: `dist/hook-bridge.cjs` holds only the comment line `// Kiro Familiars hook bridge: added in a later spec.`
    - Requirement 4.4: in a scratch copy of the repository, delete `src/webview/main.tsx`, run `npm run build`, and confirm it exits non-zero.
    - Requirement 5.1: `npm run build` writes `dist/webview/index.html`, `bundle.js` and `bundle.css`.
    - Requirement 5.2: after `npm run build`, `dist/webview/bundle.js` is minified and uses the production React build.
    - Requirement 5.3: while `npm run watch` runs, `dist/webview/bundle.js` uses the development React build and is not minified.
    - Requirement 5.4, watch check: in a terminal, run `npm run watch` and leave it running. Change the text of the `<title>` element in `src/webview/index.html` and save. Within a few seconds, `dist/webview/index.html` shows the new title, and the watch process did not restart. Then change a visible string in `src/webview/ui/PlaceholderPage.tsx` and save, and confirm that `dist/webview/bundle.js` updates the same way. Undo both changes afterwards.
    - Requirement 6.1: with the network disconnected, `npm run build` succeeds and copies the eight fonts from `node_modules`.
    - Requirement 6.2: `dist/webview/assets/` holds the eight woff2 files named in task 5.2.
    - Requirement 6.3: `dist/` holds no font file other than woff2. It has no woff, ttf, otf or eot file.
    - Requirement 6.4: `src/webview/styles/fonts.css` declares the eight `@font-face` rules itself and imports no stylesheet from a Font_Package.
    - Requirement 6.5: `dist/webview/assets/` holds the three `OFL-@fontsource+<family>.txt` files, and each contains the copyright notice from its LICENSE file.
    - Requirement 7.1: `src/webview/styles/tokens.css` defines the 14 tokens. In Webview Developer Tools, `getComputedStyle(document.documentElement).getPropertyValue('--ink')` returns `#0e0a0f`.
    - Requirement 7.2: when the Panel opens, the page background is `--ink` (`#0e0a0f`) and the text colour is `--bone` (`#efe4cc`).
    - Requirement 7.3: the title `Kiro Familiars` is Cormorant Garamond at weight 600, as the computed style in the Elements panel shows.
    - Requirement 7.4: the body line is Alegreya Sans at weight 400.
    - Requirement 7.5: the key hint is JetBrains Mono at weight 400.
    - Requirement 7.6: the section label is Alegreya Sans at weight 700, 11 px, uppercase, with letter-spacing 0.2em, in `--brass` (`#d6b26e`).
    - Requirement 7.7: Cormorant Garamond, Alegreya Sans and JetBrains Mono render from the bundled files, and the Webview_Console shows zero font-loading errors.
    - Requirement 8.1: in package.json, `kiroFamiliars.kiroCliPath` is a string with default `kiro-cli` and scope `machine`.
    - Requirement 8.2: `kiroFamiliars.defaultMode` is a string with the values `default` and `spec`, and its default is `default`.
    - Requirement 8.3: `kiroFamiliars.trustAllTools` is a boolean with default `true` and scope `machine`.
    - Requirement 8.4: `kiroFamiliars.maxFocusSlots` is an integer from 1 to 6, with default 4.
    - Requirement 8.5: `kiroFamiliars.soundEnabled` is a boolean with default `true`.
    - Requirement 8.6: `kiroFamiliars.reducedMotion` is a boolean with default `false`.
    - Requirement 8.7: `kiroFamiliars.approvalGate` is a boolean with default `true` and scope `machine`.
    - Requirement 8.8: in the Settings editor, search for `kiroFamiliars`. It lists exactly the seven settings above, and each one has a description.
    - Requirement 9.1: after activation, the status bar item `Kiro Familiars` is shown.
    - Requirement 9.2: clicking the status bar item opens the Panel, or reveals it if it is already open, as the Open command does.
    - Requirement 10.1: package.json defines the scripts `build`, `watch`, `typecheck`, `test`, `check`, `package` and `preview`.
    - Requirement 10.2: `npm run typecheck` exits 0 in the repository.
    - Requirement 10.3: in a scratch copy, add a type error to `src/extension/panelHtml.ts`, run `npm run typecheck`, and confirm it exits non-zero.
    - Requirement 10.4: `npm test` exits 0 while `tests/` has no test files.
    - Requirement 10.5: `npm run check` runs `scripts/quiet-check.mjs` and exits with the status that script returns.
    - Requirement 10.6: `npm run preview` prints `The browser preview is not available yet.` and exits non-zero.
    - Requirement 11.1: `npm run package` runs the build, then `vsce package --no-dependencies`.
    - Requirement 11.2: `npx @vscode/vsce ls --no-dependencies` lists only Ship_List files.
    - Requirement 11.3: in a scratch copy, create `scratch.txt` at the root, add the line `!scratch.txt` to `.vscodeignore`, run `npm run package`, and confirm it exits non-zero, names `scratch.txt`, and writes no .vsix.
    - Requirement 11.4: the .vsix holds only Ship_List files, and task 9.1 writes exactly one .vsix.
    - Requirement 11.5: `npm run package` finishes without waiting for input.
    - Requirement 12.1: `npm run build` writes `dist/THIRD_PARTY_NOTICES.txt` with the licence text and copyright notice of each bundled package.
    - Requirement 12.2: the notices file has a section for react, react-dom, scheduler and each of the three Font_Packages.
    - VS Code 1.85 check for the node18 target: if VS Code 1.85 is available, install the .vsix there and open any folder. Confirm the status bar item appears and the Extension Host log shows no activation error. This confirms the node18 target of `dist/extension.js`. Skip this check if 1.85 is not available.

## Notes

- Only sub-task 10.1 is optional. Top-level tasks cannot carry the `*` marker, so the hand checks sit in a sub-task. "Run all Tasks" skips 10.1.
- This spec writes no tests. No task writes a test, and no task runs `npm test` or `npm run typecheck`. The Stop hook runs them through `scripts/quiet-check.mjs`. That script runs each step only when its npm script exists, so the hook stays quiet until task 8.1 adds the scripts.
- No task creates `src/bridge/`, `src/shared/`, `tests/`, `media/`, or any game or audio code.
- No task changes `scripts/quiet-check.mjs`, `.gitignore`, `LICENSE` or `.kiro/steering/`.
- design.md sets every value. Where it leaves one open, the implementer chooses it: the sizes in task 5.3, the wording of the header line in task 6.4, and the wording of the readme in task 2.3.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "2.2", "2.3", "3.1", "4.1", "5.1", "5.2", "5.3"] },
    { "id": 3, "tasks": ["3.2", "4.2", "5.4", "6.1"] },
    { "id": 4, "tasks": ["4.3", "5.5", "6.2"] },
    { "id": 5, "tasks": ["6.3"] },
    { "id": 6, "tasks": ["6.4"] },
    { "id": 7, "tasks": ["6.5"] },
    { "id": 8, "tasks": ["7.1"] },
    { "id": 9, "tasks": ["8.1"] },
    { "id": 10, "tasks": ["8.2"] },
    { "id": 11, "tasks": ["9.1"] },
    { "id": 12, "tasks": ["10.1"] }
  ]
}
```
