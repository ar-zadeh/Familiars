// The browser preview host. It runs the real studio core with an in-memory adapter and the demo
// runner. Messages go through window.postMessage, the same channel src/webview/bridge.ts uses
// when there is no VS Code API. This file is the preview entry, so it starts the host when it loads.

import { startDemo } from '../shared/demoRunner';
import type { HostToWebview } from '../shared/protocol';
import { StudioCore } from '../shared/studioCore';
import type { Adapter } from '../shared/studioCore';

/** Sample top-level folders. Four folders fill every slot, so no (root) room is added. */
const SAMPLE_FOLDERS = ['docs', 'frontend', 'backend', 'tests'] as const;
const SAMPLE_ROOT_NAME = 'studio';

/** The adapter for the browser. Saved data lives in a Map and is lost on reload. */
function createPreviewAdapter(target: Window): Adapter {
  const saved = new Map<string, unknown>();
  // Counts the runs started for notes. Each run is numbered from 1, as the demo runner expects.
  let runnerStarts = 0;

  return {
    post(msg: HostToWebview): void {
      target.postMessage(msg, target.location.origin);
    },
    load(key: string): unknown {
      return saved.has(key) ? structuredClone(saved.get(key)) : undefined;
    },
    save(key: string, value: unknown): void {
      saved.set(key, structuredClone(value));
    },
    async listFolders() {
      return { rootName: SAMPLE_ROOT_NAME, folders: [...SAMPLE_FOLDERS] };
    },
    async createFolder(): Promise<void> {
      // Nothing is written to disk in the preview. The core adds the Room itself.
    },
    async openFile(path: string): Promise<void> {
      target.postMessage({ type: 'effect:toast', text: `The preview cannot open ${path}.` }, target.location.origin);
    },
    startRunner(session, _note, hooks) {
      // The preview has no kiro-cli, so every run is the demo runner.
      runnerStarts += 1;
      return startDemo(session, hooks, {
        demoIndex: runnerStarts,
        setTimer: (fn, ms) => {
          const id = target.setTimeout(fn, ms);
          return () => target.clearTimeout(id);
        },
      });
    },
    // An empty object means every kiroFamiliars setting uses its default.
    config: () => ({}),
    now: () => Date.now(),
    setTimer: (fn, ms) => {
      const id = target.setTimeout(fn, ms);
      return () => target.clearTimeout(id);
    },
  };
}

/** Runs the studio core and passes each webview message to it. */
function startBrowserHost(target: Window): StudioCore {
  const core = new StudioCore(createPreviewAdapter(target));
  target.addEventListener('message', (event: MessageEvent) => {
    // Only messages from this same window are webview messages. The core ignores anything else.
    if (event.source !== target) {
      return;
    }
    core.handle(event.data);
  });
  return core;
}

if (typeof window !== 'undefined') {
  startBrowserHost(window);
}
