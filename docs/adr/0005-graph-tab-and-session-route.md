# ADR 0005: Graph tab, hidden Sessions route and compact chat chrome

- Status: Accepted
- Date: 2026-12-01
- Implements: `reallife-spark/rls-mobile#17`, wayfinder map `reallife-spark/home#44`
- Supersedes: the “full library remains the Sessions tab” and “keep the existing Sessions/Connections/Settings/Gitea tabs” clauses in ADR 0004

## Context

The owner asked for a navigation and cockpit pass on the mobile app:

- the cockpit workspace switcher carried a “Cockpit” entry whose only content was the graph, duplicating a surface that deserves its own tab;
- the Sessions tab consumed a main-tab slot while the OpenCode library already selects sessions inside the cockpit;
- the composer covered the transcript whenever the user scrolled back;
- the session library could select sessions but not delete them;
- every message carried a role word even though the bubble colours already distinguish roles.

The wayfinder map (`home#44`) requires every shipped function to stay reachable. “Reachable” is a function property, not a tab-count property: the full session list can move to a route as long as a visible control opens it.

## Decision

- **Five tabs:** Cockpit, Graph, Connections, Settings, Gitea. The Sessions tab is removed.
- **Sessions list stays a shipped function** at `/sessions`, opened from an “All sessions” action in the OpenCode session-library sheet (visible in every sheet state). The notification fallback opens Cockpit. The route keeps rename, delete, pull-to-refresh, new-session modal and FAB.
- **Graph leaves the cockpit workspace switcher.** Workspaces are Studio, VM and Desktop. The graph becomes the Graph tab.
- **Graph tab ports the rls-ui graph surface natively**, not by embedding the rls-ui app:
  - 2D wayfinder star map: star layers, glow nodes by file group, curved edges, arrows, labels with collision placement, isolate, flow particles on selected outgoing edges.
  - 3D classic mode: perspective projection, orbit, node drag and physics.
  - rls-ui control set: stats, zoom readout and buttons, Style, Isolate, Starmap/3D, Recenter, legend, HUD hint.
  - Style scope: global defaults plus a per-repo override, persisted device-locally in SecureStore. The mobile app never writes rls-ui’s server config.
- **Native SVG performance is bounded deliberately.** 3D and physics run at a throttled tick with a node cap; per-node bobbing is replaced by layer shimmer and selected-edge flow particles. A device pass may tune the caps; the caps are not silent.
- **Composer visibility follows the transcript.** The bottom block hides off the latest messages and returns at the bottom. Sending, dictation and the slash popover keep it visible so Stop, the live transcript and the command menu never disappear.
- **Library deletion is a deliberate two-step gesture.** Long-press opens a menu; Delete opens the existing confirmation dialog. The active session falls back to the next session after deletion.
- **Block headers identify content, not role.** Assistant bubbles show a short content summary (first line, tool names, Thinking, or file name). User bubbles keep only their action chips. Bubble colour remains the role cue.

## Consequences

- `OpenCodePane` stays the single session surface. The library gains “All sessions” and delete; it does not gain a second transcript.
- The graph is no longer a cockpit leaf. Cockpit session continuity is unaffected.
- Graph style is device-local; it cannot follow a user between devices or into rls-ui. A future daemon-side style endpoint would be a separate decision.
- The first launch lands on Cockpit. Users without a connection reach setup through Connections or the library’s “All sessions” action.
- Native rendering, touch gestures, keyboard behaviour and 3D smoothness remain human device gates; pure tests and typecheck do not claim them.
