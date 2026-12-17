# Phase 2 Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the mobile cockpit's `studio` workspace from a Phase 1 placeholder into a daemon-capability-gated, file-backed text editor with safe hot-reload, guarded saves and content-derived diffs.

**Architecture:** Add a React-Native-free `studio` protocol/state module beside the existing cockpit pure seam, then a Studio view descriptor and `StudioLeaf` component that consumes the same settings, capability hook, tokens, pane chrome and OpenCode leaf as every other workspace. `FilesLeaf` focuses a repo-relative path, `CockpitView` owns the repo-scoped binding, and an in-memory agent-edit event seam distinguishes an agent change from an ordinary watcher reload. No WebView, native module, new dependency, new settings key or new locale catalog is introduced.

**Tech Stack:** React Native / Expo, TypeScript, Zustand settings store, `react-i18next`, existing Sucrase-to-CJS `node --test` pure seam, existing daemon `/capabilities`, `/api/files/{repo}/{path...}` and `/ws/files` endpoints.

**Spec:** `/tmp/opencode/voice-phase2-3-spatial-spec.md` (local copy of `reallife-spark/home#18`), especially Phase 2 user stories 1–22, Implementation Decisions, Testing Decisions and Out of Scope.

## Global Constraints

- Work in `/tmp/opencode/worktrees/rls-mobile-voice` on `feat/unified-voice-mobile`; keep all changes uncommitted.
- Do not commit, push, release, submit, or edit `reallife-spark/home#17` or `reallife-spark/home#18`.
- The Voice Contract, sanitizer fixtures, Piper capability gate, busy-to-idle speech gate, aborted/errored silence, settings keys and three locale catalogs are inherited unchanged.
- Workspace names stay `["cockpit", "studio", "vm", "desktop"]`; tablet/landscape keeps the 18/50/32 `files`/center/`opencode` split; switching workspaces replaces only the center leaf.
- Sessions, Connections, Settings and `app/session/[id].tsx` are not rewritten; the cockpit stays additive.
- Every endpoint derives from the configured `daemonUrl`; no address, token, path prefix or browser revision hash is hardcoded in app source.
- A live Studio leaf requires both a non-empty `daemonUrl` and `capabilities.files === true`; any other state is the labelled offline fallback and opens no socket or file request.
- Editable paths are limited to rls-ui's text set: `.md .markdown .mdown .txt .rst .html .htm .css .js .mjs .ts .tsx .jsx .json .yaml .yml .toml .go .py .sh .svg .xml .sql .env`; binary and Office formats are refused.
- Writes present SHA-256 `baseVersion`; HTTP 409 with a current file becomes a user-visible conflict, never an overwrite.
- Debounced local save delay is exactly `300` ms; diff display cap is exactly `6` lines.
- Accept and Revert are refused while the editor is dirty and use the same guarded write path as a local save.
- HTML files render as inert escaped source text with no WebView and no script execution; visual HTML rendering is not claimed in this phase.
- Pure tests use `scripts/test-pure.mjs` and Node's built-in test runner; no new test framework, shared runtime package or device service is introduced.
- Real microphone, speaker, tablet, phone, daemon, WOPI and device validation remain a separate human gate; offline gates never claim them.

## Review Focus

- A disk change arrives while the editor is dirty: the bound text stays untouched and a conflict banner with `Reload from disk` / `Keep local` appears — pinned by `decideStudioExternalChange` in Task 1 and conflict descriptor in Task 3.
- A local save races a newer disk version: the 409 result reports `conflict: true` with the current file and no write occurs — pinned by `studioWriteResultFromPayload` in Task 1 and the conflict branch of `studioViewDescriptor` in Task 3.
- Studio's own debounced write is echoed on `/ws/files`: the echo is ignored, not mistaken for an external edit — pinned by the echo case in `decideStudioExternalChange` in Task 1.
- A `.docx`, image or other binary/office file is focused: Studio shows an unsupported state and opens no write request — pinned by `studioTextFile` and `studioPreviewKind` in Task 1.
- An agent edit arrives while the editor is dirty: Accept and Revert stay disabled rather than destroying unsaved text — pinned by the dirty guard in `studioViewDescriptor` in Task 3.

---

### Task 1: Pure Studio protocol and state module

