import { create } from "zustand"
import * as SecureStore from "expo-secure-store"
import * as Crypto from "expo-crypto"
import type { ServerConnection, ConnectionType } from "../lib/types"
import { createClient, probeServer, type Client, type Project } from "../lib/sdk"
import type { ServerApi } from "../lib/api-detect"
import { AnalyticsEvent, classifyConnectionError, track, type ConnectionTestSource } from "../lib/analytics"
import { buildAuth } from "../lib/auth"
import { resolveUsableDirectory } from "../lib/connection-directory"
import {
  currentSession,
  ensureSession,
  lastSignInReachedCockpit,
  openCodeBaseFor,
  resolveDaemonUrl,
  setReauthHandler,
  signIn as signInCockpit,
  signInOutcome,
  type ReauthOutcome,
} from "../rls/session"
import { isAbsoluteDirectory, stripTrailingSlash } from "../lib/path-utils"

const CONNECTIONS_KEY = "opencode_connections"
const PASSWORDS_PREFIX = "opencode_password_"
const RECENT_DIRS_KEY = "opencode_recent_dirs"
const MAX_RECENT_DIRS = 10
// A bad IP (unreachable host, wrong port) otherwise hangs for the full 30s
// general request timeout before the user sees a "connection failed" error —
// a first-run bounce driver. The interactive connect flow can afford to fail
// faster since a real server responds to /global/health in well under a
// second; this does NOT affect the timeout used for real session traffic.
const CONNECTION_TEST_TIMEOUT_MS = 12_000

// Cached auth so we can create directory-scoped clients without async SecureStore lookups
interface ClientBase {
  baseUrl: string
  auth?: { username: string; password: string }
  api?: ServerApi
  sessionToken?: string
}

interface ConnectionsState {
  connections: ServerConnection[]
  activeConnection: ServerConnection | null
  client: Client | null
  clientBase: ClientBase | null
  currentProject: Project | null
  serverHome: string | null // Home directory on the server machine (for ~ expansion)
  recentDirectories: string[]
  isLoading: boolean
  error: string | null

  // Actions
  loadConnections: () => Promise<void>
  addConnection: (connection: Omit<ServerConnection, "id">, password?: string) => Promise<void>
  removeConnection: (id: string) => Promise<void>
  setActiveConnection: (id: string) => Promise<void>
  // `source` distinguishes the activation funnel (onboarding) from the edit
  // screen's Test button (edit_test) in analytics.
  testConnection: (
    connection: ServerConnection,
    source: ConnectionTestSource,
    password?: string,
  ) => Promise<{ ok: boolean; api?: ServerApi; serverVersion?: string; error?: string }>
  updateConnection: (id: string, updates: Partial<ServerConnection>, password?: string) => Promise<void>
  refreshProject: () => Promise<void>
  // Create a one-off client pointing at a specific directory (for cross-project operations).
  // Pass undefined to get a directory-less client that queries the server without project scope.
  clientForDirectory: (directory?: string) => Client | null
  // Switch the active connection's directory and reload
  switchDirectory: (directory?: string) => Promise<void>
  // Record a directory as recently used
  addRecentDirectory: (directory: string) => Promise<void>
}

function generateId(): string {
  return Crypto.randomUUID().replace(/-/g, "").slice(0, 16)
}

function buildClient(
  url: string,
  directory?: string,
  auth?: { username: string; password: string },
  api?: ServerApi,
  cockpit = false,
): { client: Client; base: ClientBase } {
  // A signed-in cockpit on this host routes the agent through its per-user
  // proxy: the daemon injects the instance's Basic credential and the user
  // gets their own instance instead of the shared admin server.
  const proxyBase = openCodeBaseFor(url)
  if (proxyBase) {
    const sessionToken = currentSession()?.token
    const base: ClientBase = { baseUrl: proxyBase, api, sessionToken }
    return { client: createClient({ baseUrl: proxyBase, directory, api, sessionToken }), base }
  }
  // A cockpit connection whose session is missing must not fall through to
  // Basic auth with the cockpit password: that password opens the cockpit, not
  // the OpenCode server, so the server answers 401 and the UI reports "rejected
  // your credentials" when only the session is missing. Leave the request
  // unauthenticated so the 401 can be recognised and repaired by re-signing in.
  if (cockpit) {
    const base: ClientBase = { baseUrl: url, api }
    return { client: createClient({ baseUrl: url, directory, api }), base }
  }
  const base: ClientBase = { baseUrl: url, auth, api }
  const client = createClient({ baseUrl: url, directory, auth, api })
  return { client, base }
}

