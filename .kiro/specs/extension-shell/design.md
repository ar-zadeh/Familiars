# Design Document: extension-shell

## Overview

This design covers the extension shell for Kiro Familiars: the base that later features build on. It defines five things:

- an extension that activates at startup, a status bar item, and one command (Open_Command). The command and the status bar item open a single Panel;
- a strict Webview_CSP and a Panel_HTML built from a template in dist/webview;
- a build (one esbuild configuration) that writes the extension host bundle, the hook bridge placeholder and the webview bundle, and bundles the three brand font families with their OFL licences;
- the seven Extension_Settings declared in package.json, with no code that reads them;
- a VSIX built from an Allowlist, so only the Ship_List reaches the package.

The Panel shows a placeholder page that uses the Art_Direction_Tokens and the bundled fonts. The shell contains no studio logic. Later specs add src/shared/, the kiro-cli runner, the hook installer and the games.

## Research Findings

The design rests on these sources and local experiments. Experiments ran in scratch folders outside the workspace, with the versions pinned below.

**VS Code documentation and API typings**

- The [webview guide](https://code.visualstudio.com/api/extension-guides/webview) says webview contents are created when the webview becomes visible and destroyed when it moves to the background, so state inside the webview is lost. It recommends keeping the webview stateless and restoring it from messages. It also gives the `<meta http-equiv="Content-Security-Policy">` form and the `cspSource` placeholder. **Impact:** the webview holds no state, and retainContextWhenHidden stays off.
- The VS Code typings in [vscode.d.ts](https://raw.githubusercontent.com/microsoft/vscode/main/src/vscode-dts/vscode.d.ts) describe `retainContextWhenHidden` as high memory overhead. A hidden webview cannot receive messages, even with the option set. **Impact:** the option is off, and the host sends nothing to a hidden Panel.
- [Activation events](https://code.visualstudio.com/api/references/activation-events) describe `onStartupFinished` as firing some time after startup, without slowing startup. **Impact:** the activation event is `onStartupFinished`.
- The [extension manifest reference](https://code.visualstudio.com/api/references/extension-manifest) defines the `capabilities` object for limited workspaces. The [workspace trust guide](https://code.visualstudio.com/api/extension-guides/workspace-trust) defines `limited` as: some features work in Restricted Mode, and trust-sensitive features stay off until trust is granted. **Impact:** `capabilities.untrustedWorkspaces.supported` is `"limited"`.
- VS Code 1.85's own [package.json](https://raw.githubusercontent.com/microsoft/vscode/release/1.85/package.json) pins `electron` to 25.9.7 and `@types/node` to `18.x`. **Impact:** the extension bundle targets `node18`, and `@types/node` is pinned to 18.19.130.

**esbuild** (version 0.28.2)

- The [esbuild content-types page](https://esbuild.github.io/content-types/) describes the `file` loader (copies the file to the output directory and embeds its name) and the `copy` loader (copies the file and keeps the reference). The design uses both. Local runs confirmed the output layout (see the table below).

**npm registry** (checked with `npm view` in this session)

- Exact versions are listed under Dependencies and Versions. The three font packages each have version 5.3.0, and each ships `files/<family>-latin-<weight>-normal.woff2` and a `LICENSE` file.

**Local experiments**

| Experiment | Result | Design consequence |
|---|---|---|
| esbuild: bare package URL in a CSS `url()` | Resolves through node_modules. The relative form `../../node_modules/...` also resolves. | Font rules use the bare package URL. |
| esbuild: `file` loader with `assetNames: 'assets/[name]'` | Writes `assets/<name>.woff2` and rewrites the CSS URL to `./assets/<name>.woff2`. | No custom font copy step. |
| esbuild: metafile input paths | Forward slashes on Windows, for example `node_modules/@fontsource/x/files/y.woff2`. The font files appear as inputs. | Notices read package names from the metafile. |
| esbuild: `copy` loader on `index.html` | Output is byte-identical to the source. | The HTML template is copied as is. |
| esbuild: `context.watch()` without a prior `rebuild()` | Process stays alive. A save rebuilds the bundle with no restart. A syntax error is logged and watching continues. A failing `rebuild()` rejects and ends the process, so the design never calls it. | Watch mode uses `ctx.watch()` only. |
| React 19.3.1 with `process.env.NODE_ENV` defined | Production: 223 KB minified, no development strings. Development: 1.24 MB with them. The metafile lists exactly `react`, `react-dom` and `scheduler`. | The define selects the React build; the notices list comes from the metafile. |
| `node --test dist-tests/*.test.cjs` with no matching files, run under `cmd` | Exit 0, both with the folder missing and with it empty. | Requirement 10.4 holds on Node 24.14.1. |
| `vsce ls --no-dependencies` | One forward-slash path per line, unordered. Omits `.vscodeignore` and anything the Allowlist excludes. | The packaging check compares `vsce ls` output as a set. |
| `vsce package --no-dependencies` | Runs without prompts and writes one `.vsix`. Inside the archive it renames `LICENSE` to `LICENSE.txt` and `README.md` to `readme.md`, and adds two generated entries. | The check compares source names from `vsce ls`, not archive names. |
| `npm run preview` with the planned script | Prints the message and exits 1. | Requirement 10.6 holds. |

## Architecture

### Build outputs

```mermaid
flowchart LR
  subgraph Sources
    S1["src/extension/*.ts"]
    S2["src/webview/main.tsx + styles/*.css + ui/*.tsx"]
    S3["src/webview/index.html"]
    S4["node_modules/@fontsource/* (woff2 and LICENSE)"]
  end
  ESB["esbuild.config.mjs"]
  subgraph Dist["dist/ (build output)"]
    D1["extension.js (CJS, vscode external)"]
    D2["hook-bridge.cjs (one comment line)"]
    D3["webview/bundle.js (IIFE, React production)"]
    D4["webview/bundle.css"]
    D5["webview/index.html (template)"]
    D6["webview/assets/*.woff2"]
    D7["webview/assets/OFL-@fontsource+*.txt"]
    D8["THIRD_PARTY_NOTICES.txt"]
  end
  S1 --> ESB --> D1
  S2 --> ESB --> D3
  ESB --> D4
  ESB --> D6
  S3 --> ESB --> D5
  S4 --> ESB --> D6
  S4 --> D7
  ESB -. "metafile" .-> D8
  ESB -. "fs.writeFileSync (not esbuild)" .-> D2
```

### Packaging

```mermaid
flowchart TD
  B["node esbuild.config.mjs (build)"] --> L["vsce ls --no-dependencies"]
  L --> C{"listed files equal Ship_List?"}
  C -- "no: name each file, exit 1" --> X["no .vsix written"]
  C -- yes --> P["vsce package --no-dependencies"]
  P --> V["kiro-familiars-VERSION.vsix"]
```

### Run time

```mermaid
flowchart LR
  A["VS Code starts (onStartupFinished)"] --> SB["Status_Bar_Item shown"]
  A --> R["kiroFamiliars.open registered"]
  SB -- "click runs the same command" --> R
  R --> P{"Panel open?"}
  P -- yes --> RV["reveal existing Panel"]
  P -- no --> NP["read dist/webview/index.html, then create Panel"]
  NP --> H["add Nonce, Webview_CSP, asset URIs"]
  H --> W["webview loads bundle.css and bundle.js"]
```

## Design Decisions

| # | Topic | Decision | Reason |
|---|---|---|---|
| 1 | esbuild configuration | One `esbuild.config.mjs` with three esbuild targets: extension (CJS), webview (IIFE), and the HTML copy. It also writes the hook bridge placeholder with `fs.writeFileSync`. Three modes: build, `--watch`, `--tests`. | One place for all bundling. Watch uses one context per target, so a change rebuilds only the targets that use the changed file. |
| 2 | Font pipeline | Hand-written `@font-face` rules in `fonts.css` use bare package URLs. The `file` loader copies the woff2 files into `dist/webview/assets`. | Verified locally. Only referenced files are emitted, and no copy step is needed. |
| 3 | OFL copies | Each Font_Package `LICENSE` is copied to `dist/webview/assets/OFL-@fontsource+<family>.txt`. | The name keeps the package name. The `+` replaces the `/` in scoped names, which a file name cannot contain. |
| 4 | Hook bridge placeholder | `fs.writeFileSync` writes the comment line to `dist/hook-bridge.cjs` in build and watch mode. | The file is fixed text, so it needs no bundler. Requirement 4.3 makes the comment line the file's only content. A later spec replaces the write with an esbuild target for its source. |
| 5 | Panel HTML | The build copies a template with four tokens. The Extension fills them at run time. | The Nonce and `cspSource` exist only at run time. |
| 6 | Third_Party_Notices | The build writes `dist/THIRD_PARTY_NOTICES.txt` from the esbuild metafile and fails if a bundled package has no licence file. | The list follows the real bundle, so package changes update it. |
| 7 | Panel lifecycle | One Panel per session. The Open_Command and the Status_Bar_Item run the same command. `retainContextWhenHidden` is false. | The host owns the state (tech.md), and the hidden-webview budget rules out keeping the page alive. |
| 8 | package.json | Settings and command declared as Requirements 1 and 8 specify. No `package.nls.json`. The untrustedWorkspaces description is inline. | Localisation is out of scope, and the Ship_List excludes `package.nls.json`. |
| 9 | Packaging check | `scripts/package-vsix.mjs` builds, runs `vsce ls`, compares the output with the Ship_List, and runs `vsce package` only when the comparison passes. `scripts/quiet-check.mjs` is unchanged. | `vsce ls` is the list of files that would ship. Checking it before packaging means no `.vsix` is written for a bad file set. |
| 10 | Dependencies | Exact versions from the registry (see Dependencies and Versions). | Reproducible builds, and each pin has a checked registry entry. |
| 11 | .gitignore | No change. The existing file already ignores `node_modules/`, `dist/`, `dist-tests/` and `*.vsix`, and has no `.kiro` rule. | Requirement and tech.md compliance. |
| 12 | `npm run preview` | The script prints that the preview is not available yet, then exits 1. | Requirement 10.6. |

**TypeScript version.** The `typescript` dist-tag `latest` is 7.0.2, a native-compiler line. This design pins 5.9.3, the latest 5.9 release, so the `tsc --noEmit` check runs on the compiler this design was written against. Moving to 7.x is a separate decision.

## Components and Interfaces

### Files in this spec

| Path | Change | Purpose |
|---|---|---|
| `package.json` | new | Manifest, npm scripts, pinned dependencies. |
| `tsconfig.json` | new | Strict TypeScript settings for `npm run typecheck`. |
| `esbuild.config.mjs` | new | Build, watch and tests modes (see Build Pipeline). |
| `scripts/package-vsix.mjs` | new | Build, Ship_List check, then `vsce package`. |
| `.vscodeignore` | new | The Allowlist. |
| `README.md` | new | Short readme. It ships in the VSIX, as the package-vsix skill expects. |
| `src/extension/extension.ts` | new | `activate`, `deactivate`, the command and the Status_Bar_Item. |
| `src/extension/panel.ts` | new | The single Panel and its lifecycle. |
| `src/extension/panelHtml.ts` | new | Pure function that fills the HTML template. |
| `src/webview/index.html` | new | Template for Panel_HTML. |
| `src/webview/main.tsx` | new | React entry. Imports the styles in order. |
| `src/webview/ui/PlaceholderPage.tsx` | new | The Placeholder_Page component. |
| `src/webview/styles/tokens.css` | new | Art_Direction_Tokens, imported first. |
| `src/webview/styles/fonts.css` | new | The Webview_Bundle's own @font-face rules. |
| `src/webview/styles/placeholder.css` | new | Placeholder_Page layout and type styles. |
| `src/bridge/` | new, empty | Reserved for the hook bridge source. Git does not track empty folders, so the folder appears in the repository once a later spec adds a file. The build does not read it. |
| `.gitignore` | unchanged | Already complies (decision 11). |
| `scripts/quiet-check.mjs` | unchanged | Runs as it is through `npm run check`. |
| `LICENSE` | unchanged | MIT. Its copyright line names "Kiro Familiars contributors". |

No file under src/shared/, src/bridge/ source, tests/, or any game or audio code is created.

### Extension host

```ts
// src/extension/extension.ts
export function activate(context: vscode.ExtensionContext): void;
export function deactivate(): void;
```

`activate` runs once at startup (`onStartupFinished`). It does three things and touches nothing else:

1. Creates a Status_Bar_Item on the left with the text `Kiro Familiars` and sets its `command` to `kiroFamiliars.open`. Then it calls `show()`.
2. Registers the command `kiroFamiliars.open`. The handler calls `openPanel(context.extensionUri)`.
3. Pushes the status bar item, the command registration and a disposable that closes the Panel onto `context.subscriptions`.

`deactivate` is empty. The subscriptions release the items. The Extension reads no workspace folder and checks no trust state, so it behaves the same in Restricted Mode and when no folder is open (Requirements 1.5, 1.6, 2.4, 9.1).

```ts
// src/extension/panel.ts
export function openPanel(extensionUri: vscode.Uri): void;
export function closePanel(): void;
```

`openPanel` keeps one module-level reference to the Panel. The steps run in this order:

1. If a Panel exists, call `reveal()` with no column argument, so the Panel keeps its editor group. Then return.
2. Read `dist/webview/index.html` under `extensionUri.fsPath` with `readFileSync` from `node:fs`, as UTF-8. A missing file throws here, before any Panel exists, so no empty Panel is left open.
3. Create the Panel with `createWebviewPanel('kiroFamiliars.panel', 'Kiro Familiars', ViewColumn.Active, options)`. The options are described under Panel Lifecycle. Store the reference, then set `panel.webview.html` to `renderPanelHtml(template, parts)`, where `template` is the text from step 2. `parts` needs `webview.cspSource` and the asset URIs, which exist only once the Panel is created.
4. Register `onDidDispose` to clear the stored reference when the user closes the Panel, so the next call creates a new one (Requirement 2.3).

Because these steps run synchronously, a second command call cannot start a second Panel while the first is opening.

```ts
// src/extension/panelHtml.ts  (no vscode import, so it can be tested later)
export interface PanelHtmlParts {
  cspSource: string;   // webview.cspSource
  nonce: string;       // from createNonce()
  styleUri: string;    // webview.asWebviewUri(dist/webview/bundle.css).toString()
  scriptUri: string;   // webview.asWebviewUri(dist/webview/bundle.js).toString()
}
export function createNonce(): string;                    // randomBytes(16).toString('base64')
export function renderPanelHtml(template: string, parts: PanelHtmlParts): string;
```

`renderPanelHtml` builds the Webview_CSP from `parts`, then replaces the four tokens in the template with `replaceAll`. The CSP string is exactly the one in tech.md:

`default-src 'none'; img-src ${cspSource} data:; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${cspSource};`

Base64 nonces contain only letters, digits, `+`, `/` and `=`. These are valid in a CSP nonce-source, and none of them needs HTML escaping. The `cspSource` and URI values come from VS Code and contain no quotes or angle brackets, so the design does not escape them. If a later feature puts user text into the template, that feature must escape it.

### Webview

The Webview_Bundle consists of the template, one React entry, one component, and three stylesheets.

```html
<!-- src/webview/index.html (copied to dist/webview/index.html as is) -->
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="{{CSP}}">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Kiro Familiars</title>
    <link rel="stylesheet" href="{{STYLE_URI}}">
  </head>
  <body>
    <div id="root"></div>
    <script nonce="{{NONCE}}" src="{{SCRIPT_URI}}"></script>
  </body>
</html>
```

```tsx
// src/webview/main.tsx
import './styles/tokens.css';      // first, so the custom properties exist for the rest
import './styles/fonts.css';
import './styles/placeholder.css';
import { createRoot } from 'react-dom/client';
import { PlaceholderPage } from './ui/PlaceholderPage';

const root = document.getElementById('root');
if (!root) throw new Error('Kiro Familiars: the #root element is missing.');
createRoot(root).render(<PlaceholderPage />);
```

Esbuild keeps the import order when it writes `bundle.css`, so the tokens come first in the output.

`PlaceholderPage` renders one element for each style the requirements name:

| Element | Class | Font and weight | Content (placeholder copy) |
|---|---|---|---|
| `h1` | `placeholder-title` | Cormorant Garamond 600 | Kiro Familiars |
| `p` | `placeholder-body` | Alegreya Sans 400 | The studio arrives in a later release. This page checks the visual system. |
| `p` | `key-hint` | JetBrains Mono 400 | Command Palette: Kiro Familiars: Open |
| `p` | `section-label` | Alegreya Sans 700 | Visual system check (uppercase by CSS) |

The copy is placeholder text, so the implementer can change it without changing the design.

Style files:

- `tokens.css` declares the 14 colour tokens from the UI tokens table of art-direction.md on `:root`, using the same names: `--ink`, `--ink-2`, `--ink-3`, `--ink-4`, `--hair`, `--hair-strong`, `--bone`, `--bone-2`, `--muted`, `--brass`, `--candle`, `--done`, `--rose`, `--spectral`. The parchment, button and canvas colours are not in that table, so this spec does not define them.
- `fonts.css` holds the eight own `@font-face` rules (see Build Pipeline, Font pipeline).
- `placeholder.css` sets `html, body` to `background: var(--ink)` and `color: var(--bone)`. It also sets the four text styles in the table. The `section-label` rule uses 11 px, weight 700, `text-transform: uppercase`, `letter-spacing: 0.2em` and `color: var(--brass)`, as Requirement 7.6 requires. Title and body sizes are placeholder choices.

### Hook bridge placeholder

No hook bridge source exists in this spec. The build writes `dist/hook-bridge.cjs` as one comment line (Build Pipeline, Hook bridge placeholder). The file contains no code, so it cannot run. The VSIX still includes it, because the hook bridge spec replaces that write with an esbuild target for its source and does not change the output path.

### Packaging check

```js
// scripts/package-vsix.mjs
// Run by: npm run package
// 1. node esbuild.config.mjs              (build; any failure exits non-zero)
// 2. vsce ls --no-dependencies            (captures stdout; one path per line)
// 3. compare the set of listed paths with SHIP_LIST (exact match, see Data Models)
// 4. vsce package --no-dependencies       (only when step 3 passes; stdio inherited)
```

The script runs `vsce` by name. npm adds `node_modules/.bin` to `PATH` for scripts, so the pinned local `vsce` runs. The documented entry point is `npm run package`. Running the file with plain `node`, outside npm, may not find the local `vsce`.

## Build Pipeline

All build steps live in `esbuild.config.mjs` at the project root. Paths resolve from the folder that holds that file.

### Modes

| Command | Flag | React build | Minify | Writes | Process |
|---|---|---|---|---|---|
| `npm run build` | none | production (`process.env.NODE_ENV` defined as `"production"`) | yes | all of `dist/`, including the notices file | exits when done |
| `npm run watch` | `--watch` | development (`"development"`) | no | the `dist/` outputs, rebuilt on each save | keeps running |
| `npm test`, first step | `--tests` | not used | no | `dist-tests/*.test.cjs` | exits when done |

`npm run package` runs build mode first (see Packaging check). Each mode deletes its output folder (`dist/` or `dist-tests/`) before it writes, so no stale file can reach the VSIX.

Any failure exits with status 1: an esbuild error, a missing licence file, or a missing package. This meets Requirement 4.4. The top level is `main().catch((error) => { console.error(error); process.exitCode = 1; })`.

### Targets

| Output | Input | Options that matter |
|---|---|---|
| `dist/extension.js` | `src/extension/extension.ts` | `bundle: true`, `format: 'cjs'`, `platform: 'node'`, `target: 'node18'`, `external: ['vscode']`, `metafile: true`. Minified in build mode only. |
| `dist/hook-bridge.cjs` | None. The content is a fixed comment line. | Not an esbuild target. `fs.writeFileSync` writes it once per run in build and watch mode, after the clear step deletes `dist/`. Tests mode does not write it. |
| `dist/webview/bundle.js` and `bundle.css` | `src/webview/main.tsx` | `entryNames: 'bundle'`, `format: 'iife'`, `platform: 'browser'`, `target: 'es2022'`, `jsx: 'automatic'`, `loader: { '.woff2': 'file' }`, `assetNames: 'assets/[name]'`, `define: { 'process.env.NODE_ENV': '"production"' }` in build mode or `'"development"'` in watch mode, `metafile: true`. Minified in build mode only. |
| `dist/webview/index.html` | `src/webview/index.html` | `entryPoints: { index: ... }`, `loader: { '.html': 'copy' }`, `outdir: 'dist/webview'`. |

Requirement 5.2 is met by `format: 'iife'` with `minify: true` and the production define. Requirement 5.3 is met by the development define, with minification off.

Watch mode creates one esbuild context for each of the extension, the webview and the HTML copy. Each context calls `ctx.watch()` and no `ctx.rebuild()`. A change to a file under `src/webview/` rebuilds the webview target only, which meets Requirement 5.4. Without a call to `rebuild()` before `watch()`, a failing first build does not stop the process: esbuild logs the error and keeps watching. A syntax error on a later save is logged the same way, and the next valid save rebuilds the output.

Tests mode lists `tests/*.test.ts` without recursion. A missing `tests/` folder counts as no test files. If there are none, the step logs `no test files in tests/; nothing to build` and exits 0, as Requirement 10.4 requires. Otherwise it bundles the files into `dist-tests/` with `outExtension: { '.js': '.cjs' }`, so `tests/x.test.ts` becomes `dist-tests/x.test.cjs`, which matches the glob in the `test` script. Both cases were run in the scratch project.

### Font pipeline

`src/webview/styles/fonts.css` has eight `@font-face` rules, one for each Bundled_Font. Each rule has this form:

```css
@font-face {
  font-family: 'Cormorant Garamond';
  font-style: normal;
  font-weight: 600;
  font-display: swap;
  src: url('@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2') format('woff2');
}
```

| CSS font-family | Package (5.3.0) | Weights | File under `files/` |
|---|---|---|---|
| Cormorant Garamond | `@fontsource/cormorant-garamond` | 500, 600, 700 | `cormorant-garamond-latin-<weight>-normal.woff2` |
| Alegreya Sans | `@fontsource/alegreya-sans` | 400, 500, 700 | `alegreya-sans-latin-<weight>-normal.woff2` |
| JetBrains Mono | `@fontsource/jetbrains-mono` | 400, 500 | `jetbrains-mono-latin-<weight>-normal.woff2` |

How esbuild handles these URLs, verified locally:

1. A bare package path such as `@fontsource/.../files/x.woff2` resolves through `node_modules`. No copy script is needed.
2. The `file` loader writes each referenced file to `dist/webview/assets/<name>.woff2`. The extension is added automatically from the source file.
3. The CSS keeps a relative reference, `./assets/<name>.woff2`, which resolves against `bundle.css`.

The rules use only `format('woff2')`, and esbuild emits only referenced files, so dist holds no other font format (Requirement 6.3). All eight rules must stay in `fonts.css`. Without a rule, esbuild does not emit that file, and the packaging check flags it as missing (see Data Models). Browsers fetch a face only when text uses it, so the four unused faces cost nothing at run time.

The rules omit `unicode-range`. Each weight ships one Latin file, and the browser uses it for any character it has. A Latin range would only limit when the file is requested, and the placeholder page uses plain Latin text.

### OFL copies

After the build writes the bundles, it copies the `LICENSE` file of each Font_Package into `dist/webview/assets/` with the name `OFL-@fontsource+<family>.txt`. The three names are:

- `OFL-@fontsource+cormorant-garamond.txt`
- `OFL-@fontsource+alegreya-sans.txt`
- `OFL-@fontsource+jetbrains-mono.txt`

The `+` replaces the `/` in the scoped package name, because a file name cannot contain `/`. The name still identifies the package, and a `+` in the name maps back to `/`. The copies are made in build mode only, because Requirement 6.5 applies to `npm run build`. A missing `LICENSE` file fails the build. The verified Cormorant licence opens with its copyright line, "Copyright 2015 The Cormorant Project Authors", so each copy carries its own copyright notice.

### Hook bridge placeholder

The build writes `dist/hook-bridge.cjs` with `fs.writeFileSync`, not with esbuild. The content is the comment line `// Kiro Familiars hook bridge: added in a later spec.` followed by a newline. The file has no executable code, which meets Requirement 4.3.

In build and watch mode, the write runs after the clear step deletes `dist/`. The script creates `dist/` if it is missing, with `mkdirSync` and `{ recursive: true }`, and then calls `writeFileSync`. Tests mode does not write the file.

When the hook bridge spec adds `src/bridge/hookBridge.ts`, it replaces this write with an esbuild target for that entry. The output path stays the same.

### Third_Party_Notices

The build writes `dist/THIRD_PARTY_NOTICES.txt` in build mode only. The file lists every package whose code or files are bundled into `dist`. Its contents come from the esbuild metafile, so the list follows the bundle when packages change. The steps are:

1. Take the `inputs` keys of the metafiles from the extension and webview builds. Each key uses forward slashes, even on Windows.
2. Skip keys without a `node_modules/` segment, since they are project source. For the rest, take the segment after the last `node_modules/`. Scoped names keep two segments, so `@fontsource/cormorant-garamond` stays whole.
3. Collect the distinct package names. Check that these six are present: `react`, `react-dom`, `scheduler`, `@fontsource/cormorant-garamond`, `@fontsource/alegreya-sans` and `@fontsource/jetbrains-mono`. If one is missing, the build fails with an error that names it (Requirement 12.2).
4. For each package, read `node_modules/<name>/package.json` for `name`, `version` and `license`. Find its licence file in the package root: the first file matching `/^licen[cs]e(\.(md|txt))?$/i`. If there is none, the build fails and names the package.
5. After every licence is read, write the file. It starts with one header line, then one section per package, sorted by name. Each section has a line `===== <name>@<version> (<license>) =====`, then the licence file's text, unchanged.

A React entry built locally gave exactly `react`, `react-dom` and `scheduler` in its metafile, which matches Requirement 12.2.

## Panel Lifecycle

`openPanel` creates the Panel with these options:

```ts
vscode.window.createWebviewPanel(
  'kiroFamiliars.panel',                 // viewType
  'Kiro Familiars',                      // title (Requirement 2.1)
  vscode.ViewColumn.Active,              // editor area, active group
  {
    enableScripts: true,                 // bundle.js needs scripts
    retainContextWhenHidden: false,
    localResourceRoots: [
      vscode.Uri.joinPath(extensionUri, 'dist', 'webview'),
      vscode.Uri.joinPath(extensionUri, 'media'),
    ],                                   // the Webview_Roots (Requirement 3.3)
  },
);
```

Other options (`enableFindWidget`, `enableForms`, `enableCommandUris`, `portMapping`) keep their defaults, because the Panel needs none of them.

### retainContextWhenHidden: false

The choice rests on three points:

1. **Host-owned state.** tech.md says the host owns all state, and the webview renders snapshots without keeping its own. The webview therefore has nothing to keep. The webview guide also says webview state is lost when the Panel goes to the background, and recommends a stateless webview. Later specs restore the view from host messages when the Panel reappears.
2. **Hidden-webview budget.** tech.md says to draw nothing while the webview is hidden, and to free canvases, GL contexts, audio and listeners when they close. Retaining the context keeps the page's scripts and graphics memory alive while the Panel is hidden. That contradicts the budget.
3. **VS Code's own guidance.** The API typings describe the option as high memory overhead, for panels whose context cannot be saved and restored quickly. They also say a hidden webview cannot receive messages, even when the option is set. The Kiro Familiars host has no state the webview needs while hidden, so the option buys nothing here.

The cost is a reload when the Panel comes back. The reload shows the same HTML again, since VS Code keeps the last value of `webview.html`. That is the trade-off the design accepts for now.

### Lifecycle states

| Event | Result |
|---|---|
| Open_Command or Status_Bar_Item, no Panel open | Creates the Panel and sets Panel_HTML with a new Nonce. |
| Same command, Panel open | Calls `reveal()`. No second Panel is created (Requirement 2.2). |
| User switches to another editor tab | VS Code destroys the webview content. The Panel stays open. |
| Panel shown again after a tab switch | VS Code reloads the stored HTML, so the Nonce is unchanged. Each new Panel gets its own Nonce, as Requirement 3.2 says, when the Extension sets Panel_HTML. |
| User closes the Panel | `onDidDispose` clears the stored reference. The next open creates a new Panel (Requirement 2.3). |
| VS Code reloads the window | The Panel closes and is not restored. This spec registers no `WebviewPanelSerializer`. A later spec can add one. |
| Extension deactivates | The subscriptions dispose the Panel and the Status_Bar_Item. |

The Status_Bar_Item has `command: 'kiroFamiliars.open'`. A click therefore runs the same handler as the Open_Command, and Requirement 9.2 holds by construction. No code in this spec checks workspace trust or workspace folders, so the Panel and the item behave the same in Restricted Mode and with no folder open (Requirements 1.5, 1.6, 2.4).

## Data Models

### Extension_Settings

All seven settings are declared under `contributes.configuration` in package.json. No code reads them in this spec. Scope is `machine` where Requirement 8 says so, and `window` (the default) elsewhere.

| Setting | Type | Default | Allowed values | Scope |
|---|---|---|---|---|
| `kiroFamiliars.kiroCliPath` | string | `"kiro-cli"` | any string | machine |
| `kiroFamiliars.defaultMode` | string | `"default"` | `"default"`, `"spec"` | window |
| `kiroFamiliars.trustAllTools` | boolean | `true` | `true`, `false` | machine |
| `kiroFamiliars.maxFocusSlots` | integer | `4` | 1 to 6 (`minimum`, `maximum`) | window |
| `kiroFamiliars.soundEnabled` | boolean | `true` | `true`, `false` | window |
| `kiroFamiliars.reducedMotion` | boolean | `false` | `true`, `false` | window |
| `kiroFamiliars.approvalGate` | boolean | `true` | `true`, `false` | machine |

Each setting has a `description`, which Requirement 8.8 needs. The descriptions say what the setting controls and that a later feature reads it. The Settings_Editor search for `kiroFamiliars` lists these seven and nothing else from this extension.

### Panel_HTML tokens

`dist/webview/index.html` contains four tokens. `renderPanelHtml` replaces each one at run time.

| Token | Replaced with | Source |
|---|---|---|
| `{{CSP}}` | Webview_CSP string | built in `renderPanelHtml` from `cspSource` and the Nonce |
| `{{NONCE}}` | Nonce | `createNonce()` |
| `{{STYLE_URI}}` | URI of `bundle.css` | `webview.asWebviewUri(...)` |
| `{{SCRIPT_URI}}` | URI of `bundle.js` | `webview.asWebviewUri(...)` |

### Ship_List

`scripts/package-vsix.mjs` holds the Ship_List as an exact set of paths, with forward slashes. Each entry is compared as a whole string.

Required (each must appear in the `vsce ls` output):

```text
package.json
README.md
LICENSE
dist/extension.js
dist/hook-bridge.cjs
dist/THIRD_PARTY_NOTICES.txt
dist/webview/index.html
dist/webview/bundle.js
dist/webview/bundle.css
dist/webview/assets/cormorant-garamond-latin-500-normal.woff2
dist/webview/assets/cormorant-garamond-latin-600-normal.woff2
dist/webview/assets/cormorant-garamond-latin-700-normal.woff2
dist/webview/assets/alegreya-sans-latin-400-normal.woff2
dist/webview/assets/alegreya-sans-latin-500-normal.woff2
dist/webview/assets/alegreya-sans-latin-700-normal.woff2
dist/webview/assets/jetbrains-mono-latin-400-normal.woff2
dist/webview/assets/jetbrains-mono-latin-500-normal.woff2
dist/webview/assets/OFL-@fontsource+cormorant-garamond.txt
dist/webview/assets/OFL-@fontsource+alegreya-sans.txt
dist/webview/assets/OFL-@fontsource+jetbrains-mono.txt
```

Optional (may appear, but need not): `media/icon.png`. The file does not exist yet. An icon added later should be a PNG that meets the manifest's size guidance: at least 128 by 128 pixels, and 256 by 256 for Retina screens. This design assumes a PNG.

Any other path in the `vsce ls` output is unexpected. The check fails for it.

### Allowlist (.vscodeignore)

```text
**
!package.json
!README.md
!LICENSE
!dist/extension.js
!dist/hook-bridge.cjs
!dist/THIRD_PARTY_NOTICES.txt
!dist/webview/index.html
!dist/webview/bundle.js
!dist/webview/bundle.css
!dist/webview/assets/*.woff2
!dist/webview/assets/OFL-*.txt
!media/icon.png
```

The first line excludes every file. The `!` lines re-include only what the Ship_List allows. In the scratch project, `vsce ls` listed the re-included files, and it left out a source file and `.vscodeignore` itself. Tests, `.kiro/` and `scripts/` follow from the same `**` rule, but this design did not run them through `vsce ls`. The `.vscodeignore` patterns and the Ship_List are kept in step by the packaging check. A pattern that lets in a file outside the list fails the check, and a pattern that drops a listed file fails it as missing.

### Packaging check behaviour

The check runs in `scripts/package-vsix.mjs`, after the build and before `vsce package`, and works like this:

1. Run `vsce ls --no-dependencies`. If it exits non-zero, stop and report its output.
2. Split stdout into lines, trim each line, and convert backslashes to forward slashes. Skip empty lines.
3. Compute `unexpected` (listed, not in Required or Optional) and `missing` (Required, not listed).
4. If either list is non-empty, print each path on its own line under a heading that names the problem, print `no .vsix was written`, and exit 1. This meets Requirement 11.3.
5. Otherwise run `vsce package --no-dependencies` with inherited stdio, and exit with its status. vsce writes one file, `kiro-familiars-<version>.vsix` (Requirement 11.4).

The check compares source names, which is what `vsce ls` prints. It does not look at archive names such as `LICENSE.txt` and `readme.md`, which vsce adds when it writes the archive.

## package.json

```json
{
  "name": "kiro-familiars",
  "displayName": "Kiro Familiars",
  "description": "Shows Kiro coding agents as spirits in a candlelit studio.",
  "version": "0.1.0",
  "publisher": "kiro-familiars",
  "license": "MIT",
  "repository": { "type": "git", "url": "https://github.com/ar-zadeh/Familiars" },
  "engines": { "vscode": "^1.85.0" },
  "categories": ["Other"],
  "main": "./dist/extension.js",
  "activationEvents": ["onStartupFinished"],
  "capabilities": {
    "untrustedWorkspaces": {
      "supported": "limited",
      "description": "The Status Bar item and the Kiro Familiars panel work in Restricted Mode. Features that run kiro-cli or write to .kiro/ need a trusted workspace."
    }
  },
  "contributes": {
    "commands": [
      { "command": "kiroFamiliars.open", "title": "Kiro Familiars: Open" }
    ],
    "configuration": {
      "title": "Kiro Familiars",
      "properties": {
        "kiroFamiliars.kiroCliPath": {
          "type": "string", "default": "kiro-cli", "scope": "machine",
          "description": "Path to the kiro-cli executable. A later feature reads this setting."
        },
        "kiroFamiliars.defaultMode": {
          "type": "string", "default": "default", "enum": ["default", "spec"],
          "description": "Mode the studio starts in: default or spec. A later feature reads this setting."
        },
        "kiroFamiliars.trustAllTools": {
          "type": "boolean", "default": true, "scope": "machine",
          "description": "Whether kiro-cli trusts all tools. A later feature reads this setting."
        },
        "kiroFamiliars.maxFocusSlots": {
          "type": "integer", "default": 4, "minimum": 1, "maximum": 6,
          "description": "Most agents shown in focus at once, from 1 to 6. A later feature reads this setting."
        },
        "kiroFamiliars.soundEnabled": {
          "type": "boolean", "default": true,
          "description": "Plays the studio's sounds. A later feature reads this setting."
        },
        "kiroFamiliars.reducedMotion": {
          "type": "boolean", "default": false,
          "description": "Turns down most animation. A later feature reads this setting."
        },
        "kiroFamiliars.approvalGate": {
          "type": "boolean", "default": true, "scope": "machine",
          "description": "Holds agent actions until you approve them. A later feature reads this setting."
        }
      }
    }
  },
  "scripts": {
    "build": "node esbuild.config.mjs",
    "watch": "node esbuild.config.mjs --watch",
    "typecheck": "tsc --noEmit",
    "test": "node esbuild.config.mjs --tests && node --test --test-reporter=dot dist-tests/*.test.cjs",
    "check": "node scripts/quiet-check.mjs",
    "package": "node scripts/package-vsix.mjs",
    "preview": "node -e \"console.error('The browser preview is not available yet.'); process.exit(1)\""
  },
  "devDependencies": {
    "@fontsource/alegreya-sans": "5.3.0",
    "@fontsource/cormorant-garamond": "5.3.0",
    "@fontsource/jetbrains-mono": "5.3.0",
    "@types/node": "18.19.130",
    "@types/react": "19.3.1",
    "@types/react-dom": "19.3.0",
    "@types/vscode": "1.85.0",
    "@vscode/vsce": "4.1.1",
    "esbuild": "0.28.2",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "typescript": "5.9.3"
  }
}
```

Notes on this file:

- There is no `dependencies` section. `vsce package --no-dependencies` ships only what the bundles contain, and every runtime package is bundled, so React and the fonts belong in `devDependencies`.
- There is no `icon` field, until an icon exists (see Ship_List).
- There is no `package.nls.json`. The untrustedWorkspaces description is inline, as requested, and localisation is out of scope.
- The `scripts` names and the `test` command follow tech.md exactly. `check` runs `scripts/quiet-check.mjs` unchanged, and that script runs the `typecheck` and `test` scripts by name.
- `package-lock.json` is committed. `.gitignore` does not list it.

## tsconfig.json

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "types": ["node", "vscode"]
  },
  "include": ["src", "tests"]
}
```

`strict` is on, as Requirement 10.2 requires. `types` limits the global typings to Node 18 and the VS Code API, so the webview code cannot use Node APIs by accident. The React typings come in through imports. `include` names `tests` now, so the later test specs need no change to this file. `tsc` needs at least one input, which `src/` provides.

## Dependencies and Versions

Each version below was looked up in the npm registry in this session.

| Package | Pinned | Role | How it was checked |
|---|---|---|---|
| `esbuild` | 0.28.2 | Build, watch and tests | `latest` dist-tag. Used in the local probes. |
| `typescript` | 5.9.3 | `tsc --noEmit` | Latest 5.9 release. The `latest` tag is 7.0.2, not used (see Design Decisions). |
| `react`, `react-dom` | 19.3.1 | Webview | `latest` dist-tag. Bundle size checked locally. |
| `@types/react` | 19.3.1 | Types | `latest` dist-tag. |
| `@types/react-dom` | 19.3.0 | Types | `latest` dist-tag. |
| `@types/node` | 18.19.130 | Types for the Node 18 extension host | Latest 18.x. VS Code 1.85 pins `18.x` for itself. |
| `@types/vscode` | 1.85.0 | VS Code API types | Exists. Pinned exactly, as Requirement 1.9 requires. |
| `@vscode/vsce` | 4.1.1 | `vsce ls` and `vsce package` | `latest` dist-tag. Needs Node 22 or newer for its own run. The extension itself targets Node 18. |
| `@fontsource/cormorant-garamond` | 5.3.0 | Bundled font source | `latest` dist-tag is 5.3.0. Contains the files listed in the font table. |
| `@fontsource/alegreya-sans` | 5.3.0 | Bundled font source | `latest` dist-tag is 5.3.0. |
| `@fontsource/jetbrains-mono` | 5.3.0 | Bundled font source | `latest` dist-tag is 5.3.0. |

The developer machine runs Node 24.14.1 with npm 11.21.2. npm 11 prints install-script warnings for `esbuild` and `@vscode/vsce-sign`. These are warnings only, and esbuild worked after the install.

## Design Decisions and Open Points

- **TypeScript 5.9.3, not 7.0.2.** The `latest` tag is the native-compiler line. Pinning 5.9.3 keeps `npm run typecheck` on the compiler this design was written against. Moving to 7.x is a separate change.
- **Node 18 target.** `dist/extension.js` builds with target `node18`, to match `engines.vscode` `^1.85.0`. `@types/node` is pinned to 18.x, because VS Code 1.85 pins Electron 25.9.7 and `@types/node` 18.x in its own repository. The Node version inside Electron 25.9.7 was not confirmed from a source this session could retrieve. The first run in VS Code 1.85 confirms the choice.
- **`src/bridge/` is an empty folder.** Git does not track empty folders, so it appears in the repository only after the hook bridge spec adds a file. The build does not read it.
- **No icon yet.** Until an icon exists, the Ship_List lists it as optional and package.json has no `icon` field.

## Error Handling

| Condition | Behaviour | Requirement |
|---|---|---|
| esbuild error in build mode | esbuild prints the file, line and message. The build exits 1. | 4.4 |
| A `@font-face` URL points to a missing font file | esbuild reports `Could not resolve`. The build exits 1. | 6.1, 4.4 |
| A bundled package has no licence file | The build fails and names the package. No notices file is left half-written. | 12.1 |
| A required notices package is missing from the metafile | The build fails and names it. | 12.2 |
| esbuild error in watch mode | Logged with the file and line. Watching continues, and the next valid save rebuilds. | 5.4 |
| `tests/` is missing or has no `*.test.ts` files | Logs `no test files in tests/; nothing to build`. Exit 0. | 10.4 |
| `vsce ls` exits non-zero | Packaging stops and passes on vsce's output. No `.vsix` is written. | 11.3 |
| `vsce ls` lists a file outside the Ship_List | Each unexpected path is printed. Exit 1. No `.vsix` is written. | 11.3 |
| A Ship_List file is missing from `vsce ls` | Each missing path is printed. Exit 1. No `.vsix` is written. | 11.3 |
| `vsce package` fails | Its exit status passes through unchanged. | 11.1 |
| `npm run preview` | Prints that the preview is not available yet. Exit 1. | 10.6 |
| The webview loads a resource the CSP blocks | The Webview_Console shows the violation. The page may stay blank. The fix is in the template or the CSP, and the check is by hand. | 3.4 |
| A font file fails to load | The browser uses the next family in the CSS stack. The Webview_Console shows the error. | 7.7 |

`activate` has no try/catch. An exception there reaches VS Code, which logs it as an activation failure. The Extension does not hide it.

## Testing Strategy

No tests and no correctness properties are written for this spec. Property-based testing does not fit build configuration, packaging or placeholder UI, and the test budget in [testing.md](../../steering/testing.md) allows no tests for this spec, so every acceptance criterion is checked by hand.

## Requirements Traceability

| Requirement | Where the design meets it |
|---|---|
| 1.1, 1.2, 1.3, 1.4, 1.7 | `package.json`: `activationEvents`, `contributes.commands`, `engines`, `capabilities.untrustedWorkspaces`, `publisher` |
| 1.8 | `package.json` `repository` field: `{ "type": "git", "url": "https://github.com/ar-zadeh/Familiars" }` |
| 1.5, 1.6, 2.4, 9.1 | `extension.ts` `activate`: no trust or workspace check anywhere in the Extension |
| 1.9 | `package.json` devDependencies: `@types/vscode` pinned to 1.85.0 |
| 2.1, 2.2, 2.3 | `panel.ts` `openPanel`, the stored reference and `onDidDispose` |
| 3.1, 3.2 | `panelHtml.ts` `renderPanelHtml` and `createNonce`; the template's `{{NONCE}}` on the script element |
| 3.3 | `panel.ts` `localResourceRoots` (`dist/webview`, `media`) |
| 3.4, 3.5 | The Webview_CSP string from tech.md; all resources come from `asWebviewUri`. Checked by hand. |
| 4.1, 4.2 | `esbuild.config.mjs` extension target (`external: ['vscode']`) |
| 4.3 | `esbuild.config.mjs` writes `dist/hook-bridge.cjs` with `fs.writeFileSync` (one comment line) in build and watch mode |
| 4.4 | Exit codes in Build Pipeline and Error Handling |
| 5.1, 5.2, 5.3, 5.4 | Build Pipeline: modes, webview target, define values, `ctx.watch()` per context |
| 6.1, 6.2, 6.3, 6.4 | Font pipeline: eight own `@font-face` rules over the file loader |
| 6.5 | OFL copies: `OFL-@fontsource+<family>.txt` |
| 7.1 | `tokens.css` declares the 14 tokens |
| 7.2, 7.3, 7.4, 7.5, 7.6 | `placeholder.css` and `PlaceholderPage.tsx` |
| 7.7 | The eight rules load from `dist/webview/assets`. Checked by hand. |
| 8.1 to 8.8 | `package.json` `contributes.configuration` |
| 9.2 | The Status_Bar_Item's `command` is `kiroFamiliars.open` |
| 10.1, 10.2, 10.3 | `package.json` scripts, `tsconfig.json` with `strict: true` |
| 10.4 | Tests mode of `esbuild.config.mjs`; the `node --test` glob exits 0 with no files |
| 10.5 | `check` script runs `scripts/quiet-check.mjs` unchanged |
| 10.6 | `preview` script |
| 11.1, 11.2, 11.3, 11.4, 11.5 | `scripts/package-vsix.mjs`, `.vscodeignore`, `vsce` run without prompts |
| 12.1, 12.2 | `dist/THIRD_PARTY_NOTICES.txt` generated from the metafile |
