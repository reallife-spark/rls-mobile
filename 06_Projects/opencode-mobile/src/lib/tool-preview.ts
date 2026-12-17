// One-line preview of a tool call's hidden payload. Collapsed tool cards show
// this in a marquee, so the reader can see the whole card without expanding it:
// the identifying input first, then the output (or written content/patch).

import { flattenPreview, SCROLL_PREVIEW_MAX } from "./scroll-preview"

export interface ToolPreviewSource {
  tool?: string
  state?: {
    input?: unknown
    output?: unknown
  }
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined
}

function field(input: unknown, key: string): string | undefined {
  if (!input || typeof input !== "object") return undefined
  return text((input as Record<string, unknown>)[key])
}

function lines(value: string | undefined, separator = " "): string {
  return flattenPreview(value, { raw: true, separator, max: SCROLL_PREVIEW_MAX })
}

/** Join the identifying input and the hidden payload into one stream. Every
 *  source line break is shown as a dot so the whole multi-line payload stays
 *  readable in the single-line ticker. */
function compose(...parts: Array<string | undefined>): string {
  return lines(
    parts.filter((part): part is string => typeof part === "string" && part.trim().length > 0).join("\n"),
    " · ",
  )
}

/** Single-line, whitespace-collapsed preview of the whole payload. Empty when
 *  the part has nothing worth previewing (no command, no path, no output). */
export function toolPreview(tool: ToolPreviewSource): string {
  const name = tool.tool ?? ""
  const input = tool.state?.input
  const output = text(tool.state?.output)
  switch (name) {
    case "bash":
      return compose(field(input, "command"), output)
    case "read":
      return compose(field(input, "filePath") ?? field(input, "path"), output)
    case "write":
      return compose(field(input, "filePath") ?? field(input, "path"), field(input, "content"), output)
    case "edit": {
      const change = [field(input, "oldString"), field(input, "newString")].filter(Boolean).join(" → ")
      return compose(field(input, "filePath") ?? field(input, "path"), change, output)
    }
    case "apply_patch":
      return compose(field(input, "filePath"), field(input, "patch"), output)
    case "glob":
    case "grep":
    case "list":
    case "codesearch":
      return compose(field(input, "pattern"), field(input, "path"), output)
    case "webfetch":
    case "websearch":
      return compose(field(input, "url") ?? field(input, "query"), output)
    case "task":
      return compose(lines(field(input, "description") ?? field(input, "prompt"), " · "), output)
    case "todowrite": {
      const todos = input && typeof input === "object" ? (input as Record<string, unknown>).todos : undefined
      if (!Array.isArray(todos)) return ""
      return lines(todos.map((todo) => field(todo, "content")).filter(Boolean).join("\n"), " · ")
    }
    default:
      return compose(output ?? field(input, "description") ?? field(input, "command"))
  }
}
