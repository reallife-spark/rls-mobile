# Phase 2 Studio Release Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden the merged Phase 2 Studio release residuals by scoping SSE attribution to the bound file, routing nested repository files to their deepest owning repo, and retrying failed daemon capability/repository probes without a Cockpit remount.

**Architecture:** Keep all work inside `rls-mobile`. Add three small in-memory seams: a pure tree-path focus resolver in the Studio protocol helpers, a scoped SSE resolver/registry beside the existing Studio SSE bridge, and a pure daemon probe state machine. The Cockpit surface consumes those seams and keeps the existing React Native component tree, Sessions, Connections, Settings, Piper gate and protocol contract unchanged.

**Tech Stack:** React Native / Expo client in `06_Projects/opencode-mobile`, TypeScript, existing Node `test-pure.mjs` harness with Sucrase, Zustand stores, HTTP/SSE and WebSocket protocol helpers.

**Spec:** `https://github.com/reallife-spark/rls-mobile/issues/1`

## Global Constraints

- Owning repo is `rls-mobile`; do not change `rls-ui`, `whisper`, Home, Home issue #17 or Home issue #18.
- Preserve Phase 1 voice lifecycle, Piper capability gate, sanitizer parity and busy→idle speech rules.
- Keep the Cockpit additive; Sessions, Connections and Settings stay unchanged; phone and external-display modes keep the same UI/menu graph.
- Keep `300` ms Studio debounce, `6`-line diff cap, SHA-256 `baseVersion`, HTTP `409` conflict handling and dirty Accept/Revert refusal.
- Keep HTML preview inert as source; no WebView, script execution, new dependency, new persisted settings key or new locale catalog entry.
- No real daemon, live SSE stream, live WebSocket, native rendering, touch, audio, tablet, phone, S24/XREAL or Nebula/NRSDK validation is part of this work.
- Do not commit unless explicitly requested; do not create a PR, remote feature branch or `main` push.
- Required gates from `06_Projects/opencode-mobile`: full `npm test`, `npm run typecheck`, `npm run check:versions` and `git diff --check` from the repo root.

## Review Focus

- Unset daemon URL: no probe is started, no timer is armed and Files/Studio stay in their labelled offline state — pinned in Task 3 by the initial-state test.
- Ambiguous or duplicate configured roots: neither focus routing nor SSE attribution chooses an arbitrary repository — pinned in Task 1 by the duplicate-root assertion and in Task 2 by the nested-root attribution assertion.
- Dirty draft plus an attributable agent event: the conflict path wins, no Accept/Revert diff is offered and no local text is overwritten — pinned in Task 2 by the dirty-binding case added to the existing Studio view descriptor suite.
- Stale probe result after a daemon URL change: an older generation or URL cannot overwrite the newer Connection's discovery state — pinned in Task 3 by the stale-result test.
- Explicit `repo`, `directory` and absolute-path events remain attributable exactly as before while only the verified bare relative event gains scoped attribution — pinned in Task 2 by the preserved-attribution test.

---

### Task 1: Resolve focused tree paths by deepest owning repo

**Files:**
- Modify: `06_Projects/opencode-mobile/src/lib/cockpit/studio.ts`
- Test: `06_Projects/opencode-mobile/src/lib/cockpit/studio.test.ts`

**Interfaces:**
- Consumes: `StudioRepo`, `StudioFocus`, `resolveStudioRepo`, `studioAbsolutePath`, `studioRelativePath` from the same module.
- Produces: `studioFocusFromTreePath(daemonUrl: string, treeRepo: StudioRepo | undefined, path: string, repos: readonly StudioRepo[]): StudioFocus | null`. It returns a focus whose repo is the deepest configured root owning the absolute path and whose path is relative to that root; invalid, ambiguous or unknown roots return `null`.

- [ ] **Step 1: Add the failing nested-root focus test**

Append a test to `studio.test.ts` named `"tree focus binds a nested file to its deepest configured root"`. Assert:
- `studio.studioFocusFromTreePath("https://d", repos.find(repo => repo.id === "home"), "checkout/a.md", repos)` equals `{ daemonUrl: "https://d", repo: "nested", path: "a.md" }` for roots `home: /srv/home`, `nested: /srv/home/checkout`, `other: /srv/other`.
- The same call with `treeRepo` for `nested` and path `"a.md"` returns the same focus.
- A non-nested path `"repo/b.md"` through `home` returns `{ daemonUrl: "https://d", repo: "home", path: "repo/b.md" }`.
- An `undefined` `treeRepo`, `"../a.md"` and a duplicate `nested` root each return `null`.

- [ ] **Step 2: Run the suite and confirm the missing helper fails**

