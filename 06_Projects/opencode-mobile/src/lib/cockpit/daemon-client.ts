// One request path for every daemon call.
//
// Files, Graph, Studio, Context and Telemetry each used to call fetch() (or a
// WebSocket) themselves, with their own header, timeout and error handling.
// That is how a single missed `X-RLS-Token` turned "files" into an empty mock
// tree: the pane had no way to tell a missing session from a missing daemon.
//
// Everything that talks to the daemon goes through here:
//   - the cockpit session is awaited, then attached as X-RLS-Token;
//   - one timeout policy instead of 8 s here and 30 s there;
//   - 401/403 is classified as `auth-required`, never as "offline";
//   - WebSockets mint a single-use ticket when a session exists, so they do
//     not depend on the platform forwarding custom handshake headers.

import { currentSession, ensureSession, fetchWsTicket, openDaemonSocket, sessionHeaders } from "../../rls/session"
import { daemonAuthFromStatus, mergeDaemonHeaders } from "./daemon"

export type DaemonAuth = "ok" | "auth-required"

export const DAEMON_TIMEOUT_MS = 15_000

export interface DaemonResult {
  response: Response
  auth: DaemonAuth
}

/** Fetch a daemon URL with the session attached and a bounded timeout. */
export async function daemonFetch(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DAEMON_TIMEOUT_MS,
): Promise<DaemonResult> {
  // loadSession() is deduped, so the first daemon request waits for the saved
  // session instead of racing it and taking a 401 for a missing header.
  await ensureSession()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const external = init.signal
  const forwardAbort = () => controller.abort()
  external?.addEventListener("abort", forwardAbort)
  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: mergeDaemonHeaders(sessionHeaders(), init.headers as Record<string, string> | Headers | undefined),
    })
    return { response, auth: daemonAuthFromStatus(response.status) }
  } finally {
    external?.removeEventListener("abort", forwardAbort)
    clearTimeout(timer)
  }
}

/** Convenience: parsed JSON with the auth verdict, or null when unparsable. */
export async function daemonJson(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DAEMON_TIMEOUT_MS,
): Promise<{ response: Response; auth: DaemonAuth; data: unknown }> {
  const { response, auth } = await daemonFetch(url, init, timeoutMs)
  const data = await response.json().catch(() => null)
  return { response, auth, data }
}

/**
 * Open a daemon WebSocket. With a session, a single-use ticket is minted and
 * put in the query string; the daemon redeems it, which works regardless of
 * whether the platform forwards handshake headers. Without a session the
 * socket is opened anyway so the caller can render "sign in required".
 */
export async function daemonSocket(url: string): Promise<WebSocket> {
  if (!currentSession()) return openDaemonSocket(url)
  const ticket = await fetchWsTicket()
  if (!ticket) return openDaemonSocket(url)
  const separator = url.includes("?") ? "&" : "?"
  return openDaemonSocket(`${url}${separator}ticket=${encodeURIComponent(ticket)}`)
}
