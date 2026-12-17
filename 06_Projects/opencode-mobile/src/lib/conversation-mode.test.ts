import { test } from "node:test"
import assert from "node:assert/strict"
import { conversationLabelKey, nextConversationStep, type ConversationGate } from "./conversation-mode"

const base: ConversationGate = {
  enabled: true,
  aborted: false,
  errored: false,
  listening: false,
  sending: false,
  speaking: false,
  sessionStatus: "idle",
  silenceElapsed: true,
  hasTranscript: false,
}

test("disabled mode never drives a step", () => {
  assert.equal(nextConversationStep({ ...base, enabled: false }), "none")
})

test("aborted or errored turns stop the loop", () => {
  assert.equal(nextConversationStep({ ...base, aborted: true }), "stop")
  assert.equal(nextConversationStep({ ...base, errored: true }), "stop")
})

test("listening is left alone", () => {
  assert.equal(nextConversationStep({ ...base, listening: true, hasTranscript: true }), "none")
})

test("a final transcript is sent when the agent is free", () => {
  assert.equal(nextConversationStep({ ...base, hasTranscript: true, sessionStatus: "idle" }), "send")
  // Silence window not elapsed yet: keep waiting, never send mid-sentence.
  assert.equal(nextConversationStep({ ...base, hasTranscript: true, silenceElapsed: false }), "none")
  assert.equal(nextConversationStep({ ...base, hasTranscript: true, sessionStatus: undefined }), "send")
})

test("a transcript waits while busy, speaking or sending", () => {
  assert.equal(nextConversationStep({ ...base, hasTranscript: true, sessionStatus: "busy" }), "none")
  assert.equal(nextConversationStep({ ...base, hasTranscript: true, speaking: true }), "none")
  assert.equal(nextConversationStep({ ...base, hasTranscript: true, sending: true }), "none")
})

test("the mic reopens after a completed turn or a fresh session", () => {
  assert.equal(nextConversationStep({ ...base, sessionStatus: "idle" }), "listen")
  // Fresh app/session: no status event has arrived yet, but nothing is running.
  assert.equal(nextConversationStep({ ...base, sessionStatus: undefined }), "listen")
  assert.equal(nextConversationStep({ ...base, sessionStatus: undefined, sending: true }), "none")
  assert.equal(nextConversationStep({ ...base, sessionStatus: "retry" }), "none")
  assert.equal(nextConversationStep({ ...base, speaking: true }), "none")
})

test("label key follows the enabled state", () => {
  assert.equal(conversationLabelKey(true), "cockpit.voice.conversationOn")
  assert.equal(conversationLabelKey(false), "cockpit.voice.conversationOff")
})
