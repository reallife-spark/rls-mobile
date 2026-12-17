// Camera, hit-testing and label placement for the native graph canvas.
// Pure geometry so gestures and label collision can be tested without RN.

import { clampZoom } from "./graph-style"
import { projectNode, type GraphCamera, type GraphLayoutNode } from "./graph"

export const STARMAP_LABEL_ZOOM = 0.22
export const STARMAP_LABEL_CAP = 80

export function panCamera(camera: GraphCamera, dx: number, dy: number): GraphCamera {
  return { ...camera, x: camera.x + dx, y: camera.y + dy }
}

export function zoomCamera(camera: GraphCamera, factor: number): GraphCamera {
  return { ...camera, zoom: clampZoom(camera.zoom * factor) }
}

/** Hide labels when zoomed out; grow the budget up to the hard cap. */
export function labelBudget(zoom: number, cap = STARMAP_LABEL_CAP): number {
  if (zoom < STARMAP_LABEL_ZOOM) return 0
  return Math.min(cap, Math.max(16, Math.round(cap * Math.min(1, Math.max(0, zoom)))))
}

export function screenPoint(
  node: GraphLayoutNode,
  camera: GraphCamera,
  mode: "2d" | "3d",
  width: number,
  height: number,
  layout: "rank" | "physics" = "rank",
): { x: number; y: number } {
  const projected = projectNode(node, camera, mode, layout)
  return { x: width / 2 + projected.x, y: height / 2 + projected.y }
}

/** Nearest node within `maxDistance` screen pixels, or null. */
export function hitTest(
  nodes: readonly GraphLayoutNode[],
  camera: GraphCamera,
  mode: "2d" | "3d",
  width: number,
  height: number,
  point: { x: number; y: number },
  maxDistance = 24,
  layout: "rank" | "physics" = "rank",
): string | null {
  let best: string | null = null
  let bestDistance = maxDistance
  for (const node of nodes) {
    const screen = screenPoint(node, camera, mode, width, height, layout)
    const distance = Math.hypot(screen.x - point.x, screen.y - point.y)
    if (distance <= bestDistance) {
      bestDistance = distance
      best = node.path
    }
  }
  return best
}

export interface PlacedLabel {
  path: string
  text: string
  x: number
  y: number
}

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

function intersects(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/**
 * Greedy label placement: highest-degree nodes first, tried at small vertical
 * offsets until the label does not collide with an already placed label.
 * Labels that would leave the canvas are dropped, like rls-ui's renderer.
 */
export function placeLabels(
  nodes: readonly GraphLayoutNode[],
  camera: GraphCamera,
  mode: "2d" | "3d",
  width: number,
  height: number,
  cap: number,
  fontSize: number,
  layout: "rank" | "physics" = "rank",
): PlacedLabel[] {
  if (cap <= 0) return []
  const ordered = [...nodes].sort((a, b) => b.degree - a.degree || a.path.localeCompare(b.path))
  const placed: PlacedLabel[] = []
  const boxes: Box[] = []
  const step = fontSize + 3
  const offsets = [0, step, -step, step * 2, -step * 2]
  for (const node of ordered) {
    if (placed.length >= cap) break
    if (node.degree < 1 && placed.length >= Math.max(8, Math.floor(cap / 2))) continue
    const screen = screenPoint(node, camera, mode, width, height, layout)
    const textWidth = Math.min(190, Math.max(18, node.label.length * fontSize * 0.58))
    for (const offset of offsets) {
      const x = screen.x
      const y = screen.y + 14 + offset
      const box = { left: x - textWidth / 2, right: x + textWidth / 2, top: y - fontSize, bottom: y + 2 }
      if (box.left < 2 || box.right > width - 2 || box.top < 2 || box.bottom > height - 2) continue
      if (boxes.some((other) => intersects(box, other))) continue
      boxes.push(box)
      placed.push({ path: node.path, text: node.label, x, y })
      break
    }
  }
  return placed
}
