# ADR 0006: Connections moves into Settings and Local AI takes the tab

- Status: Accepted
- Date: 2026-12-08
- Supersedes: the “five tabs: Cockpit, Graph, Connections, Settings, Gitea” clause of ADR 0005
- Amends: ADR 0005's reachability rule for the connections list (the route changes; the
  function stays reachable)

## Context

The owner asked for two changes at once:

- the Connections tab holds one list (servers, active connection, add/edit/delete, page size)
  and nothing else, so it occupies a main-tab slot that a first-class surface should use;
- the app should ship a local, on-device AI surface that mirrors the useful parts of Google AI
  Edge Gallery instead of linking out to a separate app.

ADR 0005 fixed a five-tab set and required every shipped function to stay reachable. That rule
is satisfied by moving the list behind a visible Settings row: reachability is a property of a
function, not of the tab count.

## Decision

- **Five tabs become Cockpit, Graph, [Local AI](../../06_Projects/opencode-mobile/docs/help/user/local-ai.md), Settings, Gitea.** `Connections` is removed from
  the tab bar.
- **Connections is a drill-in route** at `/settings/connections`. It keeps the list, active
  selection, long-press edit/delete, add FAB and the page-size footer unchanged in behaviour.
  It is reached from a `Connections` row in the Settings `Local AI` section whose subtitle
  shows the active connection name and URL, or "No active connection".
- **`/connections` redirects** to `/settings/connections` so notification taps, stored links and
  muscle memory do not dead-end. The old tab route stays as a hidden redirect screen
  (`href: null`) and has no tab button.
- **Sessions long-press retargets** to `/settings/connections`.
- **`Local AI` is a tab, not a settings page.** It owns runtime status, model selection,
  Workplace Context scope and the conversation surface. The two permissions that gate it
  (Workplace Context, full phone access) live in Settings as well, because that is where a user
  looks for permissions.
- The tab uses the `sparkles` icon and the title key `nav.localAiTab`.

## Consequences

- One fewer tap target for connections: two taps (Settings → Connections) instead of one.
  Accepted — connections are changed rarely; the Local AI surface is used often.
- The Local AI tab must never claim a model is ready when the runtime module is absent. Status
  is derived from the module, not from the presence of stored preferences.
- ADR 0005's tab enumeration is now historical. Its graph, sessions-route and composer
  decisions remain in force.
- Deep links to `/connections` keep working through the redirect; new links should use
  `/settings/connections`.
