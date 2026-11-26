# Kiro Familiars

Kiro Familiars is a Kiro IDE extension that shows your coding agents as spirits in a candlelit house. Each folder you assign becomes a room, each agent is a character seated at its room's table, and the colour of a lantern tells you which rooms need you. You pin a task, go to the atrium to play a calm puzzle, and a bell rings when an agent is done or needs a decision. It was built for Kiroween 2026 (Costume Contest).

It addresses three problems:

- **Boring waits.** Agent tasks take minutes, and people drift to their phones. The atrium has calm games with no timers or streaks. They save on every action and freeze behind a curtain the moment an agent finishes or needs you.
- **Too many parallel agents.** More than three or four at once overloads working memory. The Rule of 4 gives you four focus slots and queues the rest.
- **Identical chat tabs.** Chat tabs don't say which session owns what. Here, where an agent sits and what it does (thinking at its seat, reading at the bookshelf, editing at its laptop, running commands at the apparatus) shows the session at a glance, and every status has a lantern colour and a text label.

Try it in a browser: https://ar-zadeh.github.io/Familiars/ (a demo with simulated agents; install the extension for real Kiro agents).

## Install

1. Download the `.vsix` file from the [GitHub Releases page](https://github.com/ar-zadeh/Familiars/releases).
2. In Kiro, open the Extensions view, choose the **…** menu at its top, then **Install from VSIX…**, and pick the file.
3. Reload the window.

It needs Kiro IDE (or VS Code) 1.85 or newer. To run real agents from a room, install `kiro-cli` and log in.

## First run

1. Open the panel from the "Kiro Familiars" item in the status bar, or run **Kiro Familiars: Open** from the Command Palette.
2. Assign a folder to a room. Each room starts as a closed wing; open one and choose a folder from the workspace or any folder on disk.
3. Try a **Demo agent** (room menu in the top bar, or **Kiro Familiars: Add Demo Agent**). A ghost arrives, its hood lifts, and the character sits down. No Kiro account is needed.
4. Pin a real task: walk to a room's task board, write a prompt (or pick an unchecked task from a spec), and start it. This runs `kiro-cli` in that room.
5. Run **Kiro Familiars: Connect Kiro hooks**. The extension adds hook files and a small bridge script to `.kiro/` in your workspace. Your chats in Kiro IDE and the CLI then appear as familiars, and Kiro's permission prompts can be answered from the game with the rose lantern. **Kiro Familiars: Remove Kiro hooks** takes them out again.

When an agent finishes, a parchment calling card appears. Open the dossier to see each file's added and removed lines, read the diff, undo the run, send a follow-up or sign off. A reviewer agent (`semantic_reviewer`) can join the builder at the table for a review.

## Controls

| Key | Action |
|---|---|
| W A S D, arrow keys, or click | Walk |
| E or Space | Use the nearest thing (task board, agent, lectern, game station) |
| 1 to 4 | Go to that room |
| 5 | Go to the Rookery |
| H | Go to the atrium |
| V | Switch between following your character and the overview |
| G | Open the Spec Grimoire |
| Tab (Shift+Tab) | Go to the next (previous) finished agent |
| Esc | Close the top panel or game, or leave the room |

## Lounge games

The atrium has seven calm games: Greenhouse, Sand Tray, Lantern Nonogram, Lantern Circuit, Arcane Match, Spirit Sweeper and the Abyssal Garden dive (a 3D underwater world). Progress saves on every action and the game freezes the moment an agent needs you.

## Night Workshop

The Night Workshop is a Kiro crew (Scout, Builder, Tester, Reviewer) that makes one new calm lounge game a night while Kiro is open, so there is a new little game on the shelf in the morning. **It is off by default.** You turn it on from the *Night Workshop* tab of the game shelf, and a consent card names the models and the credit cap (3 credits a night by default) before anything is scheduled. A night is one run, at the hour you choose (02:00 by default), and only while Kiro is open: nothing catches up after a closed night, but **Run one now** runs the crew on demand.

Safety has three walls, none of them the crew's word:

- **The crew can write one folder.** It runs `kiro-cli acp` with the workshop folder in the extension's global storage as its working folder, with no `--trust-all-tools`. Every permission request is answered by the extension: only a write inside that folder is accepted. A shell command, a read outside it, or a question ends the run as "needed you", and the morning note says what it asked. It never sees your project.
- **The extension checks the game, not the crew.** A validator (the same one as `npm run validate-game <folder>`) scans the game for network and escape APIs and drives it with hundreds of random inputs in a separate process. It runs before a game reaches the shelf and again every time you play it. A game that fails goes to a "didn't make it" list with the crew's report.
- **The game plays sealed.** It runs in a sandboxed frame with no network, no storage and no parent page, and talks to Familiars only through messages.

New games are on trial until you keep them (at most 12 kept). Played games open in the same overlay as the others, freeze behind the curtain when an agent needs you, and save on every action. Games live in the extension's global storage, not in your workspace, and are per user. The game API is in `.kiro/steering/night-game-api.md`; `src/shared/night/sample/moth-meadow` is the reference game. In the browser demo, **Run one now** flies the crew as a scripted demo and ships Moth Meadow so the whole flow can be seen.

## Spec Grimoire

The Grimoire (press G) is your workspace's `.kiro/specs` as a book on a lectern. It lists each spec with a coverage lamp for every acceptance criterion. You can pin an unchecked task as a note. Signing off a task that came from a spec ticks it in `tasks.md`.

## Kiro crews

A crew is a named team of one to four crows, each with a role. You send the crew one task, and it runs as a single session in the Rookery, a garden outside the house. The members run one after another as fresh `kiro-cli` runs, and each passes a hand-off note to the next. Press 5 to walk to the Rookery, then use the roster board to open the Crews panel, where you create, edit and send crews. The finished run shows up in the dossier like any other agent, with one diff and one Undo for the whole crew. A crew counts as one agent for the Rule of 4.

If `kiro-cli` isn't available, a crew runs as a demo with simulated members and shows a warning. The browser demo always runs crews this way.

## Questions and spec gates

Every familiar can ask you something and wait. When Kiro asks a question, the familiar stands up holding a small violet lantern with a "?", its room reads HAS A QUESTION, any open game freezes behind the curtain, the bell rings and a calling card shows the question with Kiro's options as buttons and a box for your own answer. Your answer goes straight to the agent, which sits back down and carries on. Stop always works, and an unanswered question keeps its seat and never times out.

A spec-driven note goes phase by phase. Pick **Spec-driven** on the task board, then a **Spec type** (Ask me, Feature, Bugfix, Quick spec). With a type chosen, Kiro's two opening questions are answered for you. After the requirements, the design and the tasks the familiar stops at a gate: proceed, revise (a box for what to change), open the file, or open the spec in the Grimoire. At the tasks gate, **Run the required tasks** builds them one by one and ticks `tasks.md`; the dossier shows the phase strip (requirements, design, tasks, building).

Launched agents talk to `kiro-cli acp` over stdio, because a one-shot `kiro-cli chat` run cannot be answered. Agents in default mode have no question tool and ask in plain text, so a final answer that ends in a clear question counts as one too. A chat of your own in Kiro IDE can only be answered in Kiro: Familiars shows "is waiting for you in Kiro chat" with a button that focuses it. Hooks installed before this feature need **Connect Kiro hooks** again to see those.

## Focus Ledger

The Evening Focus Ledger, on the lectern in the atrium, counts the wait time you spent in the lounge and how fast you got back to code. It shows no streaks.

## Settings

| Setting | What it does |
|---|---|
| `kiroFamiliars.kiroCliPath` | Path to the `kiro-cli` executable (default `kiro-cli`). |
| `kiroFamiliars.defaultMode` | Mode a new note starts in: `default`, or `spec` to run `kiro-cli` in spec mode. |
| `kiroFamiliars.trustAllTools` | On by default: agents launched from Familiars run every tool without asking and never raise a rose lantern. When off, they follow your Kiro permission settings through the approval gate. Kiro IDE chats seen through the hooks always follow your own Kiro settings. |
| `kiroFamiliars.demoAsksPermission` | Off by default. When on, demo agents pause for a pretend approval before running `npm test`. |
| `kiroFamiliars.maxFocusSlots` | Most agents working at once, from 1 to 6 (default 4). Extra notes wait in the queue. |
| `kiroFamiliars.soundEnabled` | Plays the house's sounds. The sound button in the top bar overrides it for the workspace. |
| `kiroFamiliars.reducedMotion` | Turns down most animation. The top bar menu overrides it for the workspace. |
| `kiroFamiliars.approvalGate` | Holds agent actions until you approve them. |
| `kiroFamiliars.nightWorkshop.enabled` | The Night Workshop. Off by default. Only the consent card on the game shelf turns it on for real. |
| `kiroFamiliars.nightWorkshop.hour` | Local hour the Night Workshop runs, at most once a night (default 2). |
| `kiroFamiliars.nightWorkshop.creditCap` | Credits the Night Workshop may use in a night (default 3). The run stops when the cap is reached. |
| `kiroFamiliars.nightWorkshop.models.*` | The model of the scout, builder, tester and reviewer (defaults: Haiku, Sonnet, Haiku, Haiku). |

## Try it in a browser

https://ar-zadeh.github.io/Familiars/ runs the same core as the extension, with simulated agents instead of Kiro. It is built by `npm run pages` and deployed by `.github/workflows/pages.yml`. To run it locally, use `npm run build` and then `npm run preview` (http://127.0.0.1:4173).

## How it was built with Kiro

The `.kiro/` folder is committed in full.

- **Specs** (`.kiro/specs/`): `core-state` (the one state core, protocol and demo runner), `hook-bridge` (the Kiro hook bridge, installer and approval gate), `spec-grimoire`, `more-lounge-games` (nonogram, circuit, match, sweeper), `extension-shell`, and `undo-case-rename`, a bugfix spec for Undo on case-only renames. Features outside these specs (the canvas world, the UI, rooms, costumes, the Focus Ledger and the fixes after the first review) were built in vibe sessions.
- **Steering** (`.kiro/steering/`): `product`, `structure`, `tech`, `testing`, `art-direction` (the Candlelit Ink look) and `kiro-platform` (hook payloads, the permission answer format and the kiro-cli stream, taken from recorded output).
- **Hook** (`.kiro/hooks/quiet-check.json`): on Agent Stop, `scripts/quiet-check.mjs` checks that `.kiro/` isn't git-ignored and runs the typecheck and tests. It prints nothing unless something fails.
- **Custom agents** (`.kiro/agents/`): `semantic_reviewer` (code review, and the builder's reviewer at the table) and `art_director` (checks UI changes against the art direction).
- **Skills** (`.kiro/skills/`): `capture-kiro-fixtures` (records real kiro-cli output and hook payloads into `tests/fixtures/`), `package-vsix` and `kiroween-writeup`.
- **MCP** (`.kiro/settings/mcp.json`): Playwright, for checking the browser demo in a real browser.

## Pre-existing work

Most of this repository was built here with Kiro. These parts were not:

- **Abyssal Garden dive.** It was imported unchanged from the author's earlier project, Kiro Manor (commit `480355f` in this repository). In Kiro Manor, the author ported *Abyssal Garden* by Maksymilian Dendura (MIT, https://github.com/Noniv/abyssal-garden) from WebGPU to WebGL2 and added the treasure hunt. It was not built with Kiro in this repository; Kiro only wired it into the lounge.
- **Puzzle data and rules.** The Nonogram, Circuit, Arcane Match and Spirit Sweeper puzzle data and rules come from the author's notes for that earlier project.
- **Art direction.** The "Candlelit Ink" art direction (colours and type, in `.kiro/steering/art-direction.md`) also comes from those notes.

## Build

Install Node.js 22 or newer, then run these commands from the repository root:

```sh
npm install
npm run build
```

`npm run build` writes its output to `dist/`. `npm test` runs the tests, `npm run package` makes the `.vsix`, and `npm run pages` builds the browser demo into `dist/pages/`.

## Credits and licence

The code in this repository is licensed under the MIT License, copyright 2026 Kiro Familiars contributors. See [LICENSE](LICENSE).

[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) has the credit and licence for Abyssal Garden. The bundled fonts, Cormorant Garamond, Alegreya Sans and JetBrains Mono, are under the SIL Open Font License 1.1, and their licence files ship in the extension. `dist/THIRD_PARTY_NOTICES.txt` lists the other bundled packages.
