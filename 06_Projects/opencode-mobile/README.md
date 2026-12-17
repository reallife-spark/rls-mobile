# RLS Mobile

**Android client for the [opencode](https://github.com/sst/opencode) AI coding agent.**
Drive a coding session running on your own machine or server from your phone.

Distributed as a **self-hosted F-Droid repo** and a **directly installable signed APK**.
There is no Play Store build and no account to create.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![F-Droid repo](https://img.shields.io/badge/F--Droid-add_repo-1976D2?logo=f-droid)](https://real-life.dev/fdroid/repo)
[![Download APK](https://img.shields.io/badge/Download-APK-green?logo=android)](https://github.com/reallifespark/rls-mobile/releases/latest)

> **Not affiliated with opencode.** RLS Mobile is an independent client and is not made by,
> endorsed by, or affiliated with the opencode / Anomaly team. It talks to an opencode server
> you run yourself, using opencode's open HTTP API.
>
> **Upstream.** This is a personal fork of the MIT-licensed
> [OpenCode Mobile](https://github.com/dzianisv/opencode-mobile) client, re-identified as its own
> app (package `com.reallifespark.opencode`). Upstream authorship and licence are retained; see
> [License and attribution](#license-and-attribution).

---

## Install (Android)

Two supported channels, both self-controlled:

1. **F-Droid (self-hosted repo)** — add the repo to any F-Droid client:
   ```
   https://real-life.dev/fdroid/repo
   ```
   In the F-Droid app: **Settings → Repositories → + (add)** and paste the URL.

2. **Direct signed APK** — download the latest release and install it:
   **https://github.com/reallifespark/rls-mobile/releases/latest**

Current version: **v0.4.29** · package `com.reallifespark.opencode` · Android only.

> This build is a separate app from the upstream OpenCode Mobile build: it installs alongside it
> and keeps its own data. Updating from the upstream package is not possible — uninstall the old
> app if you no longer want it.

---

## Quick Start

**No server yet?** Install the app and tap **Try a Demo** on the Sessions screen. It plays back a
scripted bug-fix session through the real chat, diff and permission-approval UI, offline, in about
30 seconds.

**Step 1 — Start opencode on your machine**

```bash
npm install -g opencode-ai
OPENCODE_SERVER_PASSWORD=yourpassword opencode serve --hostname 0.0.0.0 --port 4096
```

**Step 2 — Install RLS Mobile** from the F-Droid repo above or from the direct APK.

**Step 3 — Add a connection in the app**

- **Local network** — your machine's LAN IP, e.g. `http://192.168.1.100:4096`
- **Tunnel** — a Cloudflare Tunnel or ngrok URL, e.g. `https://my-opencode.trycloudflare.com`
- **Tailscale** — your machine's Tailscale IP, e.g. `http://100.x.x.x:4096`

Enter the password from Step 1, tap **Connect**, and you're in.

---

## How It Works

RLS Mobile is a thin client. It speaks the opencode HTTP + SSE API: listing sessions, sending
messages, streaming responses, and subscribing to file-change events. All AI model calls are
handled by your opencode server — you bring your own API keys (OpenAI, Anthropic, …) and the app
never touches them. The app never proxies your code or conversation through any third party.

```
┌─────────────────────────────────────┐
│            RLS Mobile               │
│  (React Native / Expo, this repo)   │
└──────────────┬──────────────────────┘
               │  HTTP + SSE
               │  (local network / tunnel)
               ▼
┌─────────────────────────────────────┐
│       opencode server               │
│  (github.com/sst/opencode, MIT)     │
│  Running on your laptop / VPS       │
└──────────────┬──────────────────────┘
               │  API calls
               ▼
┌─────────────────────────────────────┐
│   Your AI provider                  │
│  (OpenAI / Anthropic / Gemini / …)  │
│  Your keys, your bill               │
└─────────────────────────────────────┘
```

---

## Project Status

**Current version: v0.4.29** (versionCode 1, first release of this lineage)

| Feature | Status |
|---|---|
| Offline demo mode | Stable |
| Multi-connection management | Stable |
| Session list + creation | Stable |
| Streaming chat | Stable |
| Diff viewer | Stable |
| Biometric unlock | Stable |
| Tool call approval UI | Stable |
| Anonymous usage analytics (opt-in, PostHog) | Stable |
| Cloudflare / ngrok tunnel wizard | Beta |
| Offline session history | Planned |

---

## Build from source

See [CONTRIBUTING.md](CONTRIBUTING.md). You need JDK 17 and the Android SDK:

```bash
npm install
npx expo prebuild --platform android
RELEASE_STORE_FILE=/abs/path/keystores/production-release.jks \
RELEASE_STORE_PASSWORD=… RELEASE_KEY_ALIAS=upload RELEASE_KEY_PASSWORD=… \
  ./android/gradlew -p android assembleRelease -PreactNativeArchitectures=arm64-v8a
```

The keystore is **not** in the tree (`keystores/` and `*.jks` are gitignored). Provision it
yourself; the release key for this lineage is recorded in
`distribution/SIGNING-KEY-FINGERPRINTS.md`.

---

## Privacy

No code, prompts, AI responses or server addresses are ever collected. There is no crash-reporting
SDK in the build. Anonymous usage analytics (PostHog) are **opt-in**, disclosed on first launch and
revocable at any time in **Settings → Privacy**. Credentials are stored on-device in the OS keystore.

Full policy: [real-life.dev/privacy](https://real-life.dev/privacy/)

---

## License and attribution

MIT — see [LICENSE](LICENSE). The copyright notice of the upstream authors (VIBE TECHNOLOGIES, LLC)
is retained as the MIT licence requires; modifications for this fork are additionally attributed to
Real Life Spark.

Upstream project: [github.com/dzianisv/opencode-mobile](https://github.com/dzianisv/opencode-mobile).

Issues for this fork belong in [reallifespark/rls-mobile](https://github.com/reallifespark/rls-mobile/issues).
