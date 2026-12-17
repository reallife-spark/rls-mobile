// Daemon URL resolution for the cockpit. The rls-ui daemon is loopback-only on
// the host; the phone reaches it through a phone-only WireGuard proxy on 8788.
// A configured Settings URL always wins; otherwise derive the proxy from the
// active opencode connection host.

export const DAEMON_PROXY_PORT = 8788

export function daemonUrlForConnection(baseUrl: string): string | null {
  const raw = baseUrl.trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (!url.hostname) return null
    const protocol = url.protocol === "https:" ? "https:" : "http:"
    return `${protocol}//${url.hostname}:${DAEMON_PROXY_PORT}`
  } catch {
    return null
  }
}

export function effectiveDaemonUrl(configured: string, connectionUrl: string): string {
  const explicit = configured.trim().replace(/\/+$/, "")
  if (explicit) {
    const derived = daemonUrlForConnection(connectionUrl)
    if (derived) {
      try {
        const configuredUrl = new URL(explicit)
        const connection = new URL(connectionUrl)
        // Migrate the old phone setting (same host, loopback daemon port) to
        // the WireGuard proxy; a direct 8787 from the phone cannot work.
        if (configuredUrl.hostname === connection.hostname && (configuredUrl.port === "8787" || configuredUrl.port === "")) {
          return derived
        }
      } catch {
        // Keep the explicit value; the caller will surface the failure.
      }
    }
    return explicit
  }
  return daemonUrlForConnection(connectionUrl) ?? ""
}
