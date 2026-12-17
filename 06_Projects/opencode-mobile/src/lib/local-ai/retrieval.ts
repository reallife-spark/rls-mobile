// Client for the daemon's retrieval seam.
//
// The phone reaches the same rls-ui daemon the cockpit does (over the LAN /
// WireGuard address), and the daemon owns the index access: it talks to the
// Home bridge with a read-only role. The phone therefore only posts a query
// plus the current settings, or asks for the cached prefix for a repo, and
// renders the answer. Nothing here touches PostgreSQL or the bridge directly.
//
//   POST <daemon>/api/context/search   { query, context }
//   POST <daemon>/api/context/prefix   { repo, cag, budget }
//   GET  <daemon>/api/context/health
//
// Every function is total: a transport failure becomes an honest error value,
// never a throw, so a chat turn can degrade to the device source or to no
// retrieval instead of failing.
import {
  contextPayload,
  type CagMode,
  type RetrievalHit,
  type RetrievalSettings,
} from "./context-mode"

export interface CachedPrefix {
  text: string
  files: string[]
  tokens: number
  repo: string
  mode: string
  budget: number
  manifest: string
}

export interface ContextSearchOutcome {
  ok: boolean
  mode: string
  degraded: boolean
  hits: RetrievalHit[]
  /** Daemon-rendered evidence text, present on the repo fallback path. */
  text: string
  error: string
}

const EMPTY_OUTCOME: ContextSearchOutcome = {
  ok: false,
  mode: "error",
  degraded: false,
  hits: [],
  text: "",
  error: "",
}

export function contextSearchUrl(daemonUrl: string): string {
  return `${daemonUrl.replace(/\/+$/, "")}/api/context/search`
}

export function contextPrefixUrl(daemonUrl: string): string {
  return `${daemonUrl.replace(/\/+$/, "")}/api/context/prefix`
}

export function contextHealthUrl(daemonUrl: string): string {
  return `${daemonUrl.replace(/\/+$/, "")}/api/context/health`
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {}
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function parseHit(raw: unknown): RetrievalHit | null {
  const hit = asRecord(raw)
  const path = asString(hit.path)
  if (!path) return null
  return {
    path,
    lineStart: asNumber(hit.line_start),
    lineEnd: asNumber(hit.line_end),
    title: asString(hit.title),
    heading: asString(hit.heading),
    score: asNumber(hit.score),
    snippet: asString(hit.snippet),
  }
}

/**
 * parseSearchOutcome is total: a malformed payload becomes an honest failure,
 * and a repo-fallback answer (text, no structured hits) still counts as usable
 * evidence while staying visibly degraded.
 */
export function parseSearchOutcome(payload: unknown): ContextSearchOutcome {
  const input = asRecord(payload)
  const error = asString(input.error)
  const mode = asString(input.mode, "unknown")
  if (error && input.mode === undefined) {
    return { ...EMPTY_OUTCOME, error }
  }
  const hits = (Array.isArray(input.hits) ? input.hits : [])
    .map(parseHit)
    .filter((hit): hit is RetrievalHit => hit !== null)
  const text = asString(input.text)
  const degraded = input.degraded === true
  const ok = mode === "repo-fallback" ? text !== "" : hits.length > 0 || mode === "hybrid"
  return { ok, mode, degraded, hits, text, error }
}

export async function searchContext(
  daemonUrl: string,
  query: string,
  settings: RetrievalSettings,
  options: { repo?: string; repoRoot?: string; budget?: number; limit?: number; fetcher?: typeof fetch } = {},
): Promise<ContextSearchOutcome> {
  if (!daemonUrl.trim()) return { ...EMPTY_OUTCOME, error: "no daemon URL configured" }
  const fetcher = options.fetcher ?? fetch
  try {
    const response = await fetcher(contextSearchUrl(daemonUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query,
        context: contextPayload(settings, {
          repo: options.repo,
          budget: options.budget,
          limit: options.limit,
        }),
      }),
    })
    const payload: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      return { ...EMPTY_OUTCOME, error: asString(asRecord(payload).error, `HTTP ${response.status}`) }
    }
    return parseSearchOutcome(payload)
  } catch (cause) {
    return { ...EMPTY_OUTCOME, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

export function parseCachedPrefix(payload: unknown): CachedPrefix | null {
  const input = asRecord(payload)
  const text = asString(input.text)
  if (!text) return null
  return {
    text,
    files: Array.isArray(input.files)
      ? input.files.filter((item): item is string => typeof item === "string")
      : [],
    tokens: asNumber(input.tokens),
    repo: asString(input.repo),
    mode: asString(input.mode),
    budget: asNumber(input.budget),
    manifest: asString(input.manifest),
  }
}

/** fetchCachedPrefix asks the daemon for one repo's static prefix in one mode. */
export async function fetchCachedPrefix(
  daemonUrl: string,
  repo: string,
  mode: Exclude<CagMode, "off">,
  budgetTokens: number,
  fetcher: typeof fetch = fetch,
): Promise<{ prefix: CachedPrefix | null; error?: string }> {
  if (!daemonUrl.trim()) return { prefix: null, error: "no daemon URL configured" }
  if (!repo) return { prefix: null, error: "no repo selected" }
  try {
    const response = await fetcher(contextPrefixUrl(daemonUrl), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ repo, cag: mode, budget: budgetTokens }),
    })
    const payload: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      return { prefix: null, error: asString(asRecord(payload).error, `HTTP ${response.status}`) }
    }
    const prefix = parseCachedPrefix(payload)
    return prefix ? { prefix } : { prefix: null, error: "empty cached prefix" }
  } catch (cause) {
    return { prefix: null, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

export async function probeContextHealth(
  daemonUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (!daemonUrl.trim()) return false
  try {
    const response = await fetcher(contextHealthUrl(daemonUrl))
    return response.ok
  } catch {
    return false
  }
}
