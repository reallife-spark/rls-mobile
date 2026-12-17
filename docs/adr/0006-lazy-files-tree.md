# ADR 0006: Lazy Files tree with per-folder daemon listing

- Status: Accepted
- Date: 2026-12-07

## Context

The Cockpit Files pane is the phone's way into a repo. It read the daemon's
bounded `/tree` snapshot, so files deeper than four levels never existed on the
device: `src/components/cockpit/FilesLeaf.tsx` was invisible even though the
pane was open in that very repo. Since `760b0ba` the tree also opened fully
collapsed, which made the pane look like a five-row stub.

A complete recursive tree is not an option on the client side: Home holds about
109,000 nodes. The daemon now exposes one level at a time
(`GET /api/repos/:id/dir?path=`, rls-ui ADR 0027), and the pane has to consume
it without losing its offline fallback, refresh and live-update behaviour.

## Decision

- **The pane keeps the tree collapsed and loads each folder on demand.** Opening
  a folder fetches that one directory; collapsing hides but caches it, so
  reopening costs nothing. This keeps the first paint small and the phone's
  request count proportional to what the reader actually opens.
- **Depth comes from the client.** `mergeDirectoryEntries(entries, parentPath,
  children)` inserts a folder's children directly after its row at
  `parent.depth + 1`, drops the stale subtree and is idempotent, so refresh and
  first load share one path. The root refresh replaces the whole list at depth 0.
- **The seam stays pure.** `buildDirUrl`, `dirListingFromPayload` and
  `mergeDirectoryEntries` live in `src/lib/cockpit/files.ts` and are covered by
  `files.test.ts`; the component only owns fetch state (loaded, loading, failed,
  truncated, expanded) and the abort/generation guard.
- **Failures are per folder.** A folder that fails shows a warning icon and
  retries on the next tap; the rest of the tree stays usable. A 404 with no JSON
  body means the daemon predates `/dir`, and the pane says the daemon needs an
  update instead of showing a generic error.
- **Refresh keeps shape.** Pull-to-refresh and the header button refetch the
  root, then every expanded path in ascending depth order. The `/ws/files`
  `repo:changed`/`tree:updated` frames for the active repo do the same after a
  300 ms debounce.
- **Links are visible.** A symlink row carries its target, and the pane prints a
  small `→ target` note at the right edge of the row, so a skills farm or a
  shared folder is recognisable without opening it. A symlinked directory still
  opens in place because the daemon reports it as a folder when the target stays
  inside the root.
- **The offline mock tree stays.** Without a daemon URL or a discovered repo id
  the pane still shows the labelled offline fallback; it is never presented as
  live.
- **`/tree` is left alone.** The desktop explorer and the Graph keep the bounded
  snapshot they already use.

## Consequences

- Every file in every served repo is reachable on the phone, including Home,
  without a giant payload or a client-side cap.
- Dotfiles, dot directories and build folders are visible on the phone, as
  requested. `.git` and `node_modules` remain hidden.
- The panes' contents now differ from the desktop explorer, which still caps at
  depth 4. Desktop parity can adopt the same endpoint later.
- Live refresh does not fire for edits inside dot directories or the old daemon
  ignore set (`.opencode`, `dist`, `vendor`, …); manual refresh covers them.

## Verification

Pure tests cover URL building, one-level parsing (object and bare-array
shapes), link-target retention, merge order and idempotency, subtree
replacement, depth adjustment and visibility after merge. `npm run check` (pure
tests, script tests, `tsc --noEmit`, version parity) passes. The device pass
opens Cockpit → Files, expands `06_Projects → opencode-mobile → src → components
→ cockpit` (or, on Home, `05_Knowledge → skills → default → code-reviewer →
references`), confirms the file opens in Studio, sees the `→ target` note on
symlink rows, pulls to refresh and confirms a new file in an expanded folder
appears after the watcher event.
