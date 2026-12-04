<p align="center">
  <img src="docs/readme/hero.jpg" alt="Kiro Familiars running in Kiro IDE: a candlelit house of four rooms around an atrium. Two rooms glow green (ready for review), one amber (at work), two calling cards wait at the top, and crows work in the Rookery garden." width="100%">
</p>

<div align="center">

[![Try it in your browser](https://img.shields.io/badge/try_it-in_your_browser-f2b45a?style=flat-square&labelColor=151017)](https://ar-zadeh.github.io/Familiars/)
[![Download the VSIX](https://img.shields.io/badge/download-.vsix-d6b26e?style=flat-square&labelColor=151017)](https://github.com/ar-zadeh/Familiars/releases)
[![Kiroween 2026: Costume Contest](https://img.shields.io/badge/Kiroween_2026-Costume_Contest-b9aaff?style=flat-square&labelColor=151017)](#why-a-haunted-house)
[![Built with Kiro: 9 specs](https://img.shields.io/badge/built_with_Kiro-9_specs-93e2b6?style=flat-square&labelColor=151017)](#built-with-kiro)
[![MIT licence](https://img.shields.io/badge/licence-MIT-cbbda4?style=flat-square&labelColor=151017)](LICENSE)

</div>

**Kiro Familiars** is a Kiro IDE extension that shows your coding agents as familiars: spirits in a candlelit house. Each folder you assign becomes a room, each agent session sits at its room's table, and a lantern's colour tells you which rooms need you. Pin a task, go to the lounge for a calm game, and a bell calls you back the moment an agent is done, needs your permission or asks you something.

It was built with Kiro for **Kiroween 2026**, in the **Costume Contest** category: every spooky thing in the house encodes state.

> **Try it now.** The [browser demo](https://ar-zadeh.github.io/Familiars/) runs the same core with simulated agents. For real Kiro agents, install the extension from [Releases](https://github.com/ar-zadeh/Familiars/releases).

<table>
<tr>
<th width="50%">In the house</th>
<th width="50%">Built with Kiro</th>
</tr>
<tr>
<td valign="top">
<ul>
<li>Rooms are folders you choose; each agent is a familiar at the table.</li>
<li>Lanterns show which rooms need you, in seven colours, each with its words.</li>
<li>Four focus slots, then a queue: the Rule of 4.</li>
<li>Seven calm games that freeze when an agent needs you.</li>
<li>Approve, answer, review and Undo, all from the house.</li>
<li>Spec gates, a Spec Grimoire, crews of crows and a Night Workshop.</li>
</ul>
</td>
<td valign="top">
<ul>
<li>9 specs: 1,003 acceptance criteria, all 289 required tasks done.</li>
<li>7 steering files, 2 custom agents, 3 skills and an Agent Stop hook.</li>
<li>Playwright over MCP, and a property-based test.</li>
<li>At run time it drives Kiro too: <code>kiro-cli acp</code>, 13 Kiro hooks, and your <code>.kiro/specs</code> and <code>.kiro/agents</code>.</li>
</ul>
</td>
</tr>
</table>

## Why a haunted house

Coding agents take minutes per task, and running several at once is now normal. Three things go wrong, and each part of the costume answers one of them.

| The problem | What the house does |
|---|---|
| **The wait.** A task takes minutes, so people drift to their phones. | Seven calm games in the lounge, with no timers or streaks. They save on every action and freeze behind a curtain the moment an agent needs you. |
| **Too many agents.** Past three or four at once, working memory gives out. | The Rule of 4: four focus slots, then a queue. A whole crew of agents counts as one. |
| **Identical chat tabs.** Nothing says which session owns what. | Each room is a folder, and where a familiar is shows what it's doing: thinking at its seat, reading at the bookshelf, editing at its laptop, running commands at the room's apparatus. |

## One note, start to finish

<img src="docs/readme/storyboard.jpg" alt="Six frames: 1, pin a note on a task board; 2, a ghost arrives at the door; 3, the familiar sits at the table; 4, a Sand Tray game in the lounge; 5, a curtain falls over the game with 'Rowan has a question'; 6, the dossier shows +164 −0 across 3 files." width="100%">

<table>
<tr>
<td width="50%"><img src="docs/readme/summon.webp" alt="A ghost arrives at the pumpkin-carver room's door, becomes Nell Oakenshaw and sits down at the table." width="100%"></td>
<td width="50%"><img src="docs/readme/freeze.webp" alt="A Sand Tray game. A burgundy curtain drops over it with the card 'Rowan has a question', and Visit the table jumps to the room." width="100%"></td>
</tr>
<tr>
<td><b>Summoned.</b> A ghost arrives at the door, its hood lifts, and the familiar takes your note to the table.</td>
<td><b>Called back.</b> The curtain drops over your game, saved where you left it. <i>Visit the table</i> takes you to the room.</td>
</tr>
</table>

## Light is the interface

<img src="docs/readme/lanterns.png" alt="Seven lanterns, most urgent first: rose 'needs your nod', violet 'has a question', green 'ready for review', red 'hit a snag', amber 'at work', pale violet 'summoning', dark 'quiet'." width="100%">

The house is dark, and light marks what needs you. A room's wall lantern, its plaque and its token in the top bar all show the room's most urgent status, and every colour comes with its words. The candles in the top bar count how many of your focus slots are in use.

<img src="docs/readme/in-kiro.jpg" alt="Kiro IDE with the Kiro Familiars panel open: the house in the middle, the Familiars view in the side bar, and a Kiro chat on the right whose tool calls run the Kiro Familiars hooks." width="100%">

<sub>The house in Kiro IDE. On the right is a Kiro chat of your own: its tool calls run the Familiars hooks, so its familiar works in the house too.</sub>

## A tour of the house

### Rooms are folders, notes are tasks

<img src="docs/readme/task-board.jpg" alt="The task board for pumpkin-carver/: the queue on the left; on the right a new note with its instructions, the engine (Kiro CLI or Demo), the mode (Default or Spec-driven), the persona, the effort, and a Build → Review option with semantic_reviewer." width="100%">

The house has four wings around an atrium. Each starts as a closed wing: open one and give it any folder, inside the workspace or not. Walk to a room's task board and pin a note, either a prompt of your own or an unchecked task from one of your specs. Choose the engine (a real `kiro-cli` run, or a demo that costs no credits), the mode (default or spec-driven), a persona from `.kiro/agents`, the model and effort, and whether a reviewer should follow the builder. Notes past your focus slots wait in the room's queue.

A familiar's costume follows its persona, and reviewers carry a *(Rev)* tag. Chats you start in Kiro IDE join the house too, once **Connect Kiro hooks** is on and the chat starts changing files in a room's folder.

### Wait in the lounge

<img src="docs/readme/games.jpg" alt="Five of the lounge games: Greenhouse, Sand Tray, Lantern Circuit, Spirit Sweeper and the Abyssal Garden dive, and the curtain over the dive with 'Jet is ready for review!'." width="100%">

Seven calm games live in the atrium: Greenhouse, Sand Tray, Lantern Nonogram, Lantern Circuit, Arcane Match, Spirit Sweeper and the Abyssal Garden dive, a 3D underwater world. None has a timer or a streak, each saves on every action, and each freezes behind the curtain the moment an agent finishes or needs you. The Night Workshop can add a new one each night ([see below](#the-night-workshop-off-by-default)).

### When Kiro needs you

<table>
<tr>
<td width="50%"><img src="docs/readme/approve-house.jpg" alt="The house with a calling card at the top: 'Nell asks to run npm test 2>&1; Write-Output ...' with Approve and Deny. The moon-api room's plaque reads NEEDS YOUR NOD." width="100%"></td>
<td width="50%"><img src="docs/readme/ask-card.jpg" alt="A violet question card: 'Rowan asks: Where should the tarot-draw spec start: requirements or technical design?' with the options Start with Requirements (suggested) and Start with Design, a box for your own answer, and Visit the table, Stop and Later." width="100%"></td>
</tr>
<tr>
<td><b>A permission ask</b> raises a rose lantern. Approve or deny it on the card, and the answer goes back to Kiro.</td>
<td><b>A question</b> raises a violet lantern. Pick one of Kiro's options or answer in your own words, and the familiar carries on.</td>
</tr>
</table>

<img src="docs/readme/needs-you.png" alt="Sequence diagram between the Kiro agent, Kiro Familiars and you. Permission: a PermissionRequest hook or an ACP request_permission reaches Familiars, which shows a rose lantern, rings the bell, freezes the game and shows a card; you approve or deny; Familiars answers allow or deny. Question: _kiro/userInput with Kiro's options; a violet lantern, the bell, the freeze and a card; you pick an option or type an answer, which goes back to the agent." width="100%">

Agents launched from the house talk to `kiro-cli acp` over stdio, because a one-shot `kiro-cli chat` run can't be answered. An unanswered question keeps its seat and never times out, and **Stop** always works. A question in your own IDE chat is answered in Kiro chat: the house shows that the familiar is waiting and has a button that takes you there.

### Review, Undo and a reviewer at the table

<table>
<tr>
<td width="50%"><img src="docs/readme/dossier.jpg" alt="The dossier: +164 / −0 across 3 files, Open diff and Undo, the files touched with their counts, the agent's report and the timeline. On the right, Kiro's chat reports 4 of 4 tests passing." width="100%"></td>
<td width="50%"><img src="docs/readme/review-findings.jpg" alt="The reviewer Ivo (Rev), a semantic_reviewer, with the verdict 'Changes needed · 4 findings' and the first findings, each naming a line in server.js." width="100%"></td>
</tr>
<tr>
<td><b>The dossier.</b> Added and removed lines per file, the diff, one-click Undo, a follow-up prompt and sign-off.</td>
<td><b>The reviewer.</b> A custom Kiro agent, <code>semantic_reviewer</code>, joins the builder at the table and returns a verdict with findings.</td>
</tr>
</table>

<p align="center"><img src="docs/readme/review.webp" alt="A ghost glides to the moon-api table and becomes Ivo Oakenshaw (Rev), who says 'A fresh note. Mine, I think.'" width="72%"></p>

When a familiar finishes, a parchment calling card appears. Its dossier shows each file's added and removed lines, the diff, the agent's report and its timeline. **Undo** restores what the run changed, byte for byte, removes the files it created, and names any file it couldn't restore. It also warns you when another agent changed files in the same room. Send the reviewer's findings back and a fixer familiar takes them to the table, then the reviewer looks again. Signing off a note that came from a spec ticks its task in `tasks.md`, and the room's next queued note starts.

### Spec gates and the Spec Grimoire

<img src="docs/readme/spec-gates.png" alt="Flow: requirements.md, a gate, design.md, a gate, tasks.md, a gate, then Run the required tasks. At a gate: Proceed, Revise, Open the file, Open in the Grimoire, Stop." width="100%">

<table>
<tr>
<td width="50%"><img src="docs/readme/gate-card.jpg" alt="A card: 'Rowan finished the design for tarot-draw' with Proceed to tasks, Revise, Open design.md, Open in the Grimoire, Visit the table, Stop and Later." width="100%"></td>
<td width="50%"><img src="docs/readme/gate-dossier.jpg" alt="Rowan's dossier with the phase strip: requirements done, design done, tasks current, building next." width="100%"></td>
</tr>
</table>

A spec-driven note goes phase by phase. Pick **Spec-driven** and a spec type (Feature, Bugfix or Quick spec) on the task board, and Kiro's two opening questions are answered for you. After the requirements, the design and the tasks, the familiar stops at a gate. At the tasks gate, **Run the required tasks** builds them one by one and ticks `tasks.md`, and the dossier's phase strip shows where the spec is.

<img src="docs/readme/grimoire.jpg" alt="The Spec Grimoire open on the tarot-draw spec: requirements with coverage lamps on the left page, tasks as stepping stones on the right, and a red thread from task 2.1 to the criteria it covers." width="100%">

Press <kbd>G</kbd> for the **Spec Grimoire**: your workspace's `.kiro/specs` as a book on a lectern. The left page holds the requirements, with a coverage lamp for every acceptance criterion. The right page lays the tasks out as stepping stones, and a red thread ties a task to the criteria it covers. From the book you can pin an unchecked task to any room's board.

### Kiro crews in the Rookery

<img src="docs/readme/crew-relay.png" alt="A crew as a relay: your orders, then Scout, Builder, Tester and Reviewer or Scribe, each passing a hand-off note, ending in one dossier with one diff and one Undo." width="100%">

<table>
<tr>
<td width="50%"><img src="docs/readme/rookery-panel.jpg" alt="The Rookery's crews panel: The Night Shift, with Soot the scout, Quoth the builder, Sable the tester and Jet the scribe, and Give orders, Edit, Retire and Define a crew." width="100%"></td>
<td width="50%"><img src="docs/readme/crew.webp" alt="Crows fly into the Rookery garden, perch on the dead tree and gather at the council table." width="100%"></td>
</tr>
</table>

A crew is a named team of one to four crows, each with a role: scout, builder, tester, reviewer or scribe. Press <kbd>5</kbd> to walk to the Rookery, a garden outside the house, and give a crew its orders at the roster board. The members run one after another as fresh `kiro-cli` runs, and each passes a hand-off note to the next. The finished run shows up in the dossier like any other agent, with one diff and one Undo for the whole crew, and it counts as one agent for the Rule of 4. If `kiro-cli` isn't available, a crew runs as a demo with simulated members and says so; the browser demo always runs crews this way.

### The Night Workshop (off by default)

<img src="docs/readme/night-walls.png" alt="Three walls: Wall 1, it can write one folder; Wall 2, the game is checked, not the crew; Wall 3, it plays sealed. Below: anything else stops the run as 'needed you'; a failing game goes to 'didn't make it'; a passing game waits on the shelf, on trial." width="100%">

The Night Workshop is a Kiro crew (scout, builder, tester, reviewer) that makes one new calm lounge game a night while Kiro is open, so there is a new little game on the shelf in the morning. **It is off by default.** You turn it on from the *Night Workshop* tab of the game shelf, and a consent card names the models and the credit cap (3 credits a night by default) before anything is scheduled. A night is one run at the hour you choose (02:00 by default), and only while Kiro is open: nothing catches up after a closed night, but **Run one now** runs the crew on demand.

New games stay on trial until you keep them (12 at most). They live in the extension's global storage, not in your workspace, and play in the same overlay as the other games. The game API is in [`.kiro/steering/night-game-api.md`](.kiro/steering/night-game-api.md), and [`moth-meadow`](src/shared/night/sample/moth-meadow) is the reference game. In the browser demo, **Run one now** flies the crew as a scripted demo and ships Moth Meadow.

### And the rest of the house

- **Focus Ledger.** The Evening Focus Ledger, on the lectern in the atrium, counts the wait time you spent in the lounge and how fast you got back to code. It shows no streaks.
- **To-do scroll.** Your own list of tasks and subtasks, ticked off like Kiro's `tasks.md`.
- **Sound.** A procedural soundscape (hearth, rain or silence) and a bell when a familiar needs you. The top bar turns it off.
- **Comfort.** Reduced motion, and a *Brighter house* option for a dim screen or a bright room.

## How it works

<img src="docs/readme/how-it-works.png" alt="Layered diagram. Kiro: Kiro IDE chats, kiro-cli acp, and .kiro/specs and .kiro/agents. Kiro Familiars extension host: the hook bridge (13 command hooks in, allow or deny out), the ACP client (prompts, permissions, questions and spec gates), and the spec scanner (reads specs and personas, ticks tasks.md), all feeding StudioCore, which owns all the state. The house webview receives state snapshots and sends typed messages." width="100%">

- **One state owner.** `StudioCore` (`src/shared/studioCore.ts`) owns all the state and runs unchanged in the extension host and in the browser demo, through adapters. Every change posts a full `state:snapshot`. The webview draws from snapshots and sends typed messages back; it never changes state itself.
- **Agents launched from the house** run as `kiro-cli acp --agent-engine v3`, one process per run, over JSON-RPC 2.0. That is what lets a familiar ask you a question and wait, stop at a spec gate, and take a persona from `.kiro/agents` as its mode.
- **Your own Kiro IDE chats** reach the house through 13 command hooks on 8 triggers: session start, prompt submit, task start and end, stop, pre-tool use by category (read, write, shell, web, MCP and the `user_input` question tool), post-tool use for answers, and `PermissionRequest` for the approval gate. The bridge script uses only Node built-ins and prints nothing. It exits at once unless the Familiars panel is open and listening, so a repository with these hooks committed never stalls Kiro.
- **Review and Undo** start from a baseline of the room's files, taken before each run or, for a hooked chat, just before each write.
- **The house** is Canvas 2D with a light map, bloom and fog. It draws at most 30 frames a second and at most 1920×1080 pixels, and stops drawing while hidden or under a game.

## Built with Kiro

<img src="docs/readme/kiro-map.png" alt="The .kiro folder: 9 specs (8 features, 1 bugfix); 7 steering files (5 always, kiro-platform auto, night-game-api manual); 1 hook (quiet check on Agent Stop); 2 custom agents (semantic_reviewer, art_director); 3 skills (capture-kiro-fixtures, package-vsix, kiroween-writeup); 2 MCP servers (Playwright on, GitHub off); and a property-based test with fast-check, 100 runs, seed 1126." width="100%">

The build took 40 commits over about 43 hours, November 24 to 26: from the first commit, which sets up the Kiro workspace (steering, agents, the hook, skills, MCP and the first spec), to the *Brighter house* option.

<img src="docs/readme/spec-ledger.png" alt="Nine specs read by the Spec Grimoire's own parser: 9 specs, 1,003 acceptance criteria, 289 of 289 required tasks done, 1,700 task-to-criterion links. Coverage lamps: 974 done, 17 pending, 12 uncovered. Criteria per spec: nightly-games 216, agent-conversations 142, spec-grimoire 140, hook-bridge 122, more-lounge-games 119, kiro-crews 108, core-state 80, extension-shell 61, undo-case-rename 15." width="100%">

<img src="docs/readme/kiro-runs.png" alt="Six specs, each built in one Kiro run of its task list, from tasks.meta.json: extension-shell, 25 tasks in 55 minutes; core-state, 19 in 16; hook-bridge, 27 in 20; spec-grimoire, 23 in 41; more-lounge-games, 16 in 19; kiro-crews, 30 in 21." width="100%">

- **Specs, and vibe where it fit.** Nine specs: `extension-shell`, `core-state`, `hook-bridge`, `spec-grimoire`, `more-lounge-games`, `kiro-crews`, `agent-conversations`, `nightly-games`, and the bugfix spec `undo-case-rename`, which fixed Undo on case-only renames. The canvas world, the UI panels, rooms, costumes, the Focus Ledger and the fixes after the first review were built in vibe sessions. The numbers above come from the extension's own spec parser, the one the Grimoire uses, run over this repository.
- **Steering.** Five always-included files keep every request on the same page: `product`, `structure`, `tech`, `testing` and `art-direction`. `testing` sets a test budget: a test exists only where a bug would damage your files or hold Kiro up without showing on screen. `art-direction` holds the Candlelit Ink tokens and type that every panel uses. `kiro-platform` is included automatically for anything that talks to Kiro, with hook payloads, the permission answer format and ACP messages taken from recorded output. `night-game-api` is manual, and the Night Workshop copies it into the crew's workbench.
- **Hook.** On Agent Stop, `scripts/quiet-check.mjs` checks that `.kiro/` isn't git-ignored, then runs the typecheck and the tests. It is a shell command, not an agent, and prints nothing unless something fails, so a passing check costs no credits.
- **Custom agents.** `semantic_reviewer` reviews changes, and it is also the house's default reviewer at the table. `art_director` checks UI changes against the art direction. Both are read-only.
- **Skills.** `capture-kiro-fixtures` recorded real `kiro-cli` streams and hook payloads into [`tests/fixtures/`](tests/fixtures), so the stream parser and the hook bridge were built against what Kiro actually sends. `package-vsix` builds and checks the extension package, and `kiroween-writeup` drafts the write-up.
- **MCP.** Playwright, to check the browser demo in a real browser.
- **Property-based testing.** [`tests/checkoff.pbt.test.ts`](tests/checkoff.pbt.test.ts) uses fast-check (100 runs, seed 1126): ticking one required task in a generated `tasks.md` changes only that line and the parents it completes, and keeps every `*` marker and line ending.
- **Kiro at run time.** The product drives Kiro too: `kiro-cli acp`, 13 Kiro hooks, `.kiro/specs`, `.kiro/agents` and a steering file, as shown in [How it works](#how-it-works).

<img src="docs/readme/code-map.png" alt="Non-blank lines by area, 50,558 in all: UI panels, styles and sound 12,304; house engine 9,422; shared core and protocol 9,076; Abyssal Garden dive (imported) 6,048; Night Workshop 4,571; extension host and Kiro runners 4,333; lounge games 3,179; tests and tooling 909; browser demo 364; hook bridge 352." width="100%">

## Install

1. Download the `.vsix` file from the [GitHub Releases page](https://github.com/ar-zadeh/Familiars/releases).
2. In Kiro, open the Extensions view, choose the **…** menu at its top, then **Install from VSIX…**, and pick the file.
3. Reload the window.

It needs Kiro IDE (or VS Code) 1.85 or newer. To run real agents from a room, install `kiro-cli` and log in.

## First run

1. Open the panel from the "Kiro Familiars" item in the status bar, or run **Kiro Familiars: Open** from the Command Palette.
2. Assign a folder to a room. Each room starts as a closed wing; open one and choose a folder from the workspace or any folder on disk.
3. Try a **Demo agent** (the room menu in the top bar, or **Kiro Familiars: Add Demo Agent**). A ghost arrives, its hood lifts, and the character sits down. No Kiro account is needed.
4. Pin a real task: walk to a room's task board, write a prompt (or pick an unchecked task from a spec), and start it. This runs `kiro-cli` in that room.
5. Run **Kiro Familiars: Connect Kiro hooks**. The extension adds hook files and a small bridge script to `.kiro/` in your workspace. Your chats in Kiro IDE and the CLI then appear as familiars, and Kiro's permission prompts can be answered from the house with the rose lantern. **Kiro Familiars: Remove Kiro hooks** takes them out again.

<details>
<summary><b>Controls</b></summary>

| Key | Action |
|---|---|
| <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>, arrow keys, or click | Walk |
| <kbd>E</kbd> or <kbd>Space</kbd> | Use the nearest thing (task board, agent, lectern, game station) |
| <kbd>1</kbd> to <kbd>4</kbd> | Go to that room |
| <kbd>5</kbd> | Go to the Rookery |
| <kbd>H</kbd> | Go to the atrium |
| <kbd>V</kbd> | Switch between following your character and the overview |
| <kbd>G</kbd> | Open the Spec Grimoire |
| <kbd>Tab</kbd> (<kbd>Shift</kbd>+<kbd>Tab</kbd>) | Go to the next (previous) finished agent |
| <kbd>Esc</kbd> | Close the top panel or game, or leave the room |

</details>

<details>
<summary><b>Settings</b></summary>

| Setting | What it does |
|---|---|
| `kiroFamiliars.kiroCliPath` | Path to the `kiro-cli` executable (default `kiro-cli`). |
| `kiroFamiliars.defaultMode` | Mode a new note starts in: `default`, or `spec` to run `kiro-cli` in spec mode. |
| `kiroFamiliars.defaultModel` | The model a new note asks `kiro-cli` for. `auto` (the default) lets Kiro choose. Each note, follow-up, reviewer and crew member can still pick its own. |
| `kiroFamiliars.trustAllTools` | On by default: agents launched from Familiars run every tool without asking and never raise a rose lantern. When off, they follow your Kiro permission settings through the approval gate. Kiro IDE chats seen through the hooks always follow your own Kiro settings. |
| `kiroFamiliars.approvalGate` | On by default. Holds agent actions until you approve them. |
| `kiroFamiliars.demoAsksPermission` | Off by default. When on, demo agents pause for a pretend approval before running `npm test`. |
| `kiroFamiliars.maxFocusSlots` | Most agents working at once, from 1 to 6 (default 4). Extra notes wait in the queue. |
| `kiroFamiliars.soundEnabled` | Plays the house's sounds. The sound button in the top bar overrides it for the workspace. |
| `kiroFamiliars.reducedMotion` | Turns down most animation. The top bar menu overrides it for the workspace. |
| `kiroFamiliars.brighterHouse` | Lights the house up for a dim screen or a bright room. The top bar menu overrides it for the workspace. |
| `kiroFamiliars.nightWorkshop.enabled` | The Night Workshop. Off by default. Only the consent card on the game shelf turns it on for real. |
| `kiroFamiliars.nightWorkshop.hour` | Local hour the Night Workshop runs, at most once a night (default 2). |
| `kiroFamiliars.nightWorkshop.creditCap` | Credits the Night Workshop may use in a night (default 3). The run stops when the cap is reached. |
| `kiroFamiliars.nightWorkshop.models.*` | The model of the scout, builder, tester and reviewer (defaults: Haiku, Sonnet, Haiku, Haiku). |

</details>

## Try it in a browser

https://ar-zadeh.github.io/Familiars/ runs the same core as the extension, with simulated agents instead of Kiro. It is built by `npm run pages` and deployed by `.github/workflows/pages.yml`. To run it locally, use `npm run build` and then `npm run preview` (http://127.0.0.1:4173).

## Build from source

Install Node.js 22 or newer, then run these commands from the repository root:

```sh
npm install
npm run build
```

`npm run build` writes its output to `dist/`. `npm test` runs the tests, `npm run package` makes the `.vsix`, and `npm run pages` builds the browser demo into `dist/pages/`.

## Pre-existing work

Most of this repository was built here with Kiro. These parts were not:

- **Abyssal Garden dive.** It was imported unchanged from the author's earlier project, Kiro Manor (commit `480355f` in this repository). In Kiro Manor, the author ported *Abyssal Garden* by Maksymilian Dendura (MIT, https://github.com/Noniv/abyssal-garden) from WebGPU to WebGL2 and added the treasure hunt. It was not built with Kiro in this repository; Kiro only wired it into the lounge.
- **Puzzle data and rules.** The Nonogram, Circuit, Arcane Match and Spirit Sweeper puzzle data and rules come from the author's notes for that earlier project.
- **Art direction.** The "Candlelit Ink" art direction (colours and type, in `.kiro/steering/art-direction.md`) also comes from those notes.

## Credits and licence

The code in this repository is licensed under the MIT License, copyright 2026 Kiro Familiars contributors. See [LICENSE](LICENSE).

[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) has the credit and licence for Abyssal Garden. The bundled fonts, Cormorant Garamond, Alegreya Sans and JetBrains Mono, are under the SIL Open Font License 1.1, and their licence files ship in the extension. `dist/THIRD_PARTY_NOTICES.txt` lists the other bundled packages.

The screenshots and loops in this README are frames from a recording of the extension running in Kiro IDE, with model names blurred. The diagrams and charts were drawn from this repository's code, its `.kiro/` folder and its git history.
