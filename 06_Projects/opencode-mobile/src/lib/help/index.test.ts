import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  helpPages,
  helpPagesForQuestion,
  localAiHelpForQuestion,
  localAiHelpInstruction,
} from "./index"

test("user help is mobile only and includes quick help first", () => {
  const pages = helpPages("user")
  assert.ok(pages.length >= 5)
  assert.equal(pages[0]?.id, "quick-help")
  assert.ok(pages.every((page) => page.audience === "user"))
  assert.ok(!pages.some((page) => /using rls ui/i.test(`${page.title} ${page.body}`)))
})

test("developer help is a separate collection", () => {
  const pages = helpPages("developer")
  assert.ok(pages.length >= 2)
  assert.ok(pages.every((page) => page.audience === "developer"))
})

test("app questions retrieve the matching help page", () => {
  assert.equal(helpPagesForQuestion("How do I connect to my server?")[0]?.id, "getting-started")
  assert.equal(helpPagesForQuestion("How do I turn on notifications?")[0]?.id, "settings")
  assert.equal(helpPagesForQuestion("How do I load a local model?")[0]?.id, "local-ai")
  assert.equal(helpPagesForQuestion("How do I hide the tab header?")[0]?.id, "settings")
})

test("local AI always gets an app-help overview", () => {
  const instruction = localAiHelpInstruction()
  assert.match(instruction, /RLS Mobile app help/)
  assert.match(instruction, /Settings > Documentation/)
  assert.match(instruction, /Main tabs/)
})

test("relevant help is attached offline and stays bounded", () => {
  const help = localAiHelpForQuestion("How do I connect to a server and add a connection?")
  assert.match(help, /Getting started/)
  assert.match(help, /Add a connection/)
  assert.ok(help.length <= 5000)
  assert.equal(localAiHelpForQuestion(""), "")
})

test("Local AI sends help independently of retrieval settings", () => {
  const source = readFileSync("app/local-ai/chat.tsx", "utf8")
  assert.match(source, /localAiHelpInstruction\(\)/)
  assert.match(source, /localAiHelpForQuestion\(text\)/)
  assert.match(source, /if \(helpBlock\) payload =/)
})
