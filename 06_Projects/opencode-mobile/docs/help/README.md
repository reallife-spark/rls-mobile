# RLS Mobile help

These pages are the single source for the in-app **Settings → Documentation** reader, the [RLS Mobile](../../README.md) [Local AI](user/local-ai.md) help layer, and the RLS Mobile help skill used by OpenCode chats.

- **Using RLS Mobile** (`user/`): task-oriented instructions for people using the app:
  [getting-started.md](user/getting-started.md), [cockpit.md](user/cockpit.md), [chat.md](user/chat.md), [local-ai.md](user/local-ai.md), [settings.md](user/settings.md), [quick-help.md](user/quick-help.md), [troubleshooting.md](user/troubleshooting.md).
- **Developing RLS Mobile** (`developer/`): how to run, test, change and release the app:
  [architecture.md](developer/architecture.md), [development.md](developer/development.md), [release.md](developer/release.md).

The app bundles a generated copy of `user/` pages. Run `npm run build:help` from `06_Projects/opencode-mobile` after editing a page, and `npm run check:help` to verify the generated copy matches these files. English is the source language; other languages are tracked separately.
