// Pure spoken-output helpers. The fixtures here are the same as the computer
// bridge's internal/speech/sanitize.go test: fenced blocks become a spoken
// placeholder, markdown decoration is stripped, and the result is trimmed.

export function sanitizeForSpeech(markdown: string): string {
  const withoutCode = markdown.replace(/```[\s\S]*?```/g, " Code block omitted. ")
  return withoutCode.replace(/[*`#_]/g, "").trim()
}

export function synthesizeUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/synthesize`
}

// Piper worker's raw output contract: 22050 Hz, mono, signed 16-bit PCM
// (whisper's Speak command plays it with `aplay -r 22050 -f S16_LE`). Mobile
// audio players need a container, so wrap the bytes in a minimal RIFF/WAVE.
export const PIPER_PCM = { sampleRate: 22050, channels: 1, bitsPerSample: 16 } as const

export function pcmToWav(
  pcm: Uint8Array,
  format: { sampleRate: number; channels: number; bitsPerSample: number } = PIPER_PCM,
): Uint8Array {
  const byteRate = format.sampleRate * format.channels * (format.bitsPerSample / 8)
  const blockAlign = format.channels * (format.bitsPerSample / 8)
  const wav = new Uint8Array(44 + pcm.length)
  const view = new DataView(wav.buffer)
  const ascii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  ascii(0, "RIFF")
  view.setUint32(4, 36 + pcm.length, true)
  ascii(8, "WAVE")
  ascii(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, format.channels, true)
  view.setUint32(24, format.sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, format.bitsPerSample, true)
  ascii(36, "data")
  view.setUint32(40, pcm.length, true)
  wav.set(pcm, 44)
  return wav
}

const BASE64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

export function bytesToBase64(bytes: Uint8Array): string {
  let result = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = bytes[i + 1]
    const c = bytes[i + 2]
    result += BASE64_CHARS[a >> 2]
    result += BASE64_CHARS[((a & 0x03) << 4) | ((b ?? 0) >> 4)]
    result += b === undefined ? "=" : BASE64_CHARS[((b & 0x0f) << 2) | ((c ?? 0) >> 6)]
    result += c === undefined ? "=" : BASE64_CHARS[c & 0x3f]
  }
  return result
}

export type SessionStatusName = "idle" | "busy" | "retry" | string | undefined

export interface SpeakGate {
  previous: SessionStatusName
  current: SessionStatusName
  aborted: boolean
  errored: boolean
  enabled: boolean
  hasText: boolean
}

/** Only a genuine busy -> idle completion speaks. Aborted and errored runs
 *  also end idle, so they must be rejected before the transition is used. */
export function shouldSpeakOnIdle(gate: SpeakGate): boolean {
  return (
    gate.enabled &&
    gate.previous === "busy" &&
    gate.current === "idle" &&
    !gate.aborted &&
    !gate.errored &&
    gate.hasText
  )
}

interface SpeechPart {
  type?: string
  text?: string
}

interface SpeechMessage {
  id: string
  role: string
}

/** Latest visible assistant text, used as synthesis input when a run ends. */
export function latestAssistantText(
  messages: readonly SpeechMessage[] | undefined,
  parts: Record<string, readonly SpeechPart[] | undefined> | undefined,
): string {
  if (!messages || !parts) return ""
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    if (message.role !== "assistant") continue
    const text = (parts[message.id] || [])
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text as string)
      .join("\n")
      .trim()
    if (text) return text
  }
  return ""
}
