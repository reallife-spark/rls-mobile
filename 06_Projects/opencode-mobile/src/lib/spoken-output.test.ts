import { test } from "node:test"
import assert from "node:assert/strict"
import {
  bytesToBase64,
  latestAssistantText,
  pcmToWav,
  PIPER_PCM,
  sanitizeForSpeech,
  shouldSpeakOnIdle,
  synthesizeUrl,
} from "./spoken-output"

// Same fixture as whisper's bridge_test.go / piperworker handler test.
const SANITIZER_FIXTURE = "### Title\n**bold**\n```go\nsecret-code\n```"

test("sanitizer replaces fenced code and strips markdown decoration", () => {
  const spoken = sanitizeForSpeech(SANITIZER_FIXTURE)
  assert.equal(spoken.includes("secret-code"), false)
  assert.equal(spoken.includes("```"), false)
  assert.equal(spoken.includes("**"), false)
  assert.equal(spoken.includes("#"), false)
  assert.match(spoken, /Code block omitted\./)
  assert.match(spoken, /bold/)
  assert.equal(spoken, sanitizeForSpeech(`  ${spoken}  `).trim())
})

test("Piper endpoint is built from a configured base URL", () => {
  assert.equal(synthesizeUrl("http://127.0.0.1:10240/"), "http://127.0.0.1:10240/synthesize")
  assert.equal(synthesizeUrl(""), "/synthesize")
})

test("raw Piper PCM is packaged as a listenable mono 22 kHz WAV", () => {
  const pcm = new Uint8Array([1, 2, 3, 4, 5, 6])
  const wav = pcmToWav(pcm)
  const view = new DataView(wav.buffer)
  const ascii = (offset: number, length: number) =>
    String.fromCharCode(...Array.from({ length }, (_, i) => view.getUint8(offset + i)))
  assert.equal(ascii(0, 4), "RIFF")
  assert.equal(ascii(8, 4), "WAVE")
  assert.equal(ascii(12, 4), "fmt ")
  assert.equal(ascii(36, 4), "data")
  assert.equal(view.getUint16(20, true), 1)
  assert.equal(view.getUint16(22, true), PIPER_PCM.channels)
  assert.equal(view.getUint32(24, true), 22050)
  assert.equal(view.getUint16(34, true), 16)
  assert.equal(view.getUint32(40, true), pcm.length)
  assert.equal(wav.length, 44 + pcm.length)
  assert.deepEqual(Array.from(wav.slice(44)), Array.from(pcm))
})

test("WAV bytes are base64-encoded for the native playback bridge", () => {
  assert.equal(bytesToBase64(new Uint8Array([])), "")
  assert.equal(bytesToBase64(new Uint8Array([0x41])), "QQ==")
  assert.equal(bytesToBase64(new Uint8Array([0x41, 0x42])), "QUI=")
  assert.equal(bytesToBase64(new Uint8Array([0x41, 0x42, 0x43])), "QUJD")
})

const baseGate = {
  previous: "busy",
  current: "idle",
  aborted: false,
  errored: false,
  enabled: true,
  hasText: true,
}

test("speaking fires once on genuine busy-to-idle only", () => {
  assert.equal(shouldSpeakOnIdle(baseGate), true)
  assert.equal(shouldSpeakOnIdle({ ...baseGate, previous: "idle" }), false)
  assert.equal(shouldSpeakOnIdle({ ...baseGate, previous: "busy", current: "busy" }), false)
  assert.equal(shouldSpeakOnIdle({ ...baseGate, aborted: true }), false)
  assert.equal(shouldSpeakOnIdle({ ...baseGate, errored: true }), false)
  assert.equal(shouldSpeakOnIdle({ ...baseGate, enabled: false }), false)
  assert.equal(shouldSpeakOnIdle({ ...baseGate, hasText: false }), false)
})

test("latest assistant text comes from the newest assistant message", () => {
  const messages = [
    { id: "u1", role: "user" },
    { id: "a1", role: "assistant" },
    { id: "a2", role: "assistant" },
  ]
  const parts = {
    a1: [{ type: "text", text: "old" }],
    a2: [{ type: "step-start" }, { type: "text", text: "  done  " }],
  }
  assert.equal(latestAssistantText(messages, parts), "done")
  assert.equal(latestAssistantText(messages, { a2: [] }), "")
  assert.equal(latestAssistantText(undefined, parts), "")
})
