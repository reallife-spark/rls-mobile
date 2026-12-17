export const STUDIO_DEBOUNCE_MS = 300
export const STUDIO_DIFF_LIMIT = 6

export interface StudioFile {
  repo: string
  path: string
  content: string
  version: string
  size: number
}

export interface StudioWriteResult {
  ok: boolean
  conflict: boolean
  file?: StudioFile
  current?: StudioFile
  error?: string
}

export interface StudioBinding {
  repo: string
  path: string
  version: string
  content: string
  dirty: boolean
}

export interface StudioFocus {
  daemonUrl: string
  repo: string
  path: string
}

export interface StudioRepo {
  id: string
  root: string
}

export interface StudioChange {
  repo: string
  path: string
}

export function studioFileKey(daemonUrl: string, repo: string, path: string): string {
  return JSON.stringify([daemonUrl, repo, path])
}

export function focusStudioFile(current: StudioFocus | null, daemonUrl: string, repo: string, path: string): StudioFocus {
  return current?.daemonUrl === daemonUrl && current.repo === repo && current.path === path
    ? current
    : { daemonUrl, repo, path }
}

export function studioFocusForScope(focus: StudioFocus | null, daemonUrl: string, repo: string | undefined): StudioFocus | null {
  if (!focus || focus.daemonUrl !== daemonUrl) return null
  // Preserve focus across transient probe failures; liveness is gated separately.
  if (repo && focus.repo !== repo) return null
  return focus
}

export function studioRepoRelativePath(absolute: string, repo: StudioRepo): string | null {
  const abs = studioAbsolutePath(absolute)
  if (!abs) return null
  const root = repo.root.replace(/\/$/, "")
  if (abs === root) return null
  const prefix = root === "/" ? "/" : `${root}/`
  if (!abs.startsWith(prefix)) return null
  const rel = abs.slice(prefix.length)
  return studioRelativePath(rel) ? rel : null
}

export function resolveStudioFile(repoPath: string, repos: readonly StudioRepo[]): { repo: StudioRepo; path: string } | null {
  const absolute = studioAbsolutePath(repoPath.startsWith("/") ? repoPath : `/${repoPath}`)
  if (!absolute) return null
  const repo = resolveStudioRepo(absolute, repos)
  if (!repo) return null
  const rel = studioRepoRelativePath(absolute, repo)
  if (!rel) return null
  return { repo, path: rel }
}

export function createStudioDrafts() {
  const drafts = new Map<string, StudioBinding>()
  return {
    restore(daemonUrl: string, repo: string, path: string): StudioBinding {
      return drafts.get(studioFileKey(daemonUrl, repo, path)) ?? { repo, path, version: "", content: "", dirty: false }
    },
    remember(daemonUrl: string, binding: StudioBinding): void {
      const key = studioFileKey(daemonUrl, binding.repo, binding.path)
      if (binding.dirty) drafts.set(key, binding)
      else drafts.delete(key)
    },
  }
}

export function studioReposUrl(daemonUrl: string): string {
  return `${daemonUrl.replace(/\/+$/, "")}/api/repos`
}

export function studioRelativePath(path: unknown): path is string {
  return typeof path === "string" && !/[\\\0]/.test(path)
    && path.split("/").every(part => part !== "" && part !== "." && part !== "..")
}

export function studioAbsolutePath(path: unknown): string | null {
  if (typeof path !== "string" || !path.startsWith("/")) return null
  const clean = path.replace(/\/+$/, "")
  if (path === "/") return "/"
  return studioRelativePath(clean.slice(1)) ? clean : null
}

export function studioReposFromPayload(payload: unknown): StudioRepo[] | null {
  if (!Array.isArray(payload)) return null
  const repos: StudioRepo[] = []
  for (const item of payload) {
    if (!isRecord(item) || !studioRelativePath(item.id) || item.id.includes("/")) return null
    const root = studioAbsolutePath(item.root)
    if (!root) return null
    repos.push({ id: item.id, root })
  }
  return repos
}

export function resolveStudioRepo(directory: string | undefined, repos: readonly StudioRepo[]): StudioRepo | null {
  const absolute = studioAbsolutePath(directory)
  if (!absolute) return null
  // As in the reference watcher, a nested configured root wins over its parent.
  const matches = repos.filter(({ root }) => absolute === root || absolute.startsWith(root === "/" ? "/" : `${root}/`))
    .sort((a, b) => b.root.length - a.root.length)
  const best = matches[0]
  if (!best || best.root.length === matches[1]?.root.length || repos.filter(({ id }) => id === best.id).length !== 1) return null
  return best
}

export type StudioChangeDecision = "ignore" | "reload" | "conflict"

export interface StudioDiffLine {
  kind: "add" | "remove"
  text: string
}

export interface StudioDiff {
  added: number
  removed: number
  summary: string
  lines: StudioDiffLine[]
}

export type StudioPreviewKind = "markdown" | "html-source" | "text" | "unsupported"

const markdownExtensions = new Set([".md", ".markdown", ".mdown"])
const htmlExtensions = new Set([".html", ".htm"])
const textExtensions = new Set([
  ...markdownExtensions, ...htmlExtensions,
  ".css", ".js", ".mjs", ".ts", ".tsx", ".jsx", ".json", ".yaml", ".yml", ".toml",
  ".go", ".py", ".sh", ".svg", ".xml", ".sql", ".env", ".txt", ".rst",
])

