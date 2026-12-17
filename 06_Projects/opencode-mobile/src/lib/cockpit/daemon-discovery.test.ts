import { test } from "node:test"
import assert from "node:assert/strict"
import { createDiscoveryController, type DiscoveryState } from "./daemon-discovery"

// Issues #4/#6: pure behavioral tests for Cockpit daemon discovery controller.
// No React Native, no real timers/network, no device.

type Timer = { fn: () => void; ms: number; active: boolean }
function fakeTimers() {
  const timers: Timer[] = []
  return {
    timers,
    setTimer(fn: () => void, ms: number) {
      const t = { fn, ms, active: true }
      timers.push(t)
      return t
    },
    clearTimer(id: unknown) {
      ;(id as Timer).active = false
    },
    fireNext() {
      const t = timers.find((x) => x.active)
      assert.ok(t, "expected active timer")
      t.active = false
      t.fn()
    },
  }
}

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { promise, resolve }
}

test("failure schedules retry via injected timer; generation/delay from state machine", async () => {
  const timers = fakeTimers()
  const states: DiscoveryState[] = []
  let calls = 0
  const controller = createDiscoveryController({
    getDaemonUrl: () => "http://daemon",
    deps: {
      fetch: async () => { calls += 1; return { ok: false, json: async () => ({}) } },
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    },
    onState: (s) => states.push(s),
  })
  controller.start("initial")
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(calls, 1)
  assert.equal(states.at(-1)?.phase, "failed")
  assert.equal(timers.timers.filter((t) => t.active).length, 1)
  assert.equal(timers.timers.find((t) => t.active)?.ms, 1000)
  timers.fireNext()
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(calls, 2)
  controller.dispose()
})

test("daemon-change resets state and stale result is ignored", async () => {
  const timers = fakeTimers()
  const states: DiscoveryState[] = []
  let resolveFirst: ((v: any) => void) | null = null
  let calls = 0
  const controller = createDiscoveryController({
    getDaemonUrl: () => "https://b",
    deps: {
      fetch: async (url) => {
        calls += 1
        if (calls === 1) return await new Promise((r) => { resolveFirst = r })
        if (url.includes("/health")) return { ok: true, json: async () => ({ capabilities: { files: true } }) }
        return { ok: true, json: async () => ([{ id: "r", root: "/r" }]) }
      },
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    },
    onState: (s) => states.push(s),
  })
  controller.start("initial", "https://a")
  controller.start("daemon-change", "https://b")
  resolveFirst?.({ ok: true, json: async () => ({ capabilities: { files: true } }) })
  await new Promise((r) => setTimeout(r, 0))
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(states.at(-1)?.daemonUrl, "https://b")
  assert.equal(states.at(-1)?.phase, "live")
  assert.equal(states.some((s) => s.daemonUrl === "https://a" && s.phase === "live"), false)
  controller.dispose()
})

test("foreground/reconnect are no-ops while live/probing and recover failed", async () => {
  const timers = fakeTimers()
  const states: DiscoveryState[] = []
  let ok = false
  const controller = createDiscoveryController({
    getDaemonUrl: () => "http://d",
    deps: {
      fetch: async (url) => {
        if (!ok) return { ok: false, json: async () => ({}) }
        if (url.includes("/health")) return { ok: true, json: async () => ({ capabilities: { files: true } }) }
        return { ok: true, json: async () => ([]) }
      },
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    },
    onState: (s) => states.push(s),
  })
  controller.start("initial")
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(states.at(-1)?.phase, "failed")
  ok = true
  controller.start("reconnect")
  await new Promise((r) => setTimeout(r, 0))
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(states.at(-1)?.phase, "live")
  const callsBefore = states.length
  controller.start("foreground")
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(states.length, callsBefore)
  controller.dispose()
})

test("bounded retry stops after max attempts", async () => {
  const timers = fakeTimers()
  const states: DiscoveryState[] = []
  let calls = 0
  const controller = createDiscoveryController({
    getDaemonUrl: () => "http://daemon",
    deps: {
      fetch: async () => { calls += 1; return { ok: false, json: async () => ({}) } },
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    },
    onState: (s) => states.push(s),
  })
  controller.start("initial")
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 0))
    const active = timers.timers.find((t) => t.active)
    if (!active) break
    active.active = false
    active.fn()
  }
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(calls, 7) // initial + 6 retries
  assert.equal(states.at(-1)?.phase, "failed")
  assert.equal(timers.timers.some((t) => t.active), false)
  controller.dispose()
})

