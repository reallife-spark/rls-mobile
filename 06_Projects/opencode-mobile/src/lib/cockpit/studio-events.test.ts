import { test } from "node:test"
import assert from "node:assert/strict"
import { SSEParser } from "../sse"
import { V2EventTranslator } from "../v2-shape"
import { cockpitLayout, selectPane } from "../../components/cockpit/cockpit-layout"
import * as view from "../../components/cockpit/studio-view"
import * as studioEvents from "./studio-events"
import {
  clearStudioFileEditHandlers,
  emitStudioFileEdit,
  studioFileEditFromSsePayload,
  subscribeStudioFileEdits,
} from "./studio-events"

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

test("raw /api/event data reaches Studio with repo context; voice status bytes are unchanged", () => {
  const parser = new SSEParser()
  const translator = new V2EventTranslator()
  const frames = parser.push([
    'data: {"type":"session.execution.started","data":{"sessionID":"s"}}',
    'data: {"type":"filesystem.changed","data":{"file":"docs/a.md","repo":"r","event":"write"}}',
    'data: {"type":"session.execution.succeeded","data":{"sessionID":"s"}}',
  ].join("\n\n") + "\n\n")
  const events = frames.flatMap(frame => translator.translate(JSON.parse(frame)))
  assert.deepEqual(events.map(event => event.type), ["session.status", "filesystem.changed", "session.status"])
  assert.equal(JSON.stringify(events[0]), '{"type":"session.status","properties":{"sessionID":"s","status":{"type":"busy"}}}')
  assert.equal(JSON.stringify(events[2]), '{"type":"session.status","properties":{"sessionID":"s","status":{"type":"idle"}}}')

  const edits: unknown[] = []
  const stop = subscribeStudioFileEdits(edit => edits.push(edit))
  try {
    studioEvents.dispatchStudioFileEdit(events[1])
    assert.deepEqual(edits, [{ repo: "r", path: "docs/a.md" }])
  } finally {
    stop()
  }
})

test("verified reference: bare relative filesystem.changed can be attributed to bound Studio scope when unambiguous", () => {
  clearStudioFileEditHandlers()
  const target = { repo: "r", path: "docs/a.md" }
  const repos = [{ id: "r", root: "/root/r" }, { id: "other", root: "/root/other" }]
  const parser = new SSEParser()
  const translator = new V2EventTranslator()
  const frames = parser.push('data: {"type":"filesystem.changed","data":{"file":"docs/a.md","event":"write"}}\n\n')
  const events = frames.flatMap(frame => translator.translate(JSON.parse(frame)))
  assert.equal(events.length, 1)
  const edit = studioEvents.studioFileEditFromSsePayload(events[0])
  assert.deepEqual(edit, { path: "docs/a.md" })
  // Unscoped bare relative event has no repo identity - must not guess.
  assert.equal(studioEvents.studioEditMatches(edit!, target, repos), false)
  // Scoped to bound Studio file: resolves unambiguously to bound repo root.
  assert.equal(studioEvents.studioEditMatches(edit!, target, repos, target), true)
})

