import { NativeModule, requireNativeModule } from "expo"
import type { SpeechVoice } from "./types"

export type { SpeechVoice } from "./types"

declare class SpeechOutputModule extends NativeModule {
  playPcmAsync(base64Wav: string): Promise<boolean>
  speakAsync(
    text: string,
    language: string,
    voiceId?: string,
    rate?: number,
    pitch?: number,
  ): Promise<boolean>
  listVoicesAsync(): Promise<SpeechVoice[]>
  stop(): void
}

export default requireNativeModule<SpeechOutputModule>("SpeechOutput")
