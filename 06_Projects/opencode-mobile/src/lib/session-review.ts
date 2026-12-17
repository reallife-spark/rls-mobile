/** Minimal structural part shape so review extraction stays runtime-free. */
export interface ReviewPart {
  id: string
  type: string
  tool?: string
  state?: {
    status?: string
    input?: unknown
    title?: string
  }
}

export type ReviewChangeKind = "edit" | "write" | "patch"

export interface ReviewChange {
  id: string
  kind: ReviewChangeKind
  tool: string
  file: string
  before: string
  after: string
  /** Raw unified patch for apply_patch; the sheet renders it verbatim. */
  patch?: string
}

export type ReviewStatus = "empty" | "ready"

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

/**
 * Extract the reviewable changes from a session's tool parts. The imported
 * server exposes per-tool edits, not turn/uncommitted/branch groups, so this
 * is deliberately a per-tool model with an explicit limitation in the sheet.
 */
export function collectReviewChanges(parts: readonly ReviewPart[]): ReviewChange[] {
  const changes: ReviewChange[] = []
  for (const part of parts) {
    if (part.type !== "tool" || !part.tool) continue
    if (part.state?.status === "error") continue
    const input = record(part.state?.input)
    if (!input) continue
    const file = text(input.filePath) ?? text(input.file) ?? ""
    if (part.tool === "edit") {
      const before = text(input.oldString)
      const after = text(input.newString)
      if (before === null || after === null) continue
      changes.push({ id: part.id, kind: "edit", tool: part.tool, file, before, after })
    } else if (part.tool === "write") {
      const after = text(input.content)
      if (after === null) continue
      changes.push({ id: part.id, kind: "write", tool: part.tool, file, before: "", after })
    } else if (part.tool === "apply_patch") {
      const patch = text(input.patch)
      if (!patch) continue
      changes.push({ id: part.id, kind: "patch", tool: part.tool, file, before: "", after: "", patch })
    }
  }
  return changes
}

export function reviewStatus(changes: readonly ReviewChange[]): ReviewStatus {
  return changes.length > 0 ? "ready" : "empty"
}

export interface ReviewSummary {
  changes: number
  files: number
}

export function reviewSummary(changes: readonly ReviewChange[]): ReviewSummary {
  const files = new Set(changes.map((change) => change.file).filter(Boolean))
  return { changes: changes.length, files: files.size }
}

/** Selected change by id, falling back to the first entry. */
export function selectReviewChange(
  changes: readonly ReviewChange[],
  id: string | null | undefined,
): ReviewChange | null {
  if (id) {
    const found = changes.find((change) => change.id === id)
    if (found) return found
  }
  return changes[0] ?? null
}

/** Last path segment for the compact change chips. */
export function reviewFileLabel(file: string): string {
  const parts = (file || "").split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] || file || ""
}
