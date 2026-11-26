---
inclusion: always
---

# Product: Kiro Familiars

Kiro Familiars is a Kiro IDE extension that shows your coding agents as spirits in a 2D environment lit by candles. It lets you run several agents at once without losing track of them, and without doomscrolling while they work. It's built for Kiroween 2026, in the Costume Contest category. Keep the theme spooky

## The problem
Coding agents run tasks that take minutes. Waiting sends people to their phones. More than three or four agents at once overloads working memory. Identical chat tabs destroy any sense of which session owns what.

## Key features
1. **Spatial orchestration.** Rooms are folders the user assigns. The house has four wings around a central atrium, and each starts as a closed wing. The user assigns any folder (inside the workspace or not) to a wing, which opens it as a room. Each agent session is a character seated at its room's long table. Where an agent is shows what it's doing: thinking at its seat, reading at the bookshelf, editing at its laptop, running commands at the room's apparatus.
2. **Real Kiro integration.**
   - Launch `kiro-cli` sessions from a room's task board, and observe Kiro IDE and CLI sessions through Kiro hooks.
   - Review each agent's work: per-file +/− counts, a diff, one-click Undo, follow-up prompts, sign-off.
   - Build → Review handoff: a reviewer agent (`semantic_reviewer`) joins the builder at the table.
   - Approval gate: when Kiro would ask permission, the agent raises a rose lantern and you answer.
   - Spec Grimoire: the workspace's `.kiro/specs` as a book on a lectern, with a coverage lamp for each acceptance criterion. Signing off a spec-linked task ticks it in tasks.md.
3. **Attention protection.**
   - The Rule of 4: four focus slots, then a queue.
   - Calm wait-time games in the atrium, with no timers or streaks. They save on every action and freeze behind a curtain the moment an agent finishes or needs you.
   - A Focus Ledger counts protected wait time and how fast you get back to code.

## Core loop
1. Assign a folder to a room, walk to it and pin a note on its task board: a prompt, or an unchecked task from a spec.
2. A ghost arrives at the door. Its hood lifts to reveal a character, who takes the note and sits down.
3. The agent works while you wait in the atrium.
4. A bell rings, the game freezes, and a parchment calling card says the agent is done.
5. Review in the dossier and sign off. The next queued note starts.

## Spooky elements encode state
- Lantern colour: room status.
- Ghost: an agent arriving.
- Candles: work in progress.
- Bell: done.
- Curtain: an agent needs you.
- Rose lantern: permission needed.
- Violet lantern with a "?": the agent asked a question and waits for your answer (a spec phase gate is one too).

## Audience
Vibe coders who run more than one coding agent at a time in Kiro IDE.
