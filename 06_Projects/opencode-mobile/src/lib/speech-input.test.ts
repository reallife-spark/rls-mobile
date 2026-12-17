import { test } from "node:test"
import assert from "node:assert/strict"
import { isBenignSpeechError } from "./speech-errors"
import { voiceControlState } from "../components/cockpit/cockpit-layout"

// M2 contract alignment: permission denial is non-benign (alerted by UI),
// while no-speech/aborted are benign quiet outcomes. Control state enforces
// explicit start/stop toggle semantics in the shared OpenCode pane.
test("permission denied is a surfaced error; benign outcomes stay quiet", () => {
  assert.equal(isBenignSpeechError("no-speech"), true)
  assert.equal(isBenignSpeechError("aborted"), true)
  assert.equal(isBenignSpeechError("not-allowed"), false)
  assert.equal(isBenignSpeechError("service-not-allowed"), false)
})

test("mic control toggles start/stop and busy run exposes stop", () => {
  assert.deepEqual(voiceControlState({ listening: false, sending: false, hasInput: false }), {
    mic: true, listening: false, stop: false, send: false,
  })
  assert.deepEqual(voiceControlState({ listening: true, sending: false, hasInput: false }), {
    mic: false, listening: true, stop: false, send: false,
  })
  assert.deepEqual(voiceControlState({ listening: false, sending: true, hasInput: false }), {
    mic: false, listening: false, stop: true, send: false,
  })
})
