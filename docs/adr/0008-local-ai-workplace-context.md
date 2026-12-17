# ADR 0008: The local model receives the active session's workspace context

- Status: Accepted
- Date: 2026-12-08
- Relates to: ADR 0007 ([local AI runtime](../../06_Projects/opencode-mobile/docs/agent-ops/local-ai-runtime.md)), `src/lib/local-ai/workplace-context*.ts`,
  `src/components/cockpit/ContextLeaf.tsx`, `app/local-ai/`

## Context

ADR 0007 promised Workplace Context: "the active connection's workspace (instruction,
memory, plan and daily files, current project files, selected session transcripts), read
through the daemon at inference time." Slice 1 only persisted a `workplaceContext` toggle;
the local chat screen sent the typed prompt with a generic system instruction and read no
session or file at all.

The runtime constraints are facts on the phone, not preferences:

- the shipped window is 8 K tokens and the model is text-only (no tool calling yet), so a
  file the prompt does not contain is a file the model cannot see;
- `EngineHost.load` fixes the system instruction when the conversation is created, so a
  changed context needs a new conversation;
- the daemon exposes repo roots, file contents (2 MiB cap) and a Qwen3-Coder tokenizer
  only — there is no Gemma tokenizer on the host.

The owner's direction: sessions selected in OpenCode should update the workspace session
context, that context must carry full file addresses and be viewable, and it must be what
the on-device model receives.

## Decision

- **Active session only.** The context follows `useSessions.currentSession`, the session the
  OpenCode surface has selected. Multi-pin sessions are deliberately out of scope for this
  slice.
- **One ledger, two surfaces.** The cockpit's `ContextLeaf` remains the context ledger.
  It gains optional data/selection/preview props; Studio keeps its existing behaviour.
  [Local AI](../../06_Projects/opencode-mobile/docs/help/user/local-ai.md) mounts the same component at `/local-ai/context`, so "view the context files"
  is the ledger with a read-only preview sheet, not a second inventory.
- **Absolute addresses are first-class.** Every ledger entry carries `absolutePath`
  (`repo root + repo-relative path`) when the daemon served a matching root. Rows and the
  prompt manifest show that address; the relative path is kept only for daemon reads.
  Relative and absolute views of the same file collapse to one row.
- **Auto-select with exclusions.** The builder orders instructions → workspace spine
  (`MEMORY.md`, `PLAN.md`, `hot.md`) → session transcript → prompt attachments → tool/studio
  reads → other inferred files. The user can untick an entry; exclusions persist per session
  as absolute paths and are never rendered.
- **Fetch at inference, online only.** Transcript and file bodies are read through the
  daemon when the chat screen loads a model. Nothing is copied to the phone ahead of time;
  an unreachable daemon reports "no workspace context" instead of silently sending an empty
  prompt.
- **Budget is 4 K of the 8 K window.** The builder reserves room for the conversation and
  answer. It truncates a file that does not fit whole with an explicit marker and drops a
  file that cannot meet the 120-token floor. Counts are estimates (`chars / 3`) because the
  daemon tokenizer is not Gemma; the UI says "about".
- **Secrets and binaries stay out.** Path segments (`.git`, `node_modules`, `.worktrees`,
  build output, caches) and extensions (`.env`, keys, model bundles, archives, media,
  native libraries) are refused before a read.
- **A changed selection means a new conversation.** The chat screen rebuilds the system
  instruction when the session, exclusions, budget or daemon URL changes. That resets the
  on-device conversation; the UI shows the context size so the reset is visible.

## Consequences

- The model can answer "which files are in your context" from the manifest it was given and
  can quote instruction/memory/session material without tool calls.
- A long session transcript competes with files for the same 4 K; the transcript share is
  capped at 35 % and 1 500 tokens, so instructions still fit.
- A Gemma tokenizer remains a follow-up. Until then the budget is conservative, not exact.
- Tool calling (later slice) can reuse the same ledger to fetch an omitted file on demand;
  the absolute addresses are already in the prompt.
- Context is unavailable while the phone is off the WireGuard path to the daemon. That is
  visible in the chat header, not a silent degradation.

## Alternatives

- **Copy files to the phone ahead of time.** Rejected: stale context, storage duplication,
  and the ADR 0007 boundary says read at inference time.
- **A separate Local AI context viewer.** Rejected: two inventories would drift; the cockpit
  ledger is already the observed-file source of truth.
- **Include every workspace file.** Rejected: the 8 K window and the 11 GB shared RAM make
  the prompt the scarce resource; priority and exclusions are the control surface.
- **Inject context as a user message per turn.** Rejected for this slice: it repeats the
  context in history and complicates the token budget; a system instruction per conversation
  is the smallest change the runtime already supports.

## Verification

- `src/lib/local-ai/workplace-context.test.ts` covers priority, absolute addresses, budget,
  truncation, exclusions, fingerprint and transcript selection.
- `src/lib/local-ai/workplace-context-loader.test.ts` covers daemon reads, the denylist and
  explicit no-session/offline reasons.
- `context-ledger.test.ts` and `context-source.test.ts` cover address stamping and dedupe.
- `npm run check` (pure tests, script tests, `tsc`, version parity) and `git diff --check`.
- S24 device pass (partial): select a session → Local AI showed 10 context files → `/local-ai/context` showed `/mnt/...` addresses → unticking a row marked it excluded and surfaced "Include all" → the chat header showed a context size. The preview sheet and the post-budget-fix size still need a manual check.
