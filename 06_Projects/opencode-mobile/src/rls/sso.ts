import { GITEA_URL } from "../lib/gitea"
import { currentSession } from "./session"

// The app's WebViews (Gitea, and any cockpit-served page) need the
// rls_session cookie, which a native client does not have. The daemon mints a
// single-use ticket and its /ui/sso endpoint sets the cookie and redirects, so
// the same cockpit login signs every WebView in.

const cockpitOrigin = (): string => {
  try {
    return new URL(GITEA_URL).origin
  } catch {
    return "https://real-life.dev"
  }
}

/** A one-time bridge URL for `to`, or null when not signed in. */
export async function ssoUrl(to: string): Promise<string | null> {
  const session = currentSession()
  if (!session) return null
  try {
    const response = await fetch(`${session.daemonUrl}/api/auth/sso-ticket`, { method: "POST" })
    if (!response.ok) return null
    const payload = (await response.json()) as { ticket?: string }
    if (!payload.ticket) return null
    return `${cockpitOrigin()}/ui/sso?ticket=${encodeURIComponent(payload.ticket)}&to=${encodeURIComponent(to)}`
  } catch {
    return null
  }
}
