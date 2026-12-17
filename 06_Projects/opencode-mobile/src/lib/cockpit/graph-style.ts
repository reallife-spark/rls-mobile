// Graph appearance tokens. The defaults, token choices and both palettes mirror
// rls-ui's config/graph.json, src/data/graph-style.ts and src/data/starmap.ts.
// These are pure values so the resolver can be tested outside React Native.

import { ghColors, type GhColorName } from "./tokens"

export type GraphMode = "2d" | "3d"
export type StarmapPalette = "wayfinder" | "token"
export type StarmapLayout = "rank" | "physics"

export interface GraphStyle {
  nodeColor: GhColorName
  nodeSize: number
  nodeFill: GhColorName
  selectedColor: GhColorName
  mutedColor: GhColorName
  edgeColor: GhColorName
  edgeHighlight: GhColorName
  edgeWidth: number
  labels: boolean
  labelSize: number
  labelColor: GhColorName
  background: GhColorName
  border: GhColorName
  mode: GraphMode
  isolate: boolean
}

export interface StarmapStyle {
  palette: StarmapPalette
  density: number
  motion: boolean
  labels: boolean
  flow: boolean
  layout: StarmapLayout
}

export interface GraphStyleConfig {
  defaults: GraphStyle
  repos: Record<string, Partial<GraphStyle>>
  starmap: {
    defaults: StarmapStyle
    repos: Record<string, Partial<StarmapStyle>>
  }
}

export const GRAPH_STYLE_DEFAULTS: GraphStyle = {
  nodeColor: "accent",
  nodeSize: 5,
  nodeFill: "elevated",
  selectedColor: "purple",
  mutedColor: "muted",
  edgeColor: "muted",
  edgeHighlight: "coral",
  edgeWidth: 1.3,
  labels: true,
  labelSize: 10,
  labelColor: "text",
  background: "bg",
  border: "border",
  mode: "2d",
  isolate: false,
}

export const STARMAP_STYLE_DEFAULTS: StarmapStyle = {
  palette: "wayfinder",
  density: 1,
  motion: true,
  labels: true,
  flow: true,
  layout: "rank",
}

export const GRAPH_STYLE_CONFIG_DEFAULTS: GraphStyleConfig = {
  defaults: GRAPH_STYLE_DEFAULTS,
  repos: {},
  starmap: { defaults: STARMAP_STYLE_DEFAULTS, repos: {} },
}

export const TOKEN_CHOICES: Record<string, GhColorName[]> = {
  nodeColor: ["accent", "purple", "muted"],
  selectedColor: ["accent", "purple", "muted"],
  mutedColor: ["accent", "purple", "muted"],
  edgeColor: ["muted", "coral"],
  edgeHighlight: ["muted", "coral"],
  labelColor: ["text"],
  background: ["bg"],
  nodeFill: ["elevated"],
  border: ["border"],
}

export interface StarmapColor {
  core: string
  glow: string
  label: string
}

/** Ported from rls-ui's approved wayfinder-maps preset (MIT). */
export const STARMAP_PALETTES: Record<StarmapPalette, Record<string, StarmapColor>> = {
  wayfinder: {
    md: { core: "#b9d6c4", glow: "#5b9077", label: "#a2c1ac" },
    ts: { core: "#8ad8ff", glow: "#2f9be0", label: "#b3e5ff" },
    go: { core: "#ffd873", glow: "#ffb020", label: "#ffe6a0" },
    py: { core: "#e2c3c3", glow: "#9a6f6f", label: "#d0b3b3" },
    json: { core: "#7d7789", glow: "#4a4550", label: "#8a8496" },
    html: { core: "#ffb3a7", glow: "#d0654f", label: "#ffc9bf" },
    other: { core: "#8b93a3", glow: "#525a69", label: "#aeb5c2" },
  },
  token: {
    md: { core: "#bc8cff", glow: "#6e3ba8", label: "#d7bcff" },
    ts: { core: "#58a6ff", glow: "#1f5fa8", label: "#a9d0ff" },
    go: { core: "#3fb950", glow: "#1f6b2f", label: "#9be3a8" },
    py: { core: "#d29922", glow: "#7a5410", label: "#f0cf82" },
    json: { core: "#8b949e", glow: "#3a424d", label: "#c3cad3" },
    html: { core: "#f78166", glow: "#8f3a2b", label: "#ffb3a1" },
    other: { core: "#8b949e", glow: "#3a424d", label: "#c3cad3" },
  },
}