**Files:**
- Create: `06_Projects/opencode-mobile/src/lib/cockpit/studio.ts`
- Create: `06_Projects/opencode-mobile/src/lib/cockpit/studio.test.ts`
- Modify: `06_Projects/opencode-mobile/scripts/test-pure.mjs:10-30`

**Interfaces:**
- Consumes: nothing from React Native; mirrors rls-ui's `StudioFile`, write-result and diff contracts as literals in this repo.
- Produces:
  - `export const STUDIO_DEBOUNCE_MS = 300`
  - `export const STUDIO_DIFF_LIMIT = 6`
  - `export interface StudioFile { repo: string; path: string; content: string; version: string; size: number }`
  - `export interface StudioWriteResult { ok: boolean; conflict: boolean; file?: StudioFile; current?: StudioFile; error?: string }`
  - `export interface StudioBinding { repo: string; path: string; version: string; content: string; dirty: boolean }`
  - `export interface StudioChange { repo: string; path: string }`
  - `export type StudioChangeDecision = "ignore" | "reload" | "conflict"`
  - `export interface StudioDiffLine { kind: "add" | "remove"; text: string }`
  - `export interface StudioDiff { added: number; removed: number; summary: string; lines: StudioDiffLine[] }`
  - `export type StudioPreviewKind = "markdown" | "html-source" | "text" | "unsupported"`
  - `studioFileUrl(daemonUrl: string, repo: string, path: string): string`
  - `studioChangeUrl(daemonUrl: string): string`
  - `studioTextFile(path: string): boolean`
  - `studioPreviewKind(path: string): StudioPreviewKind`
  - `studioFileFromPayload(payload: unknown): StudioFile | null`
  - `studioWriteResultFromPayload(payload: unknown, status: number): StudioWriteResult`
  - `studioChangeFromFrame(data: string): StudioChange | null`
  - `diffStudioText(before: string, after: string, limit?: number): StudioDiff`
  - `decideStudioExternalChange(binding: StudioBinding | null, change: StudioChange, incoming: StudioFile | null): StudioChangeDecision`
  - `clearStudioBindingForRepo(binding: StudioBinding | null, repo: string): StudioBinding | null`

- [ ] **Step 1: Write failing tests for URLs and strict response parsing**

```ts
test("studioFileUrl encodes each path segment and strips trailing slashes", () => {
  assert.equal(
    studioFileUrl("http://daemon:8787///", "my repo", "docs/a b.md"),
    "http://daemon:8787/api/files/my%20repo/docs/a%20b.md",
  )
  assert.equal(studioChangeUrl("http://daemon:8787/"), "http://daemon:8787/ws/files")
})

test("studioFileFromPayload accepts only a complete file shape", () => {
  assert.deepEqual(
    studioFileFromPayload({ repo: "r", path: "a.md", content: "x", version: "v", size: 1 }),
    { repo: "r", path: "a.md", content: "x", version: "v", size: 1 },
  )
  assert.equal(studioFileFromPayload({ repo: "r", path: "a.md", content: "x", version: "v" }), null)
  assert.equal(studioFileFromPayload(null), null)
})

test("stale write payloads stay conflicts with the current file", () => {
  assert.deepEqual(
    studioWriteResultFromPayload(
      { ok: false, conflict: true, current: { repo: "r", path: "a.md", content: "new", version: "v2", size: 3 } },
      409,
    ),
    { ok: false, conflict: true, current: { repo: "r", path: "a.md", content: "new", version: "v2", size: 3 } },
  )
  assert.deepEqual(studioWriteResultFromPayload({ nonsense: true }, 500), {
    ok: false,
    conflict: false,
    error: "daemon responded 500",
  })
})
```

- [ ] **Step 2: Run the pure test to verify it fails**

Run from `06_Projects/opencode-mobile`: `npm run test:pure`
Expected: FAIL because `src/lib/cockpit/studio.ts` does not exist.

- [ ] **Step 3: Implement the pure module**

