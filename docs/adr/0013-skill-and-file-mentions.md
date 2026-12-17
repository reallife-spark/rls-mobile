# ADR 0013: `@` mentions and discovered skills in the composer

- Status: Accepted
- Date: 2026-12-13
- Relates to: this slice (branch `feat/skill-mentions`), `src/lib/skills.ts`,
  `src/components/chat/MentionPopover.tsx`,
  `src/components/cockpit/OpenCodePane.tsx`, opencode v2.5.1 `/api/skill`,
  `/api/fs/find`, `/api/session/{id}/prompt` and
  `/api/experimental/session/{id}/skill`

## Context

The phone had no way to use skills. The server already discovered them per
location — the project's `.opencode/skills`, the shared set behind
`~/.agents/skills` and the built-ins — and served them from `GET /api/skill`,
but the app only loaded agents, commands and providers. A project other than
Home exposed no `/skill` command either, because commands are project-scoped,
so there was no path to a skill at all.

The transcript had a second gap: opencode writes a `type: "skill"` timeline
message when a skill is activated outside a composed prompt, and
`toMessageWithParts` dropped those rows, so an activation from the TUI or the
desktop left no trace on the phone.

The operator's convention is `@` for the library and `/` for commands. The v2
prompt API matches it: `skills: [{id, mention}]`, `agents: [{name, mention}]`
and `files: [{uri, mention}]` with `mention = {start, end, text}`, validated
server-side (`Skill not found`, invalid or unreadable attachment URIs).

## Decision

**`@` opens one mention menu — agents, repo skills, library/built-in skills,
files — and a selection is attached to the next message, not executed
immediately.**

- **Discovery:** `GET /api/skill?location[directory]=…` on menu open, cached
  per server+directory for 10 minutes and joined while in flight. The response
  carries every `SKILL.md` body (~1.1 MB for the shared library), so the store
  keeps `id/name/description/autoinvoke/path` only and discards `content`.
- **Tiers:** a skill whose path contains `/.opencode/skills/` (or the singular
  `/.opencode/skill/`) is `repo`; any other absolute path is `library`;
  `skill://` is `builtin`. The marker is used instead of the session directory
  so Home's shared set stays "Library" even though it lives inside Home's tree.
  Ordering is repo, library, builtin; the popover caps an idle list per group
  and narrows by query across all groups.
- **User-invoked skills:** `autoinvoke: false` rows carry a `manual` badge.
  Selection always attaches explicitly, so the flag is information, not a gate.
- **Attach, don't execute:** selection inserts `@label` at the token, records a
  chip, and the send resolves chip tokens to offsets in the final text
  (`resolveMentions`). A token the user deleted drops its attachment; nothing
  is sent stale.
- **Payloads:** skills go as `{id, mention}`; agents as `{name, mention}`;
  text files as `{uri: "file://<absolute>", name, mention}` because the server
  reads the file itself. Images keep the existing base64 `data:` path.
- **Files** use `GET /api/fs/find` with a 250 ms debounce; results are
  server-ranked and relative to the location.
- **Transcript:** `type:"skill"` messages become a compact `Skill · name` row
  (not a bubble) that opens the skill body in the existing text sheet; the row
  is excluded from message navigation.
- **v1 servers:** no skill endpoint and no fuzzy file search, so the menu
  degrades to agents only; `/name` commands keep working.

## Consequences

- One code path serves all three tiers; the app never decides what is
  discoverable, only how it is labelled.
- The catalog's long tail (the 1,987 indexed skills behind Home's `home-skills`
  MCP and `/skill`) stays out of the app. The menu shows what the server
  advertises for that project.
- The first menu open on a slow link waits for a 1 MB response; the 90 s budget
  and the per-directory cache keep it to once per session.
- An agent mention routes only that prompt; the session's selected agent is
  unchanged unless the user uses the agent chip.
- Skill markers appear after a message load/refresh. Live activation from
  another client is not streamed into the open transcript yet.
- `@` stays literal in emails and code (`me@example.com`, `@@`), because the
  token must start the text or follow whitespace and must not contain space.

## Verification

Pure tests in `src/lib/skills.test.ts` cover token detection (start, after
whitespace, email, caret, doubled `@`, long prose), insertion offsets, tier
classification (repo/library/builtin, prefix siblings), ranking, grouping and
chip resolution; `npm run check` also runs typecheck and version parity. Live
API checks: `/api/skill` returns 117 skills for `rls-mobile` (28 repo, 86
library, 3 built-in); a bogus skill id answers `Skill not found`; a
`file:///…` URI is read and returned with mime and base64; `POST
/api/experimental/session/{id}/skill` appends a `type:"skill"` message.
Device pass on the S24: `@` lists the tiers, a skill and a file attach, send
succeeds, and the transcript shows a skill row.
