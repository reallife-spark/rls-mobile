import assert from "node:assert/strict"
import test from "node:test"
import type { Message, Part } from "../sdk"
import {
  deriveContextEntries,
  entriesFromToolParts,
  inferredPrecontextPaths,
  repoForDirectory,
  toRepoRelativePath,
} from "./context-source"

test("deriveContextEntries stamps the repo root and dedupes the two AGENTS.md views", () => {
  const message: Message = {
    id: "m1",
    sessionID: "s1",
    role: "assistant",
    time: { created: 1 },
  }
  const parts: Record<string, Part[]> = {
    m1: [{
      id: "t1",
      messageID: "m1",
      type: "tool",
      tool: "read",
      state: { status: "completed", input: { path: "src/lib/a.ts" } },
    }],
  }
  const entries = deriveContextEntries({
    sessionId: "s1",
    directory: "/mnt/knowledge/home",
    messages: [message],
    parts,
    repoRoot: "/mnt/knowledge/home",
    now: 10,
  })
  const agents = entries.filter((entry) => entry.kind === "file" && entry.name === "AGENTS.md")
  assert.equal(agents.length, 1)
  assert.equal(agents[0]?.absolutePath, "/mnt/knowledge/home/AGENTS.md")
  const touched = entries.find((entry) => entry.path === "src/lib/a.ts")
  assert.equal(touched?.absolutePath, "/mnt/knowledge/home/src/lib/a.ts")
  assert.ok(entries.some((entry) => entry.name === "MEMORY.md"))
  assert.ok(entries.some((entry) => entry.name === "PLAN.md"))
})


test("entriesFromToolParts extracts paths from tool input and output", () => {
  const message: Message = { id: "m1", sessionID: "s1", role: "assistant", time: { created: 1 } }
  const parts: Record<string, Part[]> = {
    m1: [{
      id: "t1",
      messageID: "m1",
      type: "tool",
      tool: "read",
      state: {
        status: "completed",
        input: { path: "/repo/src/main.ts" },
        output: { text: "read notes.md" },
      },
    }],
  }
  const entries = entriesFromToolParts([message], parts, "s1")
  assert.ok(entries.some((entry) => entry.kind === "file" && entry.path === "/repo/src/main.ts"))
  assert.ok(entries.some((entry) => entry.kind === "file" && entry.path === "notes.md"))
})

test("inferredPrecontextPaths includes root and directory-relative instruction files", () => {
  const paths = inferredPrecontextPaths("/repo/home")
  assert.ok(paths.includes("AGENTS.md"))
  assert.ok(paths.includes("/repo/home/AGENTS.md"))
})

test("repoForDirectory picks deepest matching root", () => {
  const repos = [
    { id: "root", root: "/repo" },
    { id: "home", root: "/repo/home" },
  ]
  assert.equal(repoForDirectory("/repo/home/notes", repos)?.id, "home")
  assert.equal(repoForDirectory("/repo/rls-ui", repos)?.id, "root")
  assert.equal(repoForDirectory("/other", repos), undefined)
})

test("toRepoRelativePath converts absolute paths only", () => {
  const repo = { id: "home", root: "/repo/home" }
  assert.equal(toRepoRelativePath("/repo/home/a.md", repo), "a.md")
  assert.equal(toRepoRelativePath("a.md", repo), null)
})
