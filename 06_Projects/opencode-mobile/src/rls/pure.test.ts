import { strict as assert } from "node:assert"
import test from "node:test"

import { belongsToDaemon, loginBody, openCodeProxyBase, serviceLabel, serviceTone } from "./pure"

test("loginBody lowercases and trims the username, keeps the password", () => {
  assert.deepEqual(JSON.parse(loginBody("  Owner ", "secret")), { username: "owner", password: "secret" })
})

test("serviceLabel marks an on-demand service", () => {
  assert.equal(serviceLabel("opencode", "on-demand"), "opencode ·")
  assert.equal(serviceLabel("gitea", "ready"), "gitea ready")
})

test("serviceTone maps the four states", () => {
  assert.equal(serviceTone("ready"), "ready")
  assert.equal(serviceTone("degraded"), "degraded")
  assert.equal(serviceTone("disabled"), "disabled")
  assert.equal(serviceTone("on-demand"), "idle")
})

test("belongsToDaemon matches on origin even with a path or case difference", () => {
  assert.equal(belongsToDaemon("http://10.66.0.4:8788/api/repos", "http://10.66.0.4:8788/ui/"), true)
  assert.equal(belongsToDaemon("HTTP://10.66.0.4:8788/api/repos", "http://10.66.0.4:8788"), true)
  assert.equal(belongsToDaemon("http://10.66.0.4:8788/api", "http://10.66.0.4:8789"), false)
})

test("belongsToDaemon only matches the configured origin", () => {
  assert.equal(belongsToDaemon("http://10.66.0.4:8788/api/repos", "http://10.66.0.4:8788"), true)
  assert.equal(belongsToDaemon("http://10.66.0.4:8788/api/repos", "http://10.66.0.4:8788/"), true)
  assert.equal(belongsToDaemon("http://10.66.0.4:4096/session", "http://10.66.0.4:8788"), false)
  assert.equal(belongsToDaemon("anything", ""), false)
})

test("openCodeProxyBase only proxies the signed-in cockpit host", () => {
  assert.equal(openCodeProxyBase("http://10.66.0.4:8788", "http://10.66.0.4:8788"), "http://10.66.0.4:8788/opencode")
  assert.equal(openCodeProxyBase("http://10.66.0.4:8788/", "http://10.66.0.4:8788"), "http://10.66.0.4:8788/opencode")
  assert.equal(openCodeProxyBase("http://10.66.0.4:8788", "http://10.66.0.9:8788"), null)
  assert.equal(openCodeProxyBase("http://10.66.0.4:8788", null), null)
  assert.equal(openCodeProxyBase("", "http://10.66.0.4:8788"), null)
})
