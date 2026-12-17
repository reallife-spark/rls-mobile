// Pure helpers for the cockpit terminal leaf. The daemon's /ws/pty protocol
// lives in rls-ui: the browser sends start/data/resize JSON and receives
// base64 data, cwd, ready, exit and error frames.

import { resolveStudioRepo, type StudioRepo } from "./studio"

/** The daemon serves /ws/pty next to /health on the same phone-only proxy. */
export function ptyWebSocketUrl(daemonUrl: string): string | null {
  const raw = daemonUrl.trim().replace(/\/+$/, "")
  if (!raw) return null
  if (raw.startsWith("ws://") || raw.startsWith("wss://")) return `${raw}/ws/pty`
  if (raw.startsWith("http://")) return `ws://${raw.slice("http://".length)}/ws/pty`
  if (raw.startsWith("https://")) return `wss://${raw.slice("https://".length)}/ws/pty`
  return null
}

/** The daemon only accepts a cwd inside a configured repo root. Use the
 *  session's deepest matching root, then the preferred/home root, then the
 *  first served repo. A stale session outside every root never blocks the
 *  terminal. */
export function ptyCwdForSession(
  directory: string | undefined,
  repos: readonly StudioRepo[],
  preferredId = "home",
): string | null {
  const matched = resolveStudioRepo(directory, repos)
  if (matched) return matched.root
  return repos.find((repo) => repo.id === preferredId)?.root ?? repos[0]?.root ?? null
}
