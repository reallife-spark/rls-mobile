import { test } from "node:test"
import assert from "node:assert/strict"

import {
  DEFAULT_IDLE_LOGOUT,
  idleDeadlineIn,
  idleLogoutMs,
  isIdleLogout,
  shouldIdleLogout,
} from "./idle"

const HOUR = 60 * 60 * 1000
const now = 1_800_000_000_000

test("the default is one hour", () => {
  assert.equal(DEFAULT_IDLE_LOGOUT, "1h")
  assert.equal(idleLogoutMs("1h"), HOUR)
  assert.equal(idleLogoutMs("8h"), 8 * HOUR)
  assert.equal(idleLogoutMs("never"), null)
})

test("the session survives right up to the boundary and drops at it", () => {
  assert.equal(shouldIdleLogout(now - HOUR + 1, now, "1h"), false)
  assert.equal(shouldIdleLogout(now - HOUR, now, "1h"), true)
  assert.equal(shouldIdleLogout(now - HOUR - 1, now, "1h"), true)
})

test("never and missing timestamps never sign out", () => {
  assert.equal(shouldIdleLogout(now - 30 * HOUR, now, "never"), false)
  assert.equal(shouldIdleLogout(null, now, "1h"), false)
  assert.equal(shouldIdleLogout(Number.NaN, now, "1h"), false)
})

test("a clock jump backwards does not sign out", () => {
  assert.equal(shouldIdleLogout(now + HOUR, now, "1h"), false)
})

test("the deadline is what a foreground timer would wait", () => {
  assert.equal(idleDeadlineIn(now - HOUR / 2, now, "1h"), HOUR / 2)
  assert.equal(idleDeadlineIn(now - 2 * HOUR, now, "1h"), 0)
  assert.equal(idleDeadlineIn(now, now, "never"), null)
})

test("persisted values are validated", () => {
  assert.equal(isIdleLogout("1h"), true)
  assert.equal(isIdleLogout("8h"), true)
  assert.equal(isIdleLogout("never"), true)
  assert.equal(isIdleLogout("2h"), false)
  assert.equal(isIdleLogout(null), false)
})
