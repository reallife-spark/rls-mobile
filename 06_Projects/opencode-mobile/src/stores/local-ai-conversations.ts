// Persisted Local AI conversations.
//
// Writes go through this store only. The chat screen keeps the in-flight turn
// in component state (tokens stream many times per second) and calls
// `appendTurn` once the turn ends, so AsyncStorage sees one write per turn
// instead of one per token.
import { create } from "zustand"
import AsyncStorage from "@react-native-async-storage/async-storage"
import {
  capConversations,
  capMessages,
  normalizeConversations,
  sortConversations,
  titleFromMessage,
  type ChatDrafts,
  type ChatMessage,
  type Conversation,
} from "../lib/local-ai/conversations"

const STORAGE_KEY = "opencode_local_ai_conversations"

let sequence = 0
function newId(prefix: string): string {
  sequence += 1
  return `${prefix}-${Date.now().toString(36)}-${sequence}`
}

interface ConversationsState {
  loaded: boolean
  conversations: Conversation[]
  load: () => Promise<void>
  create: (modelId: string) => Conversation
  appendTurn: (
    id: string,
    userText: string,
    assistantText: string,
    attachments?: string[],
    drafts?: ChatDrafts,
  ) => Promise<void>
  remove: (id: string) => Promise<void>
  clear: () => Promise<void>
}

async function persist(conversations: Conversation[]): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(capConversations(conversations)))
  } catch {
    // A full disk must not break chatting: the transcript is a convenience.
  }
}

function buildMessages(
  userText: string,
  assistantText: string,
  attachments?: string[],
  drafts?: ChatDrafts,
): ChatMessage[] {
  const at = Date.now()
  return [
    { id: newId("m"), role: "user", text: userText, at, attachments },
    { id: newId("m"), role: "assistant", text: assistantText, at, ...(drafts ? { drafts } : {}) },
  ]
}

export const useLocalAiConversations = create<ConversationsState>((set, get) => ({
  loaded: false,
  conversations: [],

  load: async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY)
      const parsed = raw ? JSON.parse(raw) : []
      set({ conversations: normalizeConversations(parsed), loaded: true })
    } catch {
      set({ loaded: true })
    }
  },

  create: (modelId) => {
    const now = Date.now()
    const conversation: Conversation = {
      id: newId("c"),
      title: "",
      modelId,
      createdAt: now,
      updatedAt: now,
      messages: [],
    }
    set({ conversations: sortConversations([conversation, ...get().conversations]) })
    void persist(get().conversations)
    return conversation
  },

  appendTurn: async (id, userText, assistantText, attachments, drafts) => {
    const { conversations } = get()
    const next = conversations.map((conversation) => {
      if (conversation.id !== id) return conversation
      return {
        ...conversation,
        title: conversation.title || titleFromMessage(userText),
        updatedAt: Date.now(),
        messages: capMessages([
          ...conversation.messages,
          ...buildMessages(userText, assistantText, attachments, drafts),
        ]),
      }
    })
    set({ conversations: sortConversations(next) })
    await persist(next)
  },

  remove: async (id) => {
    const next = get().conversations.filter((conversation) => conversation.id !== id)
    set({ conversations: next })
    await persist(next)
  },

  clear: async () => {
    set({ conversations: [] })
    await persist([])
  },
}))
