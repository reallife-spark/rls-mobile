---
status: accepted
superseded_in_part_by: 0005
---

# 0002 — Phase-one cockpit, spoken output and external display

## Context

`reallife-spark/home#17` defines one voice and display contract across whisper, rls-ui and rls-mobile. Home owns the cross-repo decision in ADR 0007 (`05_Knowledge/docs/adr/0007-unified-voice-display-contract.md` in the Home worktree); this repo owns the mobile implementation. The app previously had OS speech-to-text but no cockpit, no spoken answers and no external-display seam.

> ADR 0005 supersedes this record’s graph-leaf and Sessions-tab clauses: the graph is the Graph tab, the full session library is the hidden `/sessions` route, and the tab shell is Cockpit/Graph/Connections/Settings/Gitea. The voice, spoken-output and external-display decisions remain in force.

## Decision

Add an additive `cockpit` tab that shares rls-ui's `gh-*` tokens, Inter/JetBrains Mono typography, pane headers, badges, workspace names, 18/50/32 tablet-landscape ratios and 38 px telemetry strip through a local token module. The existing Sessions, Connections, Settings and `app/session/[id].tsx` routes remain, with the session route becoming a thin wrapper over the shared `OpenCodePane`. That pane keeps SSE, permission/question prompts, directory-scoped clients and model/variant pickers in one implementation and renders both as a route and as the cockpit's right leaf. The cockpit workspace center is a 2D graph leaf with outgoing/backlink inspection; the other workspace names remain honest placeholders.

Spoken output reuses `useSpeech` for input and adds a separate Piper-first adapter: sanitize with the exact shared rules, POST to a configured `/synthesize` worker only after the daemon advertises `synthesize`, wrap raw 22.05 kHz mono PCM in a WAV for native playback, then fall back to platform TTS. Speech fires only on a genuine busy-to-idle transition and is suppressed for aborted or errored runs; mute/unmount stops audio. Settings and locale keys live in the existing settings store and the three existing catalogs; no new persisted key or catalog is introduced.

External display detection uses Android `DisplayManager` through a local Expo module. The React Native surface is moved to a presentation display; native code never rewrites menus and never launches from the background. A plugged-in presentation display is offered once while the cockpit is foregrounded: `ask` shows the prompt, `off` stays quiet and `always-when-foreground` switches explicitly by configuration. Nebula/NRSDK spatial handoff and phases two/three (Studio edit/diff, Office WebView, terminal WebSocket, noVNC desktop) are documented future work, not implemented parity.

## Consequences

- Token parity is checked by pure fixed-fixture tests; no shared runtime package is introduced.
- The new component harness asserts the same layout/control descriptors the components consume because this host cannot render React Native views or exercise audio hardware.
- `scripts/test-pure.mjs` is the committed Sucrase-to-CJS seam for the testable TypeScript modules; `npm test` runs it with `node --test` plus the existing `.mjs`/`.js` suites. It does not render native views or exercise audio.
- The cockpit workspace carries a 2D graph leaf. With the daemon's `graph` capability it parses the same wikilink/import payload as rls-ui; without it, an explicitly labelled mock graph keeps the leaf usable. Node selection opens outgoing links and backlinks.
- Device validation of microphone, speaker, tablet/landscape, USB-C/DP-Alt/DeX and glasses is a human step; offline tests do not claim it.
- Piper is not authenticated or newly exposed by this change. URLs are user-entered config under the existing `opencode_settings` key; binding a worker beyond loopback requires a trusted-network decision.

## References

- Home ADR 0007 — `05_Knowledge/docs/adr/0007-unified-voice-display-contract.md` (Home worktree).
- Tracker — `reallife-spark/home#17`.
- Repo note — `05_Knowledge/cockpit-voice-display.md`.