Run from `06_Projects/opencode-mobile`: `npm test`
Expected: FAIL with `studio.studioFocusFromTreePath is not a function`.

- [ ] **Step 3: Implement the helper**

In `studio.ts`, add `studioFocusFromTreePath` with the exact signature above. Validate `path` with `studioRelativePath`, require a unique valid `treeRepo`, join its root with `path`, pass the absolute path through `resolveStudioRepo`, convert the owned absolute path back to a validated repo-relative path, and return null on any failure. Do not change existing focus, draft or watcher helpers.

- [ ] **Step 4: Run the full pure suite**

Run: `npm test`
Expected: PASS, including all prior Studio tests.

- [ ] **Step 5: Verify types and whitespace**

Run: `npm run typecheck && git -C /mnt/knowledge/rls-mobile diff --check`
Expected: both exit `0`. Do not commit.

### Task 2: Scope SSE attribution to the bound Studio file

**Files:**
- Modify: `06_Projects/opencode-mobile/src/lib/cockpit/studio-events.ts`
- Modify: `06_Projects/opencode-mobile/src/lib/cockpit/studio-events.test.ts`
- Modify: `06_Projects/opencode-mobile/src/components/cockpit/StudioLeaf.tsx`
- Modify: `06_Projects/opencode-mobile/src/components/cockpit/studio-view.test.ts`

**Interfaces:**
- Consumes: `StudioRepo`, `studioAbsolutePath`, `resolveStudioRepo` from Task 1's module; `StudioFileEdit` and the existing raw parser/subscriber registry in `studio-events.ts`.
- Produces: `StudioBindingScope = { daemonUrl: string; repo: string; path: string; repos: readonly StudioRepo[] }`, `setStudioBindingScope(scope: StudioBindingScope | null): void`, `clearStudioBindingScope(): void`, and `studioScopedFileEditFromSsePayload(payload: unknown, scope?: StudioBindingScope | null): StudioFileEdit | null` with no explicit scope defaulting to the current registry. `dispatchStudioFileEdit(payload)` keeps its signature and uses the scoped resolver.

- [ ] **Step 1: Add failing scoped-attribution tests**

In `studio-events.test.ts`:
- Keep the existing raw-parser test unchanged; it must still return `{ path: "docs/a.md" }` with no bound scope.
- Add `"the verified relative event is attributed only to the current bound scope"`: with `clearStudioBindingScope()` first, the verified translated event `{ type: "filesystem.changed", properties: { file: "docs/a.md", event: "write" } }` produces no edit through `dispatchStudioFileEdit`; with a scope bound to repo `r`, path `docs/a.md` and a single root `/srv/r`, the same event emits `{ repo: "r", path: "docs/a.md" }`; a different path emits nothing.
- Add `"a bare relative event is not attributed through a parent root"`: bind scope repo `home`, path `nested/a.md`, roots `home: /srv/home` and `nested: /srv/home/nested`; the relative `nested/a.md` event emits nothing because the deepest root owns it.
- Add `"explicit repo, directory and absolute events keep their attribution"`: assert `studioScopedFileEditFromSsePayload` returns the input edit unchanged when `repo` or `directory` is present, and that a valid absolute path is unchanged.
- Ensure every test cleanup calls `clearStudioFileEditHandlers()` and `clearStudioBindingScope()`.

- [ ] **Step 2: Add the failing dirty-draft assertion**

In `studio-view.test.ts`, add to the existing dirty-binding test an assertion that an attributable `filesystem.changed` with a new disk version still yields a conflict decision through the existing view descriptor path and leaves `canAccept` and `canRevert` false. Do not add a new view state.

- [ ] **Step 3: Run the focused tests and confirm they fail**

Run: `npm test`
Expected: FAIL with missing `clearStudioBindingScope`, `studioScopedFileEditFromSsePayload` and the new dirty assertion not met.

- [ ] **Step 4: Implement the scoped resolver and registry**

In `studio-events.ts`:
- Add the module-level scope registry and the three exported functions with the signatures above.
- Keep `studioFileEditFromSsePayload` as the unscoped raw parser.
- Implement `studioScopedFileEditFromSsePayload` by parsing raw data, returning explicit `repo`/`directory`/absolute edits unchanged, and resolving a bare relative path only when it equals the bound path and `resolveStudioRepo` of the joined root path returns exactly the bound repo.
- Change `dispatchStudioFileEdit` to use the scoped parser with the current registry.

- [ ] **Step 5: Register the live Studio binding**

