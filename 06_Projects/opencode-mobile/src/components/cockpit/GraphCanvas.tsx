import { useEffect, useMemo, useRef, useState } from "react"
import { Animated, PanResponder, StyleSheet, View } from "react-native"
import { useIsFocused } from "@react-navigation/native"
import Svg, { Circle, G, Path, Text as SvgText } from "react-native-svg"
import {
  MAX_3D_NODES,
  MAX_PHYSICS_NODES,
  cameraPlaneDelta,
  neighborSet,
  orbitFromDelta,
  physicsStep,
  projectNode,
  type GraphCamera,
  type GraphLayoutNode,
  type GraphModel,
} from "../../lib/cockpit/graph"
import { hitTest, labelBudget, placeLabels, screenPoint } from "../../lib/cockpit/graph-camera"
import { typography } from "../../lib/cockpit/tokens"
import {
  clampDensity,
  starmapColor,
  tokenColor,
  withAlpha,
  type GraphStyle,
  type StarmapStyle,
} from "../../lib/cockpit/graph-style"

const AnimatedG = Animated.createAnimatedComponent(G)

const BACKGROUND = "#05070d"
const EDGE_BASE = "rgba(132,146,168,0.30)"
const EDGE_ACTIVE = "rgba(138,216,255,0.62)"
const EDGE_DIM = "rgba(72,82,100,0.22)"
const ARROW_BASE = "#6f7889"
const ARROW_ACTIVE = "#aecdb6"
const FLOW_COLOR = "rgba(190,225,255,0.7)"
const MAX_FLOW_EDGES = 24

export interface GraphCanvasProps {
  model: GraphModel
  style: GraphStyle
  starmap: StarmapStyle
  camera: GraphCamera
  selectedPath: string | null
  width: number
  height: number
  onCameraChange: (camera: GraphCamera) => void
  onSelect: (path: string | null) => void
}

interface EdgeGeometry {
  source: number
  target: number
  x1: number
  y1: number
  cx: number
  cy: number
  x2: number
  y2: number
}

interface DragState {
  mode: "none" | "pan" | "orbit" | "pinch" | "node"
  startCamera: GraphCamera
  startDistance: number
  node: GraphLayoutNode | null
  nodeStart: { x: number; y: number; z: number; sx: number; sy: number } | null
  point: { x: number; y: number }
  moved: boolean
}

function starPath(seed: number, width: number, height: number, count: number, size: number): string {
  const random = mulberry32(seed)
  let path = ""
  for (let index = 0; index < count; index += 1) {
    const x = Math.round((random() * width * 3 - width) * 10) / 10
    const y = Math.round((random() * height * 3 - height) * 10) / 10
    path += `M${x} ${y}h${size}v${size}h-${size}Z`
  }
  return path
}

