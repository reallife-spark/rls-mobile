// Pure cockpit graph helpers. The daemon owns wikilink and import parsing;
// this module validates, scopes and lays out the same payload shape rls-ui
// consumes. The offline fallback is synthetic and is always labelled as mock.

import { offlineFileTree, type FileEntry } from "./files"

export interface GraphNode {
  path: string
  label: string
  group: string
}

export interface GraphLink {
  source: string
  target: string
}

export interface GraphData {
  nodes: GraphNode[]
  links: GraphLink[]
}

export interface GraphRelationship {
  outgoing: GraphNode[]
  backlinks: GraphNode[]
}

export interface GraphPosition {
  path: string
  x: number
  y: number
}

const MAX_GRAPH_NODES = 300

export function graphUrl(daemonUrl: string, repo: string): string {
  return `${daemonUrl.replace(/\/+$/, "")}/api/repos/${encodeURIComponent(repo)}/graph`
}

function isNode(value: unknown): value is GraphNode {
  if (!value || typeof value !== "object") return false
  const node = value as Record<string, unknown>
  return typeof node.path === "string" && typeof node.label === "string" && typeof node.group === "string"
}

function isLink(value: unknown): value is GraphLink {
  if (!value || typeof value !== "object") return false
  const link = value as Record<string, unknown>
  return typeof link.source === "string" && typeof link.target === "string"
}

/** Reject malformed or dangling edges instead of drawing a decorative graph. */
export function graphFromPayload(payload: unknown): GraphData {
  if (!payload || typeof payload !== "object") return { nodes: [], links: [] }
  const record = payload as Record<string, unknown>
  if (!Array.isArray(record.nodes) || !Array.isArray(record.links)) return { nodes: [], links: [] }

  const seenNodes = new Set<string>()
  const nodes = record.nodes
    .filter(isNode)
    .filter((node) => {
      if (!node.path || seenNodes.has(node.path)) return false
      seenNodes.add(node.path)
      return true
    })
    .slice(0, MAX_GRAPH_NODES)

  const ids = new Set(nodes.map((node) => node.path))
  const seenLinks = new Set<string>()
  const links = record.links
    .filter(isLink)
    .filter((link) => {
      const key = `${link.source}\u0000${link.target}`
      if (seenLinks.has(key) || link.source === link.target) return false
      if (!ids.has(link.source) || !ids.has(link.target)) return false
      seenLinks.add(key)
      return true
    })
    .map((link) => ({ source: link.source, target: link.target }))

  return { nodes, links }
}

function fileGroup(name: string): string {
  const match = name.match(/\.([a-z0-9]+)$/i)
  return match ? match[1].toLowerCase() : "dir"
}

/** Offline mock uses the same deterministic edges as rls-ui's mock graph. */
export function mockGraphForFiles(repo: string, files: FileEntry[] = offlineFileTree(repo)): GraphData {
  const nodes = files.map((file) => ({
    path: file.name,
    label: file.name,
    group: file.kind === "directory" ? "dir" : fileGroup(file.name),
  }))
  const links: GraphLink[] = []
  nodes.forEach((node, i) => {
    if (nodes.length < 2) return
    let target = (i * 7 + 3) % nodes.length
    if (target === i) target = (i + 1) % nodes.length
    links.push({ source: node.path, target: nodes[target].path })
    if (i % 3 === 0) {
      const second = (i + 1) % nodes.length
      if (second !== i) links.push({ source: node.path, target: nodes[second].path })
    }
  })
  return { nodes, links }
}

export function graphRelationships(graph: GraphData, path: string): GraphRelationship {
  const byPath = new Map(graph.nodes.map((node) => [node.path, node]))
  const outgoing: GraphNode[] = []
  const backlinks: GraphNode[] = []
  for (const link of graph.links) {
    const target = link.source === path ? byPath.get(link.target) : undefined
    if (target && !outgoing.some((node) => node.path === target.path)) outgoing.push(target)
    const source = link.target === path ? byPath.get(link.source) : undefined
    if (source && !backlinks.some((node) => node.path === source.path)) backlinks.push(source)
  }
  return { outgoing, backlinks }
}

