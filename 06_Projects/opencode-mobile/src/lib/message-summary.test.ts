import { test } from "node:test"
import assert from "node:assert/strict"
import { summarizeMessage } from "./message-summary"
import { SCROLL_PREVIEW_MAX } from "./scroll-preview"
import type { Part } from "./sdk"

const labels = { thinking: "Thinking", file: "File" }

function part(value: Partial<Part> & Pick<Part, "type">): Part {
  return { id: value.type, messageID: "m", ...value } as Part
}

test("keeps every line of the message, not just the first", () => {
  assert.equal(
    summarizeMessage([part({ type: "text", text: "\n## Fix the **tab bar**\n\nMore detail" })], labels),
    "Fix the tab bar · More detail",
  )
  assert.equal(
    summarizeMessage([part({ type: "text", text: "- [docs](https://example.com) link" })], labels),
    "docs link",
  )
})

test("joins multiple text parts", () => {
  assert.equal(
    summarizeMessage(
      [
        part({ id: "a", type: "text", text: "First paragraph" }),
        part({ id: "b", type: "text", text: "Second paragraph" }),
      ],
      labels,
    ),
    "First paragraph · Second paragraph",
  )
})

test("skips fences and horizontal rules", () => {
  assert.equal(summarizeMessage([part({ type: "text", text: "```\n---\nReal line\n```" })], labels), "Real line")
})

test("caps long messages at a word boundary", () => {
  const long = Array.from({ length: 200 }, (_, index) => `word${index}`).join(" ")
  const summary = summarizeMessage([part({ type: "text", text: long })], labels)
  assert.ok(summary && summary.length <= SCROLL_PREVIEW_MAX, String(summary))
  assert.ok(summary?.endsWith("…"), String(summary))
})

test("falls back to tool names when there is no text", () => {
  assert.equal(
    summarizeMessage([
      part({ type: "tool", tool: "read" }),
      part({ type: "tool", tool: "edit" }),
      part({ type: "tool", tool: "bash" }),
    ], labels),
    "read, edit +1",
  )
})

test("deduplicates repeated tool names", () => {
  assert.equal(
    summarizeMessage([part({ type: "tool", tool: "read" }), part({ type: "tool", tool: "read" })], labels),
    "read",
  )
})

test("uses state.title for tool display names", () => {
  assert.equal(
    summarizeMessage([part({ type: "tool", tool: "bash", state: { status: "completed", title: "Run tests" } })], labels),
    "Run tests",
  )
})

test("identifies reasoning-only and file-only blocks", () => {
  assert.equal(summarizeMessage([part({ type: "reasoning", text: "thinking hard" })], labels), "Thinking")
  assert.equal(summarizeMessage([part({ type: "file", filename: "shot.png" })], labels), "shot.png")
  assert.equal(
    summarizeMessage([part({ type: "file", filename: "a.png" }), part({ type: "file", filename: "b.png" })], labels),
    "2 × File",
  )
})

test("returns null when there is nothing to summarize", () => {
  assert.equal(summarizeMessage([], labels), null)
  assert.equal(summarizeMessage([part({ type: "snapshot" })], labels), null)
})

test("a failed tool is identified by its error, not just its name", () => {
  assert.equal(
    summarizeMessage([part({ type: "tool", tool: "bash", state: { status: "error", error: { message: "Command failed: exit 1" } } })], labels),
    "Command failed: exit 1",
  )
})
