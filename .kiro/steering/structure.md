---
inclusion: always
---

# Structure

```text
src/
  shared/      types.ts, protocol.ts, studioCore.ts (all state logic, over an adapter), status.ts,
               characterGen.ts, specModel.ts, runtimeKey.ts, games/
  extension/   extension.ts, hostAdapter.ts, kiroCliRunner.ts, hooks/ (installer, watcher, heartbeat),
               approvalGate.ts, specSync.ts, checkpoint.ts, demoSimulator.ts
  webview/     main.tsx, bridge.ts, engine/ (world, camera, lighting, layers, characters, particles),
               ui/ (one component per panel), games/ (one component per game + a registry), audio/,
               styles/ (tokens.css first)
  preview/     browserHost.ts (the core with an in-memory adapter and the demo runner)
  bridge/      hookBridge.ts → dist/hook-bridge.cjs
scripts/       quiet-check.mjs, package-vsix.mjs, preview-server.mjs
tests/         *.test.ts, *.pbt.test.ts, fixtures/
media/         the extension icon and the Activity Bar icon
.kiro/         steering, specs, hooks, agents, skills, settings (all committed)
```

- A new game is one entry in the game registry, which supplies its tab, shelf icon, atrium station and defaults.
- A new message is added to protocol.ts and handled in studioCore.ts, so both hosts get it.
- A new agent state needs a review of status.ts, a place in the state → position mapping, and drawing in the character renderer.