Implement every exported signature above. Use these pinned decisions:
- `studioTextFile` uses a case-insensitive lookup over the exact global-constraint extension set.
- `studioPreviewKind` returns `"markdown"` for `.md/.markdown/.mdown`, `"html-source"` for `.html/.htm`, `"text"` for other text files and `"unsupported"` otherwise.
- `studioWriteResultFromPayload` requires `ok` and `conflict` to be booleans, validates `file`/`current` through `studioFileFromPayload`, copies `error` only when it is a string, and defaults an invalid shape to `error: "daemon responded ${status}"`.
- `studioChangeFromFrame` parses JSON, accepts only `type === "repo:changed" || type === "tree:updated"` with string `repo` and `path`, and returns `null` for malformed frames.
- `decideStudioExternalChange` decides in this order: unrelated `repo`/`path` → `"ignore"`; incoming version and content both equal the binding → `"ignore"`; dirty binding → `"conflict"`; otherwise → `"reload"`.
- `diffStudioText` trims the common leading and trailing lines, reports the remaining removed lines then added lines in order, caps at `limit`, and sets `summary` to `` `+${added.length} / −${removed.length}` ``.

- [ ] **Step 4: Add tests for gating, diff and change decisions**

```ts
test("office and binary paths are refused by Studio", () => {
  assert.equal(studioTextFile("report.docx"), false)
  assert.equal(studioPreviewKind("image.png"), "unsupported")
  assert.equal(studioPreviewKind("page.html"), "html-source")
})

test("content-derived diff reports the exact changed block", () => {
  assert.deepEqual(diffStudioText("a\nb\nc\n", "a\nx\nc\n"), {
    added: 1,
    removed: 1,
    summary: "+1 / −1",
    lines: [{ kind: "remove", text: "b" }, { kind: "add", text: "x" }],
  })
})

test("external change decisions protect dirty edits and ignore echoes", () => {
  const binding: StudioBinding = { repo: "r", path: "a.md", version: "v1", content: "mine", dirty: true }
  const change: StudioChange = { repo: "r", path: "a.md" }
  assert.equal(decideStudioExternalChange(binding, change, null), "conflict")
  assert.equal(
    decideStudioExternalChange(
      { ...binding, dirty: false },
      change,
      { repo: "r", path: "a.md", content: "mine", version: "v1", size: 4 },
    ),
    "ignore",
  )
  assert.equal(
    decideStudioExternalChange(
      binding,
      change,
      { repo: "r", path: "a.md", content: "mine", version: "v1", size: 4 },
    ),
    "ignore",
  )
  assert.equal(decideStudioExternalChange({ ...binding, dirty: false }, { repo: "other", path: "a.md" }, null), "ignore")
  assert.equal(
    decideStudioExternalChange(
      { ...binding, dirty: false },
      change,
      { repo: "r", path: "a.md", content: "disk", version: "v2", size: 4 },
    ),
    "reload",
  )
})

test("repo changes clear a stale Studio binding", () => {
  const binding: StudioBinding = { repo: "old", path: "a.md", version: "v1", content: "x", dirty: false }
  assert.equal(clearStudioBindingForRepo(binding, "new"), null)
  assert.equal(clearStudioBindingForRepo(binding, "old"), binding)
})
```

- [ ] **Step 5: Run tests and register the module in the pure seam**

Add `src/lib/cockpit/studio.ts` and `src/lib/cockpit/studio.test.ts` to the `files` array in `scripts/test-pure.mjs`, then run `npm run test:pure`.
Expected: PASS with the new Studio tests included.

- [ ] **Step 6: Leave the worktree clean of commits**

Run `git diff --check` from `/tmp/opencode/worktrees/rls-mobile-voice`.
Expected: no output. Do not commit.

### Task 2: In-memory agent-edit event seam

**Files:**
- Create: `06_Projects/opencode-mobile/src/lib/cockpit/studio-events.ts`
- Create: `06_Projects/opencode-mobile/src/lib/cockpit/studio-events.test.ts`
- Modify: `06_Projects/opencode-mobile/src/stores/events.ts:348-420`
- Modify: `06_Projects/opencode-mobile/scripts/test-pure.mjs:10-30`

**Interfaces:**
- Consumes: SSE payloads already dispatched by `useEvents` in `src/stores/events.ts`; rls-ui's `filesystem.changed` payload shape `{ file: string, event: unknown }`.
- Produces:
  - `export interface StudioFileEdit { path: string }`
  - `studioFileEditFromSsePayload(payload: unknown): StudioFileEdit | null`
  - `emitStudioFileEdit(edit: StudioFileEdit): void`
  - `subscribeStudioFileEdits(handler: (edit: StudioFileEdit) => void): () => void`
  - `clearStudioFileEditHandlers(): void` for tests only