/** Deterministic circular 2D layout; no animation or native graph engine. */
export function layoutGraph(graph: GraphData, width: number, height: number): GraphPosition[] {
  const count = graph.nodes.length
  if (!count) return []
  const centerX = width / 2
  const centerY = height / 2
  const radius = Math.max(40, Math.min(width, height) / 2 - 32)
  if (count === 1) return [{ path: graph.nodes[0].path, x: centerX, y: centerY }]
  return graph.nodes.map((node, index) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count
    return {
      path: node.path,
      x: Math.round(centerX + radius * Math.cos(angle)),
      y: Math.round(centerY + radius * Math.sin(angle)),
    }
  })
}

// ---------------------------------------------------------------------------
// Star-map model. The rank-biased layout, degree/rank math and 3D projection
// are ports of rls-ui's src/data/starmap.ts and src/data/graph-data.ts.
// ---------------------------------------------------------------------------

export interface GraphLayoutNode extends GraphNode {
  x: number
  y: number
  z: number
  sx: number
  sy: number
  vx: number
  vy: number
  degree: number
  rank: number
}

export interface NumericLink {
  source: number
  target: number
}

export interface GraphModel {
  graph: GraphData
  nodes: GraphLayoutNode[]
  links: NumericLink[]
  byPath: Map<string, number>
}

export interface GraphCamera {
  x: number
  y: number
  zoom: number
  rotX: number
  rotY: number
}

export interface ProjectedNode {
  x: number
  y: number
  depth: number
  scale: number
}

export const CAMERA_DEFAULT: GraphCamera = { x: 0, y: 0, zoom: 1, rotX: 0.35, rotY: 0.45 }
export const MAX_3D_NODES = 200
export const MAX_PHYSICS_NODES = 160
export const MAX_STARMAP_RANK = 5
export const MAX_ORBIT_X = 1.4

export interface LayoutOptions {
  seed?: number
  iterations?: number
  ringBase?: number
  ringStep?: number
  jitter?: number
  repulsion?: number
  spring?: number
  rest?: number
  radial?: number
}

export function mulberry32(seed: number): () => number {
  let value = seed | 0
  return () => {
    value = (value + 0x6d2b79f5) | 0
    let t = Math.imul(value ^ (value >>> 15), 1 | value)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function nodeDegrees(count: number, links: readonly NumericLink[]): number[] {
  const degrees = new Array<number>(count).fill(0)
  links.forEach((link) => {
    if (link.source >= 0 && link.source < count) degrees[link.source] += 1
    if (link.target >= 0 && link.target < count) degrees[link.target] += 1
  })
  return degrees
}

/** Longest-path depth with a cycle guard; memoized per build. */
export function nodeRanks(count: number, links: readonly NumericLink[], cap = MAX_STARMAP_RANK): number[] {
  const incoming: number[][] = Array.from({ length: count }, () => [])
  links.forEach((link) => {
    if (link.source < 0 || link.source >= count || link.target < 0 || link.target >= count) return
    incoming[link.target].push(link.source)
  })
  const ranks = new Array<number>(count).fill(0)
  const done = new Array<boolean>(count).fill(false)
  const visiting = new Array<boolean>(count).fill(false)
  const visit = (id: number): number => {
    if (done[id]) return ranks[id]
    if (visiting[id]) return -1
    visiting[id] = true
    let rank = 0
    for (const from of incoming[id]) {
      const parent = visit(from)
      if (parent >= 0) rank = Math.max(rank, parent + 1)
    }
    visiting[id] = false
    ranks[id] = Math.min(cap, rank)
    done[id] = true
    return ranks[id]
  }
  for (let id = 0; id < count; id += 1) visit(id)
  return ranks
}

/** Deterministic rank-biased force layout. Iterations are capped for phones. */
export function rankBiasedLayout(
  count: number,
  links: readonly NumericLink[],
  ranks: readonly number[],
  options: LayoutOptions = {},
): Array<{ x: number; y: number }> {
  if (count <= 0) return []
  const {
    seed = 1337,
    iterations = count > 160 ? 40 : count > 80 ? 90 : 180,
    ringBase = 120,
    ringStep = 118,
    jitter = 54,
    repulsion = 9000,
    spring = 0.02,
    rest = 128,
    radial = 0.05,
  } = options
  const ring = (rank: number) => ringBase + rank * ringStep
  const random = mulberry32(seed)
  const points = Array.from({ length: count }, (_, id) => {
    const angle = random() * Math.PI * 2
    const distance = ring(ranks[id] ?? 0) + (random() - 0.5) * jitter
    return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance }
  })
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    for (let i = 0; i < count; i += 1) {
      const a = points[i]
      for (let j = i + 1; j < count; j += 1) {
        const b = points[j]
        const dx = a.x - b.x
        const dy = a.y - b.y
        const d2 = dx * dx + dy * dy || 0.01
        const distance = Math.sqrt(d2)
        // Cap the inverse-square kick: a dense rank ring would otherwise fling
        // nodes thousands of units out and the fit camera collapses to 15%.
        const force = Math.min(2.5, repulsion / d2)
        const ux = dx / distance
        const uy = dy / distance
        a.x += ux * force
        a.y += uy * force
        b.x -= ux * force
        b.y -= uy * force
      }
    }
    links.forEach((link) => {
      const a = points[link.source]
      const b = points[link.target]
      if (!a || !b) return
      const dx = b.x - a.x
      const dy = b.y - a.y
      const distance = Math.hypot(dx, dy) || 0.01
      const force = (distance - rest) * spring
      const ux = dx / distance
      const uy = dy / distance
      a.x += ux * force
      a.y += uy * force
      b.x -= ux * force
      b.y -= uy * force
    })
    points.forEach((point, id) => {
      const distance = Math.hypot(point.x, point.y) || 0.01
      const force = (ring(ranks[id] ?? 0) - distance) * radial
      point.x += (point.x / distance) * force
      point.y += (point.y / distance) * force
    })
  }
  return points
}

