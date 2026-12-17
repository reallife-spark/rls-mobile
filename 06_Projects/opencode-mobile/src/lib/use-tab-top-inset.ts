import { useSafeAreaInsets } from "react-native-safe-area-context"
import { ghColors } from "./cockpit/tokens"
import { useSettings } from "../stores/settings"

/** Top-edge padding for tab screens whose content has no bar of its own.
 *  While the native tab header is visible the navigator already offsets the
 *  screen, so this returns `null`; once Appearance → "Hide native tab header"
 *  is on, the screen keeps clear of the status bar itself. The background
 *  keeps the status strip dark when the screen's own root is transparent
 *  (Graph, Gitea). The cockpit tab draws its own panel-coloured bar instead. */
export function useTabTopInset(): { paddingTop: number; backgroundColor: string } | null {
  const insets = useSafeAreaInsets()
  const hideNativeHeader = useSettings((s) => s.hideNativeHeader)
  return hideNativeHeader ? { paddingTop: insets.top, backgroundColor: ghColors.bg } : null
}
