import { test } from "node:test"
import assert from "node:assert/strict"
import { displayOfferKey, shouldOfferDisplaySwitch } from "./display"

const context = { foreground: true, secondaryDisplays: 1, activeOnSecondary: false }

test("display switching defaults to ask and normalizes unknown values", () => {
  // config defaults are checked in config.test.ts; this suite covers the offer gate.
  assert.equal(displayOfferKey([]), null)
  assert.equal(displayOfferKey([{ id: 7, name: "XREAL", external: true }]), "display:7")
  assert.equal(displayOfferKey([7]), "display:7")
})

test("plug-in offers once in the foreground and never in off mode", () => {
  assert.equal(shouldOfferDisplaySwitch("ask", context, null, "display:7"), true)
  assert.equal(shouldOfferDisplaySwitch("ask", context, "display:7", "display:7"), false)
  assert.equal(shouldOfferDisplaySwitch("off", context, null, "display:7"), false)
  assert.equal(shouldOfferDisplaySwitch("always-when-foreground", context, null, "display:7"), true)
  assert.equal(shouldOfferDisplaySwitch("ask", { ...context, foreground: false }, null, "display:7"), false)
  assert.equal(shouldOfferDisplaySwitch("ask", { ...context, activeOnSecondary: true }, null, "display:7"), false)
})
