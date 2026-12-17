// Pure seam for the composer's `@` mention menu and the skills it can attach.
//
// What lives here is deliberately free of React Native and expo imports so
// `scripts/test-pure.mjs` can run it under plain `node --test`:
//   - token detection for the composer's `@` trigger,
//   - text insertion + mention offsets (the payload the v2 prompt API wants),
//   - the repo / library / built-in classification of a discovered skill,
//   - filtering and grouping for the popover,
//   - resolution of the composer's chips into the prompt's attachments.
//
// The server discovers skills from three places, merged per location:
//   repo     <session directory>/.opencode/skills
//   library  the shared set (~/.agents/skills -> home/skills/default)
//   builtin  skill://... shipped with opencode
// The app never decides what is discoverable; it only labels what the server
// returned, using the session directory it is already scoped to.

export interface Skill {
  id: string
  name: string
  description?: string
  /** false means the model may not auto-invoke; the user must pick it. */
  autoinvoke?: boolean
  /** Absolute path, or `skill://...` for a built-in. */
  path: string
}

export type SkillTier = "repo" | "library" | "builtin"

export interface Mention {
  start: number
  end: number
  text: string
}

export interface MentionQuery {
  /** Index of the `@` in the composer text. */
  start: number
  /** Text typed after the `@`, without whitespace. */
  query: string
}

export type MentionKind = "skill" | "agent" | "file"

/** One selected mention, before the text offsets are resolved at send time. */
export interface MentionChip {
  kind: MentionKind
  /** Skill id, agent name, or absolute file path. */
  value: string
  /** Label inserted into the text after `@`. */
  label: string
}

export interface PromptMentions {
  skills: Array<{ id: string; mention: Mention }>
  agents: Array<{ name: string; mention: Mention }>
  files: Array<{ uri: string; name: string; mention: Mention }>
}

/** Longest text after `@` still treated as a query; past this the user is
 *  almost certainly writing prose (or an email) and the menu would be noise. */
const MAX_QUERY_LENGTH = 40

/**
 * The live `@` token at the caret, or null. A token starts at the beginning of
 * the text or after whitespace and contains no whitespace, so `me@example.com`
 * and `@media` inside a sentence never open the menu. A doubled `@@` is an
 * escape and stays literal.
 */
export function mentionQuery(text: string, caret?: number): MentionQuery | null {
  if (!text) return null
  const end = Math.max(0, Math.min(caret ?? text.length, text.length))
  const before = text.slice(0, end)
  const start = before.lastIndexOf("@")
  if (start < 0) return null
  if (start > 0 && !/\s/.test(before[start - 1])) return null
  const query = before.slice(start + 1)
  if (/\s/.test(query)) return null
  if (query.length > MAX_QUERY_LENGTH) return null
  if (query.startsWith("@")) return null
  return { start, query }
}

/**
 * Replace the live token with `@label ` and report where the mention landed.
 * The partial query after `@` is dropped, so selecting from a filtered menu
 * always commits the full label.
 */
export function insertMention(
  text: string,
  start: number,
  label: string,
): { text: string; mention: Mention; caret: number } {
  const at = Math.max(0, Math.min(start, text.length))
  const head = text.slice(0, at)
  // Drop the partial query token (`@cod`) but keep anything after it.
  const tail = text.slice(at + 1).replace(/^\S*/, "").replace(/^\s+/, "")
  const token = `@${label}`
  const next = tail ? `${head}${token} ${tail}` : `${head}${token} `
  const mentionStart = head.length
  return {
    text: next,
    mention: { start: mentionStart, end: mentionStart + token.length, text: token },
    caret: mentionStart + token.length + 1,
  }
}

const OPENCODE_SKILL_MARKERS = ["/.opencode/skills/", "/.opencode/skill/"]

/** Which discovery source a skill came from. The repo tier is the project's
 *  own `.opencode/skills` directory — the convention every unit follows — and
 *  everything else absolute is the shared library. The path is checked rather
 *  than the session directory so Home's shared set stays "Library" even though
 *  it lives inside Home's tree. */
export function classifySkill(skill: Skill): SkillTier {
  if (skill.path.startsWith("skill://")) return "builtin"
  if (OPENCODE_SKILL_MARKERS.some((marker) => skill.path.includes(marker))) return "repo"
  return "library"
}

function score(skill: Skill, query: string): number {
  const q = query.toLowerCase()
  const name = skill.name.toLowerCase()
  if (!q) return 0
  if (name === q) return 0
  if (name.startsWith(q)) return 1
  if (name.includes(q)) return 2
  if ((skill.description ?? "").toLowerCase().includes(q)) return 3
  if (skill.id.toLowerCase().includes(q)) return 4
  return -1
}

/** Filter by name first, description second, and keep server order inside a
 *  score band so the popover is stable while typing. */
export function filterSkills(skills: Skill[], query: string): Skill[] {
  const q = query.trim()
  if (!q) return skills
  return skills
    .map((skill, index) => ({ skill, index, rank: score(skill, q) }))
    .filter((row) => row.rank >= 0)
    .sort((left, right) => left.rank - right.rank || left.index - right.index)
    .map((row) => row.skill)
}

export interface SkillGroup {
  tier: SkillTier
  skills: Skill[]
}

/** Repo first (the project's own vocabulary), then the shared library, then
 *  the built-ins. Empty groups are dropped so the popover has no dead headers. */
export function groupSkills(skills: Skill[]): SkillGroup[] {
  const buckets: Record<SkillTier, Skill[]> = { repo: [], library: [], builtin: [] }
  for (const skill of skills) buckets[classifySkill(skill)].push(skill)
  const order: SkillTier[] = ["repo", "library", "builtin"]
  return order.filter((tier) => buckets[tier].length > 0).map((tier) => ({ tier, skills: buckets[tier] }))
}

/** Absolute filesystem path -> the prompt's attachment URI (`file:///...`).
 *  The server reads the file itself, so no base64 is uploaded for text files. */
export function fileUri(absolute: string): string {
  return `file://${encodeURI(absolute)}`
}

/**
 * Map the composer's chips to prompt attachments by locating each chip's token
 * in the final text. Chips whose token the user deleted are dropped, so a send
 * never carries a stale attachment. Each token is claimed once, in text order,
 * so repeated mentions keep distinct offsets and a chip inserted later but
 * placed earlier in the text still resolves.
 */
export function resolveMentions(text: string, chips: MentionChip[]): PromptMentions {
  const out: PromptMentions = { skills: [], agents: [], files: [] }
  const claimed: Array<[number, number]> = []
  const overlaps = (start: number, end: number) => claimed.some(([a, b]) => start < b && end > a)

  for (const chip of chips) {
    const token = `@${chip.label}`
    let start = text.indexOf(token)
    while (start >= 0 && overlaps(start, start + token.length)) start = text.indexOf(token, start + 1)
    if (start < 0) continue
    const mention: Mention = { start, end: start + token.length, text: token }
    claimed.push([mention.start, mention.end])
    if (chip.kind === "skill") {
      out.skills.push({ id: chip.value, mention })
      continue
    }
    if (chip.kind === "agent") {
      out.agents.push({ name: chip.value, mention })
      continue
    }
    out.files.push({ uri: fileUri(chip.value), name: chip.label, mention })
  }
  return out
}

/** True when the send carries anything besides plain text. */
export function hasMentions(mentions: PromptMentions): boolean {
  return mentions.skills.length > 0 || mentions.agents.length > 0 || mentions.files.length > 0
}
