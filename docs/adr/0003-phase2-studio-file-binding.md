---
status: accepted
---

# 0003 — Phase 2 Studio file binding

## Context

[reallife-spark/home#18](https://github.com/reallife-spark/home/issues/18) tracks file-backed Studio in the mobile cockpit. This decision advances the Studio placeholder in [ADR 0002](0002-phase-one-cockpit-voice-display.md) and follows the daemon contract in [rls-ui ADR 0018](https://github.com/reallife-spark/rls-ui/blob/c5aabe4151bb10cb51d2ee123e5e0dda087306fa/docs/adr/0018-file-backed-studio.md).

## Decision

- Focusing a live file binds Studio to the configured daemon URL, resolved repo ID and repo-relative path. Changing daemon or repo clears the active binding; dirty drafts remain in memory under that same key and are lost on full app reload. Refocusing a draft checks its base version against disk before resuming autosave. The bound editor stays mounted but hidden away from Studio, retaining the before snapshot and pending review.
- Mobile checks the daemon's `/health` for `files`, then resolves the session's directory against absolute roots from `/api/repos`. The deepest configured root wins; missing or ambiguous matches leave Studio offline. Files fetches `/api/repos/{repo}/tree` with the resolved ID. Offline mock paths cannot bind live Studio.
- Studio uses `/api/files/{repo}/{path...}` for reads and writes. Writes supply the daemon's SHA-256 `baseVersion` so stale edits cannot silently overwrite the file. `/ws/files` notifications invalidate the whole repo because the watcher can keep only the last path in a burst. Errors and closes surface a Retry action; reopening rechecks the bound file even if no new event arrives.
- The OpenCode v2 `/api/event` translator forwards `filesystem.changed`. A matching explicit repo, a resolvable event directory or a uniquely scoped absolute file path can identify the bound file. A server-wide relative path with no repo context cannot be attributed to Studio; the daemon watcher can still refresh it.
- When disk content changes during a dirty edit, Studio keeps local text and shows a conflict banner with **Reload from disk** and **Keep local**. Agent diffs derive from actual before/after file content. **Accept** and **Revert** both use version-guarded writes and refuse to run while local edits are dirty.
- Unlike rls-ui's HTML renderer, mobile Studio shows inert HTML source: no WebView and no script execution. There is no new persisted settings key or locale catalog.

## Validation

Device validation is pending. The offline protocol and descriptor tests do not exercise real daemon files, live WebSocket reload, native rendering, touch input or audio. Those remain human/device gates. Office, terminal, noVNC and spatial work remain later phases.
