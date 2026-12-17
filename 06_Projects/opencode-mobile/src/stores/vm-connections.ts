import { create } from "zustand"
import * as SecureStore from "expo-secure-store"
import type { VmConnection, VmConnectionInput, VmEnvProfile } from "../lib/cockpit/vm-connections"
import {
  markVmConnectionUsed,
  normalizeEnvProfiles,
  normalizeVmConnections,
  removeVmConnection,
  upsertVmConnection,
} from "../lib/cockpit/vm-connections"

const VM_CONNECTIONS_KEY = "rls_vm_connections_v1"
const VM_PROFILES_KEY = "rls_vm_env_profiles_v1"

interface VmConnectionsState {
  loaded: boolean
  connections: VmConnection[]
  activeId: string | null
  profiles: VmEnvProfile[]
  load: () => Promise<void>
  saveConnection: (input: VmConnectionInput) => Promise<VmConnection | null>
  removeConnection: (id: string) => Promise<void>
  selectConnection: (id: string | null) => Promise<void>
  markUsed: (id: string) => Promise<void>
}

async function persist(connections: VmConnection[], activeId: string | null, profiles: VmEnvProfile[]) {
  await Promise.all([
    SecureStore.setItemAsync(VM_CONNECTIONS_KEY, JSON.stringify({ connections, activeId })),
    SecureStore.setItemAsync(VM_PROFILES_KEY, JSON.stringify({ profiles })),
  ])
}

export const useVmConnections = create<VmConnectionsState>((set, get) => ({
  loaded: false,
  connections: [],
  activeId: null,
  profiles: [],

  load: async () => {
    const [raw, rawProfiles] = await Promise.all([
      SecureStore.getItemAsync(VM_CONNECTIONS_KEY),
      SecureStore.getItemAsync(VM_PROFILES_KEY),
    ])
    const parsed = raw ? JSON.parse(raw) as { connections?: unknown; activeId?: unknown } : {}
    const parsedProfiles = rawProfiles ? JSON.parse(rawProfiles) as { profiles?: unknown } : {}
    const connections = normalizeVmConnections(parsed.connections)
    const profiles = normalizeEnvProfiles(parsedProfiles.profiles)
    const activeId = typeof parsed.activeId === "string" && connections.some((c) => c.id === parsed.activeId)
      ? parsed.activeId
      : (connections[0]?.id ?? null)
    set({ loaded: true, connections, activeId, profiles })
  },

  saveConnection: async (input) => {
    const now = Date.now()
    const connections = upsertVmConnection(get().connections, input, now)
    const saved = connections.find((c) => c.id === input.id) ?? connections[connections.length - 1] ?? null
    const activeId = get().activeId ?? saved?.id ?? null
    set({ connections, activeId })
    await persist(connections, activeId, get().profiles)
    return saved
  },

  removeConnection: async (id) => {
    const connections = removeVmConnection(get().connections, id)
    const activeId = get().activeId === id ? (connections[0]?.id ?? null) : get().activeId
    set({ connections, activeId })
    await persist(connections, activeId, get().profiles)
  },

  selectConnection: async (id) => {
    const activeId = id && get().connections.some((c) => c.id === id) ? id : null
    set({ activeId })
    await persist(get().connections, activeId, get().profiles)
  },

  markUsed: async (id) => {
    const connections = markVmConnectionUsed(get().connections, id, Date.now())
    set({ connections })
    await persist(connections, get().activeId, get().profiles)
  },
}))
