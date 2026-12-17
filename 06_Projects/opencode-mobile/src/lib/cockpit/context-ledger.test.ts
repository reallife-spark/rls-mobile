import assert from "node:assert/strict"
import test from "node:test"
import type { Message, Part } from "../sdk"
import {
  absoluteAddress,
  basename,
  contextSnapshot,
  dedupeByAddress,
  displayAddress,
  entriesFromMessages,
  estimateDataUrlBytes,
  fileEntryFromPart,
  formatBytes,
  formatTokenCount,
  folderPathsFor,
  mergeContextEntries,
  normalizeContextPath,
  upsertObservedFile,
  withAbsolutePaths,
} from "./context-ledger"

test("withAbsolutePaths stamps a full address and keeps an absolute path", () => {
  const relative = upsertObservedFile([], { sessionId: "s1", path: "src/a.ts", source: "tool" })
  const stamped = withAbsolutePaths(relative, "/mnt/knowledge/home")
  const file = stamped.find((entry) => entry.kind === "file")
  assert.equal(file?.absolutePath, "/mnt/knowledge/home/src/a.ts")
  assert.equal(displayAddress(file!), "/mnt/knowledge/home/src/a.ts")

  const absolute = upsertObservedFile([], { sessionId: "s1", path: "/elsewhere/b.ts", source: "tool" })
  assert.equal(displayAddress(absolute.find((entry) => entry.kind === "file")!), "/elsewhere/b.ts")
  assert.equal(absoluteAddress({ path: "relative.md" }), "")
})

test("dedupeByAddress collapses relative and absolute views of the same file", () => {
  const relative = upsertObservedFile([], { sessionId: "s1", path: "AGENTS.md", source: "instruction" })
  const absolute = upsertObservedFile([], { sessionId: "s1", path: "/mnt/knowledge/home/AGENTS.md", source: "instruction" })
  const merged = dedupeByAddress(withAbsolutePaths([...relative, ...absolute], "/mnt/knowledge/home"))
  assert.equal(merged.filter((entry) => entry.kind === "file").length, 1)
})


const msg = (id: string, sessionID = "s1", created = 1): Message => ({
  id,
  sessionID,
  role: "user",
  time: { created },
})

test("normalizeContextPath normalizes slashes and dot segments", () => {
  assert.equal(normalizeContextPath("/a//b/./c/../d"), "/a/b/d")
  assert.equal(normalizeContextPath("a/b/../c"), "a/c")
  assert.equal(normalizeContextPath(""), "")
})

test("folderPathsFor returns parent folders in order", () => {
  assert.deepEqual(folderPathsFor("/repo/src/views/file.ts"), ["/repo", "/repo/src", "/repo/src/views"])
  assert.deepEqual(folderPathsFor("README.md"), [])
})

test("estimateDataUrlBytes handles base64 and plain data urls", () => {
  assert.equal(estimateDataUrlBytes("data:text/plain;base64,aGVsbG8="), 5)
  assert.equal(estimateDataUrlBytes("data:text/plain,hello"), 5)
})

test("fileEntryFromPart extracts observed prompt attachment", () => {
  const part: Part = { id: "p1", messageID: "m1", type: "file", filename: "notes.md", url: "data:text/plain,hello", mime: "text/plain" }
  const entry = fileEntryFromPart(part, msg("m1", "s1", 10))
  assert.ok(entry)
  assert.equal(entry.source, "prompt")
  assert.equal(entry.confidence, "observed")
  assert.equal(entry.path, "notes.md")
  assert.equal(entry.sizeBytes, 5)
  assert.equal(entry.tokenBasis, "unavailable")
})

test("entriesFromMessages extracts file parts and creates folders", () => {
  const messages = [msg("m1", "s1", 10)]
  const parts: Record<string, Part[]> = {
    m1: [
      { id: "p1", messageID: "m1", type: "file", filename: "src/a.ts", url: "file:///repo/src/a.ts" },
      { id: "p2", messageID: "m1", type: "text", text: "ignore" } as Part,
    ],
  }
  const entries = entriesFromMessages(messages, parts)
  assert.deepEqual(entries.filter((e) => e.kind === "file").map((e) => e.path), ["src/a.ts"])
  assert.deepEqual(entries.filter((e) => e.kind === "folder").map((e) => e.path), ["src"])
})

test("mergeContextEntries dedupes same observed file and keeps earliest addedAt", () => {
  const first = entriesFromMessages([msg("m1", "s1", 10)], { m1: [{ id: "p1", messageID: "m1", type: "file", filename: "a.md", url: "file:///a.md" }] })
  const second = entriesFromMessages([msg("m2", "s1", 20)], { m2: [{ id: "p2", messageID: "m2", type: "file", filename: "a.md", url: "file:///a.md" }] })
  const merged = mergeContextEntries(first, second)
  const files = merged.filter((e) => e.kind === "file")
  assert.equal(files.length, 1)
  assert.equal(files[0]?.addedAt, 10)
})

test("upsertObservedFile adds tool/studio observed file", () => {
  const entries = upsertObservedFile([], { sessionId: "s1", path: "/repo/README.md", source: "tool", addedAt: 5, sizeBytes: 12 })
  assert.equal(entries.find((e) => e.kind === "file")?.source, "tool")
  assert.equal(entries.find((e) => e.kind === "file")?.confidence, "observed")
  assert.ok(entries.some((e) => e.kind === "folder" && e.path === "/repo"))
})

test("contextSnapshot summarizes totals", () => {
  const entries = upsertObservedFile([], { sessionId: "s1", path: "/repo/README.md", source: "tool", addedAt: 5, sizeBytes: 12, chars: 12 })
  const snapshot = contextSnapshot("s1", entries)
  assert.equal(snapshot.totals.files, 1)
  assert.equal(snapshot.totals.folders, 1)
  assert.equal(snapshot.totals.bytes, 12)
  assert.equal(snapshot.totals.unavailableTokens, 1)
})

test("formatBytes is human readable", () => {
  assert.equal(formatBytes(12), "12 B")
  assert.equal(formatBytes(2048), "2.0 KB")
  assert.equal(basename("/a/b/c.ts"), "c.ts")
})

test("formatTokenCount is exact or unavailable, never estimated", () => {
  assert.equal(formatTokenCount({ tokenBasis: "exact", tokens: 12 }), "12")
  assert.equal(formatTokenCount({ tokenBasis: "unavailable", tokens: undefined }), "—")
  assert.equal(formatTokenCount({ tokenBasis: "unavailable", tokens: 99 }), "—")
})

test("contextSnapshot sums exact tokens and counts unavailable files", () => {
  const entries = upsertObservedFile([], { sessionId: "s1", path: "/repo/a.ts", source: "tool", addedAt: 5, sizeBytes: 10, chars: 10 })
  const exact = entries.map((entry) =>
    entry.kind === "file" ? { ...entry, tokenBasis: "exact" as const, tokens: 7, tokenizer: "qwen3" } : entry,
  )
  const snapshot = contextSnapshot("s1", exact)
  assert.equal(snapshot.totals.exactTokens, 7)
  assert.equal(snapshot.totals.tokenizedFiles, 1)
  assert.equal(snapshot.totals.unavailableTokens, 0)
})
