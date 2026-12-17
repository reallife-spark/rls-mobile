import { test } from "node:test"
import assert from "node:assert/strict"
import { capabilitiesFromPayload, capabilitiesUrl } from "./daemon"
import {
  buildDirUrl,
  buildFilesUrl,
  dirListingFromPayload,
  filesFromDaemonPayload,
  filesRepoForSession,
  mergeDirectoryEntries,
  visibleFileEntries,
} from "./files"
import { focusStudioFile, resolveStudioRepo, studioFileUrl, studioReposFromPayload, studioReposUrl } from "./studio"

test("reference daemon discovery gives Studio the repo-relative path of a nested file", () => {
  const daemon = "https://daemon.example/base///"
  assert.equal(capabilitiesUrl(daemon), "https://daemon.example/base/health")
  assert.equal(capabilitiesFromPayload({ ok: true, version: "0.1.0", capabilities: ["files", "graph"] }).files, true)
  assert.equal(studioReposUrl(daemon), "https://daemon.example/base/api/repos")
  const repos = studioReposFromPayload([{ id: "my repo", cwd: "/home/work", root: "/home/work" }])!
  const repo = resolveStudioRepo("/home/work/nested", repos)?.id
  assert.equal(repo, "my repo")
  assert.equal(buildFilesUrl(daemon, repo), "https://daemon.example/base/api/repos/my%20repo/tree")

  const entries = filesFromDaemonPayload([
    { name: "a #.md", type: "file", path: "a #.md" },
    { name: "docs", type: "folder", path: "docs", children: [
      { name: "notes", type: "directory", path: "docs/notes", children: [
        { name: "a #.md", type: "file", path: "docs/notes/a #.md" },
      ] },
    ] },
  ])
  assert.deepEqual(entries, [
    { name: "a #.md", kind: "file", path: "a #.md", depth: 0 },
    { name: "docs", kind: "directory", path: "docs", depth: 0 },
    { name: "notes", kind: "directory", path: "docs/notes", depth: 1 },
    { name: "a #.md", kind: "file", path: "docs/notes/a #.md", depth: 2 },
  ])
  const focus = focusStudioFile(null, daemon, repo, entries[3].path)
  assert.equal(studioFileUrl(focus.daemonUrl, focus.repo, focus.path), "https://daemon.example/base/api/files/my%20repo/docs/notes/a%20%23.md")
})

test("flat file payloads remain usable without accepting invalid paths or node types", () => {
  assert.deepEqual(filesFromDaemonPayload([
    "README.md",
    { name: "docs", kind: "dir" },
    { name: "x.md", type: "file", path: "../x.md" },
    { name: "x.md", type: "unknown", path: "x.md" },
    { name: "broken", type: "folder", children: [{ name: "child", type: "file", path: "broken/child" }] },
  ]), [
    { name: "README.md", kind: "file", path: "README.md", depth: 0 },
    { name: "docs", kind: "directory", path: "docs", depth: 0 },
  ])
})

test("an unexpanded tree shows only top-level rows", () => {
  const entries = filesFromDaemonPayload([
    { name: "src", type: "folder", path: "src", children: [
      { name: "a.ts", type: "file", path: "src/a.ts" },
      { name: "nested", type: "folder", path: "src/nested", children: [
        { name: "b.ts", type: "file", path: "src/nested/b.ts" },
      ] },
    ] },
    { name: "README.md", type: "file", path: "README.md" },
  ])
  // Default state: closed. Only the roots are visible.
  assert.deepEqual(visibleFileEntries(entries, new Set()).map((entry) => entry.path), ["src", "README.md"])
  // Opening a folder reveals exactly one level.
  assert.deepEqual(visibleFileEntries(entries, new Set(["src"])).map((entry) => entry.path), ["src", "src/a.ts", "src/nested", "README.md"])
  // A nested folder stays hidden until its own parent is open too.
  assert.deepEqual(visibleFileEntries(entries, new Set(["src", "src/nested"])).map((entry) => entry.path), ["src", "src/a.ts", "src/nested", "src/nested/b.ts", "README.md"])
  assert.deepEqual(visibleFileEntries(entries, new Set(["src/nested"])).map((entry) => entry.path), ["src", "README.md"])
})

test("one-level dir listings parse the object and bare-array shapes", () => {
  const object = dirListingFromPayload({
    path: "src",
    truncated: true,
    entries: [
      { name: "a.ts", type: "file", path: "src/a.ts" },
      { name: "nested", type: "folder", path: "src/nested" },
    ],
  })
  assert.equal(object.truncated, true)
  assert.deepEqual(object.entries, [
    { name: "a.ts", kind: "file", path: "src/a.ts", depth: 0 },
    { name: "nested", kind: "directory", path: "src/nested", depth: 0 },
  ])

  const bare = dirListingFromPayload([{ name: "README.md", type: "file", path: "README.md" }])
  assert.equal(bare.truncated, false)
  assert.equal(bare.entries[0].path, "README.md")
})

