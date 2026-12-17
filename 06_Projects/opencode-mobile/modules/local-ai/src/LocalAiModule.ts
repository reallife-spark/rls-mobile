import type { NativeModule } from "expo"

/** Accelerators this build can use. NPU is deliberately absent (ADR 0007). */
export type LocalAiBackend = "gpu" | "cpu"

export interface LocalAiDeviceProfile {
  /** False when the ABI has no LiteRT-LM native library (no v7a/x86 slice). */
  supported: boolean
  abis: string[]
  android: string
  sdkInt: number
  totalRamBytes: number
  cpuCores: number
  /** Free bytes on the volume that holds the model directory. -1 = unknown. */
  freeBytes: number
}

export interface LocalAiRuntimeState {
  available: boolean
  loaded: boolean
  backend: LocalAiBackend | null
  modelId: string | null
  error: string | null
}

export interface LocalAiModelFile {
  /** Catalog id (`gemma-4-e2b`), i.e. the models/ subdirectory name. */
  modelId: string
  bundle: string
  bytes: number
  path: string
}

export interface LocalAiProgressEvent {
  modelId: string
  received: number
  total: number
  fraction: number
}

export interface LocalAiTokenEvent {
  text: string
}

export interface LocalAiSendResult {
  cancelled: boolean
  tokenCount: number
}

export type LocalAiEvents = {
  onModelProgress: (event: LocalAiProgressEvent) => void
  onToken: (event: LocalAiTokenEvent) => void
  onRuntimeState: (event: LocalAiRuntimeState) => void
} & Record<string, (...args: any[]) => void>

export declare class LocalAiNative extends NativeModule<LocalAiEvents> {
  getDeviceProfileAsync(): Promise<LocalAiDeviceProfile>
  getRuntimeStateAsync(): Promise<LocalAiRuntimeState>
  listInstalledAsync(): Promise<LocalAiModelFile[]>
  downloadModelAsync(modelId: string, bundle: string, url: string, expectedBytes: number): Promise<{
    bytes: number
    path: string
  }>
  cancelTransferAsync(): Promise<void>
  deleteModelAsync(modelId: string): Promise<void>
  importModelAsync(
    modelId: string,
    bundle: string,
    expectedBytes: number,
  ): Promise<{ bytes: number; path: string }>
  loadModelAsync(
    modelId: string,
    path: string,
    maxNumTokens: number,
    systemInstruction: string | null,
    preferGpu: boolean,
  ): Promise<LocalAiRuntimeState>
  /** Clears the GPU crash guard so the next load may try the GPU again. */
  resetGpuGuardAsync(): Promise<void>
  unloadModelAsync(): Promise<LocalAiRuntimeState>
  sendMessageAsync(
    text: string,
    imageUris: string[],
    audioPaths: string[],
  ): Promise<LocalAiSendResult>
  cancelGenerationAsync(): Promise<void>
  /** Starts 16 kHz mono PCM capture; resolves with the WAV path. */
  startRecordingAsync(): Promise<{ path: string }>
  stopRecordingAsync(): Promise<{ path: string; durationMs: number; bytes: number }>
  cancelRecordingAsync(): Promise<void>
  hasMicrophonePermissionAsync(): Promise<boolean>
}
