import { test } from "node:test"
import assert from "node:assert/strict"
import {
  capabilitiesFromPayload,
  capabilitiesUrl,
  daemonAuthFromStatus,
  mergeDaemonHeaders,
  piperUrlForCapabilities,
} from "./daemon"

const empty = { files: false, graph: false, pty: false, synthesize: false, tokenize: false }

test("capability probe URL is built from the configured daemon URL", () => {
  assert.equal(capabilitiesUrl("http://127.0.0.1:8787/"), "http://127.0.0.1:8787/health")
  assert.equal(capabilitiesUrl(""), "/health")
})

test("capability probe keeps mock fallback when the daemon is absent or off", () => {
  assert.deepEqual(capabilitiesFromPayload(undefined), empty)
  assert.deepEqual(capabilitiesFromPayload({ capabilities: { files: "yes" } }), empty)
  assert.deepEqual(capabilitiesFromPayload({ files: true }), { ...empty, files: true })
  assert.deepEqual(capabilitiesFromPayload({ capabilities: { files: true, graph: true, pty: true, synthesize: true, tokenize: true } }), {
    files: true,
    graph: true,
    pty: true,
    synthesize: true,
    tokenize: true,
  })
})

test("Piper URL is unusable until the daemon negotiates synthesize", () => {
  const configured = "http://127.0.0.1:8790"
  assert.equal(piperUrlForCapabilities(capabilitiesFromPayload(undefined), configured), "")
  assert.equal(piperUrlForCapabilities(capabilitiesFromPayload({ synthesize: "true" }), configured), "")
  assert.equal(piperUrlForCapabilities(capabilitiesFromPayload({ synthesize: true }), configured), configured)
})

test("reference health advertises exact capability names and maps voice to synthesis", () => {
  assert.deepEqual(capabilitiesFromPayload({ ok: true, version: "0.1.0", capabilities: ["files", "graph", "voice", "pty", "tokenize"] }), {
    files: true, graph: true, pty: true, synthesize: true, tokenize: true,
  })
  assert.deepEqual(capabilitiesFromPayload({ ok: true, version: "0.1.0", capabilities: ["Files", "graph ", "synthesize", { voice: true }] }), empty)
  assert.deepEqual(capabilitiesFromPayload({ ok: false, version: "0.1.0", capabilities: ["files", "graph", "voice"] }), empty)
})

test("daemonAuthFromStatus separates a missing session from an offline daemon", () => {
  assert.equal(daemonAuthFromStatus(200), "ok")
  assert.equal(daemonAuthFromStatus(401), "auth-required")
  assert.equal(daemonAuthFromStatus(403), "auth-required")
  assert.equal(daemonAuthFromStatus(500), "ok")
  assert.equal(daemonAuthFromStatus(0), "ok")
})

test("mergeDaemonHeaders keeps the session token and the caller's content type", () => {
  const merged = mergeDaemonHeaders({ "X-RLS-Token": "t" }, { "Content-Type": "application/json" })
  assert.deepEqual(merged, { "X-RLS-Token": "t", "Content-Type": "application/json" })
  assert.deepEqual(mergeDaemonHeaders({ "X-RLS-Token": "t" }), { "X-RLS-Token": "t" })
})
