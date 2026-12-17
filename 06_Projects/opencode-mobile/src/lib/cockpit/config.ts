// Pure cockpit configuration helpers. The settings store owns persistence in
// the existing SETTINGS_KEY; these helpers keep defaults, export and reset
// testable without React Native or SecureStore.
//
// Nothing here writes view source or config files: overrides stay on device,
// matching the repo's Config override / Reset to repo default rule.

export type DisplaySwitchMode = "ask" | "off" | "always-when-foreground"

export interface CockpitSettings {
  daemonUrl: string
  piperUrl: string
  voiceEnabled: boolean
  voiceLanguage: string
  /** Platform TTS voice id. Empty means the engine's default voice. */
  voiceType: string
  /** Playback rate multiplier for platform TTS (1.0 is normal). */
  voiceRate: number
  /** Pitch multiplier for platform TTS (1.0 is the natural pitch). */
  voicePitch: number
  conversationMode: boolean
  conversationSilenceMs: number
  conversationListenMs: number
  conversationBubble: boolean
  displaySwitchMode: DisplaySwitchMode
}

export const COCKPIT_SETTINGS_DEFAULTS: CockpitSettings = {
  daemonUrl: "",
  piperUrl: "",
  voiceEnabled: false,
  voiceLanguage: "en-US",
  voiceType: "",
  voiceRate: 1,
  voicePitch: 1,
  conversationMode: false,
  // Turn-based hands-free defaults: 3 s of silence sends, then the reply is
  // followed by a 20 s window to answer.
  conversationSilenceMs: 3000,
  conversationListenMs: 20000,
  conversationBubble: true,
  displaySwitchMode: "ask",
}

export const DISPLAY_SWITCH_MODES: readonly DisplaySwitchMode[] = ["ask", "off", "always-when-foreground"]

export function normalizeDisplaySwitchMode(value: unknown): DisplaySwitchMode {
  return DISPLAY_SWITCH_MODES.find((mode) => mode === value) ?? COCKPIT_SETTINGS_DEFAULTS.displaySwitchMode
}

export const CONVERSATION_SILENCE = { min: 1000, max: 10000, step: 1000 } as const
export const CONVERSATION_LISTEN = { min: 5000, max: 60000, step: 5000 } as const
export const VOICE_RATE = { min: 0.5, max: 2, step: 0.1 } as const
export const VOICE_PITCH = { min: 0.5, max: 2, step: 0.1 } as const

function normalizeWindow(value: unknown, fallback: number, range: { min: number; max: number; step: number }): number {
  const number = typeof value === "number" && Number.isFinite(value) ? value : fallback
  const stepped = Math.round(number / range.step) * range.step
  return Math.min(range.max, Math.max(range.min, stepped))
}

/** Stepped multiplier with one decimal of precision (0.5 … 2.0). */
function normalizeMultiplier(value: unknown, fallback: number, range: { min: number; max: number; step: number }): number {
  const stepped = normalizeWindow(value, fallback, range)
  return Math.round(stepped * 10) / 10
}

export function normalizeVoiceType(value: unknown): string {
  return typeof value === "string" ? value.trim() : COCKPIT_SETTINGS_DEFAULTS.voiceType
}

export function normalizeVoiceRate(value: unknown): number {
  return normalizeMultiplier(value, COCKPIT_SETTINGS_DEFAULTS.voiceRate, VOICE_RATE)
}

export function normalizeVoicePitch(value: unknown): number {
  return normalizeMultiplier(value, COCKPIT_SETTINGS_DEFAULTS.voicePitch, VOICE_PITCH)
}

export function normalizeConversationSilenceMs(value: unknown): number {
  return normalizeWindow(value, COCKPIT_SETTINGS_DEFAULTS.conversationSilenceMs, CONVERSATION_SILENCE)
}

export function normalizeConversationListenMs(value: unknown): number {
  return normalizeWindow(value, COCKPIT_SETTINGS_DEFAULTS.conversationListenMs, CONVERSATION_LISTEN)
}

export function normalizeConversationBubble(value: unknown): boolean {
  return typeof value === "boolean" ? value : COCKPIT_SETTINGS_DEFAULTS.conversationBubble
}

export function resetCockpitSettings(): CockpitSettings {
  return { ...COCKPIT_SETTINGS_DEFAULTS }
}

/** Exportable snapshot: user-entered URLs and preferences only, never model output. */
export function exportCockpitSettings(settings: CockpitSettings): string {
  return JSON.stringify(
    {
      daemonUrl: settings.daemonUrl,
      piperUrl: settings.piperUrl,
      voiceEnabled: settings.voiceEnabled,
      voiceLanguage: settings.voiceLanguage,
      voiceType: normalizeVoiceType(settings.voiceType),
      voiceRate: normalizeVoiceRate(settings.voiceRate),
      voicePitch: normalizeVoicePitch(settings.voicePitch),
      conversationMode: settings.conversationMode,
      conversationSilenceMs: normalizeConversationSilenceMs(settings.conversationSilenceMs),
      conversationListenMs: normalizeConversationListenMs(settings.conversationListenMs),
      conversationBubble: normalizeConversationBubble(settings.conversationBubble),
      displaySwitchMode: normalizeDisplaySwitchMode(settings.displaySwitchMode),
    },
    null,
    2,
  )
}
