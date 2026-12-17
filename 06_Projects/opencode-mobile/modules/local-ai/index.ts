// Public entry point for the local LocalAi module.
//
// Android builds that ship `modules/local-ai` load the LiteRT-LM runtime;
// builds without it (web, older installs, simulator) resolve to `null` and
// every screen falls back to the "runtime missing" state instead of crashing.
import { requireOptionalNativeModule } from "expo-modules-core"
import type { LocalAiNative } from "./src/LocalAiModule"

export * from "./src/LocalAiModule"

export const LocalAi = requireOptionalNativeModule<LocalAiNative>("LocalAi")

export function hasLocalAiRuntime(): boolean {
  return LocalAi != null
}
