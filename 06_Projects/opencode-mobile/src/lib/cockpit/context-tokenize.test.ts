import assert from "node:assert/strict"
import test from "node:test"
import { applyTokenCount, contentFingerprint, createExactTokenCounter, exactTokenCacheKey, parseTokenizeResponse } from "./context-tokenize"
import type { ContextEntry } from "./context-ledger"

const base: ContextEntry = {
  id: "file:s1:p1",
  kind: "file",
  name: "a.ts",
  path: "a.ts",
  parentPath: "",
  source: "prompt",
  confidence: "observed",
  status: "active",
  sessionId: "s1",
  tokenBasis: "unavailable",
}

test("parseTokenizeResponse accepts exact tokenizer result", () => {
  assert.deepEqual(parseTokenizeResponse({ ok: true, tokens: 42, tokenizer: "qwen", model: "qwen3" }), {
    ok: true,
    tokens: 42,
    tokenizer: "qwen",
    model: "qwen3",
    bytes: undefined,
    chars: undefined,
  })
})

test("parseTokenizeResponse rejects missing token count", () => {
  assert.deepEqual(parseTokenizeResponse({ ok: false, error: "missing" }), { ok: false, reason: "missing" })
  assert.deepEqual(parseTokenizeResponse({}), { ok: false, reason: "tokenizer unavailable" })
})

test("applyTokenCount marks exact or unavailable", () => {
  const exact = applyTokenCount(base, { ok: true, tokens: 3, tokenizer: "t", model: "m" })
  assert.equal(exact.tokenBasis, "exact")
  assert.equal(exact.tokens, 3)

  const unavailable = applyTokenCount(base, { ok: false, reason: "no tokenizer" })
  assert.equal(unavailable.tokenBasis, "unavailable")
  assert.equal(unavailable.tokenReason, "no tokenizer")
  assert.equal(unavailable.tokens, undefined)
})

test("createExactTokenCounter caches exact results", async () => {
  let calls = 0
  const counter = createExactTokenCounter({
    daemonUrl: "http://localhost:8787",
    canTokenize: () => true,
    model: () => "qwen3",
    fetch: async () => {
      calls += 1
      return { ok: true, json: async () => ({ ok: true, tokens: 7, tokenizer: "qwen", model: "qwen3" }) }
    },
  })

  const first = await counter.count(base, "hello")
  const second = await counter.count(base, "hello")
  assert.equal(first.result.ok, true)
  assert.equal(second.result.ok, true)
  assert.equal(calls, 1)
  assert.equal(exactTokenCacheKey(base, "qwen3", contentFingerprint("hello")), `qwen3::${contentFingerprint("hello")}::s1::a.ts::::::`)
})

test("content fingerprint changes when same-length content changes", async () => {
  assert.notEqual(contentFingerprint("aaaa"), contentFingerprint("bbbb"))
  assert.equal(contentFingerprint("hello"), contentFingerprint("hello"))

  let calls = 0
  const counter = createExactTokenCounter({
    daemonUrl: "http://localhost:8787",
    canTokenize: () => true,
    model: () => "qwen3",
    fetch: async () => {
      calls += 1
      return { ok: true, json: async () => ({ ok: true, tokens: calls, tokenizer: "qwen", model: "qwen3" }) }
    },
  })

  const first = await counter.count(base, "aaaa")
  const second = await counter.count(base, "bbbb")
  assert.equal(first.result.ok, true)
  assert.equal(second.result.ok, true)
  assert.equal(calls, 2)
  assert.equal(second.entry.tokenBasis, "exact")
  assert.equal(second.entry.tokens, 2)
})

test("applyTokenCount records the tokenizer identity", () => {
  const exact = applyTokenCount(base, { ok: true, tokens: 9, tokenizer: "qwen3-tokenizer", model: "qwen3" })
  assert.equal(exact.tokenizer, "qwen3-tokenizer")
  assert.equal(exact.tokenBasis, "exact")
})

test("createExactTokenCounter returns unavailable when capability missing", async () => {
  const counter = createExactTokenCounter({
    daemonUrl: "http://localhost:8787",
    canTokenize: () => false,
    model: () => "qwen3",
    fetch: async () => { throw new Error("should not call") },
  })
  const result = await counter.count(base, "hello")
  assert.equal(result.result.ok, false)
  assert.equal(result.entry.tokenBasis, "unavailable")
})
