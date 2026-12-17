import { test } from "node:test"
import assert from "node:assert/strict"
import {
  buildGraphModel,
  clusterGraph,
  fitGraphCamera,
  graphFromPayload,
  graphRelationships,
  graphUrl,
  layoutGraph,
  mockGraphForFiles,
  neighborSet,
  nodeDegrees,
  nodeRanks,
  physicsStep,
  projectNode,
  rankBiasedLayout,
} from "./graph"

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

test("graph URL is scoped to the selected repo", () => {
  assert.equal(graphUrl("http://127.0.0.1:8787/", "home repo"), "http://127.0.0.1:8787/api/repos/home%20repo/graph")
})

test("graph payload keeps real links and drops malformed or dangling edges", () => {
  const parsed = graphFromPayload({
    nodes: [...fixture.nodes, fixture.nodes[0], { path: 7, label: "bad", group: "md" }],
    links: [...fixture.links, { source: "missing.md", target: "AGENTS.md" }, { source: "AGENTS.md", target: "AGENTS.md" }],
  })
  assert.equal(parsed.nodes.length, 3)
  assert.deepEqual(parsed.links, fixture.links)
  assert.deepEqual(graphFromPayload({ nodes: "no", links: [] }), { nodes: [], links: [] })
})

test("graph selection reports outgoing links and backlinks", () => {
  const relationships = graphRelationships(graphFromPayload(fixture), "docs/voice.md")
  assert.deepEqual(relationships.outgoing.map((node) => node.path), [])
  assert.deepEqual(relationships.backlinks.map((node) => node.path), ["AGENTS.md", "src/speech.ts"])
  const source = graphRelationships(graphFromPayload(fixture), "AGENTS.md")
  assert.deepEqual(source.outgoing.map((node) => node.path), ["docs/voice.md"])
})

test("offline graph is deterministic and layout is 2D and bounded", () => {
  const first = mockGraphForFiles("home")
  const second = mockGraphForFiles("home")
  assert.deepEqual(first, second)
  assert.equal(first.nodes.length, 5)
  assert.ok(first.links.length > 0)
  const positions = layoutGraph(first, 400, 300)
  assert.equal(positions.length, first.nodes.length)
  assert.ok(positions.every((point) => point.x >= 0 && point.x <= 400 && point.y >= 0 && point.y <= 300))
  assert.deepEqual(layoutGraph(graphFromPayload({ nodes: [], links: [] }), 400, 300), [])
})

test("degrees and ranks are derived from the validated edge set", () => {
  const graph = graphFromPayload(fixture)
  const model = buildGraphModel(graph)
  assert.deepEqual(model.nodes.map((node) => node.degree), [1, 1, 2])
  assert.equal(model.links.length, 2)
  assert.equal(model.nodes[2].rank, 1)
  assert.equal(model.nodes[0].rank, 0)
})

test("rank-biased layout is deterministic and stays finite", () => {
  const first = buildGraphModel(graphFromPayload(fixture))
  const second = buildGraphModel(graphFromPayload(fixture))
  assert.deepEqual(first.nodes.map((node) => [node.sx, node.sy]), second.nodes.map((node) => [node.sx, node.sy]))
  assert.ok(first.nodes.every((node) => Number.isFinite(node.sx) && Number.isFinite(node.sy)))
  assert.deepEqual(nodeDegrees(0, []), [])
  assert.deepEqual(nodeRanks(0, []), [])
  assert.deepEqual(rankBiasedLayout(0, [], []), [])
})

test("camera fit keeps every 2D node on the canvas, 3D uses the default camera", () => {
  const model = buildGraphModel(graphFromPayload(fixture))
  const camera = fitGraphCamera(model.nodes, 400, 300, "2d")
  for (const node of model.nodes) {
    const point = projectNode(node, camera, "2d")
    const x = 200 + point.x
    const y = 150 + point.y
    assert.ok(x >= 0 && x <= 400, `${node.path} x=${x}`)
    assert.ok(y >= 0 && y <= 300, `${node.path} y=${y}`)
  }
  assert.equal(fitGraphCamera(model.nodes, 400, 300, "3d").rotX, 0.35)
})

test("3D projection is finite and changes with orbit", () => {
  const model = buildGraphModel(graphFromPayload(fixture))
  const base = { x: 0, y: 0, zoom: 1, rotX: 0.35, rotY: 0.45 }
  const a = projectNode(model.nodes[0], base, "3d")
  const b = projectNode(model.nodes[0], { ...base, rotY: 1.2 }, "3d")
  assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y))
  assert.notEqual(a.x, b.x)
})

test("neighbours include the selected node and both edge directions", () => {
  const model = buildGraphModel(graphFromPayload(fixture))
  assert.deepEqual([...neighborSet(model.links, 2)!].sort(), [0, 1, 2])
  assert.equal(neighborSet(model.links, null), null)
})

test("a physics tick keeps node positions finite and bounded per step", () => {
  const model = buildGraphModel(graphFromPayload(fixture))
  const before = model.nodes.map((node) => ({ x: node.x, y: node.y }))
  physicsStep(model.nodes, model.links)
  model.nodes.forEach((node, index) => {
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y))
    assert.ok(Math.abs(node.x - before[index].x) <= 6)
    assert.ok(Math.abs(node.y - before[index].y) <= 6)
  })
})