export function buildGraphModel(graph: GraphData): GraphModel {
  const byPath = new Map(graph.nodes.map((node, index) => [node.path, index]))
  const links: NumericLink[] = []
  graph.links.forEach((link) => {
    const source = byPath.get(link.source)
    const target = byPath.get(link.target)
    if (source === undefined || target === undefined || source === target) return
    links.push({ source, target })
  })
  const degrees = nodeDegrees(graph.nodes.length, links)
  const ranks = nodeRanks(graph.nodes.length, links)
  const layout = rankBiasedLayout(graph.nodes.length, links, ranks)
  const nodes = graph.nodes.map((node, index) => ({
    ...node,
    x: layout[index]?.x ?? 0,
    y: layout[index]?.y ?? 0,
    z: ((index % 3) - 1) * 55,
    sx: layout[index]?.x ?? 0,
    sy: layout[index]?.y ?? 0,
    vx: 0,
    vy: 0,
    degree: degrees[index] ?? 0,
    rank: ranks[index] ?? 0,
  }))
  return { graph, nodes, links, byPath }
}

export interface GraphCluster {
  label: string
  group: string
  paths: string[]
}

export interface ClusteredGraph {
  graph: GraphData
  clusters: GraphCluster[]
  clustered: boolean
}

/** Collapse a graph to at most `limit` render nodes by merging link
 *  communities, then by file group. Deterministic label propagation over the
 *  edges; nodes without links fall back to their `group` bucket. Each bucket
 *  becomes one node whose `paths` list the originals, so nothing is dropped. */
