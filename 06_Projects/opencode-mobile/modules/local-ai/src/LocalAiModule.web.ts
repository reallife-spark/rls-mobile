import { NativeModule, registerWebModule } from "expo"
import type { LocalAiDeviceProfile, LocalAiModelFile, LocalAiRuntimeState, LocalAiSendResult } from "./LocalAiModule"

const UNSUPPORTED_STATE: LocalAiRuntimeState = {
  available: false,
  loaded: false,
  backend: null,
  modelId: null,
  error: null,
}

/**
 * Web has no LiteRT-LM runtime and no model storage. Every call answers with
 * the same "unavailable" shape the Android build returns on a missing module,
 * so screens never need a platform branch.
 */
class LocalAiWebModule extends NativeModule {
  async getDeviceProfileAsync(): Promise<LocalAiDeviceProfile> {
    return {
      supported: false,
      abis: [],
      android: "",
      sdkInt: 0,
      totalRamBytes: 0,
      cpuCores: 0,
      freeBytes: -1,
    }
  }

  async getRuntimeStateAsync(): Promise<LocalAiRuntimeState> {
    return UNSUPPORTED_STATE
  }

  async listInstalledAsync(): Promise<LocalAiModelFile[]> {
    return []
  }

  async downloadModelAsync(): Promise<{ bytes: number; path: string }> {
    throw new Error("Local AI is not available on web")
  }

  async cancelTransferAsync(): Promise<void> {}

  async deleteModelAsync(): Promise<void> {}

  async importModelAsync(): Promise<{ bytes: number; path: string }> {
    throw new Error("Local AI is not available on web")
  }

  async loadModelAsync(): Promise<LocalAiRuntimeState> {
    throw new Error("Local AI is not available on web")
  }

  async resetGpuGuardAsync(): Promise<void> {}

  async unloadModelAsync(): Promise<LocalAiRuntimeState> {
    return UNSUPPORTED_STATE
  }

  async sendMessageAsync(): Promise<LocalAiSendResult> {
    throw new Error("Local AI is not available on web")
  }

  async cancelGenerationAsync(): Promise<void> {}

  async startRecordingAsync(): Promise<{ path: string }> {
    throw new Error("Local AI is not available on web")
  }

  async stopRecordingAsync(): Promise<{ path: string; durationMs: number; bytes: number }> {
    throw new Error("Local AI is not available on web")
  }

  async cancelRecordingAsync(): Promise<void> {}

  async hasMicrophonePermissionAsync(): Promise<boolean> {
    return false
  }
}

export default registerWebModule(LocalAiWebModule, "LocalAi")