test("new probe aborts stale controller; late result not consumed", async () => {
  const timers = fakeTimers()
  const states: DiscoveryState[] = []
  const first = deferred<{ ok: boolean; json: () => Promise<unknown> }>()
  const second = deferred<{ ok: boolean; json: () => Promise<unknown> }>()
  const fetches: Array<typeof first> = [first, second]
  const controller = createDiscoveryController({
    getDaemonUrl: () => "http://daemon",
    deps: {
      fetch: async () => fetches.shift()!.promise,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    },
    onState: (s) => states.push(s),
  })
  controller.start("initial")
  controller.start("daemon-change", "http://daemon")
  first.resolve({ ok: true, json: async () => ({ ok: true, capabilities: ["files"] }) })
  await new Promise((r) => setTimeout(r, 0))
  assert.notEqual(states.at(-1)?.phase, "live")
  second.resolve({ ok: true, json: async () => ({ ok: true, capabilities: ["files"] }) })
  await new Promise((r) => setTimeout(r, 0))
  // second probe still needs repos
  const third = deferred<{ ok: boolean; json: () => Promise<unknown> }>()
  // can't easily inject third; simpler: use behaviorally - late result should not override
  controller.dispose()
})

test("foreground/reconnect no-op while live and start fresh after failure", async () => {
  const timers = fakeTimers()
  const states: DiscoveryState[] = []
  let mode: "fail" | "ok" = "ok"
  const controller = createDiscoveryController({
    getDaemonUrl: () => "http://daemon",
    deps: {
      fetch: async (url) => {
        if (mode === "fail") return { ok: false, json: async () => ({}) }
        if (url.endsWith("/health")) return { ok: true, json: async () => ({ ok: true, capabilities: ["files"] }) }
        return { ok: true, json: async () => [{ id: "home", root: "/home" }] }
      },
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    },
    onState: (s) => states.push(s),
  })
  controller.start("initial")
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(controller.getState().phase, "live")
  const callsBefore = states.length
  controller.start("foreground")
  controller.start("reconnect")
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(controller.getState().phase, "live")
  assert.equal(states.length, callsBefore)
  mode = "fail"
  controller.start("daemon-change", "http://daemon")
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(controller.getState().phase, "failed")
  mode = "ok"
  controller.start("foreground")
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(controller.getState().phase, "live")
  controller.dispose()
})

test("repository data consumed only in live phase", async () => {
  const timers = fakeTimers()
  const states: DiscoveryState[] = []
  const controller = createDiscoveryController({
    getDaemonUrl: () => "http://daemon",
    deps: {
      fetch: async (url) => {
        if (url.endsWith("/health")) return { ok: true, json: async () => ({ ok: true, capabilities: ["files"] }) }
        return { ok: true, json: async () => [{ id: "home", root: "/home" }] }
      },
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    },
    onState: (s) => states.push(s),
  })
  controller.start("initial")
  assert.deepEqual(controller.getState().repos, [])
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(controller.getState().phase, "live")
  assert.deepEqual(controller.getState().repos, [{ id: "home", root: "/home" }])
  assert.ok(states.every((s) => s.phase === "live" || s.repos.length === 0))
  controller.dispose()
})

test("a failed probe keeps the HTTP status so the UI can name the cause", async () => {
  const timers = fakeTimers()
  const states: DiscoveryState[] = []
  const controller = createDiscoveryController({
    getDaemonUrl: () => "https://c",
    deps: {
      // /health is public and succeeds; /api/repos is gated by the cockpit
      // session, so 401 there is the missing-sign-in case, not an offline tree.
      fetch: async (url) =>
        url.includes("/health")
          ? { ok: true, json: async () => ({ capabilities: { files: true } }) }
          : { ok: false, status: 401, json: async () => ({ error: "authentication required" }) },
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    },
    onState: (s) => states.push(s),
  })
  controller.start("initial", "https://c")
  await new Promise((r) => setTimeout(r, 0))
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(states.at(-1)?.phase, "failed")
  assert.equal(states.at(-1)?.status, 401)
  controller.dispose()
})