- [ ] **Step 1: Write failing tests for strict event parsing and delivery**

```ts
test("only filesystem.changed with a string file becomes a Studio edit", () => {
  assert.deepEqual(
    studioFileEditFromSsePayload({ type: "filesystem.changed", properties: { file: "docs/a.md", event: "write" } }),
    { path: "docs/a.md" },
  )
  assert.equal(studioFileEditFromSsePayload({ type: "session.status", properties: { file: "a.md" } }), null)
  assert.equal(studioFileEditFromSsePayload({ type: "filesystem.changed", properties: { file: 42 } }), null)
})

test("handlers receive emitted edits and unsubscribe cleanly", () => {
  clearStudioFileEditHandlers()
  const seen: string[] = []
  const stop = subscribeStudioFileEdits(edit => seen.push(edit.path))
  emitStudioFileEdit({ path: "a.md" })
  stop()
  emitStudioFileEdit({ path: "b.md" })
  assert.deepEqual(seen, ["a.md"])
})
```

- [ ] **Step 2: Run the pure test to verify it fails**

Run from `06_Projects/opencode-mobile`: `npm run test:pure`
Expected: FAIL because `studio-events.ts` does not exist.

- [ ] **Step 3: Implement the in-memory seam**

Create a module-local `Set` of handlers. `emitStudioFileEdit` calls each handler with a copied `{ path }`. `clearStudioFileEditHandlers` empties the set and is used only by tests. Do not persist anything and do not import React Native.

- [ ] **Step 4: Dispatch SSE filesystem events without changing voice flow**

In the `switch (type)` block in `src/stores/events.ts`, add a `case "filesystem.changed":` that calls `emitStudioFileEdit(...)` with the parsed result and `break`s. Leave `session.status`, `session.error`, busy-to-idle tracking and notification logic byte-for-byte unchanged. Import only `emitStudioFileEdit` and `studioFileEditFromSsePayload` from the new module.

- [ ] **Step 5: Run gates**

Add both new files to `scripts/test-pure.mjs`, then run `npm run test:pure` and `npm run typecheck` from `06_Projects/opencode-mobile`.
Expected: both PASS; no new persisted key and no change to speech tests.

- [ ] **Step 6: Leave the worktree clean of commits**

Run `git diff --check` from `/tmp/opencode/worktrees/rls-mobile-voice`.
Expected: no output. Do not commit.

### Task 3: Studio view descriptor and StudioLeaf component

**Files:**
- Create: `06_Projects/opencode-mobile/src/components/cockpit/studio-view.ts`
- Create: `06_Projects/opencode-mobile/src/components/cockpit/studio-view.test.ts`
- Create: `06_Projects/opencode-mobile/src/components/cockpit/StudioLeaf.tsx`
- Modify: `06_Projects/opencode-mobile/scripts/test-pure.mjs:10-30`

**Interfaces:**
- Consumes: Task 1's `StudioBinding`, `StudioFile`, `StudioWriteResult`, `StudioDiff`, `StudioPreviewKind`, `studioFileUrl`, `studioChangeUrl`, `studioFileFromPayload`, `studioWriteResultFromPayload`, `studioChangeFromFrame`, `diffStudioText`, `decideStudioExternalChange`, `STUDIO_DEBOUNCE_MS`; Task 2's `subscribeStudioFileEdits`; existing `useDaemonCapabilities`, `useSettings`, `Badge`, `PaneHeader`, `ghColors`, `typography` and Markdown component.
- Produces:
  - `export type StudioStatus = "live" | "offline" | "unsupported" | "loading"`
  - `export type StudioBanner = "none" | "conflict" | "diff"`
  - `export interface StudioPendingDiff { before: string; after: string; version: string; diff: StudioDiff }`
  - `export interface StudioViewInput { capability: boolean; binding: StudioBinding | null; conflict: StudioFile | null; pendingDiff: StudioPendingDiff | null; preview: StudioPreviewKind; saving: boolean }`
  - `export interface StudioViewDescriptor { status: StudioStatus; banner: StudioBanner; preview: StudioPreviewKind; canSave: boolean; canReload: boolean; canKeepLocal: boolean; canAccept: boolean; canRevert: boolean; diffSummary: string }`
  - `studioViewDescriptor(input: StudioViewInput): StudioViewDescriptor`
  - `export interface StudioLeafProps { repo: string; binding: StudioBinding | null; onBindingChange: (binding: StudioBinding | null) => void; testID?: string }`
  - `export function StudioLeaf(props: StudioLeafProps): JSX.Element`