// Decide which transport a connection needs. A recorded probe is reused; a
// connection saved before this existed (or saved while the server was down) is
// probed once here and the answer is written back onto the stored record. When
// the probe cannot classify the server we keep the previous behaviour (v2)
// instead of refusing to load a connection the user can still see and edit.
async function resolveApi(
  connection: ServerConnection,
  auth?: { username: string; password: string },
): Promise<{ api?: ServerApi; resolved: boolean }> {
  if (connection.api) return { api: connection.api, resolved: false }
  try {
    const identity = await probeServer({ baseUrl: connection.url, directory: connection.directory, auth })
    connection.api = identity.api
    connection.serverVersion = identity.version
    return { api: identity.api, resolved: true }
  } catch {
    return { api: undefined, resolved: false }
  }
}

// Build a client for a saved connection, but never let a directory the server
// has explicitly reported as missing poison the whole app. The probe is scoped
// to the saved directory; only `LocationNotFoundError` clears it, so an offline
// or auth failure keeps the user's valid choice intact.
async function resolveConnectionClient(
  connection: ServerConnection,
  password?: string,
): Promise<{ client: Client; base: ClientBase; needsPersist: boolean; clearedDirectory?: string }> {
  const storedPassword = password ?? (await SecureStore.getItemAsync(`${PASSWORDS_PREFIX}${connection.id}`))
  const auth = buildAuth(connection.username, storedPassword)
  // A cockpit password is never an OpenCode server credential, so probes on a
  // cockpit connection go out unauthenticated and ride the daemon session.
  const probeAuth = connection.cockpit ? undefined : auth
  const { api, resolved } = await resolveApi(connection, probeAuth)

  const previousDirectory = connection.directory
  const directory = await resolveUsableDirectory(connection.directory, async (candidate) => {
    const probe = createClient({ baseUrl: connection.url, directory: candidate, auth: probeAuth, api })
    await probe.project.current()
  })
  if (directory.cleared) connection.directory = undefined

  const built = buildClient(connection.url, directory.directory, probeAuth, api, connection.cockpit === true)
  return {
    ...built,
    needsPersist: resolved || directory.cleared,
    clearedDirectory: directory.cleared ? previousDirectory?.trim() : undefined,
  }
}

// Sign in to the cockpit before any OpenCode call is built from this
// connection. The stored password is the cockpit account, so `cockpit` is
// recorded to keep it out of OpenCode Basic auth (see buildClient).
async function signInCockpitFor(connection: ServerConnection, password: string | null): Promise<boolean> {
  if (!connection.username) return false
  // A live session already proves the cockpit login, and a password-only
  // retry cannot satisfy TOTP. Skip the retry and keep the session.
  const existing = currentSession()
  const daemon = resolveDaemonUrl(connection.url)
  if (existing && daemon && existing.daemonUrl.replace(/\/+$/, "") === daemon.replace(/\/+$/, "")) {
    connection.cockpit = true
    connection.cockpitRejected = false
    return true
  }
  // Once a connection is known to be a cockpit account, the app never sends
  // its password as OpenCode Basic auth and never retries password-only.
  if (connection.cockpit) {
    connection.cockpitRejected = false
    return false
  }
  if (!password) return false
  const outcome = await signInOutcome(connection.url, connection.username, password).catch(() => "unreachable" as const)
  // A rejected password still proves this is a cockpit daemon, so mark it and
  // never retry the account password as OpenCode Basic auth afterwards.
  if (outcome === "ok" || outcome === "sign-in-required" || lastSignInReachedCockpit()) {
    connection.cockpit = true
  }
  if (outcome === "ok") {
    connection.cockpitRejected = false
    await SecureStore.deleteItemAsync(`${PASSWORDS_PREFIX}${connection.id}`).catch(() => undefined)
    return true
  }
  if (outcome === "sign-in-required") {
    connection.cockpitRejected = false
    await SecureStore.deleteItemAsync(`${PASSWORDS_PREFIX}${connection.id}`).catch(() => undefined)
    return false
  }
  if (outcome === "rejected") {
    connection.cockpitRejected = true
    if (connection.cockpit) {
      await SecureStore.deleteItemAsync(`${PASSWORDS_PREFIX}${connection.id}`).catch(() => undefined)
    }
  }
  return false
}

