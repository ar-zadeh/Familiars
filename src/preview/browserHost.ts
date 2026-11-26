// The browser preview host. It runs the real studio core with an in-memory adapter and the demo
// runner. Messages go through window.postMessage, the same channel src/webview/bridge.ts uses
// when there is no VS Code API. This file is the preview entry, so it starts the host when it loads.

import { startDemo } from '../shared/demoRunner';
import { createDemoNightHost } from './nightDemoHost';
import { DEMO_MODELS } from '../shared/models';
import type { HostToWebview } from '../shared/protocol';
import type { SpecFileKind, SpecSourceFiles } from '../shared/specModel';
import { KEYS, StudioCore, UserError } from '../shared/studioCore';
import type { Adapter } from '../shared/studioCore';

/** Sample top-level folders. They are only offered in the menu: every room starts empty, and the fake assign dialog fills it. */
const SAMPLE_FOLDERS = ['docs', 'frontend', 'backend', 'tests'] as const;
const SAMPLE_ROOT_NAME = 'studio';
/** The sample workspace's fake location. Any folder you type in the preview is faked relative to its parent. */
const SAMPLE_ROOT_PATH = '/home/you/studio';

/**
 * True in the GitHub Pages build. esbuild sets it at build time (see esbuild.config.mjs): the Pages
 * demo starts with sample rooms, and actions that need the IDE show a toast instead of faking it.
 */
declare const __PAGES_DEMO__: boolean;
const PAGES_DEMO = __PAGES_DEMO__;
/** The Pages demo starts with the four sample folders already in their rooms, one per slot. */
const PAGES_SAMPLE_ROOMS = {
  assigned: true,
  slots: SAMPLE_FOLDERS.map((folder) => `${SAMPLE_ROOT_PATH}/${folder}`),
};
/** Ends the toasts for actions that only the IDE can do. */
const INSTALL_HINT = 'Install the VSIX from GitHub releases to use it in Kiro IDE.';

/** Joins lines into one file text, with a final line break. */
function fileText(...rows: string[]): string {
  return `${rows.join('\n')}\n`;
}

/** A spec folder with all three files. Tasks 1 and 2.1 are ticked, and 1.1 links to requirement 1. */
const GHOST_LOGIN_REQUIREMENTS = fileText(
  '# Requirements Document',
  '',
  '## Requirements',
  '',
  '### Requirement 1: Sign in',
  '',
  '**User Story:** As a user, I want to sign in with my email and password, so that I reach my dashboard.',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN a user submits the sign-in form THEN the system SHALL check the email and password.',
  '2. IF the password is wrong THEN the system SHALL show an error and keep the email filled in.',
  '',
  '### Requirement 2: Session lantern',
  '',
  '**User Story:** As a user, I want my session kept for an hour, so that I do not sign in again during a shift.',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN sign-in succeeds THEN the system SHALL store a session token in the workspace state.',
  '2. WHILE a session is open THEN the system SHALL keep the user signed in.',
  '3. WHEN one hour has passed THEN the system SHALL end the session.',
  '',
  '### Requirement 3: Sign out',
  '',
  '**User Story:** As a user, I want to sign out, so that the next person cannot reach my dashboard.',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN a user chooses sign out THEN the system SHALL clear the session token.',
);

const GHOST_LOGIN_DESIGN = fileText(
  '# Design Document: ghost-login',
  '',
  '## Overview',
  '',
  'The sign-in form posts to the local auth helper. The session token goes into the workspace state, and the session ends after one hour.',
  '',
  '## Architecture',
  '',
  '```mermaid',
  'flowchart LR',
  '  Form --> Auth --> Store',
  '```',
  '',
  '## Error Handling',
  '',
  '| Condition | Behaviour |',
  '|---|---|',
  '| Wrong password | An error line under the form. |',
);

