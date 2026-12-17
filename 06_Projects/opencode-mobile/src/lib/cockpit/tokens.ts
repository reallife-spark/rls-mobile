// Shared visual tokens for the mobile cockpit. These mirror rls-ui's
// config/theme.json, src/styles/main.css and config/workspaces.json. No shared
// runtime package is imported: each surface owns its own implementation and
// the token map is checked by a pure parity test.
//
// Reference (read-only): /mnt/knowledge/rls-ui/config/theme.json

export const ghColors = {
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
} as const

export type GhColorName = keyof typeof ghColors

export const typography = {
  sans: "Inter",
  mono: "JetBrains Mono",
  paneTitle: 12,
  badge: 10,
  detail: 11,
} as const

// rls-ui .pane-header is h-8 px-3; .rls-badge is px-1.5 py-0.5 text-[10px].
export const paneHeader = {
  height: 32,
  paddingHorizontal: 12,
  borderWidth: 1,
  gap: 8,
} as const

export const badgeStyle = {
  paddingHorizontal: 6,
  paddingVertical: 2,
  borderWidth: 1,
  borderRadius: 4,
  fontSize: typography.badge,
} as const

// Center-leaf profiles the cockpit can switch between. The graph is no longer
// a cockpit workspace; it is a main tab (see ADR 0005).
export const workspaceNames = ["studio", "terminal", "vm", "desktop"] as const
export type WorkspaceName = (typeof workspaceNames)[number]

// The same 18/50/32 split rls-ui uses for every workspace.
export const paneRatios = {
  files: 0.18,
  center: 0.5,
  opencode: 0.32,
} as const

// Header strip is 38px tall in rls-ui markup and carries four cluster pills.
export const telemetry = {
  stripHeight: 38,
  nodes: [
    { id: "raxxar", role: "Personal workstation · CUDA GPU" },
    { id: "agx32", role: "AGX Xavier peer · unified memory" },
    { id: "agx64", role: "AGX Xavier master · unified memory" },
    { id: "vmfarm", role: "Sandbox / KVM host" },
  ],
} as const

export const LAYOUT_BREAKPOINT = 900
