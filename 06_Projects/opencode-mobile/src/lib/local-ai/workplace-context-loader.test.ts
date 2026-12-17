import assert from "node:assert/strict"
import test from "node:test"
import type { Message, Part } from "../sdk"
import {
  isContextPathAllowed,
  loadWorkplaceContext,
  transcriptFromMessages,
} from "./workplace-context-loader"

const ROOT = "/mnt/knowledge/home"

function response(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  })
}

function fakeDaemon(files: Record<string, string>, calls: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input)
    calls.push(url)
    if (url.endsWith("/api/repos")) {
      return response([{ id: "home", root: ROOT }])
    }
    const marker = "/api/files/home/"
    const index = url.indexOf(marker)
    if (index < 0) return response({ error: "not found" }, 404)
    const path = decodeURIComponent(url.slice(index + marker.length))
    const content = files[path]
    if (content === undefined) return response({ error: "not found" }, 404)
    return response({ content, size: content.length })
  }) as unknown as typeof fetch
}

const message = (id: string, role: "user" | "assistant", created = 1): Message => ({
  id,
  sessionID: "ses_1",
  role,
  time: { created },
})

test("isContextPathAllowed blocks secrets, binaries and build output", () => {
  assert.equal(isContextPathAllowed("src/index.ts"), true)
  assert.equal(isContextPathAllowed("bin/home"), true)
  assert.equal(isContextPathAllowed(".env"), false)
  assert.equal(isContextPathAllowed("config/.env.local"), false)
  assert.equal(isContextPathAllowed("keys/deploy.pem"), false)
  assert.equal(isContextPathAllowed("models/a.litertlm"), false)
  assert.equal(isContextPathAllowed("node_modules/react/index.js"), false)
  assert.equal(isContextPathAllowed("app/build/out.js"), false)
})

test("transcriptFromMessages keeps user and assistant text, skips tools", () => {
  const messages = [
    message("m1", "user", 1),
    message("m2", "assistant", 2),
  ]
  const parts: Record<string, Part[]> = {
    m1: [{ id: "p1", messageID: "m1", type: "text", text: "fix the cockpit" }],
    m2: [
      { id: "p2", messageID: "m2", type: "reasoning", text: "internal" },
      { id: "p3", messageID: "m3", type: "text", text: "done" },
      { id: "p4", messageID: "m2", type: "tool", tool: "read", state: { status: "completed" } },
    ],
  }
  assert.deepEqual(transcriptFromMessages(messages, parts), [
    { role: "user", text: "fix the cockpit" },
    { role: "assistant", text: "done" },
  ])
})

test("loadWorkplaceContext reads workspace files through the daemon and keeps absolute addresses", async () => {
  const calls: string[] = []
  const files = {
    "AGENTS.md": "read this first",
    "05_Knowledge/MEMORY.md": "standing state",
    "02_Daily/PLAN.md": "current step",
    "src/lib/cockpit/context-ledger.ts": "export const ledger = true",
  }
  const messages = [message("m1", "user", 1), message("m2", "assistant", 2)]
  const parts: Record<string, Part[]> = {
    m1: [{ id: "p1", messageID: "m1", type: "text", text: "wire the workspace context" }],
    m2: [
      { id: "p2", messageID: "m2", type: "text", text: "reading the ledger" },
      {
        id: "p3",
        messageID: "m2",
        type: "tool",
        tool: "read",
        state: { status: "completed", input: { filePath: "src/lib/cockpit/context-ledger.ts" } },
      },
    ],
  }

  const loaded = await loadWorkplaceContext({
    daemonUrl: "http://daemon.test",
    directory: ROOT,
    sessionId: "ses_1",
    sessionTitle: "Cockpit work",
    messages,
    parts,
    fetcher: fakeDaemon(files, calls),
  })

  assert.ok(loaded.context)
  assert.equal(loaded.reason, undefined)
  assert.match(loaded.context.systemText, /### \/mnt\/knowledge\/home\/AGENTS\.md/)
  assert.match(loaded.context.systemText, /read this first/)
  assert.match(loaded.context.systemText, /### \/mnt\/knowledge\/home\/src\/lib\/cockpit\/context-ledger\.ts/)
  assert.match(loaded.context.systemText, /wire the workspace context/)
  assert.ok(calls.some((call) => call.includes("/api/files/home/AGENTS.md")))
})

test("loadWorkplaceContext does not fetch denied paths", async () => {
  const calls: string[] = []
  const messages = [message("m1", "assistant", 1)]
  const parts: Record<string, Part[]> = {
    m1: [
      {
        id: "p1",
        messageID: "m1",
        type: "tool",
        tool: "read",
        state: { status: "completed", input: { filePath: ".env" } },
      },
    ],
  }
  await loadWorkplaceContext({
    daemonUrl: "http://daemon.test",
    directory: ROOT,
    sessionId: "ses_1",
    messages,
    parts,
    fetcher: fakeDaemon({}, calls),
  })
  assert.equal(calls.some((call) => call.includes(".env")), false)
})

test("loadWorkplaceContext reports no session and offline explicitly", async () => {
  const none = await loadWorkplaceContext({ daemonUrl: "http://daemon.test", messages: [], parts: {} })
  assert.equal(none.context, null)
  assert.equal(none.reason, "no-session")

  const offline = await loadWorkplaceContext({ sessionId: "ses_1", messages: [], parts: {} })
  assert.equal(offline.context, null)
  assert.equal(offline.reason, "offline")
})
