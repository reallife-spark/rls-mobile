---
title: Architecture and help context
audience: developer
order: 2
summary: Where the screens, stores, Local AI prompt and help documentation live.
keywords: architecture, expo, router, store, local ai, opencode, help, context, skill, docs
---

# Architecture and help context

## App layout

RLS Mobile is an Expo Router application. Tab screens live in `app/(tabs)/`: Cockpit, Graph, Local AI, Settings and Gitea. Detail screens live under `app/`, including `app/session/[id].tsx` and `app/local-ai/`. Shared UI is under `src/components/`; state is in `src/stores/`; protocol, daemon and Local AI helpers are under `src/lib/`.

The server integration is a thin client over an OpenCode server plus the optional rls-ui daemon. Cockpit tokens and behaviour mirror rls-ui; keep both surfaces aligned when a screen contract changes.

## Local AI context

Local AI runs through the on-device runtime and receives a system instruction when a model loads. `app/local-ai/chat.tsx` builds that instruction from the base prompt, optional CAG prefix and retrieval protocol. RLS Mobile help is appended outside that retrieval branch so it is present when retrieval, workplace context or both are off.

For each turn, the app selects relevant user help pages and attaches them to the prompt. The help corpus is generated from `docs/help/user/` into `src/lib/help/content.generated.ts`. The help layer is offline and does not call the daemon.

## OpenCode chat help

OpenCode chats use the instructions and skills of the selected workspace:

- This repository's `.opencode/skills/rls-mobile-help/SKILL.md` answers RLS Mobile questions from `docs/help/`.
- The rls-ui repository has its own help skill, defaults to RLS UI and carries a generated snapshot of these user pages for explicit RLS Mobile questions.

If you add or rename a help page, run `npm run build:help`, update the skill index if needed, and run `npm run check:help`.

## Tests

Pure logic tests live beside their modules as `src/**/*.test.ts` and run through `scripts/test-pure.mjs`. Tests that need to read source files or documentation run as their own pure test file. React Native components are not rendered by the pure suite; keep new decision logic in `src/lib/` and source-level regression checks in tests where a full render is not available.
