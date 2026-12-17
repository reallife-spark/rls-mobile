// Pure decision layer for switching the React Native surface to an external
// display. The phone stays the controller: no native code launches anything
// from the background and every `ask` switch needs an explicit user answer.
// Nebula / NRSDK spatial handoff is a later phase and is not represented here.

import type { DisplaySwitchMode } from "./config"

export interface DisplayContext {
  foreground: boolean
  secondaryDisplays: number
  activeOnSecondary: boolean
}

export type DisplayDecision = "none" | "prompt" | "switch"

export function decideDisplaySwitch(mode: DisplaySwitchMode, context: DisplayContext): DisplayDecision {
  if (mode === "off") return "none"
  if (!context.foreground) return "none"
  if (context.secondaryDisplays <= 0 || context.activeOnSecondary) return "none"
  return mode === "ask" ? "prompt" : "switch"
}

/** USB-C / DP-Alt / DeX presentation displays are detected natively; JS only
 *  consumes ids. Keep this normalizer here so malformed native payloads can be
 *  tested without a device. */
export function externalDisplayIds(payload: unknown): number[] {
  if (!Array.isArray(payload)) return []
  return payload
    .map((item) => {
      if (typeof item === "number") return item
      if (item && typeof item === "object" && typeof (item as { id?: unknown }).id === "number") {
        return (item as { id: number }).id
      }
      return null
    })
    .filter((id): id is number => id !== null && id >= 0)
}

/** Stable key for one presentation display so a plug-in offers once. */
export function displayOfferKey(displays: unknown): string | null {
  const first = externalDisplayIds(displays)[0]
  return first === undefined ? null : `display:${first}`
}

/** A plug-in is offered only in the foreground, once per display, and only
 *  when the configured mode actually permits a switch. */
export function shouldOfferDisplaySwitch(
  mode: DisplaySwitchMode,
  context: DisplayContext,
  previousKey: string | null,
  currentKey: string | null,
): boolean {
  return currentKey !== null && currentKey !== previousKey && decideDisplaySwitch(mode, context) !== "none"
}
