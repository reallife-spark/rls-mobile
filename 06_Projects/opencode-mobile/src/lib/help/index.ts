import { HELP_PAGES, type HelpPage } from "./content.generated"

export type { HelpPage }

const WORDS = /[a-z0-9]+/g
const STOP_WORDS = new Set([
  "a", "an", "and", "are", "can", "do", "does", "for", "from", "how", "i", "in", "is", "it",
  "my", "of", "on", "or", "the", "this", "to", "use", "what", "when", "where", "which", "why",
  "with", "you", "your",
])

/** User-facing pages for the in-app reader and the Local AI help layer. */
export function helpPages(audience: HelpPage["audience"]): HelpPage[] {
  return HELP_PAGES.filter((page) => page.audience === audience).sort((a, b) => a.order - b.order)
}

function tokens(text: string): string[] {
  return (text.toLowerCase().match(WORDS) ?? []).filter((word) => word.length > 1)
}

/** Rank help pages against a question using the title, summary and keywords. */
export function helpPagesForQuestion(question: string, limit = 2): HelpPage[] {
  const words = new Set(tokens(question).filter((word) => !STOP_WORDS.has(word)))
  if (words.size === 0) return []
  return helpPages("user")
    .filter((page) => page.id !== "quick-help")
    .map((page) => {
      const title = new Set(tokens(page.title))
      const summary = new Set(tokens(page.summary))
      const keywords = new Set(page.keywords.flatMap(tokens))
      const body = new Set(tokens(page.body))
      let score = 0
      for (const word of words) {
        if (title.has(word)) score += 6
        if (keywords.has(word)) score += 4
        if (summary.has(word)) score += 2
        if (body.has(word)) score += 1
      }
      return { page, score }
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.page.order - b.page.order)
    .slice(0, limit)
    .map((entry) => entry.page)
}

/** The short always-on overview: enough to route broad app questions. */
export function localAiHelpOverview(): string {
  const page = helpPages("user").find((candidate) => candidate.id === "quick-help")
  return page?.body ?? ""
}

/**
 * Attach the most relevant app help to a turn. This is independent of RAG/CAG
 * and never calls the daemon, so app questions work offline on every model.
 */
export function localAiHelpForQuestion(question: string, maxChars = 5000): string {
  const matches = helpPagesForQuestion(question).filter((page) => page.id !== "quick-help")
  if (matches.length === 0) return ""
  let budget = maxChars
  const parts: string[] = []
  for (const page of matches) {
    const block = `## ${page.title}\n\n${page.body}`
    if (block.length > budget) {
      if (parts.length === 0) parts.push(block.slice(0, budget))
      break
    }
    parts.push(block)
    budget -= block.length
  }
  return parts.join("\n\n")
}

/** The always-on system prompt for RLS Mobile app questions. */
export function localAiHelpInstruction(): string {
  const overview = localAiHelpOverview()
  return [
    "RLS Mobile app help. Use this documentation when the user asks how to use RLS Mobile, and prefer it over general knowledge.",
    "Answer only from the help below and any RLS Mobile help section attached to the user's message. If the help does not cover the question, say it is not covered by the bundled help and point to Settings > Documentation. Do not invent screens, settings or steps.",
    "For coding or unrelated tasks, ignore this help and answer the task normally.",
    overview ? `RLS Mobile quick help:\n\n${overview}` : "",
  ]
    .filter(Boolean)
    .join("\n\n")
}
