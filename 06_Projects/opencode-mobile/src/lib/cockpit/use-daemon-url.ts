import { useConnections } from "../../stores/connections"
import { useSettings } from "../../stores/settings"
import { effectiveDaemonUrl } from "./daemon-url"

/** Settings URL if set, otherwise the phone-only proxy derived from the active
 *  opencode connection host. Empty when there is no connection and no setting. */
export function useDaemonUrl(): string {
  const configured = useSettings((state) => state.daemonUrl)
  const connectionUrl = useConnections((state) => state.activeConnection?.url ?? "")
  return effectiveDaemonUrl(configured, connectionUrl)
}
