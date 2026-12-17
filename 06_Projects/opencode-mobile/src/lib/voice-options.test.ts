import { test } from "node:test"
import assert from "node:assert/strict"
import { selectedVoiceLabel, voiceOptionLabel, voiceOptionLabels } from "./voice-options"

test("plain Android and iOS names are shown with their language", () => {
  assert.equal(
    voiceOptionLabel({ id: "com.apple.voice.compact.en-US.Samantha", name: "Samantha", language: "en-US" }),
    "Samantha (en-US)",
  )
  assert.equal(
    voiceOptionLabel({ id: "com.apple.voice.compact.zh-TW.Mei-Jia", name: "Mei-Jia", language: "zh-TW" }),
    "Mei-Jia (zh-TW)",
  )
  assert.equal(voiceOptionLabel({ id: "en-us-x-sfg-local", name: "", language: "en-US", gender: "female" }), "Female (en-US)")
})

test("technical Android ids fall back to gender or an indexed label", () => {
  assert.equal(
    voiceOptionLabel({ id: "en-us-x-sfg#female_1-local", name: "en-us-x-sfg#female_1-local", language: "en-US" }),
    "Female (en-US)",
  )
  assert.equal(
    voiceOptionLabel({ id: "de-de-x-iom-local", name: "de-de-x-iom-local", language: "de-DE" }, 2),
    "de-DE",
  )
  assert.equal(voiceOptionLabel({ id: "unknown" }, 0), "Voice 1")
})

test("stored selection resolves to a label and keeps unknown ids visible", () => {
  const voices = [
    { id: "a", name: "Samantha", language: "en-US" },
    { id: "b", name: "Daniel", language: "en-GB" },
  ]
  assert.equal(selectedVoiceLabel(voices, "", "System default"), "System default")
  assert.equal(selectedVoiceLabel(voices, "b", "System default"), "Daniel (en-GB)")
  assert.equal(selectedVoiceLabel(voices, "gone", "System default"), "gone")
})

test("repeated voice labels get an ordinal suffix so every row is distinct", () => {
  const voices = [
    { id: "a", name: "", language: "en-US", gender: "female" },
    { id: "b", name: "", language: "en-US", gender: "male" },
    { id: "c", name: "", language: "en-US", gender: "female" },
  ]
  assert.deepEqual(voiceOptionLabels(voices), ["Female (en-US) · 1", "Male (en-US)", "Female (en-US) · 2"])
  assert.equal(selectedVoiceLabel(voices, "c", "System default"), "Female (en-US) · 2")
})

test("locales without a readable name are not numbered across the whole list", () => {
  const voices = [
    { id: "a", name: "ur-pk-x-abc-local", language: "ur-PK" },
    { id: "b", name: "ja-jp-x-abc-local", language: "ja-JP" },
    { id: "c", name: "ja-jp-x-def-local", language: "ja-JP" },
  ]
  assert.deepEqual(voiceOptionLabels(voices), ["ur-PK", "ja-JP · 1", "ja-JP · 2"])
})
