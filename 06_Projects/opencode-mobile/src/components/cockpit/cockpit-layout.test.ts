import { test } from "node:test"
import assert from "node:assert/strict"
import { cockpitLayout, paneFlex, selectPane, voiceControlState } from "./cockpit-layout"

// Component-level harness: these descriptors are imported by CockpitView and
// OpenCodePane, so the assertions cover the same branches the components use.
// It does not render native views or touch a device.
test("tablet and landscape render three leaves plus the telemetry strip", () => {
  for (const viewport of [{ width: 1024, height: 768 }, { width: 844, height: 390 }]) {
    const layout = cockpitLayout(viewport)
    assert.equal(layout.mode, "three-pane")
    assert.deepEqual([...layout.panes], ["files", "workspace", "opencode"])
    assert.equal(layout.telemetryVisible, true)
    assert.equal(paneFlex("files"), 0.18)
    assert.equal(paneFlex("workspace"), 0.5)
    assert.equal(paneFlex("opencode"), 0.32)
  }
})

test("phone collapses to a pane switcher and switching keeps all panes available", () => {
  const layout = cockpitLayout({ width: 390, height: 844 })
  assert.equal(layout.mode, "switcher")
  assert.deepEqual([...layout.panes], ["files", "workspace", "opencode"])
  for (const pane of ["files", "workspace", "opencode"] as const) {
    assert.equal(selectPane(layout, pane).activePane, pane)
  }
  assert.equal(selectPane(layout, "unknown" as "files").activePane, layout.activePane)
})

test("mic, listening and stop controls respond to voice state", () => {
  assert.deepEqual(voiceControlState({ listening: false, sending: false, hasInput: false }), {
    mic: true,
    listening: false,
    stop: false,
    send: false,
  })
  assert.deepEqual(voiceControlState({ listening: true, sending: false, hasInput: false }), {
    mic: false,
    listening: true,
    stop: false,
    send: false,
  })
  assert.deepEqual(voiceControlState({ listening: false, sending: true, hasInput: false }), {
    mic: false,
    listening: false,
    stop: true,
    send: false,
  })
  assert.deepEqual(voiceControlState({ listening: false, sending: false, hasInput: true }), {
    mic: false,
    listening: false,
    stop: false,
    send: true,
  })
})
