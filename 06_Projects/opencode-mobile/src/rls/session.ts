import * as SecureStore from "expo-secure-store"
import { useSessionUi } from "../stores/session-ui"

import { belongsToDaemon, loginBody, openCodeProxyBase } from "./pure"
import { outcomeFromResponse, type LoginOutcome } from "./login"
import { effectiveDaemonUrl } from "../lib/cockpit/daemon-url"
import { useSettings } from "../stores/settings"

// The cockpit (rls-ui) is the identity provider for this app too: the same
// username and password that open /ui are sent to POST /api/auth/login, and
// the returned session token authenticates every daemon call. The connection
// form already collects those fields, so the app looks unchanged.

const SESSION_KEY = "rls_ui_session"
const ACTIVITY_KEY = "rls_last_active"

let signOutReason: "idle" | "user" | null = null

export interface RlsUser {
  id: string
  username: string
  displayName: string
  email?: string
  role: "admin" | "user"
  status: string
  workspaceRoot?: string
  mustChangePassword?: boolean
  totpEnabled?: boolean
}

export type SignInResult = LoginOutcome

export interface RlsSession {
  token: string
  user: RlsUser
  daemonUrl: string
}

let cached: RlsSession | null = null
let lastError: string | null = null
let loading: Promise<RlsSession | null> | null = null
let lastAttemptReachedCockpit = false
// A failed sign-in is not the same as an unreachable daemon: only the former
// justifies dropping a cached session.
let lastFailureWasNetwork = false

/**
 * True when the last sign-in attempt reached an rls-ui daemon, even if it
 * rejected the password. Used to keep a cockpit account password out of
 * OpenCode Basic auth after a failed login.
 */
export function lastSignInReachedCockpit(): boolean {
  return lastAttemptReachedCockpit
}

export function currentSession(): RlsSession | null {
  return cached
}

export function sessionError(): string | null {
  return lastError
}

export function isCockpitAdmin(): boolean {
  return cached?.user.role?.toLowerCase() === "admin"
}

/** Await the persisted session (deduped). The daemon client uses this so the
 *  first request cannot race the restore and lose its header. */
export function ensureSession(): Promise<RlsSession | null> {
  return loadSession()
}

/** Restore the persisted session once per app start. */
export async function loadSession(): Promise<RlsSession | null> {
  if (cached) return cached
  if (loading) return loading
  loading = (async () => {
    try {
      const raw = await SecureStore.getItemAsync(SESSION_KEY)
      if (!raw) return null
      const parsed = JSON.parse(raw) as RlsSession
      if (!parsed?.token || !parsed?.daemonUrl) return null
      cached = parsed
      return cached
    } catch {
      return null
    } finally {
      loading = null
    }
  })()
  return loading
}

async function persist(session: RlsSession | null): Promise<void> {
  cached = session
  if (session) await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(session))
  else await SecureStore.deleteItemAsync(SESSION_KEY)
}

/** Resolve the daemon base the same way the cockpit leaves do. */
export function resolveDaemonUrl(connectionUrl: string): string {
  return effectiveDaemonUrl(useSettings.getState().daemonUrl, connectionUrl)
}

/**
 * Sign in with the connection's username and password. A server without the
 * cockpit daemon (a plain OpenCode server) simply fails here; the existing
 * OpenCode connection flow is unaffected.
 */
export async function signIn(connectionUrl: string, username: string, password: string): Promise<boolean> {
  const daemonUrl = resolveDaemonUrl(connectionUrl)
  if (!daemonUrl) return false
  return (await signInAt(daemonUrl, username, password)).kind === "ok"
}

