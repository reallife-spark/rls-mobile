import { capabilitiesFromPayload, capabilitiesUrl, type DaemonCapabilities } from "./daemon"
import { studioReposFromPayload, studioReposUrl, type StudioRepo } from "./studio"

export type DiscoveryTrigger = "initial" | "retry" | "foreground" | "reconnect" | "daemon-change"
export type DiscoveryPhase = "idle" | "probing" | "live" | "failed"

export interface DiscoveryState {
  phase: DiscoveryPhase
  daemonUrl: string
  repos: readonly StudioRepo[]
  attempt: number
  generation: number
  // HTTP status of the probe that failed. 401/403 means the daemon is fine and
  // the cockpit session is missing, which the panes can explain instead of
  // pretending the tree is offline.
  status?: number
}

export interface DiscoveryDeps {
  fetch: (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (id: unknown) => void
  signal?: AbortSignal
}

export const DISCOVERY_DELAYS_MS = [1000, 2000, 4000, 8000, 16000] as const
export const MAX_DISCOVERY_ATTEMPTS = 6

export function initialDiscoveryState(daemonUrl = ""): DiscoveryState {
  return { phase: "idle", daemonUrl, repos: [], attempt: 0, generation: 0 }
}

export function shouldStartDiscovery(state: DiscoveryState, trigger: DiscoveryTrigger): boolean {
  if (trigger === "daemon-change" || trigger === "initial") return true
  if (trigger === "retry") return state.phase === "failed"
  // Foreground/reconnect/manual-recovery are no-ops while live or probing; they recover failed.
  if (trigger === "foreground" || trigger === "reconnect") return state.phase === "failed"
  return false
}

export function nextRetryDelayMs(attempt: number): number | null {
  if (attempt >= MAX_DISCOVERY_ATTEMPTS) return null
  return DISCOVERY_DELAYS_MS[Math.min(attempt, DISCOVERY_DELAYS_MS.length - 1)]
}

export async function probeDaemon(
  daemonUrl: string,
  deps: Pick<DiscoveryDeps, "fetch" | "signal">,
): Promise<{ ok: true; repos: StudioRepo[] } | { ok: false; status?: number }> {
  try {
    const health = await deps.fetch(capabilitiesUrl(daemonUrl), { signal: deps.signal })
    if (!health.ok) return { ok: false, status: health.status }
    const capabilities: DaemonCapabilities = capabilitiesFromPayload(await health.json())
    if (!capabilities.files) return { ok: false }
    const response = await deps.fetch(studioReposUrl(daemonUrl), { signal: deps.signal })
    if (!response.ok) return { ok: false, status: response.status }
    const repos = studioReposFromPayload(await response.json())
    if (!repos) return { ok: false }
    return { ok: true, repos }
  } catch {
    return { ok: false }
  }
}

export interface DiscoveryController {
  start(trigger: DiscoveryTrigger, daemonUrl?: string): void
  getState(): DiscoveryState
  dispose(): void
}

/** Pure-ish controller: owns generation/abort/retry. View supplies callbacks. */
export function createDiscoveryController(opts: {
  getDaemonUrl: () => string
  deps: Omit<DiscoveryDeps, "signal">
  onState: (state: DiscoveryState) => void
  createAbort?: () => AbortController
}): DiscoveryController {
  let state = initialDiscoveryState(opts.getDaemonUrl())
  let timer: unknown = null
  let abort: AbortController | null = null

  const emit = (next: DiscoveryState) => {
    state = next
    opts.onState(next)
  }

  const clearPending = () => {
    if (timer != null) {
      opts.deps.clearTimer(timer)
      timer = null
    }
    if (abort) {
      abort.abort()
      abort = null
    }
  }

  const run = (trigger: DiscoveryTrigger, daemonUrl: string) => {
    if (!shouldStartDiscovery(state, trigger) && trigger !== "initial" && trigger !== "daemon-change") return
    clearPending()
    const generation = state.generation + 1
    const attempt = trigger === "retry" ? state.attempt : 0
    if (!daemonUrl) {
      emit({ phase: "idle", daemonUrl, repos: [], attempt: 0, generation })
      return
    }
    const controller = (opts.createAbort ?? (() => new AbortController()))()
    abort = controller
    const sameDaemon = state.daemonUrl === daemonUrl
    emit({
      phase: "probing",
      daemonUrl,
      // Keep what we had for this daemon: a re-probe on focus must not blank a
      // live tree or hide a known 401 behind an "offline" frame.
      repos: sameDaemon ? state.repos : [],
      attempt,
      generation,
      status: sameDaemon ? state.status : undefined,
    })
    void (async () => {
      const result = await probeDaemon(daemonUrl, { fetch: opts.deps.fetch, signal: controller.signal })
      if (controller.signal.aborted || generation !== state.generation) return
      if (result.ok) {
        emit({ phase: "live", daemonUrl, repos: result.repos, attempt: 0, generation })
        return
      }
      const nextAttempt = attempt + 1
      emit({ phase: "failed", daemonUrl, repos: [], attempt: nextAttempt, generation, status: result.status })
      if (generation !== state.generation) return
      const delay = nextRetryDelayMs(attempt)
      if (delay == null) return
      timer = opts.deps.setTimer(() => {
        timer = null
        if (generation === state.generation) run("retry", opts.getDaemonUrl())
      }, delay)
    })()
  }

  return {
    start(trigger, daemonUrl = opts.getDaemonUrl()) {
      if (trigger === "daemon-change") {
        clearPending()
        state = { ...initialDiscoveryState(daemonUrl), generation: state.generation }
      }
      run(trigger, daemonUrl)
    },
    getState() {
      return state
    },
    dispose() {
      clearPending()
      state = { ...state, generation: state.generation + 1 }
    },
  }
}
