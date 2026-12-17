import { create } from "zustand"
import * as SecureStore from "expo-secure-store"
import { DEFAULT_MODEL_ID, modelById, type LocalModelId } from "../lib/local-ai/catalog"
import {
  RETRIEVAL_DEFAULTS,
  normalizeRetrieval,
  withSource,
  type RetrievalSettings,
  type RetrievalSource,
} from "../lib/local-ai/context-mode"
import { DEFAULT_CONTEXT_BUDGET, MAX_CONTEXT_BUDGET } from "../lib/local-ai/workplace-context"

export type { RetrievalSettings } from "../lib/local-ai/context-mode"

const STORE_KEY = "opencode_local_ai"

export interface LocalAiSettings {
  /** Master switch for the Local AI surface. Off keeps the tab read-only. */
  enabled: boolean
  /**
   * Workplace Context: let the local model read the active connection's
   * instruction, memory, plan and project files, plus the selected session's
   * transcript. Read at inference time; nothing is copied or uploaded.
   */
  workplaceContext: boolean
  /**
   * Full phone access: let the local model read device documents and media the
   * user picks through the platform picker (SAF / photo picker). Never a raw
   * filesystem sweep.
   */
  fullDeviceAccess: boolean
  /**
   * Experimental: run the model on the GPU. Off by default because the Adreno
   * Vulkan driver on the S24 faults after a GPU engine reports ready; the CPU
   * path is slower but stable. Enabling it is an informed opt-in.
   */
  useGpu: boolean
  /** Preferred model. `null` = none installed yet. */
  modelId: LocalModelId | null
  /**
   * Files the user unticked in the workspace context, keyed by session id and
   * absolute path. The builder never sends an excluded file.
   */
  excludedContext: Record<string, string[]>
  /** Estimated token budget for the workspace context, out of the model window. */
  contextBudget: number
  /**
   * Retrieval layers for the local chat. RAG and CAG are independent toggles;
   * both off (the default) keeps the legacy workplace-context behaviour, and
   * both on melds the layers — fused, or dual when the model window allows.
   */
  retrieval: RetrievalSettings
}

const DEFAULTS: LocalAiSettings = {
  enabled: true,
  // On by default: the point of this surface is the user's own workspace, and
  // the toggle is visible in Settings with a plain-language description.
  workplaceContext: true,
  // Off by default: device-wide file access is a different promise.
  fullDeviceAccess: false,
  useGpu: false,
  modelId: DEFAULT_MODEL_ID,
  excludedContext: {},
  contextBudget: DEFAULT_CONTEXT_BUDGET,
  retrieval: { ...RETRIEVAL_DEFAULTS, sources: [...RETRIEVAL_DEFAULTS.sources] },
}

interface LocalAiState extends LocalAiSettings {
  loaded: boolean
  load: () => Promise<void>
  setEnabled: (enabled: boolean) => Promise<void>
  setWorkplaceContext: (enabled: boolean) => Promise<void>
  setFullDeviceAccess: (enabled: boolean) => Promise<void>
  setUseGpu: (enabled: boolean) => Promise<void>
  setModelId: (id: LocalModelId | null) => Promise<void>
  setContextBudget: (tokens: number) => Promise<void>
  setRetrieval: (patch: Partial<RetrievalSettings>) => Promise<void>
  toggleRetrievalSource: (source: RetrievalSource, enabled: boolean) => Promise<void>
  toggleContextExcluded: (sessionId: string, absolutePath: string) => Promise<void>
  clearContextExclusions: (sessionId: string) => Promise<void>
}

function snapshot(state: LocalAiState): LocalAiSettings {
  return {
    enabled: state.enabled,
    workplaceContext: state.workplaceContext,
    fullDeviceAccess: state.fullDeviceAccess,
    useGpu: state.useGpu,
    modelId: state.modelId,
    excludedContext: state.excludedContext,
    contextBudget: state.contextBudget,
    retrieval: state.retrieval,
  }
}

async function persist(settings: LocalAiSettings): Promise<void> {
  await SecureStore.setItemAsync(STORE_KEY, JSON.stringify(settings))
}

