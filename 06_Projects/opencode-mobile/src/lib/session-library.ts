import { groupByDirectory } from "./session-grouping"

/** Minimal structural session shape so the grouping math stays runtime-free. */
export interface LibrarySession {
  id: string
  title?: string
  directory: string
  projectID?: string
  time?: { updated?: number }
}

export interface LibraryConnection {
  id: string
  name: string
}

export interface LibraryConnectionEntry<T extends LibrarySession> {
  connection: LibraryConnection
  sessions: readonly T[]
}

export interface LibraryProjectGroup<T extends LibrarySession> {
  directory: string
  label: string
  sessions: T[]
}

export interface LibraryConnectionGroup<T extends LibrarySession> {
  connectionId: string
  connectionName: string
  projects: LibraryProjectGroup<T>[]
}

export type LibraryStatus = "loading" | "empty" | "ready"

export type RelativeTimeUnit = "unknown" | "now" | "minutes" | "hours" | "days" | "date"

export interface RelativeSessionTime {
  unit: RelativeTimeUnit
  count: number
}

/** Last path segment is the compact project label used in the leaf switcher. */
export function sessionProjectLabel(directory: string): string {
  const parts = (directory || "").split("/").filter(Boolean)
  return parts[parts.length - 1] || directory || ""
}

/**
 * Group sessions first by connection, then by project directory. Input order is
 * preserved at both levels; empty connections are omitted. The cockpit passes
 * the active connection (the sessions store is connection-scoped); the shape
 * still accepts several so the Sessions tab or a future multi-server library
 * can reuse it without a second store.
 */
export function groupSessionLibrary<T extends LibrarySession>(
  entries: readonly LibraryConnectionEntry<T>[],
): LibraryConnectionGroup<T>[] {
  const groups: LibraryConnectionGroup<T>[] = []
  for (const entry of entries) {
    if (entry.sessions.length === 0) continue
    groups.push({
      connectionId: entry.connection.id,
      connectionName: entry.connection.name,
      projects: groupByDirectory([...entry.sessions]).map((group) => ({
        directory: group.directory,
        label: sessionProjectLabel(group.directory),
        sessions: group.items,
      })),
    })
  }
  return groups
}

export function librarySessionCount(entries: readonly LibraryConnectionEntry<LibrarySession>[]): number {
  return entries.reduce((total, entry) => total + entry.sessions.length, 0)
}

/** Loading wins only while there is nothing to show; a refresh keeps the list. */
export function libraryStatus(
  entries: readonly LibraryConnectionEntry<LibrarySession>[],
  loading: boolean,
): LibraryStatus {
  if (librarySessionCount(entries) > 0) return "ready"
  return loading ? "loading" : "empty"
}

/** Selection is by session id; the connection is returned for the header. */
export function findLibrarySession<T extends LibrarySession>(
  entries: readonly LibraryConnectionEntry<T>[],
  sessionId: string | null | undefined,
): { connection: LibraryConnection; session: T } | null {
  if (!sessionId) return null
  for (const entry of entries) {
    const session = entry.sessions.find((item) => item.id === sessionId)
    if (session) return { connection: entry.connection, session }
  }
  return null
}

/** Pure recency bucket; the component owns locale strings and date formatting. */
export function relativeSessionTime(updated: number | undefined, now: number): RelativeSessionTime {
  if (!updated || !Number.isFinite(updated)) return { unit: "unknown", count: 0 }
  const diff = now - updated
  if (diff < 60_000) return { unit: "now", count: 0 }
  if (diff < 3_600_000) return { unit: "minutes", count: Math.floor(diff / 60_000) }
  if (diff < 86_400_000) return { unit: "hours", count: Math.floor(diff / 3_600_000) }
  if (diff < 604_800_000) return { unit: "days", count: Math.floor(diff / 86_400_000) }
  return { unit: "date", count: 0 }
}
