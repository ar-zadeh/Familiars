---
inclusion: always
---

# Structure

```text
src/
  shared/      types.ts, protocol.ts, studioCore.ts (all state logic, over an adapter), status.ts,
               rooms.ts, roomText.ts (rooms are folders the user assigns), runtimeKey.ts, runtimeLookup.ts,
               hookEvents.ts, specModel.ts, review.ts, characterGen.ts, costumes.ts, demoRunner.ts,
               abyssal.ts (saved state of the Abyssal Garden dive),
               games/ (rules and puzzle data: nonogram, circuit, match, sweeper, lcg)
  extension/   extension.ts, hostAdapter.ts, panel.ts, panelHtml.ts, familiarsView.ts,
               kiroCliRunner.ts, streamParser.ts, approvalGate.ts,
               baseline.ts, rollback.ts, reviewHost.ts, reviewStore.ts (checkpoints, diffs, Undo),
               hooks/ (installer, runtime, watcher, heartbeat), agents/semantic_reviewer.json
  webview/     main.tsx, bridge.ts, interactions.ts, index.html,
               engine/ (world, camera, lighting, layers, characters, actors, crowd, particles, nav, ...),
               ui/ (one component per panel: App, TopBar, RoomSlot, TaskBoard, Dossier, Book, Ledger, ...),
               games/ (one component per game + registry.ts; abyssal/ holds the WebGL2 port),
               components/ (AbyssalGardenGame.tsx, the imported dive's component),
               audio/, styles/ (tokens.css first)
  preview/     browserHost.ts (the core with an in-memory adapter and the demo runner),
               pages.html (the GitHub Pages page with the demo banner)
  bridge/      hookBridge.ts → dist/hook-bridge.cjs
scripts/       quiet-check.mjs, package-vsix.mjs, preview-server.mjs, validate-game.mjs
tests/         *.test.ts, *.pbt.test.ts, fixtures/
media/         activity.svg (the Activity Bar icon) and README.md; the extension icon is not added yet
.github/       workflows/pages.yml (builds and deploys the browser demo)
.kiro/         steering, specs, hooks, agents, skills, settings (all committed)
```

- The Abyssal Garden dive (`src/webview/games/abyssal/`, `components/AbyssalGardenGame.tsx`, `shared/abyssal.ts`, `styles/abyssal.css`, `tests/abyssal-port.test.ts`) was imported from the author's earlier project, Kiro Manor. Don't refactor it. Credits are in THIRD_PARTY_NOTICES.md.
- The Night Workshop: `src/shared/night/` (types, schedule, nightIndex, staticCheck with assembleGame, driverSource, frame, policy, prompts, nightRun, controller, demoNight, sample/moth-meadow), `src/extension/night/` (nightHost, nightStore, nightTurn, realPath, runCheck, runDriver, runCheckChild, bundled to dist/night-runcheck.cjs), `src/preview/nightDemoHost.ts`, `NightSection.tsx`, `ConsentCard.tsx`, `ParcelCard.tsx`, `NightGameHost.tsx` and `engine/parcel.ts` in the webview, and `scripts/validate-game.mjs`. The game API for the crew is `.kiro/steering/night-game-api.md` (`inclusion: manual`).
- A new game is one entry in the game registry, which supplies its tab, shelf icon, atrium station and defaults.
- A new message is added to protocol.ts and handled in studioCore.ts, so both hosts get it.
- Questions and spec gates: `questionText.ts` (finding a question in a final answer) and `specFlow.ts` (gate recognition, gate answers, the phase strip) in `src/shared/`; `acpClient.ts` (JSON-RPC over `kiro-cli acp`) and `acpRun.ts` (one run: handshake, turns, questions, permissions) in `src/extension/`; `QuestionPanel.tsx` and `PhaseStrip.tsx` with `questions.css` in the webview.
- A new agent state needs a review of status.ts, a place in the state → position mapping, and drawing in the character renderer.