export function clusterGraph(graph: GraphData, limit: number): ClusteredGraph {
  if (graph.nodes.length <= limit) return { graph, clusters: [], clustered: false }
  const indexOf = new Map(graph.nodes.map((node, index) => [node.path, index]))
  const adjacency: number[][] = graph.nodes.map(() => [])
  graph.links.forEach((link) => {
    const source = indexOf.get(link.source)
    const target = indexOf.get(link.target)
    if (source === undefined || target === undefined || source === target) return
    adjacency[source].push(target)
    adjacency[target].push(source)
  })

  const labels = graph.nodes.map((_, index) => index)
  for (let pass = 0; pass < 8; pass += 1) {
    let changed = false
    labels.forEach((label, id) => {
      const counts = new Map<number, number>()
      adjacency[id].forEach((neighbor) => {
        const candidate = labels[neighbor]
        counts.set(candidate, (counts.get(candidate) ?? 0) + 1)
      })
      if (!counts.size) return
      let best = label
      let bestCount = -1
      counts.forEach((count, candidate) => {
        if (count > bestCount || (count === bestCount && candidate < best)) {
          best = candidate
          bestCount = count
        }
      })
      if (best !== label) {
        labels[id] = best
        changed = true
      }
    })
    if (!changed) break
  }

  // Bucket by community *and* file group so one dense community cannot swallow
  // half the graph. Singletons keep their identity; only buckets of two or
  // more nodes collapse, largest first, until the budget is met.
  const degrees = nodeDegrees(graph.nodes.length, graph.links.map((link) => ({
    source: indexOf.get(link.source) ?? -1,
    target: indexOf.get(link.target) ?? -1,
  })))
  const bucketOf = (id: number) =>
    adjacency[id].length ? `c:${labels[id]}:${graph.nodes[id].group}` : `g:${graph.nodes[id].group}`

  // Collapse the lowest-degree nodes first: they carry the least structure, so
  // the budget goes to keeping hubs and leaves individual. A node joins its
  // community bucket; the node count drops only when a bucket already exists,
  // which is exactly the clustering gain.
  const candidates = graph.nodes.map((_, id) => id)
    .sort((a, b) => degrees[a] - degrees[b] || graph.nodes[a].path.localeCompare(graph.nodes[b].path))
  const mergedBuckets = new Map<string, number[]>()
  let removed = 0
  for (const id of candidates) {
    if (graph.nodes.length - removed + mergedBuckets.size <= limit) break
    const key = bucketOf(id)
    const bucket = mergedBuckets.get(key) ?? []
    bucket.push(id)
    mergedBuckets.set(key, bucket)
    removed += 1
  }

  const mergedIds = new Set<number>()
  mergedBuckets.forEach((members) => members.forEach((id) => mergedIds.add(id)))
  const ordered: number[][] = graph.nodes
    .map((_, id) => id)
    .filter((id) => !mergedIds.has(id))
    .sort((a, b) => graph.nodes[a].path.localeCompare(graph.nodes[b].path))
    .map((id) => [id])
  const clusterBuckets = [...mergedBuckets.values()]
    .sort((a, b) => graph.nodes[a[0]].path.localeCompare(graph.nodes[b[0]].path))
  clusterBuckets.forEach((members) => ordered.push(members))

  const nodes: GraphNode[] = []
  const clusters: GraphCluster[] = []
  ordered.forEach((members, bucketIndex) => {
    const entries = members.map((id) => graph.nodes[id])
    if (entries.length === 1) {
      nodes.push(entries[0])
      return
    }
    const counts = new Map<string, number>()
    entries.forEach((entry) => counts.set(entry.group, (counts.get(entry.group) ?? 0) + 1))
    let group = entries[0].group
    let best = -1
    counts.forEach((count, candidate) => {
      if (count > best) {
        best = count
        group = candidate
      }
    })
    const label = `${group} · ${entries.length}`
    clusters.push({ label, group, paths: entries.map((entry) => entry.path) })
    nodes.push({ path: `cluster:${bucketIndex}:${group}`, label, group })
  })

  const nextIndex = new Map<string, number>()
  ordered.forEach((members, bucketIndex) => {
    members.forEach((id) => nextIndex.set(graph.nodes[id].path, bucketIndex))
  })
  const seen = new Set<string>()
  const links: GraphLink[] = []
  graph.links.forEach((link) => {
    const source = nextIndex.get(link.source)
    const target = nextIndex.get(link.target)
    if (source === undefined || target === undefined || source === target) return
    const key = `${source}\u0000${target}`
    if (seen.has(key)) return
    seen.add(key)
    links.push({ source: nodes[source].path, target: nodes[target].path })
  })

  return { graph: { nodes, links }, clusters, clustered: true }
}

/** One physics tick for the live 2D/3D simulation. */
export function physicsStep(nodes: GraphLayoutNode[], links: readonly NumericLink[]): void {
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const dx = nodes[j].x - nodes[i].x
      const dy = nodes[j].y - nodes[i].y
      const d2 = dx * dx + dy * dy + 1
      const d = Math.sqrt(d2)
      const f = Math.min(1.6, 800 / d2)
      nodes[i].vx -= (dx / d) * f
      nodes[i].vy -= (dy / d) * f
      nodes[j].vx += (dx / d) * f
      nodes[j].vy += (dy / d) * f
    }
  }
  links.forEach((link) => {
    const a = nodes[link.source]
    const b = nodes[link.target]
    if (!a || !b) return
    const dx = b.x - a.x
    const dy = b.y - a.y
    const d = Math.hypot(dx, dy) || 1
    const f = (d - 110) * 0.004
    a.vx += (dx / d) * f
    a.vy += (dy / d) * f
    b.vx -= (dx / d) * f
    b.vy -= (dy / d) * f
  })
  const clampStep = (value: number) => Math.min(6, Math.max(-6, value))
  nodes.forEach((node) => {
    node.x += clampStep(node.vx)
    node.y += clampStep(node.vy)
    node.vx *= 0.86
    node.vy *= 0.86
  })
}

