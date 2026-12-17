# Domain glossary

**rls-mobile**: this unit; the Home-pattern repo that hosts a local, provenance-tracked copy of the upstream OpenCode Mobile client. _Avoid_: calling the unit itself "opencode-mobile" — that name refers to the upstream project and the nested app directory.

**Upstream app**: the MIT-licensed React Native / Expo Android client copied from `dzianisv/opencode-mobile` at commit `37c28cc` into `06_Projects/opencode-mobile/`. _Avoid_: implying this unit authored upstream code.

**Cockpit account**: the human identity that signs in to the cockpit — username, password, TOTP and the operator emergency PIN. It is the same account on the phone and in rls-ui. _Avoid_: using **Connection** or "OpenCode account" for the human; the connection is the server endpoint.

**Cockpit session**: the revocable session token issued by the rls-ui daemon after a cockpit sign-in and stored in SecureStore. It authenticates Files, Graph, Studio, Desktop Collabora, OpenCode and Gitea. _Avoid_: "login token" when you mean the session; the token is not the account.

**Cockpit sign-in**: the `/rls/signin` form. It asks for the password first and only then for a code; the code accepts a TOTP code, a recovery code or the emergency PIN. _Avoid_: using the OpenCode connection password form as the cockpit login.

**Connection**: a configured opencode server endpoint the mobile client talks to over HTTP and SSE. It is not the human identity; see **Cockpit account**. _Avoid_: "account" — the app connects to a server, not a hosted account.

**Emergency PIN**: a permanent, operator-set fallback code accepted only at cockpit sign-in. It is rate-limited and audited, cannot disable TOTP, and is not a TOTP code.

**Idle sign-out**: the device-local policy that clears the cockpit session after a configured period without interaction. It revokes the server session; server-side OpenCode agents, PTYs and long tools continue. _Avoid_: treating it as stopping agent work.

**Connection directory**: the absolute server directory scoped to a connection or session. It must exist on the server; a persisted path can go stale. _Avoid_: treating a bare project label or an old `/tmp` path as a valid location. A vanished directory is cleared on `LocationNotFoundError`; transient/offline failures keep it.

**SSE stream**: the server-sent event channel that drives session updates, permissions and status in the client. _Avoid_: "websocket" — the upstream client uses HTTP + SSE.

**Permission prompt**: a tool-approval request surfaced in the app before the server executes an action. _Avoid_: treating a prompt as an approval; the user must answer it.

**Cockpit**: the additive tablet/landscape surface that mirrors rls-ui's panes and telemetry strip. _Avoid_: treating it as a replacement for the Graph, Connections or Settings tabs; the full Sessions list is a hidden `/sessions` route reached from the OpenCode library.

**Spoken output**: the Piper-first, OS-fallback answer playback path. _Avoid_: calling it device-validated when only pure packaging and gating tests ran.

**External display**: an Android presentation display reached through `DisplayManager`, with the phone remaining controller. _Avoid_: describing Nebula/NRSDK spatial handoff, which is a later phase.

**Spine**: the numbered `00_`–`07_` directory structure and root symlinks required by the Home Repo pattern. _Avoid_: calling a project under `06_Projects/` a repo or vault.
