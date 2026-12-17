# S24 setup and verification

How the owner's S24 Ultra (SM-S928U1, Android 17, 1440×3120 px) is configured for
[RLS Mobile](../../README.md) and how to verify it. Update this file when the flow changes.

## Network path

- Device address: `10.66.0.5` on WireGuard (`tun0`); `scripts/adb-phone.sh` discovers
  the current ADB endpoint.
- OpenCode server from the phone: `http://10.66.0.4:4097` — the phone-only nginx
  proxy on raxxar injects Basic auth, so the connection form needs **no password**.
  (`:4098` also answers from the phone; `:4097` is the one saved on the device.)
- Daemon (Files/Graph/cockpit): `http://10.66.0.4:8788`, derived automatically from
  the active connection host when the **Daemon URL** setting is blank.

## Connection

1. `scripts/adb-phone.sh` to ensure an ADB endpoint exists.
2. In the app: **Add Connection** → host `10.66.0.4`, port `4097`, name optional,
   password blank, username left at the default. Deep link for the form:
   `rlspark://connection/add`.
3. Tap **Connect**. The session list shows your server's sessions. A wrong-IP
   draft left in the form is discarded by leaving the screen; re-open to start clean.

## Cockpit sign-in (needed for Files / Graph / Gitea SSO)

The OpenCode connection alone is not enough: the daemon requires a session token.

1. Open **Settings → Cockpit — Sign in to cockpit** (or `rlspark://rls/signin`).
2. Username is `raxxaradmin` (admin account, TOTP enabled). The password and the
   6-digit code are the owner's — type them on the device or hand them over out of
   band; never commit them. The phone shows a code step only if the account asks.
3. Success returns to Settings; the row becomes `ADMIN — Signed in as <user>`.
4. Verify from the daemon side (read-only):

   ```bash
   sudo python3 - <<'PY'
   import sqlite3
   c = sqlite3.connect('file:/var/lib/rls-ui/rls-ui.db?mode=ro', uri=True)
   for r in c.execute("select user_id, created_at, last_seen_at, ip, user_agent from sessions order by created_at desc limit 3"):
       print(r)
   PY
   ```

   A phone sign-in is a row with `ip = 10.66.0.5` and `user_agent = okhttp/4.12.0`.

## Expected state after setup

- Sessions list loads (green dot, your host/project).
- **Cockpit → Files** shows the green `live · daemon` badge and the vault tree.
  If it says **"Files need a cockpit sign-in"** or `offline · mock tree`, the
  cockpit session is missing/expired — repeat the sign-in.
- **Gitea** tab lands signed in as `reallife-spark` with the repository list and no
  separate login prompt.
- Notifications permission is granted and the app is Doze-whitelisted so the SSE
  stream survives standby:

  ```bash
  adb shell dumpsys deviceidle whitelist +com.reallifespark.opencode
  ```

- Usage Analytics (Settings → Privacy) reflects the owner's consent choice.

## Device UI automation

- **Use uiautomator bounds** (`uiautomator dump`), not pixels read off a screenshot
  preview — previews are downscaled (≈922×2000) while the device is 1440×3120.
  `scripts/adb-ui.sh tap "<text>"` does the lookup for you.
- `uiautomator dump` can fail with "could not get idle state" while telemetry
  animates; `scripts/adb-ui.sh` retries. If it still fails, screenshot and wait.
- The phone is in active use: re-dump immediately before each tap, and prefer deep
  links over tab taps:
  `rlspark://settings`, `rlspark://rls/signin`, `rlspark://cockpit`,
  `rlspark://connection/add`.
- Sign-in password/TOTP are human-gated: hand the phone to the owner or have them
  place the password in a temp file you read with `$(cat …)`; do not echo secrets.

## Published endpoints

- Privacy policy: `https://real-life.dev/privacy/` (source `distribution/privacy-policy.html`)
- Setup guide: `https://real-life.dev/guide/` (source `distribution/guide.html`)
- F-Droid repo: `https://real-life.dev/fdroid/repo` (see `scripts/publish-fdroid-repo.sh`)
