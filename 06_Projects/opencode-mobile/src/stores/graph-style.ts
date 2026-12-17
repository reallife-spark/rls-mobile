import { create } from "zustand"
import * as SecureStore from "expo-secure-store"
import {
  GRAPH_STYLE_CONFIG_DEFAULTS,
  normalizeGraphStyleConfig,
  type GraphStyle,
  type GraphStyleConfig,
  type StarmapStyle,
} from "../lib/cockpit/graph-style"

const GRAPH_STYLE_KEY = "opencode_graph_style"

interface GraphStyleState {
  config: GraphStyleConfig
  loaded: boolean
  load: () => Promise<void>
  setGraph: (patch: Partial<GraphStyle>, repo: string | null) => Promise<void>
  setStarmap: (patch: Partial<StarmapStyle>, repo: string | null) => Promise<void>
  resetScope: (repo: string | null) => Promise<void>
}

function freshConfig(): GraphStyleConfig {
  return {
    defaults: { ...GRAPH_STYLE_CONFIG_DEFAULTS.defaults },
    repos: {},
    starmap: {
      defaults: { ...GRAPH_STYLE_CONFIG_DEFAULTS.starmap.defaults },
      repos: {},
    },
  }
}

async function persist(config: GraphStyleConfig) {
  await SecureStore.setItemAsync(GRAPH_STYLE_KEY, JSON.stringify(config))
}

/** Device-local graph appearance. rls-ui owns the server config; this store
 *  never writes it. */
export const useGraphStyle = create<GraphStyleState>((set, get) => ({
  config: freshConfig(),
  loaded: false,

  load: async () => {
    try {
      const raw = await SecureStore.getItemAsync(GRAPH_STYLE_KEY)
      if (raw) {
        set({ config: normalizeGraphStyleConfig(JSON.parse(raw) as unknown), loaded: true })
        return
      }
    } catch {
      // A corrupt blob falls back to the approved defaults.
    }
    set({ config: freshConfig(), loaded: true })
  },

  setGraph: async (patch, repo) => {
    const config = get().config
    const next: GraphStyleConfig = repo === null
      ? { ...config, defaults: { ...config.defaults, ...patch } }
      : { ...config, repos: { ...config.repos, [repo]: { ...(config.repos[repo] || {}), ...patch } } }
    set({ config: next })
    await persist(next).catch(() => {})
  },

  setStarmap: async (patch, repo) => {
    const config = get().config
    const next: GraphStyleConfig = repo === null
      ? { ...config, starmap: { ...config.starmap, defaults: { ...config.starmap.defaults, ...patch } } }
      : {
          ...config,
          starmap: {
            ...config.starmap,
            repos: { ...config.starmap.repos, [repo]: { ...(config.starmap.repos[repo] || {}), ...patch } },
          },
        }
    set({ config: next })
    await persist(next).catch(() => {})
  },

  resetScope: async (repo) => {
    const config = get().config
    const next: GraphStyleConfig = repo === null
      ? {
          defaults: { ...GRAPH_STYLE_CONFIG_DEFAULTS.defaults },
          repos: config.repos,
          starmap: { defaults: { ...GRAPH_STYLE_CONFIG_DEFAULTS.starmap.defaults }, repos: config.starmap.repos },
        }
      : {
          ...config,
          repos: Object.fromEntries(Object.entries(config.repos).filter(([key]) => key !== repo)),
          starmap: {
            ...config.starmap,
            repos: Object.fromEntries(Object.entries(config.starmap.repos).filter(([key]) => key !== repo)),
          },
        }
    set({ config: next })
    await persist(next).catch(() => {})
  },
}))