/** Sign in against an explicit daemon base (the Settings form). */
export async function signInAt(
  daemonUrl: string,
  username: string,
  password: string,
  code?: string,
): Promise<LoginOutcome> {
  // A missing URL or credential is a configuration problem, never proof that
  // the daemon rejected a password: re-auth must not drop a live session over it.
  if (!daemonUrl || !username.trim() || !password) {
    lastFailureWasNetwork = true
    return { kind: "network" }
  }
  lastError = null
  lastFailureWasNetwork = false
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15_000)
  try {
    const body = code
      ? JSON.stringify({ ...JSON.parse(loginBody(username, password)), code: code.trim() })
      : loginBody(username, password)
    const response = await fetch(`${daemonUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-RLS-Client": "native" },
      body,
      signal: controller.signal,
    })
    // The rls-ui daemon answers with a JSON body and no challenge; a plain
    // OpenCode server rejects the path with a Basic challenge instead. That
    // difference decides whether the stored password belongs to a cockpit
    // account (never to be sent as OpenCode Basic auth) even when it is wrong.
    lastAttemptReachedCockpit = !response.headers.get("www-authenticate")
    const payload = (await response.json().catch(() => ({}))) as {
      token?: string
      user?: RlsUser
      error?: string
      code?: string
      retryAfter?: number
    }
    const outcome = outcomeFromResponse(response.status, payload, response.headers.get("retry-after"))
    if (outcome.kind !== "ok") {
      lastError = payload.error ?? outcome.kind
      lastFailureWasNetwork = outcome.kind === "network"
      return outcome
    }
    if (!payload.token || !payload.user) {
      lastError = "sign-in response was incomplete"
      return { kind: "server" }
    }
    await persist({ token: payload.token, user: payload.user, daemonUrl })
    signOutReason = null
    // A fresh sign-in is activity: without this the idle checker signs the
    // just-restored session out again on its next 30-second pass.
    await touchActivity()
    // The login response omits the per-user flags; refresh them so the TOTP
    // screen knows the account is already enrolled.
    await verifySession().catch(() => undefined)
    useSessionUi.getState().unlock()
    return { kind: "ok" }
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
    lastFailureWasNetwork = true
    return { kind: "network" }
  } finally {
    clearTimeout(timer)
  }
}

/** Record a real interaction. The idle policy reads this timestamp. */
export async function touchActivity(at: number = Date.now()): Promise<void> {
  await SecureStore.setItemAsync(ACTIVITY_KEY, String(at)).catch(() => undefined)
}

/** Last interaction, or null when the app has never recorded one. */
export async function lastActivity(): Promise<number | null> {
  const raw = await SecureStore.getItemAsync(ACTIVITY_KEY).catch(() => null)
  const value = raw ? Number(raw) : Number.NaN
  return Number.isFinite(value) ? value : null
}

/** Why the session ended, for the UI to explain itself. */
export function lastSignOutReason(): "idle" | "user" | null {
  return signOutReason
}

/**
 * Sign out on this device and revoke the server session. Revocation deletes
 * only the session row, so server-side work (agents, PTYs, long tool calls)
 * keeps running; it must never be confused with stopping the daemon.
 */
export async function signOutLocal(reason: "idle" | "user" = "user"): Promise<void> {
  const session = cached
  signOutReason = reason
  await persist(null)
  if (reason === "idle") useSessionUi.getState().lock()
  if (!session) return
  // Best-effort but awaited: the app may be backgrounded right after an idle
  // lock, and a fire-and-forget request would be killed with it.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3_000)
  try {
    await fetch(`${session.daemonUrl}/api/auth/logout`, {
      method: "POST",
      headers: { "X-RLS-Token": session.token },
      signal: controller.signal,
    })
  } catch {
    // Offline is acceptable; the session row still expires on its own.
  } finally {
    clearTimeout(timer)
  }
}

export async function signOut(): Promise<void> {
  await signOutLocal("user")
}

/** Drop a session the daemon has rejected (expired or revoked). */
export async function invalidate(): Promise<void> {
  if (cached) await persist(null)
}

export function sessionHeaders(): Record<string, string> {
  return cached ? { "X-RLS-Token": cached.token } : {}
}

/**
 * Attach the cockpit session to every request that targets the daemon. The
 * app has many daemon call sites (files, graph, telemetry, desktop, tokenize),
 * so the header is installed once at the transport instead of at each one.
 */
export function installSessionFetch(): void {
  const global = globalThis as unknown as { __rlsSessionFetch?: boolean; fetch: typeof fetch }
  if (global.__rlsSessionFetch) return
  global.__rlsSessionFetch = true
  const original = global.fetch.bind(globalThis)
  global.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const session = cached
    const isRequest = typeof Request !== "undefined" && input instanceof Request
    const url =
      typeof input === "string"
        ? input
        : isRequest
          ? (input as Request).url
          : String(input)
    if (session && belongsToDaemon(url, session.daemonUrl)) {
      const headers = new Headers(init?.headers ?? (isRequest ? (input as Request).headers : undefined))
      if (!headers.has("X-RLS-Token")) headers.set("X-RLS-Token", session.token)
      return original(input, { ...init, headers })
    }
    return original(input, init)
  }) as typeof fetch
}

/** WebSocket handshake headers for the daemon streams. */
export function websocketSessionHeaders(): Record<string, string> {
  const session = cached
  if (!session) return {}
  return { "X-RLS-Token": session.token }
}

/**
 * React Native's WebSocket accepts handshake headers as a third argument, but
 * the bundled type definition only declares two. This wrapper keeps the token
 * out of the call sites and the cast in one documented place.
 */
export function openDaemonSocket(url: string): WebSocket {
  const Ctor = WebSocket as unknown as new (
    target: string,
    protocols?: string | string[] | null,
    options?: { headers?: Record<string, string> },
  ) => WebSocket
  return new Ctor(url, null, { headers: websocketSessionHeaders() })
}

/**
 * Mint a single-use ticket for a WebSocket the app cannot give a header to
 * (the terminal runs inside a WebView). Returns null when there is no session.
 */
export async function fetchWsTicket(): Promise<string | null> {
  const session = cached
  if (!session) return null
  try {
    const response = await fetch(`${session.daemonUrl}/api/auth/ws-ticket`, { method: "POST" })
    if (!response.ok) return null
    const payload = (await response.json()) as { ticket?: string }
    return payload.ticket ?? null
  } catch {
    return null
  }
}

/**
 * The OpenCode SDK base for a connection. With a cockpit session on the same
 * host the calls go through the daemon's per-user proxy, so each user reaches
 * their own instance and no Basic password is needed; otherwise the direct
 * server URL is used.
 */
export function openCodeBaseFor(connectionUrl: string): string | null {
  const session = cached
  if (!session) return null
  return openCodeProxyBase(resolveDaemonUrl(connectionUrl), session.daemonUrl)
}

export type SessionState = "ok" | "expired" | "offline" | "none"

/**
 * Confirm the cached session with the daemon. A 401 drops it (expired or
 * revoked); a network failure keeps it, so a flaky link does not sign the user
 * out.
 */
export async function verifySession(): Promise<SessionState> {
  const session = cached
  if (!session) return "none"
  try {
    const response = await fetch(`${session.daemonUrl}/api/auth/me`, {
      headers: sessionHeaders(),
    })
    if (response.status === 401) {
      // Keep the token: report the state and let the user sign in again.
      return "expired"
    }
    if (!response.ok) return "offline"
    const payload = (await response.json().catch(() => ({}))) as { user?: RlsUser; totpEnabled?: boolean }
    if (payload.user) {
      cached = { ...session, user: { ...payload.user, totpEnabled: payload.totpEnabled ?? payload.user.totpEnabled } }
      await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(cached))
    }
    return "ok"
  } catch {
    return "offline"
  }
}

/** Re-establish the session from the active connection's saved credentials. */
export async function refreshFromConnection(
  connectionUrl: string,
  username: string | undefined,
  password: string | null,
): Promise<boolean> {
  if (!username || !password) return false
  return signIn(connectionUrl, username, password)
}

export type ReauthOutcome = "ok" | "rejected" | "unreachable" | "sign-in-required"

/**
 * Sign in and report *why* it failed. A rejected password and an unreachable
 * daemon must not be treated alike: dropping a cached session because the phone
 * lost Wi-Fi for a second is how a device ends up permanently signed out.
 */
export async function signInOutcome(
  connectionUrl: string,
  username: string,
  password: string,
): Promise<ReauthOutcome> {
  const outcome = await signInAt(resolveDaemonUrl(connectionUrl), username, password)
  if (outcome.kind === "ok") return "ok"
  if (outcome.kind === "totp-required") return "sign-in-required"
  // Temporary conditions must not look like a rejected password: marking the
  // connection rejected would suppress the next automatic attempt.
  if (outcome.kind === "network" || outcome.kind === "rate-limited" || outcome.kind === "server") {
    return "unreachable"
  }
  return "rejected"
}

type ReauthHandler = () => Promise<ReauthOutcome>

let reauthHandler: ReauthHandler | null = null
let reauthInFlight: Promise<boolean> | null = null
let reauthStartedAt = 0
// A recovered session that still 401s (wrong daemon URL, revoked account) must
// not spin connect → 401 → sign in → connect forever.
const REAUTH_COOLDOWN_MS = 30_000

/**
 * Register how a rejected session is re-established. The connections store owns
 * the saved credentials, so it supplies the handler instead of this module
 * reaching into the store (which would be a cycle).
 */
export function setReauthHandler(handler: ReauthHandler | null): void {
  reauthHandler = handler
}

/**
 * Re-establish the cockpit session once. A 401 from the daemon means the token
 * expired or was revoked, not that the server rejected the credentials, so the
 * caller gets one chance to recover before telling the user anything.
 *
 * Concurrent callers share a single attempt: a reconnect storm (SSE, session
 * list, files) must not hammer the login endpoint.
 */
export async function attemptReauth(): Promise<boolean> {
  if (reauthInFlight) return reauthInFlight
  const handler = reauthHandler
  if (!handler) return false
  if (Date.now() - reauthStartedAt < REAUTH_COOLDOWN_MS) return false
  reauthStartedAt = Date.now()
  reauthInFlight = (async () => {
    try {
      const outcome = await handler()
      if (outcome === "ok") return true
      // Keep the cached token when the daemon could not be reached; it may
      // still be valid once the tunnel is back.
      // Never drop the token here. A rejected *login* is not proof the stored
      // session is dead, and deleting it turned one bad 401 into a sign-out
      // every time the app came back from the background.
      return false
    } catch {
      return false
    } finally {
      reauthInFlight = null
    }
  })()
  return reauthInFlight
}