- [ ] **Step 1: Write failing descriptor tests**

```ts
const base: StudioViewInput = {
  capability: true,
  binding: { repo: "r", path: "a.md", version: "v1", content: "draft", dirty: false },
  conflict: null,
  pendingDiff: null,
  preview: "markdown",
  saving: false,
}

test("offline capability disables every live action", () => {
  const d = studioViewDescriptor({ ...base, capability: false })
  assert.equal(d.status, "offline")
  assert.equal(d.canSave, false)
  assert.equal(d.canAccept, false)
  assert.equal(d.canRevert, false)
})

test("dirty editor refuses Accept and Revert", () => {
  const pending = { before: "old", after: "new", version: "v1", diff: { added: 1, removed: 0, summary: "+1 / −0", lines: [] } }
  const d = studioViewDescriptor({ ...base, pendingDiff: pending, binding: { ...base.binding!, dirty: true } })
  assert.equal(d.banner, "diff")
  assert.equal(d.canAccept, false)
  assert.equal(d.canRevert, false)
})

test("conflict supersedes a pending diff and enables both choices", () => {
  const current = { repo: "r", path: "a.md", content: "disk", version: "v2", size: 4 }
  const pending = { before: "old", after: "new", version: "v1", diff: { added: 1, removed: 1, summary: "+1 / −1", lines: [] } }
  const d = studioViewDescriptor({ ...base, conflict: current, pendingDiff: pending })
  assert.equal(d.banner, "conflict")
  assert.equal(d.canReload, true)
  assert.equal(d.canKeepLocal, true)
  assert.equal(d.diffSummary, "")
})
```

- [ ] **Step 2: Run the pure test to verify it fails**

Run from `06_Projects/opencode-mobile`: `npm run test:pure`
Expected: FAIL because `studio-view.ts` does not exist.

- [ ] **Step 3: Implement and test the descriptor rules**

Implement `studioViewDescriptor` with these exact rules:
- `status`: `"offline"` when `capability === false`; `"unsupported"` when `preview === "unsupported"`; `"loading"` when `binding === null`; else `"live"`.
- `banner`: `"conflict"` when `conflict !== null`; else `"diff"` when `pendingDiff !== null`; else `"none"`.
- `canSave`: `capability && binding !== null && binding.dirty && !saving && status === "live"`.
- `canReload` and `canKeepLocal`: `conflict !== null`.
- `canAccept` and `canRevert`: `capability && pendingDiff !== null && binding !== null && !binding.dirty && status === "live"`.
- `diffSummary`: `pendingDiff?.diff.summary ?? ""`.
Add one more test asserting `canSave === true` for a clean-capability dirty binding and `false` while `saving` is true.

- [ ] **Step 4: Register the descriptor test in the pure seam**

Add `src/components/cockpit/studio-view.ts` and `src/components/cockpit/studio-view.test.ts` to `scripts/test-pure.mjs`, then run `npm run test:pure`.
Expected: PASS.

- [ ] **Step 5: Implement `StudioLeaf.tsx`**