const GHOST_LOGIN_TASKS = fileText(
  '# Implementation Plan: ghost-login',
  '',
  '- [x] 1. Sign-in form',
  '  - [x] 1.1 Render the email and password fields',
  '    - _Requirements: 1.1_',
  '  - [x] 1.2 Show an error line for a wrong password',
  '    - _Requirements: 1.2_',
  '',
  '- [-] 2. Session lantern',
  '  - [x] 2.1 Store the session token in the workspace state',
  '    - _Requirements: 2.1, 2.2_',
  '  - [-] 2.2 Keep the session open until the hour is up',
  '    - _Requirements: 2.2, 2.3_',
  '  - [ ]* 2.3 Add a unit test for the hour limit',
  '',
  '- [ ] 3. Sign out',
  '  - [ ] 3.1 Clear the token and return to the door',
  '    - _Requirements: 3.1_',
);

/** A spec folder with only requirements.md, so it has no design and no tasks. */
const BELL_SEARCH_REQUIREMENTS = fileText(
  '# Requirements Document',
  '',
  '## Requirements',
  '',
  '### Requirement 1: Find a book',
  '',
  '**User Story:** As a reader, I want to search the shelves by title, so that I find a book quickly.',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN a user types a title THEN the system SHALL list the matching books.',
  '2. WHEN nothing matches THEN the system SHALL say so in the search line.',
  '',
  '### Requirement 2: Keep the search',
  '',
  '**User Story:** As a reader, I want my last search kept, so that I can return to it.',
  '',
  '#### Acceptance Criteria',
  '',
  '1. WHEN the user opens the bookshelf THEN the system SHALL show the last search.',
);

/**
 * The two sample spec folders. Each adapter gets its own copy, since writeTasksFile changes the
 * tasks text in place.
 */
function createSampleSpecs(): SpecSourceFiles[] {
  return [
    {
      folder: 'ghost-login',
      isBugfix: false,
      requirements: GHOST_LOGIN_REQUIREMENTS,
      design: GHOST_LOGIN_DESIGN,
      tasks: GHOST_LOGIN_TASKS,
      configText: '{ "specType": "feature", "workflowType": "requirements-first" }',
    },
    {
      folder: 'bell-search',
      isBugfix: false,
      requirements: BELL_SEARCH_REQUIREMENTS,
    },
  ];
}

