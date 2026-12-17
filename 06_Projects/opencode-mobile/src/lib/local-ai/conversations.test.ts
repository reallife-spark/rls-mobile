import { test } from "node:test"
import assert from "node:assert/strict"
import {
  MAX_CONVERSATIONS,
  capConversations,
  capMessages,
  normalizeConversations,
  relativeBucket,
  sortConversations,
  titleFromMessage,
  type ChatMessage,
  type Conversation,
} from "./conversations"

function message(id: string, role: "user" | "assistant", text: string): ChatMessage {
  return { id, role, text, at: 1 }
}

function conversation(id: string, updatedAt: number, messages: ChatMessage[] = []): Conversation {
  return { id, title: "", modelId: "gemma-4-e2b", createdAt: 0, updatedAt, messages }
}

test("titles come from the first message and stay one line", () => {
  assert.equal(titleFromMessage("  say   hello \n in five words "), "say hello in five words")
  assert.equal(titleFromMessage("   "), "")
  const long = titleFromMessage("x".repeat(80))
  assert.equal(long.length, 48)
  assert.ok(long.endsWith("…"))
})

test("conversations sort newest first and are capped", () => {
  const list = [conversation("a", 1), conversation("b", 3), conversation("c", 2)]
  assert.deepEqual(sortConversations(list).map((c) => c.id), ["b", "c", "a"])

  const many = Array.from({ length: MAX_CONVERSATIONS + 5 }, (_, index) => conversation(`c${index}`, index))
  assert.equal(capConversations(many).length, MAX_CONVERSATIONS)
  assert.equal(capConversations(many)[0].id, `c${MAX_CONVERSATIONS + 4}`)
})

test("message history keeps the most recent messages", () => {
  const messages = Array.from({ length: 250 }, (_, index) => message(`m${index}`, "user", `${index}`))
  const capped = capMessages(messages)
  assert.equal(capped.length, 200)
  assert.equal(capped[0].text, "50")
  assert.equal(capped[capped.length - 1].text, "249")
})

test("stored JSON is repaired, not trusted", () => {
  const normalized = normalizeConversations([
    { id: "ok", modelId: "gemma-4-e2b", title: "hello", createdAt: 1, updatedAt: 2, messages: [message("m1", "user", "hi")] },
    { id: "bad-messages", modelId: "gemma-4-e2b", messages: [{ role: "user" }] },
    { modelId: "gemma-4-e2b" },
    "nonsense",
    null,
  ])
  assert.deepEqual(normalized.map((c) => c.id).sort(), ["bad-messages", "ok"])
  assert.equal(normalized.find((c) => c.id === "bad-messages")?.messages.length, 0)
  assert.equal(normalizeConversations({ nope: true }).length, 0)
})

test("relative time buckets stay coarse", () => {
  const now = 10_000_000
  assert.deepEqual(relativeBucket(now, now - 10_000), { unit: "now", value: 0 })
  assert.deepEqual(relativeBucket(now, now - 5 * 60_000), { unit: "minute", value: 5 })
  assert.deepEqual(relativeBucket(now, now - 3 * 3_600_000), { unit: "hour", value: 3 })
  assert.deepEqual(relativeBucket(now, now - 2 * 86_400_000), { unit: "day", value: 2 })
  // A clock that jumped backwards must not produce negative ages.
  assert.deepEqual(relativeBucket(now, now + 60_000), { unit: "now", value: 0 })
})

test("dual-fusion drafts survive normalization and junk drafts are dropped", () => {
  const normalized = normalizeConversations([
    {
      id: "c1", modelId: "gemma-4-e2b", createdAt: 1, updatedAt: 2,
      messages: [
        { id: "m1", role: "assistant", text: "merged", at: 3, drafts: { cag: "cache draft", rag: "search draft" } },
        { id: "m2", role: "assistant", text: "plain", at: 4, drafts: { cag: 42 } },
        { id: "m3", role: "assistant", text: "none", at: 5 },
      ],
    },
  ])
  const messages = normalized[0].messages
  assert.deepEqual(messages[0].drafts, { cag: "cache draft", rag: "search draft" })
  assert.equal(messages[1].drafts, undefined)
  assert.equal(messages[2].drafts, undefined)
})
