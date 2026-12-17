import assert from "node:assert/strict"
import test from "node:test"
import {
  DUAL_MIN_WINDOW_TOKENS,
  PROTOCOL_CAG_ONLY,
  PROTOCOL_COMPACT,
  PROTOCOL_RAG_ONLY,
  RETRIEVAL_DEFAULTS,
  CACHED_PREFIX_FILES,
  citationList,
  clipToTokens,
  deviceEvidence,
  filterHitsByScope,
  formatHits,
  hitCitation,
  mergePrompt,
  normalizeRetrieval,
  planDualFusion,
  prefetches,
  protocolFor,
  ragBlock,
  resolveFusion,
  scopePath,
  withSource,
  type RetrievalHit,
} from "./context-mode"

function hit(path: string, lineStart = 1, extra: Partial<RetrievalHit> = {}): RetrievalHit {
  return {
    path,
    lineStart,
    lineEnd: lineStart + 2,
    title: "",
    heading: "",
    score: 0.5,
    snippet: "snippet",
    ...extra,
  }
}

test("retrieval defaults are inert so an untouched install chats as before", () => {
  assert.deepEqual(RETRIEVAL_DEFAULTS, {
    rag: "off",
    cag: "off",
    fusion: "fused",
    scope: "context",
    sources: ["repo"],
  })
  assert.equal(prefetches(RETRIEVAL_DEFAULTS), false)
  assert.equal(protocolFor(RETRIEVAL_DEFAULTS), "")
})

test("normalizeRetrieval falls back per field and keeps a source floor", () => {
  assert.deepEqual(normalizeRetrieval(undefined), RETRIEVAL_DEFAULTS)
  assert.deepEqual(normalizeRetrieval("nope"), RETRIEVAL_DEFAULTS)
  assert.deepEqual(normalizeRetrieval(null), RETRIEVAL_DEFAULTS)
  const mixed = normalizeRetrieval({
    rag: "telepathic",
    cag: "session",
    fusion: "dual",
    scope: "galaxy",
    sources: ["home", "home", "bogus", "device"],
  })
  assert.equal(mixed.rag, "off")
  assert.equal(mixed.cag, "session")
  assert.equal(mixed.fusion, "dual")
  assert.equal(mixed.scope, "context")
  assert.deepEqual(mixed.sources, ["home", "device"])
  assert.deepEqual(normalizeRetrieval({ sources: [] }).sources, ["repo"])
  assert.deepEqual(normalizeRetrieval({ sources: "repo" }).sources, ["repo"])
})

test("withSource toggles sources and never empties the list", () => {
  const base = normalizeRetrieval({ sources: ["repo"] })
  assert.deepEqual(withSource(base, "home", true).sources, ["repo", "home"])
  assert.deepEqual(withSource(base, "repo", false).sources, ["repo"])
  assert.deepEqual(withSource(withSource(base, "device", true), "repo", false).sources, ["device"])
})

test("protocolFor picks the layer-specific text and stays empty when both are off", () => {
  assert.equal(protocolFor({ rag: "off", cag: "spine", fusion: "fused", scope: "context", sources: ["repo"] }), PROTOCOL_CAG_ONLY)
  assert.equal(protocolFor({ rag: "prefetch", cag: "off", fusion: "fused", scope: "context", sources: ["repo"] }), PROTOCOL_RAG_ONLY)
  assert.equal(protocolFor({ rag: "hybrid", cag: "docs", fusion: "fused", scope: "context", sources: ["repo"] }), PROTOCOL_COMPACT)
  assert.match(PROTOCOL_COMPACT, /\[CAG:<file>\]/)
  assert.match(PROTOCOL_COMPACT, /\[RAG:<path>:<line>\]/)
  assert.match(PROTOCOL_CAG_ONLY, /\[CAG:abstain\]/)
  assert.match(PROTOCOL_RAG_ONLY, /\[RAG:abstain\]/)
})

test("every non-off rag mode prefetches on the phone (no tool calling yet)", () => {
  for (const rag of ["prefetch", "agentic", "hybrid"] as const) {
    assert.equal(prefetches({ ...RETRIEVAL_DEFAULTS, rag }), true)
  }
})

test("scope widens to the layers it implies", () => {
  assert.deepEqual(scopePath("context"), ["context"])
  assert.deepEqual(scopePath("repos"), ["repos", "context"])
  assert.deepEqual(scopePath("home"), ["home", "repos", "context"])
})

test("planDualFusion splits the budget and refuses small windows", () => {
  const plan = planDualFusion(4096)
  assert.ok(plan)
  assert.ok(plan.passA + plan.passB + plan.passC <= 4096)
  assert.ok(plan.passA >= 1400 && plan.passA <= 1700)
  assert.equal(planDualFusion(1024), null)
  assert.equal(planDualFusion(DUAL_MIN_WINDOW_TOKENS - 1), null)
  assert.ok(planDualFusion(DUAL_MIN_WINDOW_TOKENS))
  assert.equal(planDualFusion(Number.NaN), null)
})

