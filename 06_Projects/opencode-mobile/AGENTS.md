# Mobile App - AGENTS.md

Durable conventions only. Reference material lives in `docs/agent-ops/` and `docs/`; do not copy it back here.

## Retrospectives (read before related work)

Past task lessons are kept off the public mirror.

## Agent Operating Rules (read first)

**Failure taxonomy: classify every failure before acting. Escalate cheapest-first; never skip a rung or repeat one:**
- **transient** (network blip, flaky): retry at most 2×.
- **code** (your bug, wrong path, bad arg): fix, then retry.
- **tool-usage-gated** (you called a *working* tool wrong): fix the *call*, not the tool. Try this before assuming the tool is broken.
- **tooling-gated** (the tool's *source* is genuinely broken): diagnose first (read the code, reproduce). If broken, spawn a fix-it subagent to patch and rebuild it, then retry. Do NOT stop.
- **infra** (CI runner, emulator boot timeout): report it; do not "fix" someone else's infrastructure.
- **human-gated** (no automated path exists): emit ONE precise instruction for the human, mark the task **BLOCKED**, continue other automatable work. Never re-attempt across turns. Known gated steps: signing-keystore provisioning and forge secret writes (see `keystores/` and the CI secrets below).

**Diagnose before fixing:** confirm a tool is actually the cause before patching or replacing it. Driving an authenticated browser context is usually fine; check the call first.

**Stop discipline:** if a tool returns the same error 3×, or no new artifact is produced across several turns, STOP and print a BLOCKED summary with the single human action needed.

**Work-tracking discipline:**
- Track multi-step work in the **related Gitea issue** (`gitea-issue comment reallife-spark/rls-mobile <n>`), not by editing this file and not in `/tmp` scratch files. Keep reference material in the repo under `distribution/` or as issue comments.
- Never claim a step done without verifying it in the real channel (store listing, manifest, live API). Do not invent IDs.
- Driving web UIs: snapshot, act on the *current* uids, re-snapshot. Never fire batched or guessed clicks.

## Voice and cockpit invariants

Contract: Home ADR 0007 (`reallife-spark/home#17`). Mobile decisions: [ADR 0002](../../docs/adr/0002-phase-one-cockpit-voice-display.md) and [ADR 0003](../../docs/adr/0003-phase2-studio-file-binding.md); evidence in [`05_Knowledge/cockpit-voice-display.md`](../../05_Knowledge/cockpit-voice-display.md).
- Cockpit tokens mirror rls-ui `gh-*`; parity is checked by fixed-fixture tests, not a shared runtime package.
- `app/session/[id].tsx` is a thin wrapper over the shared `OpenCodePane`; do not fork session logic.
- Spoken output: prefer Piper only after the daemon advertises `synthesize`; speak only on a genuine busy-to-idle transition; suppress aborted or errored runs; stop on mute or unmount.
- External display: offered once while foregrounded; background launches are refused; `ask` requires an explicit answer.
- Studio writes are gated by daemon `files` capability and the SHA-256 `baseVersion` conflict check.

## Offline and device-validation boundary

- Offline tests (Node, Sucrase seam, descriptor harnesses) never claim device validation. Microphone, speaker, tablet/landscape, USB-C/DP-Alt/DeX, glasses, live daemon files and touch are human gates.
- Report pending device gates explicitly in the slice record; do not label an offline pass as device validation.

## Gates

Run from this directory: `npm run typecheck`, `npm run check:versions`, `npm test`. From the repo root: `git diff --check`. Use `bin/home fitness` from the Home vault after registry or spine changes.

## Style guide

- Prefer `const` over `let`; avoid `else`, use early returns.
- Prefer single-word variable names. Avoid `try/catch` where possible. Avoid `any`.
- Use Bun APIs where applicable (scripts only, not the RN runtime).

## App help

How-to and usage questions about [RLS Mobile](README.md) are answered from [`docs/help/`](docs/help/README.md) using the repository's `rls-mobile-help` skill. The user pages are the source for the in-app **Settings → Documentation** reader and the always-on [Local AI](docs/help/user/local-ai.md) help layer. After editing a page, run `npm run build:help`.

## Reference docs

- Architecture, key patterns, running and connecting: [docs/agent-ops/architecture-and-running.md](docs/agent-ops/architecture-and-running.md)
- S24 setup, cockpit sign-in and device verification: [docs/agent-ops/s24-setup.md](docs/agent-ops/s24-setup.md)
- F-Droid repo publish (generates and deploys `https://real-life.dev/fdroid/repo`): `scripts/publish-fdroid-repo.sh`; app metadata in `distribution/fdroid-repo/`
- Local Android emulator and CUA smoke test: [docs/agent-ops/local-emulator-and-cua.md](docs/agent-ops/local-emulator-and-cua.md)
- Browser automation: [docs/agent-ops/browser-automation.md](docs/agent-ops/browser-automation.md)
- Local AI runtime: [docs/agent-ops/local-ai-runtime.md](docs/agent-ops/local-ai-runtime.md)
- Composer skills and `@` mentions: [docs/agent-ops/skills-and-mentions.md](docs/agent-ops/skills-and-mentions.md)
- VM and Desktop surfaces: [docs/agent-ops/vm-desktop-surfaces.md](docs/agent-ops/vm-desktop-surfaces.md)

## Repo agent skills

- Issue tracker: Gitea Issues in `reallife-spark/rls-mobile`; GitHub is archive/upstream only. See [docs/agents/issue-tracker.md](../../docs/agents/issue-tracker.md).
- Domain docs: root `GLOSSARY.md` and `docs/adr/`. See [docs/agents/domain.md](../../docs/agents/domain.md).
