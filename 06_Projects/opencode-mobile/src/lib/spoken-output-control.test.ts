import { test } from "node:test"
import assert from "node:assert/strict"
import { spokenOutputControl } from "./spoken-output-control"

test("stop speaking control is shown only while voice is enabled and speaking", () => {
  assert.deepEqual(spokenOutputControl({ speaking: true, voiceEnabled: true }), { showStop: true })
  assert.deepEqual(spokenOutputControl({ speaking: false, voiceEnabled: true }), { showStop: false })
  assert.deepEqual(spokenOutputControl({ speaking: true, voiceEnabled: false }), { showStop: false })
})
