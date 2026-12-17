# Repository agent instructions

## Up

Cross-repo Home for the whole `/mnt/knowledge` set:

- Charter: `/mnt/knowledge/home/00_System/AGENTS.md`
- Registry row: `/mnt/knowledge/home/00_System/gitea-index.md` — `reallife-spark` → `rls-mobile`
- Pointer doc: `/mnt/knowledge/home/05_Knowledge/docs/rls-mobile.md`
- Vault routing: `/mnt/knowledge/home/00_System/vault-map.md`

Start here for work in `rls-mobile`. The numbered spine is canonical:

- `00_System/`: steering, purpose, navigation and log.
- `01_Inbox/`: unprocessed inputs; `01_Inbox/web/` holds captured web sources.
- `02_Daily/`: session records, `PLAN.md` (`current:` names the active step) and `hot.md`.
- `03_Sources/`: immutable accepted sources.
- `04_Evergreen/`: durable notes.
- `05_Knowledge/`: `MEMORY.md` (standing state), `GLOSSARY.md`, provenance notes and project knowledge.
- `06_Projects/opencode-mobile/`: the imported upstream OpenCode Mobile app, re-identified as **[RLS Mobile](../06_Projects/opencode-mobile/README.md)** (`com.reallifespark.opencode`, own signing key, self-hosted F-Droid + direct APKs, no Play Store, no Sentry — see `docs/adr/0014-reidentify-as-rls-mobile.md`). Build tooling, source, tests and upstream docs live here.
- `07_Archives/`: superseded material.

Canonical copies live in their numbered directories; the matching names at the repo root are relative symlinks. Keep the symlinks resolving.

## Agent skills

### Issue tracker

Gitea Issues in `reallife-spark/rls-mobile` (daily forge). Use `gitea-issue` from this repo; GitHub is the archive/upstream mirror only. `ready-for-agent` marks a ticket an agent can start without clarification. No Home-specific priority labels are replicated. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context: root `GLOSSARY.md` and `docs/adr/`. Upstream app documentation stays under `06_Projects/opencode-mobile/docs/`; do not mirror it into `05_Knowledge/`. See `docs/agents/domain.md`.

The cross-repo Voice Contract and Display Target contract live in Home at
`/mnt/knowledge/home/05_Knowledge/docs/adr/0007-unified-voice-display-contract.md`; this repo
owns the Android surface, not the contract text.

## Checks

Run `npm run check` from `06_Projects/opencode-mobile` before reporting done. It runs the
unit tests, typecheck and version parity. The canonical full check is
`bin/home verify rls-mobile` from `/mnt/knowledge/home`; the pre-push hook runs the fast check.

## App help

For how-to or usage questions about RLS Mobile, load the `rls-mobile-help` skill and answer from `06_Projects/opencode-mobile/docs/help/`. Answer only about RLS Mobile; do not substitute upstream OpenCode or RLS UI instructions. The in-app **Settings → Documentation** reader and [Local AI](../06_Projects/opencode-mobile/docs/help/user/local-ai.md) help layer use the same pages.

## Working rules

- Tracker and domain layout were set at bootstrap from owner-approved defaults. Revisit `/setup-matt-pocock-skills` only if the owner changes them.
- Detailed session evidence, ADRs, specs and implementation notes stay in this repo. Home keeps only a registry row, a pointer doc and a one-line log transition.
- Run `bin/home fitness` from `/mnt/knowledge/home` after registry or spine changes.
- Keep the MIT license and upstream provenance at `05_Knowledge/upstream-opencode-mobile.md` intact.
- Keep secrets out of the tree. Build-time configuration comes from `EXPO_PUBLIC_*` env vars (analytics key, support inbox, waitlist endpoint); unset means the feature stays inert. The gitignored `keystores/` holds the app and F-Droid repo keys plus their password files.
- Write session detail to `02_Daily/YYYY-MM-DD.md`; append one line to `00_System/log.md` when a step advances.
- Do not commit unless explicitly requested.
