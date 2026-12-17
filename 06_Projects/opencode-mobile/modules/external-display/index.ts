// Public entry point for external-display detection and switching.
// Detection covers USB-C / DP-Alt and DeX presentation displays through
// Android DisplayManager. Web and unlinked builds report no displays.
import ExternalDisplayModule from "./src/ExternalDisplayModule"

export interface ExternalDisplayInfo {
  id: number
  name: string
  external: boolean
}

export default ExternalDisplayModule

export async function getExternalDisplaysAsync(): Promise<ExternalDisplayInfo[]> {
  try {
    const payload = await ExternalDisplayModule.getExternalDisplaysAsync()
    return Array.isArray(payload) ? (payload as ExternalDisplayInfo[]) : []
  } catch {
    return []
  }
}

export async function getCurrentDisplayIdAsync(): Promise<number> {
  try {
    return await ExternalDisplayModule.getCurrentDisplayIdAsync()
  } catch {
    return 0
  }
}

/** Only call from an explicit user action: the native side refuses when the
 *  app is not resumed, and JS applies the `ask` prompt before this call. */
export async function requestDisplaySwitchAsync(displayId: number): Promise<boolean> {
  try {
    return await ExternalDisplayModule.requestDisplaySwitchAsync(displayId)
  } catch {
    return false
  }
}
