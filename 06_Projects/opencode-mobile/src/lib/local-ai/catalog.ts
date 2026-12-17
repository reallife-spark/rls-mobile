// Local AI model catalog and device-fit rules.
//
// The entries mirror Google AI Edge Gallery's own allowlist
// (`model_allowlists/<version>.json` in google-ai-edge/gallery) so the
// "fits this device" badge is a computed fact rather than a marketing claim:
// same bundle names, same byte sizes, same `minDeviceMemoryInGb` floors, same
// documented context lengths and input modalities.
//
// Pure module: no React, no Expo, no native import. Tested by
// `src/lib/local-ai/catalog.test.ts`.

export type LocalModelId =
  | "gemma-4-e2b"
  | "gemma-4-e4b"
  | "gemma-3n-e2b"
  | "gemma3-1b"
  | "qwen2.5-1.5b"

export interface LocalModel {
  id: LocalModelId
  /** Display name, exactly as Gallery names the model card. */
  name: string
  /** `.litertlm` bundle file name. */
  bundle: string
  /** HuggingFace repository that serves the bundle. */
  repo: string
  /** Immutable revision. Pinned: a branch name would change under the user. */
  revision: string
  /**
   * True when the repository serves the bundle without an account. The Gemma
   * 3n and Gemma 3 1B repos are gated on HuggingFace, so their bytes come
   * from a device copy (Gallery's store, or a file the user imports) instead
   * of a download — no token is ever requested.
   */
  publicDownload: boolean
  bytes: number
  /** Gallery's `minDeviceMemoryInGb`. Below this the model is not offered. */
  minRamGb: number
  /** Documented context window; 0 when the bundle does not publish one. */
  contextTokens: number
  image: boolean
  audio: boolean
  /** Preferred accelerator order for this bundle. NPU is deliberately absent. */
  accelerators: readonly ("gpu" | "cpu")[]
  /** Lower is preferred when several models fit. */
  rank: number
  licence: string
}

export const LOCAL_MODELS: readonly LocalModel[] = [
  {
    id: "gemma-4-e2b",
    name: "Gemma 4 E2B",
    bundle: "gemma-4-E2B-it.litertlm",
    repo: "litert-community/gemma-4-E2B-it-litert-lm",
    revision: "6e5c4f1e395deb959c494953478fa5cec4b8008f",
    publicDownload: true,
    bytes: 2_588_147_712,
    minRamGb: 8,
    contextTokens: 32_000,
    image: true,
    audio: true,
    accelerators: ["gpu", "cpu"],
    rank: 1,
    licence: "Gemma Terms of Use",
  },
  {
    id: "gemma-4-e4b",
    name: "Gemma 4 E4B",
    bundle: "gemma-4-E4B-it.litertlm",
    repo: "litert-community/gemma-4-E4B-it-litert-lm",
    revision: "28299f30ee4d43294517a4ac93abd6163412f07f",
    publicDownload: true,
    bytes: 3_659_530_240,
    minRamGb: 12,
    contextTokens: 32_000,
    image: true,
    audio: true,
    accelerators: ["gpu", "cpu"],
    rank: 2,
    licence: "Gemma Terms of Use",
  },
  {
    id: "gemma-3n-e2b",
    name: "Gemma 3n E2B",
    bundle: "gemma-3n-E2B-it-int4.litertlm",
    repo: "google/gemma-3n-E2B-it-litert-lm",
    revision: "ba9ca88da013b537b6ed38108be609b8db1c3a16",
    publicDownload: false,
    bytes: 3_655_827_456,
    minRamGb: 8,
    contextTokens: 4_096,
    image: true,
    audio: true,
    accelerators: ["cpu", "gpu"],
    rank: 3,
    licence: "Gemma Terms of Use",
  },
  {
    id: "gemma3-1b",
    name: "Gemma 3 1B",
    bundle: "gemma3-1b-it-int4.litertlm",
    repo: "litert-community/Gemma3-1B-IT",
    revision: "42d538a932e8d5b12e6b3b455f5572560bd60b2c",
    publicDownload: false,
    bytes: 584_417_280,
    minRamGb: 6,
    contextTokens: 1_024,
    image: false,
    audio: false,
    accelerators: ["gpu", "cpu"],
    rank: 4,
    licence: "Gemma Terms of Use",
  },
  {
    id: "qwen2.5-1.5b",
    name: "Qwen2.5 1.5B",
    bundle: "Qwen2.5-1.5B-Instruct_multi-prefill-seq_q8_ekv4096.litertlm",
    repo: "litert-community/Qwen2.5-1.5B-Instruct",
    revision: "5e6e7a58d03777898b31330a15d2e0a5a9107de3",
    publicDownload: true,
    bytes: 1_597_922_856,
    minRamGb: 6,
    contextTokens: 4_096,
    image: false,
    audio: false,
    accelerators: ["gpu", "cpu"],
    rank: 5,
    licence: "Apache-2.0",
  },
] as const

