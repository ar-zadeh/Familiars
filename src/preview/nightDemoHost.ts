// The browser preview's and the pages demo's NightHost: in-memory settings and store, scripted turns and the
// Static_Check only (there is no node:vm in a browser; the Sample_Game is checked at build time by
// scripts/validate-game.mjs, see esbuild.config.mjs).

import { createMemoryStore, playDemoTurn } from '../shared/night/demoNight';
import type { NightHost } from '../shared/night/nightRun';
import { staticCheck } from '../shared/night/staticCheck';
import { DEFAULT_NIGHT_SETTINGS, resolveNightSettings } from '../shared/night/types';
import type { NightSettings } from '../shared/night/types';

export function createDemoNightHost(o: {
  /** False in the pages demo: no timer ever arms. */
  scheduleEnabled: boolean;
  setTimer(fn: () => void, ms: number): () => void;
}): NightHost {
  const store = createMemoryStore();
  let settings: NightSettings = { ...DEFAULT_NIGHT_SETTINGS, models: { ...DEFAULT_NIGHT_SETTINGS.models } };
  const listeners = new Set<() => void>();
  return {
    scheduleEnabled: o.scheduleEnabled,
    demo: true,
    store,
    settings: () => resolveNightSettings(settings),
    async writeSetting(key, value) {
      const next: NightSettings = { ...settings, models: { ...settings.models } };
      if (key.startsWith('models.')) {
        next.models[key.slice('models.'.length) as keyof NightSettings['models']] = String(value);
      } else if (key === 'enabled') {
        next.enabled = value === true;
      } else if (key === 'hour') {
        next.hour = Number(value);
      } else if (key === 'creditCap') {
        next.creditCap = Number(value);
      }
      settings = resolveNightSettings(next);
      for (const listener of [...listeners]) listener();
    },
    onSettingsChanged(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    startTurn(req, sink) {
      return playDemoTurn(req, sink, (name, text) => store.writeWorkbench(name, text), o.setTimer);
    },
    async validate(files) {
      return staticCheck(files.manifest, files.source);
    },
  };
}