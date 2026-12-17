import { test } from "node:test"
import assert from "node:assert/strict"
import { isBenignSpeechError } from "./speech-errors"

test("no-speech and aborted are benign, never alerted", () => {
  assert.equal(isBenignSpeechError("no-speech"), true)
  assert.equal(isBenignSpeechError("aborted"), true)
})

test("real recognition failures remain errors", () => {
  for (const code of ["permission-denied", "network", "audio-capture", "not-allowed", undefined]) {
    assert.equal(isBenignSpeechError(code), false, `unexpectedly benign: ${code}`)
  }
})
