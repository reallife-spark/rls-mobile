import { test } from "node:test"
import assert from "node:assert/strict"
import { DAEMON_PROXY_PORT, daemonUrlForConnection, effectiveDaemonUrl } from "./daemon-url"

test("the daemon proxy is derived from the active connection host", () => {
  assert.equal(DAEMON_PROXY_PORT, 8788)
  assert.equal(daemonUrlForConnection("http://10.66.0.4:4098"), "http://10.66.0.4:8788")
  assert.equal(daemonUrlForConnection("https://raxxar.example/opencode"), "https://raxxar.example:8788")
  assert.equal(daemonUrlForConnection("http://[::1]:4098"), "http://[::1]:8788")
  assert.equal(daemonUrlForConnection("not a url"), null)
  assert.equal(daemonUrlForConnection(""), null)
})

test("an explicit daemon URL wins over the connection fallback", () => {
  assert.equal(effectiveDaemonUrl("http://daemon.local:9000/", "http://10.66.0.4:4098"), "http://daemon.local:9000")
  assert.equal(effectiveDaemonUrl("  ", "http://10.66.0.4:4098"), "http://10.66.0.4:8788")
  assert.equal(effectiveDaemonUrl("", "not a url"), "")
})

test("the old phone 8787 setting migrates to the WireGuard proxy", () => {
  assert.equal(effectiveDaemonUrl("http://10.66.0.4:8787", "http://10.66.0.4:4098"), "http://10.66.0.4:8788")
  assert.equal(effectiveDaemonUrl("http://other.local:8787", "http://10.66.0.4:4098"), "http://other.local:8787")
  assert.equal(effectiveDaemonUrl("http://10.66.0.4:9000", "http://10.66.0.4:4098"), "http://10.66.0.4:9000")
})
