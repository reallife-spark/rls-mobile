import { test } from "node:test"
import assert from "node:assert/strict"
import { desktopSandboxesFromPayload, vncWebSocketUrl } from "./desktop"

test("desktop sandboxes are validated and keep only usable proxy URLs", () => {
  assert.deepEqual(desktopSandboxesFromPayload({
    sandboxes: [
      { id: "desk-1", seat: "desk-1", status: "running", proxyUrl: "http://10.66.0.4:8788/ws/desktop/desk-1" },
      { id: "", status: "running", proxyUrl: "http://x" },
      { id: "desk-2", status: "running" },
      "junk",
    ],
  }), [{ id: "desk-1", seat: "desk-1", status: "running", proxyUrl: "http://10.66.0.4:8788/ws/desktop/desk-1" }])
  assert.deepEqual(desktopSandboxesFromPayload({
    sandboxes: [{ id: "desk-2", seat: "desk-b", status: "running", proxyUrl: "http://x", driver: "ai" }],
  }), [{ id: "desk-2", seat: "desk-b", status: "running", proxyUrl: "http://x", driver: "ai" }])
  assert.deepEqual(desktopSandboxesFromPayload({}), [])
})

test("the proxy URL becomes a websocket URL for noVNC", () => {
  assert.equal(vncWebSocketUrl("http://10.66.0.4:8788/ws/desktop/desk-1"), "ws://10.66.0.4:8788/ws/desktop/desk-1")
  assert.equal(vncWebSocketUrl("https://host/ws/desktop/x"), "wss://host/ws/desktop/x")
  assert.equal(vncWebSocketUrl("ws://host/ws/desktop/x"), "ws://host/ws/desktop/x")
  assert.equal(vncWebSocketUrl("ftp://host/x"), null)
  assert.equal(vncWebSocketUrl(""), null)
})
