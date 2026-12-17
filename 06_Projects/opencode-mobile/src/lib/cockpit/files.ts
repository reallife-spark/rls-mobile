// Pure Files-leaf helpers. The daemon URL is optional: when it is unset or
// unreachable the leaf shows an explicitly labelled offline mock tree.
import { resolveStudioRepo, type StudioRepo } from "./studio"

export interface FileEntry {
  name: string
  path: string
  kind: "file" | "directory"
  /** Nesting depth in the repo tree, for indentation. */
  depth: number
  /** Symlink target as stored in the repo, when the entry is a link. */
  link?: string
}

export interface DirListing {
  entries: FileEntry[]
  truncated: boolean
}

/** Pick the daemon repo for a session. A session created outside every
 *  configured root (or a stale session whose folder is gone) must not invent a
 *  repo id from the basename: the daemon would answer 404. Prefer the matching
 *  root, then the configured home repo, then the first served repo. */
export function filesRepoForSession(
  directory: string | undefined,
  repos: readonly StudioRepo[],
  preferredId = "home",
): string | undefined {
  const matched = resolveStudioRepo(directory, repos)?.id
  if (matched) return matched
  if (repos.some((repo) => repo.id === preferredId)) return preferredId
  return repos[0]?.id
}

export function buildFilesUrl(daemonUrl: string, repo: string): string {
  return `${daemonUrl.replace(/\/+$/, "")}/api/repos/${encodeURIComponent(repo)}/tree`
}

/** One-level listing used by the Files pane. An empty path is the repo root. */
export function buildDirUrl(daemonUrl: string, repo: string, path = ""): string {
  const base = `${daemonUrl.replace(/\/+$/, "")}/api/repos/${encodeURIComponent(repo)}/dir`
  return path ? `${base}?path=${encodeURIComponent(path)}` : base
}

function isRepoRelativePath(path: unknown): path is string {
  return typeof path === "string" && !path.includes("\\") && !path.includes("\0")
    && path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..")
}

export function filesFromDaemonPayload(payload: unknown): FileEntry[] {
  if (!Array.isArray(payload)) return []
  const entries: FileEntry[] = []
  const paths = new Set<string>()
  const visit = (nodes: unknown[], root: boolean, depth: number) => {
    for (const item of nodes) {
      const record = typeof item === "string" && root ? { name: item } : item
      if (!record || typeof record !== "object" || Array.isArray(record)) continue
      const { name, path, type, kind, children, link } = record as Record<string, unknown>
      if (typeof name !== "string" || name === "") continue
      const marker = type ?? kind
      const directory = marker === "folder" || marker === "directory" || marker === "dir"
      const legacyFlat = root && path === undefined && children === undefined
      if (!directory && marker !== "file" && !(legacyFlat && marker === undefined)) continue
      const relative = legacyFlat ? (directory ? name.replace(/\/+$/, "") : name) : path
      if (!isRepoRelativePath(relative) || paths.has(relative)) continue
      paths.add(relative)
      const entry: FileEntry = { name, path: relative, kind: directory ? "directory" : "file", depth }
      if (typeof link === "string" && link !== "") entry.link = link
      entries.push(entry)
      if (directory && Array.isArray(children)) visit(children, false, depth + 1)
    }
  }
  visit(payload, true, 0)
  return entries
}

/** Parse the daemon's one-level listing. Accepts the object response and a bare
 *  array so a rollback to an older daemon still renders. */
export function dirListingFromPayload(payload: unknown): DirListing {
  const record = payload && typeof payload === "object" && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : null
  const raw = Array.isArray(payload)
    ? payload
    : Array.isArray(record?.entries) ? record.entries : []
  return {
    entries: filesFromDaemonPayload(raw),
    truncated: record?.truncated === true,
  }
}

/** Insert one directory's children directly after its row and drop stale
 *  descendants. An empty parentPath replaces the whole root listing. */
export function mergeDirectoryEntries(
  entries: readonly FileEntry[],
  parentPath: string,
  children: readonly FileEntry[],
): FileEntry[] {
  if (parentPath === "") {
    return children.map((child) => ({ ...child, depth: 0 }))
  }
  const index = entries.findIndex((entry) => entry.path === parentPath && entry.kind === "directory")
  if (index < 0) return [...entries]
  const parent = entries[index]
  const prefix = `${parentPath}/`
  const kept = entries.filter((entry, position) => position <= index || !entry.path.startsWith(prefix))
  const merged = children.map((child) => ({ ...child, depth: parent.depth + 1 }))
  return [...kept.slice(0, index + 1), ...merged, ...kept.slice(index + 1)]
}

export function offlineFileTree(repo: string): FileEntry[] {
  return [
    { name: `${repo}/`, path: ".", kind: "directory", depth: 0 },
    { name: "AGENTS.md", path: "AGENTS.md", kind: "file", depth: 1 },
    { name: "README.md", path: "README.md", kind: "file", depth: 1 },
    { name: "src/", path: "src", kind: "directory", depth: 1 },
    { name: "docs/", path: "docs", kind: "directory", depth: 1 },
  ]
}

/** Show a row only when every one of its ancestor folders is expanded.
 *  An empty set is the default state, so a repo tree opens fully collapsed:
 *  only the top-level rows are visible until the reader opens a folder. */
export function visibleFileEntries(entries: readonly FileEntry[], expanded: ReadonlySet<string>): FileEntry[] {
  return entries.filter((entry) => {
    if (entry.depth === 0) return true
    const parts = entry.path.split("/")
    for (let level = 1; level <= entry.depth; level += 1) {
      if (!expanded.has(parts.slice(0, level).join("/"))) return false
    }
    return true
  })
}
