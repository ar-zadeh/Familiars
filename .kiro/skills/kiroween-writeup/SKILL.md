---
name: kiroween-writeup
description: Draft the Kiroween 2026 "how Kiro was used" write-up from this repo's .kiro folder, the build log and the git history. Use when the user asks for the write-up, the Kiro section of the README, or the submission text.
---

# Kiroween write-up

1. List what's in `.kiro/`:
   - steering files, with their inclusion modes;
   - specs, each with its kind, workflow and task progress;
   - hooks, with their triggers and action types;
   - custom agents, skills, MCP servers and any workflows.

   Also read `docs/build-log.md` if it exists, and `git log --oneline -200`.
2. Draft `docs/KIRO_USAGE.md`, with one short section for each thing the rules ask about:
   - the Kiro surfaces used (IDE, CLI, Web, Crew);
   - spec-driven vs vibe coding, with one concrete comparison from the log;
   - steering, and which rule changed Kiro's output the most;
   - hooks, custom agents, MCP, property-based testing and powers;
   - what Kiro didn't build: any pre-existing work, such as the design mockup or imported code, named plainly.
3. Use only facts from the repo and the log. Mark anything you can't confirm as `TODO (user)`. Keep it under 900 words, plain and specific; the user will edit it.