test("resolveFusion requires both layers and a sufficient window for dual", () => {
  const dual = { ...RETRIEVAL_DEFAULTS, rag: "prefetch" as const, cag: "spine" as const, fusion: "dual" as const }
  const ok = resolveFusion(dual, { windowTokens: 32000, budgetTokens: 4096 })
  assert.equal(ok.fusion, "dual")
  if (ok.fusion === "dual") assert.ok(ok.plan.passA > 0)

  const smallWindow = resolveFusion(dual, { windowTokens: 1024, budgetTokens: 4096 })
  assert.equal(smallWindow.fusion, "fused")
  assert.match((smallWindow as { degraded?: string }).degraded ?? "", /too small/)

  const oneLayer = resolveFusion({ ...dual, rag: "off" }, { windowTokens: 32000, budgetTokens: 4096 })
  assert.equal(oneLayer.fusion, "fused")
  assert.match((oneLayer as { degraded?: string }).degraded ?? "", /both RAG and CAG/)

  // Fused/evidence never degrade, whatever the window.
  assert.deepEqual(resolveFusion(RETRIEVAL_DEFAULTS, { windowTokens: 1024, budgetTokens: 1024 }), { fusion: "fused" })
})

test("formatHits cites path:line, keeps ranking order and honours the budget", () => {
  const hits = [
    hit("a.md", 3, { heading: "Intro", snippet: "alpha" }),
    hit("b.go", 12, { snippet: "beta" }),
  ]
  const text = formatHits(hits, 4000)
  assert.match(text, /\[RAG:a\.md:3\] a\.md:3-5 \(Intro\)/)
  assert.ok(text.indexOf("a.md") < text.indexOf("b.go"))
  assert.equal(hitCitation(hits[1]), "[RAG:b.go:12]")
  assert.match(citationList(hits), /\[RAG:b\.go:12\]/)
  assert.equal(citationList([]), "(none)")
  assert.equal(formatHits([], 100), "")
  assert.ok(formatHits(hits, 30).length <= 60)
})

test("ragBlock wraps evidence and disappears when empty", () => {
  assert.equal(ragBlock(""), "")
  assert.equal(ragBlock("  "), "")
  assert.match(ragBlock("evidence"), /^<retrieved_evidence>\nevidence<\/retrieved_evidence>$/)
})

test("filterHitsByScope keeps relative index paths and scopes absolute ones", () => {
  const hits = [
    hit("05_Knowledge/MEMORY.md"),
    hit("/mnt/knowledge/home/AGENTS.md"),
    hit("/mnt/knowledge/other/file.md"),
  ]
  const scoped = filterHitsByScope(hits, "context", "/mnt/knowledge/home")
  assert.deepEqual(scoped.map((item) => item.path), ["05_Knowledge/MEMORY.md", "/mnt/knowledge/home/AGENTS.md"])
  assert.equal(filterHitsByScope(hits, "home", "/mnt/knowledge/home").length, 3)
  assert.equal(filterHitsByScope(hits, "context").length, 3)
})

test("deviceEvidence ranks matching lines with citations and a char budget", () => {
  const files = [
    { absolutePath: "/repo/a.md", content: "nothing here\nthe delta value is seven\nother delta talk\n" },
    { absolutePath: "/repo/b.md", content: "unrelated line\n" },
  ]
  const text = deviceEvidence(files, "delta", 4000)
  assert.match(text, /\[RAG:\/repo\/a\.md:2\] the delta value is seven/)
  assert.match(text, /\[RAG:\/repo\/a\.md:3\]/)
  assert.doesNotMatch(text, /b\.md/)
  assert.equal(deviceEvidence(files, "x", 4000), "")
  assert.equal(deviceEvidence(files, "delta", 0), "")
  assert.ok(deviceEvidence(files, "delta value", 40).length <= 80)
})

test("clipToTokens truncates on a boundary instead of mid-word at the cut", () => {
  const clipped = clipToTokens("one two three four five six seven eight nine ten", 4)
  assert.match(clipped, /truncated/)
  assert.equal(clipToTokens("short", 100), "short")
  assert.equal(clipToTokens("anything", 0), "")
})

test("mergePrompt carries both drafts, the abstain rule and the citation forms", () => {
  const prompt = mergePrompt("q?", "draft a", "draft b", "AGENTS.md", "[RAG:a.md:1]")
  assert.match(prompt, /DRAFT A/)
  assert.match(prompt, /DRAFT B/)
  assert.match(prompt, /draft a/)
  assert.match(prompt, /\[CAG:<file>\]/)
  assert.match(prompt, /abstained/)
})

test("cached prefix groups mirror the daemon's per-mode file sets", () => {
  assert.deepEqual(Object.keys(CACHED_PREFIX_FILES).sort(), ["docs", "profile", "session", "spine"])
  assert.ok(CACHED_PREFIX_FILES.spine.some((group) => group.includes("AGENTS.md")))
  assert.ok(CACHED_PREFIX_FILES.session.some((group) => group.includes("02_Daily/hot.md")))
  assert.ok(CACHED_PREFIX_FILES.profile.some((group) => group.includes("00_System/MISSION.md")))
})
