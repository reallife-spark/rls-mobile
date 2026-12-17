// Device-local idle logout.
//
// After the configured idle window the phone drops its session and revokes
// that session on the daemon. Only the session row is deleted; agents, PTYs
// and long tool calls keep running. Activity is recorded on real interactions
// and on returning to the foreground; while the app stays open the policy is
// re-checked every 30 seconds so a forgotten screen still signs out.

import { useEffect, useRef } from "react"
import { AppState } from "react-native"
import { useSettings } from "../../stores/settings"
import { idleLogoutMs, shouldIdleLogout } from "./idle"
import { lastActivity, signOutLocal, touchActivity } from "../../rls/session"

const CHECK_INTERVAL_MS = 30_000

export function useIdleLogout(onSignedOut?: () => void): void {
  const choice = useSettings((state) => state.idleLogout)
  const choiceRef = useRef(choice)
  choiceRef.current = choice
  const onSignedOutRef = useRef(onSignedOut)
  onSignedOutRef.current = onSignedOut
  const signingOut = useRef(false)

  useEffect(() => {
    let cancelled = false

    const expireIfIdle = async (now = Date.now()): Promise<boolean> => {
      if (cancelled || signingOut.current) return false
      if (idleLogoutMs(choiceRef.current) === null) return false
      const last = await lastActivity()
      if (!shouldIdleLogout(last, now, choiceRef.current)) return false
      signingOut.current = true
      await signOutLocal("idle")
      onSignedOutRef.current?.()
      return true
    }

    // A cold start also honours the window: an app killed while idle must not
    // come back signed in.
    void expireIfIdle()

    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        // Foreground counts as activity only after the window has been checked.
        void expireIfIdle().then((expired) => {
          if (!expired) void touchActivity()
        })
      } else {
        // Remember when the app left, so a long stay in another app is idle.
        void touchActivity()
      }
    })

    const timer = setInterval(() => {
      if (AppState.currentState === "active") void expireIfIdle()
    }, CHECK_INTERVAL_MS)

    return () => {
      cancelled = true
      subscription.remove()
      clearInterval(timer)
    }
  }, [])
}
