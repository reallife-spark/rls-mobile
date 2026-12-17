---
title: Run and test locally
audience: developer
order: 1
summary: Install dependencies, start the app, run the pure tests, typecheck and repository checks.
keywords: develop, run, build, test, typecheck, expo, android, emulator, check, npm
---

# Run and test locally

The app source lives in `06_Projects/opencode-mobile` inside the RLS Mobile repository. Run commands from that directory.

## Prerequisites

- Node.js and npm for the Expo/React Native toolchain.
- Android Studio or an Android device/emulator for native runs.
- The repository's Android toolchain and signing setup for release builds. Release signing material stays outside the tree.

Install dependencies with `npm install`.

## Start the app

Use `npm start` for the Expo dev server, or `npm run android` to build and launch the Android app. iOS scripts exist for upstream-compatible development, but RLS Mobile releases are Android.

The app can run without a server through the demo flow and Local AI. Most cockpit panes fall back to sample data when the daemon is not configured.

## Checks

From `06_Projects/opencode-mobile`:

```sh
npm test
npm run typecheck
npm run check:versions
npm run check:identity
npm run check:help
```

`npm run check` runs the main set. `npm test` runs the pure TypeScript tests through Sucrase and the script/plugin tests. Device-only behaviour such as microphone, speaker, biometrics and Android intents still needs a real device or emulator check.

## Documentation checks

Help pages are Markdown under `docs/help/`. After changing a user page, regenerate the embedded copy:

```sh
npm run build:help
npm run check:help
```

`check:help` fails when the generated module and the Markdown source differ. Do not hand-edit the generated file.

## Running against a server

Start an OpenCode server with `opencode serve` and add its address in the app. For cockpit features, run the rls-ui daemon and point the cockpit setting at it. Keep test credentials out of the repository and out of screenshots.
