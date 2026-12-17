// Single-line previews for the transcript ticker. A collapsed block hands the
// marquee one string, so multi-line content (a message, a reasoning trace, a
// command output) is flattened here instead of being cut at its first line.
//
// Dependency-free (types are erased) so it runs under plain `node --test`.

/** Longest preview the marquee will carry. The radius keeps the travel time
 *  readable and the hidden measuring box bounded. */
export const SCROLL_PREVIEW_MAX = 800

/** Strip the markdown markers that read as noise inside a one-line ticker while
 *  leaving the words intact. Fences and rules are dropped by the caller. */
export function cleanPreviewLine(line: string): string {
  return line
    .replace(/^#{1,6}\s+/, "")
    .replace(/^>\s*/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+[.)]\s+/, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

export interface FlattenPreviewOptions {
  /** Hard ceiling; the result is truncated at a word boundary when it exceeds it. */
  max?: number
  /** Text inserted between source lines. */
  separator?: string
  /** Keep code/command lines verbatim apart from collapsing runs of whitespace. */
  raw?: boolean
}

/** Flatten an arbitrary multi-line value into one scrollable line. */
export function flattenPreview(value: string | undefined, options: FlattenPreviewOptions = {}): string {
  if (!value) return ""
  const max = options.max ?? SCROLL_PREVIEW_MAX
  const separator = options.separator ?? " · "
  const raw = options.raw ?? false
  const lines: string[] = []
  for (const entry of value.split(/\r?\n/)) {
    const trimmed = entry.trim()
    if (!trimmed) continue
    if (!raw) {
      if (/^```/.test(trimmed)) continue
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) continue
    }
    const line = raw ? trimmed.replace(/\s+/g, " ").trim() : cleanPreviewLine(trimmed)
    if (line) lines.push(line)
  }
  return truncate(lines.join(separator), max)
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  const slice = text.slice(0, max - 1)
  const boundary = slice.lastIndexOf(" ")
  const head = boundary > max * 0.5 ? slice.slice(0, boundary) : slice
  return `${head.trimEnd()}…`
}
