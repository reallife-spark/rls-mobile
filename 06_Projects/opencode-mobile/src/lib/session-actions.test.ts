import { test } from "node:test"
import assert from "node:assert/strict"
import {
  forkAvailable,
  forkUnsupportedStatus,
  normalizeTodoList,
  todoSummary,
  todoSummaryAvailable,
} from "./session-actions"

test("fork is available only when the built client exposes the method", () => {
  assert.equal(forkAvailable({ session: { fork: () => {} } }), true)
  assert.equal(forkAvailable({ session: {} }), false)
  assert.equal(forkAvailable({}), false)
  assert.equal(forkAvailable(null), false)
  assert.equal(forkAvailable(undefined), false)
})

test("fork unsupported statuses are the missing-route family", () => {
  assert.equal(forkUnsupportedStatus(404), true)
  assert.equal(forkUnsupportedStatus(405), true)
  assert.equal(forkUnsupportedStatus(501), true)
  assert.equal(forkUnsupportedStatus(400), false)
  assert.equal(forkUnsupportedStatus(500), false)
  assert.equal(forkUnsupportedStatus(undefined), false)
})

test("todo summary only comes from the stable v1 list", () => {
  assert.equal(todoSummaryAvailable("v1"), true)
  assert.equal(todoSummaryAvailable("v2"), false)
  assert.equal(todoSummaryAvailable(undefined), false)
})

test("todoSummary counts statuses and completion", () => {
  const todos = [
    { content: "one", status: "completed" },
    { content: "two", status: "in_progress" },
    { content: "three", status: "pending" },
    { content: "four", status: "cancelled" },
  ]
  assert.deepEqual(todoSummary(todos), {
    total: 4, completed: 1, inProgress: 1, pending: 1, cancelled: 1, done: false,
  })
  assert.equal(todoSummary([]).done, false)
  assert.equal(todoSummary([{ content: "a", status: "completed" }, { content: "b", status: "cancelled" }]).done, true)
})

test("normalizeTodoList accepts bare and wrapped payloads and drops junk", () => {
  const todos = [
    { content: "a", status: "pending", priority: "high" },
    { content: "b", status: "completed" },
    { content: 3, status: "pending" },
    null,
  ]
  assert.deepEqual(normalizeTodoList(todos), [
    { content: "a", status: "pending", priority: "high" },
    { content: "b", status: "completed" },
  ])
  assert.deepEqual(normalizeTodoList({ data: [{ content: "c", status: "in_progress" }] }), [
    { content: "c", status: "in_progress" },
  ])
  assert.deepEqual(normalizeTodoList({ nope: true }), [])
  assert.deepEqual(normalizeTodoList(null), [])
})
