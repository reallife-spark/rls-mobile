import { test } from "node:test"
import assert from "node:assert/strict"
import { resolveStudioFile, resolveStudioRepo, studioFocusForScope, studioRepoRelativePath } from "./studio"

test("nested file focus resolves to deepest owning repo with repo-relative path", () => {
  const repos = [
    { id: "home", root: "/srv/home" },
    { id: "nested", root: "/srv/home/checkout" },
  ]
  assert.deepEqual(resolveStudioFile("/srv/home/checkout/docs/a.md", repos), { repo: repos[1], path: "docs/a.md" })
  assert.deepEqual(resolveStudioFile("/srv/home/docs/a.md", repos), { repo: repos[0], path: "docs/a.md" })
  assert.equal(resolveStudioFile("/srv/home/../evil/a.md", repos), null)
})

test("ambiguous or duplicate roots leave nested file unresolved", () => {
  const dup = [
    { id: "a", root: "/srv/home" },
    { id: "a", root: "/srv/other" },
  ]
  assert.equal(resolveStudioRepo("/srv/home/file.md", dup), null)
  assert.equal(resolveStudioFile("/srv/home/file.md", dup), null)
})

test("repo-relative path helper rejects escape and non-owned paths", () => {
  const repo = { id: "r", root: "/srv/r" }
  assert.equal(studioRepoRelativePath("/srv/r/../x", repo), null)
  assert.equal(studioRepoRelativePath("/srv/other/a.md", repo), null)
  assert.equal(studioRepoRelativePath("/srv/r/a.md", repo), "a.md")
})

test("focus scope clears when daemon changes; same-repo focus remains; transient unknown repo preserves", () => {
  const focus = { daemonUrl: "http://d", repo: "nested", path: "a.md" }
  assert.deepEqual(studioFocusForScope(focus, "http://d", "nested"), focus)
  assert.equal(studioFocusForScope(focus, "http://d", "home"), null)
  assert.equal(studioFocusForScope(focus, "http://x", "nested"), null)
  assert.deepEqual(studioFocusForScope(focus, "http://d", undefined), focus)
})

test("nested repo file focus from absolute path keeps repo-relative path", () => {
  const repos = [
    { id: "home", root: "/srv/home" },
    { id: "nested", root: "/srv/home/checkout" },
  ]
  const hit = resolveStudioFile("/srv/home/checkout/src/file.ts", repos)
  assert.deepEqual(hit, { repo: repos[1], path: "src/file.ts" })
})
