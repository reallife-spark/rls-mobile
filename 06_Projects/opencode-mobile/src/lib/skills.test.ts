import { test } from "node:test"
import assert from "node:assert/strict"
import {
  classifySkill,
  fileUri,
  filterSkills,
  groupSkills,
  hasMentions,
  insertMention,
  mentionQuery,
  resolveMentions,
  type Skill,
} from "./skills"

const repoSkill: Skill = {
  id: "code-review",
  name: "code-review",
  description: "Review the diff",
  path: "/mnt/knowledge/rls-mobile/.opencode/skills/code-review/SKILL.md",
}
const librarySkill: Skill = {
  id: "wiki-query",
  name: "wiki-query",
  description: "Answer from the wiki",
  path: "/mnt/knowledge/home/05_Knowledge/skills/default/wiki-query/SKILL.md",
}
const builtinSkill: Skill = {
  id: "opencode",
  name: "opencode",
  description: "OpenCode itself",
  path: "skill://opencode/SKILL.md",
}

// mentionQuery -------------------------------------------------------------

test("mentionQuery: opens at the start of the text", () => {
  assert.deepEqual(mentionQuery("@cod"), { start: 0, query: "cod" })
})

test("mentionQuery: opens after whitespace", () => {
  assert.deepEqual(mentionQuery("fix this @co", 12), { start: 9, query: "co" })
})

test("mentionQuery: ignores an email address", () => {
  assert.equal(mentionQuery("mail me@example.com", 18), null)
})

test("mentionQuery: closes once the token contains whitespace", () => {
  assert.equal(mentionQuery("@code review"), null)
})

test("mentionQuery: does not open mid-token or for a doubled @", () => {
  assert.equal(mentionQuery("see@code"), null)
  assert.equal(mentionQuery("@@literal"), null)
})

test("mentionQuery: stops at the caret, not at the end of the text", () => {
  assert.equal(mentionQuery("before @live after", 6), null)
  assert.deepEqual(mentionQuery("before @live after", 12), { start: 7, query: "live" })
})

test("mentionQuery: gives up on very long prose after @", () => {
  assert.equal(mentionQuery(`@${"x".repeat(41)}`), null)
})

// insertMention ------------------------------------------------------------

test("insertMention: replaces the partial token and reports offsets", () => {
  const result = insertMention("fix this @cod", 9, "code-review")
  assert.equal(result.text, "fix this @code-review ")
  assert.deepEqual(result.mention, { start: 9, end: 21, text: "@code-review" })
  assert.equal(result.caret, 22)
})

test("insertMention: keeps trailing prose and inserts a separator", () => {
  const result = insertMention("@cod now please", 0, "code-review")
  assert.equal(result.text, "@code-review now please")
  assert.deepEqual(result.mention, { start: 0, end: 12, text: "@code-review" })
})

// classifySkill ------------------------------------------------------------

test("classifySkill: a skill under .opencode/skills is a repo skill", () => {
  assert.equal(classifySkill(repoSkill), "repo")
  assert.equal(classifySkill({ ...repoSkill, path: "/proj/.opencode/skill/x/SKILL.md" }), "repo")
})

test("classifySkill: the shared set and other absolute paths are the library", () => {
  assert.equal(classifySkill(librarySkill), "library")
  // Home's shared set lives inside Home's tree but is still the library.
  assert.equal(classifySkill({ ...librarySkill, path: "/mnt/knowledge/home/skills/default/x/SKILL.md" }), "library")
})

test("classifySkill: skill:// paths are built-ins", () => {
  assert.equal(classifySkill(builtinSkill), "builtin")
})

test("classifySkill: a similarly named folder without the .opencode marker is library", () => {
  assert.equal(classifySkill({ ...repoSkill, path: "/proj/skills/code-review/SKILL.md" }), "library")
})

// filterSkills / groupSkills ----------------------------------------------

test("filterSkills: ranks exact, prefix, contains, then description", () => {
  const skills = [
    { ...librarySkill, id: "wiki", name: "wiki", description: "" },
    { ...librarySkill, id: "wiki-query", name: "wiki-query", description: "" },
    { ...librarySkill, id: "wiki-ingest", name: "wiki-ingest", description: "" },
    { ...librarySkill, id: "x", name: "x", description: "wiki helper" },
  ]
  assert.deepEqual(
    filterSkills(skills, "wiki").map((s) => s.id),
    ["wiki", "wiki-query", "wiki-ingest", "x"],
  )
})

test("filterSkills: an empty query keeps the server order", () => {
  assert.deepEqual(
    filterSkills([repoSkill, librarySkill], "  ").map((s) => s.id),
    ["code-review", "wiki-query"],
  )
})

test("filterSkills: drops skills with no match", () => {
  assert.deepEqual(filterSkills([repoSkill, librarySkill], "zzz"), [])
})

test("groupSkills: repo, library, builtin, with empty groups dropped", () => {
  const groups = groupSkills([librarySkill, builtinSkill, repoSkill])
  assert.deepEqual(
    groups.map((g) => [g.tier, g.skills.map((s) => s.id)]),
    [
      ["repo", ["code-review"]],
      ["library", ["wiki-query"]],
      ["builtin", ["opencode"]],
    ],
  )
  assert.deepEqual(groupSkills([librarySkill]), [{ tier: "library", skills: [librarySkill] }])
})

// resolveMentions ----------------------------------------------------------

test("resolveMentions: maps chips to validated mentions in text order", () => {
  const text = "fix @code-review and look at @src/app.ts please"
  const mentions = resolveMentions(text, [
    { kind: "skill", value: "code-review", label: "code-review" },
    { kind: "file", value: "/proj/src/app.ts", label: "src/app.ts" },
  ])
  assert.deepEqual(mentions.skills, [{ id: "code-review", mention: { start: 4, end: 16, text: "@code-review" } }])
  assert.deepEqual(mentions.files, [
    { uri: "file:///proj/src/app.ts", name: "src/app.ts", mention: { start: 29, end: 40, text: "@src/app.ts" } },
  ])
  assert.equal(hasMentions(mentions), true)
})

test("resolveMentions: drops a chip whose token was deleted", () => {
  const mentions = resolveMentions("just text now", [{ kind: "agent", value: "explore", label: "explore" }])
  assert.deepEqual(mentions, { skills: [], agents: [], files: [] })
  assert.equal(hasMentions(mentions), false)
})

test("resolveMentions: repeated tokens get distinct offsets", () => {
  const mentions = resolveMentions("@wiki then @wiki", [
    { kind: "skill", value: "wiki", label: "wiki" },
    { kind: "skill", value: "wiki", label: "wiki" },
  ])
  assert.deepEqual(
    mentions.skills.map((s) => s.mention.start),
    [0, 11],
  )
})

test("resolveMentions: a chip inserted later but placed earlier still resolves", () => {
  // The second chip's token sits at the start, the first chip's token later:
  // resolution must be order-independent, not cursor-based.
  const mentions = resolveMentions("@explore look at @code-review", [
    { kind: "skill", value: "code-review", label: "code-review" },
    { kind: "agent", value: "explore", label: "explore" },
  ])
  assert.deepEqual(mentions.skills, [
    { id: "code-review", mention: { start: 17, end: 29, text: "@code-review" } },
  ])
  assert.deepEqual(mentions.agents, [{ name: "explore", mention: { start: 0, end: 8, text: "@explore" } }])
})

test("fileUri: keeps path separators and encodes spaces", () => {
  assert.equal(fileUri("/proj/a b/note.txt"), "file:///proj/a%20b/note.txt")
})
