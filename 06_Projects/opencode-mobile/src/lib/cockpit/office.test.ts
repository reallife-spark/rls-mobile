import { test } from "node:test"
import assert from "node:assert/strict"
import {
  OFFICE_WOPI_PORT,
  WOPI_ACCESS_TOKEN,
  buildEditorUrl,
  manifestFromPayload,
  officeWopiUrlForConnection,
  parseDiscoveryActions,
  resolveEditorAction,
  resolveOfficeDocument,
  wopiFileUrl,
} from "./office"

test("the office WOPI URL follows the active connection host", () => {
  assert.equal(OFFICE_WOPI_PORT, 8094)
  assert.equal(officeWopiUrlForConnection("http://10.66.0.4:4098"), "http://10.66.0.4:8094")
  assert.equal(officeWopiUrlForConnection("https://host.example/opencode"), "https://host.example:8094")
  assert.equal(officeWopiUrlForConnection(""), null)
  assert.equal(officeWopiUrlForConnection("not a url"), null)
})

test("manifest accepts vault-root entries and legacy flat names", () => {
  assert.deepEqual(manifestFromPayload({
    files: [
      { id: "abc", label: "welcome.docx", repo: "home", path: "docs/welcome.docx" },
      "README.md",
      { id: 7, label: "bad" },
    ],
  }), [
    { id: "abc", label: "welcome.docx", repo: "home", path: "docs/welcome.docx" },
    { id: "README.md", label: "README.md" },
  ])
  assert.deepEqual(manifestFromPayload({ files: "no" }), [])
})

test("document selection prefers Word and falls back to the first file", () => {
  const files = [
    { id: "md", label: "AGENTS.md" },
    { id: "odt", label: "notes.odt" },
    { id: "doc", label: "welcome.docx" },
  ]
  assert.equal(resolveOfficeDocument(files)?.id, "doc")
  assert.equal(resolveOfficeDocument([files[1]])?.id, "odt")
  assert.equal(resolveOfficeDocument([files[0]])?.id, "md")
  assert.equal(resolveOfficeDocument([]), null)
})

test("discovery parsing and editor URL construction", () => {
  const xml = '<wopi-discovery><action ext="docx" name="edit" urlsrc="http://10.66.0.4:9983/browser/abc/cool.html?"/></wopi-discovery>'
  const actions = parseDiscoveryActions(xml)
  assert.equal(resolveEditorAction(actions), "http://10.66.0.4:9983/browser/abc/cool.html?")
  const wopi = wopiFileUrl("http://10.66.0.4:8094/", "abc")
  assert.equal(wopi, "http://10.66.0.4:8094/wopi/files/abc")
  assert.equal(
    buildEditorUrl(resolveEditorAction(actions)!, wopi),
    `http://10.66.0.4:9983/browser/abc/cool.html?WOPISrc=${encodeURIComponent(wopi)}&access_token=${WOPI_ACCESS_TOKEN}`,
  )
  assert.equal(resolveEditorAction(new Map()), null)
})
