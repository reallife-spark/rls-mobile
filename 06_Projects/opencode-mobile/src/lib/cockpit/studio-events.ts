import { resolveStudioRepo, studioAbsolutePath, studioRelativePath, type StudioRepo } from "./studio"

export interface StudioFileEdit {
  path: string
  repo?: string
  directory?: string
}

const handlers = new Set<(edit: StudioFileEdit) => void>()

export function studioFileEditFromSsePayload(payload: unknown): StudioFileEdit | null {
  if (typeof payload !== "object" || payload === null) return null
  if (!("type" in payload) || payload.type !== "filesystem.changed" || !("properties" in payload)) return null

  const { properties } = payload
  if (typeof properties !== "object" || properties === null || !("file" in properties)) return null

  const fields = properties as Record<string, unknown>
  const { file, repo, directory } = fields
  if (typeof file !== "string" || !file) return null
  if (repo !== undefined && (typeof repo !== "string" || !repo)) return null
  if (directory !== undefined && typeof directory !== "string") return null
  return { path: file, ...(repo !== undefined && { repo }), ...(directory !== undefined && { directory }) }
}

export function emitStudioFileEdit(edit: StudioFileEdit): void {
  for (const handler of handlers) handler(edit)
}

export function dispatchStudioFileEdit(payload: unknown): void {
  const edit = studioFileEditFromSsePayload(payload)
  if (edit) emitStudioFileEdit(edit)
}

export function studioEditMatches(
  edit: StudioFileEdit,
  target: { repo: string; path: string },
  repos: readonly StudioRepo[],
  bound?: { repo: string; path: string } | null,
): boolean {
  if (bound && (bound.repo !== target.repo || bound.path !== target.path)) return false
  if (edit.repo !== undefined && edit.repo !== target.repo) return false
  const directory = studioAbsolutePath(edit.directory)
  if (edit.directory !== undefined && (!directory || resolveStudioRepo(directory, repos)?.id !== target.repo)) return false

  let absolute = studioAbsolutePath(edit.path)
  if (!absolute) {
    if (!studioRelativePath(edit.path)) return false
    // A bare relative path on the server-wide stream has no repo identity
    // unless Cockpit has a live bound Studio scope and the path resolves
    // unambiguously to that same bound file.
    const root = directory ?? (edit.repo ? repos.find(repo => repo.id === edit.repo)?.root : undefined)
    if (root) {
      absolute = `${root.replace(/\/$/, "")}/${edit.path}`
    } else {
      if (!bound || bound.repo !== target.repo) return false
      const boundRepo = repos.find((r) => r.id === bound.repo)
      if (!boundRepo) return false
      const candidate = `${boundRepo.root.replace(/\/$/, "")}/${edit.path}`
      const owner = resolveStudioRepo(candidate, repos)
      if (!owner || owner.id !== bound.repo) return false
      absolute = candidate
    }
  }

  const repo = resolveStudioRepo(absolute, repos)
  if (!repo || repo.id !== target.repo) return false
  return absolute === `${repo.root.replace(/\/$/, "")}/${target.path}`
}

export function subscribeStudioFileEdits(handler: (edit: StudioFileEdit) => void): () => void {
  handlers.add(handler)
  return () => {
    handlers.delete(handler)
  }
}

export function clearStudioFileEditHandlers(): void {
  handlers.clear()
}