/** The adapter for the browser. Saved data and sample specs live in memory and are lost on reload. */
function createPreviewAdapter(target: Window): Adapter {
  const saved = new Map<string, unknown>();
  if (PAGES_DEMO) {
    saved.set(KEYS.rooms, PAGES_SAMPLE_ROOMS);
  }
  const specs = createSampleSpecs();
  // Counts the runs started for notes. Each run is numbered from 1, as the demo runner expects.
  let runnerStarts = 0;

  /** Shows a toast in the preview page. */
  const toast = (text: string): void => {
    target.postMessage({ type: 'effect:toast', text }, target.location.origin);
  };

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
    // User-level data lives in the same map: the preview has one user and one workspace.
    loadGlobal(key: string): unknown {
      return saved.has(key) ? structuredClone(saved.get(key)) : undefined;
    },
    saveGlobal(key: string, value: unknown): void {
      saved.set(key, structuredClone(value));
    },
    // No kiro-cli here: Run one now flies the crew as a scripted demo and ships the sample game.
    night: createDemoNightHost({
      scheduleEnabled: !PAGES_DEMO,
      setTimer: (fn, ms) => {
        const id = target.setTimeout(fn, ms);
        return () => target.clearTimeout(id);
      },
    }),
    async listFolders() {
      return { rootName: SAMPLE_ROOT_NAME, rootPath: SAMPLE_ROOT_PATH, folders: [...SAMPLE_FOLDERS] };
    },
    async createFolder(): Promise<void> {
      if (PAGES_DEMO) {
        // Rejects with a reason, so the core shows it as a toast and adds no room.
        throw new UserError(`Creating a folder on disk needs the Kiro IDE extension. ${INSTALL_HINT}`);
      }
      // Nothing is written to disk in the preview. The core adds the Room itself.
    },
    async pickFolder(options): Promise<string | undefined> {
      if (PAGES_DEMO) {
        // A browser cannot open the folder picker. The toast says so, and the dialog closes.
        toast(`Choosing a real folder needs the Kiro IDE extension. ${INSTALL_HINT}`);
        return undefined;
      }
      // A browser has no native folder picker, so a small dialog asks for a name and the folder is faked.
      const answer = target.prompt(`${options.title}\n\nThe preview cannot open the native picker. Type a folder name or a path; nothing is read from disk.`, '');
      const text = answer?.trim() ?? '';
      if (text === '') {
        return undefined;
      }
      return /^([A-Za-z]:[\\/]|\/)/.test(text) ? text : `/home/you/${text}`;
    },
    async foldersExist(paths: string[]): Promise<boolean[]> {
      return paths.map(() => true);
    },
    async openFile(path: string): Promise<void> {
      toast(`Opening ${path} needs the Kiro IDE extension. ${INSTALL_HINT}`);
    },
    async listSpecs(): Promise<SpecSourceFiles[]> {
      return structuredClone(specs);
    },
    async writeTasksFile(folder: string, text: string): Promise<void> {
      const sample = specs.find((spec) => spec.folder === folder);
      if (sample === undefined) {
        throw new UserError(`There is no sample spec named ${folder}.`);
      }
      // The next listSpecs call returns this text, so the check-off shows on the next snapshot. The
      // file lives in memory, so the Pages demo ticks too.
      sample.tasks = text;
    },
    // A demo spec run writes its fake requirements, design and tasks here. They show in the Grimoire.
    writeDemoSpecFile(folder: string, file: SpecFileKind, text: string): void {
      let entry = specs.find((spec) => spec.folder === folder);
      if (entry === undefined) {
        entry = { folder, isBugfix: false, configText: '{ "specType": "feature", "workflowType": "requirements-first" }' };
        specs.push(entry);
      }
      entry[file] = text;
      // The Grimoire lists the specs by folder name.
      specs.sort((a, b) => a.folder.localeCompare(b.folder));
    },
    // The sample tasks.md is in memory, so a demo run may tick it and people can see the check-off.
    tickDemoRuns: true,
    // A first visit starts with a short sample to-do list, so people can see it work.
    sampleTodos: true,
    startRunner(session, note, hooks) {
      // The preview has no kiro-cli, so every run is the demo runner.
      runnerStarts += 1;
      if (note.specTask) {
        // A note from a spec: the quill writes on the Lectern while the demo agent works.
        const spec = note.specTask.spec;
        target.setTimeout(() => {
          if (previewCore) simulateSpecWrite(previewCore, spec, 'tasks');
        }, SPEC_WRITE_DELAY_MS);
      }
      return startDemo(session, hooks, {
        demoIndex: runnerStarts,
        asksPermission: true,
        setTimer: (fn, ms) => {
          const id = target.setTimeout(fn, ms);
          return () => target.clearTimeout(id);
        },
      });
    },
    // The preview has no kiro-cli, so the model list is made up and the webview marks it as a demo.
    modelsAreDemo: true,
    async listModels() {
      return structuredClone([...DEMO_MODELS]);
    },
    // Every kiroFamiliars setting uses its default, except that the browser demo shows the approval gate.
    config: () => ({ demoAsksPermission: true }),
    now: () => Date.now(),
    setTimer: (fn, ms) => {
      const id = target.setTimeout(fn, ms);
      return () => target.clearTimeout(id);
    },
  };
}

/** The running core, so a demo run can ask for the quill. */
let previewCore: StudioCore | undefined;
/** When a demo agent that works on a spec task makes the quill write: about when it starts editing. */
const SPEC_WRITE_DELAY_MS = 12000;

/** Runs the studio core and passes each webview message to it. */
function startBrowserHost(target: Window): StudioCore {
  const core = new StudioCore(createPreviewAdapter(target));
  previewCore = core;
  target.addEventListener('message', (event: MessageEvent) => {
    // Only messages from this same window are webview messages. The core ignores anything else.
    if (event.source !== target) {
      return;
    }
    core.handle(event.data);
  });
  return core;
}

/**
 * Simulates a Kiro write to one spec file, so the demo runner can show the quill on the Lectern.
 * It goes through the same core path as a real hook write.
 */
export function simulateSpecWrite(core: StudioCore, spec: string, file: SpecFileKind): void {
  core.simulateSpecWrite(spec, file);
}

if (typeof window !== 'undefined') {
  startBrowserHost(window);
}