test("symlink targets survive parsing and merge, and stay absent otherwise", () => {
  const listing = dirListingFromPayload({
    entries: [
      { name: "code-reviewer", type: "folder", path: "skills/default/code-reviewer", link: "../repo-sparknet/code-reviewer" },
    ],
  })
  assert.equal(listing.entries[0].link, "../repo-sparknet/code-reviewer")

  const root = filesFromDaemonPayload([{ name: "skills", type: "folder", path: "skills" }])
  const merged = mergeDirectoryEntries(root, "skills", listing.entries)
  assert.equal(merged[1].link, "../repo-sparknet/code-reviewer")
  assert.equal(merged[1].depth, 1)

  const plain = dirListingFromPayload({ entries: [{ name: "a.md", type: "file", path: "a.md" }] })
  assert.equal("link" in plain.entries[0], false)
})

test("directory children merge after the parent and replace stale descendants", () => {
  const root = filesFromDaemonPayload([
    { name: "src", type: "folder", path: "src" },
    { name: "README.md", type: "file", path: "README.md" },
  ])
  const withChildren = mergeDirectoryEntries(root, "src", [
    { name: "a.ts", kind: "file", path: "src/a.ts", depth: 0 },
    { name: "nested", kind: "directory", path: "src/nested", depth: 0 },
  ])
  assert.deepEqual(withChildren.map((entry) => [entry.path, entry.depth]), [
    ["src", 0], ["src/a.ts", 1], ["src/nested", 1], ["README.md", 0],
  ])
  assert.deepEqual(visibleFileEntries(withChildren, new Set(["src"])).map((entry) => entry.path), [
    "src", "src/a.ts", "src/nested", "README.md",
  ])

  const nested = mergeDirectoryEntries(withChildren, "src/nested", [
    { name: "b.ts", kind: "file", path: "src/nested/b.ts", depth: 0 },
  ])
  assert.deepEqual(nested.map((entry) => [entry.path, entry.depth]), [
    ["src", 0], ["src/a.ts", 1], ["src/nested", 1], ["src/nested/b.ts", 2], ["README.md", 0],
  ])

  // A refresh replaces the old subtree instead of duplicating it.
  const refreshed = mergeDirectoryEntries(nested, "src", [
    { name: "c.ts", kind: "file", path: "src/c.ts", depth: 0 },
  ])
  assert.deepEqual(refreshed.map((entry) => [entry.path, entry.depth]), [
    ["src", 0], ["src/c.ts", 1], ["README.md", 0],
  ])

  assert.deepEqual(mergeDirectoryEntries(nested, "", [
    { name: "only.md", kind: "file", path: "only.md", depth: 2 },
  ]), [{ name: "only.md", kind: "file", path: "only.md", depth: 0 }])
  assert.deepEqual(mergeDirectoryEntries(nested, "missing", []), nested)
})

test("dir URL encodes the repo and nested path", () => {
  assert.equal(buildDirUrl("https://daemon.example/base///", "my repo"), "https://daemon.example/base/api/repos/my%20repo/dir")
  assert.equal(buildDirUrl("https://daemon.example", "home", "src/a #.ts"), "https://daemon.example/api/repos/home/dir?path=src%2Fa%20%23.ts")
})

test("a session outside every daemon root falls back to a served repo, never a 404 id", () => {
  const repos = studioReposFromPayload([
    { id: "home", root: "/mnt/knowledge/home" },
    { id: "rls-mobile", root: "/mnt/knowledge/rls-mobile" },
  ])!
  // A directory under a configured root keeps its own repo.
  assert.equal(filesRepoForSession("/mnt/knowledge/home/00_System", repos), "home")
  assert.equal(filesRepoForSession("/mnt/knowledge/rls-mobile/src", repos), "rls-mobile")
  // The 404 case: a stale session directory outside every root.
  assert.equal(filesRepoForSession("/mnt/nvme/github/commander-work", repos), "home")
  assert.equal(filesRepoForSession(undefined, repos), "home")
  // No home repo: use the first served repo; no repos: no request at all.
  const noHome = studioReposFromPayload([{ id: "rls-ui", root: "/mnt/knowledge/rls-ui" }])!
  assert.equal(filesRepoForSession("/tmp/commander-work", noHome), "rls-ui")
  assert.equal(filesRepoForSession("/tmp/commander-work", []), undefined)
})
