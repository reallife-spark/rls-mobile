import { useEffect, useState } from "react"
import { useSettings } from "../stores/settings"
import {
  capabilitiesFromPayload,
  capabilitiesUrl,
  NO_DAEMON_CAPABILITIES,
  type DaemonCapabilities,
} from "./cockpit/daemon"

/** Capabilities are only trusted when the configured daemon answers with an
 *  explicit `true`. A stopped daemon, a failed probe or a partial payload
 *  returns the no-capabilities value, so Piper and daemon-only panes stay in
 *  their labelled fallback modes. */
export function useDaemonCapabilities(): DaemonCapabilities {
  const daemonUrl = useSettings((s) => s.daemonUrl)
  const [capabilities, setCapabilities] = useState<DaemonCapabilities>(NO_DAEMON_CAPABILITIES)

  useEffect(() => {
    setCapabilities(NO_DAEMON_CAPABILITIES)
    if (!daemonUrl) return
    let cancelled = false
    void (async () => {
      try {
        const response = await fetch(capabilitiesUrl(daemonUrl))
        if (!response.ok || cancelled) return
        const parsed = capabilitiesFromPayload(await response.json())
        if (!cancelled) setCapabilities(parsed)
      } catch {
        // A stopped daemon keeps every daemon-backed feature in fallback mode.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [daemonUrl])

  return capabilities
}