Use existing cockpit chrome and tokens only. Behavior:
- `live = Boolean(daemonUrl) && capabilities.files`; when `!live`, render the existing `PaneHeader` with a muted offline badge and no fetch, no socket and no write.
- On a supported binding change, `fetch(studioFileUrl(daemonUrl, repo, path))`, parse with `studioFileFromPayload`, and call `onBindingChange` with `dirty: false`. Clear the binding when `path` is not `studioTextFile(path)`; use `studioPreviewKind` for the preview branch.
- Render a `TextInput` for source text. On edit, set `dirty: true` and schedule one `setTimeout(STUDIO_DEBOUNCE_MS)` save; cancel pending timers on unmount, binding change and successful write.
- Save with `POST` to `studioFileUrl`, body `JSON.stringify({ content, baseVersion: binding.version })`; parse with `studioWriteResultFromPayload`. On `ok && file`, update binding to the returned file with `dirty: false`; on `conflict && current`, show the conflict state; otherwise show the error text.
- Subscribe to `studioChangeUrl(daemonUrl)` only when `live`. Parse frames with `studioChangeFromFrame`, filter to `change.repo === repo && change.path === binding.path`, then call `decideStudioExternalChange`. `"reload"` reads from disk; `"conflict"` keeps local text and shows the banner; `"ignore"` does nothing.
- Subscribe to Task 2's `subscribeStudioFileEdits`; when an edit matches `binding.path` and the editor is clean, read the disk file, build a `StudioPendingDiff` with `before.content`, `after.content`, `after.version` and `diffStudioText(before.content, after.content)`, then show the diff banner. Dirty editors ignore the event and show the `cockpit.studio.diffRefused` note once.
- Accept writes `pendingDiff.after`, and Revert writes `pendingDiff.before`, with `baseVersion: pendingDiff.version` through the same guarded write path; both clear the diff only after `ok`.
- Preview branches: Markdown uses `src/components/markdown/Markdown.tsx`; `.html/.htm` renders inert raw source text with the `html-source` preview badge and no WebView; other text renders in a `Text` view; unsupported shows an explicit unsupported badge.
- Render conflict and diff banners from `studioViewDescriptor`, with `Reload from disk`, `Keep local`, `Accept` and `Revert` buttons wired to the descriptor's `can*` flags.

- [ ] **Step 6: Run gates**

Run `npm run test:pure` and `npm run typecheck` from `06_Projects/opencode-mobile`.
Expected: both PASS; no WebView dependency or native module added.

- [ ] **Step 7: Leave the worktree clean of commits**

Run `git diff --check` from `/tmp/opencode/worktrees/rls-mobile-voice`.
Expected: no output. Do not commit.

### Task 4: Cockpit wiring, locale keys, ADR and phase gate

**Files:**
- Modify: `06_Projects/opencode-mobile/src/components/cockpit/FilesLeaf.tsx:9-62`
- Modify: `06_Projects/opencode-mobile/src/components/cockpit/CockpitView.tsx:25-176`
- Modify: `06_Projects/opencode-mobile/src/components/cockpit/WorkspaceLeaf.tsx:9-36`
- Modify: `06_Projects/opencode-mobile/src/lib/i18n/cockpit-keys.test.ts:7-53`
- Modify: `06_Projects/opencode-mobile/src/lib/i18n/en.json`, `ru.json`, `zh-Hans.json` under `cockpit.studio`
- Create: `docs/adr/0003-phase2-studio-file-binding.md`
- Modify: `05_Knowledge/cockpit-voice-display.md:14-21`

**Interfaces:**
- Consumes: Task 1's `StudioBinding` and `clearStudioBindingForRepo`; Task 3's `StudioLeafProps`.
- Produces: `FilesLeafProps.onFileFocus?: (path: string) => void`; `WorkspaceLeafProps.studioBinding?: StudioBinding | null`; `WorkspaceLeafProps.onStudioBindingChange?: (binding: StudioBinding | null) => void`.

- [ ] **Step 1: Add failing locale-key assertions**

Add these paths to `REQUIRED_KEYS` in `cockpit-keys.test.ts`:

```ts
"cockpit.studio.empty",
"cockpit.studio.offline",
"cockpit.studio.unsupported",
"cockpit.studio.loading",
"cockpit.studio.live",
"cockpit.studio.dirty",
"cockpit.studio.saving",
"cockpit.studio.conflictTitle",
"cockpit.studio.conflictMessage",
"cockpit.studio.reloadFromDisk",
"cockpit.studio.keepLocal",
"cockpit.studio.diffTitle",
"cockpit.studio.diffAccept",
"cockpit.studio.diffRevert",
"cockpit.studio.diffRefused",
"cockpit.studio.previewMarkdown",
"cockpit.studio.previewHtmlSource",
"cockpit.studio.previewSource",
```

