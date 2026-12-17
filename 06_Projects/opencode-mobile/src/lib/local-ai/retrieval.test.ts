import assert from "node:assert/strict"
import test from "node:test"
import { RETRIEVAL_DEFAULTS } from "./context-mode"
import {
  contextHealthUrl,
  contextPrefixUrl,
  contextSearchUrl,
  fetchCachedPrefix,
  parseCachedPrefix,
  parseSearchOutcome,
  probeContextHealth,
  searchContext,
} from "./retrieval"

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
}

const settings = { ...RETRIEVAL_DEFAULTS, rag: "hybrid" as const, cag: "spine" as const, fusion: "dual" as const, scope: "home" as const, sources: ["repo", "home"] as const }

test("endpoint helpers trim trailing slashes", () => {
  assert.equal(contextSearchUrl("http://10.66.0.4:8788/"), "http://10.66.0.4:8788/api/context/search")
  assert.equal(contextPrefixUrl("http://h:1"), "http://h:1/api/context/prefix")
  assert.equal(contextHealthUrl("http://h:1//"), "http://h:1/api/context/health")
})

test("parseSearchOutcome reads snake_case hits and tolerates junk", () => {
  const outcome = parseSearchOutcome({
    mode: "hybrid",
    count: 1,
    hits: [{
      chunk_id: "c1", path: "05_Knowledge/MEMORY.md", line_start: 12, line_end: 18,
      title: "Memory", heading: "Standing state", score: 0.8, snippet: "text",
    }],
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.hits[0].path, "05_Knowledge/MEMORY.md")
  assert.equal(outcome.hits[0].lineStart, 12)
  assert.equal(outcome.hits[0].lineEnd, 18)

  const junk = parseSearchOutcome({ hits: [{ path: 42 }, {}], mode: "hybrid" })
  assert.equal(junk.hits.length, 0)

  assert.equal(parseSearchOutcome(null).ok, false)
  const failed = parseSearchOutcome({ error: "bridge down" })
  assert.equal(failed.ok, false)
  assert.equal(failed.error, "bridge down")
})

test("the repo fallback counts as usable evidence and stays visibly degraded", () => {
  const outcome = parseSearchOutcome({
    mode: "repo-fallback",
    degraded: true,
    error: "connection refused",
    text: "[RAG:doc.md:1] the delta value is 7",
  })
  assert.equal(outcome.ok, true)
  assert.equal(outcome.degraded, true)
  assert.equal(outcome.error, "connection refused")
  assert.match(outcome.text, /delta/)
})

test("searchContext posts query plus settings and never throws", async () => {
  const seen: { url?: string; body?: { query?: string; context?: Record<string, unknown> } } = {}
  const fetcher: typeof fetch = async (input, init) => {
    seen.url = String(input)
    seen.body = JSON.parse(String(init?.body)) as { query?: string; context?: Record<string, unknown> }
    return jsonResponse({
      mode: "hybrid",
      hits: [{ path: "a.md", line_start: 1, line_end: 2, snippet: "x" }],
    })
  }
  const outcome = await searchContext("http://10.66.0.4:8788", "why", settings, {
    repo: "home",
    budget: 4000,
    limit: 6,
    fetcher,
  })
  assert.equal(outcome.ok, true)
  assert.equal(seen.url, "http://10.66.0.4:8788/api/context/search")
  assert.equal(seen.body?.query, "why")
  assert.equal(seen.body?.context?.repo, "home")
  assert.equal(seen.body?.context?.rag, "hybrid")
  assert.equal(seen.body?.context?.fusion, "dual")
  assert.deepEqual(seen.body?.context?.scope, ["home", "repos", "context"])

  const failing: typeof fetch = async () => {
    throw new Error("Network request failed")
  }
  const failed = await searchContext("http://10.66.0.4:8788", "why", settings, { fetcher: failing })
  assert.equal(failed.ok, false)
  assert.match(failed.error, /Network request failed/)

  const noUrl = await searchContext("", "why", settings, { fetcher: failing })
  assert.equal(noUrl.ok, false)
  assert.match(noUrl.error, /daemon URL/)

  const badStatus: typeof fetch = async () => jsonResponse({ error: "retrieval bridge is not configured" }, 502)
  const rejected = await searchContext("http://10.66.0.4:8788", "why", settings, { fetcher: badStatus })
  assert.equal(rejected.ok, false)
  assert.match(rejected.error, /not configured/)
})

test("fetchCachedPrefix posts repo/mode/budget and parses the prefix", async () => {
  const seen: { url?: string; body?: Record<string, unknown> } = {}
  const fetcher: typeof fetch = async (input, init) => {
    seen.url = String(input)
    seen.body = JSON.parse(String(init?.body)) as Record<string, unknown>
    return jsonResponse({
      text: "WORKSPACE CONTEXT (cached prefix, mode spine) …",
      files: ["AGENTS.md", "CONTEXT.md"],
      tokens: 1200,
      repo: "home",
      mode: "spine",
      budget: 3000,
      manifest: "CACHED CONTEXT MANIFEST: 2 file(s)",
    })
  }
  const { prefix } = await fetchCachedPrefix("http://10.66.0.4:8788", "home", "spine", 3000, fetcher)
  assert.equal(seen.url, "http://10.66.0.4:8788/api/context/prefix")
  assert.deepEqual(seen.body, { repo: "home", cag: "spine", budget: 3000 })
  assert.ok(prefix)
  assert.equal(prefix.mode, "spine")
  assert.deepEqual(prefix.files, ["AGENTS.md", "CONTEXT.md"])
  assert.equal(prefix.tokens, 1200)
})

test("fetchCachedPrefix degrades to an error value instead of throwing", async () => {
  const failing: typeof fetch = async () => {
    throw new Error("offline")
  }
  const offline = await fetchCachedPrefix("http://h", "home", "docs", 2000, failing)
  assert.equal(offline.prefix, null)
  assert.match(offline.error ?? "", /offline/)

  const noRepo = await fetchCachedPrefix("http://h", "", "docs", 2000, failing)
  assert.equal(noRepo.prefix, null)
  assert.match(noRepo.error ?? "", /no repo/)

  assert.equal(parseCachedPrefix({}), null)
  assert.equal(parseCachedPrefix(null), null)
  assert.equal(parseCachedPrefix({ text: 42 }), null)
})

test("probeContextHealth is true only on a good response", async () => {
  const good: typeof fetch = async () => jsonResponse({ ok: true })
  assert.equal(await probeContextHealth("http://h", good), true)
  const bad: typeof fetch = async () => jsonResponse({ ok: false }, 503)
  assert.equal(await probeContextHealth("http://h", bad), false)
  const failing: typeof fetch = async () => {
    throw new Error("down")
  }
  assert.equal(await probeContextHealth("http://h", failing), false)
  assert.equal(await probeContextHealth("", good), false)
})
