# Requirements Document

## Introduction

Kiro Familiars is an extension for Kiro IDE that shows coding agents as spirits in a candlelit studio. It is built on the VS Code extension API. This spec defines the extension shell, the base that later features build on. The shell covers activation, a command and a status bar item that open one Panel, the Webview_CSP, the Toolchain outputs, the npm scripts, the Extension_Settings declarations, a Placeholder_Page that proves the brand fonts load under the CSP, and the Allowlist for the VSIX.

Fixed values come from tech.md, art-direction.md, the package-vsix skill or the request. The assumptions below cover the values the request left open.

**Out of scope:** the studio core and protocol, the kiro-cli runner, the hook installer, hook bridge logic (dist/hook-bridge.cjs stays a placeholder with one comment line), games, the canvas engine, sound, and any code that reads the Extension_Settings. This spec declares the settings and reads none of them.

**Settled decisions:**
- trustAllTools and approvalGate both default to true, as the request asked. The [Kiro CLI V3 permissions docs](https://kiro.dev/docs/cli/v3/permissions/) say `--trust-all-tools` grants session-wide trust, so the approval gate may not fire for kiro-cli runs under these defaults. The user accepted this pairing.
- kiroCliPath, trustAllTools and approvalGate use machine scope, so a workspace setting cannot change them. Under [VS Code's scope rules](https://code.visualstudio.com/api/references/contribution-points), machine-scoped settings are also excluded from Settings Sync, so each machine needs its own value.
- `npm run preview` prints a message that the preview is not available yet, then exits non-zero. The browser preview with a demo runner belongs to a later feature.
- The Bundled_Fonts come from the Font_Packages in devDependencies. The build reads them from node_modules, so the build downloads nothing, and no font file is committed to the repository.
- The Bundled_Fonts ship as woff2 only. The Webview_Bundle declares its own @font-face rules, because the stylesheets that the Font_Packages ship also reference woff files.
- `npm run watch` bundles React's development build. `npm run build` and `npm run package` bundle the production build.
- The Extension declares capabilities.untrustedWorkspaces with supported set to "limited". The Status_Bar_Item and the Panel work in Restricted Mode, and features that run kiro-cli or write to .kiro/ need a trusted workspace.

**Assumptions:**
- The Extension activates on startup through the onStartupFinished activation event, so the Status_Bar_Item appears without a command.
- The Open_Command and the Status_Bar_Item open the same Panel.
- `npm test` exits 0 with zero test files, because this spec adds none. On Node 24.14.1, `node --test` exits 0 when its file glob matches nothing.
- A short README.md ships in the VSIX, because the package-vsix skill expects one.
- defaultMode defaults to `default`. The request listed its values but gave no default.
- defaultMode, maxFocusSlots, soundEnabled and reducedMotion use VS Code's default window scope.
- This spec creates no extension icon. The Ship_List keeps media/, so an icon added later ships, and package.json has no icon field until one exists.

Every acceptance criterion is checked by hand, as testing.md requires. This spec adds no test files.

## Glossary

- **Extension**: The Kiro Familiars extension built from this repository.
- **Toolchain**: The npm scripts and the esbuild configuration that build, check, test and package the Extension.
- **Panel**: The single Kiro Familiars webview panel, titled "Kiro Familiars", that the Extension opens in the editor area.
- **Open_Command**: The command titled "Kiro Familiars: Open".
- **Status_Bar_Item**: The status bar entry labelled "Kiro Familiars" that the Extension shows.
- **Webview**: The web content that runs inside the Panel.
- **Webview_Console**: The developer console of the Webview, opened with the VS Code command "Developer: Open Webview Developer Tools".
- **Webview_Bundle**: The files built into dist/webview: index.html, bundle.js, bundle.css and the assets folder.
- **Placeholder_Page**: The static page at dist/webview/index.html, which the Panel shows.
- **Panel_HTML**: The HTML document that the Extension sets as the content of the Panel, built from the Placeholder_Page.
- **Webview_CSP**: The strict Content Security Policy from tech.md: `default-src 'none'; img-src ${cspSource} data:; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-<nonce>'; font-src ${cspSource};`
- **Nonce**: An unpredictable value that the Extension generates each time it sets the Panel_HTML.
- **Webview_Roots**: The local resource roots of the Panel: dist/webview and media.
- **Restricted Mode**: The VS Code mode for a workspace that the user has not trusted, in which VS Code limits what an extension may do.
- **Font_Packages**: The three npm packages in devDependencies that supply the Bundled_Fonts: @fontsource/cormorant-garamond, @fontsource/alegreya-sans and @fontsource/jetbrains-mono.
- **Bundled_Fonts**: The woff2 files from the Font_Packages that Requirement 6 lists, in the latin subset and normal (upright) style, copied into dist/webview/assets.
- **OFL_Licence**: The SIL Open Font License texts for the Bundled_Fonts, copied from the LICENSE file of each Font_Package into dist/webview/assets.
- **Art_Direction_Tokens**: The colour tokens in the UI tokens table of art-direction.md.
- **Extension_Settings**: The seven kiroFamiliars.* settings declared in package.json: kiroCliPath, defaultMode, trustAllTools, maxFocusSlots, soundEnabled, reducedMotion and approvalGate.
- **Settings_Editor**: The VS Code Settings editor.
- **Allowlist**: The .vscodeignore file, which excludes every file and then re-includes only the Ship_List.
- **Ship_List**: The files the VSIX may contain, as listed in the package-vsix skill: package.json, README.md, LICENSE, dist/extension.js, dist/hook-bridge.cjs, the Webview_Bundle files, the Bundled_Fonts, the OFL_Licence, the Third_Party_Notices, and the icon in media/ when one exists.
- **Third_Party_Notices**: A notices file in the Ship_List that carries the licence text and copyright notice of every third-party package whose code or files are bundled into dist, currently react, react-dom, scheduler and the Font_Packages.

## Requirements

### Requirement 1: Activation and manifest

**User Story:** As a Kiro IDE user, I want the Extension to activate when VS Code starts, so that the Status_Bar_Item is visible without running a command.

#### Acceptance Criteria

1. WHEN VS Code finishes starting up, THE Extension SHALL activate.
2. THE Extension SHALL declare the Open_Command in package.json with the title "Kiro Familiars: Open".
3. THE Extension SHALL declare engines.vscode as ^1.85.0 in package.json.
4. THE Extension SHALL declare capabilities.untrustedWorkspaces in package.json as an object with supported set to "limited" and a description string that states that the Status_Bar_Item and the Panel work in Restricted Mode, and that features which run kiro-cli or write to .kiro/ need a trusted workspace.
5. WHILE the workspace is in Restricted Mode, THE Extension SHALL show the Status_Bar_Item.
6. WHILE the workspace is in Restricted Mode, WHEN the user runs the Open_Command or clicks the Status_Bar_Item, THE Extension SHALL open the Panel.
7. THE Extension SHALL declare publisher kiro-familiars in package.json.
8. THE Extension SHALL declare the repository field in package.json as { "type": "git", "url": "https://github.com/ar-zadeh/Familiars" }.
9. THE Toolchain SHALL pin @types/vscode in devDependencies to exactly 1.85.0, so the API typings are no newer than the engines.vscode minimum of ^1.85.0.

### Requirement 2: Open the Panel from the Open_Command

**User Story:** As a Kiro IDE user, I want a command that opens the Panel, so that I can reach the studio from the command palette.

#### Acceptance Criteria

1. WHEN the user runs the Open_Command, THE Extension SHALL open the Panel in the editor area with the title "Kiro Familiars".
2. WHILE the Panel is open, WHEN the user runs the Open_Command, THE Extension SHALL reveal the existing Panel instead of opening a second Panel.
3. WHILE no Panel is open, WHEN the user runs the Open_Command, THE Extension SHALL open a new Panel.
4. WHILE no workspace folder is open, WHEN the user runs the Open_Command, THE Extension SHALL open the Panel.

### Requirement 3: Apply the strict Content Security Policy

**User Story:** As a Kiro IDE user, I want the Panel to load only the Extension's own files, so that the Webview cannot reach remote hosts or run injected code.

#### Acceptance Criteria

1. WHEN the Extension sets the Panel_HTML, THE Extension SHALL apply the Webview_CSP to the Panel.
2. WHEN the Extension sets the Panel_HTML, THE Extension SHALL generate a new Nonce and use the new Nonce in the Webview_CSP and on the script element that loads bundle.js.
3. THE Extension SHALL limit the local resource roots of the Panel to the Webview_Roots.
4. WHEN the Panel loads, THE Webview SHALL report zero Content Security Policy violations in the Webview_Console.
5. WHEN the Panel loads, THE Webview SHALL load its resources only from the Webview_Roots.

### Requirement 4: Build the extension host bundle and the hook bridge placeholder

**User Story:** As a developer, I want the build to write the extension host bundle and the hook bridge placeholder, so that VS Code can load the Extension and the VSIX carries both files.

#### Acceptance Criteria

1. WHEN the user runs `npm run build`, THE Toolchain SHALL write dist/extension.js as a CommonJS bundle built from src/extension/.
2. WHEN the user runs `npm run build`, THE Toolchain SHALL leave the vscode module unbundled in dist/extension.js.
3. WHEN the user runs `npm run build`, THE Toolchain SHALL write dist/hook-bridge.cjs as a placeholder whose only content is the comment line `// Kiro Familiars hook bridge: added in a later spec.`, with no executable code.
4. IF any build step fails, THEN THE Toolchain SHALL exit with a non-zero status.

### Requirement 5: Build the webview bundle in build and watch modes

**User Story:** As a developer, I want packaged webview code to use production React and watch builds to use development React, so that the VSIX stays small and watch errors stay readable.

#### Acceptance Criteria

1. WHEN the user runs `npm run build`, THE Toolchain SHALL write dist/webview/index.html, dist/webview/bundle.js and dist/webview/bundle.css.
2. WHEN the user runs `npm run build` or `npm run package`, THE Toolchain SHALL write dist/webview/bundle.js as a minified IIFE that includes the production build of React 19.
3. WHILE `npm run watch` is running, THE Toolchain SHALL write dist/webview/bundle.js with the development build of React 19.
4. WHEN a file under src/ changes while `npm run watch` is running, THE Toolchain SHALL rebuild each output that depends on the changed file, without restarting the command.

### Requirement 6: Bundle the brand fonts with their licence

**User Story:** As a designer, I want the three brand font families bundled as woff2 files with their OFL licence, so that the Panel renders them without network access.

#### Acceptance Criteria

1. WHEN the user runs `npm run build`, THE Toolchain SHALL copy the Bundled_Fonts from the Font_Packages in node_modules into dist/webview/assets, without network access.
2. THE Bundled_Fonts SHALL be the latin subset, in normal (upright) style, of Cormorant Garamond at weights 500, 600 and 700, of Alegreya Sans at weights 400, 500 and 700, and of JetBrains Mono at weights 400 and 500.
3. THE Toolchain SHALL write the Bundled_Fonts into dist as woff2 files, so that woff2 is the only font format in dist.
4. THE Webview_Bundle SHALL declare its own @font-face rules that load the Bundled_Fonts, instead of using the stylesheets that the Font_Packages ship, because those stylesheets also reference woff files.
5. WHEN the user runs `npm run build`, THE Toolchain SHALL write the OFL_Licence into dist/webview/assets by copying the LICENSE file of each Font_Package, with a file name that includes the package name, so that the three copies do not overwrite each other.

### Requirement 7: Show the placeholder page in the art direction

**User Story:** As a designer, I want the Panel to show a placeholder page in the art direction's colours and fonts, so that I can confirm the visual system and the fonts before the studio exists.

#### Acceptance Criteria

1. THE Webview_Bundle SHALL define the Art_Direction_Tokens as CSS custom properties with the names used in art-direction.md.
2. WHEN the Panel opens, THE Placeholder_Page SHALL use the --ink colour as its background and the --bone colour as its text colour.
3. WHEN the Panel opens, THE Placeholder_Page SHALL show the title "Kiro Familiars" in Cormorant Garamond at weight 500, 600 or 700.
4. WHEN the Panel opens, THE Placeholder_Page SHALL show one line of body text in Alegreya Sans at weight 400.
5. WHEN the Panel opens, THE Placeholder_Page SHALL show one key hint in JetBrains Mono at weight 400 or 500.
6. WHEN the Panel opens, THE Placeholder_Page SHALL show one section label in Alegreya Sans at weight 700, styled as the section rule in art-direction.md: 11 px, uppercase, letter-spacing 0.2em, in the --brass colour.
7. WHEN the Panel opens, THE Placeholder_Page SHALL render Cormorant Garamond, Alegreya Sans and JetBrains Mono from the Bundled_Fonts, with zero font-loading errors in the Webview_Console.

### Requirement 8: Declare the Extension_Settings

**User Story:** As a Kiro IDE user, I want the Kiro Familiars settings declared in the Settings_Editor, so that I can see and change their defaults before any feature reads them.

#### Acceptance Criteria

1. THE Extension SHALL declare kiroFamiliars.kiroCliPath in package.json as a string with the default value "kiro-cli" and machine scope.
2. THE Extension SHALL declare kiroFamiliars.defaultMode in package.json as a string with the allowed values default and spec and the default value default.
3. THE Extension SHALL declare kiroFamiliars.trustAllTools in package.json as a boolean with the default value true and machine scope.
4. THE Extension SHALL declare kiroFamiliars.maxFocusSlots in package.json as an integer from 1 to 6 with the default value 4.
5. THE Extension SHALL declare kiroFamiliars.soundEnabled in package.json as a boolean with the default value true.
6. THE Extension SHALL declare kiroFamiliars.reducedMotion in package.json as a boolean with the default value false.
7. THE Extension SHALL declare kiroFamiliars.approvalGate in package.json as a boolean with the default value true and machine scope.
8. WHEN the user searches the Settings_Editor for "kiroFamiliars", THE Settings_Editor SHALL list exactly the seven Extension_Settings, each with a description.

### Requirement 9: Show the Status_Bar_Item

**User Story:** As a Kiro IDE user, I want a status bar item that opens the Panel, so that I can reach the studio with one click.

#### Acceptance Criteria

1. WHEN the Extension activates, THE Extension SHALL show the Status_Bar_Item labelled "Kiro Familiars".
2. WHEN the user clicks the Status_Bar_Item, THE Extension SHALL open the Panel, or reveal the existing Panel, as the Open_Command does.

### Requirement 10: Run the npm scripts

**User Story:** As a developer, I want a fixed set of npm scripts, so that I build, check, test and package the Extension the same way every time.

#### Acceptance Criteria

1. THE Toolchain SHALL define the npm scripts build, watch, typecheck, test, check, package and preview in package.json.
2. WHEN the user runs `npm run typecheck`, THE Toolchain SHALL run the TypeScript compiler in no-emit mode with strict mode enabled.
3. IF the TypeScript compiler reports a type error, THEN THE Toolchain SHALL exit with a non-zero status.
4. WHEN the user runs `npm run test` and the tests folder contains no test files, THE Toolchain SHALL exit with status 0.
5. WHEN the user runs `npm run check`, THE Toolchain SHALL run the existing scripts/quiet-check.mjs without changing it, and exit with the status that the script returns. The script confirms that .kiro/ is not git-ignored, then runs `npm run typecheck` and `npm test`.
6. WHEN the user runs `npm run preview`, THE Toolchain SHALL print a message that the preview is not available yet and exit with a non-zero status.

### Requirement 11: Package the VSIX from the Allowlist

**User Story:** As a maintainer, I want `npm run package` to produce a VSIX that contains only the Ship_List, so that source files, source maps and private notes stay out of the package.

#### Acceptance Criteria

1. WHEN the user runs `npm run package`, THE Toolchain SHALL build the outputs and then package the Extension with `vsce package --no-dependencies`.
2. THE Allowlist SHALL exclude every file by default and re-include only the files in the Ship_List.
3. IF `vsce ls --no-dependencies` lists a file outside the Ship_List, THEN THE Toolchain SHALL exit with a non-zero status and name each unexpected file.
4. WHEN every file that `vsce ls --no-dependencies` lists is in the Ship_List, THE Toolchain SHALL write one .vsix file.
5. WHEN the user runs `npm run package`, THE Toolchain SHALL finish without waiting for input.

### Requirement 12: Include third-party licence notices

**User Story:** As a maintainer, I want the VSIX to carry the licence text of the third-party code it ships, so that redistribution meets the MIT and OFL terms.

#### Acceptance Criteria

1. WHEN the user runs `npm run build`, THE Toolchain SHALL write to the Third_Party_Notices file the licence text and copyright notice of every third-party package whose code or files are bundled into dist.
2. THE Third_Party_Notices SHALL include the licence text and copyright notice of react, react-dom, scheduler and each Font_Package.
