import { test } from "node:test"
import assert from "node:assert/strict"
import {
  offlineTelemetrySamples,
  telemetryDetailLines,
  telemetrySamplesFromEvent,
  telemetrySamplesFromPayload,
} from "./telemetry"

const livePayload = [
  {
    id: "raxxar",
    cpu: 4,
    gpu: 0,
    mem: 73,
    vram: "18/24 GB",
    temp: 65,
    role: "Personal workstation · CUDA GPU",
    cores: [3, 5, 3, 4, 4, 4, 5, 4],
    processes: [
      { name: "kit_spare_003", pid: 4165100 },
      { name: "forkit", pid: 4164691 },
    ],
  },
  {
    id: "vmfarm",
    cpu: 2,
    gpu: 0,
    mem: 28,
    vram: "n/a",
    temp: 34,
    role: "KVM/QEMU VM host",
    cores: [2, 2, 2, 2, 2, 2, 2, 2],
    processes: [{ name: "qemu-system-x86", pid: 4547, gpuMem: "512 MiB" }],
    throttled: false,
    stale: false,
  },
]

test("the offline fixture keeps the four rls-ui pills labelled simulated", () => {
  const samples = offlineTelemetrySamples()
  assert.deepEqual(
    samples.map((sample) => sample.id),
    ["raxxar", "agx32", "agx64", "vmfarm"],
  )
  assert.ok(samples.every((sample) => sample.simulated))
  assert.ok(samples.every((sample) => !sample.throttled && !sample.stale))
  assert.ok(samples.every((sample) => (sample.cores ?? []).length > 0))
})

test("the daemon payload parses into live samples without losing vmfarm", () => {
  const samples = telemetrySamplesFromPayload(livePayload)
  assert.equal(samples.length, 2)
  const raxxar = samples[0]
  assert.equal(raxxar.id, "raxxar")
  assert.equal(raxxar.simulated, false)
  assert.equal(raxxar.cpu, 4)
  assert.equal(raxxar.mem, 73)
  assert.equal(raxxar.temp, 65)
  assert.equal(raxxar.vram, "18/24 GB")
  assert.deepEqual(raxxar.cores, [3, 5, 3, 4, 4, 4, 5, 4])
  assert.equal(raxxar.processes?.[0].name, "kit_spare_003")
  assert.equal(samples[1].id, "vmfarm")
  assert.equal(samples[1].processes?.[0].gpuMem, "512 MiB")
})

test("malformed entries are dropped and percentages are clamped", () => {
  const samples = telemetrySamplesFromPayload([
    { id: "raxxar", cpu: -5, gpu: 140, mem: "oops", temp: "51" },
    { id: "", cpu: 10 },
    { id: "agx64", cores: [1, "2", 300], processes: [{ name: "x" }, { pid: 9 }] },
    null,
    "nope",
  ])
  assert.deepEqual(
    samples.map((sample) => sample.id),
    ["raxxar", "agx64"],
  )
  assert.equal(samples[0].cpu, 0)
  assert.equal(samples[0].gpu, 100)
  assert.equal(samples[0].mem, 0)
  assert.equal(samples[0].temp, 51)
  assert.deepEqual(samples[1].cores, [1, 2, 100])
  assert.deepEqual(samples[1].processes, [])
  assert.deepEqual(telemetrySamplesFromPayload("not an array"), [])
})

test("websocket frames parse from JSON text and ignore garbage", () => {
  const samples = telemetrySamplesFromEvent(JSON.stringify(livePayload))
  assert.equal(samples.length, 2)
  assert.equal(samples[0].id, "raxxar")
  assert.deepEqual(telemetrySamplesFromEvent("{not json"), [])
  assert.deepEqual(telemetrySamplesFromEvent(JSON.stringify({ id: "raxxar" })), [])
})

test("verbose detail includes headline, VRAM, cores, processes and thermal state", () => {
  const [raxxar, vmfarm] = telemetrySamplesFromPayload(livePayload)
  const raxxarLines = telemetryDetailLines(raxxar)
  assert.equal(raxxarLines[0], "CPU 4% · GPU 0% · MEM 73% · TEMP 65°C")
  assert.ok(raxxarLines.includes("VRAM 18/24 GB"))
  assert.ok(raxxarLines.includes("thermal nominal"))
  assert.ok(raxxarLines.some((line) => line.startsWith("C0 3%")))
  assert.ok(raxxarLines.includes("kit_spare_003 #4165100"))
  assert.equal(raxxarLines.at(-1), "live — daemon samples")

  const vmfarmLines = telemetryDetailLines(vmfarm)
  assert.ok(vmfarmLines.includes("qemu-system-x86 #4547 512 MiB"))
})

test("a throttled stale sample is called out in the detail", () => {
  const [sample] = telemetrySamplesFromPayload([
    { id: "agx32", cpu: 99, temp: 96, throttled: true, stale: true, cores: [99] },
  ])
  const lines = telemetryDetailLines(sample)
  assert.ok(lines.includes("thermal throttle"))
  assert.ok(lines.includes("stale sample"))
  assert.ok(!lines.includes("thermal nominal"))
})

test("the offline detail still says there are no daemon samples", () => {
  const [sample] = offlineTelemetrySamples()
  const lines = telemetryDetailLines(sample)
  assert.ok(lines.some((line) => line.includes("simulated — no daemon samples")))
  assert.ok(!lines.some((line) => line.includes("thermal nominal")))
})
