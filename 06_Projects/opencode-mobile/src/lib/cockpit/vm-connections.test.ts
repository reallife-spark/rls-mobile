import { test } from "node:test"
import assert from "node:assert/strict"
import {
  createVmConnection,
  markVmConnectionUsed,
  normalizeEnvProfiles,
  normalizeVmConnections,
  redactVmConnectionForLog,
  removeVmConnection,
  sortVmConnections,
  upsertVmConnection,
} from "./vm-connections"

test("normalizeVmConnections keeps valid unique connections and defaults", () => {
  const out = normalizeVmConnections([
    { id: "a", label: "Docker dev", kind: "docker", purpose: "Build", repoId: "home" },
    { id: "a", label: "dup" },
    { id: "", label: "bad" },
    { id: "b", label: "VNC host", kind: "vnc" },
  ], 100)
  assert.equal(out.length, 2)
  assert.equal(out[0].purpose, "Build")
  assert.equal(out[1].kind, "vnc")
  assert.equal(out[1].purpose, "VNC control (visual)")
})

test("upsert, remove, mark used, sort", () => {
  const a = createVmConnection({ id: "a", label: "A", kind: "docker" }, 100)!
  const b = createVmConnection({ id: "b", label: "B", kind: "vm" }, 200)!
  let list = upsertVmConnection([], a, 100)
  list = upsertVmConnection(list, b, 200)
  list = markVmConnectionUsed(list, "a", 300)
  assert.deepEqual(sortVmConnections(list).map((c) => c.id), ["a", "b"])
  list = upsertVmConnection(list, { id: "b", label: "B2", kind: "vm" }, 400)
  assert.equal(list.find((c) => c.id === "b")?.label, "B2")
  assert.equal(removeVmConnection(list, "a").length, 1)
})

test("env profiles drop secret-like keys and redact logs", () => {
  const profiles = normalizeEnvProfiles([
    { id: "p1", label: "Dev", values: { FOO: "1", API_TOKEN: "x", PASSWORD: "y", SAFE: "ok" } },
  ])
  assert.deepEqual(profiles[0].values, { FOO: "1", SAFE: "ok" })
  const conn = createVmConnection({ id: "a", label: "A", kind: "vnc" }, 1)!
  assert.deepEqual(redactVmConnectionForLog(conn), { id: "a", label: "A", kind: "vnc", purpose: "VNC control (visual)" })
})