/** Stored data may predate the current catalog; drop ids we no longer ship. */
export function mergeStoredLocalAi(parsed: Partial<LocalAiSettings> | null): LocalAiSettings {
  if (!parsed || typeof parsed !== "object") {
    return { ...DEFAULTS, retrieval: normalizeRetrieval(undefined) }
  }
  const storedModel = typeof parsed.modelId === "string" ? parsed.modelId : null
  const storedBudget = typeof parsed.contextBudget === "number" && Number.isFinite(parsed.contextBudget)
    ? Math.round(parsed.contextBudget)
    : DEFAULTS.contextBudget
  return {
    enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULTS.enabled,
    workplaceContext:
      typeof parsed.workplaceContext === "boolean" ? parsed.workplaceContext : DEFAULTS.workplaceContext,
    fullDeviceAccess:
      typeof parsed.fullDeviceAccess === "boolean" ? parsed.fullDeviceAccess : DEFAULTS.fullDeviceAccess,
    useGpu: typeof parsed.useGpu === "boolean" ? parsed.useGpu : DEFAULTS.useGpu,
    modelId: storedModel && modelById(storedModel) ? (storedModel as LocalModelId) : DEFAULTS.modelId,
    excludedContext: mergeExclusions(parsed.excludedContext),
    contextBudget: Math.min(MAX_CONTEXT_BUDGET, Math.max(512, storedBudget)),
    retrieval: normalizeRetrieval(parsed.retrieval),
  }
}

function mergeExclusions(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  const out: Record<string, string[]> = {}
  for (const [sessionId, paths] of Object.entries(value)) {
    if (!Array.isArray(paths)) continue
    const clean = paths.filter((path) => typeof path === "string" && path.startsWith("/"))
    if (clean.length > 0) out[sessionId] = clean
  }
  return out
}

export const useLocalAi = create<LocalAiState>((set, get) => ({
  ...DEFAULTS,
  loaded: false,

  load: async () => {
    try {
      const raw = await SecureStore.getItemAsync(STORE_KEY)
      const parsed = raw ? (JSON.parse(raw) as Partial<LocalAiSettings>) : null
      set({ ...mergeStoredLocalAi(parsed), loaded: true })
    } catch {
      // Unreadable store (first run, restored backup, key rotation): defaults
      // are safe because every permission is opt-in at the point of use.
      set({ loaded: true })
    }
  },

  setEnabled: async (enabled) => {
    set({ enabled })
    await persist({ ...snapshot(get()), enabled })
  },

  setWorkplaceContext: async (workplaceContext) => {
    set({ workplaceContext })
    await persist({ ...snapshot(get()), workplaceContext })
  },

  setFullDeviceAccess: async (fullDeviceAccess) => {
    set({ fullDeviceAccess })
    await persist({ ...snapshot(get()), fullDeviceAccess })
  },

  setUseGpu: async (useGpu) => {
    set({ useGpu })
    await persist({ ...snapshot(get()), useGpu })
  },

  setModelId: async (modelId) => {
    set({ modelId })
    await persist({ ...snapshot(get()), modelId })
  },

  setContextBudget: async (tokens) => {
    const contextBudget = Math.min(MAX_CONTEXT_BUDGET, Math.max(512, Math.round(tokens)))
    set({ contextBudget })
    await persist({ ...snapshot(get()), contextBudget })
  },

  setRetrieval: async (patch) => {
    const retrieval = normalizeRetrieval({ ...get().retrieval, ...patch })
    set({ retrieval })
    await persist({ ...snapshot(get()), retrieval })
  },

  toggleRetrievalSource: async (source, enabled) => {
    const retrieval = withSource(get().retrieval, source, enabled)
    set({ retrieval })
    await persist({ ...snapshot(get()), retrieval })
  },

  toggleContextExcluded: async (sessionId, absolutePath) => {
    const current = get().excludedContext
    const paths = current[sessionId] ?? []
    const nextPaths = paths.includes(absolutePath)
      ? paths.filter((path) => path !== absolutePath)
      : [...paths, absolutePath]
    const excludedContext = { ...current }
    if (nextPaths.length > 0) {
      excludedContext[sessionId] = nextPaths
    } else {
      delete excludedContext[sessionId]
    }
    set({ excludedContext })
    await persist({ ...snapshot(get()), excludedContext })
  },

  clearContextExclusions: async (sessionId) => {
    const excludedContext = { ...get().excludedContext }
    delete excludedContext[sessionId]
    set({ excludedContext })
    await persist({ ...snapshot(get()), excludedContext })
  },
}))
