import { create } from "zustand"
import { useConnections } from "./connections"
import type { Agent, Command, Skill } from "../lib/sdk"
import { chooseModelSelection } from "../lib/model-selection"

export interface ProviderModel {
  id: string
  name: string
  reasoning: boolean
  attachment: boolean
  limit?: { context: number; output: number }
  variants?: Record<string, { reasoningEffort?: string }>
}

export interface Provider {
  id: string
  name: string
  connected: boolean
  models: ProviderModel[]
}

interface ModelSelection {
  providerID: string
  modelID: string
}

function sameModel(left: ModelSelection | null, right: ModelSelection | null) {
  return left?.providerID === right?.providerID && left?.modelID === right?.modelID
}

interface CatalogState {
  agents: Agent[]
  commands: Command[]
  providers: Provider[]
  defaults: Record<string, string>
  // Discovered skills for the current location. Metadata only: the server
  // sends every SKILL.md body with the list, and nothing here needs it.
  skills: Skill[]
  skillsLoading: boolean
  skillsError: boolean
  // Current selections
  agent: string // agent name, e.g. "build"
  model: ModelSelection | null
  variant: string | null // model variant for reasoning effort (e.g. "low", "medium", "high")
  loaded: boolean

  // Actions
  load: (directory?: string) => Promise<void>
  loadSkills: (directory?: string, options?: { force?: boolean }) => Promise<void>
  setAgent: (name: string) => void
  setModel: (selection: ModelSelection | null) => void
  setVariant: (variant: string | null) => void
  cycleAgent: (direction?: 1 | -1) => void
}

// The skill list is expensive to fetch (about 1 MB for the shared library) and
// changes only when a SKILL.md is added or edited, so it is cached per
// server+directory. Opening the @ menu refetches only after the TTL or when the
// caller forces it.
const SKILL_CACHE_TTL_MS = 10 * 60 * 1000

interface SkillCacheEntry {
  at: number
  skills: Skill[]
}

const skillCache = new Map<string, SkillCacheEntry>()
const skillInflight = new Map<string, Promise<Skill[]>>()

function skillCacheKey(directory?: string): string {
  const base = useConnections.getState().clientBase?.baseUrl ?? ""
  return `${base}\u0000${directory ?? ""}`
}

export const useCatalog = create<CatalogState>((set, get) => ({
  agents: [],
  commands: [],
  providers: [],
  defaults: {},
  skills: [],
  skillsLoading: false,
  skillsError: false,
  agent: "",
  model: null,
  variant: null,
  loaded: false,

  load: async (directory) => {
    const connState = useConnections.getState()
    const client = directory
      ? (connState.clientForDirectory(directory) ?? connState.client)
      : connState.client
    if (!client) return

    const [agentResult, commandResult, providerResult] = await Promise.all([
      client.agent.list().catch(() => [] as Agent[]),
      client.command.list().catch(() => [] as Command[]),
      client.provider.list().catch(() => null),
    ])

    const agents = Array.isArray(agentResult) ? agentResult : []
    const commands = Array.isArray(commandResult) ? commandResult : []

    // Parse provider response: { all: [...], default: {...}, connected: [...] }
    const raw = providerResult
    const connected = new Set(Array.isArray(raw?.connected) ? raw.connected : [])
    const defaults = raw?.default || {}
    const providers: Provider[] = Array.isArray(raw?.all)
      ? raw.all
          .filter((p) => connected.has(p.id))
          .map((p) => ({
            id: p.id,
            name: p.name || p.id,
            connected: connected.has(p.id),
            models: Object.values(p.models || {})
              .filter((m) => m.status !== "deprecated")
              .map((m) => ({
                id: m.id,
                name: m.name || m.id,
                reasoning: m.reasoning ?? false,
                attachment: m.attachment ?? false,
                limit: m.limit,
                variants: m.variants,
              })),
          }))
          .filter((p) => p.models.length > 0)
      : []

    // Filter out hidden agents
    const visible = agents.filter((a) => !a.hidden)

    // Default agent
    const current = get().agent
    // Reset a stale agent that doesn't exist in this project (e.g. after
    // switching projects) instead of keeping a name the server will reject.
    const agent = current && visible.some((a) => a.name === current) ? current : visible[0]?.name || ""

    // Default model: keep valid existing selection; otherwise prefer connected
    // provider defaults, then first connected model; agent model is last fallback.
    const existing = get().model
    const defaultAgent = visible[0]
    const model = chooseModelSelection({
      providers,
      defaults,
      existing,
      agentModel: defaultAgent?.model || null,
    })

    set((state) => ({
      agents: visible,
      commands,
      providers,
      defaults,
      agent,
      model,
      variant: sameModel(state.model, model) ? state.variant : null,
      loaded: true,
    }))
  },

  // Loads the discovered skill list for a directory. Serves the cached list
  // inside the TTL, joins an in-flight request instead of duplicating it, and
  // fails soft: the @ menu shows "unavailable" but composing still works.
  loadSkills: async (directory, options) => {
    const key = skillCacheKey(directory)
    const cached = skillCache.get(key)
    if (!options?.force && cached && Date.now() - cached.at < SKILL_CACHE_TTL_MS) {
      set({ skills: cached.skills, skillsLoading: false, skillsError: false })
      return
    }

    const connState = useConnections.getState()
    const client = directory
      ? (connState.clientForDirectory(directory) ?? connState.client)
      : connState.client
    if (!client) return

    const pending = skillInflight.get(key)
    if (pending) {
      set({ skillsLoading: true })
      try {
        set({ skills: await pending, skillsLoading: false, skillsError: false })
      } catch {
        set({ skillsLoading: false, skillsError: true })
      }
      return
    }

    set({ skillsLoading: true, skillsError: false })
    const request = client.skill
      .list()
      .then((skills) => {
        skillCache.set(key, { at: Date.now(), skills })
        return skills
      })
      .finally(() => skillInflight.delete(key))
    skillInflight.set(key, request)
    try {
      set({ skills: await request, skillsLoading: false, skillsError: false })
    } catch {
      set({ skillsLoading: false, skillsError: true })
    }
  },

  setAgent: (name) => {
    const match = get().agents.find((a) => a.name === name)
    if (!match) return
    const model = match.model || get().model
    set((state) => ({
      agent: name,
      model,
      variant: sameModel(state.model, model) ? state.variant : null,
    }))
  },

  setModel: (selection) =>
    set((state) => ({
      model: selection,
      variant: sameModel(state.model, selection) ? state.variant : null,
    })),

  setVariant: (variant) => set({ variant }),

  cycleAgent: (direction = 1) => {
    const { agents, agent } = get()
    const primary = agents.filter((a) => a.mode === "primary" || a.mode === "all")
    if (primary.length < 2) return
    const idx = primary.findIndex((a) => a.name === agent)
    const next = (idx + direction + primary.length) % primary.length
    get().setAgent(primary[next].name)
  },
}))
