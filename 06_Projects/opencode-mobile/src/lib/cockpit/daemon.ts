// Pure daemon capability seam. Files and spoken output stay in mock/fallback
// mode unless the configured daemon explicitly advertises the capability.

export interface DaemonCapabilities {
  files: boolean
  graph: boolean
  pty: boolean
  synthesize: boolean
  tokenize: boolean
}

export const NO_DAEMON_CAPABILITIES: DaemonCapabilities = {
  files: false,
  graph: false,
  pty: false,
  synthesize: false,
  tokenize: false,
}

export function capabilitiesUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/health`
}

/** An unnegotiated Piper URL is never fetched: the daemon must advertise the
 *  synthesize capability before the client talks to a synthesis endpoint. */
export function piperUrlForCapabilities(capabilities: DaemonCapabilities, configuredUrl: string): string {
  return capabilities.synthesize ? configuredUrl : ""
}

/** The reference health response uses exact capability names. Legacy object
 *  and flat payloads still require literal `true` for each capability. */
export function capabilitiesFromPayload(payload: unknown): DaemonCapabilities {
  if (!payload || typeof payload !== "object") return { ...NO_DAEMON_CAPABILITIES }
  const record = payload as Record<string, unknown>
  if (Array.isArray(record.capabilities)) {
    if (record.ok !== true) return { ...NO_DAEMON_CAPABILITIES }
    return {
      files: record.capabilities.includes("files"),
      graph: record.capabilities.includes("graph"),
      pty: record.capabilities.includes("pty"),
      synthesize: record.capabilities.includes("voice"),
      tokenize: record.capabilities.includes("tokenize"),
    }
  }
  const nested = record.capabilities && typeof record.capabilities === "object"
    ? (record.capabilities as Record<string, unknown>)
    : record
  return {
    files: nested.files === true,
    graph: nested.graph === true,
    pty: nested.pty === true,
    synthesize: nested.synthesize === true,
    tokenize: nested.tokenize === true,
  }
}

/** How a daemon response should be read by the UI. 401/403 means the cockpit
 *  session is missing or stale, which is not the same as an unreachable
 *  daemon: the first needs a sign-in, the second needs the tunnel. */
export function daemonAuthFromStatus(status: number): "ok" | "auth-required" {
  return status === 401 || status === 403 ? "auth-required" : "ok"
}

/** Merge caller headers over the session headers without dropping either. */
export function mergeDaemonHeaders(
  session: Record<string, string>,
  extra?: Record<string, string> | Headers,
): Record<string, string> {
  const merged: Record<string, string> = { ...session }
  if (!extra) return merged
  const entries = typeof (extra as Headers).forEach === "function"
    ? (() => {
        const out: Array<[string, string]> = []
        ;(extra as Headers).forEach((value, key) => out.push([key, value]))
        return out
      })()
    : Object.entries(extra as Record<string, string>)
  for (const [key, value] of entries) merged[key] = value
  return merged
}
