import { test } from "node:test"
import assert from "node:assert/strict"
import { toolPreview } from "./tool-preview"
import { SCROLL_PREVIEW_MAX } from "./scroll-preview"

test("bash previews the command, read the path, grep pattern and path", () => {
  assert.equal(toolPreview({ tool: "bash", state: { input: { command: "npm run check" } } }), "npm run check")
  assert.equal(
    toolPreview({ tool: "read", state: { input: { filePath: "/mnt/knowledge/home/AGENTS.md" } } }),
    "/mnt/knowledge/home/AGENTS.md",
  )
  assert.equal(
    toolPreview({ tool: "grep", state: { input: { pattern: "TODO", path: "src" } } }),
    "TODO · src",
  )
})

test("network and task tools preview their target", () => {
  assert.equal(toolPreview({ tool: "webfetch", state: { input: { url: "https://example.com" } } }), "https://example.com")
  assert.equal(toolPreview({ tool: "task", state: { input: { description: "Audit the graph" } } }), "Audit the graph")
})

test("unknown tools preview their whole output, not just the first line", () => {
  const preview = toolPreview({ tool: "custom", state: { output: "line one\nline two\nline three" } })
  assert.equal(preview, "line one · line two · line three")
})

test("previews collapse whitespace, cap length and stay empty without content", () => {
  const long = "x".repeat(900)
  assert.equal(toolPreview({ tool: "bash", state: { input: { command: long } } }).length, SCROLL_PREVIEW_MAX)
  assert.equal(toolPreview({ tool: "bash", state: { input: { command: "a\n\tb  c" } } }), "a · b c")
  assert.equal(toolPreview({ tool: "bash", state: {} }), "")
})

test("multi-line commands keep every line in the ticker", () => {
  const preview = toolPreview({ tool: "bash", state: { input: { command: "cd app\nnpm run check" } } })
  assert.equal(preview, "cd app · npm run check")
})

test("task prompts and todo lists keep every line", () => {
  const prompt = toolPreview({ tool: "task", state: { input: { prompt: "Audit the graph\nReport findings" } } })
  assert.equal(prompt, "Audit the graph · Report findings")
  const todos = toolPreview({
    tool: "todowrite",
    state: { input: { todos: [{ content: "First" }, { content: "Second" }] } },
  })
  assert.equal(todos, "First · Second")
})

test("includes the hidden output after the identifying input", () => {
  assert.equal(
    toolPreview({ tool: "bash", state: { input: { command: "npm run check" }, output: "all green" } }),
    "npm run check · all green",
  )
  assert.equal(
    toolPreview({ tool: "read", state: { input: { filePath: "AGENTS.md" }, output: "line one\nline two" } }),
    "AGENTS.md · line one · line two",
  )
  assert.equal(
    toolPreview({ tool: "grep", state: { input: { pattern: "TODO", path: "src" }, output: "a.ts:1" } }),
    "TODO · src · a.ts:1",
  )
})

test("written content and edits reach the ticker", () => {
  assert.equal(
    toolPreview({ tool: "write", state: { input: { filePath: "a.ts", content: "const a = 1" } } }),
    "a.ts · const a = 1",
  )
  assert.equal(
    toolPreview({ tool: "edit", state: { input: { filePath: "a.ts", oldString: "old", newString: "new" } } }),
    "a.ts · old → new",
  )
})
