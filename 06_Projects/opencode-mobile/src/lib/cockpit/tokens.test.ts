import { test } from "node:test"
import assert from "node:assert/strict"
import {
  badgeStyle,
  ghColors,
  LAYOUT_BREAKPOINT,
  paneHeader,
  paneRatios,
  telemetry,
  typography,
  workspaceNames,
} from "./tokens"

// Fixed fixtures from rls-ui config/theme.json, src/styles/main.css,
// tailwind.config.js and config/workspaces.json. These are token-map parity
// checks, not runtime rendering claims.
test("gh-* palette matches rls-ui theme token for token", () => {
  assert.deepEqual(ghColors, {
    bg: "#0d1117",
    panel: "#161b22",
    elevated: "#1c2128",
    border: "#30363d",
    hover: "#21262d",
    text: "#c9d1d9",
    muted: "#8b949e",
    accent: "#58a6ff",
    purple: "#bc8cff",
    green: "#3fb950",
    amber: "#d29922",
    coral: "#f78166",
  })
})

test("typography and shared pane chrome match rls-ui", () => {
  assert.equal(typography.sans, "Inter")
  assert.equal(typography.mono, "JetBrains Mono")
  assert.deepEqual(paneHeader, { height: 32, paddingHorizontal: 12, borderWidth: 1, gap: 8 })
  assert.deepEqual(badgeStyle, {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderRadius: 4,
    fontSize: 10,
  })
})

test("workspace names and 18/50/32 ratios are shared", () => {
  assert.deepEqual([...workspaceNames], ["studio", "terminal", "vm", "desktop"])
  assert.deepEqual(paneRatios, { files: 0.18, center: 0.5, opencode: 0.32 })
  assert.equal(paneRatios.files + paneRatios.center + paneRatios.opencode, 1)
  assert.equal(LAYOUT_BREAKPOINT, 900)
})

test("telemetry strip is 38 px with the four rls-ui cluster pills", () => {
  assert.equal(telemetry.stripHeight, 38)
  assert.deepEqual(
    telemetry.nodes.map((node) => node.id),
    ["raxxar", "agx32", "agx64", "vmfarm"],
  )
  assert.equal(new Set(telemetry.nodes.map((node) => node.role)).size, 4)
})
