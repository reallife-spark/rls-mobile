// Local AI conversations: the pure part.
//
// A conversation is a plain record so it survives JSON storage and can be
// tested without React, Expo or the native runtime. The store and the screens
// only use the helpers here.
export type ChatRole = "user" | "assistant"

/** The two layers' drafts from a dual-fusion turn, kept so the merged answer
 *  can be audited after reload without re-running anything. */
export interface ChatDrafts {
  cag: string
  rag: string
}

export interface ChatMessage {
  id: string
  role: ChatRole
  text: string
  /** Epoch ms. Kept so a restored transcript still reads in order. */
  at: number
  /** Short labels for non-text input, e.g. "image" or "audio 3.2 s". */
  attachments?: string[]
  /** Dual-fusion drafts behind this answer; absent on ordinary turns. */
  drafts?: ChatDrafts
}

export interface Conversation {
  id: string
  /** Empty until the first user message gives it one. */
  title: string
  modelId: string
  createdAt: number
  updatedAt: number
  messages: ChatMessage[]
}

/** Bounds keep AsyncStorage writes small enough to stay synchronous-ish. */
export const MAX_CONVERSATIONS = 40
export const MAX_MESSAGES_PER_CONVERSATION = 200

export function titleFromMessage(text: string, maxLength = 48): string {
  const cleaned = text.replace(/\s+/g, " ").trim()
  if (!cleaned) return ""
  if (cleaned.length <= maxLength) return cleaned
  return `${cleaned.slice(0, maxLength - 1).trimEnd()}…`
}

/** Newest first — the order the list shows. */
export function sortConversations(conversations: readonly Conversation[]): Conversation[] {
  return [...conversations].sort((a, b) => b.updatedAt - a.updatedAt)
}

export function capConversations(conversations: readonly Conversation[]): Conversation[] {
  return sortConversations(conversations).slice(0, MAX_CONVERSATIONS)
}

export function capMessages(messages: readonly ChatMessage[]): ChatMessage[] {
  if (messages.length <= MAX_MESSAGES_PER_CONVERSATION) return [...messages]
  return messages.slice(messages.length - MAX_MESSAGES_PER_CONVERSATION)
}

export type RelativeBucket =
  | { unit: "now"; value: 0 }
  | { unit: "minute" | "hour" | "day"; value: number }

/** Time bucket for the list subtitle; the screen translates it. */
export function relativeBucket(now: number, then: number): RelativeBucket {
  const seconds = Math.max(0, Math.round((now - then) / 1000))
  if (seconds < 60) return { unit: "now", value: 0 }
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return { unit: "minute", value: minutes }
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return { unit: "hour", value: hours }
  return { unit: "day", value: Math.floor(hours / 24) }
}

function isMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false
  const message = value as Record<string, unknown>
  return (
    typeof message.id === "string" &&
    (message.role === "user" || message.role === "assistant") &&
    typeof message.text === "string" &&
    typeof message.at === "number"
  )
}

function attachmentsOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const labels = value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0)
  return labels.length > 0 ? labels : undefined
}

const MAX_DRAFT_CHARS = 8_000

function draftsOf(value: unknown): ChatDrafts | undefined {
  if (!value || typeof value !== "object") return undefined
  const drafts = value as Record<string, unknown>
  if (typeof drafts.cag !== "string" || typeof drafts.rag !== "string") return undefined
  return {
    cag: drafts.cag.slice(0, MAX_DRAFT_CHARS),
    rag: drafts.rag.slice(0, MAX_DRAFT_CHARS),
  }
}

/**
 * Stored JSON is user-reachable only through this app, but it can still be
 * older than the current shape (or truncated by a kill mid-write). Drop what
 * cannot be rendered instead of throwing.
 */
export function normalizeConversations(raw: unknown): Conversation[] {
  if (!Array.isArray(raw)) return []
  const result: Conversation[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue
    const value = entry as Record<string, unknown>
    if (typeof value.id !== "string" || !value.id) continue
    if (typeof value.modelId !== "string") continue
    const messages = Array.isArray(value.messages)
      ? value.messages.filter(isMessage).map((message) => ({
          ...message,
          attachments: attachmentsOf((message as { attachments?: unknown }).attachments),
          drafts: draftsOf((message as { drafts?: unknown }).drafts),
        }))
      : []
    const createdAt = typeof value.createdAt === "number" ? value.createdAt : 0
    const updatedAt = typeof value.updatedAt === "number" ? value.updatedAt : createdAt
    result.push({
      id: value.id,
      title: typeof value.title === "string" ? value.title : "",
      modelId: value.modelId,
      createdAt,
      updatedAt,
      messages: capMessages(messages),
    })
  }
  return capConversations(result)
}
