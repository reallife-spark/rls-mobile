import { test } from "node:test"
import assert from "node:assert/strict"

import {
  canSubmit,
  initialLoginFlow,
  loginReducer,
  outcomeFromResponse,
  retrySeconds,
} from "./login"

const now = 1_800_000_000_000

test("password first, then a code, then success", () => {
  let state = loginReducer(initialLoginFlow(), { type: "submit-password" })
  assert.equal(state.phase, "submitting-password")

  state = loginReducer(state, { type: "outcome", outcome: { kind: "totp-required" }, now })
  assert.equal(state.phase, "code-required")
  assert.equal(state.requiresCode, true)
  assert.equal(state.error, null)

  state = loginReducer(state, { type: "submit-code" })
  assert.equal(state.phase, "submitting-code")

  state = loginReducer(state, { type: "outcome", outcome: { kind: "ok" }, now })
  assert.equal(state.phase, "success")
  assert.equal(state.requiresCode, true)
})

test("invalid credentials leave the code step closed", () => {
  const state = loginReducer(initialLoginFlow(), {
    type: "outcome",
    outcome: { kind: "invalid-credentials" },
    now,
  })
  assert.equal(state.phase, "invalid-credentials")
  assert.equal(state.requiresCode, false)
  assert.equal(state.error, "invalid-credentials")
})

test("a wrong code keeps the code step open", () => {
  const state = loginReducer(initialLoginFlow(), {
    type: "outcome",
    outcome: { kind: "totp-invalid" },
    now,
  })
  assert.equal(state.phase, "invalid-code")
  assert.equal(state.requiresCode, true)
  assert.equal(state.error, "invalid-code")
})

test("rate limiting counts down and then returns to the same step", () => {
  let state = loginReducer(initialLoginFlow(), {
    type: "outcome",
    outcome: { kind: "rate-limited", retryAfterSeconds: 30 },
    now,
  })
  assert.equal(state.phase, "rate-limited")
  assert.equal(retrySeconds(state, now), 30)
  assert.equal(canSubmit(state, now), false)

  state = loginReducer(state, { type: "tick", now: now + 29_000 })
  assert.equal(state.phase, "rate-limited")
  assert.equal(retrySeconds(state, now + 29_000), 1)
  assert.equal(canSubmit(state, now + 29_000), false)

  state = loginReducer(state, { type: "tick", now: now + 30_000 })
  assert.equal(state.phase, "idle")
  assert.equal(state.error, null)
  assert.equal(canSubmit(state, now + 30_000), true)
})

test("rate limiting after a code keeps the code step", () => {
  let state = loginReducer(initialLoginFlow(), { type: "outcome", outcome: { kind: "totp-required" }, now })
  state = loginReducer(state, {
    type: "outcome",
    outcome: { kind: "rate-limited", retryAfterSeconds: 5 },
    now,
  })
  assert.equal(state.requiresCode, true)
  state = loginReducer(state, { type: "tick", now: now + 5_000 })
  assert.equal(state.phase, "code-required")
})

test("network and server errors keep whichever step was active", () => {
  for (const kind of ["network", "server"] as const) {
    let state = loginReducer(initialLoginFlow(), { type: "outcome", outcome: { kind: "totp-required" }, now })
    state = loginReducer(state, { type: "outcome", outcome: { kind }, now })
    assert.equal(state.requiresCode, true)
    assert.equal(state.error, kind === "network" ? "network" : "server")
    assert.equal(canSubmit(state, now), true)
  }
})

test("responses map to outcomes", () => {
  assert.deepEqual(outcomeFromResponse(200, {}), { kind: "ok" })
  assert.deepEqual(outcomeFromResponse(401, { code: "totp_required" }), { kind: "totp-required" })
  assert.deepEqual(outcomeFromResponse(401, { code: "totp_invalid" }), { kind: "totp-invalid" })
  assert.deepEqual(outcomeFromResponse(401, { code: "invalid_credentials" }), { kind: "invalid-credentials" })
  assert.deepEqual(outcomeFromResponse(403, { code: "disabled" }), { kind: "disabled" })
  assert.deepEqual(outcomeFromResponse(502, {}), { kind: "server" })
})

test("429 reads Retry-After from the body or the header", () => {
  assert.deepEqual(outcomeFromResponse(429, { retryAfter: 42 }), {
    kind: "rate-limited",
    retryAfterSeconds: 42,
  })
  assert.deepEqual(outcomeFromResponse(429, {}, "17"), { kind: "rate-limited", retryAfterSeconds: 17 })
  assert.deepEqual(outcomeFromResponse(429, {}, null), { kind: "rate-limited", retryAfterSeconds: 300 })
})
