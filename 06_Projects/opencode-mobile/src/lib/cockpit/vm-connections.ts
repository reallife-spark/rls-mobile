// Pure VM connection model for the cockpit VM workspace.
// No secrets are stored; VNC credentials are ephemeral (prompt/daemon-held).

export type VmConnectionKind = "docker" | "vm" | "vnc"

export interface VmEnvProfile {
  id: string
  label: string
  values: Record<string, string>
}

export interface VmConnection {
  id: string
  label: string
  kind: VmConnectionKind
  purpose: string
  repoId?: string
  workdir?: string
  envProfileId?: string
  createdAt: number
  lastUsedAt?: number
}

export interface VmConnectionInput {
  id?: string
  label?: string
  kind?: VmConnectionKind
  purpose?: string
  repoId?: string
  workdir?: string
  envProfileId?: string
  createdAt?: number
  lastUsedAt?: number
}

const KINDS: readonly VmConnectionKind[] = ["docker", "vm", "vnc"]

function asRecord(value: unknown): Record<string, unknown> | null {
  return !!value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function optionalText(value: unknown): string | undefined {
  const v = text(value)
  return v ? v : undefined
}

function kindOf(value: unknown): VmConnectionKind {
  return KINDS.includes(value as VmConnectionKind) ? value as VmConnectionKind : "docker"
}

export function normalizeVmConnection(input: VmConnectionInput, now = Date.now()): VmConnection | null {
  const id = text(input.id)
  const label = text(input.label)
  if (!id || !label) return null
  return {
    id,
    label,
    kind: kindOf(input.kind),
    purpose: text(input.purpose) || defaultPurpose(kindOf(input.kind)),
    ...(optionalText(input.repoId) ? { repoId: optionalText(input.repoId) } : {}),
    ...(optionalText(input.workdir) ? { workdir: optionalText(input.workdir) } : {}),
    ...(optionalText(input.envProfileId) ? { envProfileId: optionalText(input.envProfileId) } : {}),
    createdAt: typeof input.createdAt === "number" && Number.isFinite(input.createdAt) ? input.createdAt : now,
    ...(typeof input.lastUsedAt === "number" && Number.isFinite(input.lastUsedAt) ? { lastUsedAt: input.lastUsedAt } : {}),
  }
}

export function normalizeVmConnections(value: unknown, now = Date.now()): VmConnection[] {
  if (!Array.isArray(value)) return []
  const out: VmConnection[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const rec = asRecord(entry)
    if (!rec) continue
    const conn = normalizeVmConnection(rec as VmConnectionInput, now)
    if (!conn || seen.has(conn.id)) continue
    seen.add(conn.id)
    out.push(conn)
  }
  return out
}

export function defaultPurpose(kind: VmConnectionKind): string {
  if (kind === "docker") return "Managed container"
  if (kind === "vm") return "Managed VM"
  return "VNC control (visual)"
}

export function createVmConnection(input: VmConnectionInput, now = Date.now()): VmConnection | null {
  return normalizeVmConnection({
    ...input,
    id: text(input.id) || `vmc_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
  }, now)
}

export function upsertVmConnection(connections: readonly VmConnection[], input: VmConnectionInput, now = Date.now()): VmConnection[] {
  const next = createVmConnection(input, now) ?? normalizeVmConnection(input, now)
  if (!next) return [...connections]
  const idx = connections.findIndex((c) => c.id === next.id)
  if (idx < 0) return [...connections, next]
  const copy = [...connections]
  copy[idx] = { ...copy[idx], ...next, createdAt: copy[idx].createdAt }
  return copy
}

export function removeVmConnection(connections: readonly VmConnection[], id: string): VmConnection[] {
  return connections.filter((c) => c.id !== id)
}

export function markVmConnectionUsed(connections: readonly VmConnection[], id: string, now = Date.now()): VmConnection[] {
  return connections.map((c) => c.id === id ? { ...c, lastUsedAt: now } : c)
}

export function sortVmConnections(connections: readonly VmConnection[]): VmConnection[] {
  return [...connections].sort((a, b) => (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt))
}

export function redactVmConnectionForLog(connection: VmConnection): Record<string, unknown> {
  return { id: connection.id, label: connection.label, kind: connection.kind, purpose: connection.purpose }
}

// Env profiles never carry secrets; values are explicit non-secret env config.
export function normalizeEnvProfiles(value: unknown): VmEnvProfile[] {
  if (!Array.isArray(value)) return []
  const out: VmEnvProfile[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    const rec = asRecord(entry)
    if (!rec) continue
    const id = text(rec.id)
    const label = text(rec.label)
    if (!id || !label || seen.has(id)) continue
    const values: Record<string, string> = {}
    const raw = asRecord(rec.values)
    if (raw) {
      for (const [k, v] of Object.entries(raw)) {
        const key = text(k)
        const val = typeof v === "string" ? v : ""
        if (key && !/secret|token|password|key/i.test(key)) values[key] = val
      }
    }
    seen.add(id)
    out.push({ id, label, values })
  }
  return out
}
