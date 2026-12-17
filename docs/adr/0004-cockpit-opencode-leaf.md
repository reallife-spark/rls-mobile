# ADR 0004: Cockpit OpenCode leaf — full session surface, library, review overlay and capability-gated actions

- Status: Accepted
- Date: 2026-11-30
- Superseded in part by: ADR 0005 (Sessions tab and graph placement)
- Implements: wayfinder map `reallife-spark/home#44`, ticket `reallife-spark/home#52`
- Research: `reallife-spark/home#51`, `05_Knowledge/opencode-mobile-patterns.md`
- Invariants: ADR 0002 (Phase 1 cockpit voice/display), ADR 0003 (Phase 2 Studio file binding), imported app MIT provenance

## Context

The cockpit's right pane already renders the shared `OpenCodePane` — the same component as the session route — with streaming, tool cards, diffs, permission and question prompts, model/variant pickers, attachments, slash commands, subagent/reasoning sections, session info, revert/edit and voice output. The official OpenCode Mobile app's public UX adds a chat library grouped by server/project, a change chip with a review overlay, fork, todo summary and auto-routing.

The gap is navigation and review, not the transcript. The cockpit must keep its existing tab shell and the Sessions/Connections/Settings/Gitea routes.

## Decision

- `OpenCodePane` remains the **single** session surface for both the session route and the cockpit leaf. Do not fork it or build a second transcript.
- Add a **compact session/library switcher** in the leaf header, grouped by connection and project, reusing the existing sessions store. The full library remains the Sessions tab.
- Add a **change chip** above the composer that opens a bottom-sheet review overlay. Reuse `DiffView` and `diff-compute`. Group Turn/Uncommitted/Branch only where the server exposes the data; otherwise show the per-tool diffs with an explicit limitation label.
- Keep the existing revert/edit flow. Add **fork** only when the SDK and server expose it; hide the action when it does not.
- Keep the existing **tool-card todo rendering**. Add a summary chip only if the server exposes a stable todo list; do not derive a separate todo state from tool parts.
- Keep the cockpit shell: phone pane switcher, tablet 18/50/32, and the existing Sessions/Connections/Settings/Gitea tabs. No new coding tab and no full-screen replacement.
- **Session continuity:** switching workspaces keeps the leaf's session until the user changes it. A repo switch re-scopes only when the user picks a session in that repo; no silent re-scope. The header shows the active connection, project and session.
- Do **not** add terminal, worktrees, extensions, auto model routing or notifications to the cockpit leaf in this effort. Terminal/desktop leaves remain the separate Phase 3 work in `reallife-spark/rls-mobile#13`; extensions/auto-routing/notifications stay out of scope.
- Acceptance at the existing seam: pure tests for library grouping, review-overlay open/close/empty state, fork visibility and the todo fallback; typecheck and version parity. No native rendering or device validation claim.

## Consequences

- No new tab shell and no second session store. The library reuses `useSessions`; the review overlay reuses the diff renderer.
- The leaf gains a change chip and a compact library control; the transcript components stay as they are.
- Fork visibility is capability-gated, so the UI never shows a dead action.
- Hardware rendering, keyboard/IME behavior and real-device touch remain a separate human step.
- The official app stays a pattern reference; no closed-source code or assets are copied.
