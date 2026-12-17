// Pure helpers for the daemon desktop-sandbox API used by the VM workspace.

export type VmKind = "docker" | "vm" | "vnc"

export interface DesktopSandbox {
  id: string
  seat: string
  status: string
  proxyUrl: string
  driver?: string
  kind?: VmKind
  label?: string
}

export interface VmContextEnvelope {
  connectionId?: string
  kind: VmKind
  purpose?: string
  repo?: string
  directory?: string
  workspace: "vm"
  envProfile?: Record<string, string>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

export function desktopSandboxesFromPayload(payload: unknown): DesktopSandbox[] {
  if (!isRecord(payload) || !Array.isArray(payload.sandboxes)) return []
  const sandboxes: DesktopSandbox[] = []
  for (const entry of payload.sandboxes) {
    if (!isRecord(entry)) continue
    const { id, seat, status, proxyUrl, driver, kind, label } = entry
    if (typeof id !== "string" || !id || typeof proxyUrl !== "string" || !proxyUrl) continue
    sandboxes.push({
      id,
      seat: typeof seat === "string" && seat.trim() ? seat.trim() : id,
      status: typeof status === "string" ? status : "unknown",
      proxyUrl,
      ...(typeof driver === "string" && driver !== "none" ? { driver } : {}),
      ...(kind === "docker" || kind === "vm" || kind === "vnc" ? { kind } : {}),
      ...(typeof label === "string" && label.trim() ? { label: label.trim() } : {}),
    })
  }
  return sandboxes
}

/** The daemon returns an http(s) proxy URL; noVNC needs ws(s). */
export function vncWebSocketUrl(proxyUrl: string): string | null {
  const raw = proxyUrl.trim()
  if (!raw) return null
  if (raw.startsWith("ws://") || raw.startsWith("wss://")) return raw
  if (raw.startsWith("http://")) return `ws://${raw.slice("http://".length)}`
  if (raw.startsWith("https://")) return `wss://${raw.slice("https://".length)}`
  return null
}

export function daemonBase(daemonUrl: string): string {
  return daemonUrl.replace(/\/+$/, "")
}

export async function fetchDesktopSandboxes(daemonUrl: string, connectionId?: string, signal?: AbortSignal): Promise<DesktopSandbox[]> {
  const base = daemonBase(daemonUrl)
  const url = connectionId ? `${base}/api/desktop/sandboxes?connection=${encodeURIComponent(connectionId)}` : `${base}/api/desktop/sandboxes`
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`desktop ${response.status}`)
  return desktopSandboxesFromPayload(await response.json())
}

export async function connectDesktopSandbox(daemonUrl: string, envelope: VmContextEnvelope, signal?: AbortSignal): Promise<DesktopSandbox | null> {
  const base = daemonBase(daemonUrl)
  // Best-effort: prefer explicit connect endpoint; fall back to existing sandbox list.
  try {
    const response = await fetch(`${base}/api/desktop/connect`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(envelope),
      signal,
    })
    if (response.ok) {
      const payload = await response.json()
      const list = desktopSandboxesFromPayload(payload)
      if (list[0]) return list[0]
      if (isRecord(payload) && isRecord(payload.sandbox)) return desktopSandboxesFromPayload({ sandboxes: [payload.sandbox] })[0] ?? null
    }
  } catch {
    // fall through
  }
  const sandboxes = await fetchDesktopSandboxes(daemonUrl, envelope.connectionId, signal)
  return sandboxes[0] ?? null
}

export async function detachDesktopSandbox(daemonUrl: string, sandboxId: string): Promise<boolean> {
  const base = daemonBase(daemonUrl)
  try {
    const response = await fetch(`${base}/api/desktop/${encodeURIComponent(sandboxId)}/detach`, { method: "POST" })
    if (response.ok) return true
  } catch {}
  return false
}

export async function setDesktopDriver(daemonUrl: string, sandboxId: string, driver: "human" | "ai" | "none"): Promise<boolean> {
  const base = daemonBase(daemonUrl)
  // Best-effort to daemon; actual endpoint name may differ by adapter.
  for (const path of [
    `/api/desktop/${encodeURIComponent(sandboxId)}/input-mode`,
    `/api/desktop/${encodeURIComponent(sandboxId)}/driver`,
  ]) {
    try {
      const response = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ driver }),
      })
      if (response.ok) return true
    } catch {}
  }
  return false
}
