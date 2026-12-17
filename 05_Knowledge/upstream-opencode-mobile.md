# Upstream provenance — opencode-mobile

This unit contains a copy of the upstream **OpenCode Mobile** Android client. It is not an upstream fork, not a PR, and not a claim of authorship by this unit.

| Field | Value |
|---|---|
| Upstream path | `/mnt/nvme/github/opencode-mobile` |
| Upstream remote | `https://github.com/dzianisv/opencode-mobile` |
| Upstream branch | `main` |
| Imported commit | `37c28cc` — `Merge pull request #318 from dzianisv/growth/aso-state-2026-11-26` |
| Import date | 2026-11-27 |
| License | MIT, `Copyright (c) 2026 VIBE TECHNOLOGIES, LLC`; upstream `LICENSE` copied unchanged |
| Copied to | `06_Projects/opencode-mobile/` |
| Copy command | `rsync -a --exclude='.git' /mnt/nvme/github/opencode-mobile/ /mnt/knowledge/rls-mobile/06_Projects/opencode-mobile/` |

## What was copied

The full working tree at `37c28cc`: Expo app (`app/`, `src/`, `assets/`), Android and F-Droid build material, distribution and website content, upstream docs, tests, scripts, agent instructions and the upstream `README.md`/`LICENSE`.

## What was not copied

- Upstream `.git` history and remotes. This unit starts a fresh `main` history with its own remote.
- No upstream GitHub issues, releases or CI state were copied. Links in upstream documents still point at `dzianisv/opencode-mobile`.

## Handling

Keep the upstream `LICENSE` and this note when modifying or redistributing the copied material. Update this note with a new commit hash if the imported snapshot is later refreshed. Do not copy upstream credentials; `SENTRY_AUTH_TOKEN` is expected from the environment.

The imported tree is preserved verbatim, including its CRLF batch files and trailing spaces. Root `.gitattributes` marks `06_Projects/opencode-mobile/**` as `-whitespace` so `git diff --check` does not flag pre-existing upstream whitespace while still checking this unit's own files.
