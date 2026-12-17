import { test } from "node:test"
import assert from "node:assert/strict"
import {
  collectReviewChanges,
  reviewFileLabel,
  reviewStatus,
  reviewSummary,
  selectReviewChange,
  type ReviewPart,
} from "./session-review"

const tool = (id: string, name: string, input: unknown, status = "completed"): ReviewPart => ({
  id,
  type: "tool",
  tool: name,
  state: { status, input },
})

test("collectReviewChanges extracts edit, write and patch changes in order", () => {
  const changes = collectReviewChanges([
    { id: "text", type: "text" },
    tool("edit-1", "edit", { filePath: "/repo/src/a.ts", oldString: "one", newString: "two" }),
    tool("read-1", "read", { filePath: "/repo/README.md" }),
    tool("write-1", "write", { filePath: "/repo/src/b.ts", content: "new file\n" }),
    tool("patch-1", "apply_patch", { patch: "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n" }),
  ])
  assert.deepEqual(changes.map((change) => change.id), ["edit-1", "write-1", "patch-1"])
  assert.deepEqual(changes[0], {
    id: "edit-1", kind: "edit", tool: "edit", file: "/repo/src/a.ts", before: "one", after: "two",
  })
  assert.equal(changes[1].kind, "write")
  assert.equal(changes[1].before, "")
  assert.equal(changes[1].after, "new file\n")
  assert.equal(changes[2].kind, "patch")
  assert.match(changes[2].patch ?? "", /@@ -1 \+1 @@/)
})

test("collectReviewChanges skips errored, incomplete and unrelated tools", () => {
  const changes = collectReviewChanges([
    tool("edit-error", "edit", { filePath: "a.ts", oldString: "a", newString: "b" }, "error"),
    tool("edit-missing", "edit", { filePath: "a.ts", oldString: "a" }),
    tool("write-empty", "write", { filePath: "a.ts" }),
    tool("bash", "bash", { command: "ls" }),
    { id: "no-input", type: "tool", tool: "edit", state: { status: "completed" } },
  ])
  assert.deepEqual(changes, [])
})

test("reviewStatus and reviewSummary report empty and unique files", () => {
  assert.equal(reviewStatus([]), "empty")
  const changes = collectReviewChanges([
    tool("1", "edit", { filePath: "/repo/a.ts", oldString: "a", newString: "b" }),
    tool("2", "edit", { filePath: "/repo/a.ts", oldString: "c", newString: "d" }),
    tool("3", "write", { filePath: "/repo/b.ts", content: "b" }),
  ])
  assert.equal(reviewStatus(changes), "ready")
  assert.deepEqual(reviewSummary(changes), { changes: 3, files: 2 })
})

test("selection falls back to the first change and reports absence", () => {
  const changes = collectReviewChanges([
    tool("1", "edit", { filePath: "/repo/a.ts", oldString: "a", newString: "b" }),
    tool("2", "edit", { filePath: "/repo/b.ts", oldString: "c", newString: "d" }),
  ])
  assert.equal(selectReviewChange(changes, "2")?.id, "2")
  assert.equal(selectReviewChange(changes, "missing")?.id, "1")
  assert.equal(selectReviewChange(changes, null)?.id, "1")
  assert.equal(selectReviewChange([], "1"), null)
})

test("reviewFileLabel uses the last path segment for POSIX and Windows paths", () => {
  assert.equal(reviewFileLabel("/repo/src/a.ts"), "a.ts")
  assert.equal(reviewFileLabel("C:\\repo\\src\\a.ts"), "a.ts")
  assert.equal(reviewFileLabel(""), "")
})
