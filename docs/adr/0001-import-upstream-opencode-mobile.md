---
status: accepted
---

# 0001 — Import upstream OpenCode Mobile with provenance

## Context

The owner wanted a new `rls-mobile` unit seeded from the local clone at `/mnt/nvme/github/opencode-mobile`. That clone is a clean MIT-licensed React Native / Expo Android client on `main`, remote `dzianisv/opencode-mobile`, at commit `37c28cc`. Home's bootstrap contract requires a spine, an explicit tier, a registered remote and a record of where imported material came from.

## Decision

Create `/mnt/knowledge/rls-mobile` from the full-spine template with a fresh `reallife-spark/rls-mobile` remote. Copy the upstream working tree into `06_Projects/opencode-mobile/`, excluding upstream `.git`. Preserve the upstream `LICENSE` unchanged and record source path, remote, commit and import date in `05_Knowledge/upstream-opencode-mobile.md`.

The app is nested under `06_Projects/` instead of placed at the repo root because the spine requires root symlinks for `AGENTS.md` and `docs/`; the upstream working tree contains a loose `AGENTS.md` and a real `docs/` directory. Nesting preserves both the upstream relative links and the spine contract.

Home keeps only a registry row, glossary-map row, pointer doc and a one-line log transition. Detailed evidence stays in this repo.

## Considered options

- Copy the app at the repo root and overwrite the spine's root symlinks: rejected, because it breaks fitness and loses the upstream instruction file.
- Clone the upstream repo directly into the new path and keep its history: rejected, because the new unit needs its own remote and a fresh history makes provenance ambiguity visible rather than silent.
- Reference the upstream path without copying: rejected, because the owner asked for a self-contained new unit.

## Consequences

- Upstream commits and issues remain in `dzianisv/opencode-mobile`; this unit's history starts at bootstrap.
- Refreshing the imported snapshot means updating `06_Projects/opencode-mobile/` and recording the new commit in the provenance note.
- Upstream build, device and release claims were not re-verified here; none are made by this unit.
- No secrets were copied; environment-driven configuration stays environment-driven.
- Root `.gitattributes` disables whitespace checks on the imported tree so `git diff --check` covers unit-owned files without rewriting upstream content.
