// Idle logout policy. Kept pure so the boundary is testable without a device:
// the session is dropped only after the configured idle window has fully
// elapsed, and "never" is a first-class choice rather than a huge number.

export type IdleLogout = "1h" | "8h" | "never"

export const DEFAULT_IDLE_LOGOUT: IdleLogout = "1h"

export const IDLE_LOGOUT_OPTIONS: ReadonlyArray<{ value: IdleLogout; label: string; ms: number | null }> = [
  { value: "1h", label: "1 hour", ms: 60 * 60 * 1000 },
  { value: "8h", label: "8 hours", ms: 8 * 60 * 60 * 1000 },
  { value: "never", label: "Never", ms: null },
]

export function idleLogoutMs(choice: IdleLogout): number | null {
  return IDLE_LOGOUT_OPTIONS.find((option) => option.value === choice)?.ms ?? null
}

export function isIdleLogout(value: unknown): value is IdleLogout {
  return IDLE_LOGOUT_OPTIONS.some((option) => option.value === value)
}

/**
 * True when the session should be dropped. `lastActiveAt` is the last real
 * interaction (or the moment the app went to the background); a missing or
 * future timestamp never triggers a logout, so a clock change cannot sign the
 * user out.
 */
export function shouldIdleLogout(
  lastActiveAt: number | null,
  now: number,
  choice: IdleLogout,
): boolean {
  const limit = idleLogoutMs(choice)
  if (limit === null) return false
  if (lastActiveAt === null || !Number.isFinite(lastActiveAt)) return false
  if (lastActiveAt > now) return false
  return now - lastActiveAt >= limit
}

/** Milliseconds until the idle deadline, or null when there is none. */
export function idleDeadlineIn(lastActiveAt: number | null, now: number, choice: IdleLogout): number | null {
  const limit = idleLogoutMs(choice)
  if (limit === null || lastActiveAt === null || !Number.isFinite(lastActiveAt)) return null
  return Math.max(0, lastActiveAt + limit - now)
}
