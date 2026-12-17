import { test } from "node:test"
import assert from "node:assert/strict"
import {
  GRAPH_STYLE_CONFIG_DEFAULTS,
  clampDensity,
  clampZoom,
  normalizeGraphStyleConfig,
  paletteGroup,
  resolveGraphStyle,
  resolveStarmapStyle,
  starmapColor,
  tokenColor,
  withAlpha,
} from "./graph-style"

test("defaults mirror rls-ui's config/graph.json", () => {
  assert.equal(GRAPH_STYLE_CONFIG_DEFAULTS.defaults.nodeColor, "accent")
  assert.equal(GRAPH_STYLE_CONFIG_DEFAULTS.defaults.mode, "2d")
  assert.equal(GRAPH_STYLE_CONFIG_DEFAULTS.defaults.isolate, false)
  assert.equal(GRAPH_STYLE_CONFIG_DEFAULTS.starmap.defaults.palette, "wayfinder")
  assert.equal(GRAPH_STYLE_CONFIG_DEFAULTS.starmap.defaults.layout, "rank")
  assert.equal(GRAPH_STYLE_CONFIG_DEFAULTS.starmap.defaults.density, 1)
})

test("extension groups collapse into the seven palette groups", () => {
  assert.equal(paletteGroup("tsx"), "ts")
  assert.equal(paletteGroup("js"), "ts")
  assert.equal(paletteGroup("markdown"), "md")
  assert.equal(paletteGroup("yml"), "other")
  assert.equal(paletteGroup(".GO"), "go")
  assert.equal(starmapColor("wayfinder", "tsx").core, "#8ad8ff")
  assert.equal(starmapColor("token", "nope").core, "#8b949e")
})

test("per-repo overrides merge over global defaults", () => {
  const config = {
    ...GRAPH_STYLE_CONFIG_DEFAULTS,
    repos: { home: { nodeColor: "purple" as const, labels: false } },
    starmap: {
      defaults: GRAPH_STYLE_CONFIG_DEFAULTS.starmap.defaults,
      repos: { home: { density: 1.4, palette: "token" as const } },
    },
  }
  const graph = resolveGraphStyle(config, "home")
  assert.equal(graph.nodeColor, "purple")
  assert.equal(graph.labels, false)
  assert.equal(graph.edgeColor, "muted")
  const starmap = resolveStarmapStyle(config, "home")
  assert.equal(starmap.density, 1.4)
  assert.equal(starmap.palette, "token")
  assert.equal(starmap.layout, "rank")
  assert.equal(resolveGraphStyle(config, "rls-ui").nodeColor, "accent")
})

test("corrupt storage falls back field by field and never keeps unknown colours", () => {
  const config = normalizeGraphStyleConfig({
    defaults: { nodeColor: "nope", nodeSize: 99, mode: "sideways", labels: "yes" },
    repos: { home: { edgeWidth: 2 } },
    starmap: { defaults: { palette: "neon", density: 9 }, repos: { home: { layout: "physics" } } },
  })
  assert.equal(config.defaults.nodeColor, "accent")
  assert.equal(config.defaults.nodeSize, 12)
  assert.equal(config.defaults.mode, "2d")
  assert.equal(config.defaults.labels, true)
  assert.equal(config.repos.home.edgeWidth, 2)
  assert.equal(config.starmap.defaults.palette, "wayfinder")
  assert.equal(config.starmap.defaults.density, 1.6)
  assert.equal(config.starmap.repos.home.layout, "physics")
  assert.deepEqual(normalizeGraphStyleConfig("junk"), GRAPH_STYLE_CONFIG_DEFAULTS)
})

test("zoom, density and colour helpers are bounded", () => {
  assert.equal(clampZoom(0.01), 0.15)
  assert.equal(clampZoom(99), 4)
  assert.equal(clampZoom(Number.NaN), 1)
  assert.equal(clampDensity(0.1), 0.4)
  assert.equal(clampDensity(9), 1.6)
  assert.equal(tokenColor("accent"), "#58a6ff")
  assert.equal(withAlpha("#58a6ff", 0.5), "rgba(88,166,255,0.5)")
  assert.equal(withAlpha("nope", 0.5), "rgba(139,148,158,0.5)")
})

test("repo overrides stay partial so later global changes flow through", () => {
  const config = normalizeGraphStyleConfig({
    defaults: {},
    repos: { home: { nodeColor: "purple", junk: 1 } },
    starmap: { defaults: {}, repos: { home: { density: 1.4 } } },
  })
  assert.deepEqual(config.repos.home, { nodeColor: "purple" })
  assert.deepEqual(config.starmap.repos.home, { density: 1.4 })
  const changed = { ...config, defaults: { ...config.defaults, edgeWidth: 2 } }
  assert.equal(resolveGraphStyle(changed, "home").edgeWidth, 2)
})
