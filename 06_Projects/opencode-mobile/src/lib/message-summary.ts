// Short, role-free identifiers for a chat block. The bubble colour already
// says who spoke; the header should say what the block is about instead of
// repeating the word "Assistant" on every turn.
//
// The header ticker scrolls the whole message, so the text case flattens every
// text part and every line instead of stopping at the first one.
//
// Dependency-free (types are erased) so it runs under plain `node --test`.

import { flattenPreview, SCROLL_PREVIEW_MAX } from "./scroll-preview"
import type { Part } from "./sdk"

export interface SummaryLabels {
  thinking: string
  file: string
}

const MAX_SUMMARY = SCROLL_PREVIEW_MAX

function messageText(parts: readonly Part[]): string {
  return parts
    .filter((part) => part.type === "text" && part.text?.trim())
    .map((part) => part.text)
    .join("\n")
}

/** A content summary for the block header, or null when there is nothing to say. */
export function summarizeMessage(parts: readonly Part[], labels: SummaryLabels): string | null {
  const text = messageText(parts)
  if (text) {
    const summary = flattenPreview(text, { max: MAX_SUMMARY })
    if (summary) return summary
  }

  const failed = parts.find((part) => part.type === "tool" && part.state?.error?.message)
  if (failed?.state?.error?.message) {
    return flattenPreview(failed.state.error.message, { max: MAX_SUMMARY }) || failed.state.error.message
  }

  const tools: string[] = []
  for (const part of parts) {
    if (part.type !== "tool") continue
    const name = part.state?.title || part.tool
    if (name && !tools.includes(name)) tools.push(name)
  }
  if (tools.length) {
    const shown = tools.slice(0, 2).join(", ")
    return tools.length > 2 ? `${shown} +${tools.length - 2}` : shown
  }

  if (parts.some((part) => part.type === "reasoning" && part.text?.trim())) return labels.thinking

  const files = parts.filter((part) => part.type === "file")
  if (files.length === 1) return files[0].filename || labels.file
  if (files.length > 1) return `${files.length} × ${labels.file}`

  return null
}
