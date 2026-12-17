import { test } from "node:test"
import assert from "node:assert/strict"
import { ptyCwdForSession, ptyWebSocketUrl } from "./terminal"

test("the PTY websocket URL follows the daemon URL", () => {
  assert.equal(ptyWebSocketUrl("http://10.66.0.4:8788"), "ws://10.66.0.4:8788/ws/pty")
  assert.equal(ptyWebSocketUrl("http://10.66.0.4:8788/"), "ws://10.66.0.4:8788/ws/pty")
  assert.equal(ptyWebSocketUrl("https://host"), "wss://host/ws/pty")
  assert.equal(ptyWebSocketUrl("ws://host"), "ws://host/ws/pty")
  assert.equal(ptyWebSocketUrl("ftp://host"), null)
  assert.equal(ptyWebSocketUrl(""), null)
})

test("the PTY cwd uses the deepest root and falls back to a served repo", () => {
  const repos = [
    { id: "home", root: "/mnt/knowledge/home" },
    { id: "nested", root: "/mnt/knowledge/home/checkout" },
  ]
  assert.equal(ptyCwdForSession("/mnt/knowledge/home/checkout/src", repos), "/mnt/knowledge/home/checkout")
  assert.equal(ptyCwdForSession("/mnt/knowledge/home/00_System", repos), "/mnt/knowledge/home")
  // A stale session directory outside every root must not produce an invalid cwd.
  assert.equal(ptyCwdForSession("/tmp/elsewhere", repos), "/mnt/knowledge/home")
  assert.equal(ptyCwdForSession(undefined, repos), "/mnt/knowledge/home")
  const noHome = [{ id: "rls-ui", root: "/mnt/knowledge/rls-ui" }]
  assert.equal(ptyCwdForSession("/tmp/elsewhere", noHome), "/mnt/knowledge/rls-ui")
  assert.equal(ptyCwdForSession("/tmp/elsewhere", []), null)
})