export const STARMAP_GROUPS = ["md", "ts", "go", "py", "json", "html", "other"] as const

const GROUP_BY_EXT: Record<string, string> = {
  md: "md", markdown: "md",
  ts: "ts", tsx: "ts", js: "ts", jsx: "ts", mjs: "ts", cjs: "ts",
  go: "go",
  py: "py", pyi: "py",
  json: "json",
  html: "html", htm: "html",
}

/** Normalize a daemon file extension into one of the seven palette groups. */
export function paletteGroup(group: string): string {
  const key = group.toLowerCase().replace(/^\./, "")
  return GROUP_BY_EXT[key] || "other"
}

export function starmapColor(palette: StarmapPalette, group: string): StarmapColor {
  return STARMAP_PALETTES[palette][paletteGroup(group)] || STARMAP_PALETTES[palette].other
}

export function tokenColor(name: GhColorName): string {
  return ghColors[name] || ghColors.muted
}

export function withAlpha(hex: string, alpha: number): string {
  const raw = hex.replace("#", "")
  const normalized = raw.length === 3 ? raw.split("").map((part) => part + part).join("") : raw
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return `rgba(139,148,158,${alpha})`
  const value = parseInt(normalized, 16)
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`
}

export const ZOOM_MIN = 0.15
export const ZOOM_MAX = 4
export const STARMAP_DENSITY_MIN = 0.4
export const STARMAP_DENSITY_MAX = 1.6

export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value))
}

export function clampDensity(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(STARMAP_DENSITY_MAX, Math.max(STARMAP_DENSITY_MIN, value))
}

export function formatZoom(value: number): string {
  return `${Math.round(value * 100)}%`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function isColor(value: unknown): value is GhColorName {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ghColors, value)
}

function pickNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

function pickBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback
}

export function normalizeGraphStyle(payload: unknown, fallback: GraphStyle = GRAPH_STYLE_DEFAULTS): GraphStyle {
  if (!isRecord(payload)) return { ...fallback }
  return {
    nodeColor: isColor(payload.nodeColor) ? payload.nodeColor : fallback.nodeColor,
    nodeSize: pickNumber(payload.nodeSize, fallback.nodeSize, 3, 12),
    nodeFill: isColor(payload.nodeFill) ? payload.nodeFill : fallback.nodeFill,
    selectedColor: isColor(payload.selectedColor) ? payload.selectedColor : fallback.selectedColor,
    mutedColor: isColor(payload.mutedColor) ? payload.mutedColor : fallback.mutedColor,
    edgeColor: isColor(payload.edgeColor) ? payload.edgeColor : fallback.edgeColor,
    edgeHighlight: isColor(payload.edgeHighlight) ? payload.edgeHighlight : fallback.edgeHighlight,
    edgeWidth: pickNumber(payload.edgeWidth, fallback.edgeWidth, 0.4, 3),
    labels: pickBoolean(payload.labels, fallback.labels),
    labelSize: pickNumber(payload.labelSize, fallback.labelSize, 8, 16),
    labelColor: isColor(payload.labelColor) ? payload.labelColor : fallback.labelColor,
    background: isColor(payload.background) ? payload.background : fallback.background,
    border: isColor(payload.border) ? payload.border : fallback.border,
    mode: payload.mode === "3d" ? "3d" : payload.mode === "2d" ? "2d" : fallback.mode,
    isolate: pickBoolean(payload.isolate, fallback.isolate),
  }
}

export function normalizeStarmapStyle(payload: unknown, fallback: StarmapStyle = STARMAP_STYLE_DEFAULTS): StarmapStyle {
  if (!isRecord(payload)) return { ...fallback }
  return {
    palette: payload.palette === "token" ? "token" : payload.palette === "wayfinder" ? "wayfinder" : fallback.palette,
    density: clampDensity(pickNumber(payload.density, fallback.density, STARMAP_DENSITY_MIN, STARMAP_DENSITY_MAX)),
    motion: pickBoolean(payload.motion, fallback.motion),
    labels: pickBoolean(payload.labels, fallback.labels),
    flow: pickBoolean(payload.flow, fallback.flow),
    layout: payload.layout === "physics" ? "physics" : payload.layout === "rank" ? "rank" : fallback.layout,
  }
}

/** Merge a per-repo override layer over the global defaults. */
export function resolveGraphStyle(config: GraphStyleConfig, repo: string): GraphStyle {
  return { ...config.defaults, ...(config.repos[repo] || {}) }
}

export function resolveStarmapStyle(config: GraphStyleConfig, repo: string): StarmapStyle {
  return { ...config.starmap.defaults, ...(config.starmap.repos[repo] || {}) }
}

function normalizeGraphOverride(payload: unknown, fallback: GraphStyle): Partial<GraphStyle> {
  if (!isRecord(payload)) return {}
  const out: Partial<GraphStyle> = {}
  if (isColor(payload.nodeColor)) out.nodeColor = payload.nodeColor
  if (typeof payload.nodeSize === "number" && Number.isFinite(payload.nodeSize)) out.nodeSize = pickNumber(payload.nodeSize, fallback.nodeSize, 3, 12)
  if (isColor(payload.nodeFill)) out.nodeFill = payload.nodeFill
  if (isColor(payload.selectedColor)) out.selectedColor = payload.selectedColor
  if (isColor(payload.mutedColor)) out.mutedColor = payload.mutedColor
  if (isColor(payload.edgeColor)) out.edgeColor = payload.edgeColor
  if (isColor(payload.edgeHighlight)) out.edgeHighlight = payload.edgeHighlight
  if (typeof payload.edgeWidth === "number" && Number.isFinite(payload.edgeWidth)) out.edgeWidth = pickNumber(payload.edgeWidth, fallback.edgeWidth, 0.4, 3)
  if (typeof payload.labels === "boolean") out.labels = payload.labels
  if (typeof payload.labelSize === "number" && Number.isFinite(payload.labelSize)) out.labelSize = pickNumber(payload.labelSize, fallback.labelSize, 8, 16)
  if (isColor(payload.labelColor)) out.labelColor = payload.labelColor
  if (isColor(payload.background)) out.background = payload.background
  if (isColor(payload.border)) out.border = payload.border
  if (payload.mode === "2d" || payload.mode === "3d") out.mode = payload.mode
  if (typeof payload.isolate === "boolean") out.isolate = payload.isolate
  return out
}

function normalizeStarmapOverride(payload: unknown, fallback: StarmapStyle): Partial<StarmapStyle> {
  if (!isRecord(payload)) return {}
  const out: Partial<StarmapStyle> = {}
  if (payload.palette === "wayfinder" || payload.palette === "token") out.palette = payload.palette
  if (typeof payload.density === "number" && Number.isFinite(payload.density)) out.density = clampDensity(payload.density)
  if (typeof payload.motion === "boolean") out.motion = payload.motion
  if (typeof payload.labels === "boolean") out.labels = payload.labels
  if (typeof payload.flow === "boolean") out.flow = payload.flow
  if (payload.layout === "rank" || payload.layout === "physics") out.layout = payload.layout
  return out
}

/** Tolerate an old or corrupt stored payload without losing every override. */
export function normalizeGraphStyleConfig(payload: unknown): GraphStyleConfig {
  if (!isRecord(payload)) return { ...GRAPH_STYLE_CONFIG_DEFAULTS, repos: {}, starmap: { ...GRAPH_STYLE_CONFIG_DEFAULTS.starmap, repos: {} } }
  const defaults = normalizeGraphStyle(payload.defaults)
  const repos: Record<string, Partial<GraphStyle>> = {}
  if (isRecord(payload.repos)) {
    for (const [repo, value] of Object.entries(payload.repos)) {
      repos[repo] = normalizeGraphOverride(value, defaults)
    }
  }
  const starmapPayload = isRecord(payload.starmap) ? payload.starmap : {}
  const starmapDefaults = normalizeStarmapStyle(starmapPayload.defaults)
  const starmapRepos: Record<string, Partial<StarmapStyle>> = {}
  if (isRecord(starmapPayload.repos)) {
    for (const [repo, value] of Object.entries(starmapPayload.repos)) {
      starmapRepos[repo] = normalizeStarmapOverride(value, starmapDefaults)
    }
  }
  return { defaults, repos, starmap: { defaults: starmapDefaults, repos: starmapRepos } }
}
