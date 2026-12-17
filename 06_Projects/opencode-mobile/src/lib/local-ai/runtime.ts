// App-facing view of the LocalAi native module.
//
// One place decides what "available" means, so screens never branch on
// platform or on whether the runtime shipped. Everything here degrades to a
// null/empty answer instead of throwing, and only user actions (download,
// load, send) surface errors.
import { LocalAi } from "../../../modules/local-ai"
import type {
  LocalAiBackend,
  LocalAiDeviceProfile,
  LocalAiModelFile,
  LocalAiProgressEvent,
  LocalAiRuntimeState,
} from "../../../modules/local-ai"
import { SHIPPED_CONTEXT_TOKENS, modelById, modelDownloadUrl, type LocalModel, type LocalModelId } from "./catalog"

export type { LocalAiBackend, LocalAiDeviceProfile, LocalAiModelFile, LocalAiProgressEvent, LocalAiRuntimeState }

const UNAVAILABLE: LocalAiRuntimeState = {
  available: false,
  loaded: false,
  backend: null,
  modelId: null,
  error: null,
}

export function hasRuntime(): boolean {
  return LocalAi != null
}

export async function getDeviceProfile(): Promise<LocalAiDeviceProfile | null> {
  if (!LocalAi) return null
  try {
    return await LocalAi.getDeviceProfileAsync()
  } catch {
    return null
  }
}

export async function getRuntimeState(): Promise<LocalAiRuntimeState> {
  if (!LocalAi) return UNAVAILABLE
  try {
    return await LocalAi.getRuntimeStateAsync()
  } catch {
    return UNAVAILABLE
  }
}

export async function listInstalled(): Promise<LocalAiModelFile[]> {
  if (!LocalAi) return []
  try {
    return await LocalAi.listInstalledAsync()
  } catch {
    return []
  }
}

/** The installed file for a catalog model, if any. */
export function installedFile(
  files: LocalAiModelFile[],
  id: LocalModelId,
): LocalAiModelFile | undefined {
  return files.find((file) => file.modelId === id)
}

export async function downloadModel(model: LocalModel): Promise<void> {
  const url = modelDownloadUrl(model)
  if (!LocalAi) throw new Error("The local runtime is not in this build")
  if (!url) throw new Error("This model is not publicly downloadable")
  await LocalAi.downloadModelAsync(model.id, model.bundle, url, model.bytes)
}

export async function importModel(model: LocalModel): Promise<void> {
  if (!LocalAi) throw new Error("The local runtime is not in this build")
  await LocalAi.importModelAsync(model.id, model.bundle, model.bytes)
}

export async function cancelTransfer(): Promise<void> {
  await LocalAi?.cancelTransferAsync().catch(() => undefined)
}

export async function deleteModel(id: LocalModelId): Promise<void> {
  if (!LocalAi) return
  await LocalAi.deleteModelAsync(id)
}

/**
 * Loads a model into the engine. The engine falls back from GPU to CPU on its
 * own; the returned state says which accelerator actually took the work.
 */
export async function loadModel(
  id: LocalModelId,
  path: string,
  systemInstruction: string | null,
  preferGpu = false,
): Promise<LocalAiRuntimeState> {
  if (!LocalAi) throw new Error("The local runtime is not in this build")
  const model = modelById(id)
  if (!model) throw new Error("Unknown model")
  return LocalAi.loadModelAsync(id, path, contextTokensFor(id), systemInstruction, preferGpu)
}

/**
 * The GPU crash guard is written before the GPU engine is created and only
 * cleared by a completed GPU init. After a driver crash the next cold start
 * runs on the CPU instead of crashing again; this clears the guard for a
 * deliberate retry.
 */
export async function resetGpuGuard(): Promise<void> {
  await LocalAi?.resetGpuGuardAsync().catch(() => undefined)
}

function contextTokensFor(id: LocalModelId): number {
  const model = modelById(id)
  if (!model) return SHIPPED_CONTEXT_TOKENS
  // Small bundles publish a 1 K window; asking for more makes LiteRT-LM
  // reject the config, so the shipped window is capped by the model itself.
  return Math.min(SHIPPED_CONTEXT_TOKENS, model.contextTokens || SHIPPED_CONTEXT_TOKENS)
}

export async function unloadModel(): Promise<void> {
  await LocalAi?.unloadModelAsync().catch(() => undefined)
}

export async function sendMessage(
  text: string,
  imageUris: string[] = [],
  audioPaths: string[] = [],
): Promise<{ cancelled: boolean; tokenCount: number }> {
  if (!LocalAi) throw new Error("The local runtime is not in this build")
  return LocalAi.sendMessageAsync(text, imageUris, audioPaths)
}

export async function startRecording(): Promise<string> {
  if (!LocalAi) throw new Error("The local runtime is not in this build")
  const { path } = await LocalAi.startRecordingAsync()
  return path
}

export async function stopRecording(): Promise<{ path: string; durationMs: number }> {
  if (!LocalAi) throw new Error("The local runtime is not in this build")
  const result = await LocalAi.stopRecordingAsync()
  return { path: result.path, durationMs: result.durationMs }
}

export async function cancelRecording(): Promise<void> {
  await LocalAi?.cancelRecordingAsync().catch(() => undefined)
}

export async function hasMicrophonePermission(): Promise<boolean> {
  if (!LocalAi) return false
  try {
    return await LocalAi.hasMicrophonePermissionAsync()
  } catch {
    return false
  }
}

export async function stopGeneration(): Promise<void> {
  await LocalAi?.cancelGenerationAsync().catch(() => undefined)
}

/** Progress events for model transfers; returns an unsubscribe function. */
export function onModelProgress(listener: (event: LocalAiProgressEvent) => void): () => void {
  if (!LocalAi) return () => undefined
  const subscription = LocalAi.addListener("onModelProgress", listener)
  return () => subscription.remove()
}

/** Token events for the active turn; returns an unsubscribe function. */
export function onToken(listener: (text: string) => void): () => void {
  if (!LocalAi) return () => undefined
  const subscription = LocalAi.addListener("onToken", (event) => listener(event.text))
  return () => subscription.remove()
}
