import { test } from "node:test"
import assert from "node:assert/strict"
import { isDraftOfficeFile, supportedOfficeTypes, templatesForTypes } from "./office-templates"

test("supported office types use discovery actions with safe fallback", () => {
  const actions = new Map<string, string>([["docx:edit", "u"], ["xlsx:edit", "u"]])
  const types = supportedOfficeTypes(actions)
  assert.ok(types.includes("docx"))
  assert.ok(types.includes("xlsx"))
  assert.ok(types.includes("md"))
})

test("templates and draft detection", () => {
  const t = templatesForTypes(["docx", "odt"])
  assert.equal(t[0].id, "new-docx")
  assert.equal(isDraftOfficeFile({ id: "1", label: "draft-plan.docx" }), true)
  assert.equal(isDraftOfficeFile({ id: "2", label: "plan.docx" }), false)
})
