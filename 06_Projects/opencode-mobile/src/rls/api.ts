import { currentSession } from "./session"

// Admin surface for the cockpit identity fan-out. It talks to the daemon the
// same way the web console does; the session header is added by the fetch
// wrapper installed in session.ts.

export interface RlsAdminService {
  service: string
  externalId?: string
  status: string
  permission: string
  detail?: string
}

export interface RlsAdminUser {
  id: string
  username: string
  displayName: string
  email?: string
  role: string
  status: string
  workspaceRoot?: string
  services?: RlsAdminService[]
}

export const SERVICE_ORDER = ["ui", "host", "gitea", "opencode", "office", "vm", "files", "terminal"]

export const SERVICE_PERMISSIONS: Record<string, string[]> = {
  ui: ["none", "write", "admin"],
  host: [],
  gitea: ["none", "read", "write", "admin"],
  opencode: ["none", "own"],
  office: ["none", "own"],
  vm: ["off", "on"],
  files: ["none", "own"],
  terminal: ["none", "own", "host"],
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const session = currentSession()
  if (!session) throw new Error("Not signed in to the cockpit")
  const response = await fetch(`${session.daemonUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers as Record<string, string> | undefined),
    },
  })
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (response.status === 401) {
    // Report, do not delete: the token may still be valid once the tunnel or
    // the daemon is back, and dropping it here signs the device out silently.
    throw new Error("Session expired; sign in again")
  }
  if (!response.ok) {
    throw new Error(typeof payload.error === "string" ? payload.error : `request failed (${response.status})`)
  }
  return payload as T
}

export function listUsers(): Promise<{ users: RlsAdminUser[] }> {
  return request("/api/admin/users")
}

export function createUser(body: {
  username: string
  displayName: string
  email: string
}): Promise<{
  user: RlsAdminUser
  temporaryPassword?: string
  sshPrivateKey?: string
  sshCommand?: string
  warnings?: string[]
}> {
  return request("/api/admin/users", { method: "POST", body: JSON.stringify(body) })
}

export function userAction(
  id: string,
  action: "disable" | "enable" | "reset-password" | "archive",
): Promise<{ temporaryPassword?: string }> {
  return request(`/api/admin/users/${encodeURIComponent(id)}/${action}`, { method: "POST" })
}

export function serviceAction(
  id: string,
  service: string,
  action: "retry" | "disable" | "enable" | "permission",
  permission?: string,
): Promise<unknown> {
  return request(
    `/api/admin/users/${encodeURIComponent(id)}/services/${encodeURIComponent(service)}/${action}`,
    {
      method: "POST",
      body: action === "permission" ? JSON.stringify({ permission }) : undefined,
    },
  )
}
