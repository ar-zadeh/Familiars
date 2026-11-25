# Kiro Familiars

Kiro Familiars is an extension for Kiro IDE, built on the VS Code extension API. This early version opens a placeholder page from a status bar item or a command.

Try it in a browser: https://ar-zadeh.github.io/Familiars/ (simulated agents; install the VSIX for real Kiro agents).

## What it does now

The extension activates once VS Code finishes starting up. It adds a status bar item labelled "Kiro Familiars". Clicking the item, or running "Kiro Familiars: Open" from the Command Palette, opens a panel titled "Kiro Familiars" in the editor area. The item and the command open the same panel. If the panel is already open, either one reveals it instead of opening a second panel.

The panel shows a placeholder page. It has a title, a line of body text, a hint that names the Open command, and a section label. The page uses the project's colours and fonts, which ship with the extension. The status bar item and the panel also work in Restricted Mode.

## Settings

The extension declares these seven settings. Each one appears in the Settings editor with a description:

- `kiroFamiliars.kiroCliPath`
- `kiroFamiliars.defaultMode`
- `kiroFamiliars.trustAllTools`
- `kiroFamiliars.maxFocusSlots`
- `kiroFamiliars.soundEnabled`
- `kiroFamiliars.reducedMotion`
- `kiroFamiliars.approvalGate`

The extension does not read these settings yet, so changing a value has no effect.

## Build

Install Node.js 22 or newer. Then run these commands from the repository root:

```sh
npm install
npm run build
```

`npm run build` writes its output to `dist/`.

## Licence

The code in this repository is licensed under the MIT License, copyright 2026 Kiro Familiars contributors. See LICENSE for the full text.
