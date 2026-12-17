import assert from "node:assert/strict"
import test from "node:test"
import { studioWriteResultFromPayload } from "../../lib/cockpit/studio"
import { studioAgentDiff, studioInitialReadDecision, studioViewDescriptor, studioWatcherDecision, type StudioViewInput } from "./studio-view"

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

test("a live dirty binding can save unless a write is in progress", () => {
  const binding = { ...base.binding!, dirty: true }
  assert.equal(studioViewDescriptor({ ...base, binding }).canSave, true)
  assert.equal(studioViewDescriptor({ ...base, binding, saving: true }).canSave, false)
})

test("a queued watcher refreshes the disk snapshot after a clean Revert gets a 409", () => {
  const binding = base.binding!
  const pendingDiff = { before: "old", after: "draft", version: "v1", diff: { added: 1, removed: 1, summary: "+1 / −1", lines: [] } }
  assert.equal(studioViewDescriptor({ ...base, pendingDiff }).canRevert, true)

  const disk = { repo: binding.repo, path: binding.path, version: "v2", content: "changed", size: 7 }
  const result = studioWriteResultFromPayload({ current: disk }, 409)
  assert.equal(result.conflict, true)
  assert.ok(result.current)

  const nextDisk = { ...disk, version: "v3", content: "changed again", size: 13 }
  assert.equal(studioWatcherDecision(binding, result.current, nextDisk), "conflict")
  assert.equal(studioWatcherDecision(binding, result.current, disk), "ignore")
  assert.equal(studioWatcherDecision(binding, null, nextDisk), "reload")
})

test("a remounted dirty draft resumes saving only when the initial disk version still matches", () => {
  const binding = { ...base.binding!, dirty: true }
  const disk = { repo: binding.repo, path: binding.path, version: binding.version, content: "original", size: 8 }
  assert.equal(studioInitialReadDecision(binding, disk), "resume-save")
  assert.equal(studioInitialReadDecision(binding, { ...disk, version: "v2" }), "conflict")
  assert.equal(studioInitialReadDecision({ ...binding, dirty: false }, disk), "adopt")
})

test("agent diff is content-derived, deduped by same disk version, and refused when dirty", () => {
  const binding = { repo: "r", path: "a.md", version: "v1", content: "before", dirty: false }
  const disk = { repo: "r", path: "a.md", version: "v2", content: "after", size: 5 }
  const first = studioAgentDiff(binding, disk, null, null)
  assert.ok(first)
  assert.deepEqual(first.diff.lines, [{ kind: "remove", text: "before" }, { kind: "add", text: "after" }])
  // Same disk version/content: StudioLeaf guards against re-applying identical pending diff.
  const again = studioAgentDiff(binding, disk, first, null)
  assert.ok(again)
  assert.equal(again.version, "v2")
  assert.equal(again.after, "after")
  assert.equal(studioAgentDiff({ ...binding, dirty: true }, disk, null, null), null)
})

test("agent diff uses external snapshot when watcher refreshed disk before SSE attribution", () => {
  const binding = { repo: "r", path: "a.md", version: "v1", content: "local-saved", dirty: false }
  const disk = { repo: "r", path: "a.md", version: "v2", content: "agent", size: 5 }
  const diff = studioAgentDiff(binding, disk, null, { before: "local-saved", version: "v2" })
  assert.ok(diff)
  assert.equal(diff.before, "local-saved")
  assert.equal(diff.after, "agent")
})