/** Preferred model on an unknown device; the caller re-checks the fit. */
export const DEFAULT_MODEL_ID: LocalModelId = "gemma-4-e2b"

export function modelById(id: string | null | undefined): LocalModel | undefined {
  if (!id) return undefined
  return LOCAL_MODELS.find((model) => model.id === id)
}

/**
 * Direct download URL for a public bundle, or `null` when the repository is
 * gated. Pinned revision: the bytes on disk are checked against `bytes`, so
 * the URL must not move.
 */
export function modelDownloadUrl(model: LocalModel): string | null {
  if (!model.publicDownload) return null
  return `https://huggingface.co/${model.repo}/resolve/${model.revision}/${model.bundle}?download=true`
}

/**
 * Shipped context window, deliberately below the 32 K some bundles support
 * (ADR 0007): 11.1 GB of shared memory and sustained-decode heat are the
 * constraint, and the number moves only after measurement on the device.
 */
export const SHIPPED_CONTEXT_TOKENS = 8_000

/** Reply cap per turn, matching Gallery's default for these bundles. */
export const MAX_OUTPUT_TOKENS = 4_000

/**
 * Gallery's own rule: a model is offered when the device's total memory meets
 * or exceeds `minDeviceMemoryInGb`. `null` memory (web, simulator, permission
 * oddity) is "unknown", never "fits".
 */
export function fitsDevice(model: LocalModel, ramGb: number | null): boolean | null {
  if (ramGb === null || !Number.isFinite(ramGb)) return null
  return ramGb >= model.minRamGb
}

/** Best model that meets its memory floor, preferring lower `rank`. */
export function recommendedModel(ramGb: number | null): LocalModel | undefined {
  if (ramGb === null) return undefined
  return LOCAL_MODELS.filter((model) => fitsDevice(model, ramGb) === true).sort((a, b) => a.rank - b.rank)[0]
}

const GIB = 1024 ** 3

export function bytesToGib(bytes: number | null | undefined): number | null {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return null
  return bytes / GIB
}

/** "2.41 GiB" — binary units, one decimal below 10 GiB, none above. */
export function formatBytes(bytes: number): string {
  const gib = bytesToGib(bytes)
  if (gib === null) return "—"
  if (gib < 1) return `${Math.round(bytes / 1024 ** 2)} MiB`
  return `${gib < 10 ? gib.toFixed(2) : gib.toFixed(1)} GiB`
}

/** Human summary of what the model accepts, e.g. "text · image · audio". */
export function modalityLabel(model: LocalModel): string {
  const parts = ["text"]
  if (model.image) parts.push("image")
  if (model.audio) parts.push("audio")
  return parts.join(" · ")
}

export function contextLabel(model: LocalModel): string {
  if (model.contextTokens <= 0) return "—"
  const k = model.contextTokens / 1000
  const rounded = Math.round(k)
  // 4096 is "4 K" in every model card, not "4.1 K"; keep one decimal only
  // when the value is genuinely fractional.
  const text = Math.abs(k - rounded) < 0.15 ? String(rounded) : k.toFixed(1)
  return `${text} K context`
}