function extension(path: string): string {
  const dot = path.lastIndexOf(".")
  return dot < 0 ? "" : path.slice(dot).toLowerCase()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

export function studioFileUrl(daemonUrl: string, repo: string, path: string): string {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/")
  return `${daemonUrl.replace(/\/+$/, "")}/api/files/${encodeURIComponent(repo)}/${encodedPath}`
}

export function studioChangeUrl(daemonUrl: string): string {
  return `${daemonUrl.replace(/\/+$/, "")}/ws/files`
}

export function studioTextFile(path: string): boolean {
  return textExtensions.has(extension(path))
}

export function studioPreviewKind(path: string): StudioPreviewKind {
  const ext = extension(path)
  if (markdownExtensions.has(ext)) return "markdown"
  if (htmlExtensions.has(ext)) return "html-source"
  return textExtensions.has(ext) ? "text" : "unsupported"
}

export function studioFileFromPayload(payload: unknown): StudioFile | null {
  if (!isRecord(payload)) return null
  const { repo, path, content, version, size } = payload
  if (typeof repo !== "string" || typeof path !== "string" || typeof content !== "string" ||
      typeof version !== "string" || typeof size !== "number") return null
  return { repo, path, content, version, size }
}

export function studioWriteResultFromPayload(payload: unknown, status: number): StudioWriteResult {
  const invalid = { ok: false, conflict: false, error: `daemon responded ${status}` }
  if (!isRecord(payload)) return invalid
  const { ok, conflict, error } = payload
  const current = studioFileFromPayload(payload.current)
  if (status === 409 && current) {
    const result: StudioWriteResult = { ok: false, conflict: true, current }
    if (typeof error === "string") result.error = error
    return result
  }

  if (typeof ok !== "boolean" || typeof conflict !== "boolean") return invalid

  const file = studioFileFromPayload(payload.file)
  if ((payload.file !== undefined && !file) || (payload.current !== undefined && !current) ||
      (error !== undefined && typeof error !== "string")) return invalid

  const result: StudioWriteResult = { ok, conflict }
  if (file) result.file = file
  if (current) result.current = current
  if (typeof error === "string") result.error = error
  return result
}

export function studioWatcherInvalidates(expectedRepo: string, data: unknown): boolean {
  if (typeof data !== "string") return false
  try {
    const payload: unknown = JSON.parse(data)
    return isRecord(payload) && payload.repo === expectedRepo
      && (payload.type === "repo:changed" || payload.type === "tree:updated")
  } catch {
    return false
  }
}

export type StudioWatcherState = "connecting" | "live" | "disconnected"
type StudioSocket = Pick<WebSocket, "onopen" | "onerror" | "onclose" | "onmessage" | "close">

export function createStudioWatcher(
  repo: string,
  open: () => StudioSocket,
  report: (state: StudioWatcherState) => void,
  refresh: () => void,
) {
  let socket: StudioSocket | undefined
  let disposed = false
  let retry: ReturnType<typeof setTimeout> | undefined
  const detach = () => {
    const current = socket
    socket = undefined
    if (!current) return
    current.onopen = current.onerror = current.onclose = current.onmessage = null
    current.close()
  }
  const connect = () => {
    if (disposed || socket) return
    if (retry) {
      clearTimeout(retry)
      retry = undefined
    }
    report("connecting")
    try {
      const current = socket = open()
      const reconnect = () => {
        if (disposed) return
        retry = setTimeout(() => {
          retry = undefined
          connect()
        }, 3000)
      }
      const disconnect = () => {
        if (socket !== current) return
        detach()
        report("disconnected")
        reconnect()
      }
      current.onerror = current.onclose = disconnect
      current.onopen = () => {
        if (socket !== current) return
        report("live")
        refresh()
      }
      current.onmessage = ({ data }) => {
        if (socket === current && studioWatcherInvalidates(repo, data)) refresh()
      }
    } catch {
      detach()
      report("disconnected")
    }
  }
  return {
    connect,
    dispose() {
      disposed = true
      if (retry) clearTimeout(retry)
      retry = undefined
      detach()
    },
  }
}

export function diffStudioText(before: string, after: string, limit = STUDIO_DIFF_LIMIT): StudioDiff {
  const a = before.split("\n")
  const b = after.split("\n")
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1
  let endA = a.length - 1
  let endB = b.length - 1
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA -= 1
    endB -= 1
  }

  const removed = a.slice(start, endA + 1)
  const added = b.slice(start, endB + 1)
  const lines = [
    ...removed.map(text => ({ kind: "remove" as const, text })),
    ...added.map(text => ({ kind: "add" as const, text })),
  ].slice(0, Math.max(0, limit))
  return {
    added: added.length,
    removed: removed.length,
    summary: `+${added.length} / −${removed.length}`,
    lines,
  }
}

export function decideStudioExternalChange(binding: StudioBinding | null, change: StudioChange, incoming: StudioFile | null): StudioChangeDecision {
  if (!binding || binding.repo !== change.repo || binding.path !== change.path) return "ignore"
  if (incoming && incoming.version === binding.version && incoming.content === binding.content) return "ignore"
  return binding.dirty ? "conflict" : "reload"
}
