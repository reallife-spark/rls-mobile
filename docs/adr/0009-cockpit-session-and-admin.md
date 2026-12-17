# ADR 0009: The phone signs in as the cockpit user, and carries the admin panel

- Status: Accepted
- Date: 2026-12-10
- Relates to: rls-ui ADR 0030 (one identity provisioned everywhere), `src/rls/`,
  `app/rls/admin.tsx`, `app/(tabs)/settings.tsx`, `src/stores/connections.ts`

## Context

The phone had two identities and neither was the human:

- the OpenCode connection carried its own username/password (Basic auth to the agent
  server), and
- everything else — Files, Graph, Studio, telemetry — rode a static
  `X-RLS-Phone-Token` that nginx injected on the WireGuard phone proxy. That token is a
  synthetic **admin** with a read allowlist, so the phone saw every repo in the cluster
  instead of "its" workspace.

Meanwhile rls-ui became the identity provider: one account, one password, one session,
provisioned into the OS account, the forge, the sandbox and the office token (rls-ui
ADR 0030). The owner asked for the same login on the phone, without changing how the app
looks, plus an admin panel reached from the top of Settings.

## Decision

**The cockpit has its own sign-in form in Settings** (`/rls/signin`, username and
password only). The connection form's username and password still sign in automatically
when they match a cockpit account. No new
screen, no new field, no layout change: `addConnection` and `setActiveConnection` call
`POST <daemon>/api/auth/login` with the values the user already typed, best-effort, so a
plain OpenCode server without the daemon is unaffected.

The daemon answers a native client with the session token in the body
(`X-RLS-Client: native`), because the app has no cookie jar. The token lives in
SecureStore (`rls_ui_session`) and is attached by a `fetch` splice that only touches
requests to the cockpit daemon origin; the three native WebSocket sites
(`/ws/files`, `/ws/telemetry`, the studio change socket) pass it as a handshake header
through `openDaemonSocket`.

On the daemon side a real session now wins over the shared phone token, so a signed-in
app is its own user and a stale app keeps working until the token is retired.

**Admin panel**: a `shield-checkmark` row at the very top of Settings, rendered only for
a cockpit admin, pushes `/rls/admin`. The screen mirrors the web console: users with
per-service chips (`ready`, `on-demand`, `degraded`, `disabled`), create, enable/disable,
reset password with the one-time secret in an alert, a tap to retry a degraded service
and a long-press to change its permission flag.

RLS-specific code is isolated under `src/rls/` and `app/rls/`, and the three WebSocket
call sites plus the connection store are the only upstream files touched, so future
upstream merges stay cheap.

## Consequences

- The app no longer needs the OpenCode server password for the cockpit surfaces; the
  connection's password is the cockpit password. A plain OpenCode connection still works
  because the login is best-effort and the OpenCode client keeps its own Basic auth.
- **OpenCode goes through the daemon for a signed-in user.** When the connection's host
  matches the session's daemon, `openCodeBaseFor` returns `<daemon>/opencode` and the SDK's
  `/api/...` paths land on the daemon's per-user proxy, which injects that user's instance
  credential. A connection that is not the signed-in host keeps the direct URL and Basic
  auth. The direct probe at connection time is unchanged, so a plain OpenCode server still
  connects.
- The admin screen is read/write against `/api/admin/*`; a non-admin reaches the route
  only through a deep link and sees the "admins only" notice (the server enforces it).
- The WebView terminal cannot attach a header, so `TerminalLeaf` mints a single-use
  ticket (`POST /api/auth/ws-ticket`) and puts `?ticket=` on the pty URL. The daemon
  accepts it once, on `/ws/` paths only, for 45 seconds. The WebView is no longer a
  legacy-token surface.
- `X-RLS-Phone-Token` is retired (2026-12-10, rls-ui `91c7f63`): the app's session is the
  only credential. A saved connection whose username is the OpenCode default (`opencode`)
  is not a cockpit account, so Files/Graph answer 401 until it is edited to the cockpit
  username and password; the OpenCode connection itself keeps working.

## Amendment 2026-12-12 — a cockpit 401 is not an OpenCode password problem

The phone now distinguishes the two identities at the point of failure. A connection marked
`cockpit` carries **no OpenCode Basic credential**; when the cockpit session is missing or
expired the OpenCode SDK answers 401 and the Sessions screen used to say “Authentication
Failed — <name> rejected your credentials” and offer **Check Credentials**, which sent the
user to the connection form to retry the cockpit password as OpenCode Basic auth. That form
can never work.

- `app/sessions.tsx` now renders **“Cockpit sign-in needed”** with a **Sign in to cockpit**
  action (`/rls/signin`) for a cockpit connection, and a Retry only for transient failures.
  The connection form is not offered as the fix for a cockpit 401.
- `app/rls/signin.tsx` re-activates the connection (`setActiveConnection`) after a successful
  sign-in, so the OpenCode client is rebuilt through the daemon proxy instead of staying
  unauthenticated until the next app start.
- `src/rls/session.ts` records activity on a successful sign-in. Without that, the idle
  checker added in `c489e1b` signed the fresh session out again on its next 30-second pass,
  which is the “login button keeps flickering” loop.
- TOTP is the second factor: the sign-in form already handles `totp_required`; enabling it
  does not add a second credential or a second login.
- Idle sign-out defaults to one hour (ADR 0010); the cockpit session is the only
  credential for OpenCode, Gitea, Collabora and the file services.


## Amendment 2026-12-13 — one cockpit account, one session, no stored cockpit password

The operator confirmed the identity and session model after the login review:

- **Vocabulary:** the human is the **Cockpit account** (`raxxaradmin`), the token is the
  **Cockpit session**, and a **Connection** is only the OpenCode endpoint. The terms are in
  the [domain glossary](../../05_Knowledge/GLOSSARY.md); “account” no longer means a connection.
- **One sign-in:** `/rls/signin` is the only cockpit login. The connection form is not a
  credential store for the cockpit: for a cockpit connection it keeps the username and
  daemon URL but **does not store or submit the cockpit password**. A plain OpenCode
  connection keeps its own Basic credential.
- **No password-only re-auth:** a cockpit connection with no session reports “Cockpit sign-in
  needed”; it never retries the stored password. A TOTP account cannot satisfy a
  password-only request, and treating that as a rejected password was the bug.
- **Session, not password, on the device:** SecureStore holds the session token; the
  cockpit password is not kept for auto re-auth. When the session expires, the user signs
  in again.
- **Idle:** one hour without interaction clears the device session and revokes the server
  session (ADR 0010); revocation deletes only the session row, so agents and long tools
  continue.
- **Login outcomes** are a pure state machine with specific messages (invalid credentials,
  invalid code, rate limited, disabled, network, server). The daemon returns
  `totp_required` / `totp_invalid`, `Retry-After` on 429, audits failed logins by reason,
  and rate-limits per real client IP behind the phone proxy. See ADR 0012.
