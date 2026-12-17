# ADR 0011: Cockpit workspaces — Desktop is Collabora, VM is noVNC

- Status: Accepted
- Date: 2026-12-12
- Relates to: ADR 0005 (graph/session route), ADR 0006 (lazy files), `#21`/PR #22,
  `src/lib/cockpit/tokens.ts`, `src/components/cockpit/CockpitView.tsx`,
  `src/components/cockpit/WorkspaceLeaf.tsx`, `DesktopLeaf.tsx`, `VmLeaf.tsx`,
  `src/lib/cockpit/office-templates.ts`, `src/lib/i18n/*.json`

## Context

The cockpit has four center workspaces: Studio (files), Terminal (host PTY), VM (daemon
noVNC sandbox) and Desktop (Collabora editor). `#21` introduced the VM and Desktop
surfaces; the workspace switcher order later gained Terminal, and the Desktop landing
always showed a grey “Collabora unavailable” badge even after discovery and the manifest
loaded. The desktop template buttons also still said “Blank Word document”, and the
`desktopNotice`/`vmNotice` strings described the wrong surfaces (noVNC for Desktop, a
terminal for VM). On the phone this read as “Desktop was replaced by a VM.”

## Decision

**The workspace names and their leaf mapping are a contract.**

- `desktop` always renders `DesktopLeaf` and always means the Collabora editor.
- `vm` always renders `VmLeaf` and always means the daemon noVNC sandbox.
- `terminal` is the host PTY; `studio` is the file-bound editor.
- The switcher keeps all four reachable on a phone (the row wraps) and never remaps a
  workspace to another surface.
- The Desktop badge reports actual state: **Ready** when discovery + manifest loaded,
  **Editing** when a document is open, **Collabora unavailable** only on a fetch/WebView
  error.
- **Desktop always opens the file-type menu; it never auto-opens a document.** The menu
  lists every type Collabora discovery supports (Word, OpenDocument text/spreadsheet/
  presentation, Excel, PowerPoint, rich text, plain text, Markdown) plus the available
  documents. A type button opens the first existing file of that type; if none exists it
  says so (the mobile bridge has no general create endpoint yet).
- File-type labels name the type (“Word document”), never “Blank …”; the internal template
  ids are `new-<ext>`, not `blank-<ext>`.
- The phone office endpoints are the private pair `10.66.0.4:9983` (Collabora) and
  `10.66.0.4:8094` (WOPI discovery/manifest), over the phone WireGuard profile. The web
  cockpit's public `/ui/office` and `wss://` routes are separate and must not change the
  phone's `http`/`ws` scheme.

## Consequences

- A broken/unreachable Collabora stack shows an error badge and a retry, not a fake
  “unavailable” landing; a working stack shows Ready and the first document.
- The VM and Desktop are visibly different surfaces; a change that maps one to the other
  is a regression against this ADR.
- The web cockpit's Collabora hosting and the phone's private office pair are independently
  configured; changing one must not change the other.
