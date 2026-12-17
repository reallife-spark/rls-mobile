# ADR 0012: Login outcomes and session security

- Status: Accepted
- Date: 2026-12-13
- Relates to: ADR 0009 (cockpit session/admin), ADR 0010 (TOTP/idle), rls-ui ADR 0031
  (TOTP), rls-ui ADR 0032 (emergency PIN), issue `reallife-spark/rls-mobile#37`,
  `src/rls/`, `app/rls/signin.tsx`, `src/stores/connections.ts`,
  `src/lib/cockpit/use-idle-logout.ts`, rls-ui `server/auth_*`

## Context

The cockpit login was unreliable. A correct `raxxaradmin` password + PIN sometimes failed
with the generic “Sign-in failed. Check the username and password.” because the 5/5-minute
limiter was invisible; the phone proxy made every request look like `127.0.0.1`, so the
limiter was global; password-only re-auth on a TOTP account looked like rejected
credentials; the app stored the cockpit password in SecureStore for an auto re-auth that
could never satisfy TOTP; the sign-in form had no specific outcomes, no timeout and no
autofill hints. The operator also wanted idle sign-out without stopping server work.

## Decision

**Login is one pure state machine; the session is the only cockpit credential on the
device; the daemon returns specific outcomes and rate-limits the real client.**

- **State machine:** `idle → submitting-password → code-required → submitting-code →
  success | invalid-credentials | invalid-code | disabled | rate-limited | network-error |
  server-error`. It owns the visible fields, busy/disabled flags, error message key and
  retry countdown. No auto-submit and no auto-retry; one explicit request with a 15 s
  timeout. Username is retained; password is cleared on invalid credentials; the code is
  retained on invalid code.
- **Error mapping:** 200 success; 401 `totp_required` → code-required; 401 `totp_invalid`
  → invalid-code; 401 without a code → invalid-credentials; 403 → disabled; 429 with
  `Retry-After` → rate-limited; 5xx → server-error; fetch/timeout → network-error.
- **No cockpit password on the device:** SecureStore holds the session token; a cockpit
  connection keeps the username and daemon URL but no password. A cockpit connection with
  no session shows “Cockpit sign-in needed” and never attempts a password-only login. A
  plain OpenCode connection keeps its Basic credential.
- **Idle:** one hour without interaction clears the device token and revokes the server
  session via `/api/auth/logout`; the endpoint only deletes the session row, so agents,
  PTYs and long tools continue. Activity is recorded on sign-in, foreground and real work
  (workspace, file, pane, session create/send).
- **Rate limiting:** key on `username | real client IP`; trust `X-Real-IP` only from the
  trusted phone proxy/loopback; 5 attempts / 5 minutes; a successful login resets the key;
  send `Retry-After` in the 429 header and native JSON body.
- **Audit and recovery:** audit `login_failed` with username, client IP and reason
  (`bad-password`, `bad-code`, `rate-limited`, `disabled`), never secrets. Admins can reset
  a password, TOTP and the emergency PIN.
- **TOTP screen:** if TOTP is enabled, show enabled + disable/recovery; never call `setup`
  again (which would rotate the secret if the session flag were stale). Refresh the flag
  from `/me`.
- **Emergency PIN:** accepted by any cockpit client (phone and web), login-only, rate-limited
  and audited; it cannot disable TOTP (rls-ui ADR 0032).
- **Autofill:** username/password/code carry correct autofill and text-content hints so the
  next save is `raxxaradmin`, not a guess. A wrong entry already saved in Google Password
  Manager is device data the user must delete.

## Consequences

- The phone never holds a reusable cockpit password; a stolen device exposes only a
  revocable session token.
- A session revocation does not interrupt OpenCode work; the operator's requirement holds.
- The phone proxy must send `X-Real-IP`; without it the limiter falls back to the loopback
  address and is global again.
- The user must sign in again when the session expires; there is no silent password-only
  re-auth.
- The state machine is the single test seam; the daemon is tested at the HTTP handler.
- The connection store restores the persisted session before choosing the daemon proxy,
  `verifySession` sends `X-RLS-Token`, and the SDK carries the token in `ClientConfig`
  because it uses `expo/fetch` directly. Without all three, a successful login still
  produced an unauthenticated client or SSE stream and the Sessions view kept asking for
  sign-in.
- The permanent PIN remains a documented backdoor trade-off (rls-ui ADR 0032), now with a
  real per-client limiter and an audit trail.

## Verification

Pure tests for every state transition and response mapping (200, totp_required,
totp_invalid, invalid, 429, 403, 5xx); Go tests for the limiter, forwarded IP and
`Retry-After`; live HTTP checks for password → code, PIN, wrong code, the 429 header and
the session revoke; S24 pass for the same flow, the countdown, idle revoke while an
OpenCode task runs, and all cockpit surfaces after one sign-in.