// Fetch /project/current + /path AFTER the client is published to the store,
// so the SSE stream (which keys off `client` appearing) is not serialized
// behind two metadata requests it doesn't need (#189). `isCurrent` guards
// against a stale response clobbering state after a server switch mid-fetch:
// the metadata only lands if this client is still the active one.
async function fetchMetadataBehind(
  client: Client,
  isCurrent: () => boolean,
  apply: (project: Project | null, home: string | null) => void,
): Promise<void> {
  try {
    const [proj, paths] = await Promise.all([
      client.project.current().catch(() => null),
      client.path.get().catch(() => null),
    ])
    if (!isCurrent()) return
    apply(proj, paths?.home ?? null)
  } catch {
    // Server might be offline — metadata stays null, the client still works.
  }
}

export const useConnections = create<ConnectionsState>((set, get) => ({
  connections: [],
  activeConnection: null,
  client: null,
  clientBase: null,
  serverHome: null,
  currentProject: null,
  recentDirectories: [],
  isLoading: true,
  error: null,

  loadConnections: async () => {
    try {
      set({ isLoading: true, error: null })
      const [stored, recentRaw] = await Promise.all([
        SecureStore.getItemAsync(CONNECTIONS_KEY),
        SecureStore.getItemAsync(RECENT_DIRS_KEY),
      ])
      const connections: ServerConnection[] = stored ? JSON.parse(stored) : []
      const parsedRecent: unknown = recentRaw ? JSON.parse(recentRaw) : []
      // Drop legacy bare labels ("home") persisted by older builds; they are
      // project names, not server locations.
      let recentDirectories: string[] = Array.isArray(parsedRecent)
        ? parsedRecent.filter((dir): dir is string => typeof dir === "string" && isAbsoluteDirectory(dir))
        : []

      // Find active connection
      const active = connections.find((c) => c.active) || null

      // Create client for active connection
      let client: Client | null = null
      let base: ClientBase | null = null
      if (active) {
        // Restore the cockpit token before resolving the transport: buildClient
        // uses the in-memory session to choose the daemon proxy, and losing this
        // race builds an unauthenticated direct client that answers 401.
        await ensureSession()
        // Refresh the cockpit session on every start: the stored token expires
        // after a week, and the daemon now requires it for every call. It is
        // awaited because the first /opencode calls must not race it — losing
        // that race sends them straight to the server, which answers 401 and
        // reads as "credentials rejected" (issue: sessions view).
        const storedPassword = await SecureStore.getItemAsync(`${PASSWORDS_PREFIX}${active.id}`)
        if (active.cockpit) {
          // A cockpit device credential is the session token, not the account
          // password. Remove one left by an older build instead of replaying it.
          if (storedPassword) {
            await SecureStore.deleteItemAsync(`${PASSWORDS_PREFIX}${active.id}`).catch(() => undefined)
          }
        } else if (storedPassword && active.username && !active.cockpitRejected) {
          const state = () => `${Boolean(active.cockpit)}:${Boolean(active.cockpitRejected)}`
          const before = state()
          await signInCockpitFor(active, storedPassword)
          if (state() !== before) {
            await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))
          }
        }
        // The directory probe stays BEFORE the publish: it chooses which client
        // to build, so #189's split starts after the client exists. It also
        // clears a stale saved path before the first session request can 404.
        const built = await resolveConnectionClient(active)
        client = built.client
        base = built.base
        // Persist a probe or directory correction that was just discovered, so
        // the next launch uses the same transport and does not replay a stale
        // path. A vanished directory is removed from recents too, otherwise the
        // picker invites the user to choose it again.
        if (built.needsPersist) await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))
        if (built.clearedDirectory) {
          const trimmedRecents = recentDirectories.filter((dir) => dir !== built.clearedDirectory)
          if (trimmedRecents.length !== recentDirectories.length) {
            recentDirectories = trimmedRecents
            await SecureStore.setItemAsync(RECENT_DIRS_KEY, JSON.stringify(recentDirectories))
          }
        }
      }

      // Publish the client immediately — the SSE stream starts off this, and
      // must not wait on the metadata fetches below (#189).
      set({
        connections,
        activeConnection: active,
        client,
        clientBase: base,
        currentProject: null,
        serverHome: null,
        recentDirectories,
        isLoading: false,
      })

      // Metadata fills in behind the publish, guarded so a stale response
      // can't clobber state after a server switch mid-fetch.
      if (active && client) {
        const requestClient = client
        void fetchMetadataBehind(requestClient, () => get().client === requestClient, (proj, home) =>
          set({ currentProject: proj, serverHome: home }),
        )
      }
    } catch (error) {
      set({ error: "Failed to load connections", isLoading: false })
    }
  },

  addConnection: async (connection, password) => {
    const id = generateId()
    const newConnection: ServerConnection = {
      ...connection,
      id,
      active: get().connections.length === 0, // First connection is active
    }

    const connections = [...get().connections, newConnection]

    // Store password separately if provided
    if (password) {
      const target = connections.find((c) => c.id === id)
      if (newConnection.cockpit === true || target?.cockpit === true) {
        // The cockpit password is not kept on the device; the session token is.
        await SecureStore.deleteItemAsync(`${PASSWORDS_PREFIX}${id}`).catch(() => undefined)
      } else {
        await SecureStore.setItemAsync(`${PASSWORDS_PREFIX}${id}`, password)
      }
      // A new password deserves a new attempt.
      if (target) target.cockpitRejected = false
    }

    // The same username and password are the cockpit login; best effort, so a
    // plain OpenCode server without the daemon is unaffected. Awaited so the
    // client below is built with the session already in place.
    if (password && newConnection.username) {
      await signInCockpitFor(newConnection, password)
      if (newConnection.cockpit) {
        await SecureStore.deleteItemAsync(`${PASSWORDS_PREFIX}${newConnection.id}`).catch(() => undefined)
      }
    }

    await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))

    // If this is the first/active connection, create client
    let client = get().client
    let base = get().clientBase
    let activeConnection = get().activeConnection

    if (newConnection.active) {
      activeConnection = newConnection
      const built = await resolveConnectionClient(newConnection, password)
      if (built.needsPersist) await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))
      client = built.client
      base = built.base

      // Publish the client first so SSE can start; metadata fills in behind
      // it (#189), guarded against a server switch mid-fetch.
      set({ connections, activeConnection, client, clientBase: base, currentProject: null, serverHome: null })
      void fetchMetadataBehind(built.client, () => get().client === built.client, (proj, home) =>
        set({ currentProject: proj, serverHome: home }),
      )
      return
    }

    set({
      connections,
      activeConnection,
      client,
      clientBase: base,
      currentProject: get().currentProject,
      serverHome: get().serverHome,
    })
  },

  removeConnection: async (id) => {
    const connections = get().connections.filter((c) => c.id !== id)

    // Remove stored password
    await SecureStore.deleteItemAsync(`${PASSWORDS_PREFIX}${id}`)
    await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))

    // If removing active connection, clear client
    const wasActive = get().activeConnection?.id === id
    if (wasActive) {
      const newActive = connections[0] || null
      if (newActive) {
        // Mark new connection as active
        newActive.active = true
        await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))
        const built = await resolveConnectionClient(newActive)
        if (built.needsPersist) await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))
        set({ connections, activeConnection: newActive, client: built.client, clientBase: built.base })
      } else {
        set({ connections, activeConnection: null, client: null, clientBase: null })
      }
    } else {
      set({ connections })
    }
  },

  setActiveConnection: async (id) => {
    const connections = get().connections.map((c) => ({
      ...c,
      active: c.id === id,
    }))

    await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))

    const active = connections.find((c) => c.id === id) || null
    let client: Client | null = null
    let base: ClientBase | null = null

    if (active) {
      const storedPassword = await SecureStore.getItemAsync(`${PASSWORDS_PREFIX}${active.id}`)
      if (storedPassword && active.username) {
        await signInCockpitFor(active, storedPassword)
      }
      const built = await resolveConnectionClient(active)
      client = built.client
      base = built.base

      // Update last connected time and persist any directory correction.
      active.lastConnected = Date.now()
      await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))
    }

    // Publish the client immediately so SSE can start; metadata fills in
    // behind it (#189), guarded against a server switch mid-fetch.
    set({ connections, activeConnection: active, client, clientBase: base, currentProject: null, serverHome: null })
    if (active && client) {
      const requestClient = client
      void fetchMetadataBehind(requestClient, () => get().client === requestClient, (proj, home) => {
        set({ currentProject: proj, serverHome: home })
      })
    }
  },

  testConnection: async (connection, source, password) => {
    track(AnalyticsEvent.ConnectionAttempted, { source })
    try {
      const auth = buildAuth(connection.username, password)
      // Probe before anything else. Against a v1 server the v2 health route is not
      // a route at all — it falls through to the web SPA and answers 200 with HTML,
      // which used to read as "connected" and then failed on every real request.
      const identity = await probeServer({ baseUrl: connection.url, directory: connection.directory, auth })
      const client = createClient({
        baseUrl: connection.url,
        directory: connection.directory,
        auth,
        api: identity.api,
      })

      await client.global.health(CONNECTION_TEST_TIMEOUT_MS)
      // A healthy server with a vanished saved location is not a usable
      // connection. Probe the configured directory now so the edit screen
      // reports the real problem instead of saving a path that 404s later.
      if (isAbsoluteDirectory(connection.directory)) await client.project.current()
      track(AnalyticsEvent.ConnectionSucceeded, { source })
      return { ok: true, api: identity.api, serverVersion: identity.version }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      track(AnalyticsEvent.ConnectionFailed, { source, error_class: classifyConnectionError(message) })
      return { ok: false, error: message }
    }
  },

  updateConnection: async (id, updates, password) => {
    const connections = get().connections.map((c) => {
      if (c.id !== id) return c
      const merged = { ...c, ...updates }
      // A different URL is a different server: drop the recorded probe so the
      // next client build re-detects the transport instead of reusing the
      // previous server's answer.
      if (updates.url !== undefined && updates.url !== c.url) {
        merged.api = undefined
        merged.serverVersion = undefined
        // A different URL is a different server: the old cockpit sign-in does
        // not apply, so the next build must not treat the password as one.
        merged.cockpit = undefined
      }
      return merged
    })

    await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))

    // Persist a new password only when one was entered. The edit form loads the
    // password field blank (passwords aren't read back for security), so an
    // empty value means "keep the existing password", not "clear it". Written
    // before the active-client rebuild below so the rebuilt client picks it up.
    if (password) {
      const target = connections.find((c) => c.id === id)
      if (updates.cockpit === true || target?.cockpit === true) {
        // The cockpit password is not kept on the device; the session token is.
        await SecureStore.deleteItemAsync(`${PASSWORDS_PREFIX}${id}`).catch(() => undefined)
      } else {
        await SecureStore.setItemAsync(`${PASSWORDS_PREFIX}${id}`, password)
      }
      // A new password deserves a new attempt.
      if (target) target.cockpitRejected = false
    }

    // If updating active connection, recreate client
    if (get().activeConnection?.id === id) {
      const active = connections.find((c) => c.id === id)!
      // Sign in before the rebuild so the first request already has the
      // session; a stored password is reused when the field was left blank.
      const effectivePassword = password ?? (await SecureStore.getItemAsync(`${PASSWORDS_PREFIX}${id}`))
      if (active.username && effectivePassword) {
        await signInCockpitFor(active, effectivePassword)
      }
      const built = await resolveConnectionClient(active)
      if (built.needsPersist) await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(connections))
      // Publish the rebuilt client immediately; metadata fills in behind it
      // (#189), guarded against a server switch mid-fetch.
      set({
        connections,
        activeConnection: active,
        client: built.client,
        clientBase: built.base,
        currentProject: null,
        serverHome: null,
      })
      void fetchMetadataBehind(built.client, () => get().client === built.client, (proj, home) =>
        set({ currentProject: proj, serverHome: home }),
      )
    } else {
      set({ connections })
    }
  },

  refreshProject: async () => {
    const client = get().client
    if (!client) return

    try {
      const project = await client.project.current()
      set({ currentProject: project })
    } catch {
      set({ currentProject: null })
    }
  },

  clientForDirectory: (directory) => {
    const base = get().clientBase
    if (!base) return null
    // A bare project label is not a server location. Fall back to the active
    // client instead of sending `location[directory]=home` and getting a 404.
    if (directory && !isAbsoluteDirectory(directory)) return get().client
    // Reuse current client if directory matches
    const active = get().activeConnection
    if (active?.directory === directory) return get().client
    return createClient({ baseUrl: base.baseUrl, directory, auth: base.auth, api: base.api, sessionToken: base.sessionToken })
  },

  switchDirectory: async (directory) => {
    const active = get().activeConnection
    if (!active) return
    // Update connection directory and recreate client. Normalize trailing
    // slashes so "/home/user" and "/home/user/" don't diverge (recent-dir
    // duplicates + a mismatched "current directory" highlight).
    const trimmed = directory?.trim()
    if (trimmed && !isAbsoluteDirectory(trimmed)) return
    const dir = trimmed ? stripTrailingSlash(trimmed) : undefined
    await get().updateConnection(active.id, { directory: dir })
    // Record in recents if it's a real directory
    if (dir) await get().addRecentDirectory(dir)
  },

  addRecentDirectory: async (directory) => {
    if (!isAbsoluteDirectory(directory)) return
    const current = get().recentDirectories
    // Normalize trailing slashes so the same dir entered as ".../x" and
    // ".../x/" dedups to one recent-list entry instead of two.
    directory = stripTrailingSlash(directory.trim())
    // Move to front, dedup, cap at MAX
    const updated = [directory, ...current.filter((d) => d !== directory)].slice(0, MAX_RECENT_DIRS)
    set({ recentDirectories: updated })
    await SecureStore.setItemAsync(RECENT_DIRS_KEY, JSON.stringify(updated))
  },
}))