Run `npm run test:pure`.
Expected: FAIL for all three catalogs because the keys are missing.

- [ ] **Step 2: Add the strings to all three existing catalogs**

Add non-empty strings under `cockpit.studio` in `en.json`, `ru.json` and `zh-Hans.json`. English copy is: `empty: "Focus a file in Files to bind Studio"`, `offline: "offline · daemon files capability required"`, `unsupported: "Unsupported file type for Studio"`, `loading: "Loading file…"`, `live: "live · daemon files"`, `dirty: "unsaved edits"`, `saving: "saving…"`, `conflictTitle: "File changed on disk"`, `conflictMessage: "Your local edits were kept. Choose which version to use."`, `reloadFromDisk: "Reload from disk"`, `keepLocal: "Keep local"`, `diffTitle: "Agent change"`, `diffAccept: "Accept"`, `diffRevert: "Revert"`, `diffRefused: "Save or discard your edits before reviewing a diff"`, `previewMarkdown: "Markdown preview"`, `previewHtmlSource: "HTML source · scripts not executed"`, `previewSource: "Source preview"`. Provide equivalent Russian and Simplified Chinese strings without adding a catalog or changing other namespaces. Update `cockpit.workspace.phaseNotice` in each catalog to say Studio is file-backed in Phase 2 while the other leaves remain later phases.

- [ ] **Step 3: Wire file focus and repo-scoped binding**

In `FilesLeaf.tsx`, add the `onFileFocus` prop and wrap file rows (not directories) in `TouchableOpacity` with `onPress={() => onFileFocus?.(item.name)}`; keep the existing badges, tokens and daemon probe unchanged.

In `CockpitView.tsx`, add `const [studioBinding, setStudioBinding] = useState<StudioBinding | null>(null)`. Add an effect on `repo` that calls `setStudioBinding((current) => clearStudioBindingForRepo(current, repo || "home"))`. Pass `onFileFocus={(path) => setStudioBinding({ repo: repo || "home", path, version: "", content: "", dirty: false })}` to `filesLeaf`, and pass `studioBinding` plus `onStudioBindingChange={setStudioBinding}` into `workspaceLeaf`.

In `WorkspaceLeaf.tsx`, accept the two new props. When `workspace === "studio"`, render `<StudioLeaf repo={repo || "home"} binding={studioBinding ?? null} onBindingChange={onStudioBindingChange ?? (() => {})} testID="studio-leaf" />`; keep the other workspaces' Phase 1 notices unchanged.

- [ ] **Step 4: Document the phase decision**

Create `docs/adr/0003-phase2-studio-file-binding.md` with status `accepted`, linking `reallife-spark/home#18` and rls-ui ADR 0018. Record: capability-gated `/api/files` and `/ws/files`, SHA-256 `baseVersion`, dirty-edit conflict banner, content-derived diff with dirty Accept/Revert refusal, inert HTML source preview with no WebView, no new settings key or catalog, and device validation pending. Update `05_Knowledge/cockpit-voice-display.md` so its "Not claimed" section says Studio is Phase 2 code-complete while Office, terminal, noVNC and spatial work remain later phases.

- [ ] **Step 5: Run the phase gate**

Run from `06_Projects/opencode-mobile`:
- `npm test` — expected PASS, including the new Studio pure tests and the existing 67 non-pure checks.
- `npm run typecheck` — expected exit 0.
- `npm run check:versions` — expected `0.4.27 (54)`.

Run from `/tmp/opencode/worktrees/rls-ui-voice`:
- `npm run check` — expected PASS using the unchanged reference gates (last known 152 unit + 53 smoke).
- `npm run smoke:voice` — expected PASS with 5 checks.

Run from `/mnt/knowledge/home`:
- `bin/home fitness` — expected only the two known worktree false positives (`~/.agents/skills` symlink target and missing `sparknet-pause.json`).

Run `git diff --check` in `rls-mobile`, `rls-ui` and Home worktrees.
Expected: no output in every repo. Do not commit, push, release or edit a tracker issue.

- [ ] **Step 6: Report honestly**

Record the exact gate outputs and state that real daemon files, live WebSocket reload, device rendering, touch input and audio validation remain pending human/device steps. Do not label the offline descriptor pass as device validation.
