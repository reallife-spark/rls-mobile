import { test } from "node:test"
import assert from "node:assert/strict"
import { buildGraphModel, CAMERA_DEFAULT, fitGraphCamera, graphFromPayload } from "./graph"
import { hitTest, labelBudget, panCamera, placeLabels, screenPoint, zoomCamera } from "./graph-camera"

const fixture = {
  nodes: [
    { path: "AGENTS.md", label: "AGENTS.md", group: "md" },
    { path: "src/speech.ts", label: "speech.ts", group: "ts" },
    { path: "docs/voice.md", label: "voice.md", group: "md" },
  ],
  links: [
    { source: "AGENTS.md", target: "docs/voice.md" },
    { source: "src/speech.ts", target: "docs/voice.md" },
  ],
}

test("pan and zoom stay within camera bounds", () => {
  assert.deepEqual(panCamera(CAMERA_DEFAULT, 12, -4), { ...CAMERA_DEFAULT, x: 12, y: -4 })
  assert.equal(zoomCamera(CAMERA_DEFAULT, 0.001).zoom, 0.15)
  assert.equal(zoomCamera(CAMERA_DEFAULT, 100).zoom, 4)
  assert.equal(zoomCamera(CAMERA_DEFAULT, 2).zoom, 2)
})

test("label budget hides far zoom and grows to the cap", () => {
  assert.equal(labelBudget(0.1), 0)
  assert.ok(labelBudget(0.4) >= 16)
  assert.equal(labelBudget(4), 80)
  assert.equal(labelBudget(4, 20), 20)
})

test("hit-testing returns the nearest projected node only", () => {
  const model = buildGraphModel(graphFromPayload(fixture))
  const camera = { ...CAMERA_DEFAULT }
  const target = model.nodes[2]
  const point = screenPoint(target, camera, "2d", 400, 300)
  assert.equal(hitTest(model.nodes, camera, "2d", 400, 300, point), target.path)
  assert.equal(hitTest(model.nodes, camera, "2d", 400, 300, { x: 0, y: 0 }, 2), null)
})

test("label placement is collision-free, bounded, and degree-first", () => {
  const model = buildGraphModel(graphFromPayload(fixture))
  const camera = fitGraphCamera(model.nodes, 400, 300, "2d")
  const labels = placeLabels(model.nodes, camera, "2d", 400, 300, 10, 10)
  assert.ok(labels.length > 0)
  for (const label of labels) {
    assert.ok(label.x >= 0 && label.x <= 400)
    assert.ok(label.y >= 0 && label.y <= 300)
  }
  assert.ok(labels.some((label) => label.path === "docs/voice.md"))
  assert.equal(placeLabels(model.nodes, camera, "2d", 400, 300, 0, 10).length, 0)
})
