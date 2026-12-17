import type { Message, Part } from "../sdk"
import {
  basename,
  dedupeByAddress,
  entriesFromMessages,
  inferredEntry,
  mergeContextEntries,
  normalizeContextPath,
  upsertObservedFile,
  withAbsolutePaths,
  type ContextEntry,
} from "./context-ledger"
import { studioReposUrl, type StudioRepo } from "./studio"

export interface ContextDiscovery {
  entries: ContextEntry[]
  repoPaths: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object"
}

function addPath(paths: Set<string>, value: unknown): void {
  if (typeof value !== "string") return
  const clean = normalizeContextPath(value.trim())
  if (!clean) return
  if (clean.startsWith("data:")) return
  // ignore obvious URLs that are not file paths
  if (/^(https?:|mailto:|app:)/i.test(clean)) return
  // keep absolute paths or repo-relative paths that look like files
  const looksFile = clean.includes("/") || /\.[a-zA-Z0-9]{1,12}$/.test(clean)
  if (!looksFile) return
  paths.add(clean)
}

function addPathsFromText(text: string, paths: Set<string>): void {
  const candidates = text.split(/[\s,;()[\]"'`]+/)
  for (const candidate of candidates) {
    const clean = candidate.trim().replace(/^[<]+|[>.,:]+$/g, "")
    if (!clean || /^(https?:|mailto:|app:)/i.test(clean)) continue
    if (!clean.includes("/") && !/\.[a-zA-Z0-9]{1,12}$/.test(clean)) continue
    addPath(paths, clean)
  }
}

function collectStructuredPaths(value: unknown, paths: Set<string>, depth = 0): void {
  if (depth > 4 || value == null) return
  if (typeof value === "string") {
    addPathsFromText(value, paths)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStructuredPaths(item, paths, depth + 1)
    return
  }
  if (!isRecord(value)) return
  for (const [key, inner] of Object.entries(value)) {
    if (["path", "file", "filePath", "filename", "filepath", "target", "source", "uri"].includes(key)) {
      addPath(paths, inner)
    }
    if (typeof inner === "string" && (key === "command" || key === "cwd")) continue
    collectStructuredPaths(inner, paths, depth + 1)
  }
}

export function entriesFromToolParts(messages: Message[], partsByMessage: Record<string, Part[]>, sessionId?: string): ContextEntry[] {
  const paths = new Set<string>()
  for (const message of messages) {
    const parts = partsByMessage[message.id] || []
    for (const part of parts) {
      if (part.type !== "tool") continue
      const state = part.state
      if (!state || typeof state !== "object") continue
      collectStructuredPaths((state as Record<string, unknown>).input, paths)
      collectStructuredPaths((state as Record<string, unknown>).output, paths)
      const title = (state as Record<string, unknown>).title
      if (typeof title === "string") {
        const maybe = title.match(/([A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,12})/)
        if (maybe?.[1]) addPath(paths, maybe[1])
      }
    }
  }
  let entries: ContextEntry[] = []
  for (const path of paths) {
    entries = upsertObservedFile(entries, { sessionId, path, source: "tool", addedAt: Date.now() })
  }
  return entries
}

export function inferredPrecontextPaths(directory?: string): string[] {
  const paths = [
    "AGENTS.md",
    "CLAUDE.md",
    "CONTEXT.md",
    ".opencode/opencode.jsonc",
    "opencode.json",
    "opencode.jsonc",
    "05_Knowledge/MEMORY.md",
    "02_Daily/PLAN.md",
    "02_Daily/hot.md",
  ]
  if (!directory) return paths
  const base = directory.replace(/\/+$/, "")
  return [
    ...paths,
    ...paths.map((path) => `${base}/${path}`),
  ]
}

/** Build the context ledger for one session: observed prompt attachments,
 *  files touched by tools, and the workspace files every agent is expected to
 *  read. Absolute addresses are stamped when the owning repo root is known,
 *  and the two views of the same file collapse to one row. */
export function deriveContextEntries(input: {
  sessionId?: string
  directory?: string
  messages: Message[]
  parts: Record<string, Part[]>
  repoRoot?: string
  now?: number
}): ContextEntry[] {
  const now = input.now ?? Date.now()
  const observed = entriesFromMessages(input.messages, input.parts)
  const touched = entriesFromToolParts(input.messages, input.parts, input.sessionId)
  const inferred = inferredPrecontextPaths(input.directory).map((path) =>
    inferredEntry(path, path.includes("opencode") || path.endsWith(".jsonc") || path.endsWith(".json") ? "config" : "instruction", input.sessionId, now),
  )
  const merged = mergeContextEntries(mergeContextEntries(observed, touched), inferred)
  return dedupeByAddress(withAbsolutePaths(merged, input.repoRoot))
}

export async function fetchDaemonRepos(daemonUrl: string, fetcher: typeof fetch = fetch): Promise<StudioRepo[]> {
  const response = await fetcher(studioReposUrl(daemonUrl))
  if (!response.ok) return []
  const payload = await response.json().catch(() => null)
  if (!Array.isArray(payload)) return []
  const repos: StudioRepo[] = []
  for (const item of payload) {
    if (!isRecord(item)) continue
    if (typeof item.id !== "string" || typeof item.root !== "string") continue
    repos.push({ id: item.id, root: item.root })
  }
  return repos
}

export function repoForDirectory(directory: string | undefined, repos: readonly StudioRepo[]): StudioRepo | undefined {
  if (!directory) return undefined
  const dir = directory.replace(/\/+$/, "")
  let best: StudioRepo | undefined
  for (const repo of repos) {
    const root = repo.root.replace(/\/+$/, "")
    if (dir === root || dir.startsWith(`${root}/`)) {
      if (!best || root.length > best.root.replace(/\/+$/, "").length) best = repo
    }
  }
  return best
}

export function toRepoRelativePath(path: string, repo: StudioRepo | undefined): string | null {
  const clean = normalizeContextPath(path)
  if (!repo) return null
  const root = repo.root.replace(/\/+$/, "")
  if (clean === root) return null
  if (clean.startsWith(`${root}/`)) return clean.slice(root.length + 1)
  return null
}

export async function fetchTextFile(daemonUrl: string, repo: string, path: string, fetcher: typeof fetch = fetch): Promise<{ content: string; size: number } | null> {
  try {
    const response = await fetcher(`${daemonUrl.replace(/\/+$/, "")}/api/files/${encodeURIComponent(repo)}/${path.split("/").map(encodeURIComponent).join("/")}`)
    if (!response.ok) return null
    const payload = await response.json().catch(() => null)
    if (!isRecord(payload) || typeof payload.content !== "string") return null
    const size = typeof payload.size === "number" ? payload.size : payload.content.length
    return { content: payload.content, size }
  } catch {
    return null
  }
}

export function mergeDiscovered(entries: ContextEntry[], discovered: ContextEntry[]): ContextEntry[] {
  return mergeContextEntries(entries, discovered)
}

export function displayPath(path: string): string {
  const clean = normalizeContextPath(path)
  return clean || path
}

export function pathLabel(path: string): string {
  return basename(displayPath(path))
}
