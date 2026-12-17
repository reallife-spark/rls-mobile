import { test } from "node:test"
import assert from "node:assert/strict"
import { cleanPreviewLine, flattenPreview, SCROLL_PREVIEW_MAX } from "./scroll-preview"

test("flattens every line and strips markdown noise", () => {
  assert.equal(
    flattenPreview("\n## Fix the **tab bar**\n\n- first [link](https://example.com)\n> quoted"),
    "Fix the tab bar · first link · quoted",
  )
})

test("drops empty lines, fences and rules", () => {
  assert.equal(flattenPreview("```\n---\nReal line\n```"), "Real line")
  assert.equal(flattenPreview("\n\n   \n"), "")
})

test("raw mode keeps code lines and collapses whitespace", () => {
  assert.equal(flattenPreview("const a = 1\n  const b = 2", { raw: true, separator: " " }), "const a = 1 const b = 2")
})

test("truncates long previews at a word boundary", () => {
  const long = Array.from({ length: 300 }, (_, index) => `word${index}`).join(" ")
  const preview = flattenPreview(long)
  assert.ok(preview.length <= SCROLL_PREVIEW_MAX, String(preview.length))
  assert.ok(preview.length >= SCROLL_PREVIEW_MAX - 12, String(preview.length))
  assert.ok(preview.endsWith("…"), preview)
  assert.ok(!preview.includes("word299"), preview)
})

test("keeps short previews untouched", () => {
  assert.equal(flattenPreview("short text"), "short text")
  assert.equal(flattenPreview(undefined), "")
})

test("cleanPreviewLine removes one-line markdown markers", () => {
  assert.equal(cleanPreviewLine("1. **bold** and `code`"), "bold and code")
})
