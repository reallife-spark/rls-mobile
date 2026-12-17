# Using this unit

1. Read `AGENTS.md` (a symlink to `00_System/AGENTS.md`).
2. Read `05_Knowledge/MEMORY.md` and `02_Daily/PLAN.md` for standing state and the active cursor.
3. For work on the client, open `06_Projects/opencode-mobile/` and follow its `README.md`, `AGENTS.md` and `CONTRIBUTING.md`. That directory is the upstream working tree; keep its own instructions when changing it.
4. For provenance questions, read `05_Knowledge/upstream-opencode-mobile.md` and the ADR in `docs/adr/`.
5. File new work in `reallife-spark/rls-mobile` Gitea Issues. Use the default labels plus `ready-for-agent` when a ticket needs no further clarification.
6. Run `bin/home fitness` from `/mnt/knowledge/home` after changing the spine or Home registration; use `/repo-fitness rls-mobile` from Home for a targeted spine check.

Do not put secrets in the tree. Upstream files that read `SENTRY_AUTH_TOKEN` expect it from the environment.
