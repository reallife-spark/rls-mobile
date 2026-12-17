import { test } from "node:test"
import assert from "node:assert/strict"
import { focusStudioFile, resolveStudioRepo, studioFocusForScope, studioReposFromPayload } from "./studio"

// Issue #2: guard the nested-file focus decision end-to-end at the pure seam
// CockpitView uses: a tree click yields a focus bound to the deepest owning
// root, the scope gate accepts it while that root is live, and it clears for an
// unrelated live root or a daemon change. No native rendering or device.
test("nested file focus binds to deepest root and scope gate follows live root/daemon", () => {
  const repos = studioReposFromPayload([
    { id: "home", root: "/srv/home" },
    { id: "nested", root: "/srv/home/checkout" },
  ])!
  assert.equal(resolveStudioRepo("/srv/home/checkout", repos)?.id, "nested")

  const focus = focusStudioFile(null, "https://daemon-a", "nested", "src/file.ts")
  assert.deepEqual(focus, { daemonUrl: "https://daemon-a", repo: "nested", path: "src/file.ts" })

  // Live nested root accepts the focus.
  assert.deepEqual(studioFocusForScope(focus, "https://daemon-a", "nested"), focus)
  // Parent root is not the bound owner; scope gate clears it.
  assert.equal(studioFocusForScope(focus, "https://daemon-a", "home"), null)
  // Unrelated live root and daemon change are rejected.
  assert.equal(studioFocusForScope(focus, "https://daemon-a", "other"), null)
  assert.equal(studioFocusForScope(focus, "https://daemon-b", "nested"), null)
})
