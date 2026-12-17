# ADR 0010: Session lifecycle — TOTP on, one-hour idle sign-out, server work continues

- Status: Accepted
- Date: 2026-12-12
- Relates to: ADR 0009 (cockpit session and admin), rls-ui ADR 0031 (TOTP second factor),
  `src/rls/session.ts`, `src/lib/cockpit/idle.ts`, `src/lib/cockpit/use-idle-logout.ts`,
  `src/stores/settings.ts`, `app/rls/totp.tsx`, `app/rls/signin.tsx`

## Context

`c489e1b` added a device-local idle sign-out (default one hour). It shipped with two
problems:

- a successful sign-in did not refresh the activity timestamp, so the 30-second checker
  immediately signed the restored session out again — the login form appeared to flicker
  and the app never stayed signed in;
- the default changed the operator's security posture without a request. The owner wants
  **TOTP** as the factor, not a silent local logout.

The cockpit session is the only credential for OpenCode, Gitea, Collabora and the file
services. Losing it looks like the server rejecting credentials, and the UI then pointed at
the OpenCode password form.

## Decision

**TOTP (or the operator emergency PIN) is the second factor; the phone signs out after one hour idle, revokes the session, and server work continues.**

- The owner account must have TOTP enabled. Enrollment is `POST /api/auth/totp/setup`
  (secret + otpauth), `POST /api/auth/totp/enable` (a code, returns recovery codes once) and
  `POST /api/auth/totp/disable` (password plus a code). The mobile Settings → Security →
  Two-factor screen drives the same endpoints.
- The login form keeps the code step it already has (`totp_required`) and never stores the
  code.
- `DEFAULT_IDLE_LOGOUT` is `1h`. The Settings choice remains available (`1h`, `8h`,
  `never`); a stored explicit choice wins (`idleLogoutChosen`), otherwise the 1-hour
  default applies. A fresh sign-in and real work (workspace/file/session actions) refresh
  the activity timestamp, so the user stays signed in while working.
- The idle sign-out clears the device token and revokes the server session via
  `POST /api/auth/logout`. Revocation only deletes the session row, so OpenCode agents,
  PTYs and long tools continue on the server.
- A successful sign-in always records activity, so any opted-in window starts from the
  login, not from a stale timestamp.
- If the revoke request cannot reach the daemon, the local token is still cleared and the
  server token ages out with the existing TTL. Server-side work is never interrupted.

## Consequences

- The app signs out after one hour without interaction by default; the operator can still
  choose `8h` or `never`. TOTP protects the login itself, not the idle window.
- The UI explains that idle sign-out revokes only the phone's session, so agents keep
  running on the server.
- Sign-in is the one place that resets the idle clock; the idle checker must never sign out
  a session that was just signed in.
- The operator emergency PIN (rls-ui ADR 0032) is accepted by the sign-in code field as a
  permanent fallback; it does not change the idle policy.
