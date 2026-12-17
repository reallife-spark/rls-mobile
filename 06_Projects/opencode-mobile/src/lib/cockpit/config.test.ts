import { test } from "node:test"
import assert from "node:assert/strict"
import {
  COCKPIT_SETTINGS_DEFAULTS,
  exportCockpitSettings,
  normalizeConversationBubble,
  normalizeConversationListenMs,
  normalizeConversationSilenceMs,
  normalizeDisplaySwitchMode,
  normalizeVoicePitch,
  normalizeVoiceRate,
  normalizeVoiceType,
  resetCockpitSettings,
} from "./config"
import { decideDisplaySwitch, externalDisplayIds } from "./display"

test("display switching defaults to ask and normalizes unknown values", () => {
  assert.equal(COCKPIT_SETTINGS_DEFAULTS.displaySwitchMode, "ask")
  assert.equal(COCKPIT_SETTINGS_DEFAULTS.voiceEnabled, false)
  assert.equal(normalizeDisplaySwitchMode("always-when-foreground"), "always-when-foreground")
  assert.equal(normalizeDisplaySwitchMode("off"), "off")
  assert.equal(normalizeDisplaySwitchMode("bogus"), "ask")
})

test("no silent background launch; ask needs an explicit decision", () => {
  const external = { foreground: true, secondaryDisplays: 1, activeOnSecondary: false }
  assert.equal(decideDisplaySwitch("off", external), "none")
  assert.equal(decideDisplaySwitch("ask", external), "prompt")
  assert.equal(decideDisplaySwitch("always-when-foreground", external), "switch")
  assert.equal(decideDisplaySwitch("always-when-foreground", { ...external, foreground: false }), "none")
  assert.equal(decideDisplaySwitch("ask", { ...external, activeOnSecondary: true }), "none")
  assert.equal(decideDisplaySwitch("ask", { ...external, secondaryDisplays: 0 }), "none")
})

test("native display payloads are normalized before any switch", () => {
  assert.deepEqual(externalDisplayIds([{ id: 3 }, 4, -1, "x", null]), [3, 4])
  assert.deepEqual(externalDisplayIds(undefined), [])
})

test("config export and reset round-trip without touching sources", () => {
  const settings = { ...COCKPIT_SETTINGS_DEFAULTS, piperUrl: "http://192.168.1.5:10240", voiceEnabled: true }
  const exported = JSON.parse(exportCockpitSettings(settings))
  assert.equal(exported.piperUrl, settings.piperUrl)
  assert.equal(exported.voiceEnabled, true)
  assert.deepEqual(resetCockpitSettings(), COCKPIT_SETTINGS_DEFAULTS)
  assert.equal(resetCockpitSettings().piperUrl, "")
})

test("conversation windows default to 3 s silence and a 20 s listen window", () => {
  assert.equal(COCKPIT_SETTINGS_DEFAULTS.conversationSilenceMs, 3000)
  assert.equal(COCKPIT_SETTINGS_DEFAULTS.conversationListenMs, 20000)
  assert.equal(COCKPIT_SETTINGS_DEFAULTS.conversationBubble, true)
  assert.equal(normalizeConversationSilenceMs(undefined), 3000)
  assert.equal(normalizeConversationSilenceMs(4500), 5000)
  assert.equal(normalizeConversationSilenceMs(100), 1000)
  assert.equal(normalizeConversationSilenceMs(90000), 10000)
  assert.equal(normalizeConversationListenMs(undefined), 20000)
  assert.equal(normalizeConversationListenMs(12000), 10000)
  assert.equal(normalizeConversationListenMs(59000), 60000)
  assert.equal(normalizeConversationListenMs(1), 5000)
  assert.equal(normalizeConversationBubble(false), false)
  assert.equal(normalizeConversationBubble("yes"), true)
})

test("config export carries the conversation windows", () => {
  const settings = { ...COCKPIT_SETTINGS_DEFAULTS, conversationSilenceMs: 5000, conversationListenMs: 30000 }
  const exported = JSON.parse(exportCockpitSettings(settings))
  assert.equal(exported.conversationSilenceMs, 5000)
  assert.equal(exported.conversationListenMs, 30000)
  assert.equal(exported.conversationBubble, true)
})

test("voice type, rate and pitch default to the system voice at normal speed", () => {
  assert.equal(COCKPIT_SETTINGS_DEFAULTS.voiceType, "")
  assert.equal(COCKPIT_SETTINGS_DEFAULTS.voiceRate, 1)
  assert.equal(COCKPIT_SETTINGS_DEFAULTS.voicePitch, 1)
  assert.equal(normalizeVoiceType("  en-us-x-sfg-local  "), "en-us-x-sfg-local")
  assert.equal(normalizeVoiceType(undefined), "")
  assert.equal(normalizeVoiceRate(undefined), 1)
  assert.equal(normalizeVoiceRate(1.34), 1.3)
  assert.equal(normalizeVoiceRate(0.1), 0.5)
  assert.equal(normalizeVoiceRate(9), 2)
  assert.equal(normalizeVoicePitch(0.76), 0.8)
  assert.equal(normalizeVoicePitch(3), 2)
})

test("config export includes the voice controls", () => {
  const settings = {
    ...COCKPIT_SETTINGS_DEFAULTS,
    voiceType: "com.apple.voice.compact.en-US.Samantha",
    voiceRate: 1.4,
    voicePitch: 0.9,
  }
  const exported = JSON.parse(exportCockpitSettings(settings))
  assert.equal(exported.voiceType, "com.apple.voice.compact.en-US.Samantha")
  assert.equal(exported.voiceRate, 1.4)
  assert.equal(exported.voicePitch, 0.9)
})
