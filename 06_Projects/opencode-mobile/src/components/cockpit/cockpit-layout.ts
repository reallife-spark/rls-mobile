// Pure layout/control descriptors used by CockpitView and OpenCodePane.
// The component harness tests this module directly: it is the same code that
// decides which leaves render and which voice controls respond, without
// importing React Native (which this host's Node test runner cannot load).

import { LAYOUT_BREAKPOINT, paneRatios } from "../../lib/cockpit/tokens"

export type PaneKey = "files" | "workspace" | "opencode"

export interface CockpitLayout {
  mode: "three-pane" | "switcher"
  panes: readonly PaneKey[]
  activePane: PaneKey
  telemetryVisible: boolean
}

export interface Viewport {
  width: number
  height: number
}

/** Tablet or landscape gets the three-pane split; phones get one pane at a time. */
export function cockpitLayout(viewport: Viewport): CockpitLayout {
  const wide = viewport.width >= LAYOUT_BREAKPOINT || viewport.width > viewport.height
  return {
    mode: wide ? "three-pane" : "switcher",
    panes: ["files", "workspace", "opencode"],
    activePane: wide ? "workspace" : "files",
    telemetryVisible: true,
  }
}

export function selectPane(layout: CockpitLayout, pane: PaneKey): CockpitLayout {
  if (!layout.panes.includes(pane)) return layout
  return { ...layout, activePane: pane }
}

export function paneFlex(pane: PaneKey): number {
  if (pane === "workspace") return paneRatios.center
  return paneRatios[pane]
}

export interface VoiceControlInput {
  listening: boolean
  sending: boolean
  hasInput: boolean
}

export interface VoiceControls {
  mic: boolean
  listening: boolean
  stop: boolean
  send: boolean
}

/** Mic is a start/stop toggle; stop-abort only replaces the mic while busy. */
export function voiceControlState(input: VoiceControlInput): VoiceControls {
  if (input.listening) return { mic: false, listening: true, stop: false, send: false }
  if (input.sending) return { mic: false, listening: false, stop: !input.hasInput, send: false }
  return { mic: !input.hasInput, listening: false, stop: false, send: input.hasInput }
}
