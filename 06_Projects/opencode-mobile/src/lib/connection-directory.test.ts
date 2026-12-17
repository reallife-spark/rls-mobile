import assert from "node:assert/strict"
import { describe, test } from "node:test"
import { isLocationNotFoundError, resolveUsableDirectory } from "./connection-directory"

function apiError(status: number, body: string): Error {
  return Object.assign(new Error(`API Error: ${status} - ${body}`), { status })
}

const STALE = apiError(
  404,
  '{"_tag":"LocationNotFoundError","location":{"directory":"/tmp/commander-work"},"message":"Location not found: /tmp/commander-work"}',
)

describe("isLocationNotFoundError", () => {
  test("recognises the v2 LocationNotFoundError payload", () => {
    assert.equal(isLocationNotFoundError(STALE), true)
  })

  test("does not treat another 404 or a network error as a vanished location", () => {
    assert.equal(isLocationNotFoundError(apiError(404, "Not Found")), false)
    assert.equal(isLocationNotFoundError(new Error("Network request failed")), false)
    assert.equal(isLocationNotFoundError(undefined), false)
  })
})

describe("resolveUsableDirectory", () => {
  test("keeps an existing absolute directory", async () => {
    let probed: string | undefined
    const result = await resolveUsableDirectory("/mnt/knowledge/home", async (directory) => {
      probed = directory
    })
    assert.deepEqual(result, { directory: "/mnt/knowledge/home", cleared: false })
    assert.equal(probed, "/mnt/knowledge/home")
  })

  test("clears a directory the server reports as missing", async () => {
    const result = await resolveUsableDirectory("/tmp/commander-work", async () => {
      throw STALE
    })
    assert.deepEqual(result, { directory: undefined, cleared: true })
  })

  test("keeps the directory on a transient failure", async () => {
    const result = await resolveUsableDirectory("/mnt/knowledge/home", async () => {
      throw new Error("Request timed out after 30000ms")
    })
    assert.deepEqual(result, { directory: "/mnt/knowledge/home", cleared: false })
  })

  test("drops a bare project label without probing the server", async () => {
    let called = false
    const result = await resolveUsableDirectory("home", async () => {
      called = true
    })
    assert.deepEqual(result, { directory: undefined, cleared: true })
    assert.equal(called, false)
  })

  test("no directory is a no-op", async () => {
    const result = await resolveUsableDirectory(undefined, async () => {
      throw new Error("should not probe")
    })
    assert.deepEqual(result, { directory: undefined, cleared: false })
  })
})