/**
 * How a rejected cockpit session is re-established. The daemon answers 401
 * when its token expired or was revoked — that is not a wrong server password,
 * so recover it once from the saved cockpit login instead of telling the user
 * their credentials are bad.
 */
setReauthHandler(async (): Promise<ReauthOutcome> => {
  const active = useConnections.getState().activeConnection
  if (!active?.username) return "rejected"
  // A cockpit session is renewed by signing in again, never by replaying the
  // account password: a password-only request cannot satisfy TOTP and would
  // burn one of the five allowed attempts.
  if (active.cockpit) return "sign-in-required"
  const password = await SecureStore.getItemAsync(`${PASSWORDS_PREFIX}${active.id}`)
  if (!password) return "rejected"
  const outcome = await signInOutcome(active.url, active.username, password)
  if (outcome !== "ok") return outcome
  active.cockpit = true
  const state = useConnections.getState()
  await SecureStore.setItemAsync(CONNECTIONS_KEY, JSON.stringify(state.connections))
  // The live client was built without the session, so it points at the server
  // instead of the daemon proxy. Rebuild it now that the session is back, or
  // the retry would repeat the same unproxied request.
  const built = await resolveConnectionClient(active)
  useConnections.setState({ client: built.client, clientBase: built.base })
  return "ok"
})
