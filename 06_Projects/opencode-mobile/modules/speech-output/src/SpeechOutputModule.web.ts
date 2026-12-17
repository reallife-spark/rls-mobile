import { NativeModule, registerWebModule } from "expo"
import type { SpeechVoice } from "./types"

// No native playback on web: callers fall back to a visible "unavailable"
// state rather than pretending the model spoke.
class SpeechOutputModule extends NativeModule {
  async playPcmAsync(_base64Wav: string): Promise<boolean> {
    return false
  }

  async speakAsync(
    _text: string,
    _language: string,
    _voiceId?: string,
    _rate?: number,
    _pitch?: number,
  ): Promise<boolean> {
    return false
  }

  async listVoicesAsync(): Promise<SpeechVoice[]> {
    return []
  }

  stop(): void {}
}

export default registerWebModule(SpeechOutputModule, "SpeechOutput")
