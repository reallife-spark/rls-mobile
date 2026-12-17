import assert from "node:assert/strict"
import test from "node:test"
import {
  DEFAULT_CONTEXT_BUDGET,
  buildWorkplaceContext,
  estimateContextTokens,
  workplacePriority,
  type WorkplaceContextFile,
} from "./workplace-context"

function file(absolutePath: string, content: string, extra: Partial<WorkplaceContextFile> = {}): WorkplaceContextFile {
  return {
    absolutePath,
    relativePath: absolutePath.replace(/^\/mnt\/knowledge\/home\//, ""),
    content,
    source: "tool",
    confidence: "observed",
    ...extra,
  }
}

test("estimateContextTokens is conservative and empty-safe", () => {
  assert.equal(estimateContextTokens(""), 0)
  assert.equal(estimateContextTokens("abcd"), 2)
  assert.ok(estimateContextTokens("x".repeat(300)) >= 100)
})

test("workplacePriority puts instructions and the workspace spine first", () => {
  assert.equal(workplacePriority(file("/repo/AGENTS.md", "a")), 0)
  assert.equal(workplacePriority(file("/repo/CONTEXT.md", "a")), 0)
  assert.equal(workplacePriority(file("/repo/05_Knowledge/MEMORY.md", "a")), 1)
  assert.equal(workplacePriority(file("/repo/02_Daily/PLAN.md", "a")), 1)
  assert.equal(workplacePriority(file("/repo/src/a.ts", "a", { source: "prompt" })), 3)
  assert.equal(workplacePriority(file("/repo/src/a.ts", "a")), 4)
  assert.equal(workplacePriority(file("/repo/src/a.ts", "a", { confidence: "inferred", source: "instruction" })), 2)
})

test("empty input produces no prompt", () => {
  const context = buildWorkplaceContext({ transcript: [], files: [] })
  assert.equal(context.systemText, "")
  assert.equal(context.includedFiles, 0)
})

test("prompt carries absolute addresses and file bodies", () => {
  const context = buildWorkplaceContext({
    sessionId: "ses_1",
    sessionTitle: "Cockpit work",
    workspaceRoot: "/mnt/knowledge/home",
    transcript: [{ role: "user", text: "what changed?" }],
    files: [
      file("/mnt/knowledge/home/AGENTS.md", "Read this first."),
      file("/mnt/knowledge/home/src/a.ts", "export const a = 1"),
    ],
  })
  assert.match(context.systemText, /WORKSPACE CONTEXT/)
  assert.match(context.systemText, /Session: Cockpit work/)
  assert.match(context.systemText, /### \/mnt\/knowledge\/home\/AGENTS\.md/)
  assert.match(context.systemText, /Read this first\./)
  assert.match(context.systemText, /### \/mnt\/knowledge\/home\/src\/a\.ts/)
  assert.match(context.systemText, /user: what changed\?/)
  assert.equal(context.includedFiles, 2)
  assert.ok(context.includedTokens > 0)
})

test("instruction files win the budget over incidental reads", () => {
  const context = buildWorkplaceContext({
    sessionId: "ses_1",
    transcript: [],
    files: [
      file("/repo/src/huge.ts", "x".repeat(30_000)),
      file("/repo/AGENTS.md", "rules"),
    ],
    budgetTokens: 600,
  })
  const agents = context.entries.find((entry) => entry.absolutePath === "/repo/AGENTS.md")
  const huge = context.entries.find((entry) => entry.absolutePath === "/repo/src/huge.ts")
  assert.equal(agents?.included, true)
  assert.equal(agents?.truncated, false)
  assert.equal(huge?.included, true)
  assert.equal(huge?.truncated, true)
  assert.ok((huge?.tokens ?? 0) < context.budgetTokens)
})

test("a file that does not fit whole is truncated, not dropped", () => {
  const context = buildWorkplaceContext({
    sessionId: "ses_1",
    transcript: [],
    files: [file("/repo/AGENTS.md", "line\n".repeat(2_000))],
    budgetTokens: 700,
  })
  const entry = context.entries[0]
  assert.equal(entry.included, true)
  assert.equal(entry.truncated, true)
  assert.match(context.systemText, /truncated/)
})

test("excluded files are listed but never rendered", () => {
  const context = buildWorkplaceContext({
    sessionId: "ses_1",
    transcript: [],
    files: [file("/repo/AGENTS.md", "secret rules")],
    excluded: new Set(["/repo/AGENTS.md"]),
  })
  assert.equal(context.includedFiles, 0)
  assert.equal(context.entries[0].reason, "excluded")
  assert.doesNotMatch(context.systemText, /secret rules/)
})

test("fingerprint changes when content or exclusions change", () => {
  const base = { sessionId: "ses_1", transcript: [], files: [file("/repo/a.ts", "one")] }
  const first = buildWorkplaceContext(base)
  const same = buildWorkplaceContext(base)
  const changed = buildWorkplaceContext({ ...base, files: [file("/repo/a.ts", "two")] })
  const excluded = buildWorkplaceContext({ ...base, excluded: new Set(["/repo/a.ts"]) })
  assert.equal(first.fingerprint, same.fingerprint)
  assert.notEqual(first.fingerprint, changed.fingerprint)
  assert.notEqual(first.fingerprint, excluded.fingerprint)
})

test("the default budget is the shipped 4K workspace budget", () => {
  const context = buildWorkplaceContext({ sessionId: "s", transcript: [], files: [] })
  assert.equal(context.budgetTokens, DEFAULT_CONTEXT_BUDGET)
  assert.equal(DEFAULT_CONTEXT_BUDGET, 4096)
})

test("a long transcript does not crowd out the instruction files", () => {
  const transcript = Array.from({ length: 200 }, (_, index) => ({
    role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
    text: `turn ${index} ${"x".repeat(400)}`,
  }))
  const context = buildWorkplaceContext({
    sessionId: "s",
    transcript,
    files: [
      file("/repo/AGENTS.md", "rules"),
      file("/repo/05_Knowledge/MEMORY.md", "memory"),
      file("/repo/02_Daily/PLAN.md", "plan"),
    ],
    budgetTokens: 2000,
  })
  for (const name of ["AGENTS.md", "MEMORY.md", "PLAN.md"]) {
    const entry = context.entries.find((item) => item.absolutePath.endsWith(name))
    assert.equal(entry?.included, true, `${name} should be included`)
    assert.equal(entry?.truncated, false, `${name} should be whole`)
  }
  assert.match(context.systemText, /CONVERSATION SO FAR/)
})

test("transcript keeps the most recent turns within its share", () => {
  const transcript = Array.from({ length: 40 }, (_, index) => ({
    role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
    text: `turn ${index} ${"x".repeat(120)}`,
  }))
  const context = buildWorkplaceContext({ sessionId: "s", transcript, files: [] })
  assert.match(context.systemText, /turn 39/)
  assert.doesNotMatch(context.systemText, /turn 0 /)
})

test("staticText carries file bodies without session or transcript lines", () => {
  const context = buildWorkplaceContext({
    sessionId: "ses_99",
    sessionTitle: "Secret Title",
    workspaceRoot: "/mnt/knowledge/home",
    transcript: [{ role: "user", text: "volatile words here" }],
    files: [file("/mnt/knowledge/home/AGENTS.md", "Read this first.")],
  })
  assert.match(context.staticText, /WORKSPACE CONTEXT/)
  assert.match(context.staticText, /Read this first\./)
  assert.doesNotMatch(context.staticText, /Secret Title/)
  assert.doesNotMatch(context.staticText, /ses_99/)
  assert.doesNotMatch(context.staticText, /volatile words here/)
  assert.doesNotMatch(context.staticText, /CONVERSATION SO FAR/)
  // The legacy combined text still carries everything.
  assert.match(context.systemText, /Session: Secret Title/)
  assert.match(context.systemText, /volatile words here/)
})

test("volatileText carries session lines and transcript but no file bodies", () => {
  const context = buildWorkplaceContext({
    sessionId: "ses_1",
    sessionTitle: "Cockpit work",
    workspaceRoot: "/mnt/knowledge/home",
    transcript: [{ role: "user", text: "what changed?" }],
    files: [file("/mnt/knowledge/home/AGENTS.md", "Read this first.")],
  })
  assert.match(context.volatileText, /Session: Cockpit work/)
  assert.match(context.volatileText, /Session id: ses_1/)
  assert.match(context.volatileText, /Workspace: \/mnt\/knowledge\/home/)
  assert.match(context.volatileText, /user: what changed\?/)
  assert.doesNotMatch(context.volatileText, /Read this first/)
})

test("staticFingerprint is stable across volatile changes only", () => {
  const base = {
    sessionId: "ses_1",
    workspaceRoot: "/mnt/knowledge/home",
    files: [file("/mnt/knowledge/home/AGENTS.md", "rules body")],
  }
  const first = buildWorkplaceContext({
    ...base,
    sessionTitle: "First title",
    transcript: [{ role: "user", text: "one" }],
  })
  const second = buildWorkplaceContext({
    ...base,
    sessionTitle: "Another title entirely",
    transcript: [
      { role: "user", text: "one" },
      { role: "assistant", text: "two, a longer reply" },
    ],
  })
  assert.equal(first.staticText, second.staticText)
  assert.equal(first.staticFingerprint, second.staticFingerprint)
  assert.notEqual(first.volatileText, second.volatileText)

  const changedFile = buildWorkplaceContext({
    ...base,
    sessionTitle: "First title",
    transcript: [{ role: "user", text: "one" }],
    files: [file("/mnt/knowledge/home/AGENTS.md", "different rules body")],
  })
  assert.notEqual(changedFile.staticFingerprint, first.staticFingerprint)
})

test("includedBodies exposes the bodies that were actually sent", () => {
  const context = buildWorkplaceContext({
    sessionId: "s",
    transcript: [],
    files: [
      file("/repo/AGENTS.md", "full body here"),
      file("/repo/empty.md", "   "),
    ],
  })
  assert.deepEqual(context.includedBodies, [
    { absolutePath: "/repo/AGENTS.md", content: "full body here" },
  ])
})
