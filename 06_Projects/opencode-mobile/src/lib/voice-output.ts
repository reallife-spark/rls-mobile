// Runtime spoken-output adapter. Piper first, platform TTS second. Pure
// packaging/sanitizing/gating lives in spoken-output.ts so it can be tested on
// this host without React Native or audio hardware.

import { playPcmAsync, speakAsync, stopSpeaking } from "../../modules/speech-output"
import { bytesToBase64, pcmToWav, sanitizeForSpeech, synthesizeUrl } from "./spoken-output"

export type SpokenVia = "disabled" | "empty" | "piper" | "os" | "unavailable"

export interface VoiceOutputOptions {
  enabled: boolean
  /** The daemon must explicitly advertise `synthesize`. The URL is not a
   *  capability: an arbitrary settings value is never fetched when false. */
  canSynthesize: boolean
  piperUrl: string
  language: string
  /** Platform TTS voice id; empty keeps the engine default. */
  voiceType?: string
  /** Platform TTS rate multiplier (1.0 normal). */
  rate?: number
  /** Platform TTS pitch multiplier (1.0 natural). */
  pitch?: number
  fetchImpl?: typeof fetch
}

const MAX_PCM_BYTES = 32 * 1024 * 1024

export async function speakAnswer(markdown: string, options: VoiceOutputOptions): Promise<SpokenVia> {
  if (!options.enabled) return "disabled"
  const spoken = sanitizeForSpeech(markdown)
  if (!spoken) return "empty"

  // Piper is reached only after capability negotiation and through an
  // explicitly configured trusted-network URL. Any failure is a fallback
  // signal, never a conversation error.
  if (options.canSynthesize && options.piperUrl) {
    try {
      const fetcher = options.fetchImpl ?? fetch
      const response = await fetcher(synthesizeUrl(options.piperUrl), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: spoken }),
      })
      if (response.ok) {
        const pcm = new Uint8Array(await response.arrayBuffer())
        if (pcm.byteLength > 0 && pcm.byteLength <= MAX_PCM_BYTES) {
          const played = await playPcmAsync(bytesToBase64(pcmToWav(pcm)))
          if (played) return "piper"
        }
      }
    } catch {
      // Fall through to the platform engine.
    }
  }

  try {
    if (await speakAsync(spoken, options.language, options.voiceType, options.rate, options.pitch)) return "os"
  } catch {
    // No audio output available; report the honest state.
  }
  return "unavailable"
}

/** Mute / unmount: a long reply must not follow the user off the screen. */
export function stopSpokenAudio(): void {
  stopSpeaking()
}
