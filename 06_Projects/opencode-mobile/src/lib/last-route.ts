// Remember the last route so an activity recreation (screen off/on, process
// restart after the OS reclaims memory) returns to the screen the user was on
// instead of resetting to the cockpit.
//
// Only routes we own and that are safe to reopen are restored: the Local AI
// surface, a session, the sessions list and the connections drill-in. Tab
// routes are deliberately excluded — the tab shell already opens on Cockpit,
// and restoring e.g. Settings after a crash is more surprising than helpful.
import AsyncStorage from "@react-native-async-storage/async-storage"

const KEY = "opencode_last_route"

const RESTORABLE: readonly RegExp[] = [
  /^\/local-ai(\/|$)/,
  /^\/session\/[^/]+$/,
  /^\/sessions$/,
  /^\/settings\/connections$/,
]

export function isRestorableRoute(path: string): boolean {
  return RESTORABLE.some((pattern) => pattern.test(path))
}

export async function saveLastRoute(path: string | null | undefined): Promise<void> {
  if (!path || !isRestorableRoute(path)) return
  try {
    await AsyncStorage.setItem(KEY, path)
  } catch {
    // Storage full or unavailable: restoring is a convenience, never a failure.
  }
}

/** Reads the saved route and clears it, so a restore happens at most once. */
export async function consumeLastRoute(): Promise<string | null> {
  try {
    const path = await AsyncStorage.getItem(KEY)
    if (!path) return null
    await AsyncStorage.removeItem(KEY)
    return isRestorableRoute(path) ? path : null
  } catch {
    return null
  }
}
