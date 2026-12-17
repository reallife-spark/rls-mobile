# Architecture, running and connecting

Moved from the nested `AGENTS.md` (durable reference, read when touching code).

## Overview

React Native / Expo mobile client for opencode. Connects to an opencode server instance via HTTP + SSE for real-time updates.

**Repo**: `reallifespark/rls-mobile` (personal fork of the upstream OpenCode Mobile client)
**Package name**: `com.reallifespark.opencode`

## Architecture

```
app/                    # Expo Router file-based routing
├── (tabs)/             # Cockpit, Graph, Local AI, Settings, Gitea
├── sessions.tsx        # Full session library (hidden from the tab bar)
├── session/[id].tsx    # Chat screen
└── connection/         # Add/edit connection screens
src/
├── components/         # Reusable UI components
│   ├── markdown/       # Markdown renderer (wraps react-native-marked)
│   └── AuthGate.tsx    # Biometric auth gate
├── lib/
│   ├── sdk.ts          # HTTP + SSE client for opencode server API
│   └── types.ts        # Re-exported types
└── stores/             # Zustand state stores
    ├── sessions.ts     # Session list, messages, parts
    ├── connections.ts  # Server connections, client lifecycle
    ├── events.ts       # SSE event stream, status tracking, permissions, questions
    └── auth.ts         # Biometric auth
scripts/
└── android-cua-smoke.py  # LLM-powered CUA E2E test
```

## Key Patterns

- **SSE for real-time**: The `events.ts` store connects to `/global/event` and dispatches to other stores
- **Fire-and-forget sends**: `sendMessage` posts to the API but doesn't await response; SSE events drive all UI updates
- **Session status**: Derived from `session.status` events (`idle`/`busy`/`retry`) + last part type for status text
- **Markdown**: `react-native-marked` wrapped in our own `Markdown` component with custom `CodeBlock` (copy button). Designed to be swappable/publishable later.
## Running

```bash
npm install
npx expo start        # Expo dev server
npx expo run:android  # Android emulator
```

## Connecting

Run `opencode serve --hostname 0.0.0.0 --port 4096` on your machine, then add a connection in the app with your machine's local IP and port 4096.

**Dev server**: the configured WireGuard/VPS address (hostname `openclaw-dev-1`)
## Related Issues

- Upstream: `anomalyco/opencode#10288`
- Branch on upstream fork: `feat/android-backbone-10288` on the upstream `opencode` fork

## Phone daemon connection

Files, Graph and Studio reach the loopback-only rls-ui daemon through the
phone-only WireGuard nginx listener at `10.66.0.4:8788`. See
[`phone-daemon-proxy.md`](phone-daemon-proxy.md) for the config, allowlist and
Origin rewrite.

## Local Android release build

The project pins NDK `29.0.14206865` (`android/build.gradle` + `android/local.properties`) and
selects `linux64-bin` Hermes when the host is aarch64 (`react-native` ships no linux-arm64
`hermesc`; the x86_64 binary runs through binfmt). A clean checkout therefore builds without
the old `/tmp/opencode/ndk.gradle` init script:

```bash
cd android
JAVA_HOME=/opt/jdk17 ANDROID_HOME=/opt/android-sdk ANDROID_SDK_ROOT=/opt/android-sdk \
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

## Silent deploy to the S24

`scripts/deploy-s24.sh` installs the release APK over the phone's Wireless
debugging port with `adb install -r -d`, so there is no Install tap. It falls
back to `termux-open` only when ADB is unavailable or `--tap` is passed.

The connect port is re-picked by Android on every wireless-debugging toggle, so
discovery runs `S24_ADB_ENDPOINT`, then the phone's `service.adb.tls.port`,
then a cached port, then an nmap sweep of the ephemeral range with `adb connect`
probing. The first computer has to be paired once from the phone's
"Pair device with pairing code" dialog — that step is the platform's, not ours;
afterwards `scripts/deploy-s24.sh` and `--verify` need no interaction and
`--verify` reads `dumpsys package` through adb (Termux itself cannot see the
package list).
