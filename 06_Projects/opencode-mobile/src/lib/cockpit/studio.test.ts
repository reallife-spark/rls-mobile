import { test } from "node:test"
import assert from "node:assert/strict"
import * as studio from "./studio"
import {
  decideStudioExternalChange,
  diffStudioText,
  studioChangeUrl,
  studioFileFromPayload,
  studioFileUrl,
  studioPreviewKind,
  studioTextFile,
  studioWriteResultFromPayload,
  type StudioBinding,
  type StudioChange,
} from "./studio"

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

test("a valid current file takes precedence over a malformed HTTP 409 envelope", () => {
  const current = { repo: "r", path: "a.md", content: "new", version: "v2", size: 3 }
  const conflict = { ok: false, conflict: true, current }
  const malformed = { ok: true, conflict: false, current, file: {}, error: 42 }

  assert.deepEqual(studioWriteResultFromPayload({ current }, 409), conflict)
  assert.deepEqual(studioWriteResultFromPayload(malformed, 409), conflict)
  assert.deepEqual(studioWriteResultFromPayload(malformed, 200), {
    ok: false,
    conflict: false,
    error: "daemon responded 200",
  })
})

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

test("same-file focus is a no-op; daemon/repo changes clear; transient unknown repo preserves", () => {
  const focus = studio.focusStudioFile(null, "https://first", "r", "a.md")
  assert.equal(studio.focusStudioFile(focus, "https://first", "r", "a.md"), focus)
  assert.equal(studio.studioFocusForScope(focus, "https://first", "r"), focus)
  assert.equal(studio.studioFocusForScope(focus, "https://first", "other"), null)
  assert.equal(studio.studioFocusForScope(focus, "https://second", "r"), null)
  // Transient probe failure/reconnect: keep focus bound to same daemon until repo proves different.
  assert.deepEqual(studio.studioFocusForScope(focus, "https://first", undefined), focus)
})

test("refocusing a file restores its dirty draft, independently of other files, repos and daemons", () => {
  const drafts = studio.createStudioDrafts()
  const original = drafts.restore("https://first", "r", "a.md")
  const dirty = { ...original, dirty: true, content: "unsaved text", version: "base" }
  drafts.remember("https://first", dirty)
  assert.equal(drafts.restore("https://first", "r", "b.md").content, "")
  assert.equal(drafts.restore("https://first", "other", "a.md").content, "")
  assert.equal(drafts.restore("https://second", "r", "a.md").content, "")
  assert.equal(drafts.restore("https://first", "r", "a.md"), dirty)
  drafts.remember("https://first", { ...dirty, dirty: false })
  assert.equal(drafts.restore("https://first", "r", "a.md").dirty, false)
})

test("daemon metadata resolves a nested session by its deepest root, not the directory basename", () => {
  const payload = [
    { id: "home", label: "~/home (All Repos)", cwd: "/srv/home", root: "/srv/home" },
    { id: "second", label: "Second", cwd: "/srv/other", root: "/srv/other" },
    { id: "special", label: "Nested", cwd: "/srv/home/checkout", root: "/srv/home/checkout" },
  ]
  const repos = studio.studioReposFromPayload(payload)!
  assert.ok(repos)
  assert.equal(studio.resolveStudioRepo("/srv/home/repo/subdir", repos)?.id, "home")
  assert.equal(studio.resolveStudioRepo("/srv/other/repo/subdir", repos)?.id, "second")
  assert.equal(studio.resolveStudioRepo("/srv/home/checkout/", repos)?.id, "special")
  assert.equal(studio.resolveStudioRepo("/srv/home-sibling/repo", repos), null)
  assert.equal(studio.resolveStudioRepo("/srv/home/../other", repos), null)
  assert.equal(studio.resolveStudioRepo("/srv/home/checkout", [...repos, { id: "duplicate", root: "/srv/home/checkout" }]), null)
  assert.equal(studio.resolveStudioRepo("/srv/home", [...repos, { id: "home", root: "/unrelated" }]), null)
  assert.equal(studio.studioReposFromPayload({ repos: payload }), null)
})

test("repo-level watcher invalidates even when the coalesced last path differs or is absent", () => {
  assert.equal(studio.studioWatcherInvalidates("r", '{"type":"repo:changed","repo":"r","path":"last.md"}'), true)
  assert.equal(studio.studioWatcherInvalidates("r", '{"type":"tree:updated","repo":"r"}'), true)
  assert.equal(studio.studioWatcherInvalidates("r", '{"type":"repo:changed","repo":"other","path":"a.md"}'), false)
  assert.equal(studio.studioWatcherInvalidates("r", '{"type":"unknown","repo":"r"}'), false)
})

test("watcher surfaces error and close, then refreshes on manually reopening", () => {
  const sockets: Array<{
    onopen: (() => void) | null
    onerror: (() => void) | null
    onclose: (() => void) | null
    onmessage: ((event: { data: unknown }) => void) | null
    close: () => void
  }> = []
  const calls: string[] = []
  const watcher = studio.createStudioWatcher("r", () => {
    const socket = { onopen: null, onerror: null, onclose: null, onmessage: null, close: () => { calls.push("closed") } }
    sockets.push(socket)
    return socket
  }, state => calls.push(state), () => calls.push("refresh"))
  assert.ok(watcher)
  watcher.connect()
  sockets[0].onopen?.()
  sockets[0].onmessage?.({ data: '{"type":"repo:changed","repo":"r","path":"last.md"}' })
  const staleCallback = sockets[0].onclose
  sockets[0].onerror?.()
  watcher.connect()
  staleCallback?.()
  sockets[1].onopen?.()
  sockets[1].onclose?.()
  assert.deepEqual(calls, ["connecting", "live", "refresh", "refresh", "closed", "disconnected", "connecting", "live", "refresh", "closed", "disconnected"])
  watcher.dispose()
  assert.equal(sockets[1].onclose, null)
})