test("2D physics projection follows the live x/y, rank follows sx/sy", () => {
  const model = buildGraphModel(graphFromPayload(fixture))
  const node = { ...model.nodes[0], x: 40, y: -25, sx: 10, sy: 5 }
  const camera = { x: 0, y: 0, zoom: 1, rotX: 0, rotY: 0 }
  assert.deepEqual(projectNode(node, camera, "2d", "physics"), { x: 40, y: -25, depth: 0, scale: 1 })
  assert.deepEqual(projectNode(node, camera, "2d", "rank"), { x: 10, y: 5, depth: 0, scale: 1 })
})

test("3D camera fit keeps every default-orbit node on the canvas", () => {
  const model = buildGraphModel(graphFromPayload(fixture))
  const camera = fitGraphCamera(model.nodes, 400, 700, "3d")
  for (const node of model.nodes) {
    const point = projectNode(node, camera, "3d")
    const x = 200 + point.x
    const y = 350 + point.y
    assert.ok(x >= 0 && x <= 400, `${node.path} x=${x}`)
    assert.ok(y >= 0 && y <= 700, `${node.path} y=${y}`)
  }
  assert.equal(camera.rotX, 0.35)
})

test("clustering keeps every path and stays under the node limit", () => {
  const nodes = Array.from({ length: 60 }, (_, index) => ({
    path: `src/file-${index}.md`,
    label: `file-${index}.md`,
    group: index % 3 === 0 ? "md" : index % 3 === 1 ? "ts" : "go",
  }))
  const links = nodes.flatMap((node, index) => {
    const next = nodes[(index + 1) % nodes.length]
    const jump = nodes[(index * 7 + 3) % nodes.length]
    return next.path === node.path ? [] : [
      { source: node.path, target: next.path },
      { source: node.path, target: jump.path },
    ]
  })
  const graph = { nodes, links }
  const clustered = clusterGraph(graph, 24)
  assert.equal(clustered.clustered, true)
  assert.ok(clustered.graph.nodes.length <= 24, `got ${clustered.graph.nodes.length}`)
  const covered = new Set<string>([
    ...clustered.clusters.flatMap((cluster) => cluster.paths),
    ...clustered.graph.nodes.filter((node) => !node.path.startsWith("cluster:")).map((node) => node.path),
  ])
  graph.nodes.forEach((node) => assert.ok(covered.has(node.path), `${node.path} was dropped`))
  assert.equal(covered.size, graph.nodes.length, "a path was counted twice")
  const ids = new Set(clustered.graph.nodes.map((node) => node.path))
  assert.equal(ids.size, clustered.graph.nodes.length, "cluster paths must stay unique")
  clustered.graph.links.forEach((link) => {
    assert.notEqual(link.source, link.target, "self links must be dropped")
    assert.ok(ids.has(link.source) && ids.has(link.target), "dangling link survived")
  })
})

test("a graph under the limit is returned unchanged", () => {
  const graph = mockGraphForFiles("home")
  const clustered = clusterGraph(graph, graph.nodes.length + 10)
  assert.equal(clustered.clustered, false)
  assert.deepEqual(clustered.graph, graph)
  assert.deepEqual(clustered.clusters, [])
})

test("clustering a 300-node graph lands on the budget, not below it", () => {
  const nodes = Array.from({ length: 300 }, (_, index) => ({
    path: `src/file-${index}.md`,
    label: `file-${index}.md`,
    group: index % 4 === 0 ? "md" : index % 4 === 1 ? "ts" : index % 4 === 2 ? "go" : "py",
  }))
  const links = nodes.flatMap((node, index) => [
    { source: node.path, target: nodes[(index + 1) % nodes.length].path },
    { source: node.path, target: nodes[(index * 7 + 3) % nodes.length].path },
  ])
  const clustered = clusterGraph({ nodes, links }, 200)
  assert.ok(clustered.graph.nodes.length <= 200)
  assert.ok(clustered.graph.nodes.length >= 195, `over-clustered to ${clustered.graph.nodes.length}`)
  const model = buildGraphModel(clustered.graph)
  assert.ok(model.nodes.every((node) => Number.isFinite(node.x) && Number.isFinite(node.y)))
  assert.ok(clustered.graph.links.length > 0)
})

test("a dense rank ring keeps the layout bounded", () => {
  // 300 files with few links all land on rank 0; uncapped inverse-square
  // repulsion used to fling them thousands of units out and collapse the 3D
  // camera fit to its 15% floor.
  const nodes = Array.from({ length: 300 }, (_, index) => ({
    path: `src/dense-${index}.md`,
    label: `dense-${index}.md`,
    group: "md",
  }))
  const links = nodes.slice(0, 40).map((node, index) => ({
    source: node.path,
    target: nodes[(index + 1) % 40].path,
  }))
  const model = buildGraphModel({ nodes, links })
  const max = model.nodes.reduce((acc, node) => Math.max(acc, Math.abs(node.x), Math.abs(node.y)), 0)
  assert.ok(max < 2500, `layout radius exploded to ${Math.round(max)}`)
})