test("Studio → OpenCode → agent edit → Studio retains a reviewable diff", () => {
  const layout = cockpitLayout({ width: 400, height: 800 })
  const binding = { repo: "r", path: "a.md", version: "old", content: "before", dirty: false }
  const disk = { ...binding, version: "new", content: "after", size: 5 }
  const repos = [{ id: "r", root: "/root/r" }, { id: "other", root: "/root/other" }]
  const inStudio = selectPane(layout, "workspace")
  const inChat = selectPane(inStudio, "opencode")
  assert.deepEqual(view.studioPaneDescriptor(inStudio, "studio", true), { mounted: true, visible: true })
  assert.deepEqual(view.studioPaneDescriptor(inChat, "studio", true), { mounted: true, visible: false })
  assert.deepEqual(view.studioPaneDescriptor(inChat, "studio", false), { mounted: false, visible: false })
  const pending: view.StudioPendingDiff[] = []
  const unsubscribe = subscribeStudioFileEdits(edit => {
    if (!studioEvents.studioEditMatches(edit, binding, repos, binding)) return
    // The watcher already loaded the new bytes while Studio was hidden.
    const diff = view.studioAgentDiff({ ...binding, ...disk }, disk, pending.at(-1) ?? null,
      { before: binding.content, version: disk.version })
    if (diff && !pending.some(p => p.version === diff.version && p.after === diff.after)) pending.push(diff)
  })
  try {
    const translator = new V2EventTranslator()
    for (const data of [
      { file: "a.md" }, // bare relative - attributable via bound scope
      { file: "a.md", directory: "/root/other" },
      { file: "/root/r/a.md", repo: "other" },
      { file: "a.md", repo: "other" },
      { file: "a.md", directory: "/root/r" },
    ]) {
      for (const event of translator.translate({ type: "filesystem.changed", data })) {
        studioEvents.dispatchStudioFileEdit(event)
      }
    }
    assert.equal(pending.length, 1) // same-version deduped
    assert.deepEqual(pending[0].diff.lines, [{ kind: "remove", text: "before" }, { kind: "add", text: "after" }])
    assert.deepEqual(view.studioPaneDescriptor(selectPane(inChat, "workspace"), "studio", true), { mounted: true, visible: true })
    const review = view.studioViewDescriptor({ capability: true, binding, conflict: null, pendingDiff: pending[0], preview: "markdown", saving: false })
    assert.equal(review.banner, "diff")
    assert.equal(review.canAccept && review.canRevert, true)
  } finally {
    unsubscribe()
  }
})

test("bound scope mismatch or missing bound file is ignored for bare relative events", () => {
  const repos = [{ id: "r", root: "/root/r" }]
  const target = { repo: "r", path: "docs/a.md" }
  const edit = { path: "docs/a.md" }
  assert.equal(studioEvents.studioEditMatches(edit, target, repos, { repo: "r", path: "other.md" }), false)
  assert.equal(studioEvents.studioEditMatches(edit, target, repos, { repo: "other", path: "docs/a.md" }), false)
  assert.equal(studioEvents.studioEditMatches(edit, target, repos, null), false)
})

test("absolute file paths can identify a repo without trusting the active session", () => {
  const target = { repo: "r", path: "docs/a.md" }
  const repos = [{ id: "r", root: "/root/r" }, { id: "other", root: "/root/other" }]
  assert.equal(studioEvents.studioEditMatches({ path: "/root/r/docs/a.md" }, target, repos), true)
  assert.equal(studioEvents.studioEditMatches({ path: "/root/other/docs/a.md" }, target, repos), false)
  assert.equal(studioEvents.studioEditMatches({ path: "../docs/a.md", repo: "r" }, target, repos), false)
  assert.equal(studioEvents.studioEditMatches({ path: "a.md", directory: "/root/r/docs" }, target, repos), true)
})

test("bare relative event is ignored when no Studio file is bound or when ambiguous", () => {
  const target = { repo: "r", path: "docs/a.md" }
  const repos = [{ id: "r", root: "/root/r" }, { id: "other", root: "/root/other" }]
  const edit = { path: "docs/a.md" }
  assert.equal(studioEvents.studioEditMatches(edit, target, repos), false)
  assert.equal(studioEvents.studioEditMatches(edit, target, repos, undefined), false)
  assert.equal(studioEvents.studioEditMatches(edit, target, repos, target), true) // bound scope resolves to bound repo
  const single = [{ id: "r", root: "/root/r" }]
  assert.equal(studioEvents.studioEditMatches(edit, target, single, target), true)
  assert.equal(studioEvents.studioEditMatches(edit, target, single, { repo: "r", path: "other.md" }), false)
})

test("explicit repo/directory/absolute attribution preserved and cross-repo noise ignored", () => {
  const target = { repo: "r", path: "docs/a.md" }
  const repos = [{ id: "r", root: "/root/r" }, { id: "other", root: "/root/other" }]
  assert.equal(studioEvents.studioEditMatches({ path: "docs/a.md", repo: "r" }, target, repos, target), true)
  assert.equal(studioEvents.studioEditMatches({ path: "docs/a.md", repo: "other" }, target, repos, target), false)
  assert.equal(studioEvents.studioEditMatches({ path: "docs/a.md", directory: "/root/r" }, target, repos, target), true)
  assert.equal(studioEvents.studioEditMatches({ path: "/root/r/docs/a.md" }, target, repos, target), true)
  assert.equal(studioEvents.studioEditMatches({ path: "/root/other/docs/a.md" }, target, repos, target), false)
})
