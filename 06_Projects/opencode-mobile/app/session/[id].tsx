import { OpenCodePane } from "../../src/components/cockpit/OpenCodePane"

/** Session route is now a thin wrapper. All chat/SSE, permission, directory,
 *  model picker and voice behavior lives in the shared pane, which the
 *  cockpit also renders as its right leaf. */
export default function SessionScreen() {
  return <OpenCodePane testID="session-screen" />
}