In `StudioLeaf.tsx`, import `setStudioBindingScope` and `clearStudioBindingScope`. In `BoundStudio`, add a lifecycle effect keyed by `daemonUrl`, `repo`, `path` and `repos` that calls `setStudioBindingScope({ daemonUrl, repo, path, repos })` and clears it on cleanup. Do not change the existing editor, watcher, write or diff effects.

- [ ] **Step 6: Run the full gate set**

Run: `npm test && npm run typecheck && npm run check:versions && git -C /mnt/knowledge/rls-mobile diff --check`
Expected: all exit `0`; existing voice status byte assertions remain unchanged. Do not commit.

### Task 3: Add the bounded daemon probe state machine

**Files:**
- Create: `06_Projects/opencode-mobile/src/lib/cockpit/daemon-probe.ts`
- Create: `06_Projects/opencode-mobile/src/lib/cockpit/daemon-probe.test.ts`
- Modify: `06_Projects/opencode-mobile/scripts/test-pure.mjs`

**Interfaces:**
- Consumes: `StudioRepo` from the Studio protocol helpers.
- Produces: `DaemonProbePhase = "idle" | "probing" | "live" | "retrying"`, `DaemonProbeState = { daemonUrl: string; phase: DaemonProbePhase; generation: number; attempt: number; repos: readonly StudioRepo[] }`, `DaemonProbeTrigger = "initial" | "retry" | "foreground" | "reconnect"`, `DaemonProbeResult = { ok: true; repos: readonly StudioRepo[] } | { ok: false }`, `initialDaemonProbeState(daemonUrl?: string): DaemonProbeState`, `daemonProbeBackoffMs(attempt: number): number`, `beginDaemonProbe(state: DaemonProbeState, daemonUrl: string, trigger: DaemonProbeTrigger): DaemonProbeState`, and `completeDaemonProbe(state: DaemonProbeState, generation: number, daemonUrl: string, result: DaemonProbeResult): DaemonProbeState`.

Semantics: an empty `daemonUrl` stays `idle`; `begin` no-ops while already `probing` or while `live` for non-initial triggers, otherwise returns `probing` with `generation + 1`; `complete` ignores generation or URL mismatches, maps success to `live` with `attempt: 0`, and maps failure to `retrying` with `attempt + 1`; backoff delays are `1000`, `4000`, then capped at `15000` ms.

- [ ] **Step 1: Add the new module to the pure harness**

In `scripts/test-pure.mjs`, add `src/lib/cockpit/daemon-probe.ts` and `src/lib/cockpit/daemon-probe.test.ts` next to the existing daemon entries in the `files` array.

- [ ] **Step 2: Write failing state-machine tests**

In `daemon-probe.test.ts`, add:
- `"an unset daemon URL never probes"`: initial state is `idle` with generation `0`; `beginDaemonProbe(state, "", "initial")` returns the same state.
- `"success publishes repos and stops retrying"`: after initial begin and success with one repo, phase is `live`, `attempt` is `0`, repos are present, and a foreground trigger is a no-op.
- `"failure retries with bounded deterministic backoff"`: first failure gives `retrying`, `attempt: 1`, `daemonProbeBackoffMs(1) === 1000`; second gives `4000`; third and later give `15000`; a retry trigger from `retrying` returns `probing` with the same attempt count and an incremented generation.
- `"stale or wrong-URL results cannot settle a probe"`: completing an old generation or a different URL returns the current state unchanged.
- `"changing the daemon URL resets discovery state"`: `beginDaemonProbe` with a new URL resets generation to `1`, attempt to `0`, repos to empty and phase to `probing`.

- [ ] **Step 3: Run the new test and confirm it fails**

Run from `06_Projects/opencode-mobile`:
`npm test`
Expected: FAIL because `daemon-probe.ts` does not exist or exports are missing.

- [ ] **Step 4: Implement the state machine**

Create `daemon-probe.ts` with the exact exports and semantics above. Keep it pure: no timers, fetch, React or settings imports. Do not modify `daemon.ts` capability parsing.

- [ ] **Step 5: Run the full gate set**

Run: `npm test && npm run typecheck && npm run check:versions && git -C /mnt/knowledge/rls-mobile diff --check`
Expected: all exit `0`. Do not commit.

### Task 4: Wire retryable discovery and nested focus into the Cockpit

**Files:**
- Modify: `06_Projects/opencode-mobile/src/components/cockpit/CockpitView.tsx`
- Modify: `06_Projects/opencode-mobile/src/components/cockpit/FilesLeaf.tsx`