/** Project a layout node into canvas coordinates relative to the canvas centre. */
export function projectNode(
  node: GraphLayoutNode,
  camera: GraphCamera,
  mode: "2d" | "3d",
  layout: "rank" | "physics" = "rank",
): ProjectedNode {
  if (mode === "2d") {
    const x = layout === "physics" ? node.x : node.sx
    const y = layout === "physics" ? node.y : node.sy
    return {
      x: x * camera.zoom + camera.x,
      y: y * camera.zoom + camera.y,
      depth: 0,
      scale: camera.zoom,
    }
  }
  const cy = Math.cos(camera.rotY)
  const sy = Math.sin(camera.rotY)
  const cx = Math.cos(camera.rotX)
  const sx = Math.sin(camera.rotX)
  const x1 = node.x * cy - node.z * sy
  const z1 = node.x * sy + node.z * cy
  const y1 = node.y * cx - z1 * sx
  const z2 = node.y * sx + z1 * cx
  const persp = 600 / Math.max(140, 600 - z2)
  return {
    x: x1 * persp * camera.zoom + camera.x,
    y: y1 * persp * camera.zoom + camera.y,
    depth: z2,
    scale: persp * camera.zoom,
  }
}

export function orbitFromDelta(camera: GraphCamera, dx: number, dy: number): Pick<GraphCamera, "rotX" | "rotY"> {
  const turn = Math.PI * 2
  const wrapped = ((camera.rotY + dx * 0.006 + Math.PI) % turn + turn) % turn - Math.PI
  return {
    rotX: Math.min(MAX_ORBIT_X, Math.max(-MAX_ORBIT_X, camera.rotX + dy * 0.006)),
    rotY: wrapped,
  }
}

/** Inverse of the linearized 3D projection: screen delta → world delta. */
export function cameraPlaneDelta(
  dx: number,
  dy: number,
  camera: GraphCamera,
  depth = 0,
): { x: number; y: number; z: number } {
  const scale = (600 / Math.max(140, 600 - depth)) * camera.zoom
  const cy = Math.cos(camera.rotY)
  const sy = Math.sin(camera.rotY)
  const cx = Math.cos(camera.rotX)
  const sx = Math.sin(camera.rotX)
  const right = dx / scale
  const up = dy / scale
  return {
    x: cy * right - sx * sy * up,
    y: cx * up,
    z: -sy * right - sx * cy * up,
  }
}

export function fitGraphCamera(
  nodes: readonly GraphLayoutNode[],
  width: number,
  height: number,
  mode: "2d" | "3d",
  layout: "rank" | "physics" = "rank",
): GraphCamera {
  if (!nodes.length) return { ...CAMERA_DEFAULT }
  const padding = 70
  const topInset = 34
  const bottomInset = 58
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  if (mode === "3d") {
    // Fit the default orbit so a phone does not open 3D with most nodes
    // outside the viewport. Offsets are relative to the canvas centre.
    const base = { ...CAMERA_DEFAULT, x: 0, y: 0, zoom: 1 }
    nodes.forEach((node) => {
      const point = projectNode(node, base, "3d")
      minX = Math.min(minX, point.x)
      minY = Math.min(minY, point.y)
      maxX = Math.max(maxX, point.x)
      maxY = Math.max(maxY, point.y)
    })
  } else {
    nodes.forEach((node) => {
      const x = layout === "physics" ? node.x : node.sx
      const y = layout === "physics" ? node.y : node.sy
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    })
  }
  minX -= padding
  minY -= padding
  maxX += padding
  maxY += padding
  const spanX = Math.max(1, maxX - minX)
  const spanY = Math.max(1, maxY - minY)
  const available = Math.max(160, height - topInset - bottomInset)
  const natural = Math.min((width - 24) / spanX, available / spanY)
  const zoom = Math.min(1.4, Math.max(0.15, natural))
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  return {
    ...CAMERA_DEFAULT,
    x: -centerX * zoom,
    y: topInset + available / 2 - height / 2 - centerY * zoom,
    zoom,
  }
}

export function neighborSet(links: readonly NumericLink[], selected: number | null): Set<number> | null {
  if (selected === null) return null
  const set = new Set<number>([selected])
  links.forEach((link) => {
    if (link.source === selected) set.add(link.target)
    if (link.target === selected) set.add(link.source)
  })
  return set
}

