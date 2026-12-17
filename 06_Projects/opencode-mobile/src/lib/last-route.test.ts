import { test } from "node:test"
import assert from "node:assert/strict"
import { isRestorableRoute } from "./last-route"

test("Local AI surfaces are restorable", () => {
  assert.equal(isRestorableRoute("/local-ai"), true)
  assert.equal(isRestorableRoute("/local-ai/chat"), true)
  assert.equal(isRestorableRoute("/local-ai/context"), true)
})

test("sessions are restorable, tab roots and unknown paths are not", () => {
  assert.equal(isRestorableRoute("/session/abc123"), true)
  assert.equal(isRestorableRoute("/sessions"), true)
  assert.equal(isRestorableRoute("/settings/connections"), true)
  assert.equal(isRestorableRoute("/cockpit"), false)
  assert.equal(isRestorableRoute("/"), false)
  assert.equal(isRestorableRoute("/session"), false)
  assert.equal(isRestorableRoute("/local-ai-evil"), false)
})
