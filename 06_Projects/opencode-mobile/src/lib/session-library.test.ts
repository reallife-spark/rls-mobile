import { test } from "node:test"
import assert from "node:assert/strict"
import {
  findLibrarySession,
  groupSessionLibrary,
  librarySessionCount,
  libraryStatus,
  relativeSessionTime,
  sessionProjectLabel,
  type LibraryConnectionEntry,
  type LibrarySession,
} from "./session-library"

const session = (id: string, directory: string, updated = 0): LibrarySession => ({
  id,
  title: id,
  directory,
  time: { updated },
})

const home: LibraryConnectionEntry<LibrarySession> = {
  connection: { id: "c1", name: "Home server" },
  sessions: [session("a", "/work/home", 500), session("b", "/work/home", 400), session("c", "/work/sparknet", 300)],
}

const laptop: LibraryConnectionEntry<LibrarySession> = {
  connection: { id: "c2", name: "Laptop" },
  sessions: [session("d", "/Users/me/rls-ui", 200)],
}

test("sessionProjectLabel uses the last path segment", () => {
  assert.equal(sessionProjectLabel("/work/home/"), "home")
  assert.equal(sessionProjectLabel("/Users/me/rls-ui"), "rls-ui")
  assert.equal(sessionProjectLabel(""), "")
})

test("groupSessionLibrary groups by connection and project, preserving order", () => {
  const groups = groupSessionLibrary([home, laptop])
  assert.deepEqual(groups.map((group) => group.connectionName), ["Home server", "Laptop"])
  assert.deepEqual(groups[0].projects.map((project) => project.label), ["home", "sparknet"])
  assert.deepEqual(groups[0].projects[0].sessions.map((item) => item.id), ["a", "b"])
  assert.deepEqual(groups[0].projects[1].sessions.map((item) => item.id), ["c"])
  assert.deepEqual(groups[1].projects[0].sessions.map((item) => item.id), ["d"])
})

test("groupSessionLibrary omits empty connections and empty input", () => {
  assert.deepEqual(groupSessionLibrary([]), [])
  assert.deepEqual(groupSessionLibrary([{ connection: laptop.connection, sessions: [] }]), [])
  assert.deepEqual(groupSessionLibrary([home, { connection: laptop.connection, sessions: [] }]).map((g) => g.connectionId), ["c1"])
})

test("selection finds a session across connections and reports absence", () => {
  const found = findLibrarySession([home, laptop], "d")
  assert.equal(found?.connection.id, "c2")
  assert.equal(found?.session.directory, "/Users/me/rls-ui")
  assert.equal(findLibrarySession([home, laptop], "missing"), null)
  assert.equal(findLibrarySession([home, laptop], null), null)
})

test("libraryStatus distinguishes first load, empty and ready", () => {
  assert.equal(libraryStatus([], true), "loading")
  assert.equal(libraryStatus([], false), "empty")
  assert.equal(libraryStatus([home], true), "ready")
  assert.equal(libraryStatus([home], false), "ready")
  assert.equal(librarySessionCount([home, laptop]), 4)
})

test("relativeSessionTime buckets recency without locale dependencies", () => {
  const now = 1_000_000_000
  assert.deepEqual(relativeSessionTime(undefined, now), { unit: "unknown", count: 0 })
  assert.deepEqual(relativeSessionTime(0, now), { unit: "unknown", count: 0 })
  assert.deepEqual(relativeSessionTime(now - 30_000, now), { unit: "now", count: 0 })
  assert.deepEqual(relativeSessionTime(now - 5 * 60_000, now), { unit: "minutes", count: 5 })
  assert.deepEqual(relativeSessionTime(now - 2 * 3_600_000, now), { unit: "hours", count: 2 })
  assert.deepEqual(relativeSessionTime(now - 3 * 86_400_000, now), { unit: "days", count: 3 })
  assert.deepEqual(relativeSessionTime(now - 30 * 86_400_000, now), { unit: "date", count: 0 })
  assert.deepEqual(relativeSessionTime(now + 10_000, now), { unit: "now", count: 0 })
})
