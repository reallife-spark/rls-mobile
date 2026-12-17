// Loads the active OpenCode session's context through the rls-ui daemon and
// hands it to the pure workplace builder. Context is fetched at inference
// time (ADR 0007): no transcript or file body is copied to the phone ahead of
// a run, and an unreachable daemon is reported instead of silently becoming an
// empty prompt.
import type { Message, Part } from "../sdk"
import { absoluteAddress, dataUrlText, isTextMime, type ContextEntry } from "../cockpit/context-ledger"
import {
  deriveContextEntries,
  fetchDaemonRepos,
  fetchTextFile,
  repoForDirectory,
  toRepoRelativePath,
} from "../cockpit/context-source"
import type { StudioRepo } from "../cockpit/studio"
import {
  DEFAULT_CONTEXT_BUDGET,
  buildWorkplaceContext,
  workplacePriority,
  type WorkplaceContext,
  type WorkplaceContextFile,
  type WorkplaceContextMessage,
} from "./workplace-context"

const MAX_CONTEXT_FILES = 60
const MAX_FILE_CHARS = 200_000
const MAX_TRANSCRIPT_MESSAGES = 40
const BLOCKED_SEGMENT = /(^|\/)(\.git|node_modules|\.worktrees|\.gradle|\.expo|build|dist|out|\.next|\.cache)(\/|$)/i
const BLOCKED_FILE =
  /(^|\/)\.env(\..*)?$|\.(pem|key|p12|pfx|keystore|jks|litertlm|gguf|safetensors|onnx|zip|tar|gz|tgz|7z|png|jpe?g|gif|webp|bmp|ico|pdf|mp4|mov|mp3|wav|ogg|so|a|o|jar|dex|class|wasm)$/i

export type WorkplaceContextReason = "no-session" | "offline" | "no-files"

export interface WorkplaceContextLoad {
  context: WorkplaceContext | null
  reason?: WorkplaceContextReason
}

export interface LoadWorkplaceContextOptions {
  daemonUrl?: string
  directory?: string
  sessionId?: string
  sessionTitle?: string
  messages: Message[]
  parts: Record<string, Part[]>
  budgetTokens?: number
  excluded?: ReadonlySet<string>
  fetcher?: typeof fetch
}

/** Do not hand secrets or binary blobs to an on-device model. */
export function isContextPathAllowed(path: string): boolean {
  if (!path) return false
  if (path.startsWith("data:")) return true
  return !BLOCKED_SEGMENT.test(path) && !BLOCKED_FILE.test(path)
}

export function transcriptFromMessages(
  messages: Message[],
  parts: Record<string, Part[]>,
): WorkplaceContextMessage[] {
  const out: WorkplaceContextMessage[] = []
  const window = messages.slice(-MAX_TRANSCRIPT_MESSAGES)
  for (const message of window) {
    const text = (parts[message.id] ?? [])
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => (part.text ?? "").trim())
      .filter(Boolean)
      .join("\n")
    if (text) out.push({ role: message.role, text: text.slice(0, 8_000) })
  }
  return out
}

function clipContent(text: string): string {
  return text.length <= MAX_FILE_CHARS ? text : `${text.slice(0, MAX_FILE_CHARS)}\n[… truncated]`
}

async function entryContent(
  entry: ContextEntry,
  daemonUrl: string,
  repos: readonly StudioRepo[],
  sessionRepo: StudioRepo | undefined,
  fetcher: typeof fetch,
): Promise<string | null> {
  if (entry.url?.startsWith("data:")) {
    if (!isTextMime(entry.mime)) return null
    const text = dataUrlText(entry.url)
    return text === undefined ? null : clipContent(text)
  }
  if (entry.url && /^https?:/i.test(entry.url)) {
    try {
      const response = await fetcher(entry.url)
      if (!response.ok) return null
      return clipContent(await response.text())
    } catch {
      return null
    }
  }
  const absolute = entry.path.startsWith("/")
  const repo = absolute ? repoForDirectory(entry.path, repos) : sessionRepo
  const relative = absolute ? toRepoRelativePath(entry.path, repo) : entry.path
  if (!repo || !relative) return null
  const file = await fetchTextFile(daemonUrl, repo.id, relative, fetcher)
  return file ? clipContent(file.content) : null
}

export async function loadWorkplaceContext(
  options: LoadWorkplaceContextOptions,
): Promise<WorkplaceContextLoad> {
  const daemonUrl = options.daemonUrl?.trim()
  if (!options.sessionId) return { context: null, reason: "no-session" }
  if (!daemonUrl) return { context: null, reason: "offline" }

  const fetcher = options.fetcher ?? fetch
  const repos = await fetchDaemonRepos(daemonUrl, fetcher)
  const sessionRepo = repoForDirectory(options.directory, repos)
  const entries = deriveContextEntries({
    sessionId: options.sessionId,
    directory: options.directory,
    messages: options.messages,
    parts: options.parts,
    repoRoot: sessionRepo?.root,
  }).filter((entry) => entry.kind === "file")

  const candidates = entries
    .map((entry) => ({ entry, address: absoluteAddress(entry) || entry.path }))
    .filter(({ address }) => address && isContextPathAllowed(address))
    .sort((a, b) => {
      const byPriority = workplacePriority({
        absolutePath: a.address, content: "", source: a.entry.source, confidence: a.entry.confidence,
      }) - workplacePriority({
        absolutePath: b.address, content: "", source: b.entry.source, confidence: b.entry.confidence,
      })
      if (byPriority !== 0) return byPriority
      return a.address.localeCompare(b.address)
    })
    .slice(0, MAX_CONTEXT_FILES)

  const contents = await Promise.all(
    candidates.map(({ entry }) => entryContent(entry, daemonUrl, repos, sessionRepo, fetcher)),
  )

  const files: WorkplaceContextFile[] = []
  const seen = new Set<string>()
  candidates.forEach(({ entry, address }, index) => {
    const content = contents[index]
    if (content === null || content === undefined || !content.trim() || seen.has(address)) return
    seen.add(address)
    files.push({
      absolutePath: address,
      relativePath: entry.path.startsWith("/") ? undefined : entry.path,
      content,
      source: entry.source,
      confidence: entry.confidence,
    })
  })

  const transcript = transcriptFromMessages(options.messages, options.parts)
  const context = buildWorkplaceContext({
    sessionId: options.sessionId,
    sessionTitle: options.sessionTitle,
    workspaceRoot: sessionRepo?.root ?? options.directory,
    transcript,
    files,
    excluded: options.excluded,
    budgetTokens: options.budgetTokens ?? DEFAULT_CONTEXT_BUDGET,
  })

  if (context.includedFiles === 0 && transcript.length === 0) {
    return { context: null, reason: "no-files" }
  }
  return { context }
}

export interface LoadedContextFile {
  absolutePath: string
  content: string
  sizeBytes: number
}

/** Read one ledger entry for the human preview sheet. Same resolution rules as
 *  the model context, so what is shown is what would be sent. */
export async function loadContextFile(
  entry: ContextEntry,
  daemonUrl: string,
  directory: string | undefined,
  fetcher: typeof fetch = fetch,
): Promise<LoadedContextFile | null> {
  if (!daemonUrl) return null
  const repos = await fetchDaemonRepos(daemonUrl, fetcher)
  const sessionRepo = repoForDirectory(directory, repos)
  const content = await entryContent(entry, daemonUrl, repos, sessionRepo, fetcher)
  if (content === null) return null
  return {
    absolutePath: absoluteAddress(entry) || entry.path,
    content,
    sizeBytes: content.length,
  }
}
