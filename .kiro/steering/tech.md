---
inclusion: always
---

# Tech

## Stack
- VS Code extension (`engines.vscode ^1.85.0`), TypeScript in strict mode, bundled with esbuild. Packaged with `vsce package --no-dependencies`, so everything the extension needs at run time is in the bundles.
- Extension host: `src/extension/` → `dist/extension.js` (CommonJS, `vscode` external).
- Webview: React 19 and Canvas 2D. `src/webview/` builds to `dist/webview/bundle.js` (IIFE, minified), plus `bundle.css` and the bundled fonts. `build` and `package` use production React; `watch` uses development React.
- Hook bridge: `src/bridge/` → `dist/hook-bridge.cjs`, Node built-ins only. Kiro hooks run it (see kiro-platform.md).
- Tests: `node:test` and `node:assert/strict`, bundled to `dist-tests/`. testing.md says which tests exist.
- npm scripts:
  - `build` and `watch`;
  - `typecheck`: `tsc --noEmit` (esbuild doesn't typecheck);
  - `test`: `node esbuild.config.mjs --tests && node --test --test-reporter=dot dist-tests/*.test.cjs`;
  - `check`: `node scripts/quiet-check.mjs`;
  - `package`;
  - `preview`;
  - `pages`: `node esbuild.config.mjs --pages`.

## Architecture rules
- **The host owns the state.** One core, `src/shared/studioCore.ts`, owns all state. It runs unchanged in the extension host and in the browser preview, through adapters.
- Every change ends by posting a full `state:snapshot`. The webview renders from snapshots and never changes state itself: it sends typed messages, whose unions live in `src/shared/protocol.ts`.
- `src/shared/` is plain TypeScript, with no `vscode` and no DOM.
- "Is this agent still working?" and room status priority are defined once, in `src/shared/status.ts`. The priority is approval > question > ready > error > working > summoning > idle.
- Games are controlled components. Each sends only its own slice of state (`minigame:patch`), so a late save can't overwrite another field.
- The Night Workshop's files (its workbench, the games it made, its index) live in the extension's `globalStorageUri`, in `night-workshop/`. That is outside the workspace, so the list of workspace writes below does not change. Night games run only in a sandboxed `srcdoc` iframe (`sandbox="allow-scripts"`, no `allow-same-origin`), and the host re-validates them at play time.
- Persist only game state, stats and preferences (`workspaceState`, versioned keys). Merge saved data over the defaults field by field.
- The browser preview (`npm run preview`, http://127.0.0.1:4173) runs the same core with a demo runner. It's for screenshots and a try-it link.
- The pages build (`npm run pages`, `--pages` mode of esbuild.config.mjs) writes the browser demo as a static site to `dist/pages/`: `bundle.js`, `bundle.css`, the fonts, `index.html` (from `src/preview/pages.html`, with a demo banner and a static CSP, no nonce) and, for licences, `THIRD_PARTY_NOTICES.txt` and the font OFL files in `assets/`. Asset paths are relative so it works under a sub-path. `.github/workflows/pages.yml` runs it and deploys to GitHub Pages. The `__PAGES_DEMO__` define is true only in this build, and the debug view (`__DEBUG_VIEW__`) is off in it.

## Webview security
- CSP: `default-src 'none'; img-src ${cspSource} data:; style-src ${cspSource} 'unsafe-inline'; script-src 'nonce-…'; font-src ${cspSource};`.
- No network requests and no remote fonts: bundle fonts as woff2.
- No `eval` and no workers. All sound is synthesised with Web Audio.
- WebGL2 works in Kiro webviews; WebGPU doesn't.

## Performance budget
Kiro Familiars runs next to the user's agents, so keep it light:
- Draw at most 30 frames per second and at most 1920×1080 pixels per frame, by lowering the effective device pixel ratio.
- Pre-render static layers once, and render lighting at half resolution.
- Draw nothing while the webview is hidden or a game is open.
- Free canvases, GL contexts, audio and listeners when they close.

## Workspace rules
- Never write run-time files under `.kiro/`, and never git-ignore `.kiro/` or anything under it: both are Kiroween rules. Run-time files go in `<os.tmpdir()>/kiro-familiars/<key>`. The key is the first 16 hex digits of SHA-256 of the workspace root (resolved, no trailing separator, lower-cased on Windows).
- The extension writes to the workspace only in these cases, each one started by a user action:
  - its hook files and bridge script (`.kiro/hooks/kiro-familiars-*.json`, `.kiro/kiro-familiars/hook-bridge.cjs`), when the user connects the hooks, and their removal when the user removes them;
  - `.kiro/agents/semantic_reviewer.json`, when it's missing;
  - tasks.md check-offs, on sign-off;
  - a new room folder, when the user creates one from the room menu;
  - Undo, which restores or removes the files an agent changed.
  Everything else it needs goes in the run-time folder. The agents it launches write what they write; that is Kiro's doing, not the extension's.
- Package with an allowlist: `.vscodeignore` starts with `**` and re-includes only the files that ship.

