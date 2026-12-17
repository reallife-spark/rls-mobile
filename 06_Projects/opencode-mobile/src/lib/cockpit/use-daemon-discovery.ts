import { useCallback, useEffect, useRef, useState } from "react"
import { AppState } from "react-native"
import { useEvents } from "../../stores/events"
import { daemonFetch } from "./daemon-client"
import {
  createDiscoveryController,
  initialDiscoveryState,
  type DiscoveryState,
} from "./daemon-discovery"

/** Daemon probe lifecycle for the Graph tab. The pure controller owns
 *  retries/aborts; this hook wires AppState, the daemon URL and the SSE
 *  reconnect counter into it. The cockpit owns its own controller for its
 *  Files/Studio leaves. */
export function useDaemonDiscovery(daemonUrl: string): {
  discovery: DiscoveryState
  retry: () => void
} {
  const [discovery, setDiscovery] = useState<DiscoveryState>(() => initialDiscoveryState(daemonUrl))
  const daemonUrlRef = useRef(daemonUrl)
  daemonUrlRef.current = daemonUrl
  const controllerRef = useRef<ReturnType<typeof createDiscoveryController> | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = createDiscoveryController({
      getDaemonUrl: () => daemonUrlRef.current,
      deps: {
        // One daemon path: session attached before the first probe.
        fetch: (url, init) => daemonFetch(url, init).then(({ response }) => response),
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
      },
      onState: setDiscovery,
    })
  }

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") controllerRef.current?.start("foreground")
    })
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    controllerRef.current?.start("daemon-change", daemonUrl)
  }, [daemonUrl])

  // Re-probe when the event stream actually comes back, not on every failed
  // reconnect attempt: a rejected stream retried in a loop and each attempt
  // kicked off another discovery probe.
  const connected = useEvents((state) => state.connected)
  useEffect(() => {
    if (connected) controllerRef.current?.start("reconnect")
  }, [connected])

  useEffect(() => () => controllerRef.current?.dispose(), [])

  const retry = useCallback(() => {
    controllerRef.current?.start("initial", daemonUrl)
  }, [daemonUrl])

  return { discovery, retry }
}
