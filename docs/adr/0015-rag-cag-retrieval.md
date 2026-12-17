# ADR 0015: RAG + CAG retrieval layers for the local chat

- Status: Accepted
- Date: 2026-12-16
- Relates to: ADR 0007 ([local AI runtime](../../06_Projects/opencode-mobile/docs/agent-ops/local-ai-runtime.md)), ADR 0008 (workplace context),
  `src/lib/local-ai/context-mode.ts`, `src/lib/local-ai/retrieval.ts`,
  `src/lib/local-ai/workplace-context.ts`, `src/stores/local-ai.ts`,
  `app/local-ai/chat.tsx`, `app/(tabs)/settings.tsx`,
  Home `05_Knowledge/docs/agents/rag-cag-protocol.md`

## Context

ADR 0008 handed the model the session's workplace files as one combined system
text, with volatile lines (session title/id, workspace, transcript) at the
head. That text changed every turn, could not be cached, and there was no way
to search beyond the files the session had already touched.

The phone adds two hard constraints:

- the engine fixes its system instruction at `loadModel` time, and the chat
  screen reloads the model when context inputs change — anything per-turn in
  the instruction restarts the engine;
- the on-device model cannot call tools yet, so agentic retrieval does not
  exist here; every non-off RAG mode must prefetch.

## Decision

**Split the prefix, and carry evidence in the turn payload.**

- `buildWorkplaceContext` now also returns `staticText` (addressed-files
  header + file bodies; byte-stable while files and budget are),
  `volatileText` (session/workspace lines + transcript), a `staticFingerprint`,
  and `includedBodies`. `systemText` is unchanged for the legacy path.
- New mode model in `context-mode.ts`, shared vocabulary with the daemon:
  `rag: off|prefetch|agentic|hybrid`, `cag: off|spine|session|docs|profile`,
  `fusion: fused|evidence|dual`, `scope: context|repos|home`,
  `sources: repo|home|device[]`. Defaults are inert (both layers off), which
  keeps the ADR 0008 path byte-identical.
- **CAG on**: the instruction is base + compact protocol + cached prefix,
  fetched from the daemon (`/api/context/prefix`) for the session's repo, with
  the local static text as fallback. Volatile text rides in each user payload.
- **RAG on**: evidence is fetched before the first token (daemon search for
  repo/home sources, loaded file bodies for the device source) and appended to
  the user payload in `<retrieved_evidence>`. Citations: `[CAG:<file>]`,
  `[RAG:<path>:<line>]`.
- **Dual fusion**: three passes on the one loaded model (cache-only draft,
  search-only draft, merge), captures drafts off-screen, streams only the
  merge, and keeps both drafts in a collapsed Merge block (persisted on the
  message). Pass budgets are 38/38/24% of the context budget. Dual refuses on
  windows under 1536 tokens (e.g. the 1K Gemma 3n bundle) and with a layer
  off, degrading to one fused pass with a plain notice on the bubble.
  Attachments also force fused: dual is text-only.
- Settings: cycle rows + source switches in Settings → [Local AI](../../06_Projects/opencode-mobile/docs/help/user/local-ai.md), persisted by
  the existing store (`mergeStoredLocalAi` normalises per field).

## Consequences

- The prefix no longer churns per turn when CAG is on, and answers can cite
  the wider indexed vault, not just touched files.
- Agentic/hybrid on the phone honestly mean prefetch until the runtime gains
  tool calling; the settings copy says so.
- Scope is strict for device evidence and absolute-path hits; relative index
  paths are repo-relative by construction and are kept (documented in
  `filterHitsByScope`).
