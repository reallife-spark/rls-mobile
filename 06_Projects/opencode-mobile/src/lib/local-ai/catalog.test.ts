import { test } from "node:test"
import assert from "node:assert/strict"
import {
  DEFAULT_MODEL_ID,
  LOCAL_MODELS,
  bytesToGib,
  contextLabel,
  fitsDevice,
  formatBytes,
  modalityLabel,
  modelById,
  modelDownloadUrl,
  recommendedModel,
} from "./catalog"

// S24 Ultra: /proc/meminfo MemTotal 11350576 kB -> 11,623,949,824 bytes.
const S24_ULTRA_RAM_GIB = bytesToGib(11_623_949_824)

test("every catalog entry has a unique id and a real bundle", () => {
  const ids = LOCAL_MODELS.map((model) => model.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const model of LOCAL_MODELS) {
    assert.ok(model.bundle.endsWith(".litertlm"), `${model.id} bundle`)
    assert.ok(model.bytes > 0, `${model.id} size`)
    assert.ok(model.accelerators.length > 0, `${model.id} accelerators`)
    assert.ok(!(model.accelerators as readonly string[]).includes("npu"), `${model.id} must not claim NPU`)
    assert.ok(model.revision.length >= 7, `${model.id} revision`)
  }
})

test("only public repositories get a direct download URL", () => {
  for (const model of LOCAL_MODELS) {
    const url = modelDownloadUrl(model)
    if (!model.publicDownload) {
      assert.equal(url, null, `${model.id} is gated and must not be downloaded`)
      continue
    }
    assert.ok(url?.startsWith(`https://huggingface.co/${model.repo}/resolve/${model.revision}/`), model.id)
    assert.ok(url?.endsWith(`${model.bundle}?download=true`), model.id)
  }
})

test("the S24 Ultra fits Gemma 4 E2B and not E4B", () => {
  assert.ok(S24_ULTRA_RAM_GIB !== null)
  assert.equal(fitsDevice(modelById("gemma-4-e2b")!, S24_ULTRA_RAM_GIB), true)
  assert.equal(fitsDevice(modelById("gemma-4-e4b")!, S24_ULTRA_RAM_GIB), false)
  assert.equal(recommendedModel(S24_ULTRA_RAM_GIB)?.id, "gemma-4-e2b")
})

test("a 6 GB device falls back to the small text models", () => {
  assert.equal(recommendedModel(6)?.id, "gemma3-1b")
  assert.equal(fitsDevice(modelById("gemma-4-e2b")!, 6), false)
})

test("unknown memory never claims a fit", () => {
  assert.equal(fitsDevice(modelById("gemma3-1b")!, null), null)
  assert.equal(recommendedModel(null), undefined)
})

test("the default model exists in the catalog", () => {
  assert.ok(modelById(DEFAULT_MODEL_ID))
})

test("byte and label formatting stay human", () => {
  assert.equal(formatBytes(2_588_147_712), "2.41 GiB")
  assert.equal(formatBytes(584_417_280), "557 MiB")
  assert.equal(formatBytes(0), "—")
  assert.equal(modalityLabel(modelById("gemma-4-e2b")!), "text · image · audio")
  assert.equal(modalityLabel(modelById("qwen2.5-1.5b")!), "text")
  assert.equal(contextLabel(modelById("gemma-4-e2b")!), "32 K context")
  assert.equal(contextLabel(modelById("gemma-3n-e2b")!), "4 K context")
  assert.equal(contextLabel(modelById("gemma3-1b")!), "1 K context")
})
