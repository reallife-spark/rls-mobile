// Public entry point for spoken output. The native side plays a WAV-wrapped
// Piper PCM buffer first and falls back to the platform text-to-speech engine.
// Web and unlinked builds use src/SpeechOutputModule.web.ts and return false.
import SpeechOutputModule from "./src/SpeechOutputModule"
import type { SpeechVoice } from "./src/types"

export type { SpeechVoice } from "./src/types"

export default SpeechOutputModule

export async function playPcmAsync(base64Wav: string): Promise<boolean> {
  try {
    return await SpeechOutputModule.playPcmAsync(base64Wav)
  } catch {
    return false
  }
}

export async function speakAsync(
  text: string,
  language: string,
  voiceId?: string,
  rate?: number,
  pitch?: number,
): Promise<boolean> {
  try {
    return await SpeechOutputModule.speakAsync(text, language, voiceId, rate, pitch)
  } catch {
    return false
  }
}

/** Voices available to the platform engine; empty when speech is unavailable. */
export async function listVoicesAsync(): Promise<SpeechVoice[]> {
  try {
    return await SpeechOutputModule.listVoicesAsync()
  } catch {
    return []
  }
}

export function stopSpeaking(): void {
  try {
    SpeechOutputModule.stop()
  } catch {
    // Nothing to stop when the native module is absent.
  }
}
