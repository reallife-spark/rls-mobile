// Pure helpers for the cockpit session seam, kept free of react-native so the
// host test runner can execute them.

/** The exact body the daemon login expects; the username is case-folded. */
export function loginBody(username: string, password: string): string {
  return JSON.stringify({ username: username.trim().toLowerCase(), password })
}

/** One-line service state for the admin chips. */
export function serviceLabel(service: string, status: string): string {
  return status === "on-demand" ? `${service} ·` : `${service} ${status}`
}

export type ServiceTone = "ready" | "degraded" | "disabled" | "idle"

export function serviceTone(status: string): ServiceTone {
  switch (status) {
    case "ready":
      return "ready"
    case "degraded":
      return "degraded"
    case "disabled":
      return "disabled"
    default:
      return "idle"
  }
}

/** True when a daemon request URL belongs to the signed-in cockpit origin. */
export function belongsToDaemon(url: string, daemonUrl: string): boolean {
  if (!daemonUrl) return false
  // Compare origins, not raw prefixes: a stored daemon URL with a path, a
  // trailing slash or different letter case must still match the requests the
  // app makes, or the session header silently disappears and every call 401s.
  try {
    const request = new URL(url)
    const daemon = new URL(daemonUrl)
    return request.origin === daemon.origin
  } catch {
    return url.startsWith(daemonUrl.replace(/\/+$/, ""))
  }
}

/**
 * Base URL the OpenCode SDK should use: the daemon's per-user proxy when the
 * connection belongs to the signed-in cockpit host, otherwise null (direct).
 * The SDK appends `/api/...`, and the daemon strips `/opencode`.
 */
export function openCodeProxyBase(daemonUrl: string, sessionDaemonUrl: string | null): string | null {
  if (!daemonUrl || !sessionDaemonUrl) return null
  const strip = (value: string) => value.replace(/\/+$/, "")
  if (strip(daemonUrl) !== strip(sessionDaemonUrl)) return null
  return `${strip(sessionDaemonUrl)}/opencode`
}
