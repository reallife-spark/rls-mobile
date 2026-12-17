// Pure cockpit login flow. The sign-in screen renders this state; the session
// module maps daemon responses into the same outcomes. No React Native here so
// the host test runner can execute every transition.

export type LoginOutcome =
  | { kind: "ok" }
  | { kind: "totp-required" }
  | { kind: "totp-invalid" }
  | { kind: "invalid-credentials" }
  | { kind: "disabled" }
  | { kind: "rate-limited"; retryAfterSeconds: number }
  | { kind: "network" }
  | { kind: "server" }

export type LoginPhase =
  | "idle"
  | "submitting-password"
  | "code-required"
  | "submitting-code"
  | "success"
  | "invalid-credentials"
  | "invalid-code"
  | "disabled"
  | "rate-limited"
  | "network-error"
  | "server-error"

export type LoginErrorKey =
  | "invalid-credentials"
  | "invalid-code"
  | "disabled"
  | "rate-limited"
  | "network"
  | "server"

export interface LoginFlow {
  phase: LoginPhase
  requiresCode: boolean
  error: LoginErrorKey | null
  retryAt: number | null
}

export type LoginAction =
  | { type: "submit-password" }
  | { type: "submit-code" }
  | { type: "outcome"; outcome: LoginOutcome; now: number }
  | { type: "tick"; now: number }
  | { type: "reset" }

export function initialLoginFlow(): LoginFlow {
  return { phase: "idle", requiresCode: false, error: null, retryAt: null }
}

export function loginReducer(state: LoginFlow, action: LoginAction): LoginFlow {
  switch (action.type) {
    case "submit-password":
      return { ...state, phase: "submitting-password", error: null }
    case "submit-code":
      return { ...state, phase: "submitting-code", error: null }
    case "reset":
      return initialLoginFlow()
    case "tick":
      if (state.phase !== "rate-limited") return state
      if (state.retryAt !== null && action.now < state.retryAt) return state
      return {
        phase: state.requiresCode ? "code-required" : "idle",
        requiresCode: state.requiresCode,
        error: null,
        retryAt: null,
      }
    case "outcome":
      switch (action.outcome.kind) {
        case "ok":
          return { phase: "success", requiresCode: state.requiresCode, error: null, retryAt: null }
        case "totp-required":
          return { phase: "code-required", requiresCode: true, error: null, retryAt: null }
        case "totp-invalid":
          return { phase: "invalid-code", requiresCode: true, error: "invalid-code", retryAt: null }
        case "invalid-credentials":
          return { phase: "invalid-credentials", requiresCode: false, error: "invalid-credentials", retryAt: null }
        case "disabled":
          return { phase: "disabled", requiresCode: false, error: "disabled", retryAt: null }
        case "rate-limited": {
          const seconds = Math.max(1, Math.round(action.outcome.retryAfterSeconds))
          return {
            phase: "rate-limited",
            requiresCode: state.requiresCode,
            error: "rate-limited",
            retryAt: action.now + seconds * 1000,
          }
        }
        case "network":
          return { phase: "network-error", requiresCode: state.requiresCode, error: "network", retryAt: null }
        case "server":
          return { phase: "server-error", requiresCode: state.requiresCode, error: "server", retryAt: null }
      }
  }
}

export function retrySeconds(state: LoginFlow, now: number): number {
  if (state.phase !== "rate-limited" || state.retryAt === null) return 0
  return Math.max(0, Math.ceil((state.retryAt - now) / 1000))
}

export function canSubmit(state: LoginFlow, now: number): boolean {
  if (state.phase === "submitting-password" || state.phase === "submitting-code" || state.phase === "success") return false
  if (state.phase === "rate-limited") return retrySeconds(state, now) === 0
  return true
}

/** Map the daemon's HTTP response to a login outcome. */
export function outcomeFromResponse(
  status: number,
  payload: unknown,
  retryAfterHeader?: string | null,
): LoginOutcome {
  const body = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {}
  if (status >= 200 && status < 300) return { kind: "ok" }
  if (status === 401) {
    if (body.code === "totp_required") return { kind: "totp-required" }
    if (body.code === "totp_invalid") return { kind: "totp-invalid" }
    return { kind: "invalid-credentials" }
  }
  if (status === 403) return { kind: "disabled" }
  if (status === 429) {
    const fromBody = typeof body.retryAfter === "number" ? body.retryAfter : Number(body.retryAfter)
    const fromHeader = Number(retryAfterHeader)
    const seconds = Number.isFinite(fromBody) && fromBody > 0
      ? fromBody
      : Number.isFinite(fromHeader) && fromHeader > 0
        ? fromHeader
        : 300
    return { kind: "rate-limited", retryAfterSeconds: seconds }
  }
  if (status >= 500) return { kind: "server" }
  return { kind: "invalid-credentials" }
}