**Interfaces:**
- Consumes: `studioFocusFromTreePath` from Task 1; `DaemonProbeState`, `initialDaemonProbeState`, `beginDaemonProbe`, `completeDaemonProbe`, `daemonProbeBackoffMs` from Task 3; existing `capabilitiesUrl`, `capabilitiesFromPayload`, `studioReposUrl`, `studioReposFromPayload`, `resolveStudioRepo`, `focusStudioFile`, `useEvents`, `AppState` and `FilesLeaf`.
- Produces: no new public module API. Cockpit-owned probe state and a retry callback passed into `FilesLeaf`; repositories come only from a successful probe matching the current `daemonUrl`.

- [ ] **Step 1: Replace the one-shot registry effect with the probe state machine**

In `CockpitView.tsx`, replace the `registry` state and its `/health` → `/api/repos` effect with `DaemonProbeState` state plus a ref holding the current state. Keep the same fetch order and parsers. Implement a `runProbe(trigger)` callback that clears any pending retry timer, calls `beginDaemonProbe`, aborts an in-flight request on cleanup, captures the generation, validates `/health` with `capabilitiesFromPayload` and `/api/repos` with `studioReposFromPayload`, calls `completeDaemonProbe`, and arms `daemonProbeBackoffMs(state.attempt)` only when the settled state is `retrying`.

- [ ] **Step 2: Add the retry triggers**

Add effects that call `runProbe`:
- on `daemonUrl` change with `"initial"`;
- when `appState === "active"` with `"foreground"`;
- when `useEvents((s) => s.reconnectAttempts)` changes to a positive value with `"reconnect"`.
Rely on `beginDaemonProbe` no-op rules to avoid duplicate probes while already probing or live. Clear the timer and abort the controller on unmount or URL change.

- [ ] **Step 3: Derive live repo from probe state**

Replace `const repos = registry?.daemonUrl === daemonUrl ? registry.repos : noRepos` with the probe state equivalent: repositories are used only when `probe.phase === "live"` and `probe.daemonUrl === daemonUrl`. Keep `liveRepo`, `focus`, `studioFocusForScope` and `studioPaneDescriptor` behavior unchanged.

- [ ] **Step 4: Route focused files through the nested-root helper**

In the `FilesLeaf` `onFileFocus` callback, compute `treeRepo` from `repos` and `liveRepo`, call `studioFocusFromTreePath(daemonUrl, treeRepo, path, repos)`, and call `focusStudioFile` only when a focus is returned. Do not move draft keys across repo identities.

- [ ] **Step 5: Add the explicit retry affordance**

Extend `FilesLeafProps` with `retryProbe?: () => void` and `probeRetrying?: boolean`. When `probeRetrying` is true, render a `TouchableOpacity` wrapping a `Badge` labelled with the existing `common.retry` key in the `PaneHeader` `right` slot, alongside the existing offline/daemon badge. Pass `probeRetrying={probe.phase === "retrying"}` and `retryProbe={() => runProbe("retry")}` from `CockpitView`. Add no new top-level tab, setting or catalog entry.

- [ ] **Step 6: Run the full gate set**

Run: `npm test && npm run typecheck && npm run check:versions && git -C /mnt/knowledge/rls-mobile diff --check`
Expected: all exit `0`; the component tree still renders Files, Workspace and OpenCode panes in both layouts. Do not commit.

### Task 5: Record the decision and close out

**Files:**
- Modify: `docs/adr/0003-phase2-studio-file-binding.md` relative to `/mnt/knowledge/rls-mobile`.
- Modify: `00_System/log.md`
- Modify: `02_Daily/2026-11-27.md`

**Interfaces:**
- Consumes: the implemented behavior from Tasks 1–4 and issue `reallife-spark/rls-mobile#1`.
- Produces: updated repo-owned ADR and session evidence; no Home pointer change.

- [ ] **Step 1: Update the ADR decision bullets**

In `docs/adr/0003-phase2-studio-file-binding.md`, extend the existing bullets to record: scoped attribution of the verified bare relative SSE event to the live Studio binding only, deepest-root focus routing for tree paths, and bounded retryable `/health` plus `/api/repos` discovery. State explicitly that unscoped relative events remain unattributed, drafts do not migrate across repo identities, the Piper gate is unchanged and no device validation is claimed.

- [ ] **Step 2: Append session evidence**

Append one line to `00_System/log.md` and a short section to `02_Daily/2026-11-27.md` describing the hardening work, the issue link and the gates run. Do not edit Home files or issues #17/#18.

- [ ] **Step 3: Run final gates from the owning repo**

Run from `/mnt/knowledge/rls-mobile/06_Projects/opencode-mobile`:
`npm test && npm run typecheck && npm run check:versions`
Then run from `/mnt/knowledge/rls-mobile`:
`git diff --check && git status -sb`
Expected: all tests and checks pass; status shows only the intended working-tree changes. Do not commit, push or open a PR.
