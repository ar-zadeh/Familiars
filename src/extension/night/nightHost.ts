// The extension's NightHost: the settings (user level), the file store under globalStorage, the ACP turn and the
// validator. Nothing here is written into the workspace.

import path from 'node:path';
import * as vscode from 'vscode';
import { staticCheck } from '../../shared/night/staticCheck';
import type { CheckReport } from '../../shared/night/staticCheck';
import type { NightHost } from '../../shared/night/nightRun';
import { NIGHT_ROLES, resolveNightSettings } from '../../shared/night/types';
import type { NightRole, NightSettings } from '../../shared/night/types';
import { createNightStore } from './nightStore';
import { startNightTurn } from './nightTurn';
import { runCheck } from './runCheck';

const SECTION = 'kiroFamiliars';

function readSettings(): NightSettings {
  const cfg = vscode.workspace.getConfiguration(SECTION);
  const models: Partial<Record<NightRole, string>> = {};
  for (const role of NIGHT_ROLES) {
    models[role] = cfg.get<string>(`nightWorkshop.models.${role}`);
  }
  return resolveNightSettings({
    enabled: cfg.get<boolean>('nightWorkshop.enabled'),
    hour: cfg.get<number>('nightWorkshop.hour'),
    creditCap: cfg.get<number>('nightWorkshop.creditCap'),
    models: models as Record<NightRole, string>,
  });
}

export function createNightHost(context: vscode.ExtensionContext, o: { kiroCliPath(): string }): NightHost {
  const root = path.join(context.globalStorageUri.fsPath, 'night-workshop');
  const workbench = path.join(root, 'workbench');
  const store = createNightStore(root);
  const childPath = path.join(context.extensionPath, 'dist', 'night-runcheck.cjs');

  return {
    scheduleEnabled: true,
    demo: false,
    store,
    settings: readSettings,
    async writeSetting(key, value) {
      // Application-scoped settings live in the user's settings only; a workspace file cannot hold them.
      await vscode.workspace.getConfiguration(SECTION).update(`nightWorkshop.${key}`, value, vscode.ConfigurationTarget.Global);
    },
    onSettingsChanged(fn) {
      const subscription = vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(`${SECTION}.nightWorkshop`)) fn();
      });
      return () => subscription.dispose();
    },
    startTurn(req, sink) {
      return startNightTurn(req, sink, { cliPath: o.kiroCliPath(), workbench });
    },
    async validate(files, mode): Promise<CheckReport> {
      const first = staticCheck(files.manifest, files.source);
      if (!first.ok || mode === 'static') {
        return first;
      }
      return runCheck(files.source, { childPath });
    },
  };
}