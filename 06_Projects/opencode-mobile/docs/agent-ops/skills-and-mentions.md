# Skills and `@` mentions

Durable reference for the composer's `@` menu. Decisions live in
[ADR 0013](../../../../docs/adr/0013-skill-and-file-mentions.md); this page is the API
contract and the operational notes.

## Where skills come from

The server discovers skills per location and merges three sources:

| tier | source | example |
|---|---|---|
| `repo` | `<project>/.opencode/skills/**/SKILL.md` | `/mnt/knowledge/rls-mobile/.opencode/skills/code-review/SKILL.md` |
| `library` | the shared set behind `~/.agents/skills` (a symlink to Home's `skills/default`) | `/mnt/knowledge/home/05_Knowledge/skills/default/wiki-query/SKILL.md` |
| `builtin` | shipped with opencode | `skill://opencode/SKILL.md` |

`GET /api/skill?location[directory]=/abs/path` returns
`{location, data: [{id, name, description, autoinvoke?, path, content}]}`.
The app keeps metadata only and drops `content`; on a full shared library the
response is about 1.1 MB, so the list is fetched once per server+directory and
cached for 10 minutes (`useCatalog.loadSkills`).

`autoinvoke: false` means the model may not load the skill on its own; the
menu badges those rows `manual`. Selecting still attaches them explicitly.

## Prompt payloads (opencode v2.5.1)

`POST /api/session/{id}/prompt` accepts, alongside `text` and `files`:

```jsonc
{
  "skills": [{ "id": "code-review", "mention": { "start": 4, "end": 16, "text": "@code-review" } }],
  "agents": [{ "name": "explore",    "mention": { "start": 0, "end": 8,  "text": "@explore" } }],
  "files":  [{ "uri": "file:///mnt/knowledge/rls-mobile/00_System/AGENTS.md",
               "name": "00_System/AGENTS.md",
               "mention": { "start": 20, "end": 40, "text": "@00_System/AGENTS.md" } }]
}
```

- `skills[].id` is validated: an unknown id answers 400 `Skill not found`.
- `files[].uri` must be a readable `file://` absolute path; the server reads
  the file itself and returns it in the stored message with `mime` and base64
  `data`. Relative paths are rejected (`Invalid attachment URI`).
- `agents[].name` is not validated; an unknown name is accepted and ignored.
- `mention` is optional per entry, and offsets are not range-checked by the
  server. The app sends correct offsets anyway so clients that render pills
  (web/desktop) can highlight the token.

File search for the menu: `GET /api/fs/find?query=<q>&type=file&limit=10`
returns `{data: [{path, type}]}` relative to the location.

## Activation outside a prompt

`POST /api/experimental/session/{id}/skill` with `{id, resume}` answers 204 and
appends a `type: "skill"` timeline message (`skill`, `name`, `text` = the skill
body). `resume: true` also starts a turn. The app renders that row as
`Skill · name` and opens the body on tap; it does not call the endpoint from
the menu (the menu attaches to the next message instead).

## Behaviour to preserve

- `@` only opens the menu at the start of the text or after whitespace and
  before any space; `me@example.com` and `@@` stay literal. The token query is
  capped at 40 characters.
- `/` commands and `@` mentions never show at the same time.
- A chip is a promise, not a record: the send resolves chips against the final
  text (`resolveMentions`), so deleting the token drops the attachment.
- v1 servers have no skill or fuzzy-file endpoint; the menu shows agents only
  and `/name` commands keep working.

## Checks

- `npm run check` from `06_Projects/opencode-mobile` (pure tests include
  `src/lib/skills.test.ts`, typecheck, version parity).
- Live: `curl -s -u "opencode:$OPENCODE_SERVER_PASSWORD" -G
  --data-urlencode "location[directory]=/mnt/knowledge/rls-mobile"
  http://127.0.0.1:4096/api/skill` should list the repo, library and built-in
  skills.
- Device: open a session, type `@`, attach a repo skill and a file, send, and
  confirm the transcript shows the turn (and a `Skill · name` row for an
  activation from the TUI).
