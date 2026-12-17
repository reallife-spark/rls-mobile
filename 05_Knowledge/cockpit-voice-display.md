# Cockpit, voice and external display (phase one)

This unit implements the mobile half of the shared Voice Contract tracked in `reallife-spark/home#17` and decided cross-repo in Home ADR 0007 (`05_Knowledge/docs/adr/0007-unified-voice-display-contract.md` in the Home worktree). Home keeps the contract; this note and `docs/adr/0002-phase-one-cockpit-voice-display.md` keep the mobile evidence.

## What landed

- Additive `cockpit` tab and route. The full Sessions list lives at `/sessions` (opened from the OpenCode library sheet); Connections, Settings and the session detail route survive; `app/session/[id].tsx` is a thin wrapper over the shared `OpenCodePane`.
- Local token module mirrors rls-ui's `gh-*` palette, Inter/JetBrains Mono, pane header/badge dimensions, workspace names, 18/50/32 ratios and 38 px telemetry strip. Tests compare fixed fixtures, not a shared package.
- Files mock tree with an optional daemon URL, center workspace leaf with honest phase notices, and the shared OpenCode leaf. The graph moved out of the cockpit workspace switcher into its own main tab (ADR 0005): native wayfinder star map and 3D classic modes, daemon wikilink/import edges with a labelled mock fallback, global + per-repo style persisted device-locally, isolate, labels, flow, zoom and recenter. Files and Graph use the live daemon through the phone-only `10.66.0.4:8788` proxy; the Files tree is expandable/refreshable and a file tap opens it in Studio. VM is the daemon Docker desktop sandbox over noVNC; Desktop is the local Collabora editor through WOPI. Both use phone-only WireGuard proxies (daemon 8788, Collabora 9983, WOPI 8094); see `06_Projects/opencode-mobile/docs/agent-ops/vm-desktop-surfaces.md`.
- Spoken answers: sanitize with the shared fixture rules, prefer configured Piper `/synthesize` only after the daemon advertises `synthesize`, wrap PCM as WAV, fall back to platform TTS, speak once on genuine busy-to-idle, suppress aborted/errored runs, stop on mute/unmount.
- Settings: daemon URL, Piper URL, voice enable, voice language and display switching mode (`ask` default, `off`, `always-when-foreground`), plus export/reset under the existing `opencode_settings` key. Locale keys were added to all three existing catalogs; no new catalog.
- Android `DisplayManager` Expo module for USB-C / DP-Alt / DeX presentation displays. The React Native surface moves to the external display; the phone stays controller. A plug-in is offered once in the foreground, background launches are refused, and `ask` requires an explicit answer.

## Not claimed

- No real microphone, speaker, tablet/landscape, phone, S24, XREAL/Nebula or NRSDK validation was performed. The native seams are code and documented interfaces only until a human runs them on hardware.
- Studio file editing and diffs are Phase 2 code-complete ([ADR 0003](../docs/adr/0003-phase2-studio-file-binding.md)); real daemon files, live WebSocket reload, device rendering, touch input and audio validation remain pending. Office WOPI/WebView, terminal WebSocket, noVNC desktop and Nebula spatial handoff remain later phases.

## Verification seam

`npm test` previously broke on this host with `ERR_UNKNOWN_FILE_EXTENSION` for `.ts` files. `scripts/test-pure.mjs` now transforms the testable TypeScript modules with Sucrase and runs them through `node --test`; `npm test` runs that seam plus the existing `.mjs` and `.js` suites. `npm run typecheck`, `npm run check:versions` and `git diff --check` are the other gates. The component harness remains descriptor-level; report and exact commands live in `/tmp/opencode/voice-sdd/task-4-report.md`.