function mulberry32(seed: number): () => number {
  let value = seed | 0
  return () => {
    value = (value + 0x6d2b79f5) | 0
    let t = Math.imul(value ^ (value >>> 15), 1 | value)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function edgeGeometry(
  a: GraphLayoutNode,
  b: GraphLayoutNode,
  camera: GraphCamera,
  mode: "2d" | "3d",
  width: number,
  height: number,
  layout: "rank" | "physics",
): EdgeGeometry {
  const pa = screenPoint(a, camera, mode, width, height, layout)
  const pb = screenPoint(b, camera, mode, width, height, layout)
  if (mode === "3d") {
    return { source: 0, target: 0, x1: pa.x, y1: pa.y, cx: (pa.x + pb.x) / 2, cy: (pa.y + pb.y) / 2, x2: pb.x, y2: pb.y }
  }
  const dx = pb.x - pa.x
  const dy = pb.y - pa.y
  const length = Math.hypot(dx, dy) || 1
  const bow = Math.min(46 * camera.zoom, length * 0.13)
  const cx = (pa.x + pb.x) / 2 + (-dy / length) * bow
  const cy = (pa.y + pb.y) / 2 + (dx / length) * bow
  return { source: 0, target: 0, x1: pa.x, y1: pa.y, cx, cy, x2: pb.x, y2: pb.y }
}

function edgePath(edge: EdgeGeometry, curved: boolean): string {
  if (!curved) return `M${edge.x1} ${edge.y1}L${edge.x2} ${edge.y2}`
  return `M${edge.x1} ${edge.y1}Q${edge.cx} ${edge.cy} ${edge.x2} ${edge.y2}`
}

function arrowPath(edge: EdgeGeometry, size: number): string {
  const angle = Math.atan2(edge.y2 - edge.cy, edge.x2 - edge.cx)
  const x = 0.25 * edge.x1 + 0.5 * edge.cx + 0.25 * edge.x2
  const y = 0.25 * edge.y1 + 0.5 * edge.cy + 0.25 * edge.y2
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const tipX = x + cos * size * 0.6
  const tipY = y + sin * size * 0.6
  const leftX = x - cos * size - sin * size * 0.55
  const leftY = y - sin * size + cos * size * 0.55
  const rightX = x - cos * size + sin * size * 0.55
  const rightY = y - sin * size - cos * size * 0.55
  return `M${tipX} ${tipY}L${leftX} ${leftY}L${rightX} ${rightY}Z`
}

function quadPoint(edge: EdgeGeometry, t: number): { x: number; y: number } {
  const inverse = 1 - t
  return {
    x: inverse * inverse * edge.x1 + 2 * inverse * t * edge.cx + t * t * edge.x2,
    y: inverse * inverse * edge.y1 + 2 * inverse * t * edge.cy + t * t * edge.y2,
  }
}

function FlowParticles({ edges, active }: { edges: EdgeGeometry[]; active: boolean }) {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    if (!active || !edges.length) return
    let raf = 0
    const start = Date.now()
    const tick = () => {
      setProgress(((Date.now() - start) / 2600) % 1)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active, edges.length])
  if (!edges.length) return null
  return (
    <>
      {edges.slice(0, MAX_FLOW_EDGES).map((edge, index) => {
        const point = quadPoint(edge, (progress + index / Math.max(1, edges.length)) % 1)
        return <Circle key={`${edge.source}-${edge.target}-${index}`} cx={point.x} cy={point.y} r={1.8} fill={FLOW_COLOR} />
      })}
    </>
  )
}

/** Native SVG graph canvas. 2D is the wayfinder star map; 3D is the classic
 *  physics/orbit renderer. Gestures live on one PanResponder so a tap, pan,
 *  pinch, orbit and node drag cannot fight each other. */
export function GraphCanvas({
  model,
  style,
  starmap,
  camera,
  selectedPath,
  width,
  height,
  onCameraChange,
  onSelect,
}: GraphCanvasProps) {
  const focused = useIsFocused()
  const nodesRef = useRef<GraphLayoutNode[]>([])
  const [frame, setFrame] = useState(0)
  const cameraRef = useRef(camera)
  const dimensionsRef = useRef({ width, height })
  const styleRef = useRef(style)
  const starmapRef = useRef(starmap)
  const onCameraChangeRef = useRef(onCameraChange)
  const onSelectRef = useRef(onSelect)
  cameraRef.current = camera
  dimensionsRef.current = { width, height }
  styleRef.current = style
  starmapRef.current = starmap
  onCameraChangeRef.current = onCameraChange
  onSelectRef.current = onSelect

  useEffect(() => {
    nodesRef.current = model.nodes.map((node) => ({ ...node }))
    setFrame((value) => value + 1)
  }, [model])

  const physicsCapable = style.mode === "3d" ? nodesRef.current.length <= MAX_3D_NODES : nodesRef.current.length <= MAX_PHYSICS_NODES
  const physicsActive = style.mode === "3d" || starmap.layout === "physics"
  useEffect(() => {
    if (!focused || !physicsCapable || !physicsActive) return
    const timer = setInterval(() => {
      if (!nodesRef.current.length) return
      if (gesture.current.mode === "node" || gesture.current.mode === "orbit") return
      physicsStep(nodesRef.current, model.links)
      setFrame((value) => value + 1)
    }, 66)
    return () => clearInterval(timer)
  }, [focused, model, physicsCapable, physicsActive])

  const shimmer = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!focused || !starmap.motion) {
      shimmer.setValue(1)
      return
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(shimmer, { toValue: 0.68, duration: 4200, useNativeDriver: false }),
      Animated.timing(shimmer, { toValue: 1, duration: 4200, useNativeDriver: false }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [focused, shimmer, starmap.motion])

  const gesture = useRef<DragState>({
    mode: "none",
    startCamera: camera,
    startDistance: 0,
    node: null,
    nodeStart: null,
    point: { x: 0, y: 0 },
    moved: false,
  })
  const lastMoveAt = useRef(0)

  const panResponder = useMemo(() => {
    const touchDistance = (touches: readonly { pageX: number; pageY: number }[]): number => {
      const first = touches[0]
      const second = touches[1]
      if (!first || !second) return 0
      return Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY)
    }

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_event, state) => Math.abs(state.dx) + Math.abs(state.dy) > 4,
      onPanResponderGrant: (event) => {
        const { locationX, locationY, touches } = event.nativeEvent
        const state = gesture.current
        state.point = { x: locationX, y: locationY }
        state.moved = false
        state.node = null
        state.nodeStart = null
        state.startCamera = cameraRef.current
        if (touches.length >= 2) {
          state.mode = "pinch"
          state.startDistance = touchDistance(touches)
          return
        }
        const hit = hitTest(
          nodesRef.current,
          cameraRef.current,
          styleRef.current.mode,
          dimensionsRef.current.width,
          dimensionsRef.current.height,
          state.point,
          24,
          starmapRef.current.layout,
        )
        if (hit) {
          const node = nodesRef.current.find((candidate) => candidate.path === hit) ?? null
          state.mode = "node"
          state.node = node
          state.nodeStart = node ? { x: node.x, y: node.y, z: node.z, sx: node.sx, sy: node.sy } : null
          return
        }
        state.mode = styleRef.current.mode === "3d" ? "orbit" : "pan"
      },
      onPanResponderMove: (event, state) => {
        const { touches, locationX, locationY } = event.nativeEvent
        const drag = gesture.current
        drag.point = { x: locationX, y: locationY }
        if (Math.abs(state.dx) + Math.abs(state.dy) > 6) drag.moved = true
        const now = Date.now()
        if (now - lastMoveAt.current < 30) return
        lastMoveAt.current = now
        if (touches.length >= 2) {
          if (drag.mode !== "pinch") {
            drag.mode = "pinch"
            drag.startDistance = touchDistance(touches)
            drag.startCamera = cameraRef.current
          }
          const distance = touchDistance(touches)
          if (drag.startDistance <= 0 || distance <= 0) return
          const factor = distance / drag.startDistance
          onCameraChangeRef.current({
            ...drag.startCamera,
            zoom: Math.min(4, Math.max(0.15, drag.startCamera.zoom * factor)),
          })
          return
        }
        if (drag.mode === "pinch") {
          // One finger lifted after a pinch. PanResponder's dx/dy are still
          // cumulative from the original grant, so starting a pan here would
          // jump; wait for the next gesture instead.
          drag.mode = "none"
          return
        }
        if (drag.mode === "pan") {
          onCameraChangeRef.current({
            ...drag.startCamera,
            x: drag.startCamera.x + state.dx,
            y: drag.startCamera.y + state.dy,
          })
          return
        }
        if (drag.mode === "orbit") {
          onCameraChangeRef.current({
            ...drag.startCamera,
            ...orbitFromDelta(drag.startCamera, state.dx, state.dy),
          })
          return
        }
        if (drag.mode === "node" && drag.node && drag.nodeStart) {
          if (styleRef.current.mode === "2d") {
            drag.node.sx = drag.nodeStart.sx + state.dx / cameraRef.current.zoom
            drag.node.sy = drag.nodeStart.sy + state.dy / cameraRef.current.zoom
            drag.node.x = drag.node.sx
            drag.node.y = drag.node.sy
          } else {
            const delta = cameraPlaneDelta(state.dx, state.dy, cameraRef.current)
            drag.node.x = drag.nodeStart.x + delta.x
            drag.node.y = drag.nodeStart.y + delta.y
            drag.node.z = drag.nodeStart.z + delta.z
          }
          setFrame((value) => value + 1)
        }
      },
      onPanResponderRelease: () => {
        const drag = gesture.current
        if (drag.mode !== "pinch" && !drag.moved) {
          const hit = hitTest(
            nodesRef.current,
            cameraRef.current,
            styleRef.current.mode,
            dimensionsRef.current.width,
            dimensionsRef.current.height,
            drag.point,
            24,
            starmapRef.current.layout,
          )
          onSelectRef.current(hit)
        }
        drag.mode = "none"
        drag.node = null
        drag.nodeStart = null
      },
      onPanResponderTerminate: () => {
        gesture.current.mode = "none"
        gesture.current.node = null
        gesture.current.nodeStart = null
      },
    })
  }, [])

  const nodes = nodesRef.current
  const draws = nodes.map((node, index) => ({
    node,
    index,
    projected: projectNode(node, camera, style.mode, starmap.layout),
  }))
  if (style.mode === "3d") draws.sort((a, b) => a.projected.depth - b.projected.depth)
  const selectedIndex = selectedPath ? model.byPath.get(selectedPath) : undefined
  const isolated = style.isolate ? neighborSet(model.links, selectedIndex ?? null) : null
  const curved = style.mode === "2d"
  const zoom = camera.zoom
  const density = clampDensity(starmap.density)

  const stars = useMemo(() => {
    if (style.mode !== "2d") return []
    return [
      { path: starPath(9001, width, height, Math.floor(672 * density), 0.7), opacity: 0.45 },
      { path: starPath(9002, width, height, Math.floor(384 * density), 1.1), opacity: 0.65 },
      { path: starPath(9003, width, height, Math.floor(165 * density), 1.7), opacity: 0.9 },
    ]
  }, [density, height, style.mode, width])

  const edgeBuckets = useMemo(() => {
    const base: string[] = []
    const dim: string[] = []
    const active: EdgeGeometry[] = []
    const baseArrows: string[] = []
    const dimArrows: string[] = []
    const activeArrows: string[] = []
    const arrows = zoom >= 0.35 || nodes.length <= 150
    model.links.forEach((link) => {
      const sourceNode = nodes[link.source]
      const targetNode = nodes[link.target]
      if (!sourceNode || !targetNode) return
      const edge = { ...edgeGeometry(sourceNode, targetNode, camera, style.mode, width, height, starmap.layout), source: link.source, target: link.target }
      const isActive = selectedIndex !== undefined && (link.source === selectedIndex || link.target === selectedIndex)
      const isDim = isolated ? !(isolated.has(link.source) && isolated.has(link.target)) : false
      if (isActive) {
        active.push(edge)
        activeArrows.push(arrowPath(edge, 6.4))
        return
      }
      const target = isDim ? dim : base
      target.push(edgePath(edge, curved))
      if (arrows) (isDim ? dimArrows : baseArrows).push(arrowPath(edge, 6.4))
    })
    return {
      base: base.join(""),
      dim: dim.join(""),
      active,
      baseArrows: baseArrows.join(""),
      dimArrows: dimArrows.join(""),
      activeArrows: activeArrows.join(""),
    }
  }, [camera, curved, frame, isolated, model.links, nodes, selectedIndex, starmap.layout, style.mode, width, height, zoom])

  const flowEdges = useMemo(() => {
    if (!starmap.flow || !model.links.length) return []
    const focus = selectedIndex === undefined
      ? model.links.filter((_, index) => index === 0 || index % Math.max(1, Math.ceil(model.links.length / MAX_FLOW_EDGES)) === 0)
      : model.links.filter((link) => link.source === selectedIndex || link.target === selectedIndex)
    return focus
      .slice(0, MAX_FLOW_EDGES)
      .map((link) => {
        const sourceNode = nodes[link.source]
        const targetNode = nodes[link.target]
        if (!sourceNode || !targetNode) return null
        return { ...edgeGeometry(sourceNode, targetNode, camera, style.mode, width, height, starmap.layout), source: link.source, target: link.target }
      })
      .filter((edge): edge is EdgeGeometry => edge !== null)
  }, [camera, frame, height, model.links, nodes, selectedIndex, starmap.flow, starmap.layout, style.mode, width])

  const showLabels = style.mode === "2d" ? starmap.labels : style.labels
  const fontSize = style.mode === "2d" ? Math.min(13, Math.max(8, 11 * Math.pow(zoom, 0.3))) : style.labelSize
  const budget = showLabels
    ? style.mode === "2d"
      ? labelBudget(zoom)
      : Math.min(80, Math.max(0, Math.round(80 * zoom)))
    : 0
  const labels = placeLabels(nodes, camera, style.mode, width, height, budget, fontSize, starmap.layout)
  const labelColor = tokenColor(style.labelColor)
  const nodeByPath = model.byPath

  const nodeFill = tokenColor(style.nodeFill)
  const nodeStroke = tokenColor(style.nodeColor)
  const selectedColor = tokenColor(style.selectedColor)
  const mutedColor = tokenColor(style.mutedColor)
  const edgeBase = style.mode === "2d" ? EDGE_BASE : withAlpha(tokenColor(style.edgeColor), 0.45)
  const edgeActive = style.mode === "2d" ? EDGE_ACTIVE : withAlpha(tokenColor(style.edgeHighlight), 0.8)
  const edgeDim = style.mode === "2d" ? EDGE_DIM : withAlpha(tokenColor(style.mutedColor), 0.18)
  const arrowBase = style.mode === "2d" ? ARROW_BASE : withAlpha(tokenColor(style.edgeColor), 0.7)
  const arrowActive = style.mode === "2d" ? ARROW_ACTIVE : withAlpha(tokenColor(style.edgeHighlight), 0.9)

  return (
    <View
      style={[s.canvas, { backgroundColor: style.mode === "2d" ? BACKGROUND : tokenColor(style.background) }]}
      testID="graph-canvas"
      {...panResponder.panHandlers}
    >
      <Svg width={width} height={height} pointerEvents="none">
        {style.mode === "2d" && (
          <AnimatedG opacity={shimmer}>
            {stars.map((layer, index) => (
              <Path
                key={`stars-${index}`}
                d={layer.path}
                fill="#ffffff"
                opacity={layer.opacity}
                transform={`translate(${camera.x * (0.12 + index * 0.12)},${camera.y * (0.12 + index * 0.12)})`}
              />
            ))}
          </AnimatedG>
        )}
        {edgeBuckets.base ? (
          <Path d={edgeBuckets.base} stroke={edgeBase} strokeWidth={style.edgeWidth} fill="none" />
        ) : null}
        {edgeBuckets.dim ? (
          <Path d={edgeBuckets.dim} stroke={edgeDim} strokeWidth={Math.max(0.4, style.edgeWidth * 0.45)} fill="none" />
        ) : null}
        {edgeBuckets.baseArrows ? <Path d={edgeBuckets.baseArrows} fill={arrowBase} /> : null}
        {edgeBuckets.dimArrows ? <Path d={edgeBuckets.dimArrows} fill={withAlpha(mutedColor, 0.35)} /> : null}
        {edgeBuckets.active.map((edge, index) => (
          <Path
            key={`active-edge-${index}`}
            d={edgePath(edge, curved)}
            stroke={edgeActive}
            strokeWidth={style.edgeWidth + 0.3}
            fill="none"
          />
        ))}
        {edgeBuckets.activeArrows ? <Path d={edgeBuckets.activeArrows} fill={arrowActive} /> : null}
        {flowEdges.length > 0 && <FlowParticles edges={flowEdges} active={focused} />}
        {draws.map(({ node, index, projected }) => {
          const x = width / 2 + projected.x
          const y = height / 2 + projected.y
          const dim = isolated ? !isolated.has(index) : false
          const active = index === selectedIndex
          if (style.mode === "2d") {
            const color = starmapColor(starmap.palette, node.group)
            const radius = (4.6 + Math.min(3.2, node.degree * 0.55)) * Math.min(1.5, Math.max(0.45, zoom))
            return (
              <G key={node.path} opacity={dim ? 0.28 : 1}>
                <Circle cx={x} cy={y} r={radius * 2.5} fill={color.glow} opacity={0.2} />
                <Circle cx={x} cy={y} r={radius} fill={color.core} />
                {active ? <Circle cx={x} cy={y} r={radius + 8} stroke="#ffffff" strokeWidth={1.5} fill="none" /> : null}
              </G>
            )
          }
          const radius = Math.min(12, Math.max(3, style.nodeSize * projected.scale))
          return (
            <G key={node.path} opacity={dim ? 0.28 : 1}>
              <Circle
                cx={x}
                cy={y}
                r={radius}
                fill={dim ? withAlpha(nodeFill, 0.5) : nodeFill}
                stroke={dim ? withAlpha(mutedColor, 0.6) : withAlpha(nodeStroke, 0.95)}
                strokeWidth={active ? 2 : 1.1}
              />
              {active ? <Circle cx={x} cy={y} r={radius + 5} stroke={selectedColor} strokeWidth={2} fill="none" /> : null}
            </G>
          )
        })}
        {labels.map((label) => {
          const index = nodeByPath.get(label.path)
          const node = index === undefined ? undefined : nodes[index]
          if (!node) return null
          if (isolated && index !== undefined && !isolated.has(index)) return null
          const color = style.mode === "2d" ? starmapColor(starmap.palette, node.group).label : labelColor
          return (
            <SvgText
              key={`label-${label.path}`}
              x={label.x}
              y={label.y}
              fill={color}
              fontSize={fontSize}
              fontFamily={typography.sans}
              textAnchor="middle"
            >
              {label.text.length > 22 ? `${label.text.slice(0, 21)}…` : label.text}
            </SvgText>
          )
        })}
      </Svg>
    </View>
  )
}

const s = StyleSheet.create({
  canvas: { flex: 1, backgroundColor: BACKGROUND },
})
